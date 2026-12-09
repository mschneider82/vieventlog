package main

import (
	"path/filepath"
	"testing"
	"time"
)

// TestSnapshotPumpPowerAndSetpoints extracts the #300 (and #295 secondary heat generator, #271 fans) values from features and stores them through the real migrations
func TestSnapshotPumpPowerAndSetpoints(t *testing.T) {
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

	features := parseFeatures([]Feature{
		{Feature: "heating.boiler.pumps.internal.target", Properties: value(95.0)},
		{Feature: "heating.boiler.pumps.internal.current", Properties: value(70.0)},
		{Feature: "heating.compressors.0.speed.setpoint", Properties: value(60.4)},
		{Feature: "heating.compressors.0.speed.current", Properties: value(60.1)},
		{Feature: "heating.circuits.0.temperature", Properties: value(47.8)},
		{Feature: "heating.circuits.2.temperature", Properties: value(35.0)},
		{Feature: "heating.secondaryHeatGenerator.temperature.current", Properties: value(55.5)},
		{Feature: "heating.primaryCircuit.fans.0.current", Properties: value(60.0)},
		{Feature: "heating.primaryCircuit.fans.1.current", Properties: value(65.0)},
	}, "inst", "gw", "0")
	snapshot := extractTemperatureSnapshot(features, "inst", "gw", "0", &Account{ID: "a", Name: "A"})
	if snapshot == nil {
		t.Fatal("no snapshot extracted")
	}
	if err := SaveTemperatureSnapshot(snapshot); err != nil {
		t.Fatal(err)
	}

	got, err := GetTemperatureSnapshots("inst", "gw", "0", time.Now().Add(-time.Hour), time.Now().Add(time.Hour), 0)
	if err != nil || len(got) != 1 {
		t.Fatalf("got %d snapshots, err %v", len(got), err)
	}
	s := got[0]
	check := func(name string, v *float64, want float64) {
		t.Helper()
		if v == nil || *v != want {
			t.Errorf("%s = %v, want %v", name, v, want)
		}
	}
	check("internal_pump_target", s.InternalPumpTarget, 95)
	check("internal_pump_current", s.InternalPumpCurrent, 70)
	check("compressor_speed_setpoint", s.CompressorSpeedSetpoint, 60.4)
	check("compressor_speed", s.CompressorSpeed, 60.1)
	check("heating_circuit_0_supply_temp_target", s.HeatingCircuit0SupplyTempTarget, 47.8)
	check("heating_circuit_2_supply_temp_target", s.HeatingCircuit2SupplyTempTarget, 35)
	check("secondary_heat_generator_temperature_current", s.SecondaryHeatGeneratorTemperatureCurrent, 55.5)
	check("fan_0_speed", s.Fan0Speed, 60)
	check("fan_1_speed", s.Fan1Speed, 65)
	if s.HeatingCircuit1SupplyTempTarget != nil {
		t.Errorf("circuit 1 without value must stay nil, got %v", *s.HeatingCircuit1SupplyTempTarget)
	}

	// #281: no electrical power in the history -> no consumption tile
	if has, err := HasElectricityData("inst", "gw", "0"); err != nil || has {
		t.Fatalf("HasElectricityData without power = %v, %v", has, err)
	}
	power := 1636.0
	snapshot.Timestamp = snapshot.Timestamp.Add(-15 * time.Minute)
	snapshot.CompressorPower = &power
	if err := SaveTemperatureSnapshot(snapshot); err != nil {
		t.Fatal(err)
	}
	if has, err := HasElectricityData("inst", "gw", "0"); err != nil || !has {
		t.Fatalf("HasElectricityData with power = %v, %v", has, err)
	}
	if has, _ := HasElectricityData("inst", "other-gw", "0"); has {
		t.Error("power of another gateway must not count")
	}
}
