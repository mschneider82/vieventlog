package main

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func testScriptRun(features map[string]map[string]any, now time.Time) *scriptRun {
	df := &DeviceFeatures{}
	for name, props := range features {
		df.RawFeatures = append(df.RawFeatures, Feature{Feature: name, Properties: props})
	}
	return &scriptRun{
		ctx: context.Background(), dryRun: true, now: now, features: df,
		state: map[string]any{}, stateSet: map[string]bool{},
	}
}

func value(v any) map[string]any {
	return map[string]any{"value": map[string]any{"type": "number", "value": v}}
}

func TestScriptOutsideTempRule(t *testing.T) {
	code := `
let t = outsideTemp();
if t > 18 {
  setDhwTemperature(50)
} else {
  setDhwTemperature(53)
}`
	tests := []struct {
		name       string
		outside    float64
		target     float64
		wantStatus string
		wantArg    float64
	}{
		{"warm, change", 20, 53, "dry-run", 50},
		{"cold, change", 10, 50, "dry-run", 53},
		{"warm, already set", 20, 50, "unchanged", 50},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			rc := testScriptRun(map[string]map[string]any{
				"heating.sensors.temperature.outside": value(tt.outside),
				"heating.dhw.temperature.main":        value(tt.target),
			}, time.Now())
			res := rc.run(code)
			if res.Status != "ok" {
				t.Fatalf("status %s: %s", res.Status, res.Error)
			}
			if len(res.Actions) != 1 {
				t.Fatalf("got %d actions, want 1", len(res.Actions))
			}
			a := res.Actions[0]
			if a.Status != tt.wantStatus || !sameNumber(a.Args[0], tt.wantArg) {
				t.Errorf("got %s(%v) %s, want %v %s", a.Function, a.Args, a.Status, tt.wantArg, tt.wantStatus)
			}
		})
	}
}

func TestScriptNoiseReductionNeedsCommand(t *testing.T) {
	// Feature without setMode command, as reported by many heat pumps (#298): no API call, clear error
	rc := testScriptRun(map[string]map[string]any{noiseReductionFeature: {}}, time.Now())
	res := rc.run(`setNoiseReductionMode("maxReduced")`)
	if res.Status != "error" || !strings.Contains(res.Error, "nicht über die Viessmann-API") || len(res.Actions) != 0 {
		t.Fatalf("got %s %q, actions %v", res.Status, res.Error, res.Actions)
	}

	rc = testScriptRun(map[string]map[string]any{noiseReductionFeature: value("notReduced")}, time.Now())
	rc.features.RawFeatures[0].Executable = []string{"setMode"}
	res = rc.run(`setNoiseReductionMode("maxReduced")`)
	if res.Status != "ok" || len(res.Actions) != 1 || res.Actions[0].Status != "dry-run" {
		t.Fatalf("got %s %q, actions %v", res.Status, res.Error, res.Actions)
	}
}

func TestScriptTimeAndState(t *testing.T) {
	now := time.Date(2026, 10, 24, 23, 30, 0, 0, time.Local) // Saturday
	rc := testScriptRun(nil, now)
	res := rc.run(`set("x", 5); [timeBetween("22:00", "06:00"), timeBetween("08:00", "12:00"), weekday(), hour(), get("x"), get("y", "d")]`)
	if res.Status != "ok" {
		t.Fatalf("status %s: %s", res.Status, res.Error)
	}
	got := toJSON(res.Result)
	if want := `[true,false,6,23,5,"d"]`; got != want {
		t.Errorf("got %s, want %s", got, want)
	}
	if res.State["x"] != 5 {
		t.Errorf("state not reported: %v", res.State)
	}
}

func TestScriptValidation(t *testing.T) {
	if err := validateScript(`setDhwTemperature(50)`); err != nil {
		t.Errorf("valid script rejected: %v", err)
	}
	if err := validateScript(`unknownFunction(1)`); err == nil {
		t.Error("unknown function accepted")
	}
	if err := validateScript(`let x = ;`); err == nil {
		t.Error("syntax error accepted")
	}
}

// TestScriptDocsUpToDate keeps docs/SCRIPTS.md in sync with the function table.
// Regenerate with: UPDATE_DOCS=1 go test -run TestScriptDocsUpToDate
func TestScriptDocsUpToDate(t *testing.T) {
	docs := scriptDocs()
	if os.Getenv("UPDATE_DOCS") == "1" {
		if err := os.WriteFile("docs/SCRIPTS.md", []byte(docs), 0644); err != nil {
			t.Fatal(err)
		}
	}
	current, err := os.ReadFile("docs/SCRIPTS.md")
	if err != nil || string(current) != docs {
		t.Fatal("docs/SCRIPTS.md is outdated, run: UPDATE_DOCS=1 go test -run TestScriptDocsUpToDate")
	}
	for _, f := range scriptFunctions() {
		if !strings.Contains(docs, "`"+f.Sig+"`") {
			t.Errorf("function %s missing in docs", f.Name)
		}
	}
}

func TestScriptFetchIsRateLimited(t *testing.T) {
	device := scriptDevice{AccountID: "a", InstallationID: "inst-ratelimit", GatewaySerial: "gw", DeviceID: "0"}
	key := "inst-ratelimit:gw:0"
	scriptLastFetchMu.Lock()
	scriptLastFetch[key] = time.Now() // A script fetched just now
	scriptLastFetchMu.Unlock()

	rc := &scriptRun{ctx: context.Background(), device: device, dryRun: true, now: time.Now(), state: map[string]any{}, stateSet: map[string]bool{}}
	if _, err := rc.loadFeatures(); err == nil || !strings.Contains(err.Error(), "keine aktuellen Live-Daten") {
		t.Fatalf("expected throttling error without API call, got %v", err)
	}

	// Recent cache entry is used without fetching
	featuresCacheMutex.Lock()
	featuresCache[key] = &DeviceFeatures{LastUpdate: time.Now().Add(-20 * time.Minute),
		RawFeatures: []Feature{{Feature: "heating.dhw.temperature.main", Properties: value(48.0)}}}
	featuresCacheMutex.Unlock()
	defer func() {
		featuresCacheMutex.Lock()
		delete(featuresCache, key)
		featuresCacheMutex.Unlock()
	}()
	rc = &scriptRun{ctx: context.Background(), device: device, dryRun: true, now: time.Now(), state: map[string]any{}, stateSet: map[string]bool{}}
	if v, err := rc.firstFeatureValue("heating.dhw.temperature.main"); err != nil || !sameNumber(v, 48) {
		t.Fatalf("expected cached value 48, got %v, %v", v, err)
	}
}

// TestScriptHistoryMedian: history(col, minutes, "median") ignores single spikes (#317)
func TestScriptHistoryMedian(t *testing.T) {
	dbMutex.Lock()
	oldDB, oldInit := eventDB, dbInitialized
	eventDB, dbInitialized = nil, false
	dbMutex.Unlock()
	t.Cleanup(func() {
		dbMutex.Lock()
		if eventDB != nil {
			eventDB.Close()
		}
		eventDB, dbInitialized = oldDB, oldInit
		dbMutex.Unlock()
	})
	if err := InitEventDatabase(filepath.Join(t.TempDir(), "test.db")); err != nil {
		t.Fatal(err)
	}

	now := time.Date(2026, 12, 12, 18, 0, 0, 0, time.UTC)
	save := func(device string, minutesAgo int, flow float64) {
		t.Helper()
		valve := "climateCircuitOne"
		if err := SaveTemperatureSnapshot(&TemperatureSnapshot{
			Timestamp: now.Add(-time.Duration(minutesAgo) * time.Minute), InstallationID: "inst", GatewayID: "gw", DeviceID: device,
			AccountID: "a", AccountName: "A", SampleInterval: 10, VolumetricFlow: &flow, FourWayValve: &valve,
		}); err != nil {
			t.Fatal(err)
		}
	}
	median := func(col string, minutes int) any {
		t.Helper()
		since := now.Add(-time.Duration(minutes) * time.Minute).UTC().Format(time.RFC3339)
		v, err := scriptHistoryMedian(context.Background(), eventDB, col, "inst", "gw", "0", since)
		if err != nil {
			t.Fatal(err)
		}
		return v
	}

	// One spike of almost 2000 l/h among normal values; older rows and another device do not count
	for i, flow := range []float64{1070, 1075, 1990, 1080, 1300} {
		save("0", i*10, flow)
	}
	save("0", 120, 500)
	save("1", 5, 100)
	if got := median("volumetric_flow", 60); got != 1080.0 {
		t.Errorf("median of 5 values = %v, want 1080", got)
	}
	save("0", 55, 1072)
	if got := median("volumetric_flow", 60); got != (1075.0+1080.0)/2 {
		t.Errorf("median of 6 values = %v, want 1077.5", got)
	}
	if got := median("volumetric_flow", 1); got != 1070.0 {
		t.Errorf("median of the last minute = %v, want 1070", got)
	}
	if got := median("compressor_power", 60); got != nil {
		t.Errorf("median without values = %v, want nil", got)
	}
	since := now.Add(-time.Hour).UTC().Format(time.RFC3339)
	if _, err := scriptHistoryMedian(context.Background(), eventDB, "four_way_valve", "inst", "gw", "0", since); err == nil {
		t.Error("median of a text column should fail")
	}
}
