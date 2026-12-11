/**
 * dashboard-render-consumption.js
 * Consumption of a device: figures and charts calculated from the recorded data,
 * and the meter values the device reports itself
 */

// Cache for consumption data
let consumptionCache = {};
let consumptionChartInstance = null;
let consumptionPeriodChartInstance = null;
let currentConsumptionView = "daily"; // "daily" | "monthly"
let consumptionBreakdownOpen = false; // The table below the charts starts collapsed

// What the user last looked at, so that a reload of the values does not jump back to "Heute"
let consumptionSelection = { device: null, period: 'today', from: null, to: null };

const CONSUMPTION_PERIODS = [
    ['today', 'Heute'], ['yesterday', 'Gestern'], ['week', '7 Tage'],
    ['month', 'Monat'], ['last30days', '30 Tage'], ['year', 'Jahr']
];

/**
 * Hilfsfunktion: Breakdown nach Zeitraum filtern
 */
function filterBreakdownByDateRange(breakdown, fromDate, toDate) {
    if (!fromDate || !toDate || !Array.isArray(breakdown)) return breakdown;

    const from = new Date(fromDate);
    const to   = new Date(toDate);
    to.setHours(23, 59, 59, 999);

    return breakdown.filter(dp => {
        const ts = new Date(dp.timestamp);
        return ts >= from && ts <= to;
    });
}

function updateToggleButtons() {
    const btnDaily = document.getElementById("toggleDaily");
    const btnMonthly = document.getElementById("toggleMonthly");

    if (!btnDaily || !btnMonthly) return;

    btnDaily.setAttribute("aria-pressed", String(currentConsumptionView === "daily"));
    btnMonthly.setAttribute("aria-pressed", String(currentConsumptionView === "monthly"));
}

function updateConsumptionToggleVisibility(period, fromDate = null, toDate = null) {
    const toggle = document.getElementById("consumptionViewToggle");
    if (!toggle) return;

    // Heute / Gestern → Toggle aus
    if (period === "today" || period === "yesterday") {
        toggle.hidden = true;
        return;
    }

    // Date-Range aktiv? 1 Tag → HOURLY → Toggle aus, > 1 Tag → Toggle an
    if (fromDate && toDate) {
        toggle.hidden = isSameDay(fromDate, toDate);
        return;
    }

    // Standard: Toggle an
    toggle.hidden = false;
}

// Marks the pressed period button; none is pressed while a date range is chosen
function markConsumptionPeriod(period) {
    document.querySelectorAll('#consumption-stats-section [data-period]').forEach(btn =>
        btn.setAttribute('aria-pressed', String(btn.dataset.period === period)));
}

/**
 * Renders the consumption tile with detailed statistics
 * Inserts the tile after the temperature chart section
 */
async function renderConsumptionTile(deviceInfo, features) {
    const { installationId, gatewaySerial, deviceId } = deviceInfo;

    // Check if we have temperature logging enabled and data available
    try {
        const statsResponse = await fetch('/api/temperature-log/stats');
        const statsData = await statsResponse.json();

        if (!statsData.enabled || statsData.total_snapshots === 0) {
            // Don't show the tile if temperature logging is not active
            return;
        }
    } catch (err) {
        console.error('Failed to check temperature log status:', err);
        return;
    }

    // Without electrical power in the history no consumption can be calculated (#281)
    try {
        const params = new URLSearchParams({ installationId, gatewaySerial, deviceId, period: 'today' });
        const consumption = await (await fetch(`/api/consumption/stats?${params}`)).json();
        if (consumption.success && consumption.hasPowerData === false) {
            document.getElementById('consumption-stats-section')?.remove();
            return;
        }
    } catch (err) {
        console.error('Failed to check electricity data:', err);
    }

    const dashboardContent = document.getElementById('consumptionMount');
    if (!dashboardContent) return;

    // Another device was selected while the checks above were running
    if (window.currentDeviceInfo !== deviceInfo) return;

    // The selection belongs to a device: another device starts with today
    const device = `${installationId}|${gatewaySerial}|${deviceId}`;
    if (consumptionSelection.device !== device) {
        consumptionSelection = { device, period: 'today', from: null, to: null };
        currentConsumptionView = "daily";
    }
    const { period: startPeriod, from: startFrom, to: startTo } = consumptionSelection;

    // Check if consumption tile already exists
    let consumptionSection = document.getElementById('consumption-stats-section');
    if (consumptionSection) {
        // Already exists, just refresh data
        await loadConsumptionData(deviceInfo, startPeriod, null, startFrom, startTo);
        return;
    }

    // Charts of a section that has been removed meanwhile
    if (consumptionChartInstance) { consumptionChartInstance.dispose(); consumptionChartInstance = null; }
    if (consumptionPeriodChartInstance) { consumptionPeriodChartInstance.dispose(); consumptionPeriodChartInstance = null; }

    // Create consumption section
    consumptionSection = document.createElement('div');
    consumptionSection.id = 'consumption-stats-section';
    consumptionSection.className = 'vc-card hz-usage';
    consumptionSection.innerHTML = `
        <div class="vc-card__head">
            ${uiIcon('chart')}
            <h3 class="vc-card__title">Berechneter Verbrauch</h3>
            <span class="vc-card__note">aus der Datenaufzeichnung</span>
        </div>

        <div class="hz-usage__bar">
            <div class="vc-seg" role="group" aria-label="Zeitraum">
                ${CONSUMPTION_PERIODS.map(([period, text]) => `
                    <button type="button" class="vc-seg__btn" data-period="${period}"
                            aria-pressed="${!startFrom && period === startPeriod}">${text}</button>`).join('')}
            </div>
            <div class="hz-usage__range">
                <span class="vc-label">Zeitraum</span>
                <input type="date" id="customDateFrom" class="vc-input vc-input--sm" aria-label="Zeitraum von" value="${startFrom || ''}">
                <span>bis</span>
                <input type="date" id="customDateTo" class="vc-input vc-input--sm" aria-label="Zeitraum bis" value="${startTo || ''}">
            </div>
        </div>

        <!-- Main figures -->
        <div class="hz-usage__figures" id="consumptionStatsGrid">${consumptionLoadingHtml()}</div>

        <div class="hz-usage__charts">
            <!-- Course over the period -->
            <div class="hz-usage__chartbox">
                <div class="hz-usage__charthead">
                    <h4 class="hz-usage__charttitle" id="consumptionChartTitle">Tagesverlauf</h4>
                    <div class="vc-seg" id="consumptionViewToggle" role="group" aria-label="Auflösung" hidden>
                        <button type="button" id="toggleDaily" class="vc-seg__btn" aria-pressed="true">Tag</button>
                        <button type="button" id="toggleMonthly" class="vc-seg__btn" aria-pressed="false">Monat</button>
                    </div>
                </div>
                <div id="consumptionChart" class="hz-usage__chart"></div>
            </div>

            <!-- Share of electricity and heat -->
            <div class="hz-usage__chartbox">
                <div class="hz-usage__charthead">
                    <h4 class="hz-usage__charttitle" id="consumptionPeriodChartTitle">Energieverteilung</h4>
                </div>
                <div id="consumptionPeriodChart" class="hz-usage__chart"></div>
            </div>
        </div>

        <!-- Table of the hours, days or months -->
        <div id="consumptionBreakdown"></div>
    `;

    // The meter values of the device (API data) are rendered by the engine into #consumptionMeters,
    // so they are also shown without recorded power data
    dashboardContent.appendChild(consumptionSection);
    setDashboardSection('verbrauch', true);

    const btnDaily = document.getElementById("toggleDaily");
    const btnMonthly = document.getElementById("toggleMonthly");

    if (btnDaily && btnMonthly) {
        btnDaily.addEventListener("click", () => {
            currentConsumptionView = "daily";
            updateToggleButtons();
            rerenderConsumption();
        });

        btnMonthly.addEventListener("click", () => {
            // Monatsansicht bei 1-Tages-Range blockieren
            if (window.lastConsumptionFrom && window.lastConsumptionTo) {
                const from = window.lastConsumptionFrom;
                const to   = window.lastConsumptionTo;

                if (isSameDay(from, to)) {
                    return; // Klick ignorieren
                }
            }
            currentConsumptionView = "monthly";
            updateToggleButtons();
            rerenderConsumption();
        });
    }
    updateToggleButtons();

    // Set up period selector buttons
    const periodButtons = consumptionSection.querySelectorAll('[data-period]');
    const dateFromInput = consumptionSection.querySelector('#customDateFrom');
    const dateToInput   = consumptionSection.querySelector('#customDateTo');

    periodButtons.forEach(btn => {
        btn.addEventListener("click", () => {
            const selectedPeriod = btn.dataset.period;

            markConsumptionPeriod(selectedPeriod);

            // Date-Range zurücksetzen
            if (dateFromInput) dateFromInput.value = "";
            if (dateToInput)   dateToInput.value   = "";

            window.lastConsumptionFrom = null;
            window.lastConsumptionTo   = null;

            window.lastConsumptionPeriod = selectedPeriod;

            // Default-View pro Periode festlegen (Jahr → monthly, sonst daily).
            // Ohne else-Zweig würde "monthly" nach einem Klick auf "Jahr" auch
            // für nachfolgend gewählte Perioden wie "Woche"/"Monat" haften bleiben.
            currentConsumptionView = (selectedPeriod === "year") ? "monthly" : "daily";

            updateToggleButtons();

            loadConsumptionData(
                deviceInfo,
                selectedPeriod,
                null,   // customDate
                null,   // fromDate
                null    // toDate
            );
        });
    });

    // Set up date range pickers
    const todayStr = new Date().toISOString().split('T')[0];
    if (dateFromInput) dateFromInput.max = todayStr;
    if (dateToInput)   dateToInput.max   = todayStr;

    // Regel 1: Von setzt Bis → Einzel-Tag
    if (dateFromInput) {
        dateFromInput.addEventListener('change', async (e) => {
            const from = e.target.value;
            if (!from) return;

            if (dateToInput) {
                dateToInput.value = from;
            }

            markConsumptionPeriod(null);

            // Auto-View setzen
            autoSelectViewForRange(from, from);

            await loadConsumptionData(deviceInfo, 'range', null, from, from);
        });
    }

    // Regel 2: Bis gesetzt → Zeitraum
    if (dateToInput) {
        dateToInput.addEventListener('change', async (e) => {
            const to   = e.target.value;
            const from = dateFromInput ? dateFromInput.value : '';

            if (!from || !to) return;

            markConsumptionPeriod(null);

            // Auto-View setzen
            autoSelectViewForRange(from, to);

            await loadConsumptionData(deviceInfo, 'range', null, from, to);
        });
    }

    // Load initial data: today, or what was shown before the values were reloaded
    await loadConsumptionData(deviceInfo, startPeriod, null, startFrom, startTo);
}

function consumptionLoadingHtml() {
    return `<div class="hz-usage__loading"><span class="vc-spinner"></span><span>Lade Verbrauchsdaten …</span></div>`;
}

/**
 * Apply compressor power correction factor to consumption stats
 * This corrects electricity consumption values and recalculates COP
 */
function applyPowerCorrectionFactor(stats, deviceInfo) {
    if (!stats || !deviceInfo) return stats;

    // Get correction factor from device settings (default: 1.0 = no correction)
    let correctionFactor = 1.0;
    if (window.deviceSettingsCache) {
        const deviceKey = `${deviceInfo.installationId}_${deviceInfo.deviceId}`;
        const settings = window.deviceSettingsCache[deviceKey];
        if (settings && settings.powerCorrectionFactor) {
            correctionFactor = settings.powerCorrectionFactor;
        }
    }

    // If no correction needed, return original stats
    if (correctionFactor === 1.0) {
        return stats;
    }

    // Create a deep copy to avoid modifying the original
    const corrected = JSON.parse(JSON.stringify(stats));

    // Apply correction to main stats
    corrected.electricity_kwh *= correctionFactor;

    // Recalculate COP: COP = Thermal / Electrical
    if (corrected.electricity_kwh > 0) {
        corrected.avg_cop = corrected.thermal_kwh / corrected.electricity_kwh;
    }

    const correctPoint = point => ({
        ...point,
        electricity_kwh: point.electricity_kwh * correctionFactor,
        avg_cop: point.electricity_kwh * correctionFactor > 0
            ? point.thermal_kwh / (point.electricity_kwh * correctionFactor)
            : 0
    });

    // Apply correction to hourly and daily breakdown
    if (corrected.hourly_breakdown) {
        corrected.hourly_breakdown = corrected.hourly_breakdown.map(correctPoint);
    }
    if (corrected.daily_breakdown) {
        corrected.daily_breakdown = corrected.daily_breakdown.map(correctPoint);
    }

    return corrected;
}

/**
 * Load consumption data for a specific period
 */
async function loadConsumptionData(deviceInfo, period, customDate = null, fromDate = null, toDate = null) {
    const { installationId, gatewaySerial, deviceId } = deviceInfo;

    let cacheKey = `${installationId}_${deviceId}_${period}`;
    if (fromDate && toDate) {
        cacheKey = `${installationId}_${deviceId}_from_${fromDate}_to_${toDate}`;
    } else if (customDate) {
        cacheKey = `${installationId}_${deviceId}_${customDate}`;
    }

    try {
        // Show loading state
        const statsGrid = document.getElementById('consumptionStatsGrid');
        window.lastDeviceInfo = deviceInfo;

        if (statsGrid) {
            statsGrid.innerHTML = consumptionLoadingHtml();
        }

        // Build API URL
        let apiUrl = `/api/consumption/stats?installationId=${installationId}&gatewaySerial=${gatewaySerial}&deviceId=${deviceId}`;

        // period immer mitsenden (für Legacy/Preset)
        if (period) {
            apiUrl += `&period=${encodeURIComponent(period)}`;
        }

        // Legacy: einzelnes Datum
        if (customDate) {
            apiUrl += `&date=${encodeURIComponent(customDate)}`;
        }

        // Neuer Zeitraum: from/to
        if (fromDate && toDate) {
            apiUrl += `&from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}`;
        }

        const response = await fetch(apiUrl);

        if (!response.ok) {
            throw new Error(`API returned ${response.status}`);
        }

        const data = await response.json();

        if (!data.success) {
            throw new Error(data.error || 'Failed to load consumption data');
        }

        // Apply correction factor to the stats
        const correctedStats = applyPowerCorrectionFactor(data.stats, deviceInfo);

        // Cache the corrected data
        consumptionCache[cacheKey] = correctedStats;

        // Globale Werte für rerender
        window.lastConsumptionStats = correctedStats;
        window.lastConsumptionPeriod = period;
        window.lastConsumptionCustomDate = customDate;
        window.lastConsumptionFrom = fromDate;
        window.lastConsumptionTo = toDate;
        consumptionSelection = {
            device: `${installationId}|${gatewaySerial}|${deviceId}`,
            period, from: fromDate, to: toDate
        };

        // Nur YEAR setzt die View
        if (period === "year") {
            currentConsumptionView = "monthly";
            updateToggleButtons();
        }

        renderConsumptionStats(correctedStats, period, deviceInfo, customDate);
        renderConsumptionCharts(correctedStats, period, customDate, fromDate, toDate);
        renderConsumptionBreakdown(correctedStats, period, customDate, fromDate, toDate);

    } catch (err) {
        console.error('Failed to load consumption data:', err);
        const statsGrid = document.getElementById('consumptionStatsGrid');
        if (statsGrid) {
            statsGrid.innerHTML = `
                <div class="vc-alert" data-tone="error">
                    ${uiIcon('alert')}
                    <div><strong>Fehler beim Laden der Verbrauchsdaten:</strong> ${escapeHtml(err.message)}</div>
                </div>
            `;
        }
    }
}

// Number with a decimal comma
function formatConsumptionNumber(value, decimals = 2) {
    return Number(value || 0).toLocaleString('de-DE', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

function formatConsumptionRuntime(hoursValue) {
    const h = Math.floor(hoursValue);
    const m = Math.round((hoursValue - h) * 60);
    return `${h} h ${m} min`;
}

/**
 * Render consumption statistics cards
 */
function renderConsumptionStats(stats, period, deviceInfo, customDate = null) {
    const statsGrid = document.getElementById('consumptionStatsGrid');
    if (!statsGrid) return;

    // Value and unit: from 1000 kWh on as MWh
    const energy = (kwh) => kwh >= 1000
        ? [formatConsumptionNumber(kwh / 1000), 'MWh']
        : [formatConsumptionNumber(kwh), 'kWh'];

    // Get electricity price from device settings cache (fallback to 0.30 if not found)
    let electricityPrice = 0.30; // Default
    if (deviceInfo && window.deviceSettingsCache) {
        const deviceKey = `${deviceInfo.installationId}_${deviceInfo.deviceId}`;
        const settings = window.deviceSettingsCache[deviceKey];
        if (settings && settings.electricityPrice) {
            electricityPrice = settings.electricityPrice;
        }
    }

    const costs = stats.electricity_kwh * electricityPrice;

    // Calculate efficiency
    const efficiency = stats.thermal_kwh > 0 ? (stats.thermal_kwh / stats.electricity_kwh) : 0;

    // The lamp of the coefficient of performance: 4 and more good, 3 and more medium, below that poor
    let copLamp = '';
    if (stats.avg_cop >= 4) copLamp = 'on';
    else if (stats.avg_cop >= 3) copLamp = 'warn';
    else if (stats.avg_cop > 0) copLamp = 'alarm';

    // Hours and minutes with small units, so the figure stays as narrow as its neighbours
    const runtimeHours = Math.floor(stats.runtime_hours);
    const runtimeMinutes = Math.round((stats.runtime_hours - runtimeHours) * 60);
    const runtimeHtml = `${runtimeHours.toLocaleString('de-DE')}<span class="vc-readout__unit">h</span> ${runtimeMinutes}<span class="vc-readout__unit">min</span>`;

    const [electricity, electricityUnit] = energy(stats.electricity_kwh);
    const [thermal, thermalUnit] = energy(stats.thermal_kwh);

    statsGrid.innerHTML = `
        <div class="vc-readouts">
            ${uiReadout('Stromverbrauch', electricity, electricityUnit, {
                sub: `≈ ${formatConsumptionNumber(costs)} € bei ${formatConsumptionNumber(electricityPrice)} €/kWh`
            })}
            ${uiReadout('Wärmeerzeugung', thermal, thermalUnit, { sub: 'Thermische Energie' })}
            ${uiReadout('Ø Arbeitszahl', formatConsumptionNumber(stats.avg_cop), '', {
                lamp: copLamp, sub: 'aus momentaner Arbeitszahl',
                title: 'Ab 4 gut, ab 3 mittel, darunter schwach'
            })}
            ${uiReadout('Betriebsstunden', runtimeHtml, '', { sub: 'Kompressor aktiv' })}
            ${uiReadout('Effizienz', formatConsumptionNumber(efficiency), '×', {
                sub: `${formatConsumptionNumber(stats.thermal_kwh, 1)} kWh aus ${formatConsumptionNumber(stats.electricity_kwh, 1)} kWh`
            })}
            ${uiReadout('Datenpunkte', Number(stats.samples || 0).toLocaleString('de-DE'), '', { sub: 'Snapshots aufgezeichnet' })}
        </div>
    `;
}

// ------------------------------
// Titel-Logik für Charts
// ------------------------------
function getConsumptionChartTitle(period, customDate = null, fromDate = null, toDate = null) {
    const formatDate = (str) => {
        const d = new Date(str);
        return `${d.getDate().toString().padStart(2, '0')}.${(d.getMonth() + 1).toString().padStart(2, '0')}.${d.getFullYear()}`;
    };

    if (period === 'today') return 'Heutiger Tagesverlauf';
    if (period === 'yesterday') return 'Gestriger Tagesverlauf';
    if (period === 'week') return 'Letzte 7 Tage';
    if (period === 'month') return 'Aktueller Monat';
    if (period === 'last30days') return 'Letzte 30 Tage';
    if (period === 'year') return 'Aktuelles Jahr';

    if (customDate || (fromDate && toDate && fromDate === toDate)) {
        const dateStr = formatDate(customDate || fromDate);
        return `Tagesverlauf ${dateStr}`;
    }

    if (fromDate && toDate && fromDate !== toDate) {
        const fromStr = formatDate(fromDate);
        const toStr   = formatDate(toDate);
        return `Zeitraum ${fromStr} bis ${toStr}`;
    }

    return 'Verbrauchsverlauf';
}

function renderConsumptionCharts(stats, period, customDate = null, fromDate = null, toDate = null) {
    const chartTitle = document.getElementById('consumptionChartTitle');
    if (chartTitle) {
        chartTitle.textContent = getConsumptionChartTitle(period, customDate, fromDate, toDate);
    }

    // Toggle sichtbar/unsichtbar machen
    updateConsumptionToggleVisibility(period, fromDate, toDate);

    const isSingleDayRange = fromDate && toDate && isSameDay(fromDate, toDate);

    // HOURLY hat Vorrang
    if (period === 'today' || period === 'yesterday' || isSingleDayRange) {
        renderHourlyChart(stats, period, customDate);
    }

    // MONTHLY-View aktiv → immer daily → monthly aggregieren
    else if (currentConsumptionView === "monthly") {
        renderMonthlyChart(stats, period, customDate, fromDate, toDate);
    }

    // DAILY-View aktiv
    else {
        renderDailyChart(stats, period, customDate, fromDate, toDate);
    }

    // Always render the period comparison chart
    renderPeriodComparisonChart(stats, period, customDate, fromDate, toDate);
}

// Colours of the consumption charts, read from the tokens of the theme in use
function consumptionInk() {
    return {
        text: uiToken('--color-text'),
        muted: uiToken('--color-text-muted'),
        faint: uiToken('--color-text-faint'),
        line: uiToken('--color-border-strong'),
        grid: uiToken('--color-border-subtle'),
        surface: uiToken('--color-surface-opaque'),
        power: uiToken('--color-energy-power'),
        heat: uiToken('--color-energy-heat'),
        cop: uiToken('--color-cop'),
        font: uiToken('--font-sans')
    };
}

function consumptionTooltip(ink) {
    return {
        backgroundColor: ink.surface,
        borderColor: ink.line,
        borderWidth: 1,
        padding: [8, 12],
        textStyle: { color: ink.text, fontFamily: ink.font, fontSize: 13 }
    };
}

// Bars for electricity and heat, a line for the coefficient of performance.
// The three variants (hours, days, months) only differ in their labels.
function renderConsumptionMainChart(labels, electricityData, thermalData, copData, opts = {}) {
    const chartContainer = document.getElementById('consumptionChart');
    if (!chartContainer) return;

    if (consumptionChartInstance) {
        consumptionChartInstance.dispose();
    }

    consumptionChartInstance = echarts.init(chartContainer);

    const ink = consumptionInk();

    // Calculate dynamic COP axis max (round up to next integer, minimum 6)
    const maxCOP = Math.max(...copData, 0);
    const copAxisMax = Math.max(Math.ceil(maxCOP + 1), 6);

    const axisLabel = { color: ink.muted, fontFamily: ink.font, fontSize: 12 };
    const axisName = { color: ink.muted, fontFamily: ink.font, fontSize: 12 };

    const option = {
        textStyle: { fontFamily: ink.font, color: ink.text },
        animationDuration: 300,
        tooltip: {
            ...consumptionTooltip(ink),
            trigger: 'axis',
            axisPointer: { type: 'shadow', shadowStyle: { color: ink.grid } },
            formatter: function(params) {
                let result = escapeHtml(params[0].axisValue) + '<br/>';
                params.forEach(param => {
                    const value = typeof param.value === 'number' ? formatConsumptionNumber(param.value) : param.value;
                    const unit = param.seriesName !== 'Arbeitszahl' ? ' kWh' : '';
                    result += `${param.marker} ${param.seriesName}: <strong>${value}${unit}</strong><br/>`;
                });
                return result;
            }
        },
        legend: {
            data: ['Stromverbrauch', 'Wärmeerzeugung', 'Arbeitszahl'],
            bottom: 0,
            textStyle: { color: ink.text, fontFamily: ink.font, fontSize: 13 },
            inactiveColor: ink.faint
        },
        grid: {
            left: 8,
            right: 8,
            top: 40,
            bottom: 44,
            containLabel: true
        },
        xAxis: {
            type: 'category',
            data: labels,
            axisLine: { lineStyle: { color: ink.line } },
            axisTick: { show: false },
            axisLabel: { ...axisLabel, rotate: opts.rotate ? 45 : 0, hideOverlap: true }
        },
        yAxis: [
            {
                type: 'value',
                name: 'Energie (kWh)',
                nameTextStyle: { ...axisName, align: 'left' },
                position: 'left',
                axisLabel: { ...axisLabel, formatter: value => value.toLocaleString('de-DE') },
                splitLine: { lineStyle: { color: ink.grid } }
            },
            {
                type: 'value',
                name: 'Arbeitszahl',
                nameTextStyle: { ...axisName, align: 'right' },
                position: 'right',
                min: 0,
                max: copAxisMax,
                axisLabel,
                splitLine: { show: false }
            }
        ],
        series: [
            {
                name: 'Stromverbrauch',
                type: 'bar',
                data: electricityData,
                itemStyle: { color: ink.power, borderRadius: [3, 3, 0, 0] },
                barMaxWidth: 22,
                barGap: '15%',
                yAxisIndex: 0
            },
            {
                name: 'Wärmeerzeugung',
                type: 'bar',
                data: thermalData,
                itemStyle: { color: ink.heat, borderRadius: [3, 3, 0, 0] },
                barMaxWidth: 22,
                yAxisIndex: 0
            },
            {
                name: 'Arbeitszahl',
                type: 'line',
                data: copData,
                smooth: true,
                symbolSize: 6,
                itemStyle: { color: ink.cop },
                lineStyle: { width: 2, color: ink.cop },
                yAxisIndex: 1
            }
        ]
    };

    consumptionChartInstance.setOption(option);
}

/**
 * Render hourly consumption chart
 */
function renderHourlyChart(stats, period, customDate = null) {
    const hourlyData = stats.hourly_breakdown || [];

    renderConsumptionMainChart(
        hourlyData.map(d => `${new Date(d.timestamp).getHours()}:00`),
        hourlyData.map(d => d.electricity_kwh),
        hourlyData.map(d => d.thermal_kwh),
        hourlyData.map(d => d.avg_cop)
    );
}

/**
 * Render daily consumption chart
 */
function renderDailyChart(stats, period, customDate = null, fromDate = null, toDate = null) {
    const dailyData = filterBreakdownByDateRange(stats.daily_breakdown || [], fromDate, toDate);

    renderConsumptionMainChart(
        dailyData.map(d => {
            const date = new Date(d.timestamp);
            return `${date.getDate()}.${date.getMonth() + 1}.`;
        }),
        dailyData.map(d => d.electricity_kwh),
        dailyData.map(d => d.thermal_kwh),
        dailyData.map(d => d.avg_cop),
        { rotate: period === 'year' }
    );
}

// Sums the days of a breakdown into months. The coefficient of performance of a month is heat / electricity.
function aggregateConsumptionMonths(daily) {
    const monthlyMap = {};

    daily.forEach(item => {
        const d = new Date(item.timestamp);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

        if (!monthlyMap[key]) {
            monthlyMap[key] = {
                timestamp: new Date(d.getFullYear(), d.getMonth(), 1),
                electricity_kwh: 0,
                thermal_kwh: 0,
                runtime_hours: 0,
                samples: 0
            };
        }

        monthlyMap[key].electricity_kwh += item.electricity_kwh;
        monthlyMap[key].thermal_kwh     += item.thermal_kwh;
        monthlyMap[key].runtime_hours   += item.runtime_hours || 0;
        monthlyMap[key].samples         += item.samples || 0;
    });

    return Object.keys(monthlyMap).sort().map(key => {
        const m = monthlyMap[key];
        return {
            timestamp: m.timestamp.toISOString(),
            electricity_kwh: m.electricity_kwh,
            thermal_kwh: m.thermal_kwh,
            avg_cop: m.electricity_kwh > 0 ? m.thermal_kwh / m.electricity_kwh : 0,
            runtime_hours: m.runtime_hours,
            samples: m.samples
        };
    });
}

// fromDate/toDate werden aktuell nicht benötigt, weil das Backend
// daily_breakdown bereits auf den angefragten Zeitraum begrenzt.
// Die Signatur spiegelt aber den Aufrufer wider, damit zukünftige
// Filterungen hier ergänzt werden können, ohne den Aufruf zu brechen.
function renderMonthlyChart(stats, period, customDate = null, fromDate = null, toDate = null) {
    const months = aggregateConsumptionMonths(stats.daily_breakdown || []);

    renderConsumptionMainChart(
        months.map(m => new Date(m.timestamp).toLocaleDateString('de-DE', { month: 'short', year: 'numeric' })),
        months.map(m => m.electricity_kwh),
        months.map(m => m.thermal_kwh),
        months.map(m => m.avg_cop)
    );
}

/**
 * Render period comparison chart
 */
function renderPeriodComparisonChart(stats, period, customDate = null, fromDate = null, toDate = null) {
    const chartContainer = document.getElementById('consumptionPeriodChart');
    if (!chartContainer) return;

    const chartTitle = document.getElementById('consumptionPeriodChartTitle');
    if (chartTitle) {
        chartTitle.textContent = 'Energieverteilung';
    }

    // Dispose old chart
    if (consumptionPeriodChartInstance) {
        consumptionPeriodChartInstance.dispose();
    }

    consumptionPeriodChartInstance = echarts.init(chartContainer);

    const isSingleDayRange = fromDate && toDate && isSameDay(fromDate, toDate);
    const isHourly = (period === "today" || period === "yesterday" || isSingleDayRange);

    let breakdown = isHourly ? (stats.hourly_breakdown || []) : (stats.daily_breakdown || []);

    if (fromDate && toDate && !isHourly) {
        const from = new Date(fromDate);
        const to   = new Date(toDate);
        breakdown = breakdown.filter(item => {
            const d = new Date(item.timestamp);
            return d >= from && d <= to;
        });
    }

    // Summen aus dem gefilterten Breakdown – spiegelt die im Hauptchart
    // sichtbare Range. Wenn kein Breakdown vorhanden ist (z.B. frische
    // Daten oder Aggregations-Fehler), Fallback auf die Backend-Totals.
    const totalElectricity = breakdown.reduce((sum, x) => sum + x.electricity_kwh, 0);
    const totalThermal     = breakdown.reduce((sum, x) => sum + x.thermal_kwh, 0);
    const pieElectricity = breakdown.length > 0 ? totalElectricity : stats.electricity_kwh;
    const pieThermal     = breakdown.length > 0 ? totalThermal     : stats.thermal_kwh;

    const ink = consumptionInk();
    const total = pieElectricity + pieThermal;
    const share = (value) => {
        const percent = total > 0 ? value / total * 100 : 0;
        return `${formatConsumptionNumber(value)} kWh (${formatConsumptionNumber(percent, 1)} %)`;
    };
    const values = { 'Stromverbrauch': pieElectricity, 'Wärmeerzeugung': pieThermal };

    const option = {
        textStyle: { fontFamily: ink.font, color: ink.text },
        animationDuration: 300,
        tooltip: {
            ...consumptionTooltip(ink),
            trigger: 'item',
            formatter: (params) => `${params.marker} ${params.name}: <strong>${share(params.value)}</strong>`
        },
        legend: {
            orient: 'vertical',
            left: 'center',
            bottom: 0,
            data: Object.keys(values),
            formatter: (name) => `${name}  ${share(values[name])}`,
            textStyle: { color: ink.text, fontFamily: ink.font, fontSize: 13 },
            inactiveColor: ink.faint
        },
        series: [
            // Nothing measured: a grey ring instead of two equal halves. Always present, so that
            // setOption merges the series by index as before.
            {
                name: 'Leer',
                type: 'pie',
                radius: ['48%', '74%'],
                center: ['50%', '42%'],
                silent: true,
                stillShowZeroSum: false,
                tooltip: { show: false },
                label: { show: false },
                labelLine: { show: false },
                data: [{ value: total > 0 ? 0 : 1, name: 'Leer', itemStyle: { color: ink.grid } }]
            },
            {
                name: 'Energie',
                type: 'pie',
                radius: ['48%', '74%'],
                center: ['50%', '42%'],
                itemStyle: { borderColor: ink.surface, borderWidth: total > 0 ? 2 : 0 },
                stillShowZeroSum: false,
                label: { show: false },
                labelLine: { show: false },
                emphasis: { scale: false },
                data: [
                    { value: pieElectricity, name: 'Stromverbrauch', itemStyle: { color: ink.power } },
                    { value: pieThermal, name: 'Wärmeerzeugung', itemStyle: { color: ink.heat } }
                ]
            }
        ]
    };

    consumptionPeriodChartInstance.setOption(option);
}

function isSameDay(a, b) {
    if (!a || !b) return false;
    const da = new Date(a);
    const db = new Date(b);
    return da.getFullYear() === db.getFullYear() &&
           da.getMonth() === db.getMonth() &&
           da.getDate() === db.getDate();
}

function autoSelectViewForRange(fromDate, toDate) {
    if (!fromDate || !toDate) return;

    const from = new Date(fromDate);
    const to   = new Date(toDate);

    const diffDays = Math.floor((to - from) / (1000 * 60 * 60 * 24));

    // > 31 Tage → MONTHLY, sonst (1 Tag = HOURLY, 2–31 Tage) DAILY
    currentConsumptionView = diffDays > 31 ? "monthly" : "daily";
    updateToggleButtons();
}

/**
 * Render detailed breakdown table
 */
function renderConsumptionBreakdown(stats, period, customDate = null, fromDate = null, toDate = null) {
    const breakdownContainer = document.getElementById('consumptionBreakdown');
    if (!breakdownContainer) return;

    const isSingleDayRange = fromDate && toDate && isSameDay(fromDate, toDate);
    const isHourly = (period === 'today' || period === 'yesterday' || isSingleDayRange);
    const isMonthlyView = !isHourly && currentConsumptionView === "monthly";

    let breakdown;

    if (isHourly) {
        breakdown = stats.hourly_breakdown || [];
    } else if (isMonthlyView) {
        // MONTHLY VIEW → daily → monthly aggregieren
        breakdown = aggregateConsumptionMonths(stats.daily_breakdown || []);
    } else {
        breakdown = stats.daily_breakdown || [];
    }

    // RANGE-FILTER (nicht für hourly, nicht für monthly view)
    if (fromDate && toDate && !isHourly && !isMonthlyView) {
        const from = new Date(fromDate);
        const to   = new Date(toDate);
        breakdown = breakdown.filter(item => {
            const d = new Date(item.timestamp);
            return d >= from && d <= to;
        });
    }

    if (!breakdown || breakdown.length === 0) {
        breakdownContainer.innerHTML = `<p class="hz-usage__empty">Keine Daten verfügbar.</p>`;
        return;
    }

    const rows = breakdown.map(item => {
        const date = new Date(item.timestamp);
        let timeLabel;

        if (isHourly) {
            const startHour = date.getHours();
            const endHour = (startHour + 1) % 24; // Wrap 24 to 0
            timeLabel = `${startHour.toString().padStart(2,'0')}:00–${endHour.toString().padStart(2,'0')}:00`;
        } else if (isMonthlyView) {
            timeLabel = date.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
        } else {
            timeLabel = `${date.getDate()}.${date.getMonth() + 1}.${date.getFullYear()}`;
        }

        return `
            <tr>
                <td>${timeLabel}</td>
                <td class="is-num">${formatConsumptionNumber(item.electricity_kwh)}</td>
                <td class="is-num">${formatConsumptionNumber(item.thermal_kwh)}</td>
                <td class="is-num">${formatConsumptionNumber(item.avg_cop)}</td>
                <td class="is-num">${formatConsumptionRuntime(item.runtime_hours || 0)}</td>
                <td class="is-num">${Number(item.samples || 0).toLocaleString('de-DE')}</td>
            </tr>
        `;
    }).join('');

    const one = breakdown.length === 1;
    const unit = isHourly ? (one ? 'Stunde' : 'Stunden') : isMonthlyView ? (one ? 'Monat' : 'Monate') : (one ? 'Tag' : 'Tage');

    breakdownContainer.innerHTML = `
        <details class="hz-usage__details" ${consumptionBreakdownOpen ? 'open' : ''} ontoggle="consumptionBreakdownOpen = this.open">
            <summary>${uiIcon('chevron')}<span>Detaillierte Aufschlüsselung</span><span class="hz-usage__count">${breakdown.length} ${unit}</span></summary>
            <div class="vc-table-wrap">
                <table class="vc-table">
                    <thead>
                        <tr>
                            <th>${isHourly ? 'Uhrzeit' : (isMonthlyView ? 'Monat' : 'Datum')}</th>
                            <th class="is-num">Strom (kWh)</th>
                            <th class="is-num">Wärme (kWh)</th>
                            <th class="is-num">Arbeitszahl</th>
                            <th class="is-num">Laufzeit</th>
                            <th class="is-num">Datenpunkte</th>
                        </tr>
                    </thead>
                    <tbody>${rows}</tbody>
                </table>
            </div>
        </details>
    `;
}

function rerenderConsumption() {
    if (!window.lastConsumptionStats) return;
    if (!document.getElementById('consumption-stats-section')) return;

    const deviceInfo = window.lastDeviceInfo || null;

    if (deviceInfo) {
        renderConsumptionStats(
            window.lastConsumptionStats,
            window.lastConsumptionPeriod,
            deviceInfo,
            window.lastConsumptionCustomDate
        );
    }

    renderConsumptionCharts(
        window.lastConsumptionStats,
        window.lastConsumptionPeriod,
        window.lastConsumptionCustomDate,
        window.lastConsumptionFrom,
        window.lastConsumptionTo
    );

    renderConsumptionBreakdown(
        window.lastConsumptionStats,
        window.lastConsumptionPeriod,
        window.lastConsumptionCustomDate,
        window.lastConsumptionFrom,
        window.lastConsumptionTo
    );
}

// Window resize handler for charts
window.addEventListener('resize', () => {
    if (consumptionChartInstance && !consumptionChartInstance.isDisposed()) {
        consumptionChartInstance.resize();
    }
    if (consumptionPeriodChartInstance && !consumptionPeriodChartInstance.isDisposed()) {
        consumptionPeriodChartInstance.resize();
    }
});

// The charts take their colours from the theme
document.addEventListener('vc:themechange', rerenderConsumption);

// ---------------------------------------------------------------------------------------------
// Meter values the device reports itself (Viessmann statistics). The engine places these cards
// into #consumptionMeters. Tabs are switched by switchStatPeriod / switchStatTab (dashboard-controls.js).
// ---------------------------------------------------------------------------------------------

        // Consumption statistics of the Viessmann API shown for the current device (device setting, #305)
        function apiConsumptionShown() {
            const device = window.currentDeviceInfo;
            if (!device) return true;
            const settings = (window.deviceSettingsCache || {})[`${device.installationId}_${device.deviceId}`];
            return !settings || settings.showApiConsumption !== false;
        }

        // "Stand …" for a card header: when Viessmann last read the values, null without a date
        function apiReadAtHint(readAt) {
            const time = readAt ? new Date(readAt) : null;
            if (!time || isNaN(time) || time.getFullYear() < 2000) return null;
            const text = time.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
            return `<span class="vc-hint" title="Zuletzt von Viessmann aktualisiert; die Anlage meldet diese Werte nicht laufend">Stand ${text}</span>`;
        }

        function renderConsumptionStatistics(kf) {
            if (!apiConsumptionShown()) return '';

            // Check for array-based features (with includeDeviceFeatures=true)
            const hasArrayFeatures = kf.powerConsumptionDhw || kf.powerConsumptionHeating ||
                                     kf.heatProductionDhw || kf.heatProductionHeating || kf.gasConsumptionHeating;

            // Fallback to summary features
            const hasSummaryFeatures = kf.powerConsumptionSummaryDhw || kf.powerConsumptionSummaryHeating ||
                                       kf.gasConsumptionSummaryHeating || kf.gasConsumptionSummaryDhw;

            if (!hasArrayFeatures && !hasSummaryFeatures) return '';

            // show array and summary statistics because array data may outdated
            // this may lead to duplicate information shown
            let html = renderConsumptionStatisticsArrays(kf);
            html += renderConsumptionStatisticsSummary(kf);
            html += renderGasConsumptionSummaryCard(kf);
            return html;
        }

        // Values of one tab as readouts; rows: [label, value, unit, sub]
        function meterValues(rows) {
            return `<div class="vc-readouts">${rows.filter(Boolean).map(([label, value, unit, sub]) =>
                uiReadout(label, value, unit, { size: 'sm', sub })).join('')}</div>`;
        }

        // Row of tabs with one pane each; tabs: [{ id, label, body }]
        function meterTabs(tabs) {
            return `
                <div class="hz-meter__tabs">
                    ${tabs.map((tab, i) => `<button type="button" class="hz-meter__tab" aria-pressed="${i === 0}" onclick="switchStatTab(event, '${tab.id}')">${tab.label}</button>`).join('')}
                </div>
                ${tabs.map((tab, i) => `<div id="${tab.id}" class="hz-meter__pane"${i === 0 ? '' : ' hidden'}>${tab.body}</div>`).join('')}
            `;
        }

        // Card with the history a device keeps as arrays: per day, week, month and year,
        // split into hot water and heating. prefix keeps the element ids apart (power, gas, heat).
        function renderMeterHistoryCard(title, icon, prefix, unit, dhwFeature, heatingFeature, getArrayValue) {
            // get date to show from data if available
            const dayValueReadAt = dhwFeature?.properties?.dayValueReadAt?.value ||
                                   heatingFeature?.properties?.dayValueReadAt?.value || 0;
            const now = dayValueReadAt !== 0 ? new Date(dayValueReadAt) : new Date();

            const labels = {
                day: (index) => {
                    const d = new Date(now.getTime() - (index * 24 * 60 * 60 * 1000));
                    return d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
                },
                week: (index) => {
                    const d = new Date(now.getTime() - (index * 7 * 24 * 60 * 60 * 1000));
                    const onejan = new Date(d.getFullYear(), 0, 1);
                    const week = Math.ceil((((d - onejan) / 86400000) + onejan.getDay() + 1) / 7);
                    return `KW ${week}`;
                },
                month: (index) => {
                    const d = new Date(now.getFullYear(), now.getMonth() - index, 1);
                    return d.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
                },
                year: (index) => String(new Date().getFullYear() - index)
            };

            const periods = [
                { key: 'day', label: 'Tag', max: 8 },
                { key: 'week', label: 'Woche', max: 6 },
                { key: 'month', label: 'Monat', max: 13 },
                { key: 'year', label: 'Jahr', max: 2 }
            ];

            periods.forEach(period => {
                const values = dhwFeature?.properties?.[period.key]?.value || heatingFeature?.properties?.[period.key]?.value || [];
                const count = Math.min(Array.isArray(values) ? values.length : 0, period.max);
                period.tabs = [];

                for (let i = 0; i < count; i++) {
                    const dhw = getArrayValue(dhwFeature, period.key, i);
                    const heating = getArrayValue(heatingFeature, period.key, i);
                    if (dhw === null && heating === null) continue;

                    const total = (dhw || 0) + (heating || 0);
                    period.tabs.push({
                        id: `${prefix}-${period.key}-${i}`,
                        label: labels[period.key](i),
                        body: meterValues([
                            dhw !== null && ['Warmwasser', formatNum(dhw), unit],
                            heating !== null && ['Heizen', formatNum(heating), unit],
                            total > 0 && ['Gesamt', formatNum(total), unit]
                        ])
                    });
                }
            });

            if (periods.every(period => period.tabs.length === 0)) return '';

            const periodButtons = `
                <div class="vc-seg hz-meter__periods" role="group" aria-label="Zeitraum">
                    ${periods.map((period, i) => `<button type="button" class="vc-seg__btn" aria-pressed="${i === 0}" onclick="switchStatPeriod(event, '${prefix}-period-${period.key}')">${period.label}</button>`).join('')}
                </div>
            `;

            const readAt = apiReadAtHint(dayValueReadAt);
            return uiCard(title, periodButtons + periods.map((period, i) => `
                <div id="${prefix}-period-${period.key}" class="hz-meter__period"${i === 0 ? '' : ' hidden'}>
                    ${period.tabs.length ? meterTabs(period.tabs) : '<p class="hz-meter__empty">Keine Werte.</p>'}
                </div>
            `).join(''), { icon, className: 'hz-meter', ...(readAt ? { actions: readAt } : {}) });
        }

        // Render statistics using array-based features, one card per meter
        function renderConsumptionStatisticsArrays(kf) {
            // Helper to get array value safely
            const getArrayValue = (feature, period, index = 0) => {
                if (!feature || !feature.properties || !feature.properties[period]) return null;
                const arr = feature.properties[period].value;
                if (!Array.isArray(arr) || index >= arr.length) return null;
                return arr[index];
            };

            // Helper to get summary value
            const getSummaryValue = (feature, period) => {
                if (!feature || !feature.properties || !feature.properties[period]) return null;
                const prop = feature.properties[period];
                if (prop && prop.value !== undefined) {
                    return prop.value;
                }
                return null;
            };

            // Check what data is available
            const hasGasConsumptionArrays = kf.gasConsumptionHeating || kf.gasConsumptionDhw;
            const hasPowerConsumptionArrays = kf.powerConsumptionDhw || kf.powerConsumptionHeating;
            const hasHeatProductionArrays = kf.heatProductionDhw && kf.heatProductionHeating;
            const hasHeatProductionSummary = kf.heatProductionSummaryDhw || kf.heatProductionSummaryHeating;
            const hasCompressorEnergyData = kf.compressorPowerConsumptionDhw || kf.compressorPowerConsumptionHeating ||
                                            kf.compressorHeatProductionDhw || kf.compressorHeatProductionHeating ||
                                            kf.compressorHeatProductionCooling;

            let html = '';

            // Card 1: Power Consumption (always with arrays if available)
            if (hasPowerConsumptionArrays) {
                html += renderPowerConsumptionCard(kf, getArrayValue);
            }

            // Card 2: Heat Production (arrays if available, otherwise summary)
            let heatCard = hasHeatProductionArrays ? renderHeatProductionArrayCard(kf, getArrayValue) : '';
            if (!heatCard && hasHeatProductionSummary) {
                heatCard = renderHeatProductionSummaryCard(kf, getSummaryValue);
            }
            html += heatCard;

            // Card 3: Compressor-specific energy consumption and production (Vitocal)
            if (hasCompressorEnergyData) {
                html += renderCompressorEnergyCard(kf, getArrayValue);
            }

            // Card 4: Gas Consumption (always with arrays if available) (Vitodens)
            if (hasGasConsumptionArrays) {
                html += renderGasConsumptionCard(kf, getArrayValue);
            }

            return html;
        }

        // Power Consumption Card (Stromverbrauch) with full array history
        function renderPowerConsumptionCard(kf, getArrayValue) {
            return renderMeterHistoryCard('Stromverbrauch', 'energy', 'power', 'kWh',
                kf.powerConsumptionDhw, kf.powerConsumptionHeating, getArrayValue);
        }

        // Gas Consumption Card (Gasverbrauch) with full array history
        function renderGasConsumptionCard(kf, getArrayValue) {
            return renderMeterHistoryCard('Gasverbrauch', 'heating', 'gas', 'm³',
                kf.gasConsumptionDhw, kf.gasConsumptionHeating, getArrayValue);
        }

        // Gas consumption totals the boiler reports (heating.gas.consumption.summary.*): today, 7 days,
        // this and last month, this and last year, split into heating and hot water
        function renderGasConsumptionSummaryCard(kf) {
            const heating = kf.gasConsumptionSummaryHeating;
            const dhw = kf.gasConsumptionSummaryDhw;
            if (!heating && !dhw) return '';
            const units = { cubicMeter: 'm³', kilowattHour: 'kWh' };
            const value = (feature, key) => {
                const property = feature && feature.properties ? feature.properties[key] : null;
                return property && typeof property.value === 'number' ? property.value : null;
            };
            const unitOf = (key) => {
                const property = (heating && heating.properties && heating.properties[key]) || (dhw && dhw.properties && dhw.properties[key]);
                return units[property && property.unit] || (property && property.unit) || 'm³';
            };
            const periods = [
                { key: 'currentDay', label: 'Heute' },
                { key: 'lastSevenDays', label: '7 Tage' },
                { key: 'currentMonth', label: 'Monat' },
                { key: 'lastMonth', label: 'Vormonat' },
                { key: 'currentYear', label: 'Jahr' },
                { key: 'lastYear', label: 'Vorjahr' }
            ];
            const tabs = periods.map(period => {
                const h = value(heating, period.key);
                const d = value(dhw, period.key);
                if (h === null && d === null) return null;
                const unit = unitOf(period.key);
                return {
                    id: `gassum-${period.key}`,
                    label: period.label,
                    body: meterValues([
                        h !== null && ['Heizen', formatNum(h), unit],
                        d !== null && ['Warmwasser', formatNum(d), unit],
                        h !== null && d !== null && ['Gesamt', formatNum(h + d), unit]
                    ])
                };
            }).filter(Boolean);
            if (!tabs.length) return '';
            return uiCard('Gasverbrauch Summen', meterTabs(tabs), { icon: 'heating', className: 'hz-meter' });
        }

        // Heat Production Card (Erzeugte Wärmeenergie) with full array history.
        // The old page called this function without ever defining it, which made the whole
        // consumption block fail for devices that report heat production as arrays.
        function renderHeatProductionArrayCard(kf, getArrayValue) {
            return renderMeterHistoryCard('Erzeugte Wärmeenergie', 'thermometer', 'heatprod', 'kWh',
                kf.heatProductionDhw, kf.heatProductionHeating, getArrayValue);
        }

        // Heat Production Summary Card (Erzeugte Wärmeenergie) from the summary feature
        function renderHeatProductionSummaryCard(kf, getSummaryValue) {
            const periods = [
                {key: 'currentDay', label: 'Heute'},
                {key: 'lastSevenDays', label: 'Letzte 7 Tage'},
                {key: 'currentMonth', label: 'Aktueller Monat'},
                {key: 'lastMonth', label: 'Letzter Monat'},
                {key: 'currentYear', label: 'Aktuelles Jahr'},
                {key: 'lastYear', label: 'Letztes Jahr'}
            ];

            const tabs = [];
            periods.forEach(period => {
                const heatDhw = getSummaryValue(kf.heatProductionSummaryDhw, period.key);
                const heatHeating = getSummaryValue(kf.heatProductionSummaryHeating, period.key);

                if (heatDhw === null && heatHeating === null) return;

                const totalHeat = (heatDhw || 0) + (heatHeating || 0);
                tabs.push({
                    id: `heat-${period.key}`,
                    label: period.label,
                    body: meterValues([
                        heatDhw !== null && ['Warmwasser', formatNum(heatDhw), 'kWh'],
                        heatHeating !== null && ['Heizen', formatNum(heatHeating), 'kWh'],
                        totalHeat > 0 && ['Gesamt', formatNum(totalHeat), 'kWh']
                    ])
                });
            });

            if (tabs.length === 0) return '';

            return uiCard('Erzeugte Wärmeenergie', meterTabs(tabs), { icon: 'thermometer', className: 'hz-meter' });
        }

        // Compressor-specific energy consumption and production card (Vitocal - single week values)
        function renderCompressorEnergyCard(kf, getArrayValue) {
            // Helper to extract single value from feature
            const getValue = (feature) => {
                if (!feature) return null;
                // Handle direct value property
                if (feature.value !== undefined) {
                    return feature.value;
                }
                // Handle properties.value structure
                if (feature.properties && feature.properties.value && feature.properties.value.value !== undefined) {
                    return feature.properties.value.value;
                }
                return null;
            };

            let html = '';

            // Build power consumption card
            const powerDhw = getValue(kf.compressorPowerConsumptionDhw);
            const powerHeating = getValue(kf.compressorPowerConsumptionHeating);

            if (powerDhw !== null || powerHeating !== null) {
                const totalPower = (powerDhw || 0) + (powerHeating || 0);
                html += uiCard('Verdichter Stromverbrauch', meterValues([
                    powerDhw !== null && ['Warmwasser', formatNum(powerDhw), 'kWh'],
                    powerHeating !== null && ['Heizen', formatNum(powerHeating), 'kWh'],
                    totalPower > 0 && ['Gesamt', formatNum(totalPower), 'kWh']
                ]), { icon: 'energy', actions: uiChip('wöchentlich'), className: 'hz-meter' });
            }

            // Build heat production card
            const heatDhw = getValue(kf.compressorHeatProductionDhw);
            const heatHeating = getValue(kf.compressorHeatProductionHeating);
            const heatCooling = getValue(kf.compressorHeatProductionCooling);

            if (heatDhw !== null || heatHeating !== null || heatCooling !== null) {
                const totalHeat = (heatDhw || 0) + (heatHeating || 0) + (heatCooling || 0);
                html += uiCard('Verdichter Wärmeproduktion', meterValues([
                    heatDhw !== null && ['Warmwasser', formatNum(heatDhw), 'kWh'],
                    heatHeating !== null && ['Heizen', formatNum(heatHeating), 'kWh'],
                    heatCooling !== null && ['Kühlung', formatNum(heatCooling), 'kWh'],
                    totalHeat > 0 && ['Gesamt', formatNum(totalHeat), 'kWh']
                ]), { icon: 'thermometer', actions: uiChip('wöchentlich'), className: 'hz-meter' });
            }

            return html;
        }

        // Fallback: Render statistics using summary features
        function renderConsumptionStatisticsSummary(kf) {

            // Helper to extract property from summary feature
            const getProp = (summary, prop) => {
                if (!summary || !summary.properties || !summary.properties[prop]) return null;
                const property = summary.properties[prop];
                // The property structure is {type: "number", value: X, unit: "kilowattHour"}
                if (property && property.value !== undefined) {
                    return property.value;
                }
                return null;
            };

            // Collect data for each time period
            const periods = [
                {key: 'currentDay', label: 'Heute', divider: 1},
                {key: 'lastSevenDays', label: '7 Tage', divider: 7},
                {key: 'currentMonth', label: 'Monat', divider: 30},
                {key: 'currentYear', label: 'Jahr', divider: 365}
            ];

            const tabs = [];
            periods.forEach(period => {
                const powerDhw = getProp(kf.powerConsumptionSummaryDhw, period.key);
                const powerHeating = getProp(kf.powerConsumptionSummaryHeating, period.key);
                const heatDhw = getProp(kf.heatProductionSummaryDhw, period.key);
                const heatHeating = getProp(kf.heatProductionSummaryHeating, period.key);

                // Skip if no data
                if (powerDhw === null && powerHeating === null && heatDhw === null && heatHeating === null) return;

                const totalPower = (powerDhw || 0) + (powerHeating || 0);
                const totalHeat = (heatDhw || 0) + (heatHeating || 0);
                const cop = totalPower > 0 ? formatNum(totalHeat / totalPower, 2) : '-';
                const avgPerWeek = period.divider > 1 ? formatNum(totalPower / period.divider * 7) : null;

                tabs.push({
                    id: `stat-${period.key}`,
                    label: period.label,
                    body: meterValues([
                        powerDhw !== null && ['Warmwasser / Verdichter', formatNum(powerDhw), 'kWh',
                            avgPerWeek && period.key !== 'currentDay' ? `≈ ${avgPerWeek} kWh/Woche` : ''],
                        powerHeating !== null && ['Heizen / Verdichter', formatNum(powerHeating), 'kWh'],
                        totalPower > 0 && ['Strom gesamt', formatNum(totalPower), 'kWh'],
                        heatDhw !== null && ['Wärme Warmwasser', formatNum(heatDhw), 'kWh'],
                        heatHeating !== null && ['Wärme Heizen', formatNum(heatHeating), 'kWh'],
                        totalHeat > 0 && totalPower > 0 && [`Arbeitszahl (${period.label})`, cop, '']
                    ])
                });
            });

            if (tabs.length === 0) return '';

            return uiCard('Verbrauchsstatistik', meterTabs(tabs), { icon: 'chart', className: 'hz-meter' });
        }
