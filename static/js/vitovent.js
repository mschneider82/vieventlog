// ViCockpit ventilation page (Vitovent, VitoAir): operation, quick modes, air routing
// with heat recovery, fans, filter and bypass of the ventilation device of one house.
// The house comes from the shell (window.ViCockpit); the values are read from
// /api/vitovent/devices, which the backend caches for five minutes.
(function () {
    'use strict';
    const { h, icon, toast, lampbox } = window.ViCockpit;

    // The shell redirects to the remembered house before it defines its API
    if (!window.ViCockpit) return;

    const RELOAD_AFTER_WRITE_MS = 1000;
    // Filter pollution in percent from which the filter needs attention
    const FILTER_WARN = 60;
    const FILTER_ALARM = 85;

    const OPERATING_MODES = {
        // VitoAir
        permanent: 'Konstantbetrieb',
        ventilation: 'Zeitprogramm',
        sensorOverride: 'Zeitprogramm + Sensor',
        sensorDriven: 'Sensor-Automatikmodus',
        // Vitovent 300-F
        standby: 'Standby',
        standard: 'Standard',
    };

    // Modes that can be selected, per kind of device; short labels for the buttons
    const MODE_BUTTONS = {
        vitoair: [['permanent', 'Konstant'], ['ventilation', 'Programm'], ['sensorOverride', 'Sensor + Programm'], ['sensorDriven', 'Auto-Sensor']],
        vitovent300f: [['standby', 'Standby'], ['standard', 'Standard'], ['ventilation', 'Lüftung']],
    };

    // Quick modes per kind of device: feature of the answer, mode of the command, label, default runtime in minutes
    const QUICK_MODES = {
        vitoair: [
            { feature: 'quickmode_intensive', mode: 'forcedLevelFour', label: 'Intensivlüftung', runtime: 30 },
            { feature: 'quickmode_silent', mode: 'silent', label: 'Geräusch\u00adreduziert', runtime: 30 },
            { feature: 'quickmode_shutdown', mode: 'temporaryShutdown', label: 'Vorübergehend aus', runtime: 360 },
        ],
        vitovent300f: [
            { feature: 'quickmode_comfort', mode: 'comfort', label: 'Komfort' },
            { feature: 'quickmode_eco', mode: 'eco', label: 'Eco' },
            { feature: 'quickmode_holiday', mode: 'holiday', label: 'Urlaub', dates: true },
        ],
    };

    const LEVELS = { levelOne: 1, levelTwo: 2, levelThree: 3, levelFour: 4 };

    // Why the device runs at its level, and what asks for it. Unknown values are shown as delivered.
    const REASONS = {
        schedule: 'Zeitprogramm',
        permanent: 'Konstantbetrieb',
        sensorDriven: 'Sensorgeführt',
        sensorOverride: 'Sensor mit Vorrang',
        silent: 'Geräusch\u00adreduziert',
        forcedLevelFour: 'Intensivlüftung',
        temporaryShutdown: 'Vorübergehend aus',
        standby: 'Standby',
        manual: 'Manuell',
        frostProtection: 'Frostschutz',
        filterChange: 'Filterwechsel',
        holiday: 'Urlaub',
        comfort: 'Komfort',
        eco: 'Eco',
        ventilation: 'Lüften',
        unknown: 'Unbekannt',
    };

    const BYPASS_LEVELS = { dynamicRegulationMode: 'Dynamisch', smoothRegulation: 'Geräusch\u00adreduziert' };
    const BYPASS_STATES = { open: 'Offen', closed: 'Geschlossen', auto: 'Automatik', automatic: 'Automatik', on: 'An', off: 'Aus' };
    const FAN_STATES = { connected: 'Verbunden', notConnected: 'Nicht verbunden', error: 'Störung' };

    const $ = (id) => document.getElementById(id);
    const urlInstallationId = new URLSearchParams(window.location.search).get('installationId');

    let currentInstallationId = null;
    let currentDevice = null;
    let run = 0;
    let reloadTimer = null;

    // ------------------------------------------------------------------
    // Small helpers
    // ------------------------------------------------------------------

    const isNum = (value) => typeof value === 'number' && isFinite(value);

    function number(value, digits) {
        return value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
    }

    function formatOperatingMode(mode) {
        return OPERATING_MODES[mode] || mode || '–';
    }

    function formatLevel(level) {
        return LEVELS[level] ? 'Stufe ' + LEVELS[level] : (level || '–');
    }

    // Label, value and unit. text: the formatted value, or null if it is missing
    function readout(label, text, unit, size, isText) {
        const value = h('div', { class: 'vc-readout__value' + (text === null ? ' is-missing' : '') + (isText ? ' is-text' : '') },
            text === null ? '–' : text);
        if (text !== null && unit) value.append(h('span', { class: 'vc-readout__unit', text: unit }));
        return h('div', { class: 'vc-readout' + (size ? ' vc-readout--' + size : '') },
            h('div', { class: 'vc-label', text: label }),
            value);
    }

    function kvRow(label, value, unit, title) {
        return h('div', { class: 'vc-kv__row', title: title || null },
            h('dt', { text: label }),
            h('dd', {}, value, unit ? [' ', h('small', { text: unit })] : null));
    }

    function meter(percent, tone) {
        const value = Math.max(0, Math.min(100, percent));
        return h('div', { class: 'vc-meter', 'data-tone': tone || null }, h('span', { style: '--value: ' + value.toFixed(0) + '%' }));
    }

    // opts: { chip: node, wide: bool, className }
    function card(key, title, iconName, body, opts) {
        const options = opts || {};
        return h('section', { class: 'vc-card' + (options.className ? ' ' + options.className : ''), 'data-card': key },
            h('div', { class: 'vc-card__head' },
                icon(iconName),
                h('h2', { class: 'vc-card__title', text: title }),
                options.chip ? h('div', { class: 'vc-card__actions' }, options.chip) : null),
            body);
    }

    // ------------------------------------------------------------------
    // Messages
    // ------------------------------------------------------------------

    function showSuccess(message) {
        toast(message, 'ok');
    }

    function showError(message) {
        toast(message, 'error');
    }

    // ------------------------------------------------------------------
    // Commands
    // ------------------------------------------------------------------

    async function postCommand(url, extra) {
        const response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(Object.assign({
                accountId: currentDevice.accountId,
                installationId: currentDevice.installationId || currentInstallationId,
                gatewaySerial: currentDevice.gatewaySerial,
                deviceId: currentDevice.deviceId,
            }, extra)),
        });
        const result = await response.json();
        if (!result.success) throw new Error(result.error || 'Unbekannter Fehler');
        return result;
    }

    function setOperatingMode(mode) {
        return postCommand('/api/vitovent/operating-mode/set', { mode });
    }

    function toggleQuickMode(mode, active) {
        return postCommand('/api/vitovent/quickmode/toggle', { mode, active });
    }

    // After a command the values are read anew from the device, past the cache of the server
    function scheduleReload() {
        clearTimeout(reloadTimer);
        reloadTimer = setTimeout(() => loadVitoventData(true, true), RELOAD_AFTER_WRITE_MS);
    }

    // ------------------------------------------------------------------
    // Cards
    // ------------------------------------------------------------------

    function levelOf(features) {
        const state = features.operating_state || {};
        return LEVELS[state.level] || LEVELS[features.current_level] || 0;
    }

    function operationCard(features) {
        const state = features.operating_state || null;
        const level = levelOf(features);

        const steps = h('div', { class: 'vt-steps', 'aria-hidden': 'true' },
            [1, 2, 3, 4].map((step) => h('span', { 'data-on': step <= level })));
        const levelReadout = readout('Stufe', level ? String(level) : null, level ? 'von 4' : '');
        levelReadout.append(steps);

        const body = [h('div', { class: 'vc-readouts vt-operation' },
            readout('Betriebsart', formatOperatingMode(features.operating_mode), '', '', true),
            levelReadout)];

        // The mode is switched at once, without asking
        const buttons = MODE_BUTTONS[features.device_type];
        if (buttons) {
            const seg = h('div', { class: 'vc-seg vt-modes', role: 'group', 'aria-label': 'Betriebsart wählen' });
            const all = buttons.map(([mode, label]) => {
                const button = h('button', {
                    type: 'button',
                    class: 'vc-seg__btn',
                    'aria-pressed': String(features.operating_mode === mode),
                    title: formatOperatingMode(mode),
                    text: label,
                });
                button.addEventListener('click', async () => {
                    if (button.getAttribute('aria-pressed') === 'true') return;
                    const before = all.find((other) => other.getAttribute('aria-pressed') === 'true');
                    all.forEach((other) => {
                        other.setAttribute('aria-pressed', String(other === button));
                        other.disabled = true;
                    });
                    try {
                        await setOperatingMode(mode);
                        showSuccess('Betriebsmodus zu „' + formatOperatingMode(mode) + '“ geändert');
                        scheduleReload();
                    } catch (error) {
                        all.forEach((other) => other.setAttribute('aria-pressed', String(other === before)));
                        showError('Fehler beim Ändern des Modus: ' + error.message);
                    } finally {
                        all.forEach((other) => { other.disabled = false; });
                    }
                });
                return button;
            });
            seg.append(...all);
            body.push(h('div', { class: 'vc-field' },
                h('span', { class: 'vc-field__label', text: 'Betriebsart ändern' }),
                seg));
        }

        const rows = [];
        if (state) {
            rows.push(kvRow('Grund', REASONS[state.reason] || state.reason || '–', '', state.reason || ''));
            if (state.demand) rows.push(kvRow('Anforderung', REASONS[state.demand] || state.demand, '', state.demand));
        }
        if (features.current_level !== undefined && features.current_level !== null) {
            rows.push(kvRow('Aktives Programm', formatLevel(features.current_level)));
        }
        if (rows.length) body.push(h('dl', { class: 'vc-kv' }, rows));

        return card('operation', 'Betrieb', 'ventilation', body);
    }

    function quickCard(features) {
        const modes = (QUICK_MODES[features.device_type] || []).filter((entry) => features[entry.feature]);
        if (!modes.length) return null;

        const rows = modes.map((entry) => {
            const feature = features[entry.feature];
            let sub = '';
            if (entry.dates) {
                sub = feature.start || feature.end ? (feature.start || '–') + ' bis ' + (feature.end || '–') : 'nicht aktiv';
            } else if (entry.runtime) {
                sub = (feature.runtime || entry.runtime) + ' Minuten';
            }

            const input = h('input', { type: 'checkbox', checked: feature.active === true, 'aria-label': entry.label });
            const state = h('span', { class: 'vc-row__sub', text: sub });
            const describe = () => {
                state.textContent = [input.checked ? 'aktiv' : '', sub].filter(Boolean).join(' · ') || (input.checked ? 'aktiv' : 'aus');
            };
            input.addEventListener('change', async () => {
                const active = input.checked;
                input.disabled = true;
                try {
                    await toggleQuickMode(entry.mode, active);
                    showSuccess('Modus ' + (active ? 'aktiviert' : 'deaktiviert'));
                    scheduleReload();
                } catch (error) {
                    input.checked = !active;
                    showError('Fehler: ' + error.message);
                } finally {
                    input.disabled = false;
                    describe();
                }
            });
            describe();

            return h('div', { class: 'vc-row' },
                h('span', { class: 'vc-row__main' }, h('span', { class: 'vc-row__title', text: entry.label }), state),
                h('label', { class: 'vc-switch', title: entry.label + ' ein- oder ausschalten' }, input, h('span', { class: 'vc-switch__track' })));
        });

        return card('quick', 'Schnellwahl', 'clock', h('div', { class: 'vc-rows' }, rows), { className: 'vt-quick' });
    }

    // One of the four air connections: temperature on top, humidity and volume flow below
    function port(key, label, temperature, humidity, flow) {
        const value = h('span', { class: 'vt-port__value' + (isNum(temperature) ? '' : ' is-missing') }, isNum(temperature) ? number(temperature, 1) : '–');
        if (isNum(temperature)) value.append(h('span', { class: 'vt-port__unit', text: '°C' }));

        const sub = [];
        if (isNum(humidity)) sub.push(h('span', { class: 'vt-port__sub' }, 'Feuchte ', h('strong', { text: number(humidity, 0) + ' %' })));
        if (isNum(flow)) sub.push(h('span', { class: 'vt-port__sub' }, h('strong', { text: number(flow, 0) }), ' m³/h'));

        return h('div', { class: 'vt-port', 'data-port': key }, h('span', { class: 'vc-label', text: label }), value, sub);
    }

    function link(key, flow, running) {
        return h('div', { class: 'vc-flowlink vt-link', 'data-link': key, 'data-flow': flow, 'data-running': running, 'aria-hidden': 'true' },
            h('span', { class: 'vc-flowlink__head' }));
    }

    function fanRuns(fan, flow) {
        if (fan && isNum(fan.current_rpm)) return fan.current_rpm > 0;
        return isNum(flow) && flow > 0;
    }

    function airCard(features) {
        const keys = ['temp_supply', 'temp_extract', 'temp_exhaust', 'temp_outside', 'heat_recovery',
            'humidity_supply', 'humidity_extract', 'humidity_exhaust', 'humidity_outdoor', 'volumeflow_input', 'volumeflow_output'];
        if (!keys.some((key) => isNum(features[key]))) return null;

        const supplyRuns = fanRuns(features.fan_supply, features.volumeflow_input);
        const exhaustRuns = fanRuns(features.fan_exhaust, features.volumeflow_output);
        const recovery = features.heat_recovery;

        const core = h('div', { class: 'vt-core' },
            icon('vt-exchanger'),
            h('span', { class: 'vc-label', text: 'Wärmerückgewinnung' }),
            h('span', { class: 'vt-port__value' + (isNum(recovery) ? '' : ' is-missing') },
                isNum(recovery) ? [number(recovery, 0), h('span', { class: 'vt-port__unit', text: '%' })] : '–'),
            isNum(recovery) ? meter(recovery, 'ok') : null);

        return card('air', 'Luftführung', 'vt-exchanger', h('div', { class: 'vt-airbox' },
            h('div', { class: 'vt-air' },
                h('div', { class: 'vc-label vt-air__side', 'data-side': 'out', text: 'Außen' }),
                h('div', { class: 'vc-label vt-air__side', 'data-side': 'in', text: 'Räume' }),
                port('outside', 'Außenluft', features.temp_outside, features.humidity_outdoor, null),
                link('in-a', 'fwd', supplyRuns),
                core,
                link('in-b', 'fwd', supplyRuns),
                port('supply', 'Zuluft', features.temp_supply, features.humidity_supply, features.volumeflow_input),
                port('exhaust', 'Fortluft', features.temp_exhaust, features.humidity_exhaust, null),
                link('out-b', 'rev', exhaustRuns),
                link('out-a', 'rev', exhaustRuns),
                port('extract', 'Abluft (Raum)', features.temp_extract, features.humidity_extract, features.volumeflow_output))));
    }

    // Vitovent 300-F: the volume flow that is configured for each level
    function levelsCard(features) {
        const levels = ['level_one_volumeflow', 'level_two_volumeflow', 'level_three_volumeflow', 'level_four_volumeflow']
            .map((key, index) => ({ step: index + 1, flow: features[key] }))
            .filter((entry) => entry.flow !== undefined && entry.flow !== null);
        if (features.device_type !== 'vitovent300f' || !levels.length) return null;

        const max = Math.max(...levels.map((entry) => (isNum(entry.flow) ? entry.flow : 0)), 1);
        const current = levelOf(features);
        return card('levels', 'Lüftungsstufen', 'chart', h('div', { class: 'vc-rows' }, levels.map((entry) =>
            h('div', { class: 'vc-row vt-level', 'aria-current': entry.step === current ? 'true' : null },
                h('span', { class: 'vc-row__title', text: 'Stufe ' + entry.step }),
                meter(isNum(entry.flow) ? entry.flow / max * 100 : 0, entry.step === current ? 'ok' : ''),
                h('span', { class: 'vc-row__value' }, isNum(entry.flow) ? number(entry.flow, 0) : String(entry.flow), ' ', h('small', { text: 'm³/h' }))))),
        { chip: current ? h('span', { class: 'vc-chip', 'data-tone': 'ok', text: 'Stufe ' + current + ' aktiv' }) : null });
    }

    function fan(label, data, runtime) {
        const status = data.status || '';
        const el = readout(label, isNum(data.current_rpm) ? number(data.current_rpm, 0) : null, 'U/min');
        el.append(h('div', { class: 'vt-fan__state', title: status || null },
            h('span', { class: 'vc-state' },
                h('span', { class: 'vc-lamp', 'data-state': status === 'connected' ? 'on' : status ? 'warn' : null }),
                FAN_STATES[status] || status || 'unbekannt')));
        if (isNum(data.target_rpm)) el.append(h('div', { class: 'vc-readout__sub', text: 'Soll ' + number(data.target_rpm, 0) + ' U/min' }));
        if (isNum(runtime)) el.append(h('div', { class: 'vc-readout__sub', text: 'Laufzeit ' + number(runtime, 0) + ' h' }));
        return el;
    }

    function fansCard(features) {
        if (!features.fan_supply && !features.fan_exhaust) return null;
        return card('fans', 'Ventilatoren', 'fan', h('div', { class: 'vc-readouts vt-fans' },
            features.fan_supply ? fan('Zuluft-Ventilator', features.fan_supply, features.fan_supply_runtime) : null,
            features.fan_exhaust ? fan('Fortluft-Ventilator', features.fan_exhaust, features.fan_exhaust_runtime) : null));
    }

    function filterTone(pollution) {
        return pollution >= FILTER_ALARM ? 'error' : pollution >= FILTER_WARN ? 'warn' : 'ok';
    }

    function filterCard(features) {
        const pollutionData = features.filter_pollution;
        const runtime = features.filter_runtime;
        if (!pollutionData && !runtime) return null;

        const body = [];
        let chip = null;
        if (pollutionData) {
            const pollution = isNum(pollutionData.pollution) ? pollutionData.pollution : 0;
            const tone = filterTone(pollution);
            const el = readout('Verschmutzung', number(pollution, 0), '%');
            el.append(meter(pollution, tone));
            body.push(el);
            if (tone !== 'ok') chip = h('span', { class: 'vc-chip', 'data-tone': tone, text: tone === 'error' ? 'Filter wechseln' : 'Bald wechseln' });
        }
        if (runtime) {
            const hours = (value) => (isNum(value) ? number(value, 0) : '–');
            const rows = [kvRow('Verbleibend', hours(runtime.remaining_hours), 'h'), kvRow('Betrieb', hours(runtime.operating_hours), 'h')];
            if (isNum(runtime.overdue_hours) && runtime.overdue_hours > 0) rows.push(kvRow('Überfällig', number(runtime.overdue_hours, 0), 'h'));
            body.push(h('dl', { class: 'vc-kv' }, rows));
        }
        return card('filter', 'Filter', 'filter', body, { className: 'vt-filter', chip });
    }

    function bypassCard(features) {
        if (!features.bypass_available) return null;

        const rows = [];
        const mode = features.bypass_mode;
        if (mode) {
            rows.push(kvRow('Betriebsart', BYPASS_STATES[mode.state] || mode.state || '–', '', mode.state || ''));
            rows.push(kvRow('Arbeitsweise', BYPASS_LEVELS[mode.level] || mode.level || '–', '', mode.level || ''));
        }
        if (isNum(features.bypass_position)) rows.push(kvRow('Position', number(features.bypass_position, 0), '%'));
        if (isNum(features.bypass_temp_dynamic)) rows.push(kvRow('Min. Temperatur (dynamisch)', number(features.bypass_temp_dynamic, 1), '°C'));
        if (isNum(features.bypass_temp_smooth)) rows.push(kvRow('Min. Temperatur (sanft)', number(features.bypass_temp_smooth, 1), '°C'));
        if (isNum(features.bypass_target_temp)) rows.push(kvRow('Zieltemperatur', number(features.bypass_target_temp, 1), '°C'));

        return card('bypass', 'Bypass', 'vt-bypass',
            rows.length ? h('dl', { class: 'vc-kv' }, rows) : h('p', { class: 'vc-card__note', text: 'Das Gerät meldet keine Einzelheiten zum Bypass.' }),
            { chip: h('span', { class: 'vc-chip', text: 'Vorhanden' }) });
    }

    function deviceCard(device) {
        const mono = (text) => h('span', { class: 'vc-mono', text });
        const kinds = { vitoair: 'VitoAir', vitovent300f: 'Vitovent 300-F' };
        const rows = [kvRow('Name', device.name || 'Vitovent System')];
        if (kinds[device.features.device_type]) rows.push(kvRow('Bauart', kinds[device.features.device_type]));
        rows.push(kvRow('Modell', mono(device.modelId || '–')));
        if (device.deviceId) rows.push(kvRow('Geräte-ID', mono(device.deviceId)));
        if (device.gatewaySerial) rows.push(kvRow('Gateway', mono(device.gatewaySerial)));
        return card('device', 'Gerät', 'gateway', h('dl', { class: 'vc-kv' }, rows));
    }

    // ------------------------------------------------------------------
    // Page parts
    // ------------------------------------------------------------------

    function renderLamps(features) {
        const lamps = [];
        const mode = features.operating_mode;
        const shutdown = features.quickmode_shutdown && features.quickmode_shutdown.active === true;
        const level = levelOf(features);

        if (mode) {
            const idle = mode === 'standby' || shutdown;
            lamps.push({ label: 'Lüftung', state: idle ? 'off' : 'on', value: shutdown ? 'Vorübergehend aus' : formatOperatingMode(mode) });
        }
        if (level) lamps.push({ label: 'Stufe', state: 'on', value: level + ' von 4' });

        const quick = [].concat(QUICK_MODES.vitoair, QUICK_MODES.vitovent300f)
            .filter((entry) => features[entry.feature] && features[entry.feature].active === true);
        if ((QUICK_MODES[features.device_type] || []).some((entry) => features[entry.feature])) {
            lamps.push({ label: 'Schnellwahl', state: quick.length ? 'on' : 'off', value: quick.length ? quick.map((entry) => entry.label).join(', ') : 'Keine aktiv' });
        }

        if (isNum(features.heat_recovery)) {
            lamps.push({ label: 'Wärmerückgewinnung', state: features.heat_recovery > 0 ? 'on' : 'off', value: number(features.heat_recovery, 0) + ' %' });
        }

        if (features.filter_pollution && isNum(features.filter_pollution.pollution)) {
            const pollution = features.filter_pollution.pollution;
            const tone = filterTone(pollution);
            lamps.push({
                label: 'Filter',
                state: tone === 'error' ? 'alarm' : tone === 'warn' ? 'warn' : 'on',
                value: tone === 'error' ? 'Wechseln, ' + number(pollution, 0) + ' %' : tone === 'warn' ? 'Bald wechseln, ' + number(pollution, 0) + ' %' : 'In Ordnung, ' + number(pollution, 0) + ' %',
            });
        }

        const fans = [features.fan_supply, features.fan_exhaust].filter(Boolean);
        if (fans.length) {
            const faulty = fans.filter((entry) => entry.status && entry.status !== 'connected').length;
            lamps.push({ label: 'Ventilatoren', state: faulty ? 'warn' : 'on', value: faulty ? faulty + ' ohne Verbindung' : 'In Ordnung' });
        }

        const box = $('vtLamps');
        box.textContent = '';
        box.hidden = !lamps.length;
        lamps.forEach((lamp) => box.append(lampbox(lamp)));
    }

    function renderVitoventDevice(data) {
        const device = data.device;
        device.features = device.features || {};
        const features = device.features;

        // Large cards left, small ones right; on narrow windows the order of data-card applies
        const left = [operationCard(features), airCard(features), levelsCard(features), fansCard(features)];
        const right = [quickCard(features), filterCard(features), bypassCard(features), deviceCard(device)];

        const contentDiv = $('vitoventContent');
        contentDiv.textContent = '';
        contentDiv.append(h('div', { class: 'vt-col' }, left), h('div', { class: 'vt-col' }, right));
        renderLamps(features);
    }

    function retryButton(text, force) {
        const button = h('button', { type: 'button', class: 'vc-btn' }, icon('refresh'), h('span', { text }));
        button.addEventListener('click', () => loadVitoventData(force));
        return button;
    }

    // A card that takes the place of the content: nothing found, failed, nothing connected
    // preview: what the page shows once there is something, as [icon, title, text] entries
    function renderState(iconName, title, text, actions, preview) {
        $('vtLamps').hidden = true;
        const contentDiv = $('vitoventContent');
        contentDiv.textContent = '';
        contentDiv.append(h('section', { class: 'vc-card vt-full vc-statecard' + (preview ? ' vc-statecard--preview' : '') },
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
        $('vtLamps').hidden = true;
        const contentDiv = $('vitoventContent');
        contentDiv.textContent = '';
        contentDiv.append(h('section', { class: 'vc-card vt-full vt-loading', role: 'status' },
            h('span', { class: 'vc-spinner' }),
            h('p', { text: 'Lüftung wird geladen …' })));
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

    function setHead(house, device) {
        $('currentInstallation').textContent = house
            ? (house.name || house.location || 'Installation ' + house.installationId)
            : (currentInstallationId ? 'Installation ' + currentInstallationId : 'Lüftung');
        const parts = [];
        if (house && house.name && house.location) parts.push(house.location);
        if (device && device.name) parts.push(device.name);
        $('installationLocation').textContent = parts.join(' · ');
    }

    // ------------------------------------------------------------------
    // Loading
    // ------------------------------------------------------------------

    // forceRefresh: the server reads the values anew from the device instead of its cache.
    // keepContent: the page stays as it is until the new values have arrived.
    async function loadVitoventData(forceRefresh, keepContent) {
        const current = ++run;
        clearTimeout(reloadTimer);
        setBusy(true);

        const structure = await window.ViCockpit.ready;
        if (current !== run) return;

        // The shell knows the house; ?installationId= has priority there. Without a
        // list of houses the parameter of the URL is still tried.
        const house = window.ViCockpit.house();
        currentInstallationId = house ? house.installationId : urlInstallationId;
        setHead(house, null);

        if (!currentInstallationId) {
            currentDevice = null;
            const failed = structure && structure.error;
            renderState('ventilation',
                failed ? 'Die Anlagen konnten nicht geladen werden' : 'Noch keine Anlage verbunden',
                failed ? 'Meldung: ' + structure.error : 'Verbinde ein ViCare-Konto, dann erscheint hier die Lüftung des Hauses.',
                h('a', { class: 'vc-btn vc-btn--primary', href: '/accounts', text: 'Konto einrichten' }));
            setBusy(false);
            return;
        }

        const contentDiv = $('vitoventContent');
        if (!keepContent || !contentDiv.querySelector('[data-card]')) renderLoading();

        try {
            const response = await fetch('/api/vitovent/devices?installationId=' + encodeURIComponent(currentInstallationId) +
                (forceRefresh ? '&refresh=true' : ''));
            if (!response.ok) {
                throw new Error('API Fehler: ' + response.status);
            }

            const data = await response.json();
            if (current !== run) return;

            if (!data.device) {
                currentDevice = null;
                renderState('ventilation', 'Kein Lüftungsgerät in diesem Haus gefunden', [
                    'Für dieses Haus meldet die Viessmann-API kein Lüftungsgerät (Vitovent, VitoAir) und auch keine Lüftung, die in ein anderes Gerät eingebaut ist.',
                    'Ein Lüftungsgerät erscheint hier von selbst, sobald es in der ViCare-App mit der Anlage verbunden ist.',
                ], retryButton('Erneut prüfen', true), [
                    ['ventilation', 'Betrieb und Schnellwahl', 'Betriebsart, Lüftungsstufe und Schnellwahl wie Intensivlüftung, Eco oder Urlaub'],
                    ['vt-exchanger', 'Luftführung', 'Temperatur und Feuchte der vier Luftwege, Volumenstrom und Wärmerückgewinnung'],
                    ['fan', 'Ventilatoren', 'Drehzahlen von Zuluft und Abluft'],
                    ['filter', 'Filter und Bypass', 'Restlaufzeit des Filters und Stellung des Bypasses'],
                ]);
                updateLastUpdate();
                return;
            }

            currentDevice = data.device;
            if (!currentDevice.installationId) currentDevice.installationId = data.installationId;
            setHead(house, currentDevice);
            renderVitoventDevice(data);
            updateLastUpdate();
        } catch (error) {
            if (current !== run) return;
            showError('Fehler beim Laden der Daten: ' + error.message);
            renderState('alert', 'Die Lüftung konnte nicht geladen werden', 'Fehler beim Laden der Daten: ' + error.message,
                retryButton('Erneut versuchen', false));
        } finally {
            if (current === run) setBusy(false);
        }
    }

    // ------------------------------------------------------------------
    // Start
    // ------------------------------------------------------------------

    // The button reads past the cache of the server
    $('refreshBtn').addEventListener('click', () => loadVitoventData(true, true));

    // The house is switched in the navigation, without loading the page again
    window.ViCockpit.onHouseChange((house) => {
        history.replaceState(null, '', window.location.pathname + '?installationId=' + encodeURIComponent(house.installationId));
        loadVitoventData();
    });

    loadVitoventData();
})();
