// Dashboard Temperature Chart
// ECharts-based temperature and sensor data visualization

let temperatureChart = null;
let temperatureChartRefreshInterval = null;
let currentTimeRange = '24h';
let customTemperatureDate = null;
let availableDataFields = new Set();
let selectedFields = new Set();
let cachedTemperatureData = null;  // Store current data for re-rendering
let savedFieldsLoaded = false;     // Flag: persisted fields loaded once from localStorage
let extraFiltersOpen = null;       // Setpoint filter row: null = open only while one of its fields is selected

// User preferences for chart display (previously auto-determined based on time range)
let nullconnect = false;  // Connect points across null values
let symbolshow = false;   // Show data points as symbols
let smoothdata = true;    // Apply smoothing to line charts

// zoom parms
var x1 = 50;  // Start position: show newer half of data (50-100% of timeline)
var x2 = 100;
var step_w = 33.34; // step size when panning
var step_n = 16.67;  // _n= narrow step _w= wide Step

// Snapshot fields of the circulation pumps, index = heating circuit number (#287)
const circulationPumpFields = ['circulation_pump_active', 'heating_circuit_1_pump_active',
                               'heating_circuit_2_pump_active', 'heating_circuit_3_pump_active'];

// Name of a heating circuit as delivered by the API (heating.circuits.N.name), null if not set
function getHeatingCircuitName(circuit) {
    const features = window.currentFeaturesData;
    if (!features) return null;
    const featureName = `heating.circuits.${circuit}.name`;

    let name = features.rawFeatures?.find(f => f.feature === featureName)?.properties?.name?.value;
    if (typeof name !== 'string') {
        for (const category of [features.circuits, features.other]) {
            let value = category?.[featureName]?.value;
            if (value?.name?.value !== undefined) value = value.name.value;
            if (typeof value === 'string') {
                name = value;
                break;
            }
        }
    }
    if (typeof name !== 'string') return null;
    name = name.replace(/[<>]/g, '').trim();
    return name || null;
}

// Label of a circulation pump: API circuit name if available, circuit number only if there are several pumps
function getCirculationPumpLabel(circuit) {
    const name = getHeatingCircuitName(circuit);
    if (name) return `Umwälzpumpe ${name}`;
    const multiplePumps = circulationPumpFields.filter(f => availableDataFields.has(f)).length > 1;
    return multiplePumps ? `Umwälzpumpe Heizkreis ${circuit}` : 'Umwälzpumpe';
}

// Initialize temperature chart section
async function initTemperatureChart() {
    // First check if temperature logging is enabled
    try {
        const response = await fetch('/api/temperature-log/settings');
        if (!response.ok) {
            console.log('Temperature logging settings not available');
            return;
        }

        const settings = await response.json();
        if (!settings.enabled) {
            console.log('Temperature logging is disabled');
            // Remove chart section if it exists
            const existingSection = document.getElementById('temperature-chart-section');
            if (existingSection) {
                existingSection.remove();
            }
            return;
        }
    } catch (error) {
        console.error('Error checking temperature log settings:', error);
        return;
    }

    // Temperature logging is enabled, proceed with initialization
    const dashboardContent = document.getElementById('dashboardContent');
    if (!dashboardContent) return;

    // Check if chart container already exists
    let chartSection = document.getElementById('temperature-chart-section');
    if (!chartSection) {
        // Insert temperature chart section before other content
        chartSection = document.createElement('div');
        chartSection.id = 'temperature-chart-section';
        chartSection.className = 'temperature-chart-container';
        chartSection.innerHTML = `
            <div class="chart-header">
                <h2>📊 Temperatur- und Sensor-Verlauf</h2>
                <div class="chart-controls">
                    <div class="time-range-selector">
                        <button class='time-btn ${ (currentTimeRange == "1h") ? 'active' : ''}' data-range='1h'>1h</button>
                        <button class='time-btn ${ (currentTimeRange == "6h") ? 'active' : ''}' data-range='6h'>6h</button>
                        <button class='time-btn ${ (currentTimeRange == "12h") ? 'active' : ''}' data-range='12h'>12h</button>
                        <button class='time-btn ${ (currentTimeRange == "24h") ? 'active' : ''}' data-range='24h'>24h</button>
                        <button class='time-btn ${ (currentTimeRange == "48h") ? 'active' : ''}' data-range='48h'>48h</button>
                        <button class='time-btn ${ (currentTimeRange == "72h") ? 'active' : ''}' data-range='72h'>72h</button>
                        <button class='time-btn ${ (currentTimeRange == "7d") ? 'active' : ''}' data-range='7d'>7d</button>
                        <button class='time-btn ${ (currentTimeRange == "30d") ? 'active' : ''}' data-range='30d'>30d</button>
                        <button class='time-btn ${ (currentTimeRange == "90d") ? 'active' : ''}' data-range='90d'>90d</button>
                        <div style="display: inline-flex; align-items: center; gap: 8px; margin-left: 10px;">
                            <label for="temperatureCustomDatePicker" style="color: #a0a0b0; font-size: 13px; white-space: nowrap;">📅 Bestimmter Tag:</label>
                            <input type="date" id="temperatureCustomDatePicker" class="custom-date-input" style="padding: 6px 10px; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); border-radius: 6px; color: #fff; font-size: 13px; cursor: pointer;">
                        </div>
                    </div>
                </div>
            </div>
            <div class="chart-filters" id="temperature-chart-filters">
                <div class="filters-loading">Lade verfügbare Sensoren...</div>
            </div>
            <div id="temperature-chart" style="width: 100%; height: 600px; margin-top: 20px;"></div>
        `;

        // Add chart display options (zoom/move, show symbols, connect nulls, smoothing)
        const displayOptionsHtml = `
            <div class="chart-display-options" style="margin-top: 15px; padding: 10px; background: rgba(0,0,0,0.2); border: 1px solid rgba(255,255,255,0.1); border-radius: 6px;">
                <label class="display-option">
                    <input type="checkbox" id="symbolToggle" ${symbolshow ? 'checked' : ''}>
                    <span>Punkte anzeigen</span>
                </label>
                <label class="display-option">
                    <input type="checkbox" id="connectToggle" ${nullconnect ? 'checked' : ''}>
                    <span>Lücken verbinden</span>
                </label>
                <label class="display-option">
                    <input type="checkbox" id="smoothToggle" ${smoothdata ? 'checked' : ''}>
                    <span>Glättung aktivieren</span>
                </label>

				<label class="display-option">
                    <button type="button" title="Großer Sprung links" id="jumpleft">
                    <span> << </span></button>
                </label>

   				<label class="display-option">
                    <button type="button" title="Pan links" id="panleft">
                    <span> < </span> </button>
                </label>

				<label class="display-option">
                    <button type="button" title="Zentrieren" id="center" >
                    <span> >< </span></button>
                </label>

				<label class="display-option">
                    <button type="button" title="Pan rechts" id="panright">
                    <span> > </span></button>
                </label>

				<label class="display-option">
                    <button type="button" title="Großer Sprung rechts" id="jumpright" >
                    <span> >> </span></button>
                </label>

				<label class="display-option">
                    <button type="button" title="Alles anzeigen" id="full">
                    <span> < * > </span></button>
                </label>
            </div>
        `;
        chartSection.innerHTML += displayOptionsHtml;

        // Insert at the end of dashboard content (after temperature tiles)
        dashboardContent.appendChild(chartSection);

        // Add event listeners for time range buttons
        const timeButtons = chartSection.querySelectorAll('.time-btn');
        timeButtons.forEach(btn => {
            btn.addEventListener('click', (e) => {
                timeButtons.forEach(b => b.classList.remove('active'));
                e.target.classList.add('active');
                currentTimeRange = e.target.dataset.range;
                customTemperatureDate = null; // Clear custom date when using time range buttons
                loadTemperatureData();
            });
        });

        // Add event listeners for display option toggles
        const symbolToggle = chartSection.querySelector('#symbolToggle');
        symbolToggle.addEventListener('change', (e) => {
            symbolshow = e.target.checked;
            // Re-render chart with current data if available
            if (cachedTemperatureData && cachedTemperatureData.length > 0) {
                renderTemperatureChart(cachedTemperatureData);
            }
        });

        const connectToggle = chartSection.querySelector('#connectToggle');
        connectToggle.addEventListener('change', (e) => {
            nullconnect = e.target.checked;
            // Re-render chart with current data if available
            if (cachedTemperatureData && cachedTemperatureData.length > 0) {
                renderTemperatureChart(cachedTemperatureData);
            }
        });

        const smoothToggle = chartSection.querySelector('#smoothToggle');
        smoothToggle.addEventListener('change', (e) => {
            smoothdata = e.target.checked;
            // Re-render chart with current data if available
            if (cachedTemperatureData && cachedTemperatureData.length > 0) {
                renderTemperatureChart(cachedTemperatureData);
            }
        });

		// zoom or move within time range

        const jleft = chartSection.querySelector('#jumpleft');  // jump left
        jleft.addEventListener('click', (e) => {
			const windowSize = x2 - x1;
			x1 -= step_w;
			if (x1 < 0) {
				x1 = 0;
				x2 = Math.min(100, windowSize);
			} else {
				x2 -= step_w;
			}
			temperatureChart.dispatchAction({type: 'dataZoom', dataZoomIndex: 0, start: x1, end: x2});
        });
		
        const pleft = chartSection.querySelector('#panleft');  // pan left
        pleft.addEventListener('click', (e) => {
			const windowSize = x2 - x1;
			x1 -= step_n;
			if (x1 < 0) {
				x1 = 0;
				x2 = Math.min(100, windowSize);
			} else {
				x2 -= step_n;
			}
			temperatureChart.dispatchAction({type: 'dataZoom', dataZoomIndex: 0, start: x1, end: x2});
        });

		const pcenter = chartSection.querySelector('#center');  // center view
        pcenter.addEventListener('click', (e) => {
			x1=40; x2=60; step_w=20; step_n=10;
			temperatureChart.dispatchAction({type: 'dataZoom', dataZoomIndex: 0, start: x1, end: x2});
        });

        const pright = chartSection.querySelector('#panright'); // pan right
		pright.addEventListener('click', (e) => {
			const windowSize = x2 - x1;
			x2 += step_n;
			if (x2 > 100) {
				x2 = 100;
				x1 = Math.max(0, 100 - windowSize);
			} else {
				x1 += step_n;
			}
			temperatureChart.dispatchAction({type: 'dataZoom', dataZoomIndex: 0, start: x1, end: x2});
        });

        const jright = chartSection.querySelector('#jumpright'); // jump right
        jright.addEventListener('click', (e) => {
			const windowSize = x2 - x1;
			x2 += step_w;
			if (x2 > 100) {
				x2 = 100;
				x1 = Math.max(0, 100 - windowSize);
			} else {
				x1 += step_w;
			}
			temperatureChart.dispatchAction({type: 'dataZoom', dataZoomIndex: 0, start: x1, end: x2});
        });
		
		const pfull = chartSection.querySelector('#full');  // full view
        pfull.addEventListener('click', (e) => {
			x1=0; x2=100;
			temperatureChart.dispatchAction({type: 'dataZoom', dataZoomIndex: 0, start: x1, end: x2});
        });
		
		
        // Add event listener for date picker
        const datePicker = chartSection.querySelector('#temperatureCustomDatePicker');
        if (datePicker) {
            // Set max date to today
            const today = new Date().toISOString().split('T')[0];
            datePicker.max = today;

            datePicker.addEventListener('change', (e) => {
                if (e.target.value) {
                    // Deactivate all time range buttons
                    timeButtons.forEach(b => b.classList.remove('active'));

                    // Set custom date and load data for that specific day (24h)
                    customTemperatureDate = e.target.value;
                    currentTimeRange = '24h';
                    loadTemperatureData();
                }
            });
        }
    }

    // Initialize or reinitialize ECharts
    const chartContainer = document.getElementById('temperature-chart');
    if (chartContainer) {
        if (temperatureChart) {
            temperatureChart.dispose();
        }
        temperatureChart = echarts.init(chartContainer);

        // Load initial data
        loadTemperatureData();

		if(temperatureChart !== null ) {chart_datazoom_event();}

        // Start auto-refresh (every 10 minutes)
        if (temperatureChartRefreshInterval) {
            clearInterval(temperatureChartRefreshInterval);
        }
        temperatureChartRefreshInterval = setInterval(() => {
            loadTemperatureData(true);
        }, 600000);
    }
}

// capture datazoom event to act on user activity
async function chart_datazoom_event(){
    temperatureChart.on('dataZoom', function (evt) {
		// button event
		if (typeof evt.start !== 'undefined'){
     		x1 = evt.start;
			x2 = evt.end;
			// do not modify user or programatic setup; 
			//force button useable and step to 1/3
			const windowSize = x2 - x1;
			if (windowSize > 95 ) {x1 = 50; step_w = 33.34; step_n = 16.67;}
																									   
		}
		// slider/drag event
		else if (typeof evt.batch !== 'undefined'){
			x1 = evt.batch[0].start;
			x2 = evt.batch[0].end;
			// set steps to user selection; clamp to 2%
			const windowSize = x2 - x1;
			step_w = Math.max(2,windowSize); step_n = Math.max(1, (windowSize / 2));
			if (windowSize < 2) {
				x1 = x2 - 2;
				if (x2 < 2) {
					x1 = 0;
					x2 = 2;
				}
				temperatureChart.dispatchAction({type: 'dataZoom', dataZoomIndex: 0, start: x1, end: x2});
			}
			//force button useable and step to 1/3
			if (windowSize > 95 ) {x1 = 50; step_w = 33.34; step_n = 16.67;}
		}
    })
}

// Load temperature data from API
async function loadTemperatureData(silent = false) {
    if (!currentInstallationId) return;

    try {
        // Build API URL
        let apiUrl = `/api/temperature-log/data?installationId=${currentInstallationId}&gatewayId=${currentGatewaySerial}&deviceId=${currentDeviceId}&limit=50000`;

        if (customTemperatureDate) {
            // Use specific date range (from midnight to midnight next day)
            const startDate = new Date(customTemperatureDate + 'T00:00:00');
            const endDate = new Date(customTemperatureDate + 'T23:59:59');
            apiUrl += `&startTime=${startDate.toISOString()}&endTime=${endDate.toISOString()}`;
			// set to no zoom 
			x1 = 0; x2 = 100;
        } else {
            // Use hours-based time range
            let hours = parseTimeRange(currentTimeRange);
		
			// Progressive step sizing based on time range
			// Longer time ranges get larger steps for easier navigation
			step_w = 33.34; // default ~ 16h bei 24h (=48h daten)
			step_n = 16.67;  
			if (hours > 720) {step_w = 11.67;    step_n = 6;}   //  ~ 7 tage bei 30 Tage daten
			else if (hours >= 336){step_w = 15;    step_n = 7.5;}  //  ~ 3,5Tage  bei 7 Tage daten

			// Start position: show newer half of data (50-100% of timeline)
			x1 = 50;
			x2 = 100;
			
			hours = hours*2;  // request twice the data in time
            apiUrl += `&hours=${hours}`;
        }

        // Fetch data from API with gateway and device filter
        const response = await fetch(apiUrl);
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }

        const result = await response.json();

        if (!result.data || result.data.length === 0) {
            if (!silent) {
                showChartMessage('Keine Temperaturdaten verfügbar. Temperatur-Logging muss aktiviert sein.');
            }
            return;
        }

        // Cache data for re-rendering when display options change
        cachedTemperatureData = result.data;

        // Update available fields and filters
        updateAvailableFields(result.data);
        renderFilters();

        // Render chart
        renderTemperatureChart(result.data);

    } catch (error) {
        console.error('Error loading temperature data:', error);
        if (!silent) {
            showChartMessage('Fehler beim Laden der Temperaturdaten: ' + error.message);
        }
    }
}

// Parse time range string to hours
function parseTimeRange(range) {
    const match = range.match(/^(\d+)([hd])$/);
    if (!match) return 24;

    const value = parseInt(match[1]);
    const unit = match[2];

    return unit === 'h' ? value : value * 24;
}

// Save field settings to localStorage
function saveSelectedFields() {
	try {
       localStorage.setItem('vieventlog_graphic_fields', JSON.stringify([...selectedFields]));
		// Show success feedback
		const btn = document.getElementById('saveSelectedFieldsBtn');
		if (btn) {
			const originalText = btn.textContent;
			btn.textContent = '✓ gespeichert';
			btn.style.background = 'linear-gradient(135deg, #10b981 0%, #059669 100%)';
			setTimeout(() => {
				btn.textContent = originalText;
				btn.style.background = 'linear-gradient(135deg, #8b5cf6 0%, #7c3aed 100%)';
			}, 2000);
		}
	} catch (e) {
		console.error('Failed to save fields:', e);
		alert('Fehler beim Speichern der Einstellungen');
	}
}

// Load field settings from localStorage (called once on initial data load)
function loadSelectedFields() {
    try {
        const saved = localStorage.getItem('vieventlog_graphic_fields');
        if (!saved) return;
        const parsed = JSON.parse(saved);
        if (!Array.isArray(parsed) || parsed.length === 0) return;
        // Only replace current selection if at least one saved field is actually available
        const validFields = parsed.filter(field => availableDataFields.has(field));
        if (validFields.length === 0) return;
		// user selected fields only
		selectedFields.clear(); 
        validFields.forEach(field => selectedFields.add(field));
        console.log('Loaded fields from localStorage');
    } catch (e) {
        console.error('Failed to load fields:', e);
    }
}

// Reset fields to default
function presetSelectedFields() {
	if (confirm('Möchtest du die Selektion auf die Standardwerte zurücksetzen?')) {
		selectedFields.clear();
		// Clear from localStorage
		localStorage.removeItem('vieventlog_graphic_fields');
		if (temperatureChart) {
			loadTemperatureData();
		}
	}
}

// Update available data fields from response
function updateAvailableFields(data) {
    availableDataFields.clear();

    // Check which fields have non-null values
    data.forEach(snapshot => {
        Object.keys(snapshot).forEach(key => {
            if (key !== 'timestamp' && key !== 'installation_id' && key !== 'gateway_id' &&
                key !== 'device_id' && key !== 'account_id' && key !== 'account_name') {
                if (snapshot[key] !== null && snapshot[key] !== undefined) {
                    availableDataFields.add(key);
                }
            }
        });
    });

    // Auto-select important fields if nothing selected yet
    if (selectedFields.size === 0) {
        let hasHotWaterBuffer = false; // default: show heating circuit (IDU)
        // Get device settings
        const deviceInfo = window.currentDeviceInfo;
        const deviceKey = deviceInfo ? (deviceInfo.installationId + '_' + deviceInfo.deviceId) : null;
        const deviceSetting = deviceKey && window.deviceSettingsCache ? window.deviceSettingsCache[deviceKey] : null;
        if (deviceSetting && deviceSetting.hasHotWaterBuffer !== null && deviceSetting.hasHotWaterBuffer !== undefined) {
            hasHotWaterBuffer = deviceSetting.hasHotWaterBuffer;
        }

        // Default: Prefer new explicit fields over legacy fields
        let defaultFields, fallbackFields;
        if (hasHotWaterBuffer) {
            // With buffer: Show WP secondary circuit (common for heat pumps with buffer)
            defaultFields = [
                'outside_temp',
                'hp_secondary_circuit_supply_temp',  // WP secondary circuit supply
                'heating_circuit_0_delta_t',
                'return_temp',                       // Common return (after circuits)
                'dhw_temp',
                'buffer_temp'
            ];
            fallbackFields = ['secondary_supply_temp'];  // Legacy fallback for WP secondary
        } else {
            // Without buffer: Show heating circuit 0 (common supply temperature)
            defaultFields = [
                'outside_temp',
                'heating_circuit_0_supply_temp',     // Heating circuit 0 supply
                'heating_circuit_0_delta_t',
                'return_temp',                       // Common return (after circuits)
                'dhw_temp',
                'buffer_temp'
            ];
            fallbackFields = ['primary_supply_temp'];  // Legacy fallback for heating circuit
        }

        defaultFields.forEach(field => {
            if (availableDataFields.has(field)) {
                selectedFields.add(field);
            }
        });

        // Only add legacy fallbacks if corresponding new fields weren't added
        if (!selectedFields.has('hp_secondary_circuit_supply_temp') && !selectedFields.has('heating_circuit_0_supply_temp')) {
            fallbackFields.forEach(field => {
                if (availableDataFields.has(field)) {
                    selectedFields.add(field);
                }
            });
        }

        // Load persisted field selection once on first data load
        if (!savedFieldsLoaded) {
            savedFieldsLoaded = true;
            loadSelectedFields();
        }
		
    }
}

// Render filter checkboxes
function renderFilters() {
    const filtersContainer = document.getElementById('temperature-chart-filters');
    if (!filtersContainer) return;

    const fieldLabels = {
        // Basic temperatures
        'outside_temp': '🌡️ Außentemperatur',
        'calculated_outside_temp': '🌡️ Außentemp. (berechnet)',

        // Heat pump circuits (ODU) - only supply temps exist
        'hp_primary_circuit_supply_temp': '🔄 WP Primärkreis-Vorlauf (Lufteintritt)',
        'hp_secondary_circuit_supply_temp': '🔄 WP Sekundärkreis-Vorlauf',

        // Heating circuits (IDU) - only supply temps exist
        'heating_circuit_0_supply_temp': '🏠 Heizkreis 0 Vorlauf',
        'heating_circuit_1_supply_temp': '🏠 Heizkreis 1 Vorlauf',
        'heating_circuit_2_supply_temp': '🏠 Heizkreis 2 Vorlauf',
        'heating_circuit_3_supply_temp': '🏠 Heizkreis 3 Vorlauf',
        'heating_circuit_0_supply_temp_target': '🎯 Heizkreis 0 Vorlauf soll',
        'heating_circuit_1_supply_temp_target': '🎯 Heizkreis 1 Vorlauf soll',
        'heating_circuit_2_supply_temp_target': '🎯 Heizkreis 2 Vorlauf soll',
        'heating_circuit_3_supply_temp_target': '🎯 Heizkreis 3 Vorlauf soll',

        // Temperature spreads (deltaT) per circuit
        'heating_circuit_0_delta_t': '📊 Spreizung (ΔT)',
        'heating_circuit_1_delta_t': '📊 Heizkreis 1 Spreizung (ΔT)',
        'heating_circuit_2_delta_t': '📊 Heizkreis 2 Spreizung (ΔT)',
        'heating_circuit_3_delta_t': '📊 Heizkreis 3 Spreizung (ΔT)',

        // Common return temperature (system-wide, shared by all circuits)
        'return_temp': '↩️ Gemeinsamer Rücklauf',

        // DHW and storage
        'dhw_temp': '🚿 Warmwasser',
        'dhw_cylinder_middle_temp': '🚿 WW Mitte',
        'boiler_temp': '🔥 Kessel',
        'buffer_temp': '📦 Puffer',
        'buffer_temp_top': '📦 Puffer (oben)',

        // DEPRECATED: Legacy fields (kept for backward compatibility)
        'supply_temp': '↗️ Vorlauftemperatur (Legacy)',
        'primary_supply_temp': '↗️ Vorlauf IDU (Legacy)',
        'secondary_supply_temp': '↗️ Sekundär-Vorlauf ODU (Legacy)',
        'primary_return_temp': '↩️ Primär-Rücklauf (Legacy)',
        'secondary_return_temp': '↩️ Sekundär-Rücklauf (Legacy)',

        // Compressor
        'compressor_active': '⚙️ Kompressor aktiv',
        'compressor_speed': '🔧 Kompressor Drehzahl',
        'compressor_speed_setpoint': '🎯 Kompressor Drehzahl soll',
        'compressor_current': '⚡ Kompressor Strom',
        'compressor_pressure': '💨 Kompressor Druck',
        'compressor_oil_temp': '🛢️ Öl-Temp.',
        'compressor_motor_temp': '🔧 Motor-Temp.',
        'compressor_inlet_temp': '❄️ Eintritt-Temp.',
        'compressor_outlet_temp': '♨️ Austritt-Temp.',
        'compressor_hours': '⏱️ Betriebsstunden',
        'compressor_starts': '️🔧 Anzahl Starts',
        'compressor_power': '⚡ Leistungsaufnahme',

        // Pumps
        'circulation_pump_active': `🔄 ${getCirculationPumpLabel(0)}`,
        'heating_circuit_1_pump_active': `🔄 ${getCirculationPumpLabel(1)}`,
        'heating_circuit_2_pump_active': `🔄 ${getCirculationPumpLabel(2)}`,
        'heating_circuit_3_pump_active': `🔄 ${getCirculationPumpLabel(3)}`,
        'dhw_pump_active': '🚿 WW-Pumpe',
        'internal_pump_active': '🔄 Interne Pumpe',
        'internal_pump_target': '🎯 Interne Pumpe Leistung soll (%)',
        'internal_pump_current': '🔄 Interne Pumpe Leistung ist (%)',
        'fan_0_speed': '🌀 Lüfter 1 (%)',
        'fan_1_speed': '🌀 Lüfter 2 (%)',

        // Flow/Energy
        'volumetric_flow': '💧 Volumenstrom',
        'pressure_supply': '⏲️ Anlagendruck',
        'thermal_power': '🔥 Thermische Leistung',
        'cop': '📊 moment. Arbeitszahl (AZ)',

        // Operating state
        'four_way_valve': '🔀 4-Wege-Ventil',
        'four_way_valve_target': '🔀 4-Wege-Ventil soll',
        'four_way_valve_current': '🔀 4-Wege-Ventil ist',
        'burner_modulation': '🔥 Brenner Modulation',
        'secondary_heat_generator_status': '🔥 Zusatzheizung',
        'secondary_heat_generator_temperature_current': '🔥 Zusatzheizung Temperatur'
    };

    const categories = {
        'Temperaturen': ['outside_temp', 'calculated_outside_temp', 'dhw_temp', 'dhw_cylinder_middle_temp', 'boiler_temp',
                        'buffer_temp', 'buffer_temp_top', 'secondary_heat_generator_temperature_current'],
        'Kreise': ['supply_temp', 'return_temp',
                   'hp_primary_circuit_supply_temp', 'hp_secondary_circuit_supply_temp',
                   'heating_circuit_0_supply_temp', 'heating_circuit_1_supply_temp',
                   'heating_circuit_2_supply_temp', 'heating_circuit_3_supply_temp',
                   'heating_circuit_0_delta_t', 'heating_circuit_1_delta_t',
                   'heating_circuit_2_delta_t', 'heating_circuit_3_delta_t',
                   'primary_supply_temp', 'secondary_supply_temp', 'primary_return_temp', 'secondary_return_temp'],
        'Kompressor': ['compressor_active', 'compressor_speed', 'compressor_current', 'compressor_pressure',
                      'compressor_oil_temp', 'compressor_motor_temp', 'compressor_inlet_temp', 'compressor_outlet_temp',
                      'compressor_hours', 'compressor_starts', 'compressor_power'],
        'Info': [...circulationPumpFields, 'dhw_pump_active', 'internal_pump_active', 'four_way_valve_target', 'four_way_valve_current'],
        'Energie': ['volumetric_flow', 'pressure_supply', 'thermal_power', 'cop'],
        'Betrieb': ['burner_modulation', 'secondary_heat_generator_status']
    };

    // Setpoints and actuator values get a row of their own that starts collapsed,
    // so the columns above stay short (#302)
    const extraFields = ['heating_circuit_0_supply_temp_target', 'heating_circuit_1_supply_temp_target',
                         'heating_circuit_2_supply_temp_target', 'heating_circuit_3_supply_temp_target',
                         'compressor_speed_setpoint', 'internal_pump_target', 'internal_pump_current',
                         'fan_0_speed', 'fan_1_speed'].filter(f => availableDataFields.has(f));

    const checkboxHtml = field => `
                <label class="filter-checkbox">
                    <input type="checkbox" value="${field}" ${selectedFields.has(field) ? 'checked' : ''} onchange="toggleField('${field}')">
                    <span>${fieldLabels[field] || field}</span>
                </label>
            `;

    let html = '<div class="filter-categories">';
	
	let categoriesCnt = 0;
	let btnPos = 0;
    
	//	count categories with elements, use to position buttons
	Object.entries(categories).forEach(([category, fields]) => {
        const availableInCategory = fields.filter(f => availableDataFields.has(f));
        if (availableInCategory.length === 0) return;
        categoriesCnt ++;
    });
	
	Object.entries(categories).forEach(([category, fields]) => {
        const availableInCategory = fields.filter(f => availableDataFields.has(f));
        if (availableInCategory.length === 0) return;
		btnPos ++;
        html += `<div class="filter-category">`;
        html += `<h4>${category}</h4>`;
        html += `<div class="filter-checkboxes">`;

        availableInCategory.forEach(field => { html += checkboxHtml(field); });
		// display save/reset fileds butons underneath the last field list
		if ( categoriesCnt == btnPos) {
            html += `
			<div class="field-persistence-buttons">
                <button id="saveSelectedFieldsBtn" title="Selektion speichern" class="field-btn field-btn-save" onclick="saveSelectedFields()">💾 Speichern</button>
                <button id="presetSelectedFieldsBtn" class="field-btn field-btn-reset" onclick="presetSelectedFields()">↺ Reset</button>
            </div>
            `;
		}
        html += `</div></div>`;
    });

    html += '</div>';

    // Outside the grid: a row spanning all columns would keep auto-fit from collapsing empty tracks
    if (extraFields.length > 0) {
        const open = extraFiltersOpen ?? extraFields.some(f => selectedFields.has(f));
        html += `<details class="filter-category-extra" ${open ? 'open' : ''} ontoggle="extraFiltersOpen = this.open">`;
        html += `<summary>Soll-/Stellwerte (${extraFields.length})</summary>`;
        html += `<div class="filter-checkboxes">`;
        extraFields.forEach(field => { html += checkboxHtml(field); });
        html += `</div></details>`;
    }

    filtersContainer.innerHTML = html;
}

// Toggle field selection
function toggleField(field) {
    if (selectedFields.has(field)) {
        selectedFields.delete(field);
    } else {
        selectedFields.add(field);
    }
    if (cachedTemperatureData && cachedTemperatureData.length > 0) {
        renderTemperatureChart(cachedTemperatureData);
    }
}

// Render ECharts temperature chart
function renderTemperatureChart(data) {
    if (!temperatureChart || data.length === 0) return;

    // Prepare series data - timestamps are ISO-8601 strings
    const timestamps = data.map(d => {
        // Parse ISO-8601 string (e.g., "2025-11-21T08:33:04Z")
        const date = new Date(d.timestamp);

        // Validate the date
        if (isNaN(date.getTime())) {
            console.error('Invalid timestamp:', d.timestamp);
            return Date.now();
        }

        return date.getTime(); // Convert to milliseconds for ECharts
    });
    const series = [];
    const legend = [];

    // Field configurations
    const fieldConfig = {
        // Temperatures (main axis)
        'outside_temp': { type: 'line', yAxisIndex: 0, color: '#4285f4', smooth: true },
        'calculated_outside_temp': { type: 'line', yAxisIndex: 0, color: '#6fa8dc', smooth: true },
        'primary_supply_temp': { type: 'line', yAxisIndex: 0, color: '#ea4335', smooth: true, opacity: 0.5 },
        'secondary_supply_temp': { type: 'line', yAxisIndex: 0, color: '#ff6f00', smooth: true, opacity: 0.5 },
        'return_temp': { type: 'line', yAxisIndex: 0, color: '#34a853', smooth: true },
        'primary_return_temp': { type: 'line', yAxisIndex: 0, color: '#57bb8a', smooth: true, opacity: 0.5 },
        'secondary_return_temp': { type: 'line', yAxisIndex: 0, color: '#7cb342', smooth: true, opacity: 0.5 },
        'supply_temp': { type: 'line', yAxisIndex: 0, color: '#999999', smooth: true, opacity: 0.5 },
        'dhw_temp': { type: 'line', yAxisIndex: 0, color: '#fbbc04', smooth: true },
        'dhw_cylinder_middle_temp': { type: 'line', yAxisIndex: 0, color: '#fdd663', smooth: true },
        'boiler_temp': { type: 'line', yAxisIndex: 0, color: '#ff5722', smooth: true },
        'buffer_temp': { type: 'line', yAxisIndex: 0, color: '#9c27b0', smooth: true },
        'buffer_temp_top': { type: 'line', yAxisIndex: 0, color: '#ba68c8', smooth: true },
        'compressor_oil_temp': { type: 'line', yAxisIndex: 0, color: '#795548', smooth: true },
        'compressor_motor_temp': { type: 'line', yAxisIndex: 0, color: '#8d6e63', smooth: true },
        'compressor_inlet_temp': { type: 'line', yAxisIndex: 0, color: '#0288d1', smooth: true },
        'compressor_outlet_temp': { type: 'line', yAxisIndex: 0, color: '#d32f2f', smooth: true },
        'secondary_heat_generator_temperature_current': { type: 'line', yAxisIndex: 0, color: '#ff0077', smooth: true },
        // Heat pump circuits
        'hp_primary_circuit_supply_temp': { type: 'line', yAxisIndex: 0, color: '#e74c3c', smooth: true },
        'hp_secondary_circuit_supply_temp': { type: 'line', yAxisIndex: 0, color: '#9b59b6', smooth: true },
        // Heating circuits
        'heating_circuit_0_supply_temp': { type: 'line', yAxisIndex: 0, color: '#e67e22', smooth: true },
        'heating_circuit_1_supply_temp': { type: 'line', yAxisIndex: 0, color: '#16a085', smooth: true },
        'heating_circuit_2_supply_temp': { type: 'line', yAxisIndex: 0, color: '#2980b9', smooth: true },
        'heating_circuit_3_supply_temp': { type: 'line', yAxisIndex: 0, color: '#8e44ad', smooth: true },
        'heating_circuit_0_supply_temp_target': { type: 'line', yAxisIndex: 0, color: '#e67e22', step: 'end', lineStyle: { type: 'dotted' } },
        'heating_circuit_1_supply_temp_target': { type: 'line', yAxisIndex: 0, color: '#16a085', step: 'end', lineStyle: { type: 'dotted' } },
        'heating_circuit_2_supply_temp_target': { type: 'line', yAxisIndex: 0, color: '#2980b9', step: 'end', lineStyle: { type: 'dotted' } },
        'heating_circuit_3_supply_temp_target': { type: 'line', yAxisIndex: 0, color: '#8e44ad', step: 'end', lineStyle: { type: 'dotted' } },
        // Temperature spreads (deltaT)
        'heating_circuit_0_delta_t': { type: 'line', yAxisIndex: 0, color: '#f39c12', smooth: true },
        'heating_circuit_1_delta_t': { type: 'line', yAxisIndex: 0, color: '#1abc9c', smooth: true },
        'heating_circuit_2_delta_t': { type: 'line', yAxisIndex: 0, color: '#3498db', smooth: true },
        'heating_circuit_3_delta_t': { type: 'line', yAxisIndex: 0, color: '#9b59b6', smooth: true },

		// 4/3 Valve Position
		'four_way_valve_current': { type: 'line', yAxisIndex: 0, color: '#57bb8a', smooth: true },
        'four_way_valve_target': { type: 'line', yAxisIndex: 0, color: '#7cb342', smooth: true },

        // Boolean states (secondary axis)
        'compressor_active': { type: 'line', yAxisIndex: 1, color: '#f4b400', step: 'end' },
        'circulation_pump_active': { type: 'line', yAxisIndex: 1, color: '#0f9d58', step: 'end' },
        'heating_circuit_1_pump_active': { type: 'line', yAxisIndex: 1, color: '#00acc1', step: 'end' },
        'heating_circuit_2_pump_active': { type: 'line', yAxisIndex: 1, color: '#c0ca33', step: 'end' },
        'heating_circuit_3_pump_active': { type: 'line', yAxisIndex: 1, color: '#f06292', step: 'end' },
        'dhw_pump_active': { type: 'line', yAxisIndex: 1, color: '#4285f4', step: 'end' },
        'internal_pump_active': { type: 'line', yAxisIndex: 1, color: '#9c27b0', step: 'end' },
        'secondary_heat_generator_status': { type: 'line', yAxisIndex: 1, color: '#ff1744', step: 'end' },

        // Power/COP/Flow (tertiary axis)
        'compressor_speed': { type: 'line', yAxisIndex: 2, color: '#ff9800', smooth: true },
        'compressor_speed_setpoint': { type: 'line', yAxisIndex: 2, color: '#ff9800', step: 'end', lineStyle: { type: 'dotted' } },
        // Percent on the left axis like the 4/3 valve position, flow (l/h) on the right axis would squash it
        'internal_pump_current': { type: 'line', yAxisIndex: 0, color: '#9c27b0', smooth: true },
        'internal_pump_target': { type: 'line', yAxisIndex: 0, color: '#9c27b0', step: 'end', lineStyle: { type: 'dotted' } },
        'fan_0_speed': { type: 'line', yAxisIndex: 0, color: '#26a69a', smooth: true },
        'fan_1_speed': { type: 'line', yAxisIndex: 0, color: '#80cbc4', smooth: true },
        'compressor_current': { type: 'line', yAxisIndex: 2, color: '#3f51b5', smooth: true },
        'compressor_pressure': { type: 'line', yAxisIndex: 2, color: '#00bcd4', smooth: true },
        'compressor_hours': { type: 'line', yAxisIndex: 2, color: '#607d8b', smooth: true },
        'compressor_starts': { type: 'line', yAxisIndex: 2, color: '#7cb342', smooth: true },
        'compressor_power': { type: 'line', yAxisIndex: 2, color: '#e91e63', smooth: true },
        'volumetric_flow': { type: 'line', yAxisIndex: 2, color: '#2196f3', smooth: true },
        'pressure_supply': { type: 'line', yAxisIndex: 3, color: '#00e5ff', smooth: true },
        'thermal_power': { type: 'line', yAxisIndex: 2, color: '#ff5722', smooth: true },
        'cop': { type: 'line', yAxisIndex: 2, color: '#4caf50', smooth: true },
        'burner_modulation': { type: 'line', yAxisIndex: 2, color: '#ff6f00', smooth: true }
    };

    const fieldNames = {
        // Basic temperatures
        'outside_temp': 'Außentemp.',
        'calculated_outside_temp': 'Außentemp. (ged.)',

        // Heat pump circuits
        'hp_primary_circuit_supply_temp': 'WP Primär VL',
        'hp_secondary_circuit_supply_temp': 'WP Sekundär VL',

        // Heating circuits
        'heating_circuit_0_supply_temp': 'HK0 VL',
        'heating_circuit_1_supply_temp': 'HK1 VL',
        'heating_circuit_2_supply_temp': 'HK2 VL',
        'heating_circuit_3_supply_temp': 'HK3 VL',

        // Temperature spreads (deltaT)
        'heating_circuit_0_delta_t': 'ΔT',
        'heating_circuit_1_delta_t': 'HK1 ΔT',
        'heating_circuit_2_delta_t': 'HK2 ΔT',
        'heating_circuit_3_delta_t': 'HK3 ΔT',

        // Common return
        'return_temp': 'Gemeins. RL',

        // DHW and storage
        'dhw_temp': 'Warmwasser',
        'dhw_cylinder_middle_temp': 'WW Mitte',
        'boiler_temp': 'Kessel',
        'buffer_temp': 'Puffer',
        'buffer_temp_top': 'Puffer (oben)',

        // DEPRECATED: Legacy fields
        'supply_temp': 'Vorlauf (L)',
        'primary_supply_temp': 'Vorlauf IDU (L)',
        'secondary_supply_temp': 'Sek.-Vorlauf ODU (L)',
        'primary_return_temp': 'Primär-RL (L)',
        'secondary_return_temp': 'Sek.-RL (L)',

		// Compressor
        'compressor_active': 'Kompressor',
        'compressor_speed': 'Drehzahl',
        'compressor_current': 'Strom',
        'compressor_pressure': 'Druck',
        'compressor_oil_temp': 'Öl-Temp.',
        'compressor_motor_temp': 'Motor-Temp.',
        'compressor_inlet_temp': 'Eintritt-Temp.',
        'compressor_outlet_temp': 'Austritt-Temp.',
        'compressor_hours': 'Betriebsstunden',
        'compressor_starts': 'Starts',
        'compressor_power': 'Leistung',
		
		// 4/3 Valve
		'four_way_valve_current': 'V ist',
		'four_way_valve_target': 'V soll',
		// other info
        'circulation_pump_active': getCirculationPumpLabel(0),
        'heating_circuit_1_pump_active': getCirculationPumpLabel(1),
        'heating_circuit_2_pump_active': getCirculationPumpLabel(2),
        'heating_circuit_3_pump_active': getCirculationPumpLabel(3),
        'dhw_pump_active': 'WW-Pumpe',
        'internal_pump_active': 'Int. Pumpe',
        'internal_pump_target': 'Int. Pumpe soll %',
        'internal_pump_current': 'Int. Pumpe ist %',
        'fan_0_speed': 'Lüfter 1 %',
        'fan_1_speed': 'Lüfter 2 %',
        'compressor_speed_setpoint': 'Drehzahl soll',
        'heating_circuit_0_supply_temp_target': 'HK0 VL soll',
        'heating_circuit_1_supply_temp_target': 'HK1 VL soll',
        'heating_circuit_2_supply_temp_target': 'HK2 VL soll',
        'heating_circuit_3_supply_temp_target': 'HK3 VL soll',
		// Power/COP/Flow
        'volumetric_flow': 'Volumenstrom',
        'pressure_supply': 'Anlagendruck (bar)',
        'thermal_power': 'Therm. Leistung',
        'cop': 'AZ',
        'burner_modulation': 'Brenner Mod.',
        'secondary_heat_generator_status': 'Zusatzheizung',
        'secondary_heat_generator_temperature_current': 'Zusatzheizung Temp.'
    };

    // Series with on/off states (names may contain user-defined circuit names) and with numbers
    const booleanSeries = new Set();
    const numericSeries = new Set();

    // Create series for selected fields
    selectedFields.forEach(field => {
        const config = fieldConfig[field];
        if (!config) return;

        const seriesData = data.map((d, index) => {
            const value = d[field];
            // Convert boolean to number for chart
            let numValue;
            if (typeof value === 'boolean') {
                booleanSeries.add(fieldNames[field] || field);
                numValue = value ? 1 : 0;
            } else if (field === 'secondary_heat_generator_status' && typeof value === 'string') {
                // standby/off = off, heating/on = on (see #291)
                booleanSeries.add(fieldNames[field] || field);
                numValue = (value.toLowerCase() === 'heating' || value.toLowerCase() === 'on') ? 1 : 0;
            } else {
                if (typeof value === 'number') numericSeries.add(fieldNames[field] || field);
                numValue = value;
            }
            // Return [timestamp, value] pair for ECharts time axis
            return [timestamps[index], numValue];
        });

        series.push({
            name: fieldNames[field] || field,
            type: config.type,
            data: seriesData,
            smooth: smoothdata,
            step: config.step || false,
            yAxisIndex: config.yAxisIndex,
            itemStyle: { color: config.color },
            lineStyle: { color: config.color, width: 2, ...config.lineStyle },
            showSymbol: symbolshow,
            connectNulls: nullconnect
        });

        legend.push(fieldNames[field] || field);
    });

    // Determine axis formatter based on time range
    const hours = parseTimeRange(currentTimeRange);
    const xAxisFormatter = hours <= 24 ? '{HH}:{mm}' : '{MM}-{dd} {HH}:{mm}';
    // Only show the right-hand axes that have series
    const hasAxis2Fields = [...selectedFields].some(f => fieldConfig[f]?.yAxisIndex === 2);
    const showPressureAxis = selectedFields.has('pressure_supply');

    // Chart options
    const option = {
        title: {
            text: '',
            left: 'center'
        },
        tooltip: {
            trigger: 'axis',
            axisPointer: {
                type: 'cross',
                animation: false
            },
            formatter: function(params) {
                let result = params[0].axisValueLabel + '<br/>';
                params.forEach(param => {
                    // param.value is [timestamp, value] array for time-series data
                    const value = Array.isArray(param.value) ? param.value[1] : param.value;

                    if (value !== null && value !== undefined) {
                        // Format boolean values
                        const isOnOff = booleanSeries.has(param.seriesName) ||
                            (!numericSeries.has(param.seriesName) && (param.seriesName.includes('aktiv') || param.seriesName.includes('Pumpe')));
                        const displayValue = isOnOff
                            ? (value === 1 ? 'AN' : 'AUS')
                            : (typeof value === 'number' ? value.toFixed(2) : value);
                        result += `${param.marker} ${param.seriesName}: <strong>${displayValue}</strong><br/>`;
                    }
                });
                return result;
            }
        },
        legend: {
            data: legend,
            top: 30,
            type: 'scroll',
            pageButtonPosition: 'start',
			textStyle: {color: "#ffffff"}            
        },
        grid: {
            left: '3%',
            right: '4%',
            bottom: '80px',
            top: '100px',
            containLabel: true
        },
        xAxis: {
            type: 'time',
            boundaryGap: false,
   			nameTextStyle: {color: "#ffffff"},
            axisLabel: {
   				color: "#ffffff",
                formatter: xAxisFormatter
            }
        },
        yAxis: [
            {
                type: 'value',
                name: 'Temperatur (°C)',
       			nameTextStyle: {color: "#ffffff"},
                position: 'left',
                // Minimum and maximum variations according to the value of incoming
                // Add 20% padding below and 10% above for better readability
                min: function(value){
                    return Math.floor(value.min - 0.2 * Math.abs(value.min));
                },
                max: function(value){
                    return Math.ceil(1.1 * value.max);
                },
                axisLabel: {
   				    color: "#ffffff",
                    formatter: '{value} °C'
                }
            },
            {
                type: 'value',
                name: 'Status',
   				nameTextStyle: {color: "#0f9d58"},
                position: 'right',
                min: 0,
                max: 1,
                interval: 1,
                axisLabel: {
       				color: "#0f9d58",
                    formatter: function(value) {
                        return value === 1 ? 'AN' : 'AUS';
                    }
                }
            },
            {
                type: 'value',
                show: hasAxis2Fields,
                name: 'Leistung;\nFlow',
				nameTextStyle: {color: "#ffffff"},
				axisLabel: {color: "#ffffff"},
                position: 'right',
                // Dynamic Y-axis scaling based on value range
                // For small values (<100, e.g. temperatures, compressor pressure, ...): 10% padding below, 10% above
                // For large values (>=100, e.g. compressor power, flow): 0.5% padding to reduce empty space
                // For very large values (>=1000, e.g. compressor hours, starts): no padding
				min: function(value) {
                    if (value.min < 100.0) return Math.floor(value.min - 0.1 * Math.abs(value.min));
					if (value.min > 1000.0) return Math.floor(value.min);
                    return Math.floor(value.min - 0.005 * Math.abs(value.min));
                },
                max: function(value){
					if (value.max < 100.0) return Math.ceil(1.1 * value.max);
					if (value.max > 1000.0) return Math.ceil(value.max);
					return Math.ceil(1.005 * value.max);
				},
                offset: 60
            },
            {
                type: 'value',
                show: showPressureAxis,
                name: 'Druck\n(bar)',
                nameTextStyle: {color: '#00e5ff'},
                position: 'right',
                min: function(value) {
                    return Math.max(0, Math.floor((value.min - 0.5) * 10) / 10);
                },
                max: function(value) {
                    return Math.ceil((value.max + 0.5) * 10) / 10;
                },
                axisLabel: {color: '#00e5ff'},
                splitLine: {show: false},
                offset: hasAxis2Fields ? 120 : 60
            }
        ],
        dataZoom: [
            {
                type: 'slider',
                show: true,
                xAxisIndex: [0],
                start: x1,
                end: x2,
                bottom: 10
            },
            {
                type: 'inside',
                xAxisIndex: [0],
                start: 0,
                end: 100
            }
        ],
        series: series
    };

    temperatureChart.setOption(option, true);
}

// Show message in chart
function showChartMessage(message) {
    const chartContainer = document.getElementById('temperature-chart');
    if (chartContainer) {
        chartContainer.innerHTML = `<div style="display: flex; align-items: center; justify-content: center; height: 100%; color: #666;">${message}</div>`;
    }
}

// Cleanup on page unload
window.addEventListener('beforeunload', () => {
    if (temperatureChartRefreshInterval) {
        clearInterval(temperatureChartRefreshInterval);
    }
    if (temperatureChart) {
        temperatureChart.dispose();
    }
});

// Add CSS styles for chart
const chartStyles = document.createElement('style');
chartStyles.textContent = `
.temperature-chart-container {
    background: linear-gradient(135deg, #1e1e2e 0%, #262637 100%);
    border: 1px solid rgba(255,255,255,0.1);
    border-radius: 10px;
    padding: 25px;
    margin-bottom: 20px;
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.3);
    width: 100%;
    grid-column: 1 / -1; /* Span all columns in the grid */
}

@media (max-width: 768px) {
    .temperature-chart-container {
        padding: 15px;
    }
}

.chart-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 15px;
    flex-wrap: wrap;
}

.chart-header h2 {
    margin: 0;
    font-size: 1.5rem;
    color: #fff;
}

.time-range-selector {
    display: flex;
    gap: 5px;
    flex-wrap: wrap;
}

.time-btn {
    padding: 6px 12px;
    border: 1px solid rgba(255,255,255,0.2);
    background: rgba(255,255,255,0.05);
    color: #e0e0e0;
    cursor: pointer;
    border-radius: 4px;
    font-size: 0.9rem;
    transition: all 0.2s;
}

.time-btn:hover {
    background: rgba(255,255,255,0.1);
    border-color: rgba(255,255,255,0.3);
}

.time-btn.active {
    background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
    color: white;
    border-color: rgba(102, 126, 234, 0.5);
    box-shadow: 0 2px 8px rgba(102, 126, 234, 0.3);
}

.chart-filters {
    margin-top: 15px;
    padding: 15px;
    background: rgba(0,0,0,0.2);
    border: 1px solid rgba(255,255,255,0.1);
    border-radius: 6px;
}

.filter-categories {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 15px;
}

.filter-category h4 {
    margin: 0 0 10px 0;
    font-size: 0.95rem;
    color: #e0e0e0;
    font-weight: 600;
}

.filter-checkboxes {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.filter-checkbox {
    display: flex;
    align-items: center;
    cursor: pointer;
    font-size: 0.9rem;
    color: #c0c0d0;
}

.filter-checkbox input {
    margin-right: 8px;
    cursor: pointer;
}

.filter-category-extra {
    margin-top: 15px;
    padding-top: 12px;
    border-top: 1px solid rgba(255,255,255,0.1);
}

.filter-category-extra summary {
    font-size: 0.95rem;
    color: #e0e0e0;
    font-weight: 600;
    cursor: pointer;
    user-select: none;
}

.filter-category-extra .filter-checkboxes {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
    gap: 8px 15px;
    margin-top: 10px;
}

.chart-display-options {
    display: flex;
    gap: 20px;
    flex-wrap: wrap;
}

.display-option {
    display: flex;
    align-items: center;
    cursor: pointer;
    font-size: 0.9rem;
    color: #c0c0d0;
}

.display-option input {
    margin-right: 6px;
    cursor: pointer;
}

.display-option span {
    user-select: none;
}

.filters-loading {
    text-align: center;
    color: #a0a0b0;
    padding: 10px;
}

.field-persistence-buttons {
    display: flex;
    gap: 8px;
    margin-top: 10px;
    justify-content: flex-end;
}

.field-btn {
    padding: 6px 14px;
    border: 1px solid rgba(255,255,255,0.2);
    background: rgba(255,255,255,0.05);
    color: #e0e0e0;
    cursor: pointer;
    border-radius: 4px;
    font-size: 0.85rem;
    transition: all 0.2s;
      margin-top: 15px;
}

.field-btn:hover {
    background: rgba(255,255,255,0.12);
    border-color: rgba(255,255,255,0.3);
}

.field-btn-save.field-btn-saved {
    background: linear-gradient(135deg, #10b981 0%, #059669 100%);
    border-color: rgba(16, 185, 129, 0.5);
    color: #fff;
}

@media (max-width: 768px) {
    .chart-header {
        flex-direction: column;
        align-items: flex-start;
    }

    .time-range-selector {
        margin-top: 10px;
    }

    .filter-categories {
        grid-template-columns: 1fr;
    }
}
`;
document.head.appendChild(chartStyles);
