package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
	"time"
)

func isHeatingCommandTarget(token *AccountToken, installationID, gatewaySerial, deviceID string) bool {
	if token == nil || installationID == "" || deviceID == "" {
		return false
	}
	installation, ok := token.Installations[installationID]
	if !ok || installation == nil {
		return false
	}

	// Only heating devices count: auth.go maps gateway devices (tcu, vitoconnect, hems, EEBus) to ID "0" too,
	// so on E3 gateways the TCU shares the ID with the heat pump
	matches := 0
	for _, gateway := range installation.Gateways {
		if gatewaySerial != "" && gateway.Serial != gatewaySerial {
			continue
		}
		for _, device := range gateway.Devices {
			if device.DeviceID == deviceID && device.DeviceType == "heating" {
				matches++
			}
		}
	}
	return matches == 1
}

func requireHeatingCommandTarget(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		if err != nil {
			http.Error(w, "Failed to read request", http.StatusBadRequest)
			return
		}
		r.Body = io.NopCloser(bytes.NewReader(body))

		var target struct {
			AccountID      string `json:"accountId"`
			InstallationID string `json:"installationId"`
			GatewaySerial  string `json:"gatewaySerial"`
			DeviceID       string `json:"deviceId"`
		}
		if json.Unmarshal(body, &target) != nil || target.AccountID == "" || target.InstallationID == "" || target.DeviceID == "" {
			next(w, r)
			return
		}

		token, exists := getValidAccountToken(target.AccountID)
		if !exists {
			next(w, r)
			return
		}
		if !isHeatingCommandTarget(token, target.InstallationID, target.GatewaySerial, target.DeviceID) {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusForbidden)
			json.NewEncoder(w).Encode(map[string]interface{}{
				"success": false,
				"error":   "Commands are only available for supported heating devices",
			})
			return
		}

		next(w, r)
	}
}

// Device Settings Handlers

func deviceSettingsGetHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	accountID := r.URL.Query().Get("accountId")
	installationID := r.URL.Query().Get("installationId")
	deviceID := r.URL.Query().Get("deviceId")

	if accountID == "" || installationID == "" || deviceID == "" {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(DeviceSettingsResponse{
			Success: false,
			Error:   "accountId, installationId, and deviceId are required",
		})
		return
	}

	deviceKey := fmt.Sprintf("%s_%s", installationID, deviceID)
	settings, err := GetDeviceSettings(accountID, deviceKey)
	if err != nil {
		// No settings found is not an error - return empty settings with success
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(DeviceSettingsResponse{
			Success:                      true,
			UseAirIntakeTemperatureLabel: nil, // nil means auto-detect
			HasHotWaterBuffer:            nil, // nil means auto-detect
		})
		return
	}

	// Set default correction factor if not set
	correctionFactor := settings.CompressorPowerCorrectionFactor
	if correctionFactor == 0 {
		correctionFactor = 1.0
	}
	correctionFactorPtr := &correctionFactor

	// Set default electricity price if not set
	electricityPrice := settings.ElectricityPrice
	if electricityPrice == 0 {
		electricityPrice = 0.30 // Default: 30 cents per kWh
	}
	electricityPricePtr := &electricityPrice

	// Include CyclesPerDayStart if set
	var cyclesPerDayStartPtr *int64
	if settings.CyclesPerDayStart != 0 {
		cyclesPerDayStartPtr = &settings.CyclesPerDayStart
	}

	// Include ShowCyclesPerDay
	showCyclesPerDayPtr := &settings.ShowCyclesPerDay

	// Include ShowRefrigerantVisual (default: true if not set)
	var showRefrigerantVisualPtr *bool
	if settings.ShowRefrigerantVisual != nil {
		showRefrigerantVisualPtr = settings.ShowRefrigerantVisual
	} else {
		defaultTrue := true
		showRefrigerantVisualPtr = &defaultTrue
	}

	// Include UseOtherRefrigerantPic (default: false if not set)
	var useOtherRefrigerantPicPtr *bool
	if settings.UseOtherRefrigerantPic != nil {
		useOtherRefrigerantPicPtr = settings.UseOtherRefrigerantPic
	} else {
		defaultFalse := false
		useOtherRefrigerantPicPtr = &defaultFalse
	}

	// Schedules are shown by default
	defaultTrue := true
	showDhwSchedulePtr := &defaultTrue
	if settings.ShowDhwSchedule != nil {
		showDhwSchedulePtr = settings.ShowDhwSchedule
	}
	showCirculationSchedulePtr := &defaultTrue
	if settings.ShowCirculationSchedule != nil {
		showCirculationSchedulePtr = settings.ShowCirculationSchedule
	}
	// Consumption statistics of the Viessmann API are shown by default (#305)
	showApiConsumptionPtr := &defaultTrue
	if settings.ShowApiConsumption != nil {
		showApiConsumptionPtr = settings.ShowApiConsumption
	}
	// Factor for the shown compressor speed, 1.00 if not set (#308)
	speedFactor := 1.0
	if settings.CompressorSpeedFactor > 0 {
		speedFactor = settings.CompressorSpeedFactor
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(DeviceSettingsResponse{
		Success:                         true,
		CompressorRpmMin:                settings.CompressorRpmMin,
		CompressorRpmMax:                settings.CompressorRpmMax,
		CompressorPowerCorrectionFactor: correctionFactorPtr,
		ElectricityPrice:                electricityPricePtr,
		UseAirIntakeTemperatureLabel:    settings.UseAirIntakeTemperatureLabel,
		HasHotWaterBuffer:               settings.HasHotWaterBuffer,
		CyclesPerDayStart:               cyclesPerDayStartPtr,
		ShowCyclesPerDay:                showCyclesPerDayPtr,
		ShowRefrigerantVisual:           showRefrigerantVisualPtr,
		UseOtherRefrigerantPic:          useOtherRefrigerantPicPtr,
		PlantSchema:                     settings.PlantSchema,
		ShowDhwSchedule:                 showDhwSchedulePtr,
		ShowCirculationSchedule:         showCirculationSchedulePtr,
		ShowApiConsumption:              showApiConsumptionPtr,
		CompressorSpeedFactor:           &speedFactor,
	})
}

func deviceSettingsSetHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req DeviceSettingsRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(DeviceSettingsResponse{
			Success: false,
			Error:   "Invalid request: " + err.Error(),
		})
		return
	}

	if req.AccountID == "" || req.InstallationID == "" || req.DeviceID == "" {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(DeviceSettingsResponse{
			Success: false,
			Error:   "accountId, installationId, and deviceId are required",
		})
		return
	}

	deviceKey := fmt.Sprintf("%s_%s", req.InstallationID, req.DeviceID)

	// Get or create device settings to preserve existing values
	settings, err := GetDeviceSettings(req.AccountID, deviceKey)
	if err != nil {
		settings = &DeviceSettings{}
	}

	// Update fields from request
	settings.CompressorRpmMin = req.CompressorRpmMin
	settings.CompressorRpmMax = req.CompressorRpmMax
	if req.CompressorPowerCorrectionFactor != nil {
		settings.CompressorPowerCorrectionFactor = *req.CompressorPowerCorrectionFactor
	} else {
		// Default to 1.0 if not provided
		settings.CompressorPowerCorrectionFactor = 1.0
	}
	if req.ElectricityPrice != nil {
		settings.ElectricityPrice = *req.ElectricityPrice
	} else {
		// Default to 0.30 EUR/kWh if not provided
		settings.ElectricityPrice = 0.30
	}
	if req.UseAirIntakeTemperatureLabel != nil {
		settings.UseAirIntakeTemperatureLabel = req.UseAirIntakeTemperatureLabel
	}
	if req.HasHotWaterBuffer != nil {
		settings.HasHotWaterBuffer = req.HasHotWaterBuffer
	}
	if req.CyclesPerDayStart != nil {
		settings.CyclesPerDayStart = *req.CyclesPerDayStart
	}
	if req.ShowCyclesPerDay != nil {
		settings.ShowCyclesPerDay = *req.ShowCyclesPerDay
	}
	if req.ShowRefrigerantVisual != nil {
		settings.ShowRefrigerantVisual = req.ShowRefrigerantVisual
	}
	if req.UseOtherRefrigerantPic != nil {
		settings.UseOtherRefrigerantPic = req.UseOtherRefrigerantPic
	}
	if req.ShowApiConsumption != nil {
		settings.ShowApiConsumption = req.ShowApiConsumption
	}
	if req.CompressorSpeedFactor != nil {
		if *req.CompressorSpeedFactor < 0.1 || *req.CompressorSpeedFactor > 10 {
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(DeviceSettingsResponse{
				Success: false,
				Error:   "Drehzahlfaktor muss zwischen 0.10 und 10.00 liegen",
			})
			return
		}
		settings.CompressorSpeedFactor = *req.CompressorSpeedFactor
	}
	if req.PlantSchema != nil {
		schema, ok := normalizePlantSchema(*req.PlantSchema)
		if !ok {
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(DeviceSettingsResponse{
				Success: false,
				Error:   "Unbekanntes Anlagenschema: " + *req.PlantSchema,
			})
			return
		}
		settings.PlantSchema = schema
	}
	if req.ShowDhwSchedule != nil {
		settings.ShowDhwSchedule = req.ShowDhwSchedule
	}
	if req.ShowCirculationSchedule != nil {
		settings.ShowCirculationSchedule = req.ShowCirculationSchedule
	}
	if err := SetDeviceSettings(req.AccountID, deviceKey, settings); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(DeviceSettingsResponse{
			Success: false,
			Error:   "Failed to save settings: " + err.Error(),
		})
		return
	}

	logMsg := fmt.Sprintf("Device settings saved for %s (account: %s): min=%d, max=%d, powerCorrectionFactor=%.2f, electricityPrice=%.2f",
		deviceKey, req.AccountID, req.CompressorRpmMin, req.CompressorRpmMax, settings.CompressorPowerCorrectionFactor, settings.ElectricityPrice)
	if req.UseAirIntakeTemperatureLabel != nil {
		logMsg += fmt.Sprintf(", useAirIntakeLabel=%v", *req.UseAirIntakeTemperatureLabel)
	}
	if req.HasHotWaterBuffer != nil {
		logMsg += fmt.Sprintf(", hasHotWaterBuffer=%v", *req.HasHotWaterBuffer)
	}
	log.Println(logMsg)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(DeviceSettingsResponse{Success: true})
}

func deviceSettingsDeleteHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req DeviceSettingsRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(DeviceSettingsResponse{
			Success: false,
			Error:   "Invalid request: " + err.Error(),
		})
		return
	}

	if req.AccountID == "" || req.InstallationID == "" || req.DeviceID == "" {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(DeviceSettingsResponse{
			Success: false,
			Error:   "accountId, installationId, and deviceId are required",
		})
		return
	}

	deviceKey := fmt.Sprintf("%s_%s", req.InstallationID, req.DeviceID)

	if err := DeleteDeviceSettings(req.AccountID, deviceKey); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(DeviceSettingsResponse{
			Success: false,
			Error:   "Failed to delete settings: " + err.Error(),
		})
		return
	}

	log.Printf("Device settings deleted for %s (account: %s)\n", deviceKey, req.AccountID)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(DeviceSettingsResponse{Success: true})
}

// Hybrid Pro Control Handlers

func hybridProControlGetHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	accountID := r.URL.Query().Get("accountId")
	installationID := r.URL.Query().Get("installationId")
	deviceID := r.URL.Query().Get("deviceId")

	if accountID == "" || installationID == "" || deviceID == "" {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(HybridProControlResponse{
			Success: false,
			Error:   "accountId, installationId, and deviceId are required",
		})
		return
	}

	deviceKey := fmt.Sprintf("%s_%s", installationID, deviceID)
	settings, err := GetDeviceSettings(accountID, deviceKey)
	if err != nil {
		// No settings found is not an error - return empty response
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(HybridProControlResponse{
			Success: true,
		})
		return
	}

	w.Header().Set("Content-Type", "application/json")
	if settings.HybridProControl != nil {
		json.NewEncoder(w).Encode(HybridProControlResponse{
			Success:  true,
			Settings: settings.HybridProControl,
		})
	} else {
		json.NewEncoder(w).Encode(HybridProControlResponse{
			Success: true,
		})
	}
}

func hybridProControlSetHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req HybridProControlRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(HybridProControlResponse{
			Success: false,
			Error:   "Invalid request: " + err.Error(),
		})
		return
	}

	if req.AccountID == "" || req.InstallationID == "" || req.DeviceID == "" {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(HybridProControlResponse{
			Success: false,
			Error:   "accountId, installationId, and deviceId are required",
		})
		return
	}

	deviceKey := fmt.Sprintf("%s_%s", req.InstallationID, req.DeviceID)

	// Get or create device settings
	settings, err := GetDeviceSettings(req.AccountID, deviceKey)
	if err != nil {
		settings = &DeviceSettings{}
	}

	// Update hybrid pro control settings
	settings.HybridProControl = &req.Settings

	if err := SetDeviceSettings(req.AccountID, deviceKey, settings); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(HybridProControlResponse{
			Success: false,
			Error:   "Failed to save settings: " + err.Error(),
		})
		return
	}

	log.Printf("Hybrid Pro Control settings saved for %s (account: %s): strategy=%s, electricity=%.3f/%.3f, fossil=%.3f/%.3f\n",
		deviceKey, req.AccountID, req.Settings.ControlStrategy,
		req.Settings.ElectricityPriceLow, req.Settings.ElectricityPriceNormal,
		req.Settings.FossilPriceLow, req.Settings.FossilPriceNormal)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(HybridProControlResponse{
		Success:  true,
		Settings: &req.Settings,
	})
}

// DHW (Domestic Hot Water) Control Handlers

func dhwModeSetHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req struct {
		AccountID      string `json:"accountId"`
		InstallationID string `json:"installationId"`
		GatewaySerial  string `json:"gatewaySerial"`
		DeviceID       string `json:"deviceId"`
		Mode           string `json:"mode"` // eco, comfort, off
	}

	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Invalid request: " + err.Error(),
		})
		return
	}

	// Validate required fields
	if req.AccountID == "" || req.InstallationID == "" || req.GatewaySerial == "" || req.DeviceID == "" || req.Mode == "" {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "accountId, installationId, gatewaySerial, deviceId, and mode are required",
		})
		return
	}

	// Validate mode
	validModes := map[string]bool{
		"efficient":               true,
		"efficientWithMinComfort": true,
		"balanced":                true,
		"off":                     true,
	}
	if !validModes[req.Mode] {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Invalid mode. Must be one of: efficient, efficientWithMinComfort, balanced, off",
		})
		return
	}

	// Get access token for the account
	token, exists := getValidAccountToken(req.AccountID)

	if !exists {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Account not found or not authenticated",
		})
		return
	}

	// Build Viessmann API URL
	url := fmt.Sprintf("https://api.viessmann-climatesolutions.com/iot/v2/features/installations/%s/gateways/%s/devices/%s/features/heating.dhw.operating.modes.active/commands/setMode",
		req.InstallationID, req.GatewaySerial, req.DeviceID)

	// Prepare request body
	requestBody := map[string]string{
		"mode": req.Mode,
	}
	jsonBody, err := json.Marshal(requestBody)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to create request: " + err.Error(),
		})
		return
	}

	// Make API call
	client := &http.Client{Timeout: 30 * time.Second}
	httpReq, err := NewRequest(http.MethodPost, url, strings.NewReader(string(jsonBody)))
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to create request: " + err.Error(),
		})
		return
	}

	httpReq.Header.Set("Authorization", "Bearer "+token.AccessToken)
	httpReq.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(httpReq)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to call Viessmann API: " + err.Error(),
		})
		return
	}
	defer resp.Body.Close()

	// Check response status
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusNoContent {
		bodyBytes, _ := io.ReadAll(resp.Body)
		log.Printf("Viessmann API error: status=%d, body=%s", resp.StatusCode, string(bodyBytes))
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   fmt.Sprintf("Viessmann API returned status %d: %s", resp.StatusCode, string(bodyBytes)),
		})
		return
	}

	log.Printf("DHW mode changed to '%s' for device %s (account: %s)", req.Mode, req.DeviceID, req.AccountID)

	// Clear features cache to force refresh
	featuresCacheMutex.Lock()
	cacheKey := fmt.Sprintf("%s:%s:%s", req.InstallationID, req.GatewaySerial, req.DeviceID)
	delete(featuresCache, cacheKey)
	featuresCacheMutex.Unlock()

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success": true,
	})
}

func dhwTemperatureSetHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req struct {
		AccountID      string  `json:"accountId"`
		InstallationID string  `json:"installationId"`
		GatewaySerial  string  `json:"gatewaySerial"`
		DeviceID       string  `json:"deviceId"`
		Temperature    float64 `json:"temperature"`
	}

	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Invalid request: " + err.Error(),
		})
		return
	}

	// Validate required fields
	if req.AccountID == "" || req.InstallationID == "" || req.GatewaySerial == "" || req.DeviceID == "" {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "accountId, installationId, gatewaySerial, deviceId, and temperature are required",
		})
		return
	}

	// Get access token for the account
	token, exists := getValidAccountToken(req.AccountID)

	if !exists {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Account not found or not authenticated",
		})
		return
	}

	// Build Viessmann API URL
	url := fmt.Sprintf("https://api.viessmann-climatesolutions.com/iot/v2/features/installations/%s/gateways/%s/devices/%s/features/heating.dhw.temperature.main/commands/setTargetTemperature",
		req.InstallationID, req.GatewaySerial, req.DeviceID)

	// Prepare request body
	requestBody := map[string]int{
		"temperature": int(req.Temperature),
	}
	jsonBody, err := json.Marshal(requestBody)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to create request: " + err.Error(),
		})
		return
	}

	// Make API call
	client := &http.Client{Timeout: 30 * time.Second}
	httpReq, err := NewRequest(http.MethodPost, url, strings.NewReader(string(jsonBody)))
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to create request: " + err.Error(),
		})
		return
	}

	httpReq.Header.Set("Authorization", "Bearer "+token.AccessToken)
	httpReq.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(httpReq)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to call Viessmann API: " + err.Error(),
		})
		return
	}
	defer resp.Body.Close()

	// Check response status
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusNoContent {
		bodyBytes, _ := io.ReadAll(resp.Body)
		log.Printf("Viessmann API error: status=%d, body=%s", resp.StatusCode, string(bodyBytes))
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   fmt.Sprintf("Viessmann API returned status %d: %s", resp.StatusCode, string(bodyBytes)),
		})
		return
	}

	log.Printf("DHW temperature changed to %.1f°C for device %s (account: %s)", req.Temperature, req.DeviceID, req.AccountID)

	// Clear features cache to force refresh
	featuresCacheMutex.Lock()
	cacheKey := fmt.Sprintf("%s:%s:%s", req.InstallationID, req.GatewaySerial, req.DeviceID)
	delete(featuresCache, cacheKey)
	featuresCacheMutex.Unlock()

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success": true,
	})
}

func dhwTemperature2SetHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req struct {
		AccountID      string  `json:"accountId"`
		InstallationID string  `json:"installationId"`
		GatewaySerial  string  `json:"gatewaySerial"`
		DeviceID       string  `json:"deviceId"`
		Temperature    float64 `json:"temperature"`
	}

	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Invalid request: " + err.Error(),
		})
		return
	}

	// Validate required fields
	if req.AccountID == "" || req.InstallationID == "" || req.GatewaySerial == "" || req.DeviceID == "" {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "accountId, installationId, gatewaySerial, deviceId, and temperature are required",
		})
		return
	}

	// Get access token for the account
	token, exists := getValidAccountToken(req.AccountID)

	if !exists {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Account not found or not authenticated",
		})
		return
	}

	// Build Viessmann API URL
	url := fmt.Sprintf("https://api.viessmann-climatesolutions.com/iot/v2/features/installations/%s/gateways/%s/devices/%s/features/heating.dhw.temperature.temp2/commands/setTargetTemperature",
		req.InstallationID, req.GatewaySerial, req.DeviceID)

	// Prepare request body
	requestBody := map[string]int{
		"temperature": int(req.Temperature),
	}
	jsonBody, err := json.Marshal(requestBody)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to create request: " + err.Error(),
		})
		return
	}

	// Make API call
	client := &http.Client{Timeout: 30 * time.Second}
	httpReq, err := NewRequest(http.MethodPost, url, strings.NewReader(string(jsonBody)))
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to create request: " + err.Error(),
		})
		return
	}

	httpReq.Header.Set("Authorization", "Bearer "+token.AccessToken)
	httpReq.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(httpReq)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to call Viessmann API: " + err.Error(),
		})
		return
	}
	defer resp.Body.Close()

	// Check response status
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusNoContent {
		bodyBytes, _ := io.ReadAll(resp.Body)
		log.Printf("Viessmann API error: status=%d, body=%s", resp.StatusCode, string(bodyBytes))
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   fmt.Sprintf("Viessmann API returned status %d: %s", resp.StatusCode, string(bodyBytes)),
		})
		return
	}

	log.Printf("DHW temperature 2 changed to %.1f°C for device %s (account: %s)", req.Temperature, req.DeviceID, req.AccountID)

	// Clear features cache to force refresh
	featuresCacheMutex.Lock()
	cacheKey := fmt.Sprintf("%s:%s:%s", req.InstallationID, req.GatewaySerial, req.DeviceID)
	delete(featuresCache, cacheKey)
	featuresCacheMutex.Unlock()

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success": true,
	})
}

func dhwHysteresisSetHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req struct {
		AccountID      string  `json:"accountId"`
		InstallationID string  `json:"installationId"`
		GatewaySerial  string  `json:"gatewaySerial"`
		DeviceID       string  `json:"deviceId"`
		Type           string  `json:"type"` // "on" or "off"
		Value          float64 `json:"value"`
	}

	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Invalid request: " + err.Error(),
		})
		return
	}

	// Validate required fields
	if req.AccountID == "" || req.InstallationID == "" || req.GatewaySerial == "" || req.DeviceID == "" || req.Type == "" {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "accountId, installationId, gatewaySerial, deviceId, type, and value are required",
		})
		return
	}

	// Validate type
	var command string
	if req.Type == "on" {
		command = "setHysteresisSwitchOnValue"
	} else if req.Type == "off" {
		command = "setHysteresisSwitchOffValue"
	} else {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Invalid type. Must be 'on' or 'off'",
		})
		return
	}

	// Get access token for the account
	token, exists := getValidAccountToken(req.AccountID)

	if !exists {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Account not found or not authenticated",
		})
		return
	}

	// Build Viessmann API URL
	url := fmt.Sprintf("https://api.viessmann-climatesolutions.com/iot/v2/features/installations/%s/gateways/%s/devices/%s/features/heating.dhw.temperature.hysteresis/commands/%s",
		req.InstallationID, req.GatewaySerial, req.DeviceID, command)

	// Prepare request body
	requestBody := map[string]float64{
		"hysteresis": req.Value,
	}
	jsonBody, err := json.Marshal(requestBody)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to create request: " + err.Error(),
		})
		return
	}

	// Make API call
	client := &http.Client{Timeout: 30 * time.Second}
	httpReq, err := NewRequest(http.MethodPost, url, strings.NewReader(string(jsonBody)))
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to create request: " + err.Error(),
		})
		return
	}

	httpReq.Header.Set("Authorization", "Bearer "+token.AccessToken)
	httpReq.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(httpReq)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to call Viessmann API: " + err.Error(),
		})
		return
	}
	defer resp.Body.Close()

	// Check response status
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusNoContent {
		bodyBytes, _ := io.ReadAll(resp.Body)
		log.Printf("Viessmann API error: status=%d, body=%s", resp.StatusCode, string(bodyBytes))
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   fmt.Sprintf("Viessmann API returned status %d: %s", resp.StatusCode, string(bodyBytes)),
		})
		return
	}

	log.Printf("DHW hysteresis %s changed to %.1fK for device %s (account: %s)", req.Type, req.Value, req.DeviceID, req.AccountID)

	// Clear features cache to force refresh
	featuresCacheMutex.Lock()
	cacheKey := fmt.Sprintf("%s:%s:%s", req.InstallationID, req.GatewaySerial, req.DeviceID)
	delete(featuresCache, cacheKey)
	featuresCacheMutex.Unlock()

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success": true,
	})
}

func dhwOneTimeChargeHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req struct {
		AccountID      string `json:"accountId"`
		InstallationID string `json:"installationId"`
		GatewaySerial  string `json:"gatewaySerial"`
		DeviceID       string `json:"deviceId"`
	}

	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Invalid request: " + err.Error(),
		})
		return
	}

	// Validate required fields
	if req.AccountID == "" || req.InstallationID == "" || req.GatewaySerial == "" || req.DeviceID == "" {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "accountId, installationId, gatewaySerial, and deviceId are required",
		})
		return
	}

	// Get access token for the account
	token, exists := getValidAccountToken(req.AccountID)

	if !exists {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Account not found or not authenticated",
		})
		return
	}

	// Build Viessmann API URL
	url := fmt.Sprintf("https://api.viessmann-climatesolutions.com/iot/v2/features/installations/%s/gateways/%s/devices/%s/features/heating.dhw.oneTimeCharge/commands/activate",
		req.InstallationID, req.GatewaySerial, req.DeviceID)

	// Prepare empty request body
	requestBody := map[string]interface{}{}
	jsonBody, err := json.Marshal(requestBody)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to create request: " + err.Error(),
		})
		return
	}

	// Make API call
	client := &http.Client{Timeout: 30 * time.Second}
	httpReq, err := NewRequest(http.MethodPost, url, strings.NewReader(string(jsonBody)))
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to create request: " + err.Error(),
		})
		return
	}

	httpReq.Header.Set("Authorization", "Bearer "+token.AccessToken)
	httpReq.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(httpReq)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to call Viessmann API: " + err.Error(),
		})
		return
	}
	defer resp.Body.Close()

	// Check response status
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusNoContent {
		bodyBytes, _ := io.ReadAll(resp.Body)
		log.Printf("Viessmann API error: status=%d, body=%s", resp.StatusCode, string(bodyBytes))
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   fmt.Sprintf("Viessmann API returned status %d: %s", resp.StatusCode, string(bodyBytes)),
		})
		return
	}

	log.Printf("DHW one-time charge activated for device %s (account: %s)", req.DeviceID, req.AccountID)

	// Clear features cache to force refresh
	featuresCacheMutex.Lock()
	cacheKey := fmt.Sprintf("%s:%s:%s", req.InstallationID, req.GatewaySerial, req.DeviceID)
	delete(featuresCache, cacheKey)
	featuresCacheMutex.Unlock()

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success": true,
	})
}

// Heating Control Handlers

func heatingCurveSetHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req struct {
		AccountID      string  `json:"accountId"`
		InstallationID string  `json:"installationId"`
		GatewaySerial  string  `json:"gatewaySerial"`
		DeviceID       string  `json:"deviceId"`
		Circuit        int     `json:"circuit"` // Circuit number, usually 0
		Shift          int     `json:"shift"`
		Slope          float64 `json:"slope"`
	}

	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Invalid request: " + err.Error(),
		})
		return
	}

	// Validate required fields
	if req.AccountID == "" || req.InstallationID == "" || req.GatewaySerial == "" || req.DeviceID == "" {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "accountId, installationId, gatewaySerial, deviceId are required",
		})
		return
	}

	// Get access token for the account
	token, exists := getValidAccountToken(req.AccountID)

	if !exists {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Account not found or not authenticated",
		})
		return
	}

	// Build Viessmann API URL
	url := fmt.Sprintf("https://api.viessmann-climatesolutions.com/iot/v2/features/installations/%s/gateways/%s/devices/%s/features/heating.circuits.%d.heating.curve/commands/setCurve",
		req.InstallationID, req.GatewaySerial, req.DeviceID, req.Circuit)

	// Prepare request body - shift as int, slope as float rounded to 1 decimal
	requestBody := map[string]interface{}{
		"shift": req.Shift,
		"slope": float64(int(req.Slope*10+0.5)) / 10, // Round to 1 decimal
	}
	jsonBody, err := json.Marshal(requestBody)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to create request: " + err.Error(),
		})
		return
	}

	// Make API call
	client := &http.Client{Timeout: 30 * time.Second}
	httpReq, err := NewRequest(http.MethodPost, url, strings.NewReader(string(jsonBody)))
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to create request: " + err.Error(),
		})
		return
	}

	httpReq.Header.Set("Authorization", "Bearer "+token.AccessToken)
	httpReq.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(httpReq)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to call Viessmann API: " + err.Error(),
		})
		return
	}
	defer resp.Body.Close()

	// Check response status
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusNoContent {
		bodyBytes, _ := io.ReadAll(resp.Body)
		log.Printf("Viessmann API error: status=%d, body=%s", resp.StatusCode, string(bodyBytes))
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   fmt.Sprintf("Viessmann API returned status %d: %s", resp.StatusCode, string(bodyBytes)),
		})
		return
	}

	log.Printf("Heating curve changed to shift=%d, slope=%.1f for device %s (account: %s)", req.Shift, req.Slope, req.DeviceID, req.AccountID)

	// Clear features cache to force refresh
	featuresCacheMutex.Lock()
	cacheKey := fmt.Sprintf("%s:%s:%s", req.InstallationID, req.GatewaySerial, req.DeviceID)
	delete(featuresCache, cacheKey)
	featuresCacheMutex.Unlock()

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success": true,
	})
}

func heatingModeSetHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req struct {
		AccountID      string `json:"accountId"`
		InstallationID string `json:"installationId"`
		GatewaySerial  string `json:"gatewaySerial"`
		DeviceID       string `json:"deviceId"`
		Circuit        int    `json:"circuit"` // Circuit number, usually 0
		Mode           string `json:"mode"`    // heating, standby
	}

	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Invalid request: " + err.Error(),
		})
		return
	}

	// Validate required fields
	if req.AccountID == "" || req.InstallationID == "" || req.GatewaySerial == "" || req.DeviceID == "" || req.Mode == "" {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "accountId, installationId, gatewaySerial, deviceId, and mode are required",
		})
		return
	}

	// Validate mode
	validModes := map[string]bool{
		"heating":        true,
		"standby":        true,
		"cooling":        true,
		"heatingCooling": true,
	}
	if !validModes[req.Mode] {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Invalid mode. Must be one of: heating, standby, cooling, heatingCooling",
		})
		return
	}

	// Get access token for the account
	token, exists := getValidAccountToken(req.AccountID)

	if !exists {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Account not found or not authenticated",
		})
		return
	}

	// Build Viessmann API URL
	url := fmt.Sprintf("https://api.viessmann-climatesolutions.com/iot/v2/features/installations/%s/gateways/%s/devices/%s/features/heating.circuits.%d.operating.modes.active/commands/setMode",
		req.InstallationID, req.GatewaySerial, req.DeviceID, req.Circuit)

	// Prepare request body
	requestBody := map[string]string{
		"mode": req.Mode,
	}
	jsonBody, err := json.Marshal(requestBody)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to create request: " + err.Error(),
		})
		return
	}

	// Make API call
	client := &http.Client{Timeout: 30 * time.Second}
	httpReq, err := NewRequest(http.MethodPost, url, strings.NewReader(string(jsonBody)))
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to create request: " + err.Error(),
		})
		return
	}

	httpReq.Header.Set("Authorization", "Bearer "+token.AccessToken)
	httpReq.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(httpReq)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to call Viessmann API: " + err.Error(),
		})
		return
	}
	defer resp.Body.Close()

	// Check response status
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusNoContent {
		bodyBytes, _ := io.ReadAll(resp.Body)
		log.Printf("Viessmann API error: status=%d, body=%s", resp.StatusCode, string(bodyBytes))
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   fmt.Sprintf("Viessmann API returned status %d: %s", resp.StatusCode, string(bodyBytes)),
		})
		return
	}

	log.Printf("Heating mode changed to '%s' for device %s (account: %s)", req.Mode, req.DeviceID, req.AccountID)

	// Clear features cache to force refresh
	featuresCacheMutex.Lock()
	cacheKey := fmt.Sprintf("%s:%s:%s", req.InstallationID, req.GatewaySerial, req.DeviceID)
	delete(featuresCache, cacheKey)
	featuresCacheMutex.Unlock()

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success": true,
	})
}

func supplyTempMaxSetHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req struct {
		AccountID      string `json:"accountId"`
		InstallationID string `json:"installationId"`
		GatewaySerial  string `json:"gatewaySerial"`
		DeviceID       string `json:"deviceId"`
		Circuit        int    `json:"circuit"` // Circuit number, usually 0
		Temperature    int    `json:"temperature"`
	}

	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Invalid request: " + err.Error(),
		})
		return
	}

	// Validate required fields
	if req.AccountID == "" || req.InstallationID == "" || req.GatewaySerial == "" || req.DeviceID == "" {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "accountId, installationId, gatewaySerial, deviceId, and temperature are required",
		})
		return
	}

	// Get access token for the account
	token, exists := getValidAccountToken(req.AccountID)

	if !exists {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Account not found or not authenticated",
		})
		return
	}

	// Build Viessmann API URL - NOTE: using v2 API!
	url := fmt.Sprintf("https://api.viessmann-climatesolutions.com/iot/v2/features/installations/%s/gateways/%s/devices/%s/features/heating.circuits.%d.temperature.levels/commands/setMax",
		req.InstallationID, req.GatewaySerial, req.DeviceID, req.Circuit)

	// Prepare request body
	requestBody := map[string]int{
		"temperature": req.Temperature,
	}
	jsonBody, err := json.Marshal(requestBody)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to create request: " + err.Error(),
		})
		return
	}

	// Make API call
	client := &http.Client{Timeout: 30 * time.Second}
	httpReq, err := NewRequest(http.MethodPost, url, strings.NewReader(string(jsonBody)))
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to create request: " + err.Error(),
		})
		return
	}

	httpReq.Header.Set("Authorization", "Bearer "+token.AccessToken)
	httpReq.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(httpReq)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to call Viessmann API: " + err.Error(),
		})
		return
	}
	defer resp.Body.Close()

	// Check response status
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusNoContent {
		bodyBytes, _ := io.ReadAll(resp.Body)
		log.Printf("Viessmann API error: status=%d, body=%s", resp.StatusCode, string(bodyBytes))
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   fmt.Sprintf("Viessmann API returned status %d: %s", resp.StatusCode, string(bodyBytes)),
		})
		return
	}

	log.Printf("Supply temperature max changed to %d°C for device %s (account: %s)", req.Temperature, req.DeviceID, req.AccountID)

	// Clear features cache to force refresh
	featuresCacheMutex.Lock()
	cacheKey := fmt.Sprintf("%s:%s:%s", req.InstallationID, req.GatewaySerial, req.DeviceID)
	delete(featuresCache, cacheKey)
	featuresCacheMutex.Unlock()

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success": true,
	})
}

func roomTempSetHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req struct {
		AccountID      string `json:"accountId"`
		InstallationID string `json:"installationId"`
		GatewaySerial  string `json:"gatewaySerial"`
		DeviceID       string `json:"deviceId"`
		Circuit        int    `json:"circuit"` // Circuit number, usually 0
		Temperature    int    `json:"temperature"`
		Program        string `json:"program"` // Program: normal, comfort, reduced
	}

	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Invalid request: " + err.Error(),
		})
		return
	}

	// Validate required fields
	if req.AccountID == "" || req.InstallationID == "" || req.GatewaySerial == "" || req.DeviceID == "" || req.Program == "" {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "accountId, installationId, gatewaySerial, deviceId, program, and temperature are required",
		})
		return
	}

	// Validate program - accept various program types
	validPrograms := map[string]bool{
		"normal":                     true,
		"normalHeating":              true,
		"normalCooling":              true,
		"normalEnergySaving":         true,
		"normalCoolingEnergySaving":  true,
		"comfort":                    true,
		"comfortHeating":             true,
		"comfortCooling":             true,
		"comfortEnergySaving":        true,
		"comfortCoolingEnergySaving": true,
		"reduced":                    true,
		"reducedHeating":             true,
		"reducedCooling":             true,
		"reducedEnergySaving":        true,
		"reducedCoolingEnergySaving": true,
		"eco":                        true,
		"fixed":                      true,
		"standby":                    true,
		"frostprotection":            true,
		"forcedLastFromSchedule":     true,
		"summerEco":                  true,
	}
	if !validPrograms[req.Program] {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   fmt.Sprintf("Invalid program: %s", req.Program),
		})
		return
	}

	// Get access token for the account
	token, exists := getValidAccountToken(req.AccountID)

	if !exists {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Account not found or not authenticated",
		})
		return
	}

	// Build Viessmann API URL
	url := fmt.Sprintf("https://api.viessmann-climatesolutions.com/iot/v2/features/installations/%s/gateways/%s/devices/%s/features/heating.circuits.%d.operating.programs.%s/commands/setTemperature",
		req.InstallationID, req.GatewaySerial, req.DeviceID, req.Circuit, req.Program)

	// Prepare request body
	requestBody := map[string]int{
		"targetTemperature": req.Temperature,
	}
	jsonBody, err := json.Marshal(requestBody)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to create request: " + err.Error(),
		})
		return
	}

	// Make API call
	client := &http.Client{Timeout: 30 * time.Second}
	httpReq, err := NewRequest(http.MethodPost, url, strings.NewReader(string(jsonBody)))
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to create request: " + err.Error(),
		})
		return
	}

	httpReq.Header.Set("Authorization", "Bearer "+token.AccessToken)
	httpReq.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(httpReq)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to call Viessmann API: " + err.Error(),
		})
		return
	}
	defer resp.Body.Close()

	// Check response status
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusNoContent {
		bodyBytes, _ := io.ReadAll(resp.Body)
		log.Printf("Viessmann API error: status=%d, body=%s", resp.StatusCode, string(bodyBytes))
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   fmt.Sprintf("Viessmann API returned status %d: %s", resp.StatusCode, string(bodyBytes)),
		})
		return
	}

	log.Printf("Room temperature for program %s changed to %d°C for circuit %d, device %s (account: %s)", req.Program, req.Temperature, req.Circuit, req.DeviceID, req.AccountID)

	// Clear features cache to force refresh
	featuresCacheMutex.Lock()
	cacheKey := fmt.Sprintf("%s:%s:%s", req.InstallationID, req.GatewaySerial, req.DeviceID)
	delete(featuresCache, cacheKey)
	featuresCacheMutex.Unlock()

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success": true,
	})
}

// Other Device Control Handlers

const (
	noiseReductionFeature     = "heating.noise.reduction.operating.programs.active"
	noiseReductionUnavailable = "Die Geräuschreduzierung lässt sich bei diesem Gerät nicht über die Viessmann-API einstellen (kein Befehl setMode)"
)

func noiseReductionModeSetHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req struct {
		AccountID      string `json:"accountId"`
		InstallationID string `json:"installationId"`
		GatewaySerial  string `json:"gatewaySerial"`
		DeviceID       string `json:"deviceId"`
		Mode           string `json:"mode"` // notReduced, slightlyReduced, maxReduced
	}

	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Invalid request: " + err.Error(),
		})
		return
	}

	// Validate required fields
	if req.AccountID == "" || req.InstallationID == "" || req.GatewaySerial == "" || req.DeviceID == "" || req.Mode == "" {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "accountId, installationId, gatewaySerial, deviceId, and mode are required",
		})
		return
	}

	// Validate mode
	validModes := map[string]bool{
		"notReduced":      true,
		"slightlyReduced": true,
		"maxReduced":      true,
	}
	if !validModes[req.Mode] {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Invalid mode. Must be one of: notReduced, slightlyReduced, maxReduced",
		})
		return
	}

	// Get access token for the account
	token, exists := getValidAccountToken(req.AccountID)

	if !exists {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Account not found or not authenticated",
		})
		return
	}

	// Many heat pumps report the feature without a setMode command; the API then answers 403
	// "action requires user context" (#298). If the features can't be loaded, try anyway.
	if features, err := fetchFeaturesWithCache(req.InstallationID, req.GatewaySerial, req.DeviceID, token.AccessToken); err == nil &&
		!features.canExecute(noiseReductionFeature, "setMode") {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   noiseReductionUnavailable,
		})
		return
	}

	// Build Viessmann API URL
	url := fmt.Sprintf("https://api.viessmann-climatesolutions.com/iot/v2/features/installations/%s/gateways/%s/devices/%s/features/%s/commands/setMode",
		req.InstallationID, req.GatewaySerial, req.DeviceID, noiseReductionFeature)

	// Prepare request body
	requestBody := map[string]string{
		"mode": req.Mode,
	}
	jsonBody, err := json.Marshal(requestBody)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to create request: " + err.Error(),
		})
		return
	}

	// Make API call
	client := &http.Client{Timeout: 30 * time.Second}
	httpReq, err := NewRequest(http.MethodPost, url, strings.NewReader(string(jsonBody)))
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to create request: " + err.Error(),
		})
		return
	}

	httpReq.Header.Set("Authorization", "Bearer "+token.AccessToken)
	httpReq.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(httpReq)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to call Viessmann API: " + err.Error(),
		})
		return
	}
	defer resp.Body.Close()

	// Check response status
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusNoContent {
		bodyBytes, _ := io.ReadAll(resp.Body)
		log.Printf("Viessmann API error: status=%d, body=%s", resp.StatusCode, string(bodyBytes))
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   fmt.Sprintf("Viessmann API returned status %d: %s", resp.StatusCode, string(bodyBytes)),
		})
		return
	}

	log.Printf("Noise reduction mode changed to '%s' for device %s (account: %s)", req.Mode, req.DeviceID, req.AccountID)

	// Clear features cache to force refresh
	featuresCacheMutex.Lock()
	cacheKey := fmt.Sprintf("%s:%s:%s", req.InstallationID, req.GatewaySerial, req.DeviceID)
	delete(featuresCache, cacheKey)
	featuresCacheMutex.Unlock()

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success": true,
	})
}

func fanRingToggleHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req struct {
		AccountID      string `json:"accountId"`
		InstallationID string `json:"installationId"`
		GatewaySerial  string `json:"gatewaySerial"`
		DeviceID       string `json:"deviceId"`
		Active         bool   `json:"active"`
	}

	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Invalid request: " + err.Error(),
		})
		return
	}

	// Validate required fields
	if req.AccountID == "" || req.InstallationID == "" || req.GatewaySerial == "" || req.DeviceID == "" {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "accountId, installationId, gatewaySerial, and deviceId are required",
		})
		return
	}

	// Get access token for the account
	token, exists := getValidAccountToken(req.AccountID)

	if !exists {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Account not found or not authenticated",
		})
		return
	}

	// Build Viessmann API URL
	url := fmt.Sprintf("https://api.viessmann-climatesolutions.com/iot/v2/features/installations/%s/gateways/%s/devices/%s/features/heating.heater.fanRing/commands/setActive",
		req.InstallationID, req.GatewaySerial, req.DeviceID)

	// Prepare request body
	requestBody := map[string]bool{
		"active": req.Active,
	}
	jsonBody, err := json.Marshal(requestBody)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to create request: " + err.Error(),
		})
		return
	}

	// Make API call
	client := &http.Client{Timeout: 30 * time.Second}
	httpReq, err := NewRequest(http.MethodPost, url, strings.NewReader(string(jsonBody)))
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to create request: " + err.Error(),
		})
		return
	}

	httpReq.Header.Set("Authorization", "Bearer "+token.AccessToken)
	httpReq.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(httpReq)
	if err != nil {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   "Failed to call Viessmann API: " + err.Error(),
		})
		return
	}
	defer resp.Body.Close()

	// Check response status
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusNoContent {
		bodyBytes, _ := io.ReadAll(resp.Body)
		log.Printf("Viessmann API error: status=%d, body=%s", resp.StatusCode, string(bodyBytes))
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": false,
			"error":   fmt.Sprintf("Viessmann API returned status %d: %s", resp.StatusCode, string(bodyBytes)),
		})
		return
	}

	modeStr := "ein"
	if !req.Active {
		modeStr = "aus"
	}
	log.Printf("Fan ring heating turned '%s' for device %s (account: %s)", modeStr, req.DeviceID, req.AccountID)

	// Clear features cache to force refresh
	featuresCacheMutex.Lock()
	cacheKey := fmt.Sprintf("%s:%s:%s", req.InstallationID, req.GatewaySerial, req.DeviceID)
	delete(featuresCache, cacheKey)
	featuresCacheMutex.Unlock()

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"success": true,
	})
}

// Plant diagram types a device can be set to (static/js/dashboard-refrigerant-visual.js, PLANT_SCHEMAS)
var plantSchemas = map[string]bool{
	"air":          true, // air-to-water heat pump
	"brine":        true, // brine-to-water heat pump
	"hybrid-air":   true, // air-to-water heat pump with gas condensing boiler
	"hybrid-brine": true, // brine-to-water heat pump with gas condensing boiler
	"gas":          true, // gas condensing boiler
}

// normalizePlantSchema maps "" and "auto" to "" (detect automatically) and rejects unknown types
func normalizePlantSchema(schema string) (string, bool) {
	schema = strings.TrimSpace(schema)
	if schema == "" || schema == "auto" {
		return "", true
	}
	return schema, plantSchemas[schema]
}
