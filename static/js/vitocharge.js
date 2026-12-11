// ViCockpit energy page (Vitocharge VX3): energy flow, photovoltaics, battery, grid and
// wallbox of one house. The page only shows values, it switches nothing.
// The house comes from the shell (window.ViCockpit); its devices are read from
// /api/vitocharge/devices and their values from /api/features, which the backend caches.
// With ?debug in the URL the page shows the sample data of /api/vitocharge/debug and
// /api/wallbox/debug instead of a house.
(function () {
    'use strict';
    const { h, icon, toast, lampbox } = window.ViCockpit;

    // The shell redirects to the remembered house before it defines its API
    if (!window.ViCockpit) return;

    // Below this power the battery counts as idle: its reading is never exactly zero
    const BATTERY_IDLE_W = 100;
    // Below this power a stream of the energy flow stands still
    const FLOW_MIN_W = 10;
    // A string below this current does not produce
    const STRING_MIN_A = 0.1;
    // Nominal voltage for the phase current, which is computed from the phase power
    const GRID_VOLTAGE = 230;
    const COUNT_NAMES = ['One', 'Two', 'Three', 'Four', 'Five', 'Six'];

    // Factors to the base unit (W, Wh, s) by the unit of the answer. Without a known
    // unit the factor that is passed along applies: what the device usually delivers.
    const POWER_UNITS = { watt: 1, kilowatt: 1000 };
    const ENERGY_UNITS = { wattHour: 1, kilowattHour: 1000 };
    const TIME_UNITS = { second: 1, minute: 60, hour: 3600 };

    // Devices that stand in for the real ones in the debug view
    const DEBUG_STORAGE = { modelId: 'E3_VitoCharge_03', deviceId: 'mock', gatewaySerial: 'mock' };
    const DEBUG_WALLBOX = { modelId: 'E3_HEMS_VCS', deviceId: 'eebus-1', deviceType: 'vehicleChargingStation' };

    // Unknown values are shown as delivered
    const PV_STATES = { production: 'Produktion', ready: 'Bereit', unknown: 'Unbekannt' };
    const BATTERY_STATES = { charge: 'Lädt', discharge: 'Entlädt', standby: 'Standby' };
    const GRID_STATES = { import: 'Netzbezug', feedin: 'Einspeisung', idle: 'Kein Austausch' };
    const WALLBOX_STATES = { charging: 'Lädt', connected: 'Verbunden' };
    const SYSTEM_TYPES = { hybrid: 'Hybrid' };

    const $ = (id) => document.getElementById(id);
    const urlParams = new URLSearchParams(window.location.search);
    const urlInstallationId = urlParams.get('installationId');
    // ?debug (with any value): sample data instead of a house
    const debugMode = urlParams.has('debug');

    let currentInstallationId = null;
    let run = 0;

    // ------------------------------------------------------------------
    // Small helpers
    // ------------------------------------------------------------------

    const isNum = (value) => typeof value === 'number' && isFinite(value);

    // German number with a fixed count of decimals; a rounded zero carries no sign
    function number(value, digits) {
        const rounded = Number(value.toFixed(digits));
        return (rounded === 0 ? 0 : rounded).toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
    }

    // Power in kW
    function kilowatts(watts) {
        return number(watts / 1000, 2);
    }

    // Wh as kWh, from 10 000 kWh on as MWh
    function energyParts(wattHours) {
        return wattHours >= 10000000
            ? { text: number(wattHours / 1000000, 1), unit: 'MWh' }
            : { text: number(wattHours / 1000, 1), unit: 'kWh' };
    }

    function duration(seconds) {
        return Math.floor(seconds / 3600) + ' h ' + Math.floor((seconds % 3600) / 60) + ' min';
    }

    // Label, value and unit. text: the formatted value, or null if it is missing
    function readout(label, text, unit, size, sub) {
        const value = h('div', { class: 'vc-readout__value' + (text === null ? ' is-missing' : '') }, text === null ? '–' : text);
        if (text !== null && unit) value.append(h('span', { class: 'vc-readout__unit', text: unit }));
        return h('div', { class: 'vc-readout' + (size ? ' vc-readout--' + size : '') },
            h('div', { class: 'vc-label', text: label }),
            value,
            sub ? h('div', { class: 'vc-readout__sub', text: sub }) : null);
    }

    function energyReadout(label, wattHours, size) {
        if (!isNum(wattHours)) return readout(label, null, '', size);
        const parts = energyParts(wattHours);
        return readout(label, parts.text, parts.unit, size);
    }

    function kvRow(label, value, unit, title) {
        return h('div', { class: 'vc-kv__row', title: title || null },
            h('dt', { text: label }),
            h('dd', {}, value, unit ? [' ', h('small', { text: unit })] : null));
    }

    function energyRow(label, wattHours) {
        if (!isNum(wattHours)) return kvRow(label, '–');
        const parts = energyParts(wattHours);
        return kvRow(label, parts.text, parts.unit);
    }

    function meter(percent, className) {
        const value = Math.max(0, Math.min(100, percent));
        return h('div', { class: 'vc-meter' + (className ? ' ' + className : '') }, h('span', { style: '--value: ' + value.toFixed(0) + '%' }));
    }

    // State of a part: a dot in the colour of its kind of energy, grey when idle, and a word
    function stateChip(word, flow, title) {
        return h('span', { class: 'vc-chip', title: title || null }, h('span', { class: 'vc-swatch vc-swatch--dot', 'data-color': flow || null }), word);
    }

    // opts: { chip: node, className }
    function card(key, title, iconName, body, opts) {
        const options = opts || {};
        return h('section', { class: 'vc-card' + (options.className ? ' ' + options.className : ''), 'data-card': key },
            h('div', { class: 'vc-card__head' },
                icon(iconName),
                h('h2', { class: 'vc-card__title', text: title }),
                options.chip ? h('div', { class: 'vc-card__actions' }, options.chip) : null),
            body);
    }

    // A part of a card below a hairline, with its own small title
    function block(title, body) {
        return h('div', { class: 'en-block' }, h('h3', { class: 'vc-label', text: title }), body);
    }

    // Table with the quantities as rows and the strings or phases as columns.
    // columns: head cells, rows: [label, unit, cells, title]; a cell that is null is missing
    function matrix(caption, columns, rows) {
        return h('div', { class: 'vc-table-wrap' },
            h('table', { class: 'vc-table en-matrix', 'aria-label': caption },
                h('colgroup', {}, h('col'), columns.map(() => h('col'))),
                h('thead', {}, h('tr', {}, h('th', { scope: 'col' }), columns.map((column) => h('th', { scope: 'col' }, column)))),
                h('tbody', {}, rows.map(([label, unit, cells, title]) => h('tr', { title: title || null },
                    h('th', { scope: 'row' }, label, h('small', { text: unit })),
                    cells.map((cell) => h('td', { class: 'is-num' + (cell === null ? ' is-missing' : ''), text: cell === null ? '–' : cell })))))));
    }

    // ------------------------------------------------------------------
    // Messages
    // ------------------------------------------------------------------

    function showError(message) {
        toast(message, 'error');
    }

    // ------------------------------------------------------------------
    // Reading the values of a device
    // ------------------------------------------------------------------

    // The server sorts the features of a device into groups by their name.
    // For this page they are one list.
    function featureIndex(features) {
        const index = {};
        if (!features) return index;
        [features.temperatures, features.dhw, features.circuits, features.operatingModes, features.other].forEach((group) => {
            Object.keys(group || {}).forEach((name) => {
                if (group[name] && !index[name]) index[name] = group[name];
            });
        });
        return index;
    }

    // One property of a feature as { value, unit }, or null if it is missing. A feature with
    // several properties arrives as an object of { type, value, unit } entries, one with a
    // single property mostly as that value itself: it then answers for every key, unless
    // strict is set. Without a key the property "value" is meant, or the only one there is.
    function read(index, name, key, strict) {
        const feature = index[name];
        if (!feature || feature.value === undefined || feature.value === null) return null;

        const value = feature.value;
        if (typeof value !== 'object' || Array.isArray(value)) {
            return strict ? null : { value, unit: feature.unit || '' };
        }

        let entry = value[key || 'value'];
        if (entry === undefined && !key && Object.keys(value).length === 1) entry = Object.values(value)[0];
        if (entry === undefined || entry === null) return null;
        if (typeof entry !== 'object' || Array.isArray(entry)) return { value: entry, unit: '' };
        return entry.value === undefined || entry.value === null ? null : { value: entry.value, unit: entry.unit || '' };
    }

    function num(index, name, key, strict) {
        const entry = read(index, name, key, strict);
        return entry && isNum(entry.value) ? entry.value : null;
    }

    function str(index, name, key) {
        const entry = read(index, name, key);
        return entry && typeof entry.value === 'string' && entry.value !== '' ? entry.value : null;
    }

    // A number in its base unit (W, Wh, s)
    function scaled(index, name, key, units, fallback, strict) {
        const entry = read(index, name, key, strict);
        return entry && isNum(entry.value) ? entry.value * (units[entry.unit] || fallback) : null;
    }

    // Everything the page shows of the storage system. Power in W, energy in Wh; null: missing
    function storageModel(features) {
        const index = featureIndex(features);
        const watts = (name, key, strict) => scaled(index, name, key, POWER_UNITS, 1, strict);
        const wattHours = (name, key, strict) => scaled(index, name, key, ENERGY_UNITS, 1, strict);

        const serials = read(index, 'device.serial.internalComponents', 'vinList');
        const serialList = serials && Array.isArray(serials.value) ? serials.value : [];

        const model = {
            pvStatus: str(index, 'photovoltaic.status', 'status'),
            // The photovoltaic production is the only power that is delivered in kW
            pvPower: scaled(index, 'photovoltaic.production.current', null, POWER_UNITS, 1000),
            pvToday: wattHours('photovoltaic.production.cumulated', 'currentDay'),
            pvTotal: wattHours('photovoltaic.production.cumulated', 'lifeCycle'),
            pvPeak: num(index, 'photovoltaic.installedPeakPower'),
            strings: COUNT_NAMES.slice(0, 3).map((name, i) => ({
                id: i + 1,
                voltage: num(index, 'photovoltaic.string.voltage', 'string' + name, true),
                current: num(index, 'photovoltaic.string.current', 'string' + name, true),
            })),

            // Negative: energy goes into the battery; positive: it comes out of it
            batteryPower: watts('ess.power'),
            soc: num(index, 'ess.stateOfCharge'),
            capacity: wattHours('ess.battery.usedAverage', 'averageUsableSystemEnergy'),
            reserve: num(index, 'ess.configuration.backupBox'),
            charged: wattHours('ess.transfer.charge.cumulated', 'lifeCycle'),
            discharged: wattHours('ess.transfer.discharge.cumulated', 'lifeCycle'),
            // Only modules with a capacity are installed
            modules: COUNT_NAMES.map((name, i) => ({
                id: i + 1,
                serial: typeof serialList[i] === 'string' ? serialList[i] : '',
                capacity: wattHours('ess.battery.usedAverage', 'usableEnergyModule' + name, true),
            })).filter((module) => isNum(module.capacity) && module.capacity > 0),

            // Positive: drawn from the grid; negative: fed into it
            gridPower: watts('pcc.transfer.power.exchange'),
            gridImport: wattHours('pcc.transfer.consumption.total'),
            gridFeedIn: wattHours('pcc.transfer.feedIn.total'),
            phases: COUNT_NAMES.slice(0, 3).map((name, i) => ({
                label: 'L' + (i + 1),
                current: num(index, 'pcc.ac.active.current', 'phase' + name, true),
                active: watts('pcc.ac.active.power', 'phase' + name, true),
                reactive: watts('pcc.ac.reactive.power', 'phase' + name, true),
            })),

            inverterPower: watts('ess.inverter.ac.power', 'activePower'),
            systemType: str(index, 'ess.configuration.systemType'),
            ambient: num(index, 'ess.sensors.temperature.ambient'),
        };

        // What the house consumes is not measured: it is what photovoltaics, battery and
        // grid deliver together (charging and feed-in count negative). That includes the heat pump
        // and a wallbox; ViCare's "Hausverbrauch" leaves the heat pump out (#307).
        model.housePower = isNum(model.pvPower) && isNum(model.batteryPower) && isNum(model.gridPower)
            ? Math.max(0, model.pvPower + model.batteryPower + model.gridPower)
            : null;
        return model;
    }

    function wallboxModel(features) {
        const index = featureIndex(features);
        const status = str(index, 'vcs.session', 'status');
        // Energy in Wh and duration in s of the current charging session
        const energy = scaled(index, 'vcs.session.charging', 'energy', ENERGY_UNITS, 1000, true);
        const time = scaled(index, 'vcs.session.charging', 'time', TIME_UNITS, 1, true);
        return {
            status,
            energy,
            time,
            // The wallbox reports no power: it is the mean of the session, and only while the car charges
            power: status === 'charging' && time > 0 && energy > 0 ? energy / (time / 3600) : 0,
            name: [str(index, 'device.thirdparty.manufacturer'), str(index, 'device.thirdparty.model')].filter(Boolean).join(' '),
        };
    }

    // charge, discharge or standby; null without a reading
    function batteryState(power) {
        if (!isNum(power)) return null;
        if (power < -BATTERY_IDLE_W) return 'charge';
        if (power > BATTERY_IDLE_W) return 'discharge';
        return 'standby';
    }

    // import, feedin or idle; null without a reading
    function gridState(power) {
        if (!isNum(power)) return null;
        if (power >= FLOW_MIN_W) return 'import';
        if (power <= -FLOW_MIN_W) return 'feedin';
        return 'idle';
    }

    function pvProduces(storage) {
        return storage.pvStatus ? storage.pvStatus === 'production' : isNum(storage.pvPower) && storage.pvPower >= FLOW_MIN_W;
    }

    function pvStateWord(storage) {
        if (storage.pvStatus) return PV_STATES[storage.pvStatus] || storage.pvStatus;
        return isNum(storage.pvPower) ? (pvProduces(storage) ? PV_STATES.production : 'Keine Produktion') : PV_STATES.unknown;
    }

    function wallboxStateWord(wallbox) {
        return WALLBOX_STATES[wallbox.status] || 'Nicht verbunden';
    }

    // ------------------------------------------------------------------
    // Cards
    // ------------------------------------------------------------------

    // A corner of the energy flow: what it is, its power and a line about its state
    function node(key, iconName, label, watts, sub, extra) {
        return h('div', { class: 'en-node', 'data-node': key },
            h('span', { class: 'en-node__label' }, icon(iconName), h('span', { class: 'vc-label', text: label })),
            nodeValue(watts),
            sub ? h('span', { class: 'en-node__sub' }, sub) : null,
            extra);
    }

    function nodeValue(watts) {
        return h('span', { class: 'en-node__value' + (isNum(watts) ? '' : ' is-missing') },
            isNum(watts) ? [kilowatts(watts), h('span', { class: 'en-node__unit', text: 'kW' })] : '–');
    }

    // flow: fwd runs from left to right (on narrow cards from top to bottom), rev the other way
    function link(key, flow, kind, running) {
        return h('div', { class: 'vc-flowlink en-link', 'data-link': key, 'data-flow': flow, 'data-kind': kind, 'data-running': running, 'aria-hidden': 'true' },
            h('span', { class: 'vc-flowlink__head' }));
    }

    function flowCard(storage, wallbox) {
        const battery = batteryState(storage.batteryPower);
        const grid = gridState(storage.gridPower);
        const magnitude = (watts) => (isNum(watts) ? Math.abs(watts) : null);

        const batterySub = [battery ? BATTERY_STATES[battery] : null, isNum(storage.soc) ? h('strong', { text: number(storage.soc, 0) + ' %' }) : null]
            .filter(Boolean)
            .flatMap((part, i) => (i ? [' · ', part] : [part]));

        const charging = wallbox && wallbox.status === 'charging';
        const wallboxPart = wallbox ? h('span', { class: 'en-node__part', 'data-active': charging, title: 'Mittel des Ladevorgangs' },
            icon('en-wallbox'),
            h('span', { text: 'Wallbox · ' + wallboxStateWord(wallbox).toLowerCase() }),
            h('strong', { text: kilowatts(wallbox.power) + ' kW' })) : null;

        const core = h('div', { class: 'en-core' },
            icon('en-inverter'),
            h('span', { class: 'vc-label', text: 'Wechselrichter' }),
            nodeValue(storage.inverterPower),
            h('span', { class: 'en-node__sub', text: 'Wirkleistung' }));

        return card('flow', 'Energiefluss', 'energy', h('div', { class: 'en-flowbox' },
            h('div', { class: 'en-flow' },
                h('div', { class: 'vc-label en-flow__side', 'data-side': 'a', text: 'Erzeugung und Speicher' }),
                h('div', { class: 'vc-label en-flow__side', 'data-side': 'b', text: 'Verbrauch und Netz' }),
                node('pv', 'en-solar', 'Photovoltaik', storage.pvPower,
                    isNum(storage.pvToday) ? ['Heute ', h('strong', { text: number(storage.pvToday / 1000, 1) + ' kWh' })] : pvStateWord(storage)),
                link('pv', 'fwd', 'pv', isNum(storage.pvPower) && storage.pvPower >= FLOW_MIN_W),
                core,
                link('house', 'fwd', 'house', isNum(storage.housePower) && storage.housePower >= FLOW_MIN_W),
                node('house', 'rooms', 'Haus', storage.housePower, isNum(storage.housePower) ? 'Gesamt mit Wärmepumpe, berechnet' : 'Verbrauch nicht bestimmbar', wallboxPart),
                node('battery', 'battery', 'Batterie', magnitude(storage.batteryPower), batterySub.length ? batterySub : null),
                // Two streams can turn around: charging runs from the inverter to the battery,
                // grid import from the grid to the inverter
                link('battery', battery === 'charge' ? 'rev' : 'fwd', battery === 'charge' ? 'charging' : 'discharging', battery === 'charge' || battery === 'discharge'),
                link('grid', grid === 'import' ? 'rev' : 'fwd', 'grid', grid === 'import' || grid === 'feedin'),
                node('grid', 'en-grid', 'Netz', magnitude(storage.gridPower), grid ? GRID_STATES[grid] : null))));
    }

    function pvCard(storage) {
        const produces = pvProduces(storage);
        const share = isNum(storage.pvPower) && isNum(storage.pvPeak) && storage.pvPeak > 0 ? storage.pvPower / 1000 / storage.pvPeak * 100 : null;

        const lead = readout('Leistung', isNum(storage.pvPower) ? kilowatts(storage.pvPower) : null, 'kW', '',
            share === null ? '' : number(share, 0) + ' % der installierten Leistung');
        lead.classList.add('en-lead');
        if (share !== null) lead.lastChild.before(meter(share, 'en-meter--pv'));

        const body = [lead, h('div', { class: 'vc-readouts en-figures' },
            readout('Heute', isNum(storage.pvToday) ? number(storage.pvToday / 1000, 1) : null, 'kWh', 'sm'),
            energyReadout('Gesamt', storage.pvTotal, 'sm'),
            readout('Installiert', isNum(storage.pvPeak) ? number(storage.pvPeak, 1) : null, 'kWp', 'sm'))];

        // The strings appear as soon as one of them carries current
        if (storage.strings.some((string) => string.current > 0)) {
            const value = (reading) => (isNum(reading) ? number(reading, 1) : null);
            body.push(block('Strings', matrix('Spannung und Strom der Strings',
                storage.strings.map((string) => h('span', { class: 'vc-state', title: string.current > STRING_MIN_A ? 'liefert Strom' : 'liefert keinen Strom' },
                    h('span', { class: 'vc-lamp', 'data-state': string.current > STRING_MIN_A ? 'on' : null }),
                    h('span', {}, h('span', { class: 'en-matrix__long', text: 'String ' }), String(string.id)))),
                [
                    ['Spannung', 'V', storage.strings.map((string) => value(string.voltage))],
                    ['Strom', 'A', storage.strings.map((string) => value(string.current))],
                ])));
        }

        return card('pv', 'Photovoltaik', 'en-solar', body, {
            chip: stateChip(pvStateWord(storage), produces ? 'pv' : '', storage.pvStatus ? 'Status: ' + storage.pvStatus : ''),
        });
    }

    function batteryCard(storage) {
        const state = batteryState(storage.batteryPower);
        const reserve = isNum(storage.reserve) && storage.reserve > 0 ? storage.reserve : null;

        const lead = readout('Ladezustand', isNum(storage.soc) ? number(storage.soc, 0) : null, '%', 'xl');
        lead.classList.add('en-lead', 'en-soc');
        if (isNum(storage.soc)) {
            const clamp = (percent) => Math.max(0, Math.min(100, percent)).toFixed(0) + '%';
            lead.append(
                h('div', { class: 'vc-tape', style: '--actual: ' + clamp(storage.soc) + (reserve === null ? '' : '; --target: ' + clamp(reserve)) },
                    h('span', { class: 'vc-tape__fill' }),
                    reserve === null ? null : h('span', { class: 'vc-tape__target', title: 'Notstromreserve ' + number(reserve, 0) + ' %' })),
                h('div', { class: 'vc-tape__scale' }, h('span', { text: '0 %' }), h('span', { text: '100 %' })));
        }

        const powerLabel = state === 'charge' ? 'Ladeleistung' : state === 'discharge' ? 'Entladeleistung' : 'Leistung';
        const rows = [isNum(storage.batteryPower)
            ? kvRow(powerLabel, kilowatts(Math.abs(storage.batteryPower)), 'kW', 'Messwert: ' + number(storage.batteryPower, 0) + ' W (negativ: laden)')
            : kvRow(powerLabel, '–')];
        rows.push(isNum(storage.capacity)
            ? kvRow('Kapazität', number(storage.capacity / 1000, 2), 'kWh · ' + number(storage.capacity, 0) + '\u00a0Wh', 'Nutzbare Kapazität aller Module')
            : kvRow('Kapazität', '–', '', 'Nutzbare Kapazität aller Module'));
        // The reserve is a setting: it carries the colour of its mark on the scale
        const reserveRow = isNum(storage.reserve) ? kvRow('Notstromreserve', number(storage.reserve, 0), '%') : kvRow('Notstromreserve', '–');
        if (reserve !== null) reserveRow.lastChild.classList.add('is-setpoint');
        rows.push(reserveRow);
        rows.push(energyRow('Geladen gesamt', storage.charged), energyRow('Entladen gesamt', storage.discharged));

        return card('battery', 'Batterie', 'battery', [lead, h('dl', { class: 'vc-kv' }, rows)], {
            chip: state ? stateChip(BATTERY_STATES[state], state === 'charge' ? 'charging' : state === 'discharge' ? 'discharging' : '') : null,
        });
    }

    function gridCard(storage) {
        const state = gridState(storage.gridPower);
        const lead = readout(state === 'feedin' ? 'Einspeisung' : state === 'import' ? 'Netzbezug' : 'Austausch mit dem Netz',
            isNum(storage.gridPower) ? kilowatts(Math.abs(storage.gridPower)) : null, 'kW');
        lead.classList.add('en-lead');

        const body = [lead, h('div', { class: 'vc-readouts en-figures' },
            energyReadout('Bezug gesamt', storage.gridImport, 'sm'),
            energyReadout('Einspeisung gesamt', storage.gridFeedIn, 'sm'))];

        // The phases appear as soon as one of them carries current or power
        if (storage.phases.some((phase) => (isNum(phase.current) && phase.current !== 0) || (isNum(phase.active) && phase.active !== 0))) {
            const value = (reading, digits) => (isNum(reading) ? number(reading, digits) : null);
            // The API delivers the active current only: the current shown is the apparent power by the nominal voltage
            const current = (phase) => (isNum(phase.active) || isNum(phase.reactive)
                ? Math.hypot(phase.active || 0, phase.reactive || 0) / GRID_VOLTAGE
                : null);
            body.push(block('Phasen am Netzanschluss', matrix('Strom und Leistung der Phasen',
                storage.phases.map((phase) => phase.label),
                [
                    ['Strom', 'A', storage.phases.map((phase) => value(current(phase), 2)), 'Berechnet aus Wirk- und Blindleistung bei ' + GRID_VOLTAGE + ' V'],
                    ['Wirkleistung', 'W', storage.phases.map((phase) => value(phase.active, 0)), 'Negativ: Einspeisung'],
                    ['Blindleistung', 'W', storage.phases.map((phase) => value(phase.reactive, 0))],
                ])));
        }

        return card('grid', 'Netz', 'en-grid', body, {
            chip: state ? stateChip(GRID_STATES[state], state === 'idle' ? '' : 'grid') : null,
        });
    }

    function wallboxCard(wallbox) {
        const charging = wallbox.status === 'charging';
        const lead = readout('Ladeleistung', kilowatts(wallbox.power), 'kW', '', charging ? 'Mittel des laufenden Ladevorgangs' : 'Es wird nicht geladen');
        lead.classList.add('en-lead');

        return card('wallbox', 'Wallbox', 'en-wallbox', [lead, h('dl', { class: 'vc-kv' },
            isNum(wallbox.energy) ? kvRow('Energie des Ladevorgangs', number(wallbox.energy / 1000, 2), 'kWh') : kvRow('Energie des Ladevorgangs', '–'),
            kvRow('Dauer des Ladevorgangs', isNum(wallbox.time) ? duration(wallbox.time) : '–'),
            kvRow('Modell', wallbox.name || '–'))], {
            chip: stateChip(wallboxStateWord(wallbox), charging ? 'charging' : '', wallbox.status ? 'Status: ' + wallbox.status : ''),
        });
    }

    function modulesCard(storage) {
        if (!storage.modules.length) return null;
        return card('modules', 'Batteriemodule', 'battery', h('div', { class: 'vc-rows' }, storage.modules.map((module) =>
            h('div', { class: 'vc-row en-module' },
                h('span', { class: 'vc-row__main' },
                    h('span', { class: 'vc-row__title', text: 'Modul ' + module.id }),
                    h('span', { class: 'vc-row__sub', title: 'Seriennummer', text: module.serial || 'Seriennummer unbekannt' })),
                h('span', { class: 'vc-row__value', title: 'Nutzbare Kapazität' },
                    number(module.capacity / 1000, 2), ' ', h('small', { text: 'kWh · ' + number(module.capacity, 0) + '\u00a0Wh' }))))),
        { chip: h('span', { class: 'vc-chip', text: String(storage.modules.length), title: 'Anzahl' }) });
    }

    function deviceCard(storage, device, wallboxDevice) {
        const mono = (text) => h('span', { class: 'vc-mono', text });
        const rows = [];
        if (device) {
            rows.push(kvRow('Produkt', ['Wechselrichter ', mono(device.modelId || '–')]));
            rows.push(kvRow('Systemtyp', storage.systemType ? (SYSTEM_TYPES[storage.systemType] || storage.systemType) : '–'));
            rows.push(kvRow('Gateway', device.gatewaySerial ? mono(device.gatewaySerial) : '–'));
            rows.push(kvRow('Geräte-ID', mono(device.deviceId || '–')));
            if (isNum(storage.ambient)) rows.push(kvRow('Umgebungstemperatur', number(storage.ambient, 1), '°C'));
        }
        if (wallboxDevice) {
            if (device) rows.push(h('div', { class: 'vc-kv__group vc-label', text: 'Wallbox' }));
            rows.push(kvRow('Modell', mono(wallboxDevice.modelId || '–')));
            if (wallboxDevice.gatewaySerial && !(device && device.gatewaySerial === wallboxDevice.gatewaySerial)) {
                rows.push(kvRow('Gateway', mono(wallboxDevice.gatewaySerial)));
            }
            rows.push(kvRow('Geräte-ID', mono(wallboxDevice.deviceId || '–')));
        }
        return card('device', device ? 'Gerät' : 'Wallbox-Gerät', 'gateway', h('dl', { class: 'vc-kv' }, rows));
    }

    // ------------------------------------------------------------------
    // Page parts
    // ------------------------------------------------------------------

    function renderLamps(storage, wallbox) {
        const lamps = [];
        const join = (...parts) => parts.filter(Boolean).join(' · ');

        if (storage) {
            // While the sun delivers, the power says more than the word for it
            const produces = pvProduces(storage);
            if (storage.pvStatus || isNum(storage.pvPower)) {
                lamps.push({ label: 'Photovoltaik', state: produces ? 'on' : 'off',
                    value: produces && isNum(storage.pvPower) ? kilowatts(storage.pvPower) + ' kW' : pvStateWord(storage) });
            }

            const battery = batteryState(storage.batteryPower);
            if (battery || isNum(storage.soc)) {
                lamps.push({ label: 'Batterie', state: battery === 'charge' || battery === 'discharge' ? 'on' : 'off',
                    value: join(battery ? BATTERY_STATES[battery] : '', isNum(storage.soc) ? number(storage.soc, 0) + ' %' : '') });
            }

            // The label names the direction, so that the value stays short
            const grid = gridState(storage.gridPower);
            if (grid) {
                lamps.push({ label: grid === 'idle' ? 'Netz' : GRID_STATES[grid], state: grid === 'idle' ? 'off' : 'on',
                    value: grid === 'idle' ? GRID_STATES.idle : kilowatts(Math.abs(storage.gridPower)) + ' kW' });
            }

            if (isNum(storage.housePower)) {
                lamps.push({ label: 'Verbrauch gesamt', state: storage.housePower >= FLOW_MIN_W ? 'on' : 'off', value: kilowatts(storage.housePower) + ' kW',
                    title: 'Verbrauch gesamt: ' + kilowatts(storage.housePower) + ' kW. Haus mit Wärmepumpe und Wallbox, aus Photovoltaik, Batterie und Netz berechnet. ViCare zeigt als Hausverbrauch den Wert ohne Wärmepumpe.' });
            }
        }

        if (wallbox) {
            const charging = wallbox.status === 'charging';
            lamps.push({ label: 'Wallbox', state: charging ? 'on' : 'off',
                value: join(wallboxStateWord(wallbox), charging ? kilowatts(wallbox.power) + ' kW' : '') });
        }

        const box = $('enLamps');
        box.textContent = '';
        box.hidden = !lamps.length;
        lamps.forEach((lamp) => box.append(lampbox(lamp)));
    }

    function notice(text, tone) {
        return h('div', { class: 'vc-alert en-full', 'data-tone': tone || null }, icon(tone ? 'alert' : 'info'), h('span', { text }));
    }

    // features, deviceInfo: the storage system, or null if the house only has a wallbox.
    // notices: lines above the cards
    function renderVitocharge(features, deviceInfo, wallboxFeatures, wallboxDevice, notices) {
        const storage = features ? storageModel(features) : null;
        const wallbox = wallboxFeatures ? wallboxModel(wallboxFeatures) : null;

        // Large cards left, small ones right; on narrow windows the order of data-card applies
        const left = storage ? [flowCard(storage, wallbox), pvCard(storage), gridCard(storage)] : [wallboxCard(wallbox)];
        const right = storage
            ? [batteryCard(storage), wallbox ? wallboxCard(wallbox) : null, modulesCard(storage), deviceCard(storage, deviceInfo, wallboxDevice)]
            : [deviceCard(null, null, wallboxDevice)];

        const contentDiv = $('vitochargeContent');
        contentDiv.textContent = '';
        contentDiv.append(...(notices || []), h('div', { class: 'en-col' }, left), h('div', { class: 'en-col' }, right));
        renderLamps(storage, wallbox);
    }

    function retryButton(text, force) {
        const button = h('button', { type: 'button', class: 'vc-btn' }, icon('refresh'), h('span', { text }));
        button.addEventListener('click', () => loadVitochargeData(force));
        return button;
    }

    // A card that takes the place of the content: nothing found, failed, nothing connected.
    // preview: what the page shows once there is something, as [icon, title, text] entries
    function renderState(iconName, title, text, actions, preview) {
        $('enLamps').hidden = true;
        const contentDiv = $('vitochargeContent');
        contentDiv.textContent = '';
        contentDiv.append(h('section', { class: 'vc-card en-full vc-statecard' + (preview ? ' vc-statecard--preview' : '') },
            h('div', { class: 'vc-statecard__lead' },
                icon(iconName),
                h('h2', { class: 'vc-statecard__title', text: title }),
                [].concat(text).map((paragraph) => h('p', { class: 'vc-statecard__text', text: paragraph })),
                actions ? h('div', { class: 'vc-statecard__actions' }, actions) : null),
            preview ? h('div', { class: 'vc-statecard__preview' },
                h('div', { class: 'vc-label', text: 'Das erscheint hier' }),
                h('ul', { class: 'vc-statecard__list' }, preview.map(([itemIcon, strong, line]) => h('li', { class: 'vc-statecard__item' },
                    icon(itemIcon),
                    h('span', {}, h('strong', { text: strong }), h('span', { text: line })))))) : null));
    }

    function renderLoading() {
        $('enLamps').hidden = true;
        const contentDiv = $('vitochargeContent');
        contentDiv.textContent = '';
        contentDiv.append(h('section', { class: 'vc-card en-full en-loading', role: 'status' },
            h('span', { class: 'vc-spinner' }),
            h('p', { text: debugMode ? 'Beispieldaten werden geladen …' : 'Energiedaten werden geladen …' })));
    }

    function renderNoDevice() {
        renderState('energy', 'Kein Energiesystem in diesem Haus gefunden', [
            'Für dieses Haus meldet die Viessmann-API weder einen Stromspeicher mit Wechselrichter (Vitocharge, Gerätetyp „electricityStorage“) noch eine Wallbox (Gerätetyp „vehicleChargingStation“).',
            'Photovoltaik, Batterie und Netz liest ViCockpit aus dem Vitocharge. Sobald er in der ViCare-App mit der Anlage verbunden ist, erscheint er hier von selbst.',
        ], retryButton('Erneut prüfen', false), [
            ['energy', 'Energiefluss', 'Was Photovoltaik, Batterie, Netz und Haus gerade leisten und wohin der Strom fließt'],
            ['en-solar', 'Photovoltaik', 'Leistung, Ertrag von heute und gesamt, Spannung und Strom der Strings'],
            ['battery', 'Batterie', 'Ladezustand, Lade- oder Entladeleistung, Kapazität und Module'],
            ['en-grid', 'Netz und Wallbox', 'Bezug und Einspeisung mit Zählerständen und Phasen, Ladevorgang des Autos'],
        ]);
    }

    function updateLastUpdate() {
        const now = new Date();
        const stamp = $('lastUpdate');
        stamp.textContent = now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
        stamp.parentElement.title = 'Letzte Aktualisierung: ' + now.toLocaleTimeString('de-DE');
    }

    function setBusy(busy) {
        const refresh = $('refreshBtn');
        refresh.disabled = busy;
        refresh.classList.toggle('is-busy', busy);
    }

    // devices: what the house has, for the line below its name
    function setHead(house, devices) {
        if (debugMode) {
            $('currentInstallation').textContent = 'Beispieldaten';
            $('installationLocation').textContent = 'Debug-Ansicht · Vitocharge VX3';
            return;
        }
        $('currentInstallation').textContent = house
            ? (house.name || house.location || 'Installation ' + house.installationId)
            : (currentInstallationId ? 'Installation ' + currentInstallationId : 'Energie');
        const parts = [];
        if (house && house.name && house.location) parts.push(house.location);
        if (devices) parts.push(devices);
        $('installationLocation').textContent = parts.join(' · ');
    }

    // ------------------------------------------------------------------
    // Loading
    // ------------------------------------------------------------------

    function featuresUrl(device, gatewaySerial, forceRefresh) {
        return '/api/features?installationId=' + encodeURIComponent(currentInstallationId) +
            '&gatewaySerial=' + encodeURIComponent(gatewaySerial) +
            '&deviceId=' + encodeURIComponent(device.deviceId) +
            (forceRefresh ? '&refresh=true' : '');
    }

    // The sample data of the debug view: the storage system is required, the wallbox optional
    async function loadDebugData() {
        console.log('Debug mode: loading sample data from /api/vitocharge/debug');
        const response = await fetch('/api/vitocharge/debug');
        if (!response.ok) {
            throw new Error('Mock data API error: ' + response.status);
        }
        const features = await response.json();

        let wallboxFeatures = null;
        try {
            const wallboxResponse = await fetch('/api/wallbox/debug');
            if (wallboxResponse.ok) {
                wallboxFeatures = await wallboxResponse.json();
            }
        } catch (err) {
            console.warn('No wallbox debug data available');
        }
        return { features, wallboxFeatures };
    }

    // forceRefresh: the server reads the values anew from the device instead of its cache.
    // keepContent: the page stays as it is until the new values have arrived.
    async function loadVitochargeData(forceRefresh, keepContent) {
        const current = ++run;
        setBusy(true);

        const contentDiv = $('vitochargeContent');
        const showLoading = () => {
            if (!keepContent || !contentDiv.querySelector('[data-card]')) renderLoading();
        };

        try {
            if (debugMode) {
                setHead(null, null);
                showLoading();
                const data = await loadDebugData();
                if (current !== run) return;

                renderVitocharge(data.features, DEBUG_STORAGE, data.wallboxFeatures, data.wallboxFeatures ? DEBUG_WALLBOX : null, [
                    notice('Debug-Ansicht: Die Werte sind Beispieldaten aus /api/vitocharge/debug' +
                        (data.wallboxFeatures ? ' und /api/wallbox/debug' : '') + ', nicht die Werte einer Anlage.'),
                ]);
                updateLastUpdate();
                return;
            }

            const structure = await window.ViCockpit.ready;
            if (current !== run) return;

            // The shell knows the house; ?installationId= has priority there. Without a
            // list of houses the parameter of the URL is still tried.
            const house = window.ViCockpit.house();
            currentInstallationId = house ? house.installationId : urlInstallationId;
            setHead(house, null);

            if (!currentInstallationId) {
                const failed = structure && structure.error;
                renderState('energy',
                    failed ? 'Die Anlagen konnten nicht geladen werden' : 'Noch keine Anlage verbunden',
                    failed ? 'Meldung: ' + structure.error : 'Verbinde ein ViCare-Konto, dann erscheinen hier Photovoltaik, Batterie, Netz und Wallbox des Hauses.',
                    h('a', { class: 'vc-btn vc-btn--primary', href: '/accounts', text: 'Konto einrichten' }));
                return;
            }

            showLoading();

            // The storage systems and wallboxes of all houses
            const listResponse = await fetch('/api/vitocharge/devices');
            if (!listResponse.ok) {
                throw new Error('API Fehler: ' + listResponse.status);
            }
            const installations = await listResponse.json();
            if (current !== run) return;

            const installation = (Array.isArray(installations) ? installations : [])
                .find((entry) => String(entry.installationId) === String(currentInstallationId));
            const devices = (installation && installation.devices) || [];
            const vitochargeDevice = devices.find((device) => device.modelId && device.modelId.includes('VitoCharge')) ||
                devices.find((device) => device.deviceType === 'electricityStorage');
            const wallboxDevice = devices.find((device) => device.deviceType === 'vehicleChargingStation');
            console.log('Energy devices of installation ' + currentInstallationId + ':',
                devices.map((device) => [device.deviceType, device.modelId, device.gatewaySerial, device.deviceId].join(' / ')));

            if (!vitochargeDevice && !wallboxDevice) {
                renderNoDevice();
                updateLastUpdate();
                return;
            }

            const gatewaySerial = (vitochargeDevice || wallboxDevice).gatewaySerial || '';
            const [response, wallboxResponse] = await Promise.all([
                vitochargeDevice ? fetch(featuresUrl(vitochargeDevice, gatewaySerial, forceRefresh)) : null,
                // The wallbox is an addition to the storage system: without its values the rest is still shown
                wallboxDevice
                    ? fetch(featuresUrl(wallboxDevice, wallboxDevice.gatewaySerial || gatewaySerial, forceRefresh)).catch((err) => {
                        if (!vitochargeDevice) throw err;
                        console.warn('Could not load wallbox data:', err);
                        return null;
                    })
                    : null,
            ]);
            if ((vitochargeDevice && !response.ok) || (!vitochargeDevice && !wallboxResponse.ok)) {
                throw new Error('API Fehler: ' + (vitochargeDevice ? response : wallboxResponse).status);
            }

            const features = vitochargeDevice ? await response.json() : null;
            const wallboxFeatures = wallboxResponse && wallboxResponse.ok ? await wallboxResponse.json() : null;
            if (current !== run) return;

            const notices = [];
            if (!vitochargeDevice) {
                notices.push(notice('Dieses Haus hat eine Wallbox, aber keinen Stromspeicher mit Wechselrichter (Vitocharge). Photovoltaik, Batterie und Netz erscheinen, sobald ein Vitocharge verbunden ist.'));
            } else if (wallboxDevice && !wallboxFeatures) {
                notices.push(notice('Die Wallbox konnte nicht geladen werden' + (wallboxResponse ? ' (HTTP ' + wallboxResponse.status + ')' : '') +
                    '. Die übrigen Werte werden trotzdem angezeigt.', 'warn'));
            }

            setHead(house, [vitochargeDevice ? 'Vitocharge VX3' : '', wallboxDevice ? 'Wallbox' : ''].filter(Boolean).join(' und '));
            renderVitocharge(features, vitochargeDevice || null, wallboxFeatures, wallboxDevice || null, notices);
            updateLastUpdate();
        } catch (error) {
            if (current !== run) return;
            showError('Fehler beim Laden der Energiedaten: ' + error.message);
            if (debugMode) {
                renderState('alert', 'Die Beispieldaten konnten nicht geladen werden', [
                    'Fehler beim Laden der Daten: ' + error.message,
                    'Die Debug-Ansicht liest die Datei events/vitocharge.json aus dem Arbeitsverzeichnis des Servers, für die Wallbox zusätzlich events/wallbox.json. Fehlt die erste, antwortet der Server mit 404.',
                ], retryButton('Erneut versuchen', false));
            } else {
                renderState('alert', 'Die Energiedaten konnten nicht geladen werden', 'Fehler beim Laden der Daten: ' + error.message,
                    retryButton('Erneut versuchen', false));
            }
        } finally {
            if (current === run) setBusy(false);
        }
    }

    // ------------------------------------------------------------------
    // Start
    // ------------------------------------------------------------------

    // The button reads past the cache of the server
    $('refreshBtn').addEventListener('click', () => loadVitochargeData(true, true));

    // The house is switched in the navigation, without loading the page again
    window.ViCockpit.onHouseChange((house) => {
        history.replaceState(null, '', window.location.pathname + '?installationId=' + encodeURIComponent(house.installationId) + (debugMode ? '&debug' : ''));
        loadVitochargeData();
    });

    loadVitochargeData();
})();
