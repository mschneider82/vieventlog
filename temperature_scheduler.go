package main

import (
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

var (
	tempSchedulerRunning bool
	tempSchedulerMutex   sync.Mutex
	tempSchedulerStop    chan bool
	tempSchedulerTicker  *time.Ticker

	// Job-level mutex to prevent concurrent job execution
	tempJobMutex   sync.Mutex
	tempJobRunning bool

	// API Rate Limiting tracking
	apiCallsMutex sync.Mutex
	apiCalls10Min []time.Time // Track calls in 10-minute window
	apiCalls24Hr  []time.Time // Track calls in 24-hour window
	apiLimit10Min = 110       // Conservative limit (120 - buffer)
	apiLimit24Hr  = 1400      // Conservative limit (1450 - buffer)
)

func shouldCollectTemperatureDevice(device GatewayDevice) bool {
	if device.DeviceType == "heating" {
		return device.DeviceID == "0"
	}
	return device.DeviceType == "systemController" || device.DeviceType == "outdoorUnit"
}

// StartTemperatureScheduler starts the background job for periodic temperature logging
func StartTemperatureScheduler() error {
	tempSchedulerMutex.Lock()
	defer tempSchedulerMutex.Unlock()

	if tempSchedulerRunning {
		log.Println("Temperature scheduler already running")
		return nil
	}

	// Get settings
	settings, err := GetTemperatureLogSettings()
	if err != nil {
		return err
	}

	if !settings.Enabled {
		log.Println("Temperature logging is disabled, scheduler not started")
		return nil
	}

	// Use event database path if temperature database path is empty
	if settings.DatabasePath == "" {
		// Use VICARE_CONFIG_DIR or /config for database path (Docker-friendly)
		configDir := os.Getenv("VICARE_CONFIG_DIR")
		if configDir == "" {
			// Check if /config exists (Docker), otherwise use current directory
			if _, err := os.Stat("/config"); err == nil {
				configDir = "/config"
			} else {
				configDir = "."
			}
		}
		settings.DatabasePath = filepath.Join(configDir, "viessmann_events.db")
	}

	// Database should already be initialized by event scheduler
	// but we can call it again to ensure tables exist
	err = InitEventDatabase(settings.DatabasePath)
	if err != nil {
		return err
	}

	// Calculate next aligned minute to start at
	now := time.Now()
	nextMinute := now.Truncate(time.Minute).Add(time.Minute)

	// Find next minute that aligns with sample interval
	// For example, with 3-minute interval: 0, 3, 6, 9, 12, etc.
	minute := nextMinute.Minute()
	remainder := minute % settings.SampleInterval
	if remainder != 0 {
		// Jump to next aligned minute
		nextMinute = nextMinute.Add(time.Duration(settings.SampleInterval - remainder) * time.Minute)
	}

	initialDelay := nextMinute.Sub(now)
	intervalDuration := time.Duration(settings.SampleInterval) * time.Minute

	tempSchedulerStop = make(chan bool)
	tempSchedulerRunning = true

	log.Printf("Temperature scheduler started with %d minute interval", settings.SampleInterval)
	log.Printf("First snapshot will be taken at %s (in %v)", nextMinute.Format("15:04:05"), initialDelay)

	// Start background goroutine
	go func() {
		// Wait until first aligned minute boundary
		// Use select to allow stopping during initial delay
		select {
		case <-time.After(initialDelay):
			// Create ticker BEFORE running the job to prevent drift from job duration
			tempSchedulerTicker = time.NewTicker(intervalDuration)
			// Run first snapshot
			temperatureLoggingJob()
		case <-tempSchedulerStop:
			log.Println("Temperature scheduler stopped during initial delay")
			return
		}

		for {
			select {
			case <-tempSchedulerTicker.C:
				temperatureLoggingJob()
			case <-tempSchedulerStop:
				log.Println("Temperature scheduler stopped")
				return
			}
		}
	}()

	return nil
}

// StopTemperatureScheduler stops the background job
func StopTemperatureScheduler() {
	tempSchedulerMutex.Lock()
	defer tempSchedulerMutex.Unlock()

	if !tempSchedulerRunning {
		return
	}

	if tempSchedulerTicker != nil {
		tempSchedulerTicker.Stop()
	}

	if tempSchedulerStop != nil {
		close(tempSchedulerStop)
	}

	tempSchedulerRunning = false
	log.Println("Temperature scheduler stopped")
}

// RestartTemperatureScheduler restarts the scheduler with new settings
func RestartTemperatureScheduler() error {
	StopTemperatureScheduler()

	// Small delay to ensure cleanup
	time.Sleep(100 * time.Millisecond)

	return StartTemperatureScheduler()
}

// temperatureLoggingJob is the main job that collects temperature snapshots
func temperatureLoggingJob() {
	// Prevent concurrent job execution
	tempJobMutex.Lock()
	if tempJobRunning {
		log.Println("Temperature logging job already running, skipping this tick")
		tempJobMutex.Unlock()
		return
	}
	tempJobRunning = true
	tempJobMutex.Unlock()

	// Ensure we reset the running flag when done
	defer func() {
		tempJobMutex.Lock()
		tempJobRunning = false
		tempJobMutex.Unlock()
	}()

	log.Println("Running temperature logging job...")

	// Get settings
	settings, err := GetTemperatureLogSettings()
	if err != nil {
		log.Printf("Error getting temperature log settings: %v", err)
		return
	}

	if !settings.Enabled {
		log.Println("Temperature logging disabled, skipping job")
		return
	}

	// Get active accounts
	activeAccounts, err := GetActiveAccounts()
	if err != nil {
		log.Printf("Error getting active accounts: %v", err)
		return
	}

	if len(activeAccounts) == 0 {
		log.Println("No active accounts found")
		return
	}

	snapshotCount := 0

	// Process each active account
	for _, account := range activeAccounts {
		log.Printf("Collecting temperature data for account: %s (%s)", account.Name, account.Email)

		// Ensure this account is authenticated
		token, err := ensureAccountAuthenticated(account)
		if err != nil {
			log.Printf("Failed to authenticate account %s: %v", account.Email, err)
			continue
		}

		// Process each installation
		for _, installationID := range token.InstallationIDs {
			// Check API rate limits before making calls
			if !checkAPIRateLimit() {
				log.Println("API rate limit reached, skipping remaining installations to avoid hitting Viessmann API limits")
				goto cleanup
			}

			// Fetch installation details to get gateways and devices
			installation, ok := token.Installations[installationID]
			if !ok {
				log.Printf("Installation %s not found in token cache", installationID)
				continue
			}

			// Process each gateway and device
			for _, gateway := range installation.Gateways {
				for _, device := range gateway.Devices {
					if !shouldCollectTemperatureDevice(device) {
						continue
					}

					// Check rate limit again
					if !checkAPIRateLimit() {
						log.Println("API rate limit reached during device processing, stopping to avoid hitting Viessmann API limits")
						goto cleanup
					}

					// Fetch all features for this device
					features, err := fetchFeaturesForDeviceWithTracking(installationID, gateway.Serial, device.DeviceID, token.AccessToken)
					if err != nil {
						log.Printf("Error fetching features for device %s: %v", device.DeviceID, err)
						continue
					}

					// Extract temperature snapshot from features
					snapshot := extractTemperatureSnapshot(features, installationID, gateway.Serial, device.DeviceID, account)
					if snapshot == nil {
						log.Printf("No data extracted for installation %s", installationID)
						continue
					}

					// Set the sample interval for this snapshot
					snapshot.SampleInterval = settings.SampleInterval

					// Save to database
					err = SaveTemperatureSnapshot(snapshot)
					if err != nil {
						log.Printf("Error saving temperature snapshot: %v", err)
						continue
					}

					snapshotCount++
					log.Printf("Saved temperature snapshot for installation %s, device %s (account: %s)", installationID, device.DeviceID, account.Name)
				}
			}
		}
	}

cleanup:
	// Cleanup old snapshots based on retention policy
	err = CleanupOldTemperatureSnapshots(settings.RetentionDays)
	if err != nil {
		log.Printf("Error cleaning up old temperature snapshots: %v", err)
	}

	// Log statistics
	totalCount, _ := GetTemperatureSnapshotCount()
	usage10min, usage24hr := getAPIUsage()
	log.Printf("Temperature logging job completed. Snapshots saved: %d, Total: %d, API usage: %d/10min, %d/24hr",
		snapshotCount, totalCount, usage10min, usage24hr)
}

// fetchFeaturesForDeviceWithTracking wraps fetchFeaturesWithCustomCache with API call tracking
// Cache duration is based on sample interval (min 1 minute, max 5 minutes)
func fetchFeaturesForDeviceWithTracking(installationID, gatewayID, deviceID, accessToken string) (*DeviceFeatures, error) {
	// Get temperature log settings to determine cache duration
	settings, err := GetTemperatureLogSettings()
	if err != nil {
		// Fallback to default 5 minutes on error
		settings = &TemperatureLogSettings{SampleInterval: 5}
	}

	// Calculate cache duration: use sample interval if < 5 minutes, otherwise 5 minutes
	// Subtract 5 seconds to ensure cache expires before next sample (ticker is not exact)
	cacheDuration := 5 * time.Minute
	if settings.SampleInterval < 5 {
		cacheDuration = time.Duration(settings.SampleInterval)*time.Minute - 5*time.Second
		// Ensure minimum cache duration of 10 seconds
		if cacheDuration < 10*time.Second {
			cacheDuration = 10 * time.Second
		}
	}

	// Use cached version with custom cache duration
	// If cache is stale, fetchFeaturesWithCustomCache will make an API call and we track it
	features, err := fetchFeaturesWithCustomCache(installationID, gatewayID, deviceID, accessToken, cacheDuration)

	// Only track API call if cache was stale (indicated by fresh LastUpdate)
	// if err == nil && time.Since(features.LastUpdate) < 1*time.Second {
	if err == nil && time.Since(features.LastUpdate) < 2*time.Second {
		// Cache was just updated, meaning an API call was made
		// Counted elsewhere
		// trackAPICall()
	}

	return features, err
}

// checkAPIRateLimit checks if we're within API rate limits
func checkAPIRateLimit() bool {
	apiCallsMutex.Lock()
	defer apiCallsMutex.Unlock()

	now := time.Now()
	cutoff10Min := now.Add(-10 * time.Minute)
	cutoff24Hr := now.Add(-24 * time.Hour)

	// Clean up old entries
	apiCalls10Min = filterCallsSince(apiCalls10Min, cutoff10Min)
	apiCalls24Hr = filterCallsSince(apiCalls24Hr, cutoff24Hr)

	// Check limits
	if len(apiCalls10Min) >= apiLimit10Min {
		log.Printf("WARNING: API rate limit reached (10-minute window): %d/%d", len(apiCalls10Min), apiLimit10Min)
		return false
	}

	if len(apiCalls24Hr) >= apiLimit24Hr {
		log.Printf("WARNING: API rate limit reached (24-hour window): %d/%d", len(apiCalls24Hr), apiLimit24Hr)
		return false
	}

	return true
}

// trackAPICall records an API call for rate limiting
func trackAPICall() {
	apiCallsMutex.Lock()
	defer apiCallsMutex.Unlock()

	now := time.Now()
	apiCalls10Min = append(apiCalls10Min, now)
	apiCalls24Hr = append(apiCalls24Hr, now)
}

// filterCallsSince returns calls that occurred after the given time
func filterCallsSince(calls []time.Time, since time.Time) []time.Time {
	filtered := make([]time.Time, 0)
	for _, t := range calls {
		if t.After(since) {
			filtered = append(filtered, t)
		}
	}
	return filtered
}

// getAPIUsage returns current API usage counts
func getAPIUsage() (int, int) {
	apiCallsMutex.Lock()
	defer apiCallsMutex.Unlock()

	now := time.Now()
	cutoff10Min := now.Add(-10 * time.Minute)
	cutoff24Hr := now.Add(-24 * time.Hour)

	apiCalls10Min = filterCallsSince(apiCalls10Min, cutoff10Min)
	apiCalls24Hr = filterCallsSince(apiCalls24Hr, cutoff24Hr)

	return len(apiCalls10Min), len(apiCalls24Hr)
}

// extractTemperatureSnapshot extracts all relevant data from device features
func extractTemperatureSnapshot(features *DeviceFeatures, installationID, gatewayID, deviceID string, account *Account) *TemperatureSnapshot {
	if features == nil || len(features.RawFeatures) == 0 {
		return nil
	}

	// Round timestamp to the nearest minute to prevent near-duplicate entries
	// This ensures that multiple concurrent job executions produce the same timestamp
	now := time.Now().UTC()
	roundedTime := now.Truncate(time.Minute)

	snapshot := &TemperatureSnapshot{
		Timestamp:      roundedTime,
		InstallationID: installationID,
		GatewayID:      gatewayID,
		DeviceID:       deviceID,
		AccountID:      account.Email,
		AccountName:    account.Name,
	}

	// Extract data from raw features
	fallbacks := &powerFallbacks{}
	for _, feature := range features.RawFeatures {
		extractFeatureIntoSnapshot(feature, snapshot, fallbacks)
	}

	// Calculate derived values
	calculateDerivedValues(snapshot, fallbacks)

	return snapshot
}

// powerFallbacks collects lowest-priority power values during feature extraction.
// They are applied in calculateDerivedValues only if no other source is available,
// independent of the order in which the API returns the features.
type powerFallbacks struct {
	hasCompressor          bool     // heating.compressors.0 exists (excludes gas-only devices)
	systemPowerW           *float64 // heating.power.consumption.current
	systemHeatProductionKW *float64 // heating.heat.production.current
	cooling                bool     // heating.secondaryCircuit.operation.state currentValue == "cooling"
}

// extractFeatureIntoSnapshot extracts a single feature into the snapshot
func extractFeatureIntoSnapshot(feature Feature, snapshot *TemperatureSnapshot, fallbacks *powerFallbacks) {
	featureName := feature.Feature

	// Temperature sensors
	switch featureName {

	// dashboard: outsideTemp: find(['heating.sensors.temperature.outside'], ['outside']),
	case "heating.sensors.temperature.outside":
		snapshot.OutsideTemp = getFloatValue(feature.Properties)

	// dashboard: returnTemp: find(['heating.sensors.temperature.return']), Rücklauf IDU/ODU
	case "heating.sensors.temperature.return":
		snapshot.ReturnTemp = getFloatValue(feature.Properties)

	
// remove, this is not an API Data Point (20.01.2026)
	// Keep for backward compatibility (legacy devices may still use this)
	//	case "heating.sensors.temperature.supply":
	//	snapshot.SupplyTemp = getFloatValue(feature.Properties)

	// Heating circuits 0-3: Store in both legacy fields (backward compat) and new explicit fields
	// dashboard: supplyTemp: find(['heating.circuits.0.sensors.temperature.supply']), Gemeinsame Vorlauftemperatur IDU (auch Vorlauf 1. Heizkreis)
	case "heating.circuits.0.sensors.temperature.supply":
		//snapshot.PrimarySupplyTemp = getFloatValue(feature.Properties)         // DEPRECATED: Legacy (use HeatingCircuit0SupplyTemp)
		snapshot.HeatingCircuit0SupplyTemp = getFloatValue(feature.Properties) // Preferred: Explicit heating circuit 0
	case "heating.circuits.1.sensors.temperature.supply":
		//snapshot.SecondarySupplyTemp = getFloatValue(feature.Properties)       // DEPRECATED: Legacy (use HeatingCircuit1SupplyTemp)
		snapshot.HeatingCircuit1SupplyTemp = getFloatValue(feature.Properties) // Preferred: Explicit heating circuit 1
	case "heating.circuits.2.sensors.temperature.supply":
		snapshot.HeatingCircuit2SupplyTemp = getFloatValue(feature.Properties)
	case "heating.circuits.3.sensors.temperature.supply":
		snapshot.HeatingCircuit3SupplyTemp = getFloatValue(feature.Properties)

	// Target supply temperatures of the heating circuits (#300)
	case "heating.circuits.0.temperature":
		snapshot.HeatingCircuit0SupplyTempTarget = getFloatValue(feature.Properties)
	case "heating.circuits.1.temperature":
		snapshot.HeatingCircuit1SupplyTempTarget = getFloatValue(feature.Properties)
	case "heating.circuits.2.temperature":
		snapshot.HeatingCircuit2SupplyTempTarget = getFloatValue(feature.Properties)
	case "heating.circuits.3.temperature":
		snapshot.HeatingCircuit3SupplyTempTarget = getFloatValue(feature.Properties)

	// Heat pump circuits: Only supply temperatures exist (no per-circuit return sensors)
	// dashboard: primarySupplyTemp: find(['heating.primaryCircuit.sensors.temperature.supply']), Lufteintrittstemperatur
	case "heating.primaryCircuit.sensors.temperature.supply":
		snapshot.HPPrimaryCircuitSupplyTemp = getFloatValue(feature.Properties) // Air intake temperature (HP primary circuit)
	case "heating.primaryCircuit.sensors.temperature.return":
		snapshot.PrimaryReturnTemp = getFloatValue(feature.Properties) // Split / Sole system return (HP primary circuit)

	// dashboard: secondarySupplyTemp: find(['heating.secondaryCircuit.sensors.temperature.supply']), sek. Vorlauf in ODU
	case "heating.secondaryCircuit.sensors.temperature.supply":
		snapshot.HPSecondaryCircuitSupplyTemp = getFloatValue(feature.Properties) // HP secondary circuit supply
	case "heating.dhw.sensors.temperature.hotWaterStorage":
		snapshot.DHWTemp = getFloatValue(feature.Properties)
	case "heating.dhw.sensors.temperature.hotWaterStorage.middle":
		snapshot.DHWCylinderMiddleTemp = getFloatValue(feature.Properties)

	// Fallback features: only use if primary features are not available
	case "heating.dhw.sensors.temperature.dhwCylinder":
		if snapshot.DHWTemp == nil {
			snapshot.DHWTemp = getFloatValue(feature.Properties)
		}
	case "heating.dhw.sensors.temperature.dhwCylinder.middle":
		if snapshot.DHWCylinderMiddleTemp == nil {
			snapshot.DHWCylinderMiddleTemp = getFloatValue(feature.Properties)
		}

	// dashboard: boilerTemp: find(['heating.boiler.sensors.temperature.commonSupply', 'heating.boiler.temperature.current', 'heating.boiler.temperature']),
	case "heating.boiler.sensors.temperature.commonSupply":
		snapshot.BoilerTemp = getFloatValue(feature.Properties)
	// Fallbacks
	case "heating.boiler.temperature.current":
		if snapshot.BoilerTemp == nil {
			snapshot.BoilerTemp = getFloatValue(feature.Properties)
		}
	case "heating.boiler.temperature":
		if snapshot.BoilerTemp == nil {
			snapshot.BoilerTemp = getFloatValue(feature.Properties)
		}

	// dashboard: bufferTemp: find(['heating.buffer.sensors.temperature.main', 'heating.bufferCylinder.sensors.temperature.main']),
	case "heating.buffer.sensors.temperature.main":
		snapshot.BufferTemp = getFloatValue(feature.Properties)
	// Fallback
	case "heating.bufferCylinder.sensors.temperature.main":
		if snapshot.BufferTemp == nil {
			snapshot.BufferTemp = getFloatValue(feature.Properties)
		}

	// dashboard: bufferTempTop: find(['heating.buffer.sensors.temperature.top', 'heating.bufferCylinder.sensors.temperature.top']),
	case "heating.buffer.sensors.temperature.top":
		snapshot.BufferTempTop = getFloatValue(feature.Properties)
	// Fallback
	case "heating.bufferCylinder.sensors.temperature.top":
		if snapshot.BufferTempTop == nil {
			snapshot.BufferTempTop = getFloatValue(feature.Properties)
		}
	case "heating.sensors.temperature.outside.calculated":
		snapshot.CalculatedOutsideTemp = getFloatValue(feature.Properties)

	// Compressor data
	case "heating.compressors.0":
		fallbacks.hasCompressor = true
		snapshot.CompressorActive = getBoolValue(feature.Properties)
	case "heating.compressors.0.speed.current":
		snapshot.CompressorSpeed = getFloatValue(feature.Properties)
	case "heating.compressors.0.speed.setpoint":
		snapshot.CompressorSpeedSetpoint = getFloatValue(feature.Properties)
	case "heating.inverters.0.sensors.power.current": //"heating.compressors.0.sensors.current":
		snapshot.CompressorCurrent = getFloatValue(feature.Properties)
	case "heating.compressors.0.sensors.pressure.inlet":
		snapshot.CompressorPressure = getFloatValue(feature.Properties)
	case "heating.compressors.0.sensors.temperature.oil":
		snapshot.CompressorOilTemp = getFloatValue(feature.Properties)
	case "heating.compressors.0.sensors.temperature.motorChamber":
		snapshot.CompressorMotorTemp = getFloatValue(feature.Properties)
	case "heating.compressors.0.sensors.temperature.inlet":
		snapshot.CompressorInletTemp = getFloatValue(feature.Properties)
	case "heating.compressors.0.sensors.temperature.outlet":
		snapshot.CompressorOutletTemp = getFloatValue(feature.Properties)
	case "heating.compressors.0.statistics":
		// Extract hours from nested structure
		if props, ok := feature.Properties["hours"].(map[string]interface{}); ok {
			snapshot.CompressorHours = getFloatValue(props)
		}
		// Extract starts from nested structure
		if props, ok := feature.Properties["starts"].(map[string]interface{}); ok { snapshot.CompressorStarts = getFloatValue(props) }
		
	case "heating.inverters.0.sensors.power.output":
		// Instantaneous electrical power output from inverter (Watt)
		// Some devices report this as "notConnected" without a value - don't overwrite a fallback then
		if wValue := getFloatValue(feature.Properties); wValue != nil {
			snapshot.CompressorPower = wValue
		}
	case "heating.compressors.0.power.consumption.current":
		// Fallback for Oplink devices: direct current power consumption (kilowatt)
		// Only set if CompressorPower is not already set from inverter
		if snapshot.CompressorPower == nil {
			if kwValue := getFloatValue(feature.Properties); kwValue != nil {
				// Convert from kW to W
				wValue := *kwValue * 1000.0
				snapshot.CompressorPower = &wValue
			}
		}
	case "heating.compressors.0.heat.production.current":
		// Fallback for Oplink devices: direct current heat production (watt)
		// Only set if ThermalPower is not already calculated from volumetric flow
		if snapshot.ThermalPower == nil {
			if wValue := getFloatValue(feature.Properties); wValue != nil {
				// Convert from W to kW
				kwValue := *wValue / 1000.0
				snapshot.ThermalPower = &kwValue
			}
		}
	case "heating.power.consumption.current":
		// Last fallback, e.g. Vitocal 222-S/252 (VC252): electrical power of compressor incl. heating rod,
		// exactly 0 while compressor and heating rod are off. Applied in calculateDerivedValues.
		if kwValue := getPowerValueKW(feature.Properties); kwValue != nil {
			w := *kwValue * 1000.0
			fallbacks.systemPowerW = &w
		}
	case "heating.heat.production.current":
		// Last fallback, e.g. Vitocal 222-S/252 (VC252): current heat production (also positive in cooling mode).
		// Applied in calculateDerivedValues.
		fallbacks.systemHeatProductionKW = getPowerValueKW(feature.Properties)
	case "heating.secondaryCircuit.operation.state":
		// Actual state of the heat pump (e.g. VC252): "heating" (also for DHW), "cooling", "standby"
		if cv, ok := feature.Properties["currentValue"].(map[string]interface{}); ok {
			if state, ok := cv["value"].(string); ok && state == "cooling" {
				fallbacks.cooling = true
			}
		}
	case "heating.power.consumption.total":
		// This is cumulative consumption (kWh), not instantaneous power - skip it
		break
	case "heating.scop.total":
		// This is Seasonal COP (average over weeks/months) - not useful for real-time monitoring
		// We calculate instantaneous COP from thermal power and electrical power
		break

	// Pump status
	case "heating.circuits.0.circulation.pump":
		snapshot.CirculationPumpActive = getPumpStatus(feature.Properties)
	case "heating.circuits.1.circulation.pump":
		snapshot.HeatingCircuit1PumpActive = getPumpStatus(feature.Properties)
	case "heating.circuits.2.circulation.pump":
		snapshot.HeatingCircuit2PumpActive = getPumpStatus(feature.Properties)
	case "heating.circuits.3.circulation.pump":
		snapshot.HeatingCircuit3PumpActive = getPumpStatus(feature.Properties)
	case "heating.dhw.pumps.circulation":
		snapshot.DHWPumpActive = getPumpStatus(feature.Properties)
	case "heating.boiler.pumps.internal":  // changed to use vaild keyword "heating.pumps.primary":
		snapshot.InternalPumpActive = getPumpStatus(feature.Properties)
	case "heating.boiler.pumps.internal.target":
		snapshot.InternalPumpTarget = getFloatValue(feature.Properties)
	case "heating.boiler.pumps.internal.current":
		snapshot.InternalPumpCurrent = getFloatValue(feature.Properties)

	// Fans of the outdoor unit (#271)
	case "heating.primaryCircuit.fans.0.current":
		snapshot.Fan0Speed = getFloatValue(feature.Properties)
	case "heating.primaryCircuit.fans.1.current":
		snapshot.Fan1Speed = getFloatValue(feature.Properties)

	// Flow/Energy
	case "heating.sensors.volumetricFlow.allengra":
		snapshot.VolumetricFlow = getFloatValue(feature.Properties)

	// Pressure sensors
	case "heating.sensors.pressure.supply":
		snapshot.PressureSupply = getFloatValue(feature.Properties)

	// 4/3-Way Valve position (nested properties: current and target)
	case "heating.secondaryCircuit.valves.fourThreeWay":
		// Extract current position
		if current, ok := feature.Properties["current"].(map[string]interface{}); ok {
			snapshot.FourWayValveCurrent = getFloatValue(current)
		}
		// Extract target position
		if target, ok := feature.Properties["target"].(map[string]interface{}); ok {
			snapshot.FourWayValveTarget = getFloatValue(target)
		}

	// Operating state

	// String position, e.g. "climateCircuitOne", "domesticHotWater", "climatCircuitTwoDefrost" (stored only, not charted)
	case "heating.valves.fourThreeWay.position":
		snapshot.FourWayValve = getStringValue(feature.Properties)
	case "heating.burners.0.modulation":
		snapshot.BurnerModulation = getFloatValue(feature.Properties)

// info: this feature migth have no properties/no information
	case "heating.secondaryHeatGenerator.status":
		snapshot.SecondaryHeatGeneratorStatus = getStringValue(feature.Properties)
	case "heating.secondaryHeatGenerator.temperature.current":
		snapshot.SecondaryHeatGeneratorTemperatureCurrent = getFloatValue(feature.Properties)

	// Grid operator control (§14a EnWG). device.power.consumption.limitation only names how the control
	// is connected ("14aOff", "14aEEBUS" …), not whether it limits now (#307): the status report says that,
	// "unlimitedAutonomous" or "unlimitedControlled" while the power draw is not limited.
	// Its limit in W; -1, 0 and 1000000 stand for no limit and are not stored.
	case "device.power.statusReport.consumption":
		if props, ok := feature.Properties["limit"].(map[string]interface{}); ok {
			if limit := getFloatValue(props); limit != nil && validGridLimit(*limit) {
				snapshot.GridPowerLimit = limit
			}
		}
		if props, ok := feature.Properties["status"].(map[string]interface{}); ok {
			if status, ok := props["value"].(string); ok {
				lower := strings.ToLower(status)
				setFlag(&snapshot.GridLimited, strings.Contains(lower, "limit") && !strings.HasPrefix(lower, "unlimited"))
			}
		}
	case "heating.external.lock", "device.lock.external":
		if active := getActiveValue(feature.Properties); active != nil {
			setFlag(&snapshot.ExternalLock, *active)
		}
	case "device.lock.malfunction":
		if active := getActiveValue(feature.Properties); active != nil {
			setFlag(&snapshot.MalfunctionLock, *active)
		}

	// Heating rod. heating.heatingRod {active} only says it is there or released (#306), it is not used.
	case "heating.heatingRod.status":
		for _, level := range []string{"overall", "level1", "level2", "level3"} {
			if props, ok := feature.Properties[level].(map[string]interface{}); ok {
				switch value := props["value"].(type) {
				case bool:
					setFlag(&snapshot.HeatingRodActive, value)
				case string:
					setFlag(&snapshot.HeatingRodActive, value == "on" || value == "active")
				}
			}
		}
	case "heating.heatingRod.power.consumption.current", "heating.heatingRod.heat.production.current":
		if value := getFloatValue(feature.Properties); value != nil {
			setFlag(&snapshot.HeatingRodActive, *value > 0)
		}
	case "heating.heatingRod.statistics":
		if props, ok := feature.Properties["starts"].(map[string]interface{}); ok {
			snapshot.HeatingRodStarts = getFloatValue(props)
		}
		if props, ok := feature.Properties["hours"].(map[string]interface{}); ok {
			snapshot.HeatingRodHours = getFloatValue(props)
		}

	// Gas boiler diagnosis: stops per fault cause as "<cause>AllStops", the same causes the dashboard
	// card counts (no normal end, no unexplained "time" counter). Heating and hot water burner add up.
	case "device.timeseries.burner.stops", "device.timeseries.dhw.burner.stops":
		total := 0.0
		found := false
		for _, cause := range burnerFaultCauses {
			if props, ok := feature.Properties[cause+"AllStops"].(map[string]interface{}); ok {
				if value := getFloatValue(props); value != nil {
					total += *value
					found = true
				}
			}
		}
		if found {
			if snapshot.BurnerFaultStops != nil {
				total += *snapshot.BurnerFaultStops
			}
			snapshot.BurnerFaultStops = &total
		}
	case "device.timeseries.water.pressure.peaks":
		total := 0.0
		found := false
		for name, raw := range feature.Properties {
			if !strings.HasPrefix(name, "count") {
				continue
			}
			if props, ok := raw.(map[string]interface{}); ok {
				if value := getFloatValue(props); value != nil {
					total += *value
					found = true
				}
			}
		}
		if found {
			snapshot.PressurePeaks = &total
		}
	}
}

// validGridLimit tells a real power limit (W) from the values that stand for none (-1, 0, 1000000)
func validGridLimit(limit float64) bool {
	return limit > 0 && limit < 1000000
}

// burnerFaultCauses are the burner stop causes counted as faults (same list as the Brenner-Diagnose card)
var burnerFaultCauses = []string{
	"flameLossDuringOperation", "noGasAtStart", "noIgnitionAtStart", "noIonizationAtStart",
	"ionizationAlignment", "flueGasTemperatureSensor", "temperatureMonitor",
	"temperatureMonitorIonizationComparison", "safetyTime", "safetyShutdown",
	"safetyShutdownErrorShutdown", "stabilisationProcess", "undervoltage",
}

// setFlag stores a 1/0 flag; once set to 1 by one feature, another feature reporting 0 does not clear it
func setFlag(target **float64, on bool) {
	value := 0.0
	if on {
		value = 1
	}
	if *target == nil || value > **target {
		*target = &value
	}
}

// getActiveValue reads the boolean property "active" of a feature
func getActiveValue(properties map[string]interface{}) *bool {
	if props, ok := properties["active"].(map[string]interface{}); ok {
		if value, ok := props["value"].(bool); ok {
			return &value
		}
	}
	return nil
}

// getFloatValue extracts a float64 value from feature properties
func getFloatValue(properties map[string]interface{}) *float64 {
	// Try properties.value.value first (standard structure)
	if valueMap, ok := properties["value"].(map[string]interface{}); ok {
		if val, ok := valueMap["value"].(float64); ok {
			return &val
		}
		// Try as int if float64 failed
		if val, ok := valueMap["value"].(int); ok {
			floatVal := float64(val)
			return &floatVal
		}
	}

	// Try direct properties.value as float64
	if val, ok := properties["value"].(float64); ok {
		return &val
	}

	// Try direct properties.value as int
	if val, ok := properties["value"].(int); ok {
		floatVal := float64(val)
		return &floatVal
	}

	return nil
}

// getPowerValueKW extracts a power value in kW, honoring properties.value.unit ("watt" or "kilowatt").
// Values without unit are assumed to be kW.
func getPowerValueKW(properties map[string]interface{}) *float64 {
	val := getFloatValue(properties)
	if val == nil {
		return nil
	}
	if valueMap, ok := properties["value"].(map[string]interface{}); ok {
		if unit, ok := valueMap["unit"].(string); ok && unit == "watt" {
			kw := *val / 1000.0
			return &kw
		}
	}
	return val
}

// getBoolValue extracts a bool value from feature properties
func getBoolValue(properties map[string]interface{}) *bool {
	// Try properties.active.value (for compressor active status)
	if activeMap, ok := properties["active"].(map[string]interface{}); ok {
		if val, ok := activeMap["value"].(bool); ok {
			return &val
		}
	}

	// Try properties.value.value (standard structure)
	if valueMap, ok := properties["value"].(map[string]interface{}); ok {
		if val, ok := valueMap["value"].(bool); ok {
			return &val
		}
	}

	// Try direct properties.value
	if val, ok := properties["value"].(bool); ok {
		return &val
	}

	return nil
}

// getStringValue extracts a string value from feature properties
func getStringValue(properties map[string]interface{}) *string {
	// Try properties.value.value first
	if valueMap, ok := properties["value"].(map[string]interface{}); ok {
		if val, ok := valueMap["value"].(string); ok {
			return &val
		}
	}

	// Try direct properties.value
	if val, ok := properties["value"].(string); ok {
		return &val
	}

	return nil
}

// getPumpStatus extracts pump status from properties (status: "on"/"off")
func getPumpStatus(properties map[string]interface{}) *bool {
	// Pumps use properties.status.value instead of properties.value.value
	if statusMap, ok := properties["status"].(map[string]interface{}); ok {
		if val, ok := statusMap["value"].(string); ok {
			result := val == "on"
			return &result
		}
	}

	return nil
}

// calculateDerivedValues computes thermal power from flow and temperature
// Uses the same logic as the dashboard for consistency
func calculateDerivedValues(snapshot *TemperatureSnapshot, fallbacks *powerFallbacks) {
	// Get device settings to determine which temperatures to use
	hasHotWaterBuffer := true // Default to true (use secondary circuit)
	deviceKey := fmt.Sprintf("%s_%s", snapshot.InstallationID, snapshot.DeviceID)
	settings, err := GetDeviceSettings(snapshot.AccountID, deviceKey)
	if err == nil && settings.HasHotWaterBuffer != nil {
		hasHotWaterBuffer = *settings.HasHotWaterBuffer
	}

	var supplyTemp, returnTemp *float64
	deltaT := 0.0

//  snapshot values extractet from JSON
// 	case "heating.circuits.0.sensors.temperature.supply":		snapshot.HeatingCircuit0SupplyTemp = getFloatValue(feature.Properties) // Preferred: Explicit heating circuit 0
// 	case "heating.secondaryCircuit.sensors.temperature.supply":	snapshot.HPSecondaryCircuitSupplyTemp = getFloatValue(feature.Properties) // HP secondary circuit supply
//
//	case "heating.sensors.temperature.return":					snapshot.ReturnTemp = getFloatValue(feature.Properties)
// Dashboard uses: heating.sensors.temperature.return 

	// any deltaT calculation is based on returnTemp
	returnTemp = snapshot.ReturnTemp
	if returnTemp != nil {

		// default supplyTemp to secondarySupplyTemp (ODU)
		// Dashboard uses: heating.secondaryCircuit.sensors.temperature.supply
		// which maps to our HPSecondaryCircuitSupplyTemp
		if snapshot.HPSecondaryCircuitSupplyTemp != nil {
			supplyTemp = snapshot.HPSecondaryCircuitSupplyTemp
		}
		// 'secondarySupplyTemp' not set: use alternative circuit0-supplyTemp
		// systems w/o buffer always use circuit0-supplyTemp
		// Dashboard uses: heating.circuits.0.sensors.temperature.supply
		// which maps to our HeatingCircuit0SupplyTemp
		if supplyTemp == nil || hasHotWaterBuffer == false {
			if snapshot.HeatingCircuit0SupplyTemp != nil {
				supplyTemp = snapshot.HeatingCircuit0SupplyTemp
			}
		}

		// Calculate deltaT if volumetricFlow or compressor is active
		if (snapshot.VolumetricFlow != nil && *snapshot.VolumetricFlow > 0) || (snapshot.CompressorActive != nil && *snapshot.CompressorActive) {

			if supplyTemp != nil {

				deltaT = *supplyTemp - *returnTemp

				// Fallback für 250-A und ähnliche Anlagen: Bei manchen Anlagentypen liefert
				// die API die "gemeinsame Vorlauftemperatur" statt der höchsten Temperatur.
				// Verwende BoilerTemp wenn diese höher ist als supplyTemp.
				if snapshot.BoilerTemp != nil {
					if *snapshot.BoilerTemp > *supplyTemp {
						supplyTemp = snapshot.BoilerTemp
						deltaT = *supplyTemp - *returnTemp
					}
				}
				// default deltaT calculated from secondary circuit (HPSecondaryCircuitSupplyTemp - ReturnTemp)
				// For systems with hot water buffer,
				if hasHotWaterBuffer {
					snapshot.HeatingCircuit0DeltaT = &deltaT
				}
			}

			// For systems without buffer only, calculate deltaT for the circuits
			// Calculate deltaT for each heating circuit individually,
			// NOTE: All circuits share the same return sensor, so these represent
			// the temperature spread from each circuit's supply to the shared return
			// in system w/o buffer the return sensor does not relate to water return to the buffer

			if !hasHotWaterBuffer {
				if snapshot.HeatingCircuit0SupplyTemp != nil {
					// deltaT is used for calculation of thermalPower/cop
					deltaT = *snapshot.HeatingCircuit0SupplyTemp - *returnTemp
					snapshot.HeatingCircuit0DeltaT = &deltaT
				}
				if snapshot.HeatingCircuit1SupplyTemp != nil {
					deltaT1 := *snapshot.HeatingCircuit1SupplyTemp - *returnTemp
					snapshot.HeatingCircuit1DeltaT = &deltaT1
				}
				if snapshot.HeatingCircuit2SupplyTemp != nil {
					deltaT2 := *snapshot.HeatingCircuit2SupplyTemp - *returnTemp
					snapshot.HeatingCircuit2DeltaT = &deltaT2
				}
				if snapshot.HeatingCircuit3SupplyTemp != nil {
					deltaT3 := *snapshot.HeatingCircuit3SupplyTemp - *returnTemp
					snapshot.HeatingCircuit3DeltaT = &deltaT3
				}
			}
		}
	}

	// Calculate thermal power if we have all required values
	if snapshot.ThermalPower == nil && snapshot.VolumetricFlow != nil {
		// Only calculate if deltaT is positive and meaningful (>0°C) and volumetric flow is active
		if deltaT > 0 && *snapshot.VolumetricFlow > 0 {
			// Use the same formula as dashboard (dashboard-render-heating.js line 356-369)
			// Dashboard: thermalPowerW = massFlow × specificHeatCapacity × spreizung
			// where massFlow = waterDensity × volumetricFlowM3s
			// Simplified with constant density (1000 kg/m³) and specific heat (4180 J/kg·K):
			// kW = Flow * ΔT * 0.001163
			thermalPowerKW := *snapshot.VolumetricFlow * deltaT * 0.001163
			snapshot.ThermalPower = &thermalPowerKW
		}
	}

	// Last fallbacks for heat pumps without inverter/Oplink power values (e.g. Vitocal 222-S/252).
	// Devices with these sources keep their previous values.
	if fallbacks.hasCompressor {
		if snapshot.CompressorPower == nil && fallbacks.systemPowerW != nil {
			snapshot.CompressorPower = fallbacks.systemPowerW
			// System power includes the heating rod, so take the matching system heat production instead of
			// the flow-based value: that one misses the heating rod, reads ~30% low for DHW (VC252) and shows
			// power while only the pump is running after the compressor stopped.
			if fallbacks.systemHeatProductionKW != nil {
				snapshot.ThermalPower = fallbacks.systemHeatProductionKW
			}
		}
		if snapshot.ThermalPower == nil && snapshot.VolumetricFlow == nil && fallbacks.systemHeatProductionKW != nil {
			snapshot.ThermalPower = fallbacks.systemHeatProductionKW
		}
		// heating.heat.production.current is positive while cooling; keep cooling power out of the heat statistics
		if fallbacks.cooling && snapshot.ThermalPower == fallbacks.systemHeatProductionKW {
			snapshot.ThermalPower = nil
		}
	}

	// Calculate instantaneous COP if both thermal and electrical power are available
	// This works for both calculated thermal power (from flow) and direct thermal power (from fallback)
	if snapshot.ThermalPower != nil && snapshot.CompressorPower != nil && *snapshot.CompressorPower > 0 {
		thermalPowerW := *snapshot.ThermalPower * 1000 // Convert kW to W
		cop := thermalPowerW / *snapshot.CompressorPower
		snapshot.COP = &cop
	}
}


// IsTemperatureSchedulerRunning returns whether the scheduler is currently running
func IsTemperatureSchedulerRunning() bool {
	tempSchedulerMutex.Lock()
	defer tempSchedulerMutex.Unlock()
	return tempSchedulerRunning
}

// GetAPIRateLimits returns current limits
func GetAPIRateLimits() (int, int) {
	return apiLimit10Min, apiLimit24Hr
}
