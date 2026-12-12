// Plant diagrams: heat pump (outdoor air or brine, optionally with a gas condensing boiler as
// hybrid) and gas condensing boiler, each with the current values. Drawn as SVG; all colours come
// from the theme tokens (vc-heating.css, .hz-plant), so they suit both themes. Shown by
// renderPlantDiagram (dashboard-render-heating.js); the type comes from the device settings or is
// detected (plantSchemaFor).

// Water density by temperature (kg/m³), used for the thermal power from the volume flow.
// Linear approximation ρ(T) ≈ 1000 - 0.3 × T. Deliberately kept: it has always been the one in effect
// (an exact DIN table in dashboard-core.js was overridden by it and has been removed).
function getWaterDensity(tempC) {
    return window.ViCockpit.waterDensity(tempC);
}

// Diagram types; the keys are stored in the device settings (plantSchema, handlers_devices.go)
const PLANT_SCHEMAS = {
    'air': 'Luft/Wasser-Wärmepumpe',
    'brine': 'Sole/Wasser-Wärmepumpe',
    'hybrid-air': 'Hybrid: Luft-Wärmepumpe und Gas',
    'hybrid-brine': 'Hybrid: Sole-Wärmepumpe und Gas',
    'gas': 'Gas-Brennwertgerät',
};

// What kind of heat generator the device is: 'heatpump', 'boiler' or null
function plantDeviceKind(kf) {
    if (!kf) return null;
    if (kf.compressorActive != null || kf.compressorSpeed != null || kf.compressorInletTemp != null || kf.compressorHours != null) {
        return 'heatpump';
    }
    const burnerActive = typeof rawFeatureProperty === 'function' ? rawFeatureProperty('heating.burners.0', 'active') : null;
    if (kf.burnerModulation != null || burnerActive !== null) return 'boiler';
    return null;
}

// Diagram type from the data: a heat pump with fans is fed by outdoor air, one without fans but
// with a brine return sensor by brine; hybrid if a gas boiler belongs to it (isGasHybrid).
// The former device setting "Sole statt Außenluft" (useOtherRefrigerantPic) still counts.
function detectPlantSchema(kf, settings = {}) {
    const kind = plantDeviceKind(kf);
    if (kind === 'boiler') return 'gas';
    if (kind !== 'heatpump') return null;
    const hybrid = typeof isGasHybrid === 'function' && isGasHybrid(kf);
    const brine = settings.useOtherRefrigerantPic === true || (!kf.fan0 && !kf.fan1 && kf.primaryReturnTemp != null);
    return (hybrid ? 'hybrid-' : '') + (brine ? 'brine' : 'air');
}

// The diagram for a device: the type set in the device settings if it fits the device, otherwise the detected one
function plantSchemaFor(kf, settings = {}) {
    const kind = plantDeviceKind(kf);
    const chosen = settings.plantSchema;
    const fits = Boolean(chosen && PLANT_SCHEMAS[chosen] && kind && (kind === 'boiler') === (chosen === 'gas'));
    return { schema: fits ? chosen : detectPlantSchema(kf, settings), auto: !fits };
}

// Values of the gas boiler of a hybrid system from the features of that device (loaded by dashboard-core.js)
function summarizePlantPartner(features, device) {
    const rawFeatures = features && features.rawFeatures;
    if (!rawFeatures) return null;
    const prop = (name, property) => {
        const feature = rawFeatures.find(f => f.feature === name);
        if (!feature || feature.isEnabled === false || !feature.properties || !feature.properties[property]) return null;
        const value = feature.properties[property].value;
        return value === undefined ? null : value;
    };
    const burnerActive = prop('heating.burners.0', 'active');
    const modulation = prop('heating.burners.0.modulation', 'value');
    if (burnerActive === null && modulation === null) return null;
    return {
        burner: true,
        burnerActive: burnerActive === true,
        modulation: typeof modulation === 'number' ? modulation : null,
        supply: prop('heating.boiler.sensors.temperature.commonSupply', 'value') ?? prop('heating.boiler.temperature.current', 'value'),
        starts: prop('heating.burners.0.statistics', 'starts'),
        hours: prop('heating.burners.0.statistics', 'hours'),
        bufferSize: prop('heating.configuration.bufferCylinderSize', 'value'),
        href: '/dashboard?installationId=' + encodeURIComponent(device.installationId) +
            '&gatewaySerial=' + encodeURIComponent(device.gatewaySerial || '') +
            '&deviceId=' + encodeURIComponent(device.deviceId) + '#erzeuger',
    };
}

// Drawing parts shared by all diagrams
function plantKit() {
    const fmt = (value, digits = 1) => typeof formatNum === 'function'
        ? formatNum(value, digits)
        : value.toFixed(digits).replace('.', ',');
    const unit = (text) => text ? `<tspan class="hz-plant__unit"> ${text}</tspan>` : '';
    const amount = (value, unitText, digits = 1) => value === null || value === undefined ? null : fmt(value, digits) + unit(unitText);
    const join = (...parts) => {
        const shown = parts.filter(part => part !== null);
        return shown.length ? shown.join('<tspan class="hz-plant__unit"> · </tspan>') : null;
    };
    const chartField = (series) => series && typeof CHART_FIELDS !== 'undefined' && CHART_FIELDS[series] ? series : '';
    const num = (feature) => feature && typeof feature.value === 'number' ? feature.value : null;

    // A value with its label. align: start | middle | end. With a recorded series it opens the history.
    const spot = (x, y, label, value, opts = {}) => {
        if (value === null || value === undefined) return '';
        const series = chartField(opts.series);
        const title = (opts.title || label) + (series ? '. Verlauf öffnen' : '');
        return `
            <g class="hz-plant__value${series ? ' is-link' : ''}" text-anchor="${opts.align || 'start'}"${series ? ` data-series="${series}" tabindex="0" role="link" aria-label="${title}"` : ''}>
                <title>${title}</title>
                <text class="hz-plant__label" x="${x}" y="${y}">${label}</text>
                <text class="hz-plant__num" x="${x}" y="${y + 18}">${value}</text>
            </g>`;
    };

    // Pipes: neutral when nothing flows; otherwise coloured by temperature, with moving dots along the flow
    const pipe = (d, state, moving, reverse = false, thin = false) => `
        <path class="hz-plant__pipe${thin ? ' hz-plant__pipe--thin' : ''}${state ? ' is-' + state : ''}" d="${d}"/>
        ${state && moving ? `<path class="hz-plant__flow${reverse ? ' is-reverse' : ''}" d="${d}"/>` : ''}`;
    const caption = (x, text, y = 388, align = 'middle') => `<text class="hz-plant__caption" x="${x}" y="${y}" text-anchor="${align}">${text}</text>`;

    // Plate heat exchanger (condenser, economizer, brine evaporator): plates in a herringbone pattern
    const plates = (x, y, w, h) => {
        let d = '';
        for (let py = y + 10; py <= y + h - 10; py += 9) d += `M${x + 6},${py} L${x + w / 2},${py + 5} L${x + w - 6},${py} `;
        return `
            <rect class="hz-plant__part" x="${x}" y="${y}" width="${w}" height="${h}" rx="5"/>
            <path class="hz-plant__plates" d="${d}"/>`;
    };

    // Expansion valve as a bow tie, horizontal or vertical
    const valveSymbol = (x, y, vertical = false) => vertical
        ? `<path class="hz-plant__part" d="M${x - 8},${y - 12} L${x + 8},${y - 12} L${x - 8},${y + 12} L${x + 8},${y + 12} Z"/>`
        : `<path class="hz-plant__part" d="M${x - 12},${y - 8} L${x - 12},${y + 8} L${x + 12},${y - 8} L${x + 12},${y + 8} Z"/>`;

    // Circulation pump: a circle with a triangle pointing in the direction of flow (left)
    const pumpSymbol = (x, y, on, title) => `
        <g class="hz-plant__pump${on ? ' is-running' : ''}">
            <title>${title}</title>
            <circle class="hz-plant__part" cx="${x}" cy="${y}" r="14"/>
            <path class="hz-plant__glyph" d="M${x + 8},${y - 9} L${x + 8},${y + 9} L${x - 10},${y} Z"/>
        </g>`;

    // Flame of a burner, about 26 high, centred on x/y
    const flame = (x, y, scale = 1) => `
        <path class="hz-plant__flame" transform="translate(${x},${y}) scale(${scale})"
            d="M0,-13 C3,-6 9,-2 8,5 C7,11 2,13 0,13 C-2,13 -7,11 -8,5 C-9,-2 -3,-6 0,-13 Z M0,1 C2,4 3,7 0,10 C-3,7 -2,4 0,1 Z"/>`;

    // Store or heating circuit as a tank with its temperature
    const spotTankTemp = (x, temp, series, label) => {
        const field = chartField(series);
        const title = label + ' ' + fmt(temp) + ' °C' + (field ? '. Verlauf öffnen' : '');
        return `<g class="hz-plant__value${field ? ' is-link' : ''}" text-anchor="middle"${field ? ` data-series="${field}" tabindex="0" role="link" aria-label="${title}"` : ''}>
                <title>${title}</title>
                <text class="hz-plant__num hz-plant__num--tank" x="${x}" y="224">${fmt(temp)}${unit('°C')}</text>
            </g>`;
    };
    // size: volume in litres, shown small at the bottom when there is no note
    const tank = (x, label, temp, series, state, extraTitle, size = null) => `
        <g class="hz-plant__tank${state === 'on' ? ' is-on' : ''}">
            <rect class="hz-plant__tankbody" x="${x - 38}" y="160" width="76" height="130" rx="14"/>
            <text class="hz-plant__label" x="${x}" y="188" text-anchor="middle">${label}</text>
            ${temp !== null && temp !== undefined ? spotTankTemp(x, temp, series, label) : ''}
            ${extraTitle ? `<text class="hz-plant__note${state === 'on' ? ' is-on' : ''}" x="${x}" y="266" text-anchor="middle">${extraTitle}</text>`
                : size ? `<text class="hz-plant__note" x="${x}" y="266" text-anchor="middle">${fmt(size, 0)} l</text>` : ''}
        </g>`;

    // A field of its own for the heat source, headed by its name
    const zone = (name, x = 8, w = 178) => `
        <rect class="hz-plant__zone" x="${x}" y="32" width="${w}" height="366" rx="12"/>
        <text class="hz-plant__caption" x="${x + 18}" y="58">${name}</text>`;
    const headline = (value, series, title, x = 26) => {
        if (value === null || value === undefined) return '';
        const field = chartField(series);
        const text = title + (field ? '. Verlauf öffnen' : '');
        return `
            <g class="hz-plant__value${field ? ' is-link' : ''}"${field ? ` data-series="${field}" tabindex="0" role="link" aria-label="${text}"` : ''}>
                <title>${text}</title>
                <text class="hz-plant__num hz-plant__num--big" x="${x}" y="88">${fmt(value)}${unit('°C')}</text>
            </g>`;
    };

    const key = (state, text) => `<span class="hz-plant__key"><span class="hz-plant__swatch${state ? ' is-' + state : ''}"></span>${text}</span>`;
    const frame = (svgWidth, label, content, legendKeys, classes = '') => `
        <div class="hz-plant${classes}">
            <div class="hz-plant__scroll">
                <svg viewBox="0 24 ${svgWidth} 392" role="img" aria-label="${label}">
                    ${content}
                </svg>
            </div>
            <div class="hz-plant__legend">${legendKeys.join('')}</div>
        </div>`;

    return { fmt, unit, amount, join, chartField, num, spot, pipe, caption, plates, valveSymbol, pumpSymbol, flame, tank, zone, headline, key, frame };
}

// Device settings of the device on the page
function plantDeviceSettings() {
    const deviceInfo = window.currentDeviceInfo;
    const deviceKey = deviceInfo ? deviceInfo.installationId + '_' + deviceInfo.deviceId : null;
    return (deviceKey && window.deviceSettingsCache && window.deviceSettingsCache[deviceKey]) || {};
}

// Heat pump: heat source, refrigerant circuit and water side. schema: air | brine | hybrid-air | hybrid-brine
function renderRefrigerantCircuitVisual(kf, schema) {
    // A heat pump only
    if (kf.compressorActive == null && kf.compressorSpeed == null && kf.compressorInletTemp == null) return '';

    const { fmt, unit, amount, join, num, spot, pipe, caption, plates, valveSymbol, pumpSymbol, flame, tank, zone, headline, key, frame } = plantKit();
    const raw = (feature, property) => typeof rawFeatureProperty === 'function' ? rawFeatureProperty(feature, property) : null;

    // Device settings: buffer present, speed range, power correction
    const settings = plantDeviceSettings();
    const hasHotWaterBuffer = settings.hasHotWaterBuffer != null ? settings.hasHotWaterBuffer : true;
    const correctionFactor = settings.powerCorrectionFactor || 1.0;
    if (!schema) schema = plantSchemaFor(kf, settings).schema || 'air';

    const v = {
        outside: num(kf.outsideTemp),
        primarySupply: num(kf.primarySupplyTemp),
        primaryReturn: num(kf.primaryReturnTemp),
        primaryPump: num(kf.primaryRotation),
        fan1: num(kf.fan0),
        fan2: num(kf.fan1),
        evaporation: num(kf.evaporatorTemp),
        overheat: num(kf.evaporatorOverheat),
        economizer: num(kf.economizerTemp),
        valve1: num(kf.expansionValve_0),
        valve2: num(kf.expansionValve_1),
        liquid: num(kf.condensorTemp),
        liquidLine: num(kf.liquidGasTemp),
        suction: num(kf.compressorInletTemp),
        suctionLine: num(kf.suctionGasTemp),
        suctionPressure: num(kf.compressorPressure),
        suctionLinePressure: num(kf.suctionGasPressure),
        hotGas: num(kf.compressorOutletTemp),
        hotGasLine: num(kf.hotGasTemp),
        hotGasPressure: num(kf.hotGasPressure),
        oil: num(kf.compressorOilTemp),
        power: num(kf.compressorPower),
        secondarySupply: num(kf.secondarySupplyTemp),
        circuitSupply: num(kf.supplyTemp),
        // Common supply behind the heating rod (heating.boiler.sensors.temperature.commonSupply)
        commonSupply: typeof raw('heating.boiler.sensors.temperature.commonSupply', 'value') === 'number'
            ? raw('heating.boiler.sensors.temperature.commonSupply', 'value') : null,
        returnTemp: num(kf.returnTemp),
        flow: num(kf.volumetricFlow),
        pressure: num(kf.pressure),
        pump: num(kf.pumpInternal),
        buffer: num(kf.bufferTemp) ?? num(kf.bufferTempTop),
        dhw: num(kf.dhwTemp),
        dhwTarget: num(kf.dhwTarget),
    };

    const brine = schema.endsWith('brine');
    const hybrid = schema.startsWith('hybrid');

    // --- State ---
    const running = typeof isCompressorRunning === 'function'
        ? isCompressorRunning(kf)
        : kf.compressorActive?.value === true || (num(kf.compressorSpeed) || 0) > 0;
    const valve = kf.fourWayValve ? kf.fourWayValve.value : null;
    const defrostFeature = raw('heating.outdoor.defrosting', 'active');
    const defrost = running && (defrostFeature !== null
        ? defrostFeature === true
        : valve === 'climatCircuitTwoDefrost' || valve === 'defrost');
    const dhwCharging = typeof isDhwCharging === 'function' && isDhwCharging(kf);
    const brineFlowing = (v.primaryPump || 0) > 0 || running;

    // Second heat generator: heating.secondaryHeatGenerator is what ViCare calls the (external) Zusatzheizung,
    // in a hybrid the gas boiler, whatever its connectionType says. The heating rod is heating.heatingRod.
    const heaterKnown = Boolean(kf.secondaryHeater || kf.secondaryHeaterState || kf.secondaryHeatGeneratorStatus);
    const heater = typeof secondaryHeaterState === 'function' && kf.secondaryHeater ? secondaryHeaterState(kf) : null;
    const heaterOn = heaterKnown && (heater
        ? heater.isActive
        : ['on', 'heating', true].includes(kf.secondaryHeaterState?.value) || kf.secondaryHeatGeneratorStatus?.value === 'on');
    // Rod present: heating.heatingRod reported; heating only by its status, never by {active} (#306)
    const rod = typeof heatingRodInfo === 'function' ? heatingRodInfo() : { known: false, running: null };
    const rodKnown = rod.known;
    const rodOn = rod.running === true;
    const rodApproval = typeof heatingRodApproval === 'function' ? heatingRodApproval(rod) : null;
    const rodTitle = 'Heizstab ' + (rod.running === null ? '(ob er gerade heizt, meldet die Anlage nicht)' : (rodOn ? 'an' : 'aus')) +
        (rodApproval ? ', freigegeben: ' + rodApproval : '');

    // Gas boiler of a hybrid: its own values from the boiler device if loaded, otherwise what the heat pump reports
    const partner = window.plantPartner && window.plantPartner.burner ? window.plantPartner : null;
    const ownModulation = num(kf.burnerModulation);
    const gasModulation = partner && partner.modulation !== null ? partner.modulation : ownModulation;
    const gasActive = hybrid && ((partner && partner.burnerActive) || (gasModulation || 0) > 0 || heaterOn);
    const heaterTemp = num(kf.secondaryHeaterTemp);
    const gasSupply = partner && typeof partner.supply === 'number' ? partner.supply : (heaterTemp > 0 ? heaterTemp : null);
    const gasValve = raw('heating.secondaryHeatGenerator.valves.threeWay', 'current');

    const waterFlowing = (v.flow || 0) > 0 || (v.pump || 0) > 0 || running || gasActive;

    const dhwExists = v.dhw !== null || Boolean(kf.dhwStatus);
    const dhwOff = kf.dhwStatus && kf.dhwStatus.value === 'off';
    const hysteresis = num(kf.dhwHysteresisSwitchOn) ?? num(kf.dhwHysteresis);
    const dhwCold = v.dhw !== null && v.dhwTarget !== null && hysteresis !== null && v.dhw <= v.dhwTarget - hysteresis;

    // Compressor speed in U/min, plus the share of the speed range if the device settings know it
    let speed = null;
    let speedShare = null;
    if (kf.compressorSpeed && typeof kf.compressorSpeed.value === 'number') {
        speed = kf.compressorSpeed.value * (kf.compressorSpeed.unit === 'revolutionsPerSecond' ? 60 : 1);
        if (settings.max > settings.min && speed > 0) {
            speedShare = Math.max(0, Math.min(100, Math.round(((speed - settings.min) / (settings.max - settings.min)) * 100)));
        }
    }

    // Thermal power as on the power tile
    let thermalKW = null;
    if (kf.volumetricFlow?.value && typeof calculateSpreizung === 'function') {
        const spread = calculateSpreizung(kf, hasHotWaterBuffer);
        if (spread.isValid) {
            const massFlow = getWaterDensity(spread.supplyTemp) * (kf.volumetricFlow.value / 3600000);
            thermalKW = massFlow * 4180 * spread.spreizung / 1000;
        }
    }
    const electricW = v.power !== null ? v.power * correctionFactor : null;

    // Finned coil (air evaporator): thin fins, the refrigerant tube winding through them from the
    // inlet at the top (y 100) to the outlet at the bottom (y 340), both on the right-hand side
    const finnedCoil = (x, y, w, h, state, moving, reverse) => {
        let fins = '';
        for (let fx = x + 5; fx <= x + w - 5; fx += 5) fins += `M${fx},${y + 5} V${y + h - 5} `;
        // Short straight passes joined by round bends that reach almost to the frame
        const passes = 11;
        const step = 240 / passes;
        const r = (step / 2).toFixed(2);
        const left = x + 14;
        const right = x + w - 14;
        let tube = `M${x + w},100`;
        for (let k = 0; k <= passes; k++) {
            const yk = 100 + k * step;
            const end = k % 2 === 0 ? left : right;
            tube += ` H${end}`;
            if (k < passes) tube += ` A${r},${r} 0 0 ${k % 2 === 0 ? 0 : 1} ${end},${(yk + step).toFixed(1)}`;
        }
        tube += ` H${x + w}`;
        return `
            <rect class="hz-plant__part" x="${x}" y="${y}" width="${w}" height="${h}" rx="5"/>
            <path class="hz-plant__fins" d="${fins}"/>
            ${pipe(tube, state, moving, reverse, true)}`;
    };

    const fanSymbol = (x, y, speedValue, title) => {
        const blade = 'M0,0 C3,-9 12,-14 17,-9 C20,-5 13,1 0,0 Z';
        return `
            <g class="hz-plant__fan${speedValue > 0 ? ' is-running' : ''}">
                <title>${title}</title>
                <circle class="hz-plant__part" cx="${x}" cy="${y}" r="24"/>
                <g transform="translate(${x},${y})">
                    <g class="hz-plant__blades">
                        <path d="${blade}"/><path d="${blade}" transform="rotate(120)"/><path d="${blade}" transform="rotate(240)"/>
                        <circle r="3.5"/>
                    </g>
                </g>
            </g>`;
    };

    // --- Refrigerant circuit ---
    // In operation: hot gas from the compressor over the four-way valve to the condenser, warm liquid to
    // the expansion valve, cold after it through the evaporator, cool suction gas over the valve back.
    // When defrosting the valve crosses over: the evaporator gets the hot gas, the circuit runs the
    // other way round; the compressor itself always takes in suction gas and gives off hot gas.
    const ref = (normal, reversed) => running ? (defrost ? reversed : normal) : '';
    const hasEconomizer = v.economizer !== null || v.valve2 !== null;
    const refrigerant = `
        ${pipe('M368,100 H240', ref('cold', 'warm'), running, defrost)}
        ${pipe('M740,100 H392', ref('warm', 'cold'), running, defrost)}
        ${pipe('M240,340 H446', ref('cool', 'hot'), running, defrost)}
        ${pipe('M474,340 H740', ref('hot', 'cool'), running, defrost)}
        ${pipe('M452,328 V276', running ? 'cool' : '', running)}
        ${pipe('M468,276 V328', running ? 'hot' : '', running)}
        ${hasEconomizer ? `
            ${pipe('M650,100 V138', running && !defrost ? 'warm' : '', running && !defrost)}
            ${pipe('M650,162 V200 H460 V222', running && !defrost ? 'cool' : '', running && !defrost)}
            ${plates(500, 82, 70, 130)}
            ${valveSymbol(650, 150, true)}
            ${spot(535, 50, 'Economizer', amount(v.economizer, '°C'), { align: 'middle', title: 'Economizer, Flüssigkeitstemperatur' })}
            ${spot(666, 142, 'Einspritzung', amount(v.valve2, '%', 0), { title: 'Öffnung Expansionsventil 2 (Einspritzung)' })}
        ` : ''}
        ${valveSymbol(380, 100)}
        ${brine ? plates(200, 80, 40, 280) : finnedCoil(200, 80, 40, 280, ref('cold', 'hot'), running, defrost)}
        ${caption(220, 'Verdampfer')}
        ${plates(740, 80, 40, 280)}
        ${caption(760, 'Verflüssiger')}
        <g class="hz-plant__compressor${running ? ' is-running' : ''}">
            <title>Verdichter ${running ? 'läuft' : 'steht'}</title>
            <circle class="hz-plant__part" cx="460" cy="250" r="28"/>
            <path class="hz-plant__mark" d="M436,236 L487,243 M436,264 L487,257"/>
        </g>
        <g class="hz-plant__switch${defrost ? ' is-on' : ''}">
            <title>4-Wege-Ventil: ${defrost ? 'Abtauen, Heißgas zum Verdampfer' : 'Heizen, Heißgas zum Verflüssiger'}</title>
            <circle class="hz-plant__part" cx="460" cy="340" r="14"/>
            <path class="hz-plant__mark" d="${defrost ? 'M452,329 L472,341 M468,329 L448,341' : 'M452,329 Q452,340 447,340 M468,329 Q468,340 473,340'}"/>
        </g>
        <text class="hz-plant__caption" x="460" y="372" text-anchor="middle">4-Wege-Ventil</text>
        ${defrost ? '<text class="hz-plant__note is-on" x="460" y="390" text-anchor="middle">Abtauen</text>' : ''}

        <text class="hz-plant__caption" x="500" y="236">Verdichter</text>
        ${speed !== null ? spot(500, 236, '', join(amount(speed, 'U/min', 0), speedShare !== null ? amount(speedShare, '%', 0) : null), {
            series: 'compressor_speed',
            title: 'Drehzahl Verdichter' + (speedShare !== null ? ' und Anteil am Drehzahlbereich' : '') }) : ''}
        ${v.oil !== null ? `<text class="hz-plant__label" x="500" y="274"><title>Öltemperatur Verdichter</title>Öl ${fmt(v.oil)} °C</text>` : ''}
        ${spot(420, 232, 'Strom', electricW === null ? null : (electricW < 1000 ? amount(electricW, 'W', 0) : amount(electricW / 1000, 'kW', 2)), {
            align: 'end', series: 'compressor_power', title: 'Elektrische Leistung Verdichter' + (correctionFactor !== 1 ? ', korrigiert' : '') })}
        ${spot(440, 296, 'Sauggas', join(amount(v.suction ?? v.suctionLine, '°C'), amount(v.suctionPressure ?? v.suctionLinePressure, 'bar', 2)), {
            align: 'end', series: v.suction !== null ? 'compressor_inlet_temp' : '', title: 'Sauggas am Verdichtereintritt: Temperatur und Druck' })}
        ${spot(480, 296, 'Heißgas', join(amount(v.hotGas ?? v.hotGasLine, '°C'), amount(v.hotGasPressure, 'bar', 2)), {
            series: v.hotGas !== null ? 'compressor_outlet_temp' : '', title: 'Heißgas am Verdichteraustritt: Temperatur und Druck' })}
        ${v.suction !== null && (v.suctionLine !== null || (v.suctionPressure !== null && v.suctionLinePressure !== null))
            ? spot(330, 372, 'Sauggasleitung', join(amount(v.suctionLine, '°C'), v.suctionPressure !== null ? amount(v.suctionLinePressure, 'bar', 2) : null), { align: 'middle', title: 'Sauggasleitung: Temperatur und Druck' }) : ''}
        ${v.hotGas !== null ? spot(600, 372, 'Heißgasleitung', amount(v.hotGasLine, '°C'), { align: 'middle', title: 'Heißgastemperatur in der Leitung' }) : ''}
        ${kf.evaporatorBaseHeater?.value === true ? `<text class="hz-plant__note is-on" x="220" y="406" text-anchor="middle">Wannenheizung an</text>` : ''}

        ${spot(380, 66, 'Expansion', amount(v.valve1, '%', 0), { align: 'middle', title: 'Öffnung Expansionsventil' })}
        ${spot(730, 66, 'Flüssig', amount(v.liquid ?? v.liquidLine, '°C'), { align: 'end', title: 'Flüssigkeitstemperatur nach dem Verflüssiger' })}
        ${v.liquid !== null ? spot(730, 122, 'Flüssiggas', amount(v.liquidLine, '°C'), { align: 'end', title: 'Flüssiggastemperatur' }) : ''}
        ${spot(254, 140, 'Verdampfung', amount(v.evaporation, '°C'), { title: 'Verdampfungstemperatur (Flüssigkeit im Verdampfer)' })}
        ${spot(254, 232, 'Überhitzung', amount(v.overheat, 'K'), { title: 'Überhitzung am Verdampferaustritt' })}
        ${spot(726, 232, 'Wärme', amount(thermalKW, 'kW', 2), { align: 'end', series: 'thermal_power', title: 'Thermische Leistung, berechnet' })}`;

    // --- Heat source: outdoor air with fans, or brine ---
    const arrow = (y) => `M104,${y} H184 M176,${y - 6} L184,${y} L176,${y + 6}`;

    // Brine: a ground probe (U tube below the ground line), cold brine going down, warmer brine coming up
    let groundTicks = '';
    for (let gx = 30; gx <= 120; gx += 10) groundTicks += `M${gx},304 l-8,10 `;
    const source = brine ? `
        ${zone('Sole')}
        ${pipe('M200,340 H84 V376 A14,14 0 0 1 56,376', brineFlowing ? 'cold' : '', brineFlowing)}
        ${pipe('M56,376 V100 H200', brineFlowing ? 'cool' : '', brineFlowing)}
        <g><title>Erdreich oder Grundwasser</title>
            <path class="hz-plant__ground" d="M18,304 H124 ${groundTicks}"/>
        </g>
        ${pumpSymbol(150, 340, (v.primaryPump || 0) > 0, 'Solepumpe')}
        ${spot(128, 66, 'Sole ein', amount(v.primarySupply, '°C'), { align: 'middle', series: 'hp_primary_circuit_supply_temp', title: 'Eintrittstemperatur Primärkreis (Sole)' })}
        ${spot(150, 296, 'Sole aus', amount(v.primaryReturn, '°C'), { align: 'middle', series: 'primary_return_temp', title: 'Austrittstemperatur Primärkreis (Sole)' })}
        ${spot(150, 368, 'Pumpe', amount(v.primaryPump, '%', 0), { align: 'middle', title: 'Drehzahl Primärkreispumpe' })}
        ${spot(84, 196, 'Außen', amount(v.outside, '°C'), { series: 'outside_temp', title: 'Außentemperatur' })}
    ` : `
        ${zone('Außenluft')}
        ${headline(v.outside, 'outside_temp', 'Außentemperatur')}
        ${v.fan1 !== null ? fanSymbol(64, 170, v.fan1, 'Lüfter 1') : ''}
        ${v.fan2 !== null ? fanSymbol(64, 292, v.fan2, 'Lüfter 2') : ''}
        ${spot(64, 214, 'Lüfter 1', amount(v.fan1, '%', 0), { align: 'middle', series: 'fan_0_speed', title: 'Drehzahl Lüfter 1' })}
        ${spot(64, 336, 'Lüfter 2', amount(v.fan2, '%', 0), { align: 'middle', series: 'fan_1_speed', title: 'Drehzahl Lüfter 2' })}
        <path class="hz-plant__air${(v.fan1 || 0) > 0 || (v.fan2 || 0) > 0 ? ' is-running' : ''}" d="${arrow(170)} ${arrow(292)}"/>
        ${spot(144, 223, 'Lufteintritt', amount(v.primarySupply, '°C'), { align: 'middle', series: 'hp_primary_circuit_supply_temp', title: 'Temperatur der Luft am Verdampfer' })}`;

    // --- Water side: supply (over the gas boiler of a hybrid or the heater) to buffer and hot water store,
    // return over the pump. A hybrid needs room for the boiler: everything right of it moves by wx.
    const wx = hybrid ? 190 : 0;
    const bufferX = 906 + wx;
    const dhwX = 994 + wx;
    const pumpOn = (v.pump || 0) > 0 || (v.flow || 0) > 0;
    // Water from the condenser; with the compressor off it is only as warm as the return
    const hpOut = !waterFlowing ? '' : (running ? (defrost ? 'warm' : 'hot') : (hybrid ? 'warm' : 'hot'));
    // Gas boiler in series after the condenser, switched in by the three-way valve, otherwise bypassed
    const gasThrough = hybrid && gasActive;
    const supply = gasThrough ? 'hot' : hpOut;
    const back = waterFlowing ? 'warm' : '';
    const toBuffer = waterFlowing && !dhwCharging;
    const toDhw = waterFlowing && dhwCharging;
    const hasBuffer = v.buffer !== null;
    // Volume of the buffer: as configured in this device, else in the boiler of a hybrid
    const ownBufferSize = raw('heating.configuration.bufferCylinderSize', 'value');
    const bufferSize = ownBufferSize > 0 ? ownBufferSize : (partner && partner.bufferSize > 0 ? partner.bufferSize : null);
    const dhwNote = dhwCharging ? 'lädt' : (dhwOff ? 'aus' : (dhwCold ? 'kalt' : ''));

    const gasState = gasActive
        ? (gasModulation !== null && gasModulation > 0 ? amount(gasModulation, '%', 0) : 'an')
        : (heater && heater.label ? heater.label : 'aus');
    const gasTitle = 'Gas-Brennwertgerät ' + (gasActive ? 'heizt' : 'aus') + (partner ? '. Gerät öffnen' : '');
    const gasBlock = `
        <g class="hz-plant__gas${gasActive ? ' is-on' : ''}">
            <title>${gasTitle}</title>
            <rect class="hz-plant__part" x="850" y="150" width="100" height="112" rx="8"/>
            <path class="hz-plant__plates" d="M866,172 H934 M866,182 H934 M866,192 H934"/>
            ${flame(886, 232, 0.8)}${flame(900, 228)}${flame(914, 232, 0.8)}
        </g>
        ${caption(908, 'Gas-Brennwertgerät', 138, 'start')}`;
    // Without gas: Zusatzheizung and heating rod as boxes on the supply. Alone each shows its state;
    // next to a Zusatzheizung the rod appears only while it heats, both boxes then move apart.
    const rodShown = rodKnown && (!heaterKnown || rodOn);
    const both = heaterKnown && rodShown;
    const heaterBox = (x, name, on, labelY, labelX = x + 16, title = `${name} ${on ? 'an' : 'aus'}`) => `
        <g class="hz-plant__heater${on ? ' is-on' : ''}">
            <title>${title}</title>
            <rect class="hz-plant__part" x="${x}" y="90" width="32" height="20" rx="3"/>
            <path class="hz-plant__mark" d="M${x + 4},100 L${x + 8},94 L${x + 13},106 L${x + 18},94 L${x + 23},106 L${x + 28},100"/>
        </g>
        <text class="hz-plant__note${on ? ' is-on' : ''}" x="${labelX}" y="${labelY}" text-anchor="middle">${name}${on ? ' an' : ''}</text>`;
    const heaterParts = (heaterKnown ? heaterBox(both ? 808 : 834, 'Zusatzheizung', heaterOn, 128) : '') +
        (rodShown ? (both ? heaterBox(856, 'Heizstab', rodOn, 146, 864, rodTitle) : heaterBox(834, 'Heizstab', rodOn, 128, 850, rodTitle)) : '');

    const hybridParts = hybrid ? `
        ${pipe('M780,100 H798', hpOut, waterFlowing)}
        ${pipe('M822,100 H900', gasThrough ? '' : hpOut, waterFlowing && !gasThrough)}
        ${pipe('M810,112 V206 H850', gasThrough ? hpOut : '', gasThrough)}
        ${pipe('M900,150 V100', gasThrough ? 'hot' : '', gasThrough)}
        ${pipe(`M900,100 H${bufferX}`, supply, waterFlowing)}
        <g class="hz-plant__switch${gasThrough ? ' is-on' : ''}">
            <title>3-Wege-Umschaltventil: ${gasThrough ? 'Heizwasser durch das Gas-Brennwertgerät' : 'Gas-Brennwertgerät umgangen'}${typeof gasValve === 'number' ? ` (Stellung ${fmt(gasValve, 0)} %)` : ''}</title>
            <path class="hz-plant__part" d="M798,92 L798,108 L810,100 Z M822,92 L822,108 L810,100 Z M802,112 L818,112 L810,100 Z"/>
        </g>
        ${partner ? `<a class="hz-plant__link" href="${partner.href}">${gasBlock}</a>` : gasBlock}
        ${spot(962, 170, 'Kessel', amount(gasSupply, '°C'), { title: 'Vorlauftemperatur Gas-Brennwertgerät' })}
        ${spot(962, 218, 'Brenner', gasState, { title: 'Brenner' + (gasModulation !== null ? ', Modulation' : '') })}
        ${rodOn ? `
            <g class="hz-plant__heater is-on">
                <title>Heizstab an</title>
                <rect class="hz-plant__part" x="990" y="90" width="32" height="20" rx="3"/>
                <path class="hz-plant__mark" d="M994,100 L998,94 L1003,106 L1008,94 L1013,106 L1018,100"/>
            </g>
            <text class="hz-plant__note is-on" x="1006" y="82" text-anchor="middle">Heizstab an</text>` : ''}
    ` : `
        ${pipe(`M780,100 H${bufferX}`, supply, waterFlowing)}
        ${heaterParts}`;

    const water = `
        ${hybridParts}
        ${pipe(`M${bufferX},100 V160`, toBuffer ? supply : '', toBuffer)}
        ${dhwExists ? pipe(`M${bufferX},100 H${dhwX} V160`, toDhw ? supply : '', toDhw) : ''}
        ${pipe(`M${bufferX},290 V340`, toBuffer ? back : '', toBuffer)}
        ${dhwExists ? pipe(`M${dhwX},290 V340 H${bufferX}`, toDhw ? back : '', toDhw) : ''}
        ${pipe(`M${bufferX},340 H780`, back, waterFlowing)}
        ${pumpSymbol(850, 340, pumpOn, 'Interne Pumpe')}
        ${hasBuffer
            ? tank(bufferX, 'Puffer', v.buffer, 'buffer_temp', toBuffer ? 'on' : '', '', bufferSize)
            : tank(bufferX, 'Heizkreis', v.circuitSupply, 'heating_circuit_0_supply_temp', toBuffer ? 'on' : '', '')}
        ${dhwExists ? tank(dhwX, 'Warmwasser', v.dhw, 'dhw_temp', dhwCharging ? 'on' : '', dhwNote) : ''}
        ${spot(790, 66, 'Vorlauf', amount(v.secondarySupply, '°C'), { series: 'hp_secondary_circuit_supply_temp', title: 'Vorlauftemperatur Sekundärkreis' })}
        ${hasBuffer ? spot(950 + wx, 66, 'Heizkreis', amount(v.circuitSupply, '°C'), { align: 'middle', series: 'heating_circuit_0_supply_temp', title: 'Vorlauftemperatur Heizkreis 1' }) : ''}
        ${!hasBuffer && v.commonSupply !== null ? spot(950 + wx, 66, 'Gemeinsam', amount(v.commonSupply, '°C'), { align: 'middle', series: 'boiler_temp', title: 'Gemeinsame Vorlauftemperatur hinter dem Heizstab' }) : ''}
        ${spot(800, 296, 'Rücklauf', amount(v.returnTemp, '°C'), { series: 'return_temp', title: 'Rücklauftemperatur' })}
        ${spot(850, 372, 'Pumpe', amount(v.pump, '%', 0), { align: 'middle', series: 'internal_pump_current', title: 'Drehzahl interne Pumpe' })}
        ${spot(938 + wx, 372, 'Durchfluss', amount(v.flow, 'l/h', 0), { align: 'middle', series: 'volumetric_flow', title: 'Volumenstrom' })}
        ${spot(1016 + wx, 372, 'Druck', amount(v.pressure, 'bar'), { align: 'middle', series: 'pressure_supply', title: 'Anlagendruck' })}`;

    const label = 'Anlagenschema, ' + PLANT_SCHEMAS[schema] + ': Verdichter ' + (running ? (defrost ? 'taut ab' : 'läuft') : 'steht') +
        (hybrid ? ', Gas-Brennwertgerät ' + (gasActive ? 'heizt' : 'aus') : '') +
        (dhwCharging ? ', Warmwasser wird erwärmt' : '');

    return frame(1040 + wx, label, source + refrigerant + water, [
        key('hot', 'Heißgas, Vorlauf'),
        key('warm', 'Flüssigkeit, Rücklauf'),
        key('cold', brine ? 'Verdampfung, Sole aus' : 'Verdampfung'),
        key('cool', brine ? 'Sauggas, Sole ein' : 'Sauggas'),
        key('', 'Kein Durchfluss'),
    ], (running ? ' is-running' : '') + (hybrid ? ' hz-plant--wide' : ''));
}

// Gas condensing boiler: burner under the heat exchanger, boiler pump, hydraulic separator if there
// is one, heating circuit and hot water store
function renderGasBoilerVisual(kf) {
    const { amount, num, spot, pipe, caption, pumpSymbol, flame, tank, zone, key, frame } = plantKit();
    const raw = (feature, property) => typeof rawFeatureProperty === 'function' ? rawFeatureProperty(feature, property) : null;

    const modulation = num(kf.burnerModulation);
    const burnerOn = raw('heating.burners.0', 'active') === true || (modulation || 0) > 0;
    const pumpStatus = raw('heating.boiler.pumps.internal', 'status');
    const pumpOn = pumpStatus === 'on' || (num(kf.pumpInternal) || 0) > 0 || burnerOn;
    const dhwCharging = typeof isDhwCharging === 'function' && isDhwCharging(kf);
    const starts = raw('heating.burners.0.statistics', 'starts');
    const hours = raw('heating.burners.0.statistics', 'hours');
    const separator = raw('heating.sensors.temperature.hydraulicSeparator', 'value');
    const v = {
        outside: num(kf.outsideTemp),
        boiler: num(kf.boilerTemp),
        circuitSupply: num(kf.supplyTemp),
        returnTemp: num(kf.returnTemp),
        pressure: num(kf.pressure),
        dhw: num(kf.dhwTemp),
    };
    const dhwExists = v.dhw !== null;
    const hasSeparator = typeof separator === 'number';

    const supply = burnerOn ? 'hot' : (pumpOn ? 'warm' : '');
    const back = pumpOn ? 'warm' : '';
    const toCircuit = pumpOn && !dhwCharging;
    const toDhw = pumpOn && dhwCharging;
    const circuitX = 640;
    const dhwX = 728;

    // Heat exchanger: the water rises from the return (bottom right) in passes to the supply (top right)
    let exchanger = 'M308,340 H262 V244';
    for (let k = 0; k <= 5; k++) {
        const y = 244 - k * 24;
        const end = k % 2 === 0 ? 74 : 262;
        exchanger += ` H${end}`;
        if (k < 5) exchanger += ` A12,12 0 0 ${k % 2 === 0 ? 1 : 0} ${end},${y - 24}`;
    }
    exchanger += ' V100 H308';

    const burnerText = burnerOn ? (modulation !== null ? amount(modulation, '%', 0) : 'an') : 'aus';
    const whole = (value) => Math.round(value).toLocaleString('de-DE');
    const statistics = [
        typeof starts === 'number' ? whole(starts) + ' Starts' : null,
        typeof hours === 'number' ? whole(hours) + ' h' : null,
    ].filter(Boolean).join(' · ');

    const boiler = `
        ${zone('Gas-Brennwertgerät', 8, 300)}
        ${pipe(exchanger, pumpOn ? supply : '', pumpOn, false, true)}
        <g class="hz-plant__burner${burnerOn ? ' is-on' : ''}">
            <title>Brenner ${burnerOn ? 'an' : 'aus'}</title>
            ${[110, 140, 170, 200, 230].map(x => flame(x, 284, 0.9)).join('')}
            <rect class="hz-plant__part" x="92" y="300" width="156" height="8" rx="3"/>
        </g>
        ${spot(26, 336, 'Brenner', burnerText, { series: 'burner_modulation', title: 'Brenner' + (modulation !== null ? ', Modulation' : '') })}
        ${statistics ? `<text class="hz-plant__label" x="26" y="384"><title>Brennerstarts und Betriebsstunden</title>${statistics}</text>` : ''}`;

    const right = hasSeparator ? 480 : 308;
    const water = `
        ${hasSeparator ? `
            ${pipe('M308,100 H452', supply, pumpOn)}
            ${pipe('M452,340 H308', back, pumpOn)}
            <g><title>Hydraulische Weiche</title>
                <rect class="hz-plant__part" x="452" y="84" width="28" height="272" rx="6"/>
            </g>
            ${spot(492, 210, 'Weiche', amount(separator, '°C'), { title: 'Temperatur hydraulische Weiche' })}
            ${caption(466, 'Hydraulische Weiche')}
        ` : ''}
        ${pipe(`M${right},100 H${circuitX} V160`, toCircuit ? supply : '', toCircuit)}
        ${dhwExists ? pipe(`M${circuitX},100 H${dhwX} V160`, toDhw ? supply : '', toDhw) : ''}
        ${pipe(`M${circuitX},290 V340 H${right}`, toCircuit ? back : '', toCircuit)}
        ${dhwExists ? pipe(`M${dhwX},290 V340 H${circuitX}`, toDhw ? back : '', toDhw) : ''}
        ${pumpSymbol(360, 340, pumpOn, 'Kesselpumpe ' + (pumpOn ? 'an' : 'aus'))}
        ${spot(360, 372, 'Pumpe', pumpOn ? 'an' : 'aus', { align: 'middle', title: 'Kesselpumpe' })}
        ${tank(circuitX, 'Heizkreis', v.circuitSupply, 'heating_circuit_0_supply_temp', toCircuit && burnerOn ? 'on' : '', '')}
        ${dhwExists ? tank(dhwX, 'Warmwasser', v.dhw, 'dhw_temp', dhwCharging ? 'on' : '', dhwCharging ? 'lädt' : '') : ''}
        ${spot(320, 66, 'Kessel', amount(v.boiler, '°C'), { series: 'boiler_temp', title: 'Kesseltemperatur (Vorlauf)' })}
        ${spot(320, 296, 'Rücklauf', amount(v.returnTemp, '°C'), { series: 'return_temp', title: 'Rücklauftemperatur' })}
        ${spot(872, 66, 'Außen', amount(v.outside, '°C'), { align: 'end', series: 'outside_temp', title: 'Außentemperatur' })}
        ${spot(872, 372, 'Druck', amount(v.pressure, 'bar'), { align: 'end', series: 'pressure_supply', title: 'Anlagendruck' })}`;

    const label = 'Anlagenschema, Gas-Brennwertgerät: Brenner ' + (burnerOn ? 'an' : 'aus') +
        (dhwCharging ? ', Warmwasser wird erwärmt' : '');
    return frame(880, label, boiler + water, [
        key('hot', 'Vorlauf, Brenner an'),
        key('warm', 'Rücklauf, Vorlauf ohne Brenner'),
        key('', 'Kein Durchfluss'),
    ], ' hz-plant--narrow' + (burnerOn ? ' is-running' : ''));
}

// A value in the diagram opens its series in the history chart, like the small curves do
function openPlantSeries(column) {
    if (typeof focusTemperatureSeries !== 'function') return;
    focusTemperatureSeries(column);
    const history = document.getElementById('verlauf');
    if (history) history.scrollIntoView({ block: 'start' });
}

// Draws the diagram again in place, e.g. once the values of the gas boiler of a hybrid have arrived
function refreshPlantDiagram() {
    const card = document.querySelector('.hz-diagramcard');
    if (!card || !window.currentDeviceInfo || !window.currentKeyFeatures || typeof renderPlantDiagram !== 'function') return;
    const html = renderPlantDiagram(window.currentDeviceInfo, window.currentKeyFeatures);
    if (html) card.outerHTML = html;
}

document.addEventListener('click', (event) => {
    const value = event.target.closest && event.target.closest('.hz-plant [data-series]');
    if (value) openPlantSeries(value.dataset.series);
});

document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const value = event.target.closest && event.target.closest('.hz-plant [data-series]');
    if (!value) return;
    event.preventDefault();
    openPlantSeries(value.dataset.series);
});
