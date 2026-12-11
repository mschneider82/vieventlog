// Plant diagram of a heat pump: heat source, refrigerant circuit and water side with the current values.
// Drawn as SVG; all colours come from the theme tokens (vc-heating.css, .hz-plant), so it suits
// both themes. Shown by renderPlantDiagram (dashboard-render-heating.js).

// Water density by temperature (kg/m³), used for the thermal power from the volume flow.
// Linear approximation ρ(T) ≈ 1000 - 0.3 × T. Deliberately kept: it has always been the one in effect
// (an exact DIN table in dashboard-core.js was overridden by it and has been removed).
function getWaterDensity(tempC) {
    return 1000 - 0.3 * tempC;
}

function renderRefrigerantCircuitVisual(kf) {
    // A heat pump only
    if (kf.compressorActive == null && kf.compressorSpeed == null && kf.compressorInletTemp == null) return '';

    const num = (feature) => feature && typeof feature.value === 'number' ? feature.value : null;
    const raw = (feature, property) => typeof rawFeatureProperty === 'function' ? rawFeatureProperty(feature, property) : null;

    // Device settings: buffer present, brine instead of outdoor air, speed range, power correction
    const deviceInfo = window.currentDeviceInfo;
    const deviceKey = deviceInfo ? deviceInfo.installationId + '_' + deviceInfo.deviceId : null;
    const settings = (deviceKey && window.deviceSettingsCache && window.deviceSettingsCache[deviceKey]) || {};
    const hasHotWaterBuffer = settings.hasHotWaterBuffer != null ? settings.hasHotWaterBuffer : true;
    const correctionFactor = settings.powerCorrectionFactor || 1.0;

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
        returnTemp: num(kf.returnTemp),
        flow: num(kf.volumetricFlow),
        pressure: num(kf.pressure),
        pump: num(kf.pumpInternal),
        buffer: num(kf.bufferTemp) ?? num(kf.bufferTempTop),
        dhw: num(kf.dhwTemp),
        dhwTarget: num(kf.dhwTarget),
    };

    // The brine layout as before only on request (device setting) and with a brine return sensor
    const brine = Boolean(settings.useOtherRefrigerantPic) && v.primaryReturn !== null;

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
    const waterFlowing = (v.flow || 0) > 0 || (v.pump || 0) > 0 || running;
    const brineFlowing = (v.primaryPump || 0) > 0 || running;

    const heaterKnown = Boolean(kf.secondaryHeater || kf.secondaryHeaterState || kf.secondaryHeatGeneratorStatus);
    const heaterOn = heaterKnown && (typeof secondaryHeaterState === 'function' && kf.secondaryHeater
        ? secondaryHeaterState(kf).isActive
        : ['on', 'heating', true].includes(kf.secondaryHeaterState?.value) || kf.secondaryHeatGeneratorStatus?.value === 'on');
    const heaterName = raw('heating.secondaryHeatGenerator', 'connectionType') === 'external' ? 'Zusatzheizung' : 'Heizstab';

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

    // --- Drawing helpers ---
    const fmt = (value, digits = 1) => typeof formatNum === 'function'
        ? formatNum(value, digits)
        : value.toFixed(digits).replace('.', ',');
    const unit = (text) => text ? `<tspan class="hz-plant__unit"> ${text}</tspan>` : '';
    const amount = (value, unitText, digits = 1) => value === null ? null : fmt(value, digits) + unit(unitText);
    const join = (...parts) => {
        const shown = parts.filter(part => part !== null);
        return shown.length ? shown.join('<tspan class="hz-plant__unit"> · </tspan>') : null;
    };
    const chartField = (series) => series && typeof CHART_FIELDS !== 'undefined' && CHART_FIELDS[series] ? series : '';

    // A value with its label. align: start | middle | end. With a recorded series it opens the history.
    const spot = (x, y, label, value, opts = {}) => {
        if (value === null) return '';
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
    const caption = (x, text) => `<text class="hz-plant__caption" x="${x}" y="388" text-anchor="middle">${text}</text>`;

    // Plate heat exchanger (condenser, economizer, brine evaporator): plates in a herringbone pattern
    const plates = (x, y, w, h) => {
        let d = '';
        for (let py = y + 10; py <= y + h - 10; py += 9) d += `M${x + 6},${py} L${x + w / 2},${py + 5} L${x + w - 6},${py} `;
        return `
            <rect class="hz-plant__part" x="${x}" y="${y}" width="${w}" height="${h}" rx="5"/>
            <path class="hz-plant__plates" d="${d}"/>`;
    };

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

    const tank = (x, label, temp, series, state, extraTitle) => `
        <g class="hz-plant__tank${state === 'on' ? ' is-on' : ''}">
            <rect class="hz-plant__tankbody" x="${x - 38}" y="160" width="76" height="130" rx="14"/>
            <text class="hz-plant__label" x="${x}" y="188" text-anchor="middle">${label}</text>
            ${temp !== null ? spotTankTemp(x, temp, series, label) : ''}
            ${extraTitle ? `<text class="hz-plant__note${state === 'on' ? ' is-on' : ''}" x="${x}" y="266" text-anchor="middle">${extraTitle}</text>` : ''}
        </g>`;
    const spotTankTemp = (x, temp, series, label) => {
        const field = chartField(series);
        const title = label + ' ' + fmt(temp) + ' °C' + (field ? '. Verlauf öffnen' : '');
        return `<g class="hz-plant__value${field ? ' is-link' : ''}" text-anchor="middle"${field ? ` data-series="${field}" tabindex="0" role="link" aria-label="${title}"` : ''}>
                <title>${title}</title>
                <text class="hz-plant__num hz-plant__num--tank" x="${x}" y="224">${fmt(temp)}${unit('°C')}</text>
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
    // A field of its own for the heat source, headed by its name; outdoor air leads with the outside temperature
    const headline = (value, series, title) => {
        if (value === null) return '';
        const field = chartField(series);
        const text = title + (field ? '. Verlauf öffnen' : '');
        return `
            <g class="hz-plant__value${field ? ' is-link' : ''}"${field ? ` data-series="${field}" tabindex="0" role="link" aria-label="${text}"` : ''}>
                <title>${text}</title>
                <text class="hz-plant__num hz-plant__num--big" x="26" y="88">${fmt(value)}${unit('°C')}</text>
            </g>`;
    };
    const zone = (name) => `
        <rect class="hz-plant__zone" x="8" y="32" width="178" height="366" rx="12"/>
        <text class="hz-plant__caption" x="26" y="58">${name}</text>`;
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

    // --- Water side: supply over the heater to buffer and hot water store, return over the pump ---
    const supply = waterFlowing ? (defrost ? 'warm' : 'hot') : '';
    const back = waterFlowing ? 'warm' : '';
    const toBuffer = waterFlowing && !dhwCharging;
    const toDhw = waterFlowing && dhwCharging;
    const hasBuffer = v.buffer !== null;
    const dhwNote = dhwCharging ? 'lädt' : (dhwOff ? 'aus' : (dhwCold ? 'kalt' : ''));
    const water = `
        ${pipe('M780,100 H906', supply, waterFlowing)}
        ${pipe('M906,100 V160', toBuffer ? supply : '', toBuffer)}
        ${dhwExists ? pipe('M906,100 H994 V160', toDhw ? supply : '', toDhw) : ''}
        ${pipe('M906,290 V340', toBuffer ? back : '', toBuffer)}
        ${dhwExists ? pipe('M994,290 V340 H906', toDhw ? back : '', toDhw) : ''}
        ${pipe('M906,340 H780', back, waterFlowing)}
        ${heaterKnown ? `
            <g class="hz-plant__heater${heaterOn ? ' is-on' : ''}">
                <title>${heaterName} ${heaterOn ? 'an' : 'aus'}</title>
                <rect class="hz-plant__part" x="834" y="90" width="32" height="20" rx="3"/>
                <path class="hz-plant__mark" d="M838,100 L842,94 L847,106 L852,94 L857,106 L862,100"/>
            </g>
            <text class="hz-plant__note${heaterOn ? ' is-on' : ''}" x="850" y="128" text-anchor="middle">${heaterName}${heaterOn ? ' an' : ''}</text>
        ` : ''}
        ${pumpSymbol(850, 340, (v.pump || 0) > 0 || (v.flow || 0) > 0, 'Interne Pumpe')}
        ${hasBuffer
            ? tank(906, 'Puffer', v.buffer, 'buffer_temp', toBuffer ? 'on' : '', '')
            : tank(906, 'Heizkreis', v.circuitSupply, 'heating_circuit_0_supply_temp', toBuffer ? 'on' : '', '')}
        ${dhwExists ? tank(994, 'Warmwasser', v.dhw, 'dhw_temp', dhwCharging ? 'on' : '', dhwNote) : ''}
        ${spot(790, 66, 'Vorlauf', amount(v.secondarySupply, '°C'), { series: 'hp_secondary_circuit_supply_temp', title: 'Vorlauftemperatur Sekundärkreis' })}
        ${hasBuffer ? spot(950, 66, 'Heizkreis', amount(v.circuitSupply, '°C'), { align: 'middle', series: 'heating_circuit_0_supply_temp', title: 'Vorlauftemperatur Heizkreis 1' }) : ''}
        ${spot(800, 296, 'Rücklauf', amount(v.returnTemp, '°C'), { series: 'return_temp', title: 'Rücklauftemperatur' })}
        ${spot(850, 372, 'Pumpe', amount(v.pump, '%', 0), { align: 'middle', series: 'internal_pump_current', title: 'Drehzahl interne Pumpe' })}
        ${spot(938, 372, 'Durchfluss', amount(v.flow, 'l/h', 0), { align: 'middle', series: 'volumetric_flow', title: 'Volumenstrom' })}
        ${spot(1016, 372, 'Druck', amount(v.pressure, 'bar'), { align: 'middle', series: 'pressure_supply', title: 'Anlagendruck' })}`;

    const label = 'Anlagenschema: Verdichter ' + (running ? (defrost ? 'taut ab' : 'läuft') : 'steht') +
        (dhwCharging ? ', Warmwasser wird erwärmt' : '');

    const key = (state, text) => `<span class="hz-plant__key"><span class="hz-plant__swatch${state ? ' is-' + state : ''}"></span>${text}</span>`;
    const legend = `
        <div class="hz-plant__legend">
            ${key('hot', 'Heißgas, Vorlauf')}
            ${key('warm', 'Flüssigkeit, Rücklauf')}
            ${key('cold', brine ? 'Verdampfung, Sole aus' : 'Verdampfung')}
            ${key('cool', brine ? 'Sauggas, Sole ein' : 'Sauggas')}
            ${key('', 'Kein Durchfluss')}
        </div>`;

    return `
        <div class="hz-plant${running ? ' is-running' : ''}">
            <div class="hz-plant__scroll">
                <svg viewBox="0 24 1040 392" role="img" aria-label="${label}">
                    ${source}
                    ${refrigerant}
                    ${water}
                </svg>
            </div>
            ${legend}
        </div>`;
}

// A value in the diagram opens its series in the history chart, like the small curves do
function openPlantSeries(column) {
    if (typeof focusTemperatureSeries !== 'function') return;
    focusTemperatureSeries(column);
    const history = document.getElementById('verlauf');
    if (history) history.scrollIntoView({ block: 'start' });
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
