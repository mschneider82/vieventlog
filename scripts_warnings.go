package main

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"strings"
	"time"
)

// Warnings and maintenance notes set by scripts with setWarning(id, message[, level]) and removed with clearWarning(id).
// They are stored per script and shown as a banner above the event log and the dashboard until the script clears them.
// Hiding a warning in the banner (dismissed) lasts until the script clears it or changes its level.

const (
	scriptWarningsMax       = 20   // Warnings per script
	scriptWarningMaxMessage = 1000 // Characters
	scriptWarningMaxID      = 100
)

var scriptWarningLevels = []string{"info", "maintenance", "warning", "error"}

// scriptWarningFuncs are recorded as actions in the run log, but don't count towards scriptMaxActionsPerRun
var scriptWarningFuncs = map[string]bool{"setWarning": true, "clearWarning": true}

// ScriptWarning is a warning set by a script
type ScriptWarning struct {
	ScriptID   string `json:"scriptId"`
	ScriptName string `json:"scriptName"`
	ID         string `json:"id"`
	Level      string `json:"level"`
	Message    string `json:"message"`
	Dismissed  bool   `json:"dismissed"`
	CreatedAt  string `json:"createdAt"`
	UpdatedAt  string `json:"updatedAt"`
}

// scriptGetWarning returns a stored warning or nil
func scriptGetWarning(scriptID, id string) (*ScriptWarning, error) {
	if err := scriptsEnsureTables(); err != nil {
		return nil, err
	}
	w := ScriptWarning{ScriptID: scriptID, ID: id}
	var dismissed int
	err := eventDB.QueryRow(`SELECT level, message, dismissed, created_at, updated_at FROM script_warnings WHERE script_id = ? AND warning_id = ?`,
		scriptID, id).Scan(&w.Level, &w.Message, &dismissed, &w.CreatedAt, &w.UpdatedAt)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	w.Dismissed = dismissed == 1
	return &w, nil
}

// listScriptWarnings returns the warnings of all scripts, most severe first; dismissed ones only if all is set
func listScriptWarnings(all bool) ([]ScriptWarning, error) {
	if err := scriptsEnsureTables(); err != nil {
		return nil, err
	}
	query := `SELECT w.script_id, COALESCE(s.name, ''), w.warning_id, w.level, w.message, w.dismissed, w.created_at, w.updated_at
		FROM script_warnings w LEFT JOIN scripts s ON s.id = w.script_id`
	if !all {
		query += ` WHERE w.dismissed = 0`
	}
	query += ` ORDER BY CASE w.level WHEN 'error' THEN 0 WHEN 'warning' THEN 1 WHEN 'maintenance' THEN 2 ELSE 3 END, w.created_at DESC`
	rows, err := eventDB.Query(query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ScriptWarning{}
	for rows.Next() {
		var w ScriptWarning
		var dismissed int
		if err := rows.Scan(&w.ScriptID, &w.ScriptName, &w.ID, &w.Level, &w.Message, &dismissed, &w.CreatedAt, &w.UpdatedAt); err != nil {
			return nil, err
		}
		w.Dismissed = dismissed == 1
		out = append(out, w)
	}
	return out, rows.Err()
}

// dismissScriptWarning hides a warning in the banner until the script clears it
func dismissScriptWarning(scriptID, id string) error {
	if err := scriptsEnsureTables(); err != nil {
		return err
	}
	_, err := eventDB.Exec(`UPDATE script_warnings SET dismissed = 1 WHERE script_id = ? AND warning_id = ?`, scriptID, id)
	return err
}

// setWarning creates or updates a warning of the running script
func (rc *scriptRun) setWarning(args []any) (any, error) {
	id, err := argStr(args, 0, "id")
	if err != nil {
		return nil, err
	}
	message, err := argStr(args, 1, "message")
	if err != nil {
		return nil, err
	}
	level := "warning"
	if len(args) > 2 {
		if level, err = argStr(args, 2, "level"); err != nil {
			return nil, err
		}
	}
	id, message = strings.TrimSpace(id), strings.TrimSpace(message)
	switch {
	case id == "" || len(id) > scriptWarningMaxID:
		return nil, fmt.Errorf("id muss 1 bis %d Zeichen lang sein", scriptWarningMaxID)
	case message == "":
		return nil, fmt.Errorf("Parameter message ist leer")
	case len([]rune(message)) > scriptWarningMaxMessage:
		return nil, fmt.Errorf("message ist zu lang (max. %d Zeichen)", scriptWarningMaxMessage)
	case !contains(scriptWarningLevels, level):
		return nil, fmt.Errorf("level muss %s sein", strings.Join(scriptWarningLevels, ", "))
	}

	a := scriptAction{Function: "setWarning", Args: args}
	defer func() { rc.actions = append(rc.actions, a) }()

	var cur *ScriptWarning
	if rc.scriptID != "" {
		if cur, err = scriptGetWarning(rc.scriptID, id); err != nil {
			a.Status, a.Detail = "error", err.Error()
			return false, err
		}
	}
	switch {
	case cur != nil && cur.Message == message && cur.Level == level:
		a.Status, a.Detail = "unchanged", "Hinweis wird bereits angezeigt"
		if cur.Dismissed {
			a.Detail = "Hinweis ist bereits gesetzt (ausgeblendet)"
		}
		return false, nil
	case rc.dryRun:
		a.Status, a.Detail = "dry-run", "würde Hinweis anzeigen"
		if cur != nil {
			a.Detail = "würde Hinweis aktualisieren"
		}
		return true, nil
	case rc.scriptID == "":
		a.Status, a.Detail = "error", "nur in gespeicherten Skripten"
		return false, fmt.Errorf("setWarning nur in gespeicherten Skripten")
	}

	if cur == nil {
		var count int
		eventDB.QueryRow(`SELECT COUNT(*) FROM script_warnings WHERE script_id = ?`, rc.scriptID).Scan(&count)
		if count >= scriptWarningsMax {
			a.Status, a.Detail = "error", "zu viele Hinweise"
			return false, fmt.Errorf("maximal %d Hinweise pro Skript, nicht mehr benötigte mit clearWarning entfernen", scriptWarningsMax)
		}
	}
	now := time.Now().UTC().Format(time.RFC3339)
	_, err = eventDB.Exec(`INSERT INTO script_warnings (script_id, warning_id, level, message, dismissed, created_at, updated_at)
		VALUES (?, ?, ?, ?, 0, ?, ?)
		ON CONFLICT(script_id, warning_id) DO UPDATE SET message = excluded.message, updated_at = excluded.updated_at,
			dismissed = CASE WHEN level = excluded.level THEN dismissed ELSE 0 END, level = excluded.level`,
		rc.scriptID, id, level, message, now, now)
	if err != nil {
		a.Status, a.Detail = "error", err.Error()
		return false, err
	}
	if cur == nil {
		a.Status, a.Detail = "executed", "Hinweis angezeigt"
	} else {
		// Updating the text (e.g. a current value) is not relevant for the run log
		a.Status, a.Detail = "updated", "Hinweis aktualisiert"
	}
	return true, nil
}

// clearWarning removes a warning of the running script
func (rc *scriptRun) clearWarning(args []any) (any, error) {
	id, err := argStr(args, 0, "id")
	if err != nil {
		return nil, err
	}
	id = strings.TrimSpace(id)
	a := scriptAction{Function: "clearWarning", Args: args}
	defer func() { rc.actions = append(rc.actions, a) }()

	var cur *ScriptWarning
	if rc.scriptID != "" {
		if cur, err = scriptGetWarning(rc.scriptID, id); err != nil {
			a.Status, a.Detail = "error", err.Error()
			return false, err
		}
	}
	if cur == nil {
		a.Status, a.Detail = "unchanged", "kein Hinweis aktiv"
		return false, nil
	}
	if rc.dryRun {
		a.Status, a.Detail = "dry-run", "würde Hinweis entfernen"
		return true, nil
	}
	if _, err := eventDB.Exec(`DELETE FROM script_warnings WHERE script_id = ? AND warning_id = ?`, rc.scriptID, id); err != nil {
		a.Status, a.Detail = "error", err.Error()
		return false, err
	}
	a.Status, a.Detail = "executed", "Hinweis entfernt"
	return true, nil
}

func scriptWarningFunctions() []scriptFunc {
	return []scriptFunc{
		{Name: "setWarning", Category: "Hinweise", Sig: "setWarning(id, message[, level])",
			Desc: "Zeigt einen dauerhaften Hinweis oberhalb von Event-Log und Dashboard an, bis das Skript ihn mit clearWarning entfernt. " +
				"Ein erneuter Aufruf mit derselben id aktualisiert den Hinweis, statt einen neuen anzulegen. level: \"info\", \"maintenance\" " +
				"(Wartung), \"warning\" (Standard) oder \"error\" (Störung). Gibt true zurück, wenn der Hinweis neu ist oder geändert wurde.",
			Example: "setWarning(\"filter\", \"Volumenstrom dauerhaft gesunken. Bitte Filter überprüfen.\", \"maintenance\")",
			Impl:    func(rc *scriptRun, args []any) (any, error) { return rc.setWarning(args) }},
		{Name: "clearWarning", Category: "Hinweise", Sig: "clearWarning(id)",
			Desc:    "Entfernt einen mit setWarning gesetzten Hinweis dieses Skripts. Gibt true zurück, wenn einer aktiv war.",
			Example: "clearWarning(\"filter\")",
			Impl:    func(rc *scriptRun, args []any) (any, error) { return rc.clearWarning(args) }},
	}
}

// --- HTTP ---

// scriptWarningsHandler handles GET /api/script-warnings[?all=1]
func scriptWarningsHandler(w http.ResponseWriter, r *http.Request) {
	// Called by every page load: don't create a database just to find no warnings
	path, err := aiDatabasePath()
	if err != nil {
		writeJSON(w, map[string]any{"success": true, "warnings": []ScriptWarning{}})
		return
	}
	if _, err := os.Stat(path); err != nil {
		writeJSON(w, map[string]any{"success": true, "warnings": []ScriptWarning{}})
		return
	}
	warnings, err := listScriptWarnings(r.URL.Query().Get("all") == "1")
	if err != nil {
		writeJSON(w, map[string]any{"success": false, "error": err.Error()})
		return
	}
	writeJSON(w, map[string]any{"success": true, "warnings": warnings})
}

// scriptWarningsDismissHandler handles POST /api/script-warnings/dismiss {"scriptId": "...", "id": "..."}
func scriptWarningsDismissHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	var req struct {
		ScriptID string `json:"scriptId"`
		ID       string `json:"id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, map[string]any{"success": false, "error": err.Error()})
		return
	}
	if err := dismissScriptWarning(req.ScriptID, req.ID); err != nil {
		writeJSON(w, map[string]any{"success": false, "error": err.Error()})
		return
	}
	writeJSON(w, map[string]any{"success": true})
}
