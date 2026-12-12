package main

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"sort"
	"strings"
)

// ============================================================================
// House structure: installation -> areas -> devices
// ============================================================================

// StructureDevice is one device of a house as shown in navigation and overview
type StructureDevice struct {
	DeviceID      string `json:"deviceId"`
	GatewaySerial string `json:"gatewaySerial"`
	DeviceType    string `json:"deviceType"`
	ModelID       string `json:"modelId"`
	Name          string `json:"name"`
	// Embedded marks a ventilation unit whose features are part of a heat generator
	Embedded bool `json:"embedded,omitempty"`
}

// StructureArea groups the devices of a house that are shown on one page
type StructureArea struct {
	Kind    string            `json:"kind"` // heating, rooms, ventilation, energy
	Devices []StructureDevice `json:"devices"`
}

// StructureGateway is one communication unit of a house
type StructureGateway struct {
	Serial  string `json:"serial"`
	Version string `json:"version,omitempty"`
}

// StructureHouse is one installation with its devices grouped into areas
type StructureHouse struct {
	InstallationID string `json:"installationId"`
	// AccountID is the account the house belongs to, for the device settings
	AccountID string             `json:"accountId,omitempty"`
	Name      string             `json:"name"`
	Location  string             `json:"location"`
	Areas     []StructureArea    `json:"areas"`
	Gateways  []StructureGateway `json:"gateways"`
	// Other holds devices without a page of their own (gateway, energy manager, ...)
	Other []StructureDevice `json:"other"`
	// Absent lists the areas this house certainly does not have. An area that is in
	// neither Areas nor Absent is unknown, e.g. ventilation before features were loaded.
	Absent []string `json:"absent"`
}

// StructureResponse is the response of GET /api/structure
type StructureResponse struct {
	Houses []StructureHouse `json:"houses"`
}

// structureAreaKinds lists the areas in display order
var structureAreaKinds = []string{"heating", "rooms", "ventilation", "energy"}

// authenticatedInstallations logs in the active accounts (or the legacy credentials)
// and returns all known installations together with the account that owns each one.
func authenticatedInstallations() (map[string]*Installation, map[string]string) {
	// Get active accounts and ensure they're authenticated
	activeAccounts, err := GetActiveAccounts()
	if err == nil && len(activeAccounts) > 0 {
		// Authenticate all active accounts to populate accountTokens
		for _, account := range activeAccounts {
			_, err := ensureAccountAuthenticated(account)
			if err != nil {
				log.Printf("Warning: Failed to authenticate account %s for devices: %v\n", account.Email, err)
			}
		}
	} else if err == nil && len(activeAccounts) == 0 {
		// Fallback to legacy system
		if currentCreds != nil {
			if err := ensureAuthenticated(); err != nil {
				log.Printf("Warning: Failed to authenticate legacy credentials: %v\n", err)
			}
		}
	}

	// Build a unified installations map from all account tokens
	// Track which account owns each installation
	allInstallations := make(map[string]*Installation)
	installationToAccount := make(map[string]string) // installationID -> accountID

	accountsMutex.RLock()
	for accountID, token := range accountTokens {
		for id, installation := range token.Installations {
			allInstallations[id] = installation
			installationToAccount[id] = accountID
		}
	}
	accountsMutex.RUnlock()

	// Also include legacy installations
	for id, installation := range installations {
		if _, exists := allInstallations[id]; !exists {
			allInstallations[id] = installation
			// Legacy installations don't have an account ID
			installationToAccount[id] = ""
		}
	}

	return allInstallations, installationToAccount
}

// structureAreaOf returns the area whose page shows a device, or "" if none does.
// It uses the same rules as the pages themselves.
func structureAreaOf(deviceType, modelID string) string {
	switch {
	case isSupportedDashboardDeviceType(deviceType):
		return "heating"
	case categorizeDevice(deviceType, modelID) != "":
		return "rooms"
	case deviceType == "electricityStorage" || deviceType == "vehicleChargingStation":
		return "energy"
	case isVitoventDevice(deviceType, modelID):
		return "ventilation"
	}
	return ""
}

// deviceOrder holds what sets the place of a device in a list
type deviceOrder struct {
	deviceType, modelID, gatewaySerial, deviceID string
}

// rank puts the heat pump first: in a hybrid system it carries most of the load, so the heating
// page opens with it and the overview lists it first. Then the other heat generators, then the
// remaining units (system controller, indoor and outdoor unit).
func (d deviceOrder) rank() int {
	switch {
	case d.deviceType == "heating" && strings.Contains(strings.ToLower(d.modelID), "vitocal"):
		return 0
	case d.deviceType == "heating":
		return 1
	}
	return 2
}

// before reports whether d comes before other. The API lists gateways and devices in no fixed
// order, so model, gateway and device decide the rest.
func (d deviceOrder) before(other deviceOrder) bool {
	if a, b := d.rank(), other.rank(); a != b {
		return a < b
	}
	if d.modelID != other.modelID {
		return d.modelID < other.modelID
	}
	if d.gatewaySerial != other.gatewaySerial {
		return d.gatewaySerial < other.gatewaySerial
	}
	return d.deviceID < other.deviceID
}

// hasVentilationFeatures reports whether a device carries ventilation features,
// as a Vitovent 300-F built into a heat pump does
func hasVentilationFeatures(features *DeviceFeatures) bool {
	for _, feature := range features.RawFeatures {
		if strings.HasPrefix(feature.Feature, "ventilation.") || feature.Feature == "ventilation" {
			return true
		}
	}
	return false
}

// buildStructureHouse groups the devices of an installation into areas.
// cached returns the features of a device if they were already loaded, otherwise nil.
func buildStructureHouse(installationID string, installation *Installation, cached func(gatewaySerial, deviceID string) *DeviceFeatures) StructureHouse {
	house := StructureHouse{
		InstallationID: installationID,
		Areas:          []StructureArea{},
		Gateways:       []StructureGateway{},
		Other:          []StructureDevice{},
		Absent:         []string{},
	}
	if installation == nil {
		return house
	}

	house.Name = installation.Description
	if installation.Address.City != "" {
		house.Location = strings.TrimSpace(fmt.Sprintf("%s %s, %s %s",
			installation.Address.Street,
			installation.Address.HouseNumber,
			installation.Address.Zip,
			installation.Address.City))
	}

	devicesByKind := make(map[string][]StructureDevice)
	// The ventilation page also finds units that only show up as features of another
	// device. Whether such a unit exists is only known once those features were loaded.
	ventilationKnown := true

	for _, gateway := range installation.Gateways {
		house.Gateways = append(house.Gateways, StructureGateway{Serial: gateway.Serial, Version: gateway.Version})

		for _, gwDevice := range gateway.Devices {
			features := cached(gateway.Serial, gwDevice.DeviceID)

			device := StructureDevice{
				DeviceID:      gwDevice.DeviceID,
				GatewaySerial: gateway.Serial,
				DeviceType:    gwDevice.DeviceType,
				ModelID:       gwDevice.ModelID,
				Name:          gwDevice.ModelID,
			}
			if name := deviceNameFromFeatures(features); name != "" {
				device.Name = name
			}

			kind := structureAreaOf(gwDevice.DeviceType, gwDevice.ModelID)
			if kind == "heating" || kind == "" {
				if features == nil {
					ventilationKnown = false
				} else if hasVentilationFeatures(features) {
					embedded := device
					embedded.Embedded = true
					devicesByKind["ventilation"] = append(devicesByKind["ventilation"], embedded)
				}
			}

			if kind == "" {
				house.Other = append(house.Other, device)
				continue
			}
			devicesByKind[kind] = append(devicesByKind[kind], device)
		}
	}

	heating := devicesByKind["heating"]
	sort.SliceStable(heating, func(i, j int) bool {
		return deviceOrder{heating[i].DeviceType, heating[i].ModelID, heating[i].GatewaySerial, heating[i].DeviceID}.
			before(deviceOrder{heating[j].DeviceType, heating[j].ModelID, heating[j].GatewaySerial, heating[j].DeviceID})
	})

	for _, kind := range structureAreaKinds {
		devices := devicesByKind[kind]
		if len(devices) > 0 {
			house.Areas = append(house.Areas, StructureArea{Kind: kind, Devices: devices})
			continue
		}
		if kind != "ventilation" || ventilationKnown {
			house.Absent = append(house.Absent, kind)
		}
	}

	return house
}

// structureHandler handles GET /api/structure
// Returns all installations ("houses") with their devices grouped into areas.
// It only uses data that is already loaded, so the navigation can call it on
// every page without additional requests to the Viessmann API.
func structureHandler(w http.ResponseWriter, r *http.Request) {
	allInstallations, owners := authenticatedInstallations()

	houses := make([]StructureHouse, 0, len(allInstallations))
	for installationID, installation := range allInstallations {
		house := buildStructureHouse(installationID, installation, func(gatewaySerial, deviceID string) *DeviceFeatures {
			featuresCacheMutex.RLock()
			defer featuresCacheMutex.RUnlock()
			return featuresCache[fmt.Sprintf("%s:%s:%s", installationID, gatewaySerial, deviceID)]
		})
		house.AccountID = owners[installationID]
		houses = append(houses, house)
	}

	// Map iteration is random: keep the order of the houses stable
	sort.Slice(houses, func(i, j int) bool {
		if houses[i].Name != houses[j].Name {
			return houses[i].Name < houses[j].Name
		}
		return houses[i].InstallationID < houses[j].InstallationID
	})

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(StructureResponse{Houses: houses})
}
