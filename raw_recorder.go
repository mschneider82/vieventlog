package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"
)

type RecordedRawSnapshot struct {
	Timestamp      string      `json:"timestamp"`
	InstallationID string      `json:"installationId"`
	GatewaySerial  string      `json:"gatewaySerial"`
	DeviceID       string      `json:"deviceId"`
	DeviceName     string      `json:"deviceName,omitempty"`
	DeviceType     string      `json:"deviceType,omitempty"`
	ModelID        string      `json:"modelId,omitempty"`
	RawFeatures    interface{} `json:"rawFeatures"`
}

type deviceMetaInfo struct {
	DeviceType string
	ModelID    string
	LocalName  string
}

var (
	recordedRawMutex sync.RWMutex
	recordedRawMap   = make(map[string]RecordedRawSnapshot)
)

// recordRawFeatures record or update latest data from API-call for each device (no additional API-calls)
func recordRawFeatures(installationID, gatewaySerial, deviceID string, rawFeatures interface{}) {
	recordedRawMutex.Lock()
	defer recordedRawMutex.Unlock()

	key := fmt.Sprintf("%s:%s:%s", installationID, gatewaySerial, deviceID)
	recordedRawMap[key] = RecordedRawSnapshot{
		Timestamp:      time.Now().UTC().Format(time.RFC3339),
		InstallationID: installationID,
		GatewaySerial:  gatewaySerial,
		DeviceID:       deviceID,
		RawFeatures:    rawFeatures,
	}
}

// lookupDeviceMetadata get DeviceType, ModelID and local name from account-settings
func lookupDeviceMetadata() map[string]deviceMetaInfo {
	metaMap := make(map[string]deviceMetaInfo)
	accounts, err := GetActiveAccounts()
	if err != nil {
		return metaMap
	}
	for _, acc := range accounts {
		token, err := ensureAccountAuthenticated(acc)
		if err != nil || token == nil {
			continue
		}
		for instID, inst := range token.Installations {
			for _, gw := range inst.Gateways {
				for _, dev := range gw.Devices {
					key := fmt.Sprintf("%s:%s:%s", instID, gw.Serial, dev.DeviceID)
					localName := ""
					if acc.DeviceSettings != nil {
						if settings, ok := acc.DeviceSettings[key]; ok && settings.Name != "" {
							localName = settings.Name
						}
					}
					metaMap[key] = deviceMetaInfo{
						DeviceType: dev.DeviceType,
						ModelID:    dev.ModelID,
						LocalName:  localName,
					}
				}
			}
		}
	}
	return metaMap
}

// extractDeviceNameFromFeatures get Feature "device.name" from RawFeatures
func extractDeviceNameFromFeatures(rawFeatures interface{}) string {
	features, ok := rawFeatures.([]Feature)
	if !ok {
		return ""
	}
	for _, f := range features {
		if f.Feature == "device.name" {
			if nameProp, ok := f.Properties["name"].(map[string]interface{}); ok {
				if nameStr, ok := nameProp["value"].(string); ok {
					return nameStr
				}
			}
		}
	}
	return ""
}

// rawFeaturesExportHandler provides lates RawFeatures-data for each recorded device including name and type
func rawFeaturesExportHandler(w http.ResponseWriter, r *http.Request) {
	metaMap := lookupDeviceMetadata()

	recordedRawMutex.RLock()
	exportList := make([]RecordedRawSnapshot, 0, len(recordedRawMap))
	for key, entry := range recordedRawMap {
		if meta, ok := metaMap[key]; ok {
			entry.DeviceType = meta.DeviceType
			entry.ModelID = meta.ModelID
			entry.DeviceName = meta.LocalName
		}
		if entry.DeviceName == "" {
			entry.DeviceName = extractDeviceNameFromFeatures(entry.RawFeatures)
		}
		exportList = append(exportList, entry)
	}
	recordedRawMutex.RUnlock()

	sort.Slice(exportList, func(i, j int) bool {
		return exportList[i].DeviceID < exportList[j].DeviceID
	})

	filename := fmt.Sprintf("viessmann-raw-features-%s.json", time.Now().Format("2006-01-02_15-04-05"))
	w.Header().Set("Cache-Control", "no-store, no-cache, must-revalidate")
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", filename))

	encoder := json.NewEncoder(w)
	encoder.SetIndent("", "  ")
	_ = encoder.Encode(exportList)
}

type ZigbeeTopologyEntry struct {
	DeviceID       string `json:"deviceId"`
	ZigbeeIEEE     string `json:"zigbeeIeee"`
	DeviceName     string `json:"deviceName"`
	ModelID        string `json:"modelId,omitempty"`
	ParentID       string `json:"parentId"`
	MasterName     string `json:"masterName"`
	SignalStrength *int   `json:"signalStrength,omitempty"`
	ParentRX       *int   `json:"parentRx,omitempty"`
	ParentTX       *int   `json:"parentTx,omitempty"`
}

type ZigbeeTopologyResponse struct {
	CoordinatorName string                `json:"coordinatorName"`
	Devices         []ZigbeeTopologyEntry `json:"devices"`
}

// findCoordinatorName get name and model of main zigbee-coordinator (e.g. Vitocal / Vitodens)
func findCoordinatorName(metaMap map[string]deviceMetaInfo) string {
	for key, meta := range metaMap {
		parts := strings.Split(key, ":")
		devID := ""
		if len(parts) == 3 {
			devID = parts[2]
		}
		if devID == "0" || strings.ToLower(meta.DeviceType) == "heating" {
			if meta.LocalName != "" && meta.LocalName != "0" {
				return meta.LocalName
			}
			if meta.ModelID != "" {
				return meta.ModelID
			}
		}
	}
	return "Zentrale / Koordinator"
}

// extractZigbeeMetrics get parent.id, LQI, RX und TX from RawFeatures
func extractZigbeeMetrics(rawFeatures interface{}) (parentID string, lqi, rx, tx *int) {
	features, ok := rawFeatures.([]Feature)
	if !ok {
		return "", nil, nil, nil
	}

	for _, f := range features {
		switch f.Feature {
		case "device.zigbee.parent.id":
			if valObj, ok := f.Properties["value"].(map[string]interface{}); ok {
				if strVal, ok := valObj["value"].(string); ok {
					parentID = strings.ToLower(strings.TrimSpace(strVal))
				}
			}

		case "device.zigbee.lqi":
			if strObj, ok := f.Properties["strength"].(map[string]interface{}); ok {
				if val, ok := strObj["value"].(float64); ok {
					intVal := int(val)
					lqi = &intVal
				}
			}

		case "device.zigbee.parent.rx":
			if valObj, ok := f.Properties["value"].(map[string]interface{}); ok {
				if val, ok := valObj["value"].(float64); ok {
					intVal := int(val)
					rx = &intVal
				}
			}

		case "device.zigbee.parent.tx":
			if valObj, ok := f.Properties["value"].(map[string]interface{}); ok {
				if val, ok := valObj["value"].(float64); ok {
					intVal := int(val)
					tx = &intVal
				}
			}
		}
	}

	return parentID, lqi, rx, tx
}

// collectZigbeeTopology get current zigbee topology from memory
func collectZigbeeTopology(metaMap map[string]deviceMetaInfo, coordinatorName string) []ZigbeeTopologyEntry {
	recordedRawMutex.RLock()
	namesByID := make(map[string]string)
	for key, entry := range recordedRawMap {
		name := ""
		if meta, ok := metaMap[key]; ok && meta.LocalName != "" {
			name = meta.LocalName
		}
		if name == "" {
			name = extractDeviceNameFromFeatures(entry.RawFeatures)
		}
		if name == "" {
			name = entry.DeviceID
		}

		lowerID := strings.ToLower(entry.DeviceID)
		namesByID[lowerID] = name
		if strings.HasPrefix(lowerID, "zigbee-") {
			namesByID[strings.TrimPrefix(lowerID, "zigbee-")] = name
		}
	}

	var topology []ZigbeeTopologyEntry
	for key, entry := range recordedRawMap {
		meta := metaMap[key]
		lowerID := strings.ToLower(entry.DeviceID)
		isZigbee := strings.Contains(strings.ToLower(meta.DeviceType), "zigbee") ||
			strings.HasPrefix(lowerID, "zigbee-")
		if !isZigbee {
			continue
		}

		ieee := strings.TrimPrefix(lowerID, "zigbee-")
		parentID, lqi, rx, tx := extractZigbeeMetrics(entry.RawFeatures)

		masterName := coordinatorName
		if parentID != "" {
			if foundName, exists := namesByID[parentID]; exists {
				masterName = foundName
			}
		}

		topology = append(topology, ZigbeeTopologyEntry{
			DeviceID:       entry.DeviceID,
			ZigbeeIEEE:     ieee,
			DeviceName:     namesByID[lowerID],
			ModelID:        meta.ModelID,
			ParentID:       parentID,
			MasterName:     masterName,
			SignalStrength: lqi,
			ParentRX:       rx,
			ParentTX:       tx,
		})
	}
	recordedRawMutex.RUnlock()

	sort.Slice(topology, func(i, j int) bool {
		if topology[i].MasterName != topology[j].MasterName {
			return topology[i].MasterName < topology[j].MasterName
		}
		return topology[i].DeviceName < topology[j].DeviceName
	})

	return topology
}

// zigbeeTopologyHandler provides coordinator-name and all zigbee-connections as JSON
func zigbeeTopologyHandler(w http.ResponseWriter, r *http.Request) {
	metaMap := lookupDeviceMetadata()
	coordinatorName := findCoordinatorName(metaMap)
	topology := collectZigbeeTopology(metaMap, coordinatorName)

	resp := ZigbeeTopologyResponse{
		CoordinatorName: coordinatorName,
		Devices:         topology,
	}

	w.Header().Set("Cache-Control", "no-store, no-cache, must-revalidate")
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	encoder := json.NewEncoder(w)
	encoder.SetIndent("", "  ")
	_ = encoder.Encode(resp)
}
