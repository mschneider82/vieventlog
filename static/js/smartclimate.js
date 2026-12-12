// ViCockpit rooms page (SmartClimate): the rooms of the room control, radiator and
// floor heating thermostats, climate sensors, repeaters.
// The house comes from the shell (window.ViCockpit); rooms and devices are read from
// /api/rooms and /api/smartclimate/devices, which the backend caches for five minutes.
(function () {
    'use strict';
    const { h, icon, toast, lampbox } = window.ViCockpit;

    // The shell redirects to the remembered house before it defines its API
    if (!window.ViCockpit) return;

    const STEP = 0.5;
    // Limits of the setpoints, the backend checks the same ones
    const ROOM_RANGE = { min: 10, max: 30 };
    const TRV_RANGE = { min: 5, max: 30 };
    // Scale of the tape below a room temperature
    const TAPE_RANGE = { min: 10, max: 30 };
    const NAME_MAX = 40;
    const RELOAD_AFTER_WRITE_MS = 2000;

    // Sections in display order: what is operated comes first, the technical parts last.
    // The titles come from the server, the keys are the category of the devices.
    const CARD_CATEGORIES = ['radiator_thermostats', 'floor_thermostats', 'climate_sensors', 'climate_sensors_e3'];
    const CATEGORY_ICONS = {
        radiator_thermostats: 'rm-radiator',
        floor_thermostats: 'rm-floor',
        climate_sensors: 'thermometer',
        climate_sensors_e3: 'thermometer',
        repeaters: 'rm-repeater',
        room_control: 'settings',
        other: 'more',
    };
    const COMPACT_CATEGORIES = ['climate_sensors', 'climate_sensors_e3'];

    const $ = (id) => document.getElementById(id);
    const urlInstallationId = new URLSearchParams(window.location.search).get('installationId');

    let currentInstallationId = null;
    let run = 0;
    let reloadTimer = null;

    // ------------------------------------------------------------------
    // Small helpers
    // ------------------------------------------------------------------

    const isNum = (value) => typeof value === 'number' && isFinite(value);

    function number(value, digits) {
        return value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
    }

    // Thresholds arrive as whole numbers most of the time
    function compact(value) {
        return number(value, Number.isInteger(value) ? 0 : 1);
    }

    function chip(text, tone, iconName, title) {
        return h('span', { class: 'vc-chip', 'data-tone': tone || null, title: title || null }, iconName ? icon(iconName) : null, text);
    }

    function iconButton(iconName, title, variant) {
        return h('button', {
            type: 'button',
            class: 'vc-btn vc-btn--sm vc-btn--icon ' + (variant || 'vc-btn--ghost'),
            title,
            'aria-label': title,
        }, icon(iconName));
    }

    // Label, value and unit. text: the formatted value, or null if it is missing
    function readout(label, text, unit, size, valueClass) {
        const value = h('div', { class: 'vc-readout__value' + (text === null ? ' is-missing' : '') + (valueClass ? ' ' + valueClass : '') },
            text === null ? '–' : text);
        if (text !== null && unit) value.append(h('span', { class: 'vc-readout__unit', text: unit }));
        return h('div', { class: 'vc-readout' + (size ? ' vc-readout--' + size : '') },
            h('div', { class: 'vc-label', text: label }),
            value);
    }

    function kvRow(label, value, unit) {
        return h('div', { class: 'vc-kv__row' },
            h('dt', { text: label }),
            h('dd', {}, value, unit ? [' ', h('small', { text: unit })] : null));
    }

    function getBatteryClass(battery) {
        if (!isNum(battery)) return '';
        if (battery > 50) return 'good';
        if (battery > 20) return 'medium';
        return 'low';
    }

    // Zigbee signal (device.zigbee.lqi.strength) in percent. Viessmann does not say from when it is
    // weak; up to 30 % (as in ViEventLog) flagged working meshes that lie at 30–40 % (#312). Weak is
    // now up to 20 %, about LQI 50 of 255, a common rule of thumb for Zigbee.
    const SIGNAL_WEAK = 20;

    function getSignalClass(signal) {
        if (!isNum(signal)) return '';
        if (signal > 60) return 'good';
        if (signal > SIGNAL_WEAK) return 'medium';
        return 'low';
    }

    function translateMode(mode) {
        const translations = {
            heating: 'Heizen',
            cooling: 'Kühlen',
            standby: 'Standby',
            off: 'Aus',
        };
        return translations[mode] || mode;
    }

    // The name shown for a room: the one given here wins over the one from the Viessmann
    // cloud, which wins over the default "Raum N". The edit field holds the local name.
    function roomNames(room) {
        const fallback = 'Raum ' + room.roomId;
        const local = (room.roomName || '').trim();
        const cloud = (room.systemName || '').trim();
        const custom = local !== '' && local !== fallback;
        return {
            shown: custom ? local : (cloud || local || fallback),
            other: custom && cloud && cloud !== local ? cloud : '',
            edit: local || fallback,
        };
    }

    // Rooms sorted by the name that is shown, for the cards and the lamp tooltip (#316)
    function byName(rooms) {
        return [...rooms].sort((a, b) =>
            roomNames(a).shown.localeCompare(roomNames(b).shown, 'de', { sensitivity: 'base', numeric: true }) || a.roomId - b.roomId);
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

    async function postJSON(url, body) {
        const response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        if (!response.ok) throw new Error('Anfrage fehlgeschlagen (HTTP ' + response.status + ')');

        const data = await response.json();
        if (!data.success) throw new Error(data.error || 'Unbekannter Fehler');
        return data;
    }

    function setTRVTemperature(accountId, installationId, gatewaySerial, deviceId, temperature) {
        return postJSON('/api/smartclimate/trv/temperature/set', { accountId, installationId, gatewaySerial, deviceId, temperature });
    }

    function setRoomTemperature(accountId, installationId, gatewaySerial, roomId, temperature) {
        return postJSON('/api/rooms/temperature/set', { accountId, installationId, gatewaySerial, roomId, targetTemperature: temperature });
    }

    // The name is stored in ViCockpit only, not in the Viessmann cloud
    function setDeviceName(accountId, installationId, gatewaySerial, deviceId, name) {
        return postJSON('/api/smartclimate/device/name/set', { accountId, installationId, gatewaySerial, deviceId, name });
    }

    function toggleChildLock(accountId, installationId, gatewaySerial, deviceId, active) {
        return postJSON('/api/smartclimate/trv/childlock/toggle', { accountId, installationId, gatewaySerial, deviceId, active });
    }

    function setRoomName(accountId, installationId, roomId, name) {
        return postJSON('/api/rooms/name/set', { accountId, installationId, roomId, name });
    }

    // After a command the values are read again; several commands in a row share one reload
    function scheduleReload() {
        clearTimeout(reloadTimer);
        reloadTimer = setTimeout(() => {
            // Do not take the text field away while a name is being typed
            if ($('smartclimateContent').querySelector('.rm-name__input:not([hidden])')) {
                scheduleReload();
                return;
            }
            loadSmartClimateDevices(true);
        }, RELOAD_AFTER_WRITE_MS);
    }

    // ------------------------------------------------------------------
    // Controls
    // ------------------------------------------------------------------

    // Inline rename: the name turns into a text field. The check or Enter saves,
    // the cross or Escape cancels. Without options.save the name is only shown.
    function nameEditor(options) {
        const title = h(options.tag, { class: options.titleClass + ' rm-name__title', text: options.shown, title: options.shown });
        if (!options.save) return { title, input: null, buttons: [] };

        const input = h('input', {
            class: 'vc-input rm-name__input',
            type: 'text',
            maxlength: NAME_MAX,
            'aria-label': options.label,
            autocomplete: 'off',
            hidden: true,
        });
        const edit = iconButton('edit', 'Namen bearbeiten (gilt nur in ViCockpit)');
        const save = iconButton('check', 'Speichern', 'vc-btn--primary');
        const cancel = iconButton('close', 'Abbrechen');
        let editValue = options.value;

        const setEditing = (editing) => {
            title.hidden = editing;
            edit.hidden = editing;
            input.hidden = !editing;
            save.hidden = !editing;
            cancel.hidden = !editing;
        };

        const submit = async () => {
            const name = input.value.trim();
            if (name === '' || name.length > NAME_MAX) {
                showError('Name muss zwischen 1 und ' + NAME_MAX + ' Zeichen lang sein');
                input.focus();
                return;
            }

            input.disabled = save.disabled = cancel.disabled = true;
            try {
                await options.save(name);
                editValue = name;
                title.textContent = name;
                title.title = name;
                setEditing(false);
                showSuccess(options.done + name);
                scheduleReload();
            } catch (error) {
                showError(options.failed + error.message);
            } finally {
                input.disabled = save.disabled = cancel.disabled = false;
            }
        };

        edit.addEventListener('click', () => {
            input.value = editValue;
            setEditing(true);
            input.focus();
            input.select();
        });
        save.addEventListener('click', submit);
        cancel.addEventListener('click', () => {
            setEditing(false);
            edit.focus();
        });
        input.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') submit();
            else if (event.key === 'Escape') {
                event.stopPropagation();
                setEditing(false);
                edit.focus();
            }
        });

        setEditing(false);
        return { title, input, buttons: [edit, save, cancel] };
    }

    function deviceNameEditor(device, tag, titleClass) {
        return nameEditor({
            tag,
            titleClass,
            shown: device.name,
            value: device.name,
            label: 'Name des Geräts',
            save: (name) => setDeviceName(device.accountId, device.installationId, device.gatewaySerial, device.deviceId, name),
            done: 'Name geändert zu: ',
            failed: 'Fehler beim Ändern des Namens: ',
        });
    }

    // Setpoint with minus and plus in steps of 0.5 K. Every step is sent at once.
    // options: { label, value, range, send(value), done(value), failed, changed(value) }
    function stepper(options) {
        let value = isNum(options.value) ? options.value : null;
        let busy = false;

        const shown = h('output', { class: 'rm-stepper__value' });
        const minus = h('button', { type: 'button', class: 'rm-stepper__btn', title: '0,5 °C kälter', 'aria-label': options.label + ' um 0,5 °C senken' }, icon('rm-minus'));
        const plus = h('button', { type: 'button', class: 'rm-stepper__btn', title: '0,5 °C wärmer', 'aria-label': options.label + ' um 0,5 °C erhöhen' }, icon('plus'));
        const el = h('div', { class: 'rm-stepper', role: 'group', 'aria-label': options.label }, minus, shown, plus);

        const paint = () => {
            shown.textContent = '';
            if (value === null) {
                shown.append('–');
                el.title = 'Kein Sollwert gemeldet';
            } else {
                shown.append(number(value, 1), h('span', { class: 'rm-stepper__unit', text: '°C' }));
            }
            minus.disabled = busy || value === null || value <= options.range.min;
            plus.disabled = busy || value === null || value >= options.range.max;
            el.classList.toggle('is-busy', busy);
        };

        const step = async (direction) => {
            const next = Math.max(options.range.min, Math.min(options.range.max, value + direction * STEP));
            busy = true;
            paint();
            try {
                await options.send(next);
                value = next;
                if (options.changed) options.changed(next);
                showSuccess(options.done(next));
                scheduleReload();
            } catch (error) {
                showError(options.failed + error.message);
            } finally {
                busy = false;
                paint();
            }
        };

        minus.addEventListener('click', () => step(-1));
        plus.addEventListener('click', () => step(1));
        paint();
        return el;
    }

    // Measured temperature as a bar with the setpoint as a mark, 10 to 30 °C
    function tape(actual, target) {
        const position = (value) => {
            const share = (value - TAPE_RANGE.min) / (TAPE_RANGE.max - TAPE_RANGE.min);
            return (Math.max(0, Math.min(1, share)) * 100).toFixed(1) + '%';
        };
        const bar = h('div', { class: 'vc-tape' });
        if (isNum(actual)) bar.append(h('span', { class: 'vc-tape__fill', style: '--actual: ' + position(actual) }));
        const mark = h('span', { class: 'vc-tape__target', hidden: !isNum(target) });
        if (isNum(target)) mark.style.setProperty('--target', position(target));
        bar.append(mark);

        return {
            el: h('div', { class: 'rm-tape', 'aria-hidden': 'true' },
                bar,
                h('div', { class: 'vc-tape__scale' },
                    h('span', { text: String(TAPE_RANGE.min) }),
                    h('span', { text: String((TAPE_RANGE.min + TAPE_RANGE.max) / 2) }),
                    h('span', { text: TAPE_RANGE.max + ' °C' }))),
            setTarget(value) {
                mark.hidden = false;
                mark.style.setProperty('--target', position(value));
            },
        };
    }

    function controlRow(label, control, iconName) {
        return h('div', { class: 'rm-control' },
            h('span', { class: 'vc-label rm-control__label' }, iconName ? icon(iconName) : null, label),
            control);
    }

    // Child lock of a radiator thermostat, switched without asking
    function childLockSwitch(device) {
        const input = h('input', { type: 'checkbox', checked: device.features.child_lock === 'active' });
        const label = h('label', { class: 'vc-switch rm-lock' },
            h('span', { class: 'vc-label rm-control__label' }, icon('lock'), 'Kindersicherung'),
            input,
            h('span', { class: 'vc-switch__track' }));
        const describe = () => {
            label.title = 'Kindersicherung ' + (input.checked ? 'deaktivieren' : 'aktivieren');
        };

        input.addEventListener('change', async () => {
            const active = input.checked;
            input.disabled = true;
            try {
                await toggleChildLock(device.accountId, device.installationId, device.gatewaySerial, device.deviceId, active);
                showSuccess('Kindersicherung ' + (active ? 'aktiviert' : 'deaktiviert'));
                scheduleReload();
            } catch (error) {
                input.checked = !active;
                showError('Fehler beim Umschalten der Kindersicherung: ' + error.message);
            } finally {
                input.disabled = false;
                describe();
            }
        });

        describe();
        return label;
    }

    // Battery or radio signal of a device with its level (good, medium, low)
    function healthItem(kind, value) {
        const battery = kind === 'battery';
        const level = battery ? getBatteryClass(value) : getSignalClass(value);
        const word = level !== 'low' ? null : !battery && value === 0 ? 'kein Signal' : 'schwach';
        return h('span', {
            class: 'rm-health__item',
            'data-level': level || 'none',
            title: battery ? 'Batterie' : 'Funksignal (Zigbee-LQI)',
        },
        icon(battery ? 'battery' : 'wifi'),
        h('span', { class: 'rm-health__label', text: battery ? 'Batterie' : 'Funk' }),
        h('span', { class: 'rm-health__value', text: isNum(value) ? number(value, 0) + ' %' : '–' }),
        word ? h('span', { class: 'rm-health__word', text: word }) : null);
    }

    function health(...items) {
        return h('div', { class: 'rm-health' }, items);
    }

    // ------------------------------------------------------------------
    // Cards
    // ------------------------------------------------------------------

    // options: { editor, sub: [nodes], chips: [nodes] }
    function cardHead(options) {
        const actions = h('div', { class: 'vc-card__actions' }, options.chips, options.editor.buttons);
        return h('div', { class: 'vc-card__head rm-head' },
            h('div', { class: 'rm-head__text' },
                options.editor.title,
                options.editor.input,
                h('div', { class: 'rm-head__sub' }, options.sub)),
            actions.childNodes.length ? actions : null);
    }

    function idTag(device) {
        return h('span', { class: 'rm-id', text: device.deviceId, title: 'Geräte-ID' });
    }

    function circuitChip(device) {
        const circuit = device.features.heating_circuit_id;
        return isNum(circuit) ? chip('HK ' + (circuit + 1), null, null, 'Heizkreis ' + (circuit + 1)) : null;
    }

    // parts: { head, body: [nodes], controls: [nodes], health: node, state }
    function card(kind, attrs, parts) {
        const controls = (parts.controls || []).filter(Boolean);
        const foot = h('div', { class: 'rm-card__foot' },
            controls.length ? h('div', { class: 'rm-controls' }, controls) : null,
            parts.health || null);
        return h('article', Object.assign({ class: 'vc-card rm-card rm-card--' + kind, 'data-state': parts.state || null }, attrs),
            parts.head,
            parts.body,
            foot.childNodes.length ? foot : null);
    }

    function renderRoomCard(room) {
        const names = roomNames(room);
        const hasTemp = isNum(room.temperature) && room.temperatureStatus === 'connected';
        const hasHumidity = isNum(room.humidity) && room.humidityStatus === 'connected';
        const hasCO2 = isNum(room.co2);
        const hasHeating = isNum(room.heatingSetpoint);
        const hasCooling = isNum(room.coolingSetpoint);
        const operatingState = room.operatingState || '';

        const stateChip = operatingState === 'heating' ? chip('Heizt', 'ok')
            : operatingState === 'energySaving' ? chip('Energiesparen', null, 'rm-leaf')
            : operatingState === 'cooling' ? chip('Kühlt', 'info')
            : null;

        const flags = [];
        if (room.windowOpen) flags.push(chip('Fenster offen', 'warn', 'rm-window'));
        if (room.condensationRisk) flags.push(chip('Kondensationsgefahr', 'error', 'water'));
        if (room.childLock === 'active') flags.push(chip('Kindersicherung', null, 'lock'));
        if (!hasTemp) flags.push(chip('Kein Sensor', null, null, 'Für diesen Raum meldet kein Sensor eine Temperatur'));

        const values = [readout('Ist', hasTemp ? number(room.temperature, 1) : null, '°C', 'xl')];
        if (hasHumidity) {
            values.push(readout('Luftfeuchte', number(room.humidity, 0), '%', 'sm', room.condensationRisk ? 'rm-alarm' : ''));
        }
        if (hasCO2) values.push(readout('CO₂', number(room.co2, 0), 'ppm', 'sm'));

        const scale = hasTemp || hasHeating ? tape(hasTemp ? room.temperature : null, hasHeating ? room.heatingSetpoint : null) : null;

        const controls = [];
        if (hasHeating) {
            controls.push(controlRow('Soll Heizen', stepper({
                label: 'Solltemperatur Heizen',
                value: room.heatingSetpoint,
                range: ROOM_RANGE,
                send: (value) => setRoomTemperature(room.accountId, room.installationId, room.gatewaySerial, room.roomId, value),
                done: (value) => 'Raumtemperatur auf ' + number(value, 1) + ' °C gesetzt',
                failed: 'Fehler beim Setzen der Raumtemperatur: ',
                changed: (value) => scale.setTarget(value),
            })));
        }
        if (hasCooling) {
            controls.push(controlRow('Soll Kühlen',
                h('span', { class: 'rm-setpoint' }, number(room.coolingSetpoint, 1), h('span', { class: 'rm-stepper__unit', text: '°C' }))));
        }

        return card('room', { 'data-room-id': room.roomId }, {
            state: room.condensationRisk ? 'alarm' : room.windowOpen ? 'warn' : null,
            head: cardHead({
                editor: nameEditor({
                    tag: 'h3',
                    titleClass: 'vc-card__title',
                    shown: names.shown,
                    value: names.edit,
                    label: 'Name des Raums',
                    save: (name) => setRoomName(room.accountId, room.installationId, room.roomId, name),
                    done: 'Raumname geändert zu: ',
                    failed: 'Fehler beim Ändern des Raumnamens: ',
                }),
                sub: [room.roomTypeDE || null, 'Raum ' + room.roomId, names.other ? 'in ViCare: ' + names.other : null].filter(Boolean).join(' · '),
                chips: stateChip,
            }),
            body: [
                h('div', { class: 'rm-values' }, values),
                scale ? scale.el : null,
                flags.length ? h('div', { class: 'rm-flags' }, flags) : null,
            ],
            controls,
        });
    }

    function renderClimateSensorCard(device) {
        return card('sensor', { 'data-device-id': device.deviceId }, {
            head: cardHead({ editor: deviceNameEditor(device, 'h3', 'vc-card__title'), sub: idTag(device) }),
            body: h('div', { class: 'rm-values' },
                readout('Temperatur', isNum(device.features.temperature) ? number(device.features.temperature, 1) : null, '°C'),
                readout('Luftfeuchte', isNum(device.features.humidity) ? number(device.features.humidity, 0) : null, '%', 'sm')),
            health: health(healthItem('battery', device.battery), healthItem('signal', device.signalStrength)),
        });
    }

    // E3 room sensors usually report temperature and humidity via the room (rooms.N.sensors.*), not as device features
    function renderClimateSensorE3Card(device) {
        const hasTemp = isNum(device.features.temperature);
        const hasHumidity = isNum(device.features.humidity);
        const body = hasTemp || hasHumidity
            ? h('div', { class: 'rm-values' },
                hasTemp ? readout('Temperatur', number(device.features.temperature, 1), '°C') : null,
                hasHumidity ? readout('Luftfeuchte', number(device.features.humidity, 0), '%', hasTemp ? 'sm' : '') : null)
            : [
                h('dl', { class: 'vc-kv' }, kvRow('Modell', device.modelId)),
                h('p', { class: 'vc-card__note', text: 'Die Messwerte dieses Sensors stehen beim zugehörigen Raum.' }),
            ];

        return card('sensor', { 'data-device-id': device.deviceId }, {
            head: cardHead({ editor: deviceNameEditor(device, 'h3', 'vc-card__title'), sub: idTag(device) }),
            body,
            health: health(healthItem('battery', device.battery), healthItem('signal', device.signalStrength)),
        });
    }

    function renderRadiatorThermostatCard(device) {
        const features = device.features;
        const hasTemp = isNum(features.temperature);
        const hasSetpoint = isNum(features.trv_setpoint);
        const hasValve = isNum(features.valve_position);
        const valve = hasValve ? Math.round(features.valve_position) : null;
        const scale = tape(hasTemp ? features.temperature : null, hasSetpoint ? features.trv_setpoint : null);

        return card('thermostat', { 'data-device-id': device.deviceId }, {
            head: cardHead({
                editor: deviceNameEditor(device, 'h3', 'vc-card__title'),
                sub: idTag(device),
                chips: circuitChip(device),
            }),
            body: [
                h('div', { class: 'rm-values' }, readout('Ist', hasTemp ? number(features.temperature, 1) : null, '°C')),
                scale.el,
                h('div', { class: 'rm-valve' },
                    h('span', { class: 'vc-label', text: 'Ventil' }),
                    h('div', { class: 'vc-meter' }, h('span', { style: '--value: ' + (hasValve ? Math.max(0, Math.min(100, valve)) : 0) + '%' })),
                    h('span', { class: 'rm-valve__value' + (hasValve ? '' : ' is-missing'), text: hasValve ? number(valve, 0) + ' %' : '–' })),
            ],
            controls: [
                controlRow('Soll', stepper({
                    label: 'Solltemperatur',
                    value: features.trv_setpoint,
                    range: TRV_RANGE,
                    send: (value) => setTRVTemperature(device.accountId, device.installationId, device.gatewaySerial, device.deviceId, value),
                    done: (value) => 'Temperatur auf ' + number(value, 1) + ' °C gesetzt',
                    failed: 'Fehler beim Setzen der Temperatur: ',
                    changed: (value) => scale.setTarget(value),
                })),
                childLockSwitch(device),
            ],
            health: health(healthItem('battery', device.battery), healthItem('signal', device.signalStrength)),
        });
    }

    function renderFloorThermostatCard(device) {
        const features = device.features;
        const mode = features.operating_mode || '';
        const details = [];
        if (isNum(features.damage_protection_threshold)) {
            details.push(kvRow('Max. Vorlauf', compact(features.damage_protection_threshold), '°C'));
        } else {
            details.push(kvRow('Max. Vorlauf', '–'));
        }
        if (isNum(features.condensation_threshold)) {
            details.push(kvRow('Kondensationsschwelle', compact(features.condensation_threshold), '%'));
        } else {
            details.push(kvRow('Kondensationsschwelle', '–'));
        }

        // Time of the last radio message of the device
        const received = device.lqiTimestamp ? new Date(device.lqiTimestamp) : null;
        if (received && !isNaN(received)) {
            details.push(h('div', { class: 'vc-kv__row', title: 'Zuletzt empfangene Daten' },
                h('dt', { text: 'Zuletzt empfangen' }),
                h('dd', { text: received.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) })));
        }

        return card('floor', { 'data-device-id': device.deviceId }, {
            head: cardHead({
                editor: nameEditor({ tag: 'h3', titleClass: 'vc-card__title', shown: device.name }),
                sub: idTag(device),
                chips: [
                    circuitChip(device),
                    chip(mode ? translateMode(mode) : '–', mode === 'cooling' ? 'info' : null, null, 'Betriebsart'),
                ],
            }),
            body: [
                h('div', { class: 'rm-values' },
                    readout('Vorlauf', isNum(features.supply_temperature) ? number(features.supply_temperature, 1) : null, '°C')),
                h('dl', { class: 'vc-kv' }, details),
            ],
            health: health(healthItem('signal', device.signalStrength)),
        });
    }

    function renderDeviceCard(device) {
        switch (device.category) {
        case 'climate_sensors':
            return renderClimateSensorCard(device);
        case 'climate_sensors_e3':
            return renderClimateSensorE3Card(device);
        case 'radiator_thermostats':
            return renderRadiatorThermostatCard(device);
        case 'floor_thermostats':
            return renderFloorThermostatCard(device);
        default:
            return null;
        }
    }

    // ------------------------------------------------------------------
    // Rows of the technical devices
    // ------------------------------------------------------------------

    // options: { editor, lamp, sub: [texts], value: node }
    function deviceRow(device, options) {
        const sub = h('span', { class: 'vc-row__sub' }, idTag(device));
        options.sub.filter(Boolean).forEach((text) => sub.append(' · ', text));

        return h('div', { class: 'vc-row rm-row', 'data-device-id': device.deviceId },
            options.lamp ? h('span', { class: 'vc-lamp', 'data-state': options.lamp }) : null,
            h('span', { class: 'vc-row__main' }, options.editor.title, options.editor.input, sub),
            options.value || null,
            options.editor.buttons.length ? h('span', { class: 'rm-row__actions' }, options.editor.buttons) : null);
    }

    function renderRepeaterRow(device) {
        // A repeater that reports a radio signal is reachable
        const online = isNum(device.signalStrength) && device.signalStrength > 0;
        return deviceRow(device, {
            editor: deviceNameEditor(device, 'span', 'vc-row__title'),
            lamp: online ? 'on' : 'off',
            sub: [online ? 'Online' : 'Kein Signal'],
            value: health(healthItem('signal', device.signalStrength)),
        });
    }

    function renderRoomControlRow(device, showGateway) {
        return deviceRow(device, {
            editor: nameEditor({ tag: 'span', titleClass: 'vc-row__title', shown: device.name }),
            sub: ['Raumsteuerung', device.modelId, showGateway ? 'Gateway ' + device.gatewaySerial : null],
        });
    }

    function renderGenericRow(device, showGateway) {
        const items = [];
        if (isNum(device.battery)) items.push(healthItem('battery', device.battery));
        if (isNum(device.signalStrength)) items.push(healthItem('signal', device.signalStrength));
        return deviceRow(device, {
            editor: nameEditor({ tag: 'span', titleClass: 'vc-row__title', shown: device.name }),
            sub: ['Modell ' + device.modelId, 'Typ ' + device.deviceType, showGateway ? 'Gateway ' + device.gatewaySerial : null],
            value: items.length ? health(items) : null,
        });
    }

    function renderDeviceRow(device, showGateway) {
        switch (device.category) {
        case 'repeaters':
            return renderRepeaterRow(device);
        case 'room_control':
            return renderRoomControlRow(device, showGateway);
        default:
            return renderGenericRow(device, showGateway);
        }
    }

    // ------------------------------------------------------------------
    // Page parts
    // ------------------------------------------------------------------

    function section(id, title, iconName, count, hint, body) {
        return h('section', { class: 'vc-section', id },
            h('div', { class: 'vc-section__head' },
                icon(iconName),
                h('h2', { class: 'vc-section__title', text: title }),
                count === null ? null : h('span', { class: 'vc-chip', text: String(count), title: 'Anzahl' }),
                hint ? h('span', { class: 'vc-section__hint', text: hint }) : null),
            body);
    }

    function grid(cards, compactCards) {
        return h('div', { class: 'rm-grid' + (compactCards ? ' rm-grid--compact' : '') }, cards);
    }

    function retryButton(text) {
        const button = h('button', { type: 'button', class: 'vc-btn' }, icon('refresh'), h('span', { text }));
        button.addEventListener('click', () => loadSmartClimateDevices());
        return button;
    }

    // What the page shows once rooms and devices exist
    function emptyCard(title, paragraphs, action) {
        const item = (iconName, strong, text) => h('li', { class: 'vc-statecard__item' },
            icon(iconName),
            h('span', {}, h('strong', { text: strong }), h('span', { text })));

        return h('div', { class: 'vc-card vc-statecard vc-statecard--preview' },
            h('div', { class: 'vc-statecard__lead' },
                icon('rooms'),
                h('h2', { class: 'vc-statecard__title', text: title }),
                paragraphs.map((text) => h('p', { class: 'vc-statecard__text', text })),
                action ? h('div', { class: 'vc-statecard__actions' }, action) : null),
            h('div', { class: 'vc-statecard__preview' },
                h('div', { class: 'vc-label', text: 'Das erscheint hier' }),
                h('ul', { class: 'vc-statecard__list' },
                    item('thermometer', 'Temperatur je Raum', 'Istwert und Sollwert, verstellbar in Schritten von 0,5 °C'),
                    item('water', 'Raumklima', 'Luftfeuchte, CO₂, offene Fenster und Kondensationsgefahr'),
                    item('rm-radiator', 'Thermostate und Sensoren', 'Ventilstellung, Kindersicherung, Batterie und Funksignal'))));
    }

    // Room colder than its heating setpoint by more than the thermostats' usual swing
    function belowSetpoint(room) {
        return isNum(room.temperature) && room.temperatureStatus === 'connected' && isNum(room.heatingSetpoint)
            && room.temperature < room.heatingSetpoint - 0.3;
    }

    // Tooltip of the rooms lamp: each room with actual and set temperature and the demand it reports
    function roomList(rooms) {
        const demandWords = { heating: 'heizt', cooling: 'kühlt', energySaving: 'Energiesparen' };
        return 'Ist / Soll und gemeldeter Bedarf:\n' + byName(rooms).map((room) => {
            const actual = isNum(room.temperature) && room.temperatureStatus === 'connected' ? number(room.temperature, 1) : '–';
            const target = isNum(room.heatingSetpoint) ? number(room.heatingSetpoint, 1) : '–';
            const demand = room.operatingState ? demandWords[room.operatingState] || room.operatingState : 'keiner gemeldet';
            return roomNames(room).shown + ': ' + actual + ' / ' + target + ' °C, ' + demand;
        }).join('\n');
    }

    // Tooltip of a lamp: what counts as weak, then each device with its value, weakest first
    function weakList(rule, list, key) {
        return rule + ':\n' + list.slice().sort((a, b) => a[key] - b[key])
            .map((device) => device.name + ' ' + number(device[key], 0) + ' %').join('\n');
    }

    function renderLamps(rooms, devices) {
        const lamps = [];
        const several = (list, one, many) => (list.length === 1 ? one(list[0]) : list.length + ' ' + many);

        if (rooms.length) {
            // Demand as the rooms report it (rooms.N.operating.state, demand). Not every system reports
            // "heating" while the valves are open (#307): without it the lamp tells rooms below their
            // setpoint, from temperature and setpoint, and claims nothing about the demand.
            const heating = rooms.filter((room) => room.operatingState === 'heating').length;
            const cooling = rooms.filter((room) => room.operatingState === 'cooling').length;
            const below = rooms.filter(belowSetpoint);
            const count = rooms.length === 1 ? '1 Raum' : rooms.length + ' Räume';
            let demand = count + (below.length ? ', ' + below.length + ' unter Soll' : ', alle auf Soll');
            if (heating && cooling) demand = heating + ' heizen, ' + cooling + ' kühlen';
            else if (heating) demand = heating + ' von ' + rooms.length + (heating === 1 ? ' heizt' : ' heizen');
            else if (cooling) demand = cooling + ' von ' + rooms.length + (cooling === 1 ? ' kühlt' : ' kühlen');
            lamps.push({ label: 'Räume', state: heating || cooling || below.length ? 'on' : 'off', value: demand, title: roomList(rooms) });

            const open = rooms.filter((room) => room.windowOpen);
            lamps.push({
                label: 'Fenster',
                state: open.length ? 'warn' : 'off',
                value: open.length ? several(open, (room) => roomNames(room).shown + ' offen', 'offen') : 'Alle geschlossen',
            });

            const damp = rooms.filter((room) => room.condensationRisk);
            lamps.push({
                label: 'Kondensation',
                state: damp.length ? 'alarm' : 'off',
                value: damp.length ? several(damp, (room) => 'Gefahr: ' + roomNames(room).shown, 'Räume gefährdet') : 'Keine Gefahr',
            });
        }

        const batteries = devices.filter((device) => isNum(device.battery));
        if (batteries.length) {
            const low = batteries.filter((device) => getBatteryClass(device.battery) === 'low');
            lamps.push({
                label: 'Batterien',
                state: low.length ? 'warn' : 'on',
                value: low.length ? several(low, (device) => device.name + ' ' + number(device.battery, 0) + ' %', 'von ' + batteries.length + ' schwach') : 'In Ordnung',
                title: low.length ? weakList('Schwache Batterie (20 % oder weniger)', low, 'battery') : undefined,
            });
        }

        const signals = devices.filter((device) => isNum(device.signalStrength));
        if (signals.length) {
            const low = signals.filter((device) => getSignalClass(device.signalStrength) === 'low');
            lamps.push({
                label: 'Funk',
                state: low.length ? 'warn' : 'on',
                value: low.length ? several(low, (device) => device.name + ' ' + number(device.signalStrength, 0) + ' %', 'von ' + signals.length + ' schwach') : 'In Ordnung',
                title: low.length ? weakList('Schwaches Zigbee-Signal (' + SIGNAL_WEAK + ' % oder weniger)', low, 'signalStrength') : undefined,
            });
        }

        const box = $('rmLamps');
        box.textContent = '';
        box.hidden = !lamps.length;
        lamps.forEach((lamp) => box.append(lampbox(lamp)));
    }

    // Jump marks appear when the page has enough sections to scroll through
    function renderAnchors(sections) {
        const nav = $('rmAnchors');
        nav.textContent = '';
        nav.hidden = sections.length < 3;
        sections.forEach((entry) => nav.append(h('a', { href: '#' + entry.id, text: entry.label })));
        markAnchor();
    }

    function markAnchor() {
        const nav = $('rmAnchors');
        if (nav.hidden) return;

        const links = Array.from(nav.querySelectorAll('a'));
        const line = nav.getBoundingClientRect().bottom + 40;
        let active = links[0];
        links.forEach((link) => {
            const target = document.getElementById(link.getAttribute('href').slice(1));
            if (target && target.getBoundingClientRect().top <= line) active = link;
        });
        // The last section may be too short to reach the top
        if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) active = links[links.length - 1];

        links.forEach((link) => {
            if (link === active) link.setAttribute('aria-current', 'true');
            else link.removeAttribute('aria-current');
        });
    }

    function renderSmartClimateDevices(devicesData, roomsData, roomsError) {
        const contentDiv = $('smartclimateContent');
        const categories = ((devicesData && devicesData.categories) || []).filter((category) => category.devices && category.devices.length);
        const rooms = (roomsData && roomsData.rooms) || [];
        const devices = categories.flatMap((category) => category.devices);
        devices.forEach((device) => { device.features = device.features || {}; });

        const parts = [];
        const anchors = [];
        const add = (id, label, element) => {
            parts.push(element);
            anchors.push({ id, label });
        };

        if (roomsError) {
            parts.push(h('div', { class: 'vc-alert', 'data-tone': 'warn' },
                icon('alert'),
                h('span', { text: 'Die Räume konnten nicht geladen werden (' + roomsError + '). Die Geräte werden trotzdem angezeigt.' })));
        }

        if (!categories.length && !rooms.length) {
            if (!roomsError) {
                parts.push(emptyCard('Keine SmartClimate-Geräte oder Räume gefunden', [
                    'Für dieses Haus meldet die Viessmann-API weder eine Raumsteuerung noch Funkgeräte wie Heizkörper-Thermostate, Klimasensoren oder Repeater.',
                    'Geräte und Räume werden in der ViCare-App eingerichtet. Danach erscheinen sie hier von selbst, spätestens nach einigen Minuten.',
                ], retryButton('Erneut prüfen')));
            }
        } else if (rooms.length) {
            const sortedRooms = byName(rooms);
            add('rm-sec-rooms', 'Räume', section('rm-sec-rooms', 'Räume', 'rooms', sortedRooms.length, null,
                grid(sortedRooms.map((room) => renderRoomCard(room)))));
        } else if (!roomsError) {
            const hasRoomControl = devices.some((device) => device.category === 'room_control');
            parts.push(section('rm-sec-rooms', 'Räume', 'rooms', 0, null, emptyCard('Noch keine Räume eingerichtet', [
                hasRoomControl
                    ? 'Die Raumsteuerung dieser Anlage ist verbunden, meldet aber noch keine Räume.'
                    : 'Diese Anlage hat keine Raumsteuerung, die Räume meldet. Die Funkgeräte stehen weiter unten.',
                'Räume entstehen in der ViCare-App, sobald dort Heizkörper-Thermostate, Fußboden-Thermostate oder Klimasensoren einem Raum zugeordnet sind. Danach erscheinen sie hier von selbst, spätestens nach einigen Minuten.',
            ], retryButton('Erneut prüfen'))));
        }

        // Thermostats and sensors: one section of cards per category
        const keyOf = (category) => category.devices[0].category;
        CARD_CATEGORIES.forEach((key) => {
            categories.filter((category) => keyOf(category) === key).forEach((category) => {
                const id = 'rm-sec-' + key;
                add(id, category.name, section(id, category.name, CATEGORY_ICONS[key], category.devices.length, null,
                    grid(category.devices.map((device) => renderDeviceCard(device)), COMPACT_CATEGORIES.indexOf(key) !== -1)));
            });
        });

        // Everything else is technical: one list per category
        const system = categories.filter((category) => CARD_CATEGORIES.indexOf(keyOf(category)) === -1);
        if (system.length) {
            const systemDevices = system.flatMap((category) => category.devices);
            const showGateway = new Set(systemDevices.map((device) => device.gatewaySerial)).size > 1;
            add('rm-sec-system', 'Zentrale und Funknetz', section('rm-sec-system', 'Zentrale und Funknetz', 'gateway', systemDevices.length,
                system.map((category) => category.name).join(', '),
                h('div', { class: 'rm-grid rm-grid--lists' }, system.map((category) => h('div', { class: 'vc-card rm-list', 'data-category': keyOf(category) },
                    h('div', { class: 'vc-card__head' },
                        icon(CATEGORY_ICONS[keyOf(category)] || 'more'),
                        h('h3', { class: 'vc-card__title', text: category.name }),
                        h('span', { class: 'vc-chip', text: String(category.devices.length), title: 'Anzahl' })),
                    h('div', { class: 'vc-rows' }, category.devices.map((device) => renderDeviceRow(device, showGateway))))))));
        }

        contentDiv.textContent = '';
        contentDiv.append(...parts);
        renderLamps(rooms, devices);
        renderAnchors(anchors);
    }

    function renderLoading() {
        $('rmLamps').hidden = true;
        $('rmAnchors').hidden = true;
        const contentDiv = $('smartclimateContent');
        contentDiv.textContent = '';
        contentDiv.append(h('div', { class: 'rm-loading', role: 'status' },
            h('span', { class: 'vc-spinner' }),
            h('span', { text: 'Lade Räume und SmartClimate-Geräte …' })));
    }

    function renderError(message) {
        $('rmLamps').hidden = true;
        $('rmAnchors').hidden = true;
        const contentDiv = $('smartclimateContent');
        contentDiv.textContent = '';
        contentDiv.append(h('div', { class: 'vc-alert rm-error', 'data-tone': 'error', role: 'alert' },
            icon('alert'),
            h('span', { class: 'rm-error__text', text: 'Fehler beim Laden der Daten: ' + message }),
            retryButton('Erneut versuchen')));
    }

    // No house: nothing is connected yet, or the list of houses could not be loaded
    function renderNoHouse(structure) {
        $('rmLamps').hidden = true;
        $('rmAnchors').hidden = true;
        const failed = structure && structure.error;
        const contentDiv = $('smartclimateContent');
        contentDiv.textContent = '';
        contentDiv.append(h('div', { class: 'vc-card vc-statecard rm-nohouse' },
            h('div', { class: 'vc-statecard__lead' },
                icon(failed ? 'alert' : 'rooms'),
                h('h2', { class: 'vc-statecard__title', text: failed ? 'Die Anlagen konnten nicht geladen werden' : 'Noch keine Anlage verbunden' }),
                h('p', { class: 'vc-statecard__text', text: failed
                    ? 'Meldung: ' + structure.error
                    : 'Verbinde ein ViCare-Konto, dann erscheinen hier die Räume, Thermostate und Sensoren.' }),
                h('div', { class: 'vc-statecard__actions' },
                    h('a', { class: 'vc-btn vc-btn--primary', href: '/accounts', text: 'Konto einrichten' })))));
    }

    function updateLastUpdate() {
        const now = new Date();
        const stamp = $('lastUpdate');
        stamp.textContent = 'Stand ' + now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
        stamp.title = 'Letzte Aktualisierung: ' + now.toLocaleTimeString('de-DE');
    }

    function setBusy(busy) {
        const refresh = $('refreshBtn');
        refresh.disabled = busy;
        refresh.classList.toggle('is-busy', busy);
    }

    // ------------------------------------------------------------------
    // Loading
    // ------------------------------------------------------------------

    // keepContent: the page stays as it is until the new values have arrived
    async function loadSmartClimateDevices(keepContent) {
        const current = ++run;
        clearTimeout(reloadTimer);
        setBusy(true);

        const structure = await window.ViCockpit.ready;
        if (current !== run) return;

        // The shell knows the house; ?installationId= has priority there. Without a
        // list of houses the parameter of the URL is still tried.
        const house = window.ViCockpit.house();
        currentInstallationId = house ? house.installationId : urlInstallationId;
        $('currentInstallation').textContent = house
            ? (house.name || house.location || 'Installation ' + house.installationId)
            : (currentInstallationId ? 'Installation ' + currentInstallationId : 'Räume');
        $('installationLocation').textContent = house && house.name && house.location ? house.location : '';

        if (!currentInstallationId) {
            renderNoHouse(structure);
            setBusy(false);
            return;
        }

        const contentDiv = $('smartclimateContent');
        if (!keepContent || !contentDiv.querySelector('.vc-section')) renderLoading();

        try {
            // Load devices and rooms in parallel
            const query = '?installationId=' + encodeURIComponent(currentInstallationId);
            const [devicesResponse, roomsResponse] = await Promise.all([
                fetch('/api/smartclimate/devices' + query),
                fetch('/api/rooms' + query),
            ]);
            if (!devicesResponse.ok) {
                throw new Error('API Fehler (Devices): ' + devicesResponse.status);
            }

            const devicesData = await devicesResponse.json();
            let roomsData = null;
            let roomsError = null;
            // Rooms are optional: without them the devices are still shown
            if (roomsResponse.ok) {
                roomsData = await roomsResponse.json();
            } else {
                console.warn('Could not load rooms:', roomsResponse.status);
                roomsError = 'HTTP ' + roomsResponse.status;
            }
            if (current !== run) return;

            renderSmartClimateDevices(devicesData, roomsData, roomsError);
            updateLastUpdate();
        } catch (error) {
            if (current !== run) return;
            showError('Fehler beim Laden der Daten: ' + error.message);
            renderError(error.message);
        } finally {
            if (current === run) setBusy(false);
        }
    }

    // ------------------------------------------------------------------
    // Start
    // ------------------------------------------------------------------

    $('refreshBtn').addEventListener('click', () => loadSmartClimateDevices(true));

    // The house is switched in the navigation, without loading the page again
    window.ViCockpit.onHouseChange((house) => {
        history.replaceState(null, '', window.location.pathname + '?installationId=' + encodeURIComponent(house.installationId));
        loadSmartClimateDevices();
    });

    let anchorFrame = 0;
    window.addEventListener('scroll', () => {
        if (anchorFrame) return;
        anchorFrame = requestAnimationFrame(() => {
            anchorFrame = 0;
            markAnchor();
        });
    }, { passive: true });

    loadSmartClimateDevices();
})();
