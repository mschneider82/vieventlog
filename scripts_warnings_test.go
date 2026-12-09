package main

import (
	"context"
	"database/sql"
	"path/filepath"
	"testing"
	"time"
)

// testScriptDB replaces the event database by an empty temporary one
func testScriptDB(t *testing.T) {
	t.Helper()
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	dbMutex.Lock()
	oldDB, oldInit := eventDB, dbInitialized
	eventDB, dbInitialized = db, true
	dbMutex.Unlock()
	t.Cleanup(func() {
		dbMutex.Lock()
		eventDB, dbInitialized = oldDB, oldInit
		dbMutex.Unlock()
		db.Close()
	})
	if err := scriptsEnsureTables(); err != nil {
		t.Fatal(err)
	}
}

func TestScriptWarnings(t *testing.T) {
	testScriptDB(t)
	run := func(code string, dryRun bool) *scriptRunResult {
		t.Helper()
		rc := &scriptRun{ctx: context.Background(), scriptID: "s1", dryRun: dryRun, now: time.Now(),
			state: map[string]any{}, stateSet: map[string]bool{}}
		res := rc.run(code)
		if res.Status != "ok" {
			t.Fatalf("%s: status %s: %s", code, res.Status, res.Error)
		}
		return res
	}
	expect := func(res *scriptRunResult, status string) {
		t.Helper()
		if len(res.Actions) != 1 || res.Actions[0].Status != status {
			t.Fatalf("got actions %+v, want one with status %s", res.Actions, status)
		}
	}
	visible := func() []ScriptWarning {
		t.Helper()
		list, err := listScriptWarnings(false)
		if err != nil {
			t.Fatal(err)
		}
		return list
	}

	expect(run(`setWarning("filter", "A", "maintenance")`, true), "dry-run")
	if len(visible()) != 0 {
		t.Fatal("dry run stored a warning")
	}

	res := run(`setWarning("filter", "A", "maintenance")`, false)
	expect(res, "executed")
	if res.Result != true {
		t.Errorf("new warning returned %v", res.Result)
	}
	if w := visible(); len(w) != 1 || w[0].Message != "A" || w[0].Level != "maintenance" {
		t.Fatalf("got %+v", w)
	}

	expect(run(`setWarning("filter", "A", "maintenance")`, false), "unchanged")
	expect(run(`setWarning("filter", "B", "maintenance")`, false), "updated")
	if w := visible(); len(w) != 1 || w[0].Message != "B" {
		t.Fatalf("not updated: %+v", w)
	}

	// Dismissed: stays hidden on text updates, shown again when the level changes
	if err := dismissScriptWarning("s1", "filter"); err != nil {
		t.Fatal(err)
	}
	if len(visible()) != 0 {
		t.Fatal("dismissed warning still visible")
	}
	expect(run(`setWarning("filter", "C", "maintenance")`, false), "updated")
	if len(visible()) != 0 {
		t.Fatal("text update showed a dismissed warning again")
	}
	run(`setWarning("filter", "C", "error")`, false)
	if len(visible()) != 1 {
		t.Fatal("level change did not show the warning again")
	}

	expect(run(`clearWarning("filter")`, true), "dry-run")
	expect(run(`clearWarning("filter")`, false), "executed")
	if all, _ := listScriptWarnings(true); len(all) != 0 {
		t.Fatalf("not cleared: %+v", all)
	}
	expect(run(`clearWarning("filter")`, false), "unchanged")

	// Default level, ordering by severity
	run(`setWarning("a", "info", "info"); setWarning("b", "default")`, false)
	if w := visible(); len(w) != 2 || w[0].Level != "warning" || w[1].Level != "info" {
		t.Fatalf("got %+v", w)
	}

	rc := testScriptRun(nil, time.Now())
	if res := rc.run(`setWarning("x", "text", "critical")`); res.Status != "error" {
		t.Error("invalid level accepted")
	}
}

func TestScriptWarningsDontCountAsActions(t *testing.T) {
	rc := testScriptRun(map[string]map[string]any{"heating.dhw.temperature.main": value(45.0)}, time.Now())
	code := `setWarning("a", "1"); setWarning("b", "2"); setWarning("c", "3"); setWarning("d", "4"); setWarning("e", "5");
setWarning("f", "6"); setWarning("g", "7"); setWarning("h", "8"); setWarning("i", "9"); setWarning("j", "10"); setDhwTemperature(50)`
	res := rc.run(code)
	if res.Status != "ok" {
		t.Fatalf("status %s: %s", res.Status, res.Error)
	}
	if last := res.Actions[len(res.Actions)-1]; last.Function != "setDhwTemperature" || last.Status != "dry-run" {
		t.Errorf("got %+v", last)
	}
}
