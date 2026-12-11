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

// TestSnapshotGridRodBurnerDiagnosis records §14a limit, locks, heating rod and burner diagnosis counters (migration 13)
func TestSnapshotGridRodBurnerDiagnosis(t *testing.T) {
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

	prop := func(kind string, v any) map[string]any { return map[string]any{"type": kind, "value": v} }
	str := func(v string) map[string]any { return map[string]any{"value": prop("string", v)} }
	active := func(v bool) map[string]any { return map[string]any{"active": prop("boolean", v)} }

	extract := func(list []Feature) *TemperatureSnapshot {
		t.Helper()
		s := extractTemperatureSnapshot(parseFeatures(list, "inst", "gw", "0"), "inst", "gw", "0", &Account{ID: "a", Name: "A"})
		if s == nil {
			t.Fatal("no snapshot extracted")
		}
		return s
	}
	check := func(name string, v *float64, want float64) {
		t.Helper()
		if v == nil || *v != want {
			t.Errorf("%s = %v, want %v", name, v, want)
		}
	}

	// Limited by the grid operator, locked externally, rod running by its status, faults on both burners
	s := extract([]Feature{
		{Feature: "device.power.consumption.limitation", Properties: str("14aEEBUS")},
		{Feature: "device.power.statusReport.consumption", Properties: map[string]any{
			"status": prop("string", "limitedByGridOperator"), "limit": prop("number", 4200.0)}},
		{Feature: "heating.external.lock", Properties: active(true)},
		{Feature: "device.lock.malfunction", Properties: active(false)},
		{Feature: "heating.heatingRod", Properties: active(true)},
		{Feature: "heating.heatingRod.status", Properties: map[string]any{
			"overall": prop("boolean", false), "level1": prop("boolean", true)}},
		{Feature: "heating.heatingRod.statistics", Properties: map[string]any{
			"starts": prop("number", 47.0), "hours": prop("number", 12.0)}},
		{Feature: "device.timeseries.burner.stops", Properties: map[string]any{
			"normalStopAllStops": prop("number", 196.0), "timeAllStops": prop("number", 29347.0),
			"flameLossDuringOperationAllStops": prop("number", 2.0), "noIgnitionAtStartAllStops": prop("number", 1.0),
			"flameLossDuringOperationLastStops": prop("number", 1.0)}},
		{Feature: "device.timeseries.dhw.burner.stops", Properties: map[string]any{
			"normalStopAllStops": prop("number", 50.0), "undervoltageAllStops": prop("number", 3.0)}},
		{Feature: "device.timeseries.water.pressure.peaks", Properties: map[string]any{
			"countOne": prop("number", 33.0), "countTwo": prop("number", 2.0), "timestampOne": prop("string", "2026-12-09T08:00:00.000Z")}},
	})
	if err := SaveTemperatureSnapshot(s); err != nil {
		t.Fatal(err)
	}
	got, err := GetTemperatureSnapshots("inst", "gw", "0", time.Now().Add(-time.Hour), time.Now().Add(time.Hour), 0)
	if err != nil || len(got) != 1 {
		t.Fatalf("got %d snapshots, err %v", len(got), err)
	}
	r := got[0]
	check("grid_limited", r.GridLimited, 1)
	check("grid_power_limit", r.GridPowerLimit, 4200)
	check("external_lock", r.ExternalLock, 1)
	check("malfunction_lock", r.MalfunctionLock, 0)
	check("heating_rod_active", r.HeatingRodActive, 1)
	check("heating_rod_starts", r.HeatingRodStarts, 47)
	check("heating_rod_hours", r.HeatingRodHours, 12)
	check("burner_fault_stops", r.BurnerFaultStops, 6)
	check("pressure_peaks", r.PressurePeaks, 35)

	// Not limited (values of the Vitocal 250-A), rod only present (#306): no running state, it stays unknown
	s = extract([]Feature{
		{Feature: "device.power.consumption.limitation", Properties: str("14aOff")},
		{Feature: "device.power.statusReport.consumption", Properties: map[string]any{
			"status": prop("string", "unlimitedAutonomous"), "limit": prop("number", 4870.0)}},
		{Feature: "heating.heatingRod", Properties: active(true)},
		{Feature: "heating.heatingRod.power.consumption.current", Properties: value(0.0)},
	})
	check("grid_limited off", s.GridLimited, 0)
	check("grid_power_limit off", s.GridPowerLimit, 4870)
	check("heating_rod_active from power 0", s.HeatingRodActive, 0)
	if s.ExternalLock != nil || s.BurnerFaultStops != nil || s.PressurePeaks != nil || s.HeatingRodStarts != nil {
		t.Errorf("values without features must stay nil: lock %v, faults %v, peaks %v, starts %v",
			s.ExternalLock, s.BurnerFaultStops, s.PressurePeaks, s.HeatingRodStarts)
	}
	s = extract([]Feature{{Feature: "heating.heatingRod", Properties: active(true)}})
	if s.HeatingRodActive != nil {
		t.Errorf("heating.heatingRod {active} alone must not set heating_rod_active, got %v", *s.HeatingRodActive)
	}

	// #307: control connected by EEBUS, not limiting now, placeholder limit -1
	s = extract([]Feature{
		{Feature: "device.power.consumption.limitation", Properties: str("14aEEBUS")},
		{Feature: "device.power.statusReport.consumption", Properties: map[string]any{
			"status": prop("string", "unlimitedControlled"), "limit": prop("number", -1.0)}},
	})
	check("grid_limited EEBUS", s.GridLimited, 0)
	if s.GridPowerLimit != nil {
		t.Errorf("placeholder limit -1 must not be stored, got %v", *s.GridPowerLimit)
	}

	// Migration 14 corrects what 0.2.2/0.2.3 stored: limited with a placeholder limit -> not limited, no limit
	wrong, minusOne, real := 1.0, -1.0, 4200.0
	s.GridLimited, s.GridPowerLimit = &wrong, &minusOne
	s.Timestamp = time.Now().Add(-30 * time.Minute)
	if err := SaveTemperatureSnapshot(s); err != nil {
		t.Fatal(err)
	}
	if err := fixGridLimitedValues(); err != nil {
		t.Fatal(err)
	}
	got, err = GetTemperatureSnapshots("inst", "gw", "0", time.Now().Add(-time.Hour), time.Now().Add(time.Hour), 0)
	if err != nil || len(got) != 2 {
		t.Fatalf("got %d snapshots, err %v", len(got), err)
	}
	for _, row := range got {
		if row.GridPowerLimit != nil && *row.GridPowerLimit == real {
			check("real limitation kept", row.GridLimited, 1)
			continue
		}
		check("placeholder limitation corrected", row.GridLimited, 0)
		if row.GridPowerLimit != nil {
			t.Errorf("placeholder limit must be removed, got %v", *row.GridPowerLimit)
		}
	}
}
