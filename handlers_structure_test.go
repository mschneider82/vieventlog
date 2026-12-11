package main

import (
	"reflect"
	"testing"
)

func structureTestInstallation() *Installation {
	installation := &Installation{
		Description: "Zuhause",
		Gateways: []Gateway{
			{Serial: "GW1", Version: "1.2.3", Devices: []GatewayDevice{
				{DeviceID: "0", DeviceType: "heating", ModelID: "E3_Vitocal_16"},
				{DeviceID: "gateway", DeviceType: "tcu", ModelID: "E3_TCU41_x04"},
				{DeviceID: "zigbee-1", DeviceType: "zigbee", ModelID: "zigbee_Smart_Device_eTRV_generic_50"},
			}},
			{Serial: "GW2", Devices: []GatewayDevice{
				{DeviceID: "0", DeviceType: "heating", ModelID: "E3_Vitodens_200_0421"},
				{DeviceID: "ess", DeviceType: "electricityStorage", ModelID: "E3_VitoCharge_05"},
			}},
		},
	}
	installation.Address.Street = "Musterweg"
	installation.Address.HouseNumber = "3"
	installation.Address.Zip = "12345"
	installation.Address.City = "Musterstadt"
	return installation
}

func structureAreaKindsOf(house StructureHouse) []string {
	kinds := []string{}
	for _, area := range house.Areas {
		kinds = append(kinds, area.Kind)
	}
	return kinds
}

func TestBuildStructureHouseGroupsDevices(t *testing.T) {
	noCache := func(gatewaySerial, deviceID string) *DeviceFeatures { return nil }
	house := buildStructureHouse("42", structureTestInstallation(), noCache)

	if house.Name != "Zuhause" || house.Location != "Musterweg 3, 12345 Musterstadt" {
		t.Errorf("unexpected name/location: %q / %q", house.Name, house.Location)
	}
	if got, want := structureAreaKindsOf(house), []string{"heating", "rooms", "energy"}; !reflect.DeepEqual(got, want) {
		t.Errorf("areas = %v, want %v", got, want)
	}
	if got := len(house.Areas[0].Devices); got != 2 {
		t.Errorf("heating devices = %d, want 2 (one per gateway)", got)
	}
	if len(house.Other) != 1 || house.Other[0].DeviceType != "tcu" {
		t.Errorf("other = %+v, want only the gateway device", house.Other)
	}
	if len(house.Gateways) != 2 {
		t.Errorf("gateways = %d, want 2", len(house.Gateways))
	}
	// Without loaded features nobody knows whether a ventilation unit is built in
	if len(house.Absent) != 0 {
		t.Errorf("absent = %v, want none while ventilation is unknown", house.Absent)
	}
}

func TestBuildStructureHouseVentilation(t *testing.T) {
	plain := &DeviceFeatures{RawFeatures: []Feature{{Feature: "heating.sensors.temperature.outside"}}}
	withVentilation := &DeviceFeatures{
		RawFeatures: []Feature{{Feature: "ventilation.operating.modes.active"}},
		Other:       map[string]FeatureValue{"device.name": {Type: "string", Value: "Keller"}},
	}

	tests := []struct {
		name         string
		heatPump     *DeviceFeatures
		wantAbsent   []string
		wantEmbedded bool
	}{
		{"features loaded, no ventilation", plain, []string{"ventilation"}, false},
		{"ventilation built into the heat pump", withVentilation, []string{}, true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			cached := func(gatewaySerial, deviceID string) *DeviceFeatures {
				if gatewaySerial == "GW1" && deviceID == "0" {
					return tt.heatPump
				}
				return plain
			}
			house := buildStructureHouse("42", structureTestInstallation(), cached)

			if !reflect.DeepEqual(house.Absent, tt.wantAbsent) {
				t.Errorf("absent = %v, want %v", house.Absent, tt.wantAbsent)
			}

			var ventilation []StructureDevice
			for _, area := range house.Areas {
				if area.Kind == "ventilation" {
					ventilation = area.Devices
				}
			}
			if tt.wantEmbedded {
				if len(ventilation) != 1 || !ventilation[0].Embedded || ventilation[0].Name != "Keller" {
					t.Errorf("ventilation = %+v, want the heat pump as embedded unit named Keller", ventilation)
				}
			} else if len(ventilation) != 0 {
				t.Errorf("ventilation = %+v, want none", ventilation)
			}
		})
	}
}

func TestBuildStructureHouseWithoutInstallation(t *testing.T) {
	house := buildStructureHouse("42", nil, func(gatewaySerial, deviceID string) *DeviceFeatures { return nil })
	if house.InstallationID != "42" || house.Areas == nil || house.Gateways == nil || house.Other == nil || house.Absent == nil {
		t.Errorf("want empty but non-nil lists, got %+v", house)
	}
}

func TestHeatPumpComesFirst(t *testing.T) {
	noCache := func(gatewaySerial, deviceID string) *DeviceFeatures { return nil }
	installation := structureTestInstallation()
	// The API may list the gateway of the gas boiler first
	installation.Gateways[0], installation.Gateways[1] = installation.Gateways[1], installation.Gateways[0]
	house := buildStructureHouse("42", installation, noCache)

	got := []string{}
	for _, device := range house.Areas[0].Devices {
		got = append(got, device.ModelID)
	}
	if want := []string{"E3_Vitocal_16", "E3_Vitodens_200_0421"}; !reflect.DeepEqual(got, want) {
		t.Errorf("heating devices = %v, want %v", got, want)
	}

	devices := []Device{
		{DeviceType: "outdoorUnit", ModelID: "E3_Vitocal_OU", GatewaySerial: "GW1", DeviceID: "1"},
		{DeviceType: "heating", ModelID: "E3_Vitodens_200_0421", GatewaySerial: "GW2", DeviceID: "0"},
		{DeviceType: "heating", ModelID: "E3_Vitocal_16", GatewaySerial: "GW1", DeviceID: "0"},
	}
	sortDevices(devices)
	if devices[0].ModelID != "E3_Vitocal_16" || devices[1].ModelID != "E3_Vitodens_200_0421" || devices[2].DeviceType != "outdoorUnit" {
		t.Errorf("order = %+v, want heat pump, boiler, outdoor unit", devices)
	}
}
