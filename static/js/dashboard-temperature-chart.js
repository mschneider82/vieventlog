// Dashboard Temperature Chart
// ECharts-based temperature and sensor data visualization

let temperatureChart = null;
let temperatureChartRefreshInterval = null;
let temperatureChartDevice = null; // Installation, gateway and device the chart currently shows
let temperatureLoadRun = 0;        // Drops answers of a request that a newer one has overtaken
let currentTimeRange = '24h';
let customTemperatureDate = null;
let availableDataFields = new Set();
let selectedFields = new Set();
let cachedTemperatureData = null;  // Store current data for re-rendering
let savedFieldsLoaded = false;     // Flag: persisted fields loaded once from localStorage
// A click on a small curve shows that series (focusTemperatureSeries). From the overview it comes as
// ?series=… in the address the page was opened with; the page drops it from the address right away.
let pendingFocus = new URLSearchParams(window.location.search).get('series');
let focusBefore = null;            // Selection before the first focus, for "Vorherige Auswahl"
if (pendingFocus) {
    const address = new URL(window.location.href);
    address.searchParams.delete('series');
    history.replaceState(null, '', address.pathname + address.search + address.hash);
}

// User preferences for chart display (previously auto-determined based on time range)
let nullconnect = false;  // Connect points across null values
let symbolshow = false;   // Show data points as symbols
let smoothdata = true;    // Apply smoothing to line charts

// zoom parms
var x1 = 50;  // Start position: show newer half of data (50-100% of timeline)
var x2 = 100;
var step_w = 33.34; // step size when panning
var step_n = 16.67;  // _n= narrow step _w= wide Step

const TEMPERATURE_RANGES = [
    ['1h', '1 h'], ['6h', '6 h'], ['12h', '12 h'], ['24h', '24 h'], ['48h', '48 h'], ['72h', '72 h'],
    ['7d', '7 Tage'], ['30d', '30 Tage'], ['90d', '90 Tage']
];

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

// Line styles besides the solid line. A dotted line always is a setpoint.
// The marks in the selection (vc-heating.css, .hz-series__mark) draw the same patterns.
const CHART_DASH = {
    dashed: [6, 4],
    dotted: [2, 3],
    dashdot: [8, 3, 2, 3],
    dashdotdot: [8, 3, 2, 3, 2, 3],
    longdash: [14, 4]
};

// Every series of the chart.
//   label  name in the selection          name   short name in legend and tooltip
//   axis   0 temperature and percent, 1 on/off, 2 power and flow, 3 pressure
//   color  slot of the series palette (--color-series-N)
//   dash   line style, see CHART_DASH     step   setpoints and states are drawn as steps
//   faded  legacy series, kept for old recordings
// A colour belongs to its series and never changes with the selection. Every line has its own
// pair of colour and line style; a setpoint takes the colour of its actual value and the
// dotted line. On/off states sit on their own axis and only need distinct colours among
// themselves. Power, heat and COP keep the hues of the energy page (blue, red, violet) as long
// dashes.
const CHART_FIELDS = {
    // Temperatures
    'outside_temp': { label: 'Außentemperatur', name: 'Außentemp.', axis: 0, color: 1, unit: '°C' },
    'calculated_outside_temp': { label: 'Außentemp. (berechnet)', name: 'Außentemp. (ged.)', axis: 0, color: 1, dash: 'dashed', unit: '°C' },
    'dhw_temp': { label: 'Warmwasser', name: 'Warmwasser', axis: 0, color: 4, unit: '°C' },
    'dhw_cylinder_middle_temp': { label: 'WW Mitte', name: 'WW Mitte', axis: 0, color: 4, dash: 'dashed', unit: '°C' },
    'boiler_temp': { label: 'Kessel', name: 'Kessel', axis: 0, color: 8, dash: 'dashed', unit: '°C' },
    'buffer_temp': { label: 'Puffer', name: 'Puffer', axis: 0, color: 7, unit: '°C' },
    'buffer_temp_top': { label: 'Puffer (oben)', name: 'Puffer (oben)', axis: 0, color: 7, dash: 'dashdot', unit: '°C' },
    'secondary_heat_generator_temperature_current': { label: 'Zusatzheizung Temperatur', name: 'Zusatzheizung Temp.', axis: 0, color: 8, dash: 'dashdotdot', unit: '°C' },

    // Heat pump circuits (ODU) - only supply temps exist
    'hp_primary_circuit_supply_temp': { label: 'WP Primärkreis-Vorlauf (Lufteintritt)', name: 'WP Primär VL', axis: 0, color: 1, dash: 'dashdot', unit: '°C' },
    'hp_secondary_circuit_supply_temp': { label: 'WP Sekundärkreis-Vorlauf', name: 'WP Sekundär VL', axis: 0, color: 8, unit: '°C' },

    // Heating circuits (IDU) - only supply temps exist
    'heating_circuit_0_supply_temp': { label: 'Heizkreis 0 Vorlauf', name: 'HK0 VL', axis: 0, color: 2, unit: '°C' },
    'heating_circuit_1_supply_temp': { label: 'Heizkreis 1 Vorlauf', name: 'HK1 VL', axis: 0, color: 6, unit: '°C' },
    'heating_circuit_2_supply_temp': { label: 'Heizkreis 2 Vorlauf', name: 'HK2 VL', axis: 0, color: 7, dash: 'dashed', unit: '°C' },
    'heating_circuit_3_supply_temp': { label: 'Heizkreis 3 Vorlauf', name: 'HK3 VL', axis: 0, color: 3, dash: 'dashed', unit: '°C' },
    'heating_circuit_0_supply_temp_target': { label: 'Heizkreis 0 Vorlauf soll', name: 'HK0 VL soll', axis: 0, color: 2, dash: 'dotted', step: true, unit: '°C' },
    'heating_circuit_1_supply_temp_target': { label: 'Heizkreis 1 Vorlauf soll', name: 'HK1 VL soll', axis: 0, color: 6, dash: 'dotted', step: true, unit: '°C' },
    'heating_circuit_2_supply_temp_target': { label: 'Heizkreis 2 Vorlauf soll', name: 'HK2 VL soll', axis: 0, color: 7, dash: 'dotted', step: true, unit: '°C' },
    'heating_circuit_3_supply_temp_target': { label: 'Heizkreis 3 Vorlauf soll', name: 'HK3 VL soll', axis: 0, color: 3, dash: 'dotted', step: true, unit: '°C' },

    // Temperature spreads (deltaT) per circuit
    'heating_circuit_0_delta_t': { label: 'Spreizung (ΔT)', name: 'ΔT', axis: 0, color: 5, unit: 'K' },
    'heating_circuit_1_delta_t': { label: 'Heizkreis 1 Spreizung (ΔT)', name: 'HK1 ΔT', axis: 0, color: 5, dash: 'dashed', unit: 'K' },
    'heating_circuit_2_delta_t': { label: 'Heizkreis 2 Spreizung (ΔT)', name: 'HK2 ΔT', axis: 0, color: 5, dash: 'dashdot', unit: 'K' },
    'heating_circuit_3_delta_t': { label: 'Heizkreis 3 Spreizung (ΔT)', name: 'HK3 ΔT', axis: 0, color: 5, dash: 'dashdotdot', unit: 'K' },

    // Common return temperature (system-wide, shared by all circuits)
    'return_temp': { label: 'Gemeinsamer Rücklauf', name: 'Gemeins. RL', axis: 0, color: 3, unit: '°C' },

    // DEPRECATED: Legacy fields (kept for backward compatibility)
    'supply_temp': { label: 'Vorlauftemperatur (Legacy)', name: 'Vorlauf (L)', axis: 0, color: 2, dash: 'dashed', faded: true, unit: '°C' },
    'primary_supply_temp': { label: 'Vorlauf IDU (Legacy)', name: 'Vorlauf IDU (L)', axis: 0, color: 2, dash: 'dashdot', faded: true, unit: '°C' },
    'secondary_supply_temp': { label: 'Sekundär-Vorlauf ODU (Legacy)', name: 'Sek.-Vorlauf ODU (L)', axis: 0, color: 8, dash: 'longdash', faded: true, unit: '°C' },
    'primary_return_temp': { label: 'Primär-Rücklauf (Legacy)', name: 'Primär-RL (L)', axis: 0, color: 3, dash: 'dashdot', faded: true, unit: '°C' },
    'secondary_return_temp': { label: 'Sekundär-Rücklauf (Legacy)', name: 'Sek.-RL (L)', axis: 0, color: 3, dash: 'longdash', faded: true, unit: '°C' },

    // Compressor
    'compressor_active': { label: 'Kompressor aktiv', name: 'Kompressor', axis: 1, color: 6, step: true },
    'compressor_speed': { label: 'Kompressor Drehzahl', name: 'Drehzahl', axis: 2, color: 5, dash: 'longdash' },
    'compressor_speed_setpoint': { label: 'Kompressor Drehzahl soll', name: 'Drehzahl soll', axis: 2, color: 5, dash: 'dotted', step: true },
    'compressor_current': { label: 'Kompressor Strom', name: 'Strom', axis: 2, color: 7, dash: 'dashdotdot' },
    'compressor_pressure': { label: 'Kompressor Druck', name: 'Druck', axis: 2, color: 3, dash: 'dashdotdot' },
    'compressor_oil_temp': { label: 'Öl-Temp.', name: 'Öl-Temp.', axis: 0, color: 4, dash: 'dashdot', unit: '°C' },
    'compressor_motor_temp': { label: 'Motor-Temp.', name: 'Motor-Temp.', axis: 0, color: 6, dash: 'dashed', unit: '°C' },
    'compressor_inlet_temp': { label: 'Eintritt-Temp.', name: 'Eintritt-Temp.', axis: 0, color: 3, dash: 'longdash', unit: '°C' },
    'compressor_outlet_temp': { label: 'Austritt-Temp.', name: 'Austritt-Temp.', axis: 0, color: 2, dash: 'longdash', unit: '°C' },
    'compressor_hours': { label: 'Betriebsstunden', name: 'Betriebsstunden', axis: 2, color: 1, dash: 'dashdotdot' },
    'compressor_starts': { label: 'Anzahl Starts', name: 'Starts', axis: 2, color: 6, dash: 'dashdotdot' },
    'compressor_power': { label: 'Leistungsaufnahme', name: 'Leistung', axis: 2, color: 1, dash: 'longdash' },

    // Pumps, fans and valve
    'circulation_pump_active': { label: () => getCirculationPumpLabel(0), name: () => getCirculationPumpLabel(0), axis: 1, color: 1, step: true },
    'heating_circuit_1_pump_active': { label: () => getCirculationPumpLabel(1), name: () => getCirculationPumpLabel(1), axis: 1, color: 3, step: true },
    'heating_circuit_2_pump_active': { label: () => getCirculationPumpLabel(2), name: () => getCirculationPumpLabel(2), axis: 1, color: 7, step: true },
    'heating_circuit_3_pump_active': { label: () => getCirculationPumpLabel(3), name: () => getCirculationPumpLabel(3), axis: 1, color: 5, step: true },
    'dhw_pump_active': { label: 'WW-Pumpe', name: 'WW-Pumpe', axis: 1, color: 4, step: true },
    'internal_pump_active': { label: 'Interne Pumpe', name: 'Int. Pumpe', axis: 1, color: 2, step: true },
    // Percent on the left axis like the 4/3 valve position, flow (l/h) on the right axis would squash it
    'internal_pump_target': { label: 'Interne Pumpe Leistung soll (%)', name: 'Int. Pumpe soll %', axis: 0, color: 4, dash: 'dotted', step: true, unit: '%' },
    'internal_pump_current': { label: 'Interne Pumpe Leistung ist (%)', name: 'Int. Pumpe ist %', axis: 0, color: 4, dash: 'longdash', unit: '%' },
    'fan_0_speed': { label: 'Lüfter 1 (%)', name: 'Lüfter 1 %', axis: 0, color: 4, dash: 'dashdotdot', unit: '%' },
    'fan_1_speed': { label: 'Lüfter 2 (%)', name: 'Lüfter 2 %', axis: 0, color: 2, dash: 'dashdot', unit: '%' },
    'four_way_valve_target': { label: '4-Wege-Ventil soll', name: 'V soll', axis: 0, color: 6, dash: 'longdash' },
    'four_way_valve_current': { label: '4-Wege-Ventil ist', name: 'V ist', axis: 0, color: 6, dash: 'dashdot' },

    // Flow/Energy
    'volumetric_flow': { label: 'Volumenstrom', name: 'Volumenstrom', axis: 2, color: 3, dash: 'dashdot' },
    'pressure_supply': { label: 'Anlagendruck', name: 'Anlagendruck (bar)', axis: 3, color: 2, dash: 'dashed', unit: 'bar' },
    'thermal_power': { label: 'Thermische Leistung', name: 'Therm. Leistung', axis: 2, color: 8, dash: 'longdash' },
    'cop': { label: 'moment. Arbeitszahl (AZ)', name: 'AZ', axis: 2, color: 7, dash: 'longdash' },

    // Operating state
    'burner_modulation': { label: 'Brenner Modulation', name: 'Brenner Mod.', axis: 2, color: 8, dash: 'dashdot' },
    'secondary_heat_generator_status': { label: 'Zusatzheizung', name: 'Zusatzheizung', axis: 1, color: 8, step: true },
    // Heating rod: running only where the device reports it, cumulative counters
    'heating_rod_active': { label: 'Heizstab läuft', name: 'Heizstab', axis: 1, color: 7, step: true },
    'heating_rod_starts': { label: 'Heizstab Starts', name: 'Heizstab Starts', axis: 2, color: 7, dash: 'dashdotdot', step: true },
    'heating_rod_hours': { label: 'Heizstab Betriebsstunden', name: 'Heizstab Std.', axis: 2, color: 7, dash: 'longdash', step: true },
    // Gas boiler diagnosis counters: a step up is a new event
    'burner_fault_stops': { label: 'Brenner Störabschaltungen', name: 'Störabschaltungen', axis: 2, color: 3, step: true },
    'pressure_peaks': { label: 'Druckspitzen', name: 'Druckspitzen', axis: 2, color: 2, dash: 'dashed', step: true },

    // Grid operator control (§14a) and locks
    'grid_limited': { label: '§14a begrenzt', name: '§14a begrenzt', axis: 1, color: 5, step: true },
    'grid_power_limit': { label: '§14a Leistungsgrenze (W)', name: 'Leistungsgrenze', axis: 2, color: 5, dash: 'dotted', step: true, unit: 'W' },
    'external_lock': { label: 'Externe Sperre', name: 'Ext. Sperre', axis: 1, color: 4, step: true },
    'malfunction_lock': { label: 'Störungssperre', name: 'Störungssperre', axis: 1, color: 3, dash: 'dashed', step: true }
};

// Columns of the selection. A setpoint or actuator value stands right below the value it belongs to.
const CHART_CATEGORIES = {
    'Temperaturen': ['outside_temp', 'calculated_outside_temp', 'dhw_temp', 'dhw_cylinder_middle_temp', 'boiler_temp',
                    'buffer_temp', 'buffer_temp_top', 'secondary_heat_generator_temperature_current'],
    'Kreise': ['supply_temp', 'return_temp',
               'hp_primary_circuit_supply_temp', 'hp_secondary_circuit_supply_temp',
               'heating_circuit_0_supply_temp', 'heating_circuit_0_supply_temp_target',
               'heating_circuit_1_supply_temp', 'heating_circuit_1_supply_temp_target',
               'heating_circuit_2_supply_temp', 'heating_circuit_2_supply_temp_target',
               'heating_circuit_3_supply_temp', 'heating_circuit_3_supply_temp_target',
               'heating_circuit_0_delta_t', 'heating_circuit_1_delta_t',
               'heating_circuit_2_delta_t', 'heating_circuit_3_delta_t',
               'primary_supply_temp', 'secondary_supply_temp', 'primary_return_temp', 'secondary_return_temp'],
    'Kompressor': ['compressor_active', 'compressor_speed', 'compressor_speed_setpoint', 'compressor_current', 'compressor_pressure',
                  'compressor_oil_temp', 'compressor_motor_temp', 'compressor_inlet_temp', 'compressor_outlet_temp',
                  'compressor_hours', 'compressor_starts', 'compressor_power', 'fan_0_speed', 'fan_1_speed'],
    'Info': ['circulation_pump_active', 'heating_circuit_1_pump_active', 'heating_circuit_2_pump_active',
             'heating_circuit_3_pump_active', 'dhw_pump_active', 'internal_pump_active',
             'internal_pump_target', 'internal_pump_current',
             'four_way_valve_target', 'four_way_valve_current'],
    'Energie': ['volumetric_flow', 'pressure_supply', 'thermal_power', 'cop'],
    'Betrieb': ['burner_modulation', 'secondary_heat_generator_status',
                'heating_rod_active', 'heating_rod_starts', 'heating_rod_hours', 'burner_fault_stops', 'pressure_peaks'],
    'Netz & Sperren': ['grid_limited', 'grid_power_limit', 'external_lock', 'malfunction_lock']
};

// What a click on a small curve shows: the series and what belongs to it (another layer of the same
// storage, the other leg of the circuit). An inner list means: the first of them that is recorded.
const CHART_FOCUS = {
    'outside_temp': ['outside_temp', 'calculated_outside_temp'],
    'calculated_outside_temp': ['calculated_outside_temp', 'outside_temp'],
    'dhw_temp': ['dhw_temp', 'dhw_cylinder_middle_temp'],
    'buffer_temp': ['buffer_temp', 'buffer_temp_top'],
    'buffer_temp_top': ['buffer_temp_top', 'buffer_temp'],
    'hp_primary_circuit_supply_temp': ['hp_primary_circuit_supply_temp', 'primary_return_temp'],
    'primary_return_temp': ['primary_return_temp', 'hp_primary_circuit_supply_temp'],
    'hp_secondary_circuit_supply_temp': ['hp_secondary_circuit_supply_temp', 'return_temp'],
    'boiler_temp': ['boiler_temp', 'return_temp'],
    'return_temp': ['return_temp', ['hp_secondary_circuit_supply_temp', 'heating_circuit_0_supply_temp', 'boiler_temp']],
    'dhw_cylinder_middle_temp': ['dhw_cylinder_middle_temp', 'dhw_temp'],
    // The spread with the two temperatures it comes from
    'heating_circuit_0_delta_t': ['heating_circuit_0_delta_t', ['hp_secondary_circuit_supply_temp', 'heating_circuit_0_supply_temp'], 'return_temp'],
    'thermal_power': ['thermal_power', 'cop'],
    'cop': ['cop', 'thermal_power'],
    'compressor_speed': ['compressor_speed', 'compressor_speed_setpoint']
};

function focusFields(column) {
    // A heating circuit's supply comes with its setpoint
    const circuit = /^heating_circuit_[0-3]_supply_temp$/.test(column);
    const group = circuit ? [column, column + '_target'] : (CHART_FOCUS[column] || [column]);
    const fields = [];
    group.forEach(entry => {
        const found = [].concat(entry).find(field => availableDataFields.has(field));
        if (found && !fields.includes(found)) fields.push(found);
    });
    return fields;
}

// Called with the fields of freshly loaded data: shows only the focused series, keeps the selection before
function applyPendingFocus() {
    if (!pendingFocus) return;
    const fields = focusFields(pendingFocus);
    pendingFocus = null;
    if (!fields.length) return;
    // A second focus keeps the selection from before the first one
    if (!focusBefore) focusBefore = new Set(selectedFields);
    selectedFields = new Set(fields);
}

// A click on a small curve of this page: that series over the last 24 hours, like the curve
function focusTemperatureSeries(column) {
    if (!CHART_FIELDS[column]) return;
    pendingFocus = column;
    currentTimeRange = '24h';
    customTemperatureDate = null;
    document.querySelectorAll('#temperature-chart-section [data-range]').forEach(b =>
        b.setAttribute('aria-pressed', String(b.dataset.range === currentTimeRange)));
    const datePicker = document.getElementById('temperatureCustomDatePicker');
    if (datePicker) datePicker.value = '';
    loadTemperatureData();
}

function restoreSelectedFields() {
    if (!focusBefore) return;
    selectedFields = focusBefore;
    focusBefore = null;
    renderFilters();
    if (cachedTemperatureData && cachedTemperatureData.length > 0) {
        renderTemperatureChart(cachedTemperatureData);
    }
}

function chartFieldText(field, key) {
    const def = CHART_FIELDS[field];
    if (!def) return field;
    return typeof def[key] === 'function' ? def[key]() : def[key];
}

// Colour of a series as a value ECharts can use
function chartFieldColor(def) {
    return uiToken(typeof def.color === 'number' ? `--color-series-${def.color}` : def.color);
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
            setDashboardSection('verlauf', false);
            return;
        }
    } catch (error) {
        console.error('Error checking temperature log settings:', error);
        return;
    }

    // Temperature logging is enabled, proceed with initialization.
    // The chart lives in its own section of the page, so it survives reloads of the values above it
    const mount = document.getElementById('chartMount');
    if (!mount) return;
    setDashboardSection('verlauf', true);

    let chartSection = document.getElementById('temperature-chart-section');
    const built = !chartSection;
    if (built) {
        chartSection = buildTemperatureChartSection();
        mount.appendChild(chartSection);
    }

    const chartContainer = document.getElementById('temperature-chart');
    if (!chartContainer) return;

    const device = `${currentInstallationId}|${currentGatewaySerial}|${currentDeviceId}`;
    if (!built && temperatureChart && !temperatureChart.isDisposed() && temperatureChartDevice === device) {
        // Same device, new values: zoom, selection and hidden series stay as they are
        loadTemperatureData(true);
    } else {
        if (temperatureChart) {
            temperatureChart.dispose();
        }
        temperatureChart = echarts.init(chartContainer);
        temperatureChartDevice = device;
        cachedTemperatureData = null;
        chart_datazoom_event();
        loadTemperatureData();
    }

    // Start auto-refresh (every 10 minutes)
    if (temperatureChartRefreshInterval) {
        clearInterval(temperatureChartRefreshInterval);
    }
    temperatureChartRefreshInterval = setInterval(() => {
        loadTemperatureData(true);
    }, 600000);
}

// Builds range selection, chart area, navigation and display options. Runs once per page.
function buildTemperatureChartSection() {
    const chartSection = document.createElement('div');
    chartSection.id = 'temperature-chart-section';
    chartSection.className = 'vc-card hz-history';

    const navButton = (action, icon, title) => `
        <button type="button" class="vc-btn vc-btn--sm vc-btn--icon" data-nav="${action}" title="${title}" aria-label="${title}">${uiIcon(icon)}</button>`;
    const option = (id, checked, text) => `
        <label class="vc-check"><input type="checkbox" id="${id}" ${checked ? 'checked' : ''}><span>${text}</span></label>`;

    chartSection.innerHTML = `
        <div class="hz-history__bar">
            <div class="vc-seg" role="group" aria-label="Zeitraum">
                ${TEMPERATURE_RANGES.map(([range, text]) => `
                    <button type="button" class="vc-seg__btn" data-range="${range}"
                            aria-pressed="${!customTemperatureDate && currentTimeRange === range}">${text}</button>`).join('')}
            </div>
            <label class="hz-history__day">
                <span class="vc-label">Bestimmter Tag</span>
                <input type="date" id="temperatureCustomDatePicker" class="vc-input vc-input--sm" value="${customTemperatureDate || ''}">
            </label>
        </div>
        <div class="hz-history__plot">
            <div id="temperature-chart" class="hz-history__chart"></div>
            <div id="temperature-chart-message" class="hz-history__message" hidden></div>
        </div>
        <div class="hz-history__tools">
            <div class="hz-history__nav" role="group" aria-label="Ausschnitt">
                ${navButton('jumpleft', 'chevrons-left', 'Großer Sprung zurück')}
                ${navButton('panleft', 'chevron-left', 'Zurück')}
                ${navButton('center', 'center', 'Zentrieren')}
                ${navButton('panright', 'chevron-right', 'Vor')}
                ${navButton('jumpright', 'chevrons-right', 'Großer Sprung vor')}
                ${navButton('full', 'expand', 'Alles anzeigen')}
                <span class="hz-history__hint">Geladen ist der doppelte Zeitraum: mit den Pfeilen zurückblättern.</span>
            </div>
            <div class="hz-history__options">
                ${option('symbolToggle', symbolshow, 'Punkte anzeigen')}
                ${option('connectToggle', nullconnect, 'Lücken verbinden')}
                ${option('smoothToggle', smoothdata, 'Glättung')}
            </div>
        </div>
        <div class="hz-series" id="temperature-chart-filters">
            <div class="hz-series__loading">Lade verfügbare Sensoren …</div>
        </div>
    `;

    // Time range
    const rangeButtons = chartSection.querySelectorAll('[data-range]');
    const markRange = () => rangeButtons.forEach(b =>
        b.setAttribute('aria-pressed', String(!customTemperatureDate && b.dataset.range === currentTimeRange)));

    rangeButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            currentTimeRange = btn.dataset.range;
            customTemperatureDate = null; // Clear custom date when using time range buttons
            datePicker.value = '';
            markRange();
            loadTemperatureData();
        });
    });

    // A single day: midnight to midnight
    const datePicker = chartSection.querySelector('#temperatureCustomDatePicker');
    // Local date, renewed on use: the section stays on the page past midnight
    const setToday = () => {
        const now = new Date();
        datePicker.max = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    };
    setToday();
    datePicker.addEventListener('focus', setToday);
    datePicker.addEventListener('pointerdown', setToday);
    datePicker.addEventListener('change', (e) => {
        if (e.target.value) {
            customTemperatureDate = e.target.value;
            currentTimeRange = '24h';
            markRange();
            loadTemperatureData();
        }
    });

    // Display options: re-render with the data at hand
    const rerender = () => {
        if (cachedTemperatureData && cachedTemperatureData.length > 0) {
            renderTemperatureChart(cachedTemperatureData);
        }
    };
    chartSection.querySelector('#symbolToggle').addEventListener('change', (e) => { symbolshow = e.target.checked; rerender(); });
    chartSection.querySelector('#connectToggle').addEventListener('change', (e) => { nullconnect = e.target.checked; rerender(); });
    chartSection.querySelector('#smoothToggle').addEventListener('change', (e) => { smoothdata = e.target.checked; rerender(); });

    // Zoom or move within the loaded time range
    const moveLeft = (step) => {
        const windowSize = x2 - x1;
        x1 -= step;
        if (x1 < 0) {
            x1 = 0;
            x2 = Math.min(100, windowSize);
        } else {
            x2 -= step;
        }
    };
    const moveRight = (step) => {
        const windowSize = x2 - x1;
        x2 += step;
        if (x2 > 100) {
            x2 = 100;
            x1 = Math.max(0, 100 - windowSize);
        } else {
            x1 += step;
        }
    };
    const navigation = {
        jumpleft: () => moveLeft(step_w),
        panleft: () => moveLeft(step_n),
        center: () => { x1 = 40; x2 = 60; step_w = 20; step_n = 10; },
        panright: () => moveRight(step_n),
        jumpright: () => moveRight(step_w),
        full: () => { x1 = 0; x2 = 100; }
    };
    chartSection.querySelectorAll('[data-nav]').forEach(btn => {
        btn.addEventListener('click', () => {
            if (!temperatureChart) return;
            navigation[btn.dataset.nav]();
            temperatureChart.dispatchAction({type: 'dataZoom', dataZoomIndex: 0, start: x1, end: x2});
        });
    });

    return chartSection;
}

// capture datazoom event to act on user activity
function chart_datazoom_event(){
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

// Load temperature data from API. A silent load (auto-refresh, new values of the same device)
// keeps the zoom and reports no errors.
async function loadTemperatureData(silent = false) {
    if (!currentInstallationId) return;
    const run = ++temperatureLoadRun;

    try {
        // Build API URL
        let apiUrl = `/api/temperature-log/data?installationId=${currentInstallationId}&gatewayId=${currentGatewaySerial}&deviceId=${currentDeviceId}&limit=50000`;

        if (customTemperatureDate) {
            // Use specific date range (from midnight to midnight next day)
            const startDate = new Date(customTemperatureDate + 'T00:00:00');
            const endDate = new Date(customTemperatureDate + 'T23:59:59');
            apiUrl += `&startTime=${startDate.toISOString()}&endTime=${endDate.toISOString()}`;
            // set to no zoom
            if (!silent) { x1 = 0; x2 = 100; }
        } else {
            // Use hours-based time range
            let hours = parseTimeRange(currentTimeRange);

            if (!silent) {
                // Progressive step sizing based on time range
                // Longer time ranges get larger steps for easier navigation
                step_w = 33.34; // default ~ 16h bei 24h (=48h daten)
                step_n = 16.67;
                if (hours > 720) {step_w = 11.67;    step_n = 6;}   //  ~ 7 tage bei 30 Tage daten
                else if (hours >= 336){step_w = 15;    step_n = 7.5;}  //  ~ 3,5Tage  bei 7 Tage daten

                // Start position: show newer half of data (50-100% of timeline)
                x1 = 50;
                x2 = 100;
            }

            hours = hours*2;  // request twice the data in time
            apiUrl += `&hours=${hours}`;
        }

        // Fetch data from API with gateway and device filter
        const response = await fetch(apiUrl);
        if (run !== temperatureLoadRun) return;
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }

        const result = await response.json();
        if (run !== temperatureLoadRun) return;

        if (!result.data || result.data.length === 0) {
            if (!silent) {
                cachedTemperatureData = null;
                showChartMessage('Keine Temperaturdaten verfügbar. Temperatur-Logging muss aktiviert sein.');
                // The selection of the previous device or range would do nothing here
                const filters = document.getElementById('temperature-chart-filters');
                if (filters) filters.hidden = true;
            }
            return;
        }

        // Cache data for re-rendering when display options change
        cachedTemperatureData = result.data;

        // Update available fields and filters
        updateAvailableFields(result.data);
        applyPendingFocus();
        renderFilters();

        // Render chart
        renderTemperatureChart(result.data);

    } catch (error) {
        console.error('Error loading temperature data:', error);
        if (!silent && run === temperatureLoadRun) {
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
            btn.classList.add('is-saved');
            btn.querySelector('span').textContent = 'Gespeichert';
            setTimeout(() => {
                btn.classList.remove('is-saved');
                btn.querySelector('span').textContent = 'Auswahl speichern';
            }, 2000);
        }
    } catch (e) {
        console.error('Failed to save fields:', e);
        uiToast('Fehler beim Speichern der Einstellungen', 'error');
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
    selectedFields.clear();
    focusBefore = null;
    // Clear from localStorage
    localStorage.removeItem('vieventlog_graphic_fields');
    uiToast('Auswahl auf die Standardwerte zurückgesetzt', 'ok');
    if (temperatureChart) {
        loadTemperatureData();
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

    // Auto-select important fields if nothing selected yet, or if another device offers none of the selected ones
    if (selectedFields.size === 0 || ![...selectedFields].some(f => availableDataFields.has(f))) {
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
    filtersContainer.hidden = false;

    // The mark in front of a name shows colour and line style of the series
    const checkboxHtml = field => {
        const def = CHART_FIELDS[field] || {};
        const tone = typeof def.color === 'number' ? def.color : (def.color || '').replace('--color-', '');
        return `
            <label class="vc-check hz-series__item">
                <input type="checkbox" value="${field}" ${selectedFields.has(field) ? 'checked' : ''} onchange="toggleField('${field}')">
                <i class="hz-series__mark" data-color="${tone}" data-dash="${def.dash || 'solid'}"></i>
                <span>${escapeHtml(chartFieldText(field, 'label'))}</span>
            </label>
        `;
    };

    let html = `
        <div class="hz-series__head">
            <span class="hz-series__title">Messreihen</span>
            <div class="hz-series__actions">
                ${focusBefore ? `
                <button type="button" class="vc-btn vc-btn--sm vc-btn--ghost" title="Auswahl von vor dem Klick auf die Kurve wiederherstellen" onclick="restoreSelectedFields()">
                    <span>Vorherige Auswahl</span>
                </button>` : ''}
                <button type="button" id="saveSelectedFieldsBtn" class="vc-btn vc-btn--sm" title="Auswahl in diesem Browser speichern" onclick="saveSelectedFields()">
                    ${uiIcon('check')}<span>Auswahl speichern</span>
                </button>
                <button type="button" id="presetSelectedFieldsBtn" class="vc-btn vc-btn--sm vc-btn--ghost" title="Standardauswahl wiederherstellen, gespeicherte Auswahl löschen" onclick="presetSelectedFields()">
                    <span>Zurücksetzen</span>
                </button>
            </div>
        </div>
        <div class="hz-series__groups">
    `;

    Object.entries(CHART_CATEGORIES).forEach(([category, fields]) => {
        const availableInCategory = fields.filter(f => availableDataFields.has(f));
        if (availableInCategory.length === 0) return;
        html += `
            <div class="hz-series__group">
                <div class="vc-label">${category}</div>
                ${availableInCategory.map(checkboxHtml).join('')}
            </div>
        `;
    });

    html += '</div>';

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

function formatChartValue(value) {
    return typeof value === 'number'
        ? value.toLocaleString('de-DE', { maximumFractionDigits: 2 })
        : String(value);
}

// Rows that follow a gap in the recording (#311): two rows much further apart than usual
// (three times the median step, at least 10 minutes). "Lücken verbinden" only acts on missing
// values, and a time axis always joins two existing points, so the chart puts a point without
// value into each such gap.
function recordingGaps(timestamps) {
    const steps = [];
    for (let i = 1; i < timestamps.length; i++) steps.push(Math.abs(timestamps[i] - timestamps[i - 1]));
    const gaps = new Set();
    if (steps.length < 3) return gaps;
    const usual = steps.slice().sort((a, b) => a - b)[Math.floor(steps.length / 2)];
    const limit = Math.max(3 * usual, 10 * 60 * 1000);
    steps.forEach((step, i) => { if (step > limit) gaps.add(i + 1); });
    return gaps;
}

// Render ECharts temperature chart
function renderTemperatureChart(data) {
    if (!temperatureChart || data.length === 0) return;
    hideChartMessage();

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
    const gapBefore = recordingGaps(timestamps);
    const series = [];
    const legend = [];

    // Series with on/off states (names may contain user-defined circuit names) and with numbers
    const booleanSeries = new Set();
    const numericSeries = new Set();
    const unitOf = {};

    // Colours come from the tokens of the theme in use
    const ink = {
        text: uiToken('--color-text'),
        muted: uiToken('--color-text-muted'),
        faint: uiToken('--color-text-faint'),
        strong: uiToken('--color-text-strong'),
        line: uiToken('--color-border-strong'),
        grid: uiToken('--color-border-subtle'),
        surface: uiToken('--color-surface-opaque'),
        sunken: uiToken('--color-surface-sunken'),
        accent: uiToken('--color-accent'),
        accentSoft: uiToken('--color-accent-soft-strong'),
        font: uiToken('--font-sans')
    };

    // Create series for selected fields this device has recorded
    const shownFields = [...selectedFields].filter(field => CHART_FIELDS[field] && availableDataFields.has(field));
    shownFields.forEach(field => {
        const def = CHART_FIELDS[field];
        const name = chartFieldText(field, 'name');
        const color = chartFieldColor(def);
        if (def.unit) unitOf[name] = def.unit;

        const seriesData = [];
        data.forEach((d, index) => {
            const value = d[field];
            // Convert boolean to number for chart
            let numValue;
            if (typeof value === 'boolean') {
                booleanSeries.add(name);
                numValue = value ? 1 : 0;
            } else if (field === 'secondary_heat_generator_status' && typeof value === 'string') {
                // standby/off = off, heating/on = on (see #291)
                booleanSeries.add(name);
                numValue = (value.toLowerCase() === 'heating' || value.toLowerCase() === 'on') ? 1 : 0;
            } else {
                if (typeof value === 'number') numericSeries.add(name);
                numValue = value;
            }
            // A point without value in a gap of the recording, so the line breaks there
            if (gapBefore.has(index)) seriesData.push([(timestamps[index - 1] + timestamps[index]) / 2, null]);
            // [timestamp, value] pair for ECharts time axis
            seriesData.push([timestamps[index], numValue]);
        });

        series.push({
            name,
            type: 'line',
            data: seriesData,
            smooth: def.step ? false : smoothdata,
            step: def.step ? 'end' : false,
            yAxisIndex: def.axis,
            itemStyle: { color },
            lineStyle: {
                color,
                width: 2,
                type: CHART_DASH[def.dash] || 'solid',
                opacity: def.faded ? 0.5 : 1
            },
            showSymbol: symbolshow,
            symbolSize: 5,
            connectNulls: nullconnect,
            emphasis: { focus: 'none' }
        });

        legend.push(name);
    });

    // Determine axis formatter based on time range
    const hours = parseTimeRange(currentTimeRange);
    const xAxisFormatter = hours <= 24 ? '{HH}:{mm}' : '{dd}.{MM}. {HH}:{mm}';
    // Only show the right-hand axes that have series
    const hasAxis1Fields = shownFields.some(f => CHART_FIELDS[f].axis === 1);
    const hasAxis2Fields = shownFields.some(f => CHART_FIELDS[f].axis === 2);
    const showPressureAxis = shownFields.includes('pressure_supply');
    // Right axes stand side by side, 60 px apart. containLabel only makes room for the first one.
    const axis2Offset = hasAxis1Fields ? 60 : 0;
    const pressureOffset = axis2Offset + (hasAxis2Fields ? 60 : 0);
    const outerOffset = showPressureAxis ? pressureOffset : (hasAxis2Fields ? axis2Offset : 0);

    // Series the user has hidden in the legend stay hidden when the chart is drawn again
    const previous = temperatureChart.getOption();
    const legendSelected = previous && previous.legend && previous.legend[0] ? previous.legend[0].selected : undefined;

    const axisName = { color: ink.muted, fontFamily: ink.font, fontSize: 12 };
    const axisLabel = { color: ink.muted, fontFamily: ink.font, fontSize: 12 };
    const axisLine = { show: true, lineStyle: { color: ink.line } };
    const splitLine = { lineStyle: { color: ink.grid } };

    // Chart options
    const option = {
        textStyle: { fontFamily: ink.font, color: ink.text },
        animationDuration: 300,
        tooltip: {
            trigger: 'axis',
            backgroundColor: ink.surface,
            borderColor: ink.line,
            borderWidth: 1,
            padding: [8, 12],
            textStyle: { color: ink.text, fontFamily: ink.font, fontSize: 13 },
            axisPointer: {
                type: 'cross',
                animation: false,
                lineStyle: { color: ink.faint },
                crossStyle: { color: ink.faint },
                label: { backgroundColor: ink.sunken, color: ink.text, borderColor: ink.line, borderWidth: 1, fontFamily: ink.font }
            },
            formatter: function(params) {
                const time = new Date(params[0].value[0]).toLocaleString('de-DE', {
                    weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
                });
                let result = `${time}<br/>`;
                params.forEach(param => {
                    // param.value is [timestamp, value] array for time-series data
                    const value = Array.isArray(param.value) ? param.value[1] : param.value;

                    if (value !== null && value !== undefined) {
                        // Format boolean values
                        const isOnOff = booleanSeries.has(param.seriesName) ||
                            (!numericSeries.has(param.seriesName) && (param.seriesName.includes('aktiv') || param.seriesName.includes('Pumpe')));
                        const unit = unitOf[param.seriesName] ? ' ' + unitOf[param.seriesName] : '';
                        const displayValue = isOnOff
                            ? (value === 1 ? 'An' : 'Aus')
                            : formatChartValue(value) + unit;
                        result += `${param.marker} ${escapeHtml(param.seriesName)}: <strong>${escapeHtml(displayValue)}</strong><br/>`;
                    }
                });
                return result;
            }
        },
        legend: {
            data: legend,
            selected: legendSelected,
            top: 0,
            type: 'scroll',
            pageButtonPosition: 'start',
            // Only the line, long enough to show its dash pattern; the point would hide it
            itemWidth: 36,
            itemStyle: { opacity: 0 },
            textStyle: { color: ink.text, fontFamily: ink.font, fontSize: 13 },
            inactiveColor: ink.faint,
            pageIconColor: ink.muted,
            pageIconInactiveColor: ink.grid,
            pageTextStyle: { color: ink.muted }
        },
        grid: {
            left: 8,
            right: 12 + outerOffset,
            bottom: 72,
            top: 76,
            containLabel: true
        },
        xAxis: {
            type: 'time',
            boundaryGap: false,
            axisLine,
            axisTick: { lineStyle: { color: ink.line } },
            splitLine: { show: false },
            axisLabel: { ...axisLabel, formatter: xAxisFormatter, hideOverlap: true }
        },
        yAxis: [
            {
                type: 'value',
                name: 'Temperatur (°C)',
                nameTextStyle: axisName,
                position: 'left',
                // Minimum and maximum variations according to the value of incoming
                // Add 20% padding below and 10% above for better readability
                min: function(value){
                    return Math.floor(value.min - 0.2 * Math.abs(value.min));
                },
                max: function(value){
                    return Math.ceil(1.1 * value.max);
                },
                axisLine,
                splitLine,
                axisLabel: { ...axisLabel, formatter: '{value} °C' }
            },
            {
                type: 'value',
                show: hasAxis1Fields,
                name: 'Status',
                nameTextStyle: axisName,
                position: 'right',
                min: 0,
                max: 1,
                interval: 1,
                axisLine,
                splitLine: { show: false },
                axisLabel: {
                    ...axisLabel,
                    formatter: function(value) {
                        return value === 1 ? 'An' : 'Aus';
                    }
                }
            },
            {
                type: 'value',
                show: hasAxis2Fields,
                name: 'Leistung,\nDurchfluss',
                nameTextStyle: axisName,
                axisLine,
                splitLine: { show: false },
                axisLabel,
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
                offset: axis2Offset
            },
            {
                type: 'value',
                show: showPressureAxis,
                name: 'Druck\n(bar)',
                nameTextStyle: axisName,
                position: 'right',
                min: function(value) {
                    return Math.max(0, Math.floor((value.min - 0.5) * 10) / 10);
                },
                max: function(value) {
                    return Math.ceil((value.max + 0.5) * 10) / 10;
                },
                axisLine,
                axisLabel,
                splitLine: {show: false},
                offset: pressureOffset
            }
        ],
        dataZoom: [
            {
                type: 'slider',
                show: true,
                xAxisIndex: [0],
                start: x1,
                end: x2,
                bottom: 10,
                height: 32,
                borderColor: ink.grid,
                backgroundColor: ink.sunken,
                fillerColor: ink.accentSoft,
                dataBackground: { lineStyle: { color: ink.faint }, areaStyle: { color: ink.grid } },
                selectedDataBackground: { lineStyle: { color: ink.accent }, areaStyle: { color: ink.accentSoft } },
                handleStyle: { color: ink.surface, borderColor: ink.accent },
                moveHandleStyle: { color: ink.line },
                emphasis: { handleStyle: { borderColor: ink.accent }, moveHandleStyle: { color: ink.accent } },
                textStyle: { color: ink.muted, fontFamily: ink.font }
            },
            {
                type: 'inside',
                xAxisIndex: [0],
                start: x1,
                end: x2
            }
        ],
        series: series
    };

    temperatureChart.setOption(option, true);
}

// A message lies over the chart area, the chart itself stays in place
function showChartMessage(message) {
    const box = document.getElementById('temperature-chart-message');
    if (!box) return;
    box.textContent = message;
    box.hidden = false;
    if (temperatureChart && !temperatureChart.isDisposed()) temperatureChart.clear();
}

function hideChartMessage() {
    const box = document.getElementById('temperature-chart-message');
    if (box) box.hidden = true;
}

// The chart takes its colours from the theme and its width from the page
document.addEventListener('vc:themechange', () => {
    if (temperatureChart && !temperatureChart.isDisposed() && cachedTemperatureData && cachedTemperatureData.length > 0) {
        renderTemperatureChart(cachedTemperatureData);
    }
});

window.addEventListener('resize', () => {
    if (temperatureChart && !temperatureChart.isDisposed()) temperatureChart.resize();
});

// Cleanup on page unload
window.addEventListener('beforeunload', () => {
    if (temperatureChartRefreshInterval) {
        clearInterval(temperatureChartRefreshInterval);
    }
    if (temperatureChart) {
        temperatureChart.dispose();
    }
});
