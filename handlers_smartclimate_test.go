package main

import "testing"

func TestCategorizeDevice(t *testing.T) {
	for _, tt := range []struct {
		deviceType, model, want string
	}{
		{"zigbee", "E3_RoomSensor_25", "climate_sensors_e3"}, // #295
		{"zigbee", "CS_generic_1", "climate_sensors"},
		{"zigbee", "E3_RadiatorActuator_10", "radiator_thermostats"},
		{"heating", "E3_Vitocal_14", ""},
	} {
		if got := categorizeDevice(tt.deviceType, tt.model); got != tt.want {
			t.Errorf("categorizeDevice(%q, %q) = %q, want %q", tt.deviceType, tt.model, got, tt.want)
		}
	}
}
