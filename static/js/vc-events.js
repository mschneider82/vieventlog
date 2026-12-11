// ViCockpit event log (/events): the messages of all houses, as a timeline of the
// operating states and as a list.
// Events come from /api/events (Viessmann cloud plus the local archive), houses and
// devices from /api/devices and from the shell (window.ViCockpit). Period, device, kind
// and search filter both views; a section zoomed in the timeline narrows the list.
(function () {
    'use strict';
    const { h, icon, toast, lampbox, token } = window.ViCockpit;

    if (!window.ViCockpit) return;

    const DateTime = window.luxon.DateTime;

    const PAGE_SIZE = 100;
    const AUTO_REFRESH_MS = 60 * 1000;
    const SAVED_FEEDBACK_MS = 2000;
    const SEARCH_DELAY_MS = 150;
    const REDRAW_DELAY_MS = 120;
    const DAY_MS = 24 * 60 * 60 * 1000;
    const MINUTE_MS = 60 * 1000;

    // Periods of the filter in days. The last one shows everything the server returns
    const PERIODS = [0.25, 1, 3, 7, 14, 30, 90, 365];
    const ALL_DAYS = 365;
    const DEFAULT_DAYS = 1;
    const PERIOD_NOTES = {
        0.25: 'in 6 Stunden', 1: 'in 24 Stunden', 3: 'in 3 Tagen', 7: 'in 7 Tagen',
        14: 'in 14 Tagen', 30: 'in 30 Tagen', 90: 'in 90 Tagen', 365: 'in einem Jahr',
    };
    const KINDS = ['all', 'status', 'fault', 'active'];

    // Value of the device filter for a whole house; a device is "<installation>_<device>_<model>"
    const HOUSE_PREFIX = 'installation:';

    // Selection of the states shown in the timeline: { "<code>": true|false, ... }
    const STORAGE_KEY = 'vicare_timeline_filters';

    // ------------------------------------------------------------------
    // States of the timeline
    // ------------------------------------------------------------------

    // Hot water while heating is not a code of the API: it is derived from S.125 and the valve
    const WARMWATER = 'S.125-WARMWATER';

    // [code, label, description, colour token without "--color-", shade]
    // Shades give one hue several steps: 0 full, 1 lighter, 2 lightest.
    const TYPE_GROUPS = [
        { title: 'Wärmepumpe', types: [
            ['S.125', 'Heizen', 'Wärmepumpe im Heizbetrieb', 'heating', 0],
            [WARMWATER, 'WW-Bereitung', 'Warmwasserbereitung aktiv', 'grid', 0],
            ['S.126', 'Kühlen', 'Wärmepumpe im Kühlbetrieb', 'cooling', 0],
            ['S.123', 'Aus', 'Wärmepumpe ausgeschaltet', 'neutral', 0],
            ['S.124', 'Vorlauf', 'Wärmepumpe Vorlaufphase', 'pv', 0],
            ['S.129', 'Nachlauf', 'Wärmepumpe Nachlaufphase', 'pv', 2],
        ] },
        { title: 'Abtauen und Frostschutz', types: [
            ['S.127', 'Abtau-Vorb.', 'Wärmepumpe: Abtauen vorbereiten', 'accent', 2],
            ['S.128', 'Abtauen', 'Wärmepumpe im Abtaubetrieb', 'accent', 0],
            ['I.135', 'Abtauen Regelbetrieb', 'Abtauen aktiv im Regelbetrieb', 'accent-2', 0],
            ['S.176', 'Abtauen Anfr.', 'Wärmepumpenregelung: Abtauen angefordert', 'accent-2', 2],
            ['S.432', 'Abtauen Lüfter', 'Abtauung des Lüfters aktiv', 'info', 2],
            ['S.187', 'Frostschutz', 'Passiver Frostschutz Wärmepumpe eingeschaltet', 'cooling', 2],
        ] },
        { title: 'Ventilposition', types: [
            ['S.112', 'V-Init', 'Ventil initialisiert', 'neutral', 2],
            ['S.113', 'V→WW', 'Ventil schaltet zu Warmwasser', 'grid', 2],
            ['S.114', 'V→HK1', 'Ventil schaltet zu Heizkreis 1', 'heating', 2],
            ['S.115', 'V-WW', 'Ventil in Warmwasser-Position', 'grid', 0],
            ['S.116', 'V-HK1', 'Ventil in Heizkreis 1 Position', 'heating', 0],
            ['S.117', 'V-HK2', 'Ventil in Heizkreis 2 Position', 'warn', 0],
            ['S.118', 'V-Puffer', 'Ventil in Pufferspeicher-Position', 'ok', 0],
            ['S.134', 'V-Leerlauf', 'Ventil im Leerlauf', 'neutral', 0],
            ['S.135', 'V-Abtauen', 'Ventil in Abtau-Position', 'accent', 0],
            ['S.136', 'V-Raumheizung', 'Ventil in Raumheizungs-Position', 'pv', 0],
        ] },
        { title: 'Smart Grid', types: [
            ['S.427', '§14a EnWG', 'Leistungsbegrenzung durch Netzbetreiber nach §14a EnWG', 'warn', 0],
            ['S.120', 'SG Normal', 'Smart Grid: Normalbetrieb', 'ok', 0],
            ['S.121', 'SG Empfohlen', 'Smart Grid: Empfohlener Betrieb', 'info', 0],
        ] },
        { title: 'Zusatzheizung und Anforderung', types: [
            ['S.131', 'Zusatz Stufe 1', 'Heizwasser-Durchlauferhitzer: Stufe 1 aktiv', 'warn', 2],
            ['S.132', 'Zusatz Stufe 2', 'Heizwasser-Durchlauferhitzer: Stufe 2 aktiv', 'warn', 1],
            ['S.133', 'Zusatz Stufe 3', 'Heizwasser-Durchlauferhitzer: Stufe 3 aktiv', 'warn', 0],
            ['I.56', 'Ext. Anforderung', 'Externe Wärmeanforderung aktiv', 'info', 0],
            ['I.120', 'Silentmode', 'Geräuschreduzierter Betrieb Kältekreis aktiviert', 'grid', 2],
        ] },
        { title: 'Lüftung und Feuchte', types: [
            ['S.168', 'Bypass offen', 'Lüftungsbypass geöffnet', 'ok', 0],
            ['S.169', 'Bypass zu', 'Lüftungsbypass geschlossen', 'neutral', 2],
            ['I.121', 'Feuchte HK1', 'Feuchteanbauschalter Heizkreis 1 aktiv', 'heating', 2],
            ['I.122', 'Feuchte HK2', 'Feuchteanbauschalter Heizkreis 2 aktiv', 'ok', 2],
        ] },
        // Events without a duration, drawn as markers. "other" stands for every event type
        // and every code that is not listed here.
        { title: 'Einzelereignisse', types: [
            ['gateway-online', 'Gateway online', 'Gateway wieder erreichbar', 'ok', 0],
            ['gateway-offline', 'Gateway offline', 'Gateway nicht erreichbar', 'error', 0],
            ['feature-changed', 'Wert geändert', 'Ein Wert oder eine Einstellung wurde geändert', 'info', 0],
            ['firmware-update-status', 'Firmware-Update', 'Stand eines Firmware-Updates', 'grid', 0],
            ['other', 'Sonstige', 'Übrige Ereignisse und Codes ohne eigene Farbe', 'neutral', 0],
        ] },
    ];

    const TYPES = {};
    TYPE_GROUPS.forEach((group) => group.types.forEach(([code, label, description, color, shade]) => {
        TYPES[code] = { code, label, description, color, shade };
    }));

    const POINT_TYPES = ['gateway-online', 'gateway-offline', 'feature-changed', 'firmware-update-status'];
    const VALVE_CODES = new Set(['S.112', 'S.113', 'S.114', 'S.115', 'S.116', 'S.117', 'S.118', 'S.134', 'S.135', 'S.136']);
    // Valve positions that end the hot water preparation
    const WARMWATER_END = new Set(['S.116', 'S.117', 'S.118', 'S.134', 'S.135', 'S.136']);
    const GRID_CODES = new Set(['S.427', 'S.120', 'S.121']);
    // Never drawn: duplicates of other codes and "inactive" messages
    const BLACKLIST = new Set([
        'I.114',  // Smart Grid normal operation, same as S.120
        'I.115',  // Smart Grid recommended operation, same as S.121
        'S.1',    // System switched on
        'S.217',  // Flow heater stage 1 inactive
        'S.218',  // Flow heater stage 2 inactive
        'S.219',  // Flow heater stage 3 inactive
    ]);

    const SHADES = [1, 0.72, 0.45];
    const POINT_MINUTES = 5;
    const VALUE_TAIL = 35;

    // Chart geometry
    const NARROW_PX = 768;
    const ROW_PX = 44;
    const CHART_TOP = 40;
    const CHART_BOTTOM = 84;
    const BAR_SHARE = 0.62;
    const MIN_POINT_PX = 5;
    const LABEL_CHAR_PX = 6.5;

    const CATEGORIES = {
        fault: { label: 'Störung', tone: 'error' },
        error: { label: 'Fehler', tone: 'error' },
        warning: { label: 'Warnung', tone: 'warn' },
        status: { label: 'Status', tone: null },
        info: { label: 'Info', tone: null },
    };
    const EVENT_TYPE_LABELS = {
        'gateway-online': 'Gateway online',
        'gateway-offline': 'Gateway offline',
        'feature-changed': 'Wert geändert',
        'firmware-update-status': 'Firmware-Update',
    };

    const $ = (id) => document.getElementById(id);

    // ------------------------------------------------------------------
    // State
    // ------------------------------------------------------------------

    const filters = {
        days: DEFAULT_DAYS,
        device: 'all',
        type: 'all',
        search: '',
        // Shown states of the timeline, see STORAGE_KEY
        timelineTypes: {},
        // Section zoomed in the timeline: { start, end } in milliseconds, or null
        timeRange: null,
    };
    Object.keys(TYPES).forEach((code) => { filters.timelineTypes[code] = true; });

    let records = [];        // all loaded events, newest first: { event, time, key }
    let inPeriod = [];       // within the selected period
    let base = [];           // after device, kind and search: what the timeline shows
    let listed = [];         // base within the zoomed section: what the list shows
    let shownCount = 0;
    let lastDay = '';
    const openKeys = new Set();

    let installations = [];  // answer of /api/devices
    let loaded = false;
    let loading = false;
    let run = 0;
    let autoTimer = null;
    let searchTimer = null;
    let redrawTimer = null;
    let zoomTimer = null;
    let savedTimer = null;

    let chart = null;
    let chartRows = [];
    let chartItems = [];
    let palette = null;

    const lamps = new Map();

    // ------------------------------------------------------------------
    // Small helpers
    // ------------------------------------------------------------------

    function chip(text, tone, iconName, title) {
        return h('span', { class: 'vc-chip', 'data-tone': tone || null, title: title || null },
            iconName ? icon(iconName) : null, h('span', { text }));
    }

    function swatch(type) {
        return h('span', { class: 'vc-swatch', 'data-color': type.color, 'data-fade': type.shade || null });
    }

    function count(value) {
        return value.toLocaleString('de-DE');
    }

    function plural(value, one, many) {
        return count(value) + ' ' + (value === 1 ? one : many);
    }

    function formatTimestamp(timestamp) {
        if (!timestamp) return '–';
        const date = new Date(timestamp);
        if (isNaN(date.getTime())) return String(timestamp);
        return date.toLocaleString('de-DE', {
            year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
        });
    }

    function formatClock(time) {
        return isNaN(time) ? '–' : new Date(time).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }

    // Duration of a state, as short as it has to be to fit into a bar
    function formatDuration(minutes) {
        if (minutes < 1) return Math.round(minutes * 60) + 's';
        if (minutes < 60) return Math.round(minutes) + 'min';

        const days = Math.floor(minutes / 1440);
        const rest = minutes % 1440;
        let hours = Math.floor(rest / 60);
        let mins = Math.round(rest % 60);
        // 59.5 minutes round up to a full hour
        if (mins === 60) {
            hours += 1;
            mins = 0;
        }
        if (days > 0) return hours === 0 ? days + 'd' : days + 'd ' + hours + 'h';
        return mins === 0 ? hours + 'h' : hours + 'h ' + mins + 'min';
    }

    function categorize(event) {
        if (event.codeCategory === 'fault') return 'fault';
        if (event.codeCategory === 'status') return 'status';

        const type = (event.eventType || '').toLowerCase();
        if (['error', 'fail', 'fault', 'critical'].some((pattern) => type.includes(pattern))) return 'error';
        if (['warning', 'warn', 'alert'].some((pattern) => type.includes(pattern))) return 'warning';
        return 'info';
    }

    function isGatewayEvent(event) {
        return event.modelId === 'Unknown' && event.deviceId === '0';
    }

    function hasState(event) {
        return (event.active === true || event.active === false) && Boolean(event.errorCode);
    }

    // ------------------------------------------------------------------
    // Messages
    // ------------------------------------------------------------------

    // Question with two answers. Resolves with true when it was confirmed
    function confirmDialog(options) {
        return new Promise((resolve) => {
            const previous = document.activeElement;
            const ok = h('button', { type: 'button', class: 'vc-btn vc-btn--primary', text: options.ok });
            const cancel = h('button', { type: 'button', class: 'vc-btn is-push', text: 'Abbrechen' });
            const close = h('button', { type: 'button', class: 'vc-btn vc-btn--ghost vc-btn--icon vc-dialog__close', title: 'Schließen', 'aria-label': 'Schließen' }, icon('close'));
            const dialog = h('div', { class: 'vc-dialog ev-confirm' },
                h('div', { class: 'vc-dialog__panel', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'evConfirmTitle', 'aria-describedby': 'evConfirmText' },
                    h('div', { class: 'vc-dialog__head' },
                        h('h2', { class: 'vc-dialog__title', id: 'evConfirmTitle', text: options.title }),
                        close),
                    h('div', { class: 'vc-dialog__body' }, h('p', { id: 'evConfirmText', text: options.text })),
                    h('div', { class: 'vc-dialog__foot' }, cancel, ok)));

            const finish = (answer) => {
                document.removeEventListener('keydown', onKey, true);
                dialog.remove();
                if (previous && previous.focus) previous.focus();
                resolve(answer);
            };
            const onKey = (event) => {
                if (event.key !== 'Escape') return;
                event.stopPropagation();
                finish(false);
            };

            ok.addEventListener('click', () => finish(true));
            cancel.addEventListener('click', () => finish(false));
            close.addEventListener('click', () => finish(false));
            dialog.addEventListener('click', (event) => {
                if (event.target === dialog) finish(false);
            });
            document.addEventListener('keydown', onKey, true);

            document.body.append(dialog);
            ok.focus();
        });
    }

    // ------------------------------------------------------------------
    // Houses and devices
    // ------------------------------------------------------------------

    // Names of the devices as the shell knows them, by gateway and device id
    function deviceNames() {
        const names = new Map();
        window.ViCockpit.houses().forEach((house) => (house.areas || []).forEach((area) => (area.devices || []).forEach((device) => {
            names.set(device.gatewaySerial + '/' + device.deviceId, device.name);
        })));
        return names;
    }

    // { name, location } of an installation, from /api/devices or from the shell
    function houseOf(installationId) {
        const id = String(installationId);
        const listed = installations.find((entry) => String(entry.installationId) === id);
        const known = window.ViCockpit.houses().find((house) => String(house.installationId) === id);
        if (!listed && !known) return null;
        return {
            name: (listed && listed.description) || (known && known.name) || '',
            location: (listed && listed.location) || (known && known.location) || '',
        };
    }

    function houseLabel(installationId) {
        const house = houseOf(installationId);
        return (house && (house.name || house.location)) || 'Installation ' + installationId;
    }

    // Position of a house in the order of the shell; unknown houses follow at the end
    function houseOrder(installationId) {
        const id = String(installationId);
        let index = installations.findIndex((entry) => String(entry.installationId) === id);
        if (index === -1) index = window.ViCockpit.houses().findIndex((house) => String(house.installationId) === id);
        return index === -1 ? Number.MAX_SAFE_INTEGER : index;
    }

    function deviceKey(installationId, deviceId, modelId) {
        return installationId + '_' + deviceId + '_' + modelId;
    }

    // The device of /api/devices an event belongs to: these are the ones the heating page shows
    function listedDevice(event) {
        const installation = installations.find((entry) => String(entry.installationId) === String(event.installationId));
        if (!installation) return null;
        return (installation.devices || []).find((device) =>
            device.deviceId === event.deviceId && device.gatewaySerial === event.gatewaySerial) || null;
    }

    function dashboardUrl(device) {
        let url = '/dashboard?installationId=' + encodeURIComponent(device.installationId);
        if (device.deviceId) url += '&deviceId=' + encodeURIComponent(device.deviceId);
        if (device.gatewaySerial) url += '&gatewaySerial=' + encodeURIComponent(device.gatewaySerial);
        return url;
    }

    function renderDeviceSelect() {
        const select = $('deviceSelect');
        const option = (value, text) => h('option', { value, text });

        select.textContent = '';
        select.append(option('all', 'Alle Geräte'));

        installations.forEach((installation) => {
            const house = houseOf(installation.installationId);
            const name = houseLabel(installation.installationId);
            const group = h('optgroup', { label: house && house.location && house.location !== name ? name + ' – ' + house.location : name });

            if (installations.length > 1) group.append(option(HOUSE_PREFIX + installation.installationId, 'Alle Geräte des Hauses'));
            (installation.devices || []).forEach((device) => {
                const label = device.displayName || device.modelId;
                group.append(option(deviceKey(installation.installationId, device.deviceId, device.modelId),
                    device.deviceId === '0' ? label : label + ' (Gerät ' + device.deviceId + ')'));
            });
            select.append(group);
        });

        // A selection that no longer exists falls back to all devices
        const exists = Array.from(select.options).some((entry) => entry.value === filters.device);
        if (!exists) filters.device = 'all';
        select.value = filters.device;
    }

    // ------------------------------------------------------------------
    // Filters
    // ------------------------------------------------------------------

    function matchesDevice(event) {
        if (filters.device === 'all') return true;
        if (filters.device.indexOf(HOUSE_PREFIX) === 0) {
            return String(event.installationId) === filters.device.slice(HOUSE_PREFIX.length);
        }
        if (deviceKey(event.installationId, event.deviceId, event.modelId) === filters.device) return true;

        // Older events carry another model id for the same device: the gateway decides
        if (!event.modelId || event.modelId === 'Unknown') return false;
        const device = listedDevice(event);
        return Boolean(device) && deviceKey(event.installationId, device.deviceId, device.modelId) === filters.device;
    }

    function matchesKind(event) {
        if (filters.type === 'status') return event.codeCategory === 'status';
        if (filters.type === 'fault') return event.codeCategory === 'fault';
        if (filters.type === 'active') return event.active === true;
        return true;
    }

    // Text the search looks through: type, code, meaning and the raw data
    function haystack(record) {
        if (record.text === undefined) {
            const event = record.event;
            record.text = [event.eventType, event.errorCode, event.humanReadable, JSON.stringify(event.body)]
                .filter(Boolean).join('\n').toLowerCase();
        }
        return record.text;
    }

    function applyFilters() {
        inPeriod = records;
        // The server answers some periods with more than was asked for
        if (filters.days < ALL_DAYS) {
            const cutoff = Date.now() - filters.days * DAY_MS;
            inPeriod = records.filter((record) => record.time >= cutoff);
        }

        const search = filters.search.trim().toLowerCase();
        base = inPeriod.filter((record) => matchesDevice(record.event) && matchesKind(record.event) &&
            (!search || haystack(record).includes(search)));
    }

    function applyTimeRange() {
        const range = filters.timeRange;
        listed = range ? base.filter((record) => record.time >= range.start && record.time <= range.end) : base;
    }

    function filtersActive() {
        return filters.device !== 'all' || filters.type !== 'all' || filters.search.trim() !== '' || Boolean(filters.timeRange);
    }

    function refreshViews() {
        applyFilters();
        renderLamps();
        renderTimeline();
        renderList();
    }

    // Filters are part of the address, so that a view can be linked: ?days=7&type=fault&q=F.345
    function readUrl() {
        const params = new URLSearchParams(location.search);
        const days = parseFloat(params.get('days'));
        if (PERIODS.indexOf(days) !== -1) filters.days = days;
        if (KINDS.indexOf(params.get('type')) !== -1) filters.type = params.get('type');
        if (params.get('q')) filters.search = params.get('q');
        if (params.get('device')) filters.device = params.get('device');
        else if (params.get('installationId')) filters.device = HOUSE_PREFIX + params.get('installationId');
    }

    function writeUrl() {
        const params = new URLSearchParams(location.search);
        const set = (key, value, fallback) => {
            if (value === fallback) params.delete(key);
            else params.set(key, value);
        };
        set('days', String(filters.days), String(DEFAULT_DAYS));
        set('type', filters.type, 'all');
        set('device', filters.device, 'all');
        set('q', filters.search.trim(), '');
        params.delete('installationId');

        const query = params.toString();
        history.replaceState(null, '', location.pathname + (query ? '?' + query : '') + location.hash);
    }

    function paintFilters() {
        $('daysSelect').querySelectorAll('.vc-seg__btn').forEach((btn) => {
            btn.setAttribute('aria-pressed', String(parseFloat(btn.dataset.days) === filters.days));
        });
        $('typeFilter').querySelectorAll('.vc-seg__btn').forEach((btn) => {
            btn.setAttribute('aria-pressed', String(btn.dataset.type === filters.type));
        });
        $('filterInput').value = filters.search;
        if (Array.from($('deviceSelect').options).some((entry) => entry.value === filters.device)) {
            $('deviceSelect').value = filters.device;
        }
    }

    // ------------------------------------------------------------------
    // State on top: connection and faults
    // ------------------------------------------------------------------

    function setLamp(key, label, state, value, title) {
        lamps.set(key, { label, state, value, title });
        const box = $('evLamps');
        box.textContent = '';
        lamps.forEach((lamp) => box.append(lampbox(lamp)));
    }

    // The server describes accounts and installations in one English sentence
    function accountsText(text) {
        const several = /^(\d+) accounts \((\d+) installations?\)$/.exec(text);
        if (several) return plural(Number(several[1]), 'Konto', 'Konten') + ', ' + plural(Number(several[2]), 'Anlage', 'Anlagen');
        const single = /^(.*) \((\d+) installations?\)$/.exec(text);
        if (single) return single[1] + ', ' + plural(Number(single[2]), 'Anlage', 'Anlagen');
        const legacy = /^(\d+) installations?: /.exec(text);
        if (legacy) return plural(Number(legacy[1]), 'Anlage', 'Anlagen');
        return text;
    }

    async function loadStatus() {
        try {
            const response = await fetch('/api/status');
            const status = await response.json();
            const fetched = status.last_fetch ? 'Letzter Abruf bei Viessmann: ' + formatTimestamp(status.last_fetch) : '';

            if (status.connected) {
                const accounts = status.device_id ? accountsText(status.device_id) : '';
                setLamp('connection', 'Verbindung', 'on', accounts ? 'Verbunden · ' + accounts : 'Verbunden', fetched || null);
            } else {
                setLamp('connection', 'Verbindung', 'alarm', 'Nicht verbunden', status.error || null);
            }
        } catch (error) {
            console.error('Failed to load status:', error);
            setLamp('connection', 'Verbindung', 'warn', 'Unbekannt', error.message);
        }
    }

    // A message is active as long as its newest event says so
    function renderLamps() {
        const newest = new Map();
        inPeriod.forEach(({ event }) => {
            if (!hasState(event)) return;
            const key = event.gatewaySerial + '/' + event.deviceId + '/' + event.errorCode;
            if (!newest.has(key)) newest.set(key, event);
        });
        const active = Array.from(newest.values()).filter((event) => event.active === true);
        const faults = active.filter((event) => categorize(event) === 'fault' || categorize(event) === 'error');
        const warnings = active.filter((event) => categorize(event) === 'warning');
        const codes = (events) => events.map((event) => event.errorCode).join(', ');

        if (faults.length) {
            setLamp('faults', 'Störungen', 'alarm', faults.length === 1 ? faults[0].errorCode + ' aktiv' : count(faults.length) + ' aktiv',
                'Aktive Störungen: ' + codes(faults));
        } else if (warnings.length) {
            setLamp('faults', 'Störungen', 'warn', warnings.length === 1 ? 'Warnung ' + warnings[0].errorCode : plural(warnings.length, 'Warnung', 'Warnungen'),
                'Aktive Warnungen: ' + codes(warnings));
        } else {
            setLamp('faults', 'Störungen', loaded ? 'on' : 'off', loaded ? 'Keine aktiv' : '–');
        }

        setLamp('events', 'Ereignisse', inPeriod.length ? 'on' : 'off',
            loaded ? count(inPeriod.length) + ' ' + PERIOD_NOTES[filters.days] : '–');
    }

    // ------------------------------------------------------------------
    // Timeline: from events to bars
    // ------------------------------------------------------------------

    // One row of the chart per device. The model id of a device changed over time,
    // gateway and device id did not, so they identify it.
    function laneKey(event) {
        const installation = event.installationId || 'Unknown';
        if (event.modelId && event.modelId !== 'Unknown' && event.gatewaySerial) {
            return installation + '|' + event.gatewaySerial + '|' + event.deviceId;
        }
        return installation + '|' + event.modelId + '|' + event.deviceId;
    }

    function laneName(event, names) {
        if (isGatewayEvent(event)) return 'Gateway';
        if (event.modelId === 'Unknown') return 'Unbekannt (' + event.deviceId + ')';
        const name = names.get(event.gatewaySerial + '/' + event.deviceId) || event.modelId || 'Unbekannt';
        return event.deviceId && event.deviceId !== '0' ? name + ' (' + event.deviceId + ')' : name;
    }

    // Turns the messages of one device into spans: a state lasts from "active" to "inactive"
    function collectSpans(lane) {
        const active = {};
        const activeValve = {};
        const activeGrid = {};
        const span = (code, state, end, ongoing) => ({ code, start: state.start, end, event: state.event, ongoing: Boolean(ongoing) });
        const track = (states, spans, code, event, time) => {
            if (event.active === true) {
                states[code] = { start: time, event };
            } else if (event.active === false && states[code]) {
                spans.push(span(code, states[code], time));
                delete states[code];
            }
        };

        // Oldest first; events of the same second keep the order of the server
        lane.records.slice().sort((a, b) => a.time - b.time).forEach(({ event, time }) => {
            const code = event.errorCode;

            // Events without code and state are single moments
            if (!code) {
                if (event.eventType && (event.active === null || event.active === undefined)) lane.points.push({ time, event });
                return;
            }

            if (GRID_CODES.has(code)) {
                lane.hasGrid = true;
                track(activeGrid, lane.gridSpans, code, event, time);
                return;
            }

            if (VALVE_CODES.has(code)) {
                lane.hasValve = true;
                track(activeValve, lane.valveSpans, code, event, time);

                // Hot water preparation: while heating, the valve moves to hot water and back
                if (event.active === true) {
                    if (code === 'S.115' && active['S.125']) active[WARMWATER] = { start: time, event };
                    if (active[WARMWATER] && WARMWATER_END.has(code)) {
                        lane.spans.push(span(WARMWATER, active[WARMWATER], time));
                        delete active[WARMWATER];
                    }
                } else if (event.active === false && code === 'S.115' && active[WARMWATER]) {
                    lane.spans.push(span(WARMWATER, active[WARMWATER], time));
                    delete active[WARMWATER];
                }
                return;
            }

            track(active, lane.spans, code, event, time);
        });

        // States that have not ended yet last until now
        const now = Date.now();
        const close = (states, spans) => Object.entries(states).forEach(([code, state]) => spans.push(span(code, state, now, true)));
        close(active, lane.spans);
        close(activeValve, lane.valveSpans);
        close(activeGrid, lane.gridSpans);

        // The limit of the grid operator (S.427) is drawn on top of S.120/S.121, which may run at the same time
        lane.gridSpans.sort((a, b) => (a.code === 'S.427') - (b.code === 'S.427'));
    }

    // Colour of a code without an entry in the table: by its severity
    function fallbackColor(event) {
        const category = categorize(event);
        if (category === 'fault' || category === 'error') return 'error';
        return category === 'warning' ? 'warn' : 'neutral';
    }

    // Returns the rows of the chart, the bars and the set of states that occur
    function buildTimeline(source) {
        const names = deviceNames();
        const lanes = new Map();

        source.forEach((record) => {
            if (isNaN(record.time)) return;
            const event = record.event;
            const key = laneKey(event);
            let lane = lanes.get(key);
            if (!lane) {
                lane = {
                    installationId: String(event.installationId || 'Unknown'),
                    // Records are sorted newest first, so the newest event names the row
                    name: laneName(event, names),
                    gateway: isGatewayEvent(event) || event.modelId === 'Unknown',
                    records: [], spans: [], valveSpans: [], gridSpans: [], points: [],
                    hasValve: false, hasGrid: false,
                };
                lanes.set(key, lane);
            }
            lane.records.push(record);
        });

        const houses = new Map();
        lanes.forEach((lane) => {
            collectSpans(lane);
            if (!houses.has(lane.installationId)) houses.set(lane.installationId, []);
            houses.get(lane.installationId).push(lane);
        });

        const rows = [];
        const items = [];
        const present = new Set();
        const shown = (key) => filters.timelineTypes[key] !== false;

        const addSpan = (row, entry) => {
            if (BLACKLIST.has(entry.code)) return;
            const type = TYPES[entry.code];
            present.add(type ? entry.code : 'other');
            if (!shown(type ? entry.code : 'other')) return;

            items.push({
                row,
                start: entry.start,
                end: entry.end,
                minutes: (entry.end - entry.start) / MINUTE_MS,
                code: entry.code === WARMWATER ? 'S.125' : entry.code,
                label: type ? type.label : entry.code,
                description: type ? type.description : (entry.event.humanReadable || ''),
                color: type ? type.color : fallbackColor(entry.event),
                shade: type ? type.shade : 0,
                ongoing: entry.ongoing,
                // Hot water preparation lies on top of the heating bar
                z: entry.code === WARMWATER ? 10 : 1,
                order: 0,
            });
        };

        const addPoint = (row, point) => {
            const eventType = point.event.eventType;
            const known = POINT_TYPES.indexOf(eventType) !== -1;
            const type = TYPES[known ? eventType : 'other'];
            present.add(type.code);
            if (!shown(eventType) || !shown(type.code)) return;

            // A changed value is described by its feature and the end of the new value
            const lines = [];
            if (point.event.featureName) {
                lines.push(point.event.featureName);
                const value = point.event.featureValue || '';
                if (value) lines.push(value.length < VALUE_TAIL ? value : '… ' + value.replaceAll(']', ' ').slice(-VALUE_TAIL));
            } else if (isGatewayEvent(point.event) && point.event.gatewaySerial) {
                lines.push('Gateway ' + point.event.gatewaySerial);
            }

            items.push({
                row,
                start: point.time,
                end: point.time + POINT_MINUTES * MINUTE_MS,
                minutes: POINT_MINUTES,
                code: '',
                label: known ? type.label : eventType,
                description: lines.join('\n'),
                color: type.color,
                shade: 0,
                point: true,
                // Markers lie above the states, but below the hot water preparation
                z: 5,
                order: 0,
            });
        };

        // With one house its name heads nothing: it is left out (#307)
        Array.from(houses.keys())
            .sort((a, b) => houseOrder(a) - houseOrder(b) || a.localeCompare(b))
            .forEach((installationId) => {
                if (houses.size > 1) {
                    const house = houseOf(installationId);
                    const name = houseLabel(installationId);
                    rows.push({ kind: 'house', label: name, sub: house && house.location !== name ? house.location : '' });
                }

                // Devices first, the gateway last
                houses.get(installationId)
                    .sort((a, b) => a.gateway - b.gateway || a.name.localeCompare(b.name))
                    .forEach((lane) => {
                        // The valve position stands above its device
                        let valveRow = null;
                        let gridRow = null;
                        if (lane.hasValve) {
                            valveRow = rows.length;
                            rows.push({ kind: 'sub', label: 'Ventilposition', short: 'Ventil' });
                        }
                        if (lane.hasGrid) {
                            gridRow = rows.length;
                            rows.push({ kind: 'sub', label: 'Smart Grid', short: 'Smart Grid' });
                        }
                        const mainRow = rows.length;
                        rows.push({ kind: 'device', label: lane.name });

                        lane.spans.forEach((entry) => addSpan(mainRow, entry));
                        lane.valveSpans.forEach((entry) => addSpan(valveRow, entry));
                        lane.gridSpans.forEach((entry) => addSpan(gridRow, entry));
                        lane.points.forEach((point) => addPoint(mainRow, point));
                    });
            });

        // Top first: markers and hot water above the states, and of two states that overlap
        // the shorter one, so that it stays visible. Labels are placed in this order as well.
        // Of two markers at the same place the later one wins.
        items.sort((a, b) => b.z - a.z || a.minutes - b.minutes || b.start - a.start);
        items.forEach((item, index) => { item.order = items.length - index; });
        return { rows, items, present };
    }

    // ------------------------------------------------------------------
    // Timeline: chart
    // ------------------------------------------------------------------

    // Red, green and blue of a colour as the tokens write them (hex or rgb)
    function channels(color) {
        const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color);
        if (hex) {
            const digits = hex[1].length === 3 ? hex[1].replace(/./g, '$&$&') : hex[1];
            return [0, 2, 4].map((at) => parseInt(digits.slice(at, at + 2), 16));
        }
        const numbers = (color.match(/[\d.]+/g) || []).map(Number);
        return numbers.length >= 3 ? numbers.slice(0, 3) : null;
    }

    function luminance(rgb) {
        const [r, g, b] = rgb.map((channel) => {
            const share = channel / 255;
            return share <= 0.03928 ? share / 12.92 : Math.pow((share + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }

    function contrast(a, b) {
        const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
        return (high + 0.05) / (low + 0.05);
    }

    // Colours of the chart, read from the tokens of the current theme
    function readPalette() {
        const surface = token('--color-surface-opaque');
        const surfaceRgb = channels(surface);
        const textChoices = [token('--color-text-on-accent'), token('--color-text-strong')];
        const fills = new Map();

        return {
            font: token('--font-sans'),
            surface,
            text: token('--color-text'),
            strong: token('--color-text-strong'),
            muted: token('--color-text-muted'),
            border: token('--color-border'),
            borderStrong: token('--color-border-strong'),
            subtle: token('--color-border-subtle'),
            band: token('--color-surface-sunken'),
            sunken: token('--color-surface-sunken-strong'),
            accent: token('--color-accent'),
            accentSoft: token('--color-accent-soft-strong'),
            // Fill of a bar and the text colour that reads best on it. Lighter shades are
            // mixed with the card surface, so that bars stay opaque where they overlap.
            bar(color, shade) {
                const key = color + '/' + shade;
                if (!fills.has(key)) {
                    const full = token('--color-' + color);
                    const rgb = channels(full);
                    const share = SHADES[shade] || 1;
                    let fill = full;
                    let mixed = rgb;
                    if (rgb && surfaceRgb && share < 1) {
                        mixed = rgb.map((channel, at) => Math.round(channel * share + surfaceRgb[at] * (1 - share)));
                        fill = 'rgb(' + mixed.join(', ') + ')';
                    }
                    let text = textChoices[1];
                    if (mixed) {
                        const ranked = textChoices.filter((choice) => channels(choice))
                            .sort((a, b) => contrast(channels(b), mixed) - contrast(channels(a), mixed));
                        if (ranked.length) text = ranked[0];
                    }
                    fills.set(key, { fill, text });
                }
                return fills.get(key);
            },
        };
    }

    // Rich text of ECharts gives braces and bars a meaning
    function plain(text) {
        return String(text).replace(/[{}|]/g, ' ');
    }

    // Centre of the widest free stretch between from and to that is at least `need` wide, or null
    function freeSlot(from, to, need, blocks) {
        let best = null;
        let cursor = from;
        const consider = (end) => {
            if (end - cursor >= need && (!best || end - cursor > best[1] - best[0])) best = [cursor, end];
        };
        blocks.filter((block) => block[1] > from && block[0] < to).sort((a, b) => a[0] - b[0]).forEach((block) => {
            consider(Math.min(block[0], to));
            cursor = Math.max(cursor, block[1]);
        });
        consider(to);
        return best ? (best[0] + best[1]) / 2 : null;
    }

    function renderBar(params, api) {
        const item = chartItems[params.dataIndex];
        if (!item) return null;

        const row = api.value(0);
        const start = api.coord([api.value(1), row]);
        const end = api.coord([api.value(2), row]);
        const height = api.size([0, 1])[1] * BAR_SHARE;
        const area = params.coordSys;
        const width = Math.max(end[0] - start[0], item.point ? MIN_POINT_PX : 1);
        const shape = echarts.graphic.clipRectByRect(
            { x: start[0], y: start[1] - height / 2, width, height },
            { x: area.x, y: area.y, width: area.width, height: area.height });
        if (!shape) return null;

        const colors = palette.bar(item.color, item.shade);
        const children = [{
            type: 'rect',
            shape: Object.assign({ r: 2 }, shape),
            // A marker gets a rim in the colour of the card, which sets it off from the bars below
            style: item.point ? { fill: colors.fill, stroke: palette.surface, lineWidth: 1 } : { fill: colors.fill },
            z2: item.order,
        }];

        // Stretches of this row that are taken by the bars above and by their labels. Bars
        // arrive top first, so the label of a bar below finds the room that is left.
        const taken = params.context.taken || (params.context.taken = []);
        const blocks = taken[row] || (taken[row] = []);

        // The duration is written into the bar where it fits
        if (!item.point) {
            const text = formatDuration(item.minutes);
            const need = text.length * LABEL_CHAR_PX + 8;
            const centre = shape.width >= need ? freeSlot(shape.x, shape.x + shape.width, need, blocks) : null;
            if (centre !== null) {
                blocks.push([centre - need / 2, centre + need / 2]);
                children.push({
                    type: 'text',
                    style: {
                        text,
                        x: centre,
                        y: start[1],
                        fill: colors.text,
                        font: '600 11px ' + palette.font,
                        align: 'center',
                        verticalAlign: 'middle',
                    },
                    z2: item.order,
                    silent: true,
                });
            }
        }
        blocks.push([shape.x, shape.x + shape.width]);

        return { type: 'group', children };
    }

    // The name of a house, written across the chart above its devices
    function renderHouse(params, api) {
        const row = chartRows[api.value(0)];
        if (!row) return null;

        const area = params.coordSys;
        const y = api.coord([0, api.value(0)])[1];
        const height = api.size([0, 1])[1];
        const left = 8;

        // A heading, not a lane (#307): the name in the label column, shortened (in full in the tooltip),
        // across the chart only a rule; the row's own grid lines are covered
        return {
            type: 'group',
            children: [{
                type: 'rect',
                silent: true,
                shape: { x: area.x + 1, y: y - height / 2 + 1, width: area.width - 1, height: height - 2 },
                style: { fill: palette.surface },
            }, {
                type: 'line',
                silent: true,
                shape: { x1: area.x, y1: y, x2: area.x + area.width, y2: y },
                style: { stroke: palette.borderStrong, lineWidth: 1 },
            }, {
                type: 'text',
                style: {
                    text: plain(row.label),
                    x: left,
                    y,
                    width: area.x - left - 12,
                    overflow: 'truncate',
                    verticalAlign: 'middle',
                    fill: palette.strong,
                    font: '700 12px ' + palette.font,
                },
            }],
        };
    }

    function tooltip(params) {
        // Heading of a house: its full name and place
        if (params.seriesIndex === 1) {
            const row = chartRows[params.value[0]];
            if (!row) return '';
            return h('div', { class: 'ev-tip' },
                h('div', { class: 'ev-tip__title' }, h('strong', { text: row.label })),
                row.sub ? h('div', { text: row.sub }) : null);
        }
        const item = params.seriesIndex === 0 ? chartItems[params.dataIndex] : null;
        if (!item) return '';

        const stamp = (time) => DateTime.fromMillis(time).toFormat('dd.MM.yyyy HH:mm:ss');
        const pair = (label, value) => [h('dt', { text: label }), h('dd', { text: value })];
        const times = item.point
            ? pair('Zeitpunkt', stamp(item.start))
            : [pair('Start', stamp(item.start)), pair('Ende', item.ongoing ? 'läuft noch' : stamp(item.end)), pair('Dauer', formatDuration(item.minutes))];

        return h('div', { class: 'ev-tip' },
            h('div', { class: 'ev-tip__title' },
                swatch(item),
                h('strong', { text: item.label }),
                item.code && item.code !== item.label ? h('span', { class: 'ev-tip__code', text: item.code }) : null),
            item.description.split('\n').filter(Boolean).map((line) => h('div', { class: 'ev-tip__text', text: line })),
            h('dl', { class: 'ev-tip__times' }, times));
    }

    function chartOption() {
        const narrow = window.innerWidth <= NARROW_PX;
        const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
        const labelSize = narrow ? 10 : 12;
        const axisLine = { lineStyle: { color: palette.border } };
        const first = chartItems.reduce((min, item) => Math.min(min, item.start), Infinity);
        const last = chartItems.reduce((max, item) => Math.max(max, item.end), -Infinity);

        return {
            backgroundColor: 'transparent',
            animation: false,
            textStyle: { fontFamily: palette.font },
            tooltip: {
                trigger: 'item',
                confine: true,
                backgroundColor: palette.surface,
                borderColor: palette.borderStrong,
                textStyle: { color: palette.text },
                formatter: tooltip,
            },
            toolbox: {
                top: 4,
                right: narrow ? 8 : 16,
                itemSize: 15,
                feature: {
                    dataZoom: { yAxisIndex: 'none', title: { zoom: 'Bereich zoomen', back: 'Zurück' }, brushStyle: { color: palette.accentSoft, borderColor: palette.accent, borderWidth: 1 } },
                    restore: { title: 'Zurücksetzen' },
                    saveAsImage: { title: 'Als Bild speichern', name: 'vicockpit-timeline', backgroundColor: palette.surface },
                },
                iconStyle: { borderColor: palette.muted },
                emphasis: { iconStyle: { borderColor: palette.accent } },
            },
            dataZoom: [
                {
                    type: 'slider',
                    filterMode: 'weakFilter',
                    xAxisIndex: [0],
                    bottom: 12,
                    height: 26,
                    showDataShadow: false,
                    borderColor: palette.border,
                    backgroundColor: palette.sunken,
                    fillerColor: palette.accentSoft,
                    handleStyle: { color: palette.accent, borderColor: palette.accent },
                    moveHandleStyle: { color: palette.borderStrong },
                    emphasis: { handleStyle: { borderColor: palette.accent }, moveHandleStyle: { color: palette.accent } },
                    textStyle: { color: palette.muted },
                    brushStyle: { color: palette.accentSoft },
                    labelFormatter: (value) => (isNaN(value) ? '' : DateTime.fromMillis(value).toFormat('dd.MM HH:mm')),
                },
                {
                    type: 'inside',
                    filterMode: 'weakFilter',
                    xAxisIndex: [0],
                    zoomOnMouseWheel: true,
                    moveOnMouseMove: true,
                    // On touch screens the page must still scroll when a finger starts on the chart
                    preventDefaultMouseMove: !touch,
                },
            ],
            grid: {
                left: narrow ? 84 : 200,
                right: narrow ? 14 : 28,
                top: CHART_TOP,
                bottom: CHART_BOTTOM,
            },
            xAxis: {
                type: 'time',
                axisLabel: {
                    color: palette.muted,
                    fontSize: 11,
                    hideOverlap: true,
                    formatter: (value) => DateTime.fromMillis(value).toFormat('dd.MM\nHH:mm'),
                },
                axisLine,
                axisTick: axisLine,
                splitLine: { show: true, lineStyle: { color: palette.subtle, type: 'dashed' } },
            },
            yAxis: {
                type: 'category',
                // The value of a row is its index: labels repeat, indexes do not
                data: chartRows.map((row, index) => String(index)),
                inverse: true,
                axisLabel: {
                    interval: 0,
                    color: palette.text,
                    fontSize: labelSize,
                    width: narrow ? 70 : 176,
                    overflow: 'truncate',
                    formatter: (value) => {
                        const row = chartRows[Number(value)];
                        if (!row || row.kind === 'house') return '';
                        if (row.kind === 'sub') return '{sub|' + plain(narrow ? row.short : row.label) + '}';
                        return plain(row.label);
                    },
                    rich: { sub: { color: palette.muted, fontSize: labelSize } },
                },
                axisLine,
                axisTick: { show: false },
                splitLine: { show: true, lineStyle: { color: palette.subtle } },
            },
            series: [{
                type: 'custom',
                renderItem: renderBar,
                encode: { x: [1, 2], y: 0 },
                data: chartItems.map((item) => [item.row, item.start, item.end, item.minutes]),
            }, {
                // The names of the houses. Their rows span the whole time, so that zooming keeps them
                type: 'custom',
                renderItem: renderHouse,
                encode: { x: [1, 2], y: 0 },
                data: chartRows.map((row, index) => (row.kind === 'house' ? [index, first, last] : null)).filter(Boolean),
            }],
        };
    }

    // The section the chart is zoomed to, or null when it shows everything
    function zoomWindow() {
        const zoom = chart && (chart.getOption().dataZoom || [])[0];
        if (!zoom || zoom.startValue === undefined || zoom.endValue === undefined) return null;
        if (zoom.start <= 0.001 && zoom.end >= 99.999) return null;
        return { start: zoom.startValue, end: zoom.endValue };
    }

    function showTimelineEmpty(text) {
        $('timeline').hidden = true;
        $('timelineSpinner').hidden = true;
        $('timelineEmptyText').textContent = text;
        $('timelineEmpty').hidden = false;
    }

    function drawChart() {
        const container = $('timeline');
        palette = readPalette();

        $('timelineEmpty').hidden = true;
        container.hidden = false;
        // The height follows the number of rows
        container.style.height = (chartRows.length * ROW_PX + CHART_TOP + CHART_BOTTOM) + 'px';

        if (!chart) {
            chart = echarts.init(container);
            // Zooming narrows the list to the visible section
            chart.on('datazoom', () => {
                clearTimeout(zoomTimer);
                zoomTimer = setTimeout(followZoom, REDRAW_DELAY_MS);
            });
            chart.on('restore', () => {
                clearTimeout(zoomTimer);
                zoomTimer = setTimeout(followZoom, REDRAW_DELAY_MS);
            });
        }
        chart.resize();
        chart.setOption(chartOption(), { replaceMerge: ['series'] });
    }

    function renderTimeline() {
        const timeline = buildTimeline(base);
        markLegend(timeline.present);

        if (!base.length) {
            showTimelineEmpty(loaded ? 'Keine Ereignisse für diese Auswahl.' : 'Lade Zeitverlauf …');
            return;
        }
        if (!timeline.items.length) {
            showTimelineEmpty(timeline.present.size
                ? 'Alle Zustände dieser Auswahl sind ausgeblendet. Unter „Zustände" lassen sie sich wieder einschalten.'
                : 'Die Ereignisse dieser Auswahl ergeben keine Zustände für den Zeitverlauf.');
            return;
        }

        chartRows = timeline.rows;
        chartItems = timeline.items;
        drawChart();
        // The window of the chart moves with new data: the list follows it
        filters.timeRange = zoomWindow();
    }

    // Draws the timeline again. The list is only built again when the zoomed section moved
    function updateTimeline() {
        const before = filters.timeRange;
        renderTimeline();
        const after = filters.timeRange;
        if ((before && before.start) !== (after && after.start) || (before && before.end) !== (after && after.end)) renderList();
    }

    function followZoom() {
        if (!chart || $('timeline').hidden) return;
        filters.timeRange = zoomWindow();
        renderList();
    }

    function resetZoom() {
        if (chart) chart.dispatchAction({ type: 'dataZoom', start: 0, end: 100 });
        clearTimeout(zoomTimer);
        filters.timeRange = null;
    }

    function redrawChart() {
        if (!chart || $('timeline').hidden) return;
        drawChart();
    }

    // ------------------------------------------------------------------
    // Legend: which states the timeline shows
    // ------------------------------------------------------------------

    function renderLegend() {
        const box = $('timelineControls');
        box.textContent = '';
        TYPE_GROUPS.forEach((group) => {
            box.append(h('div', { class: 'ev-group' },
                h('div', { class: 'vc-label', text: group.title }),
                h('div', { class: 'ev-group__types' }, group.types.map(([code]) => {
                    const type = TYPES[code];
                    const technical = code === WARMWATER || code.indexOf('.') === -1 ? '' : code + ' · ';
                    return h('button', {
                        type: 'button',
                        class: 'ev-type',
                        'data-code': code,
                        'aria-pressed': String(filters.timelineTypes[code] !== false),
                        title: technical + type.description,
                    }, swatch(type), type.label);
                }))));
        });
        paintLegendCount();
    }

    function paintLegend() {
        $('timelineControls').querySelectorAll('.ev-type').forEach((btn) => {
            btn.setAttribute('aria-pressed', String(filters.timelineTypes[btn.dataset.code] !== false));
        });
        paintLegendCount();
    }

    function paintLegendCount() {
        const codes = Object.keys(TYPES);
        const visible = codes.filter((code) => filters.timelineTypes[code] !== false).length;
        $('legendCount').textContent = visible === codes.length ? 'alle ' + codes.length + ' sichtbar' : visible + ' von ' + codes.length + ' sichtbar';
    }

    // States that do not occur in the loaded events step back
    function markLegend(present) {
        $('timelineControls').querySelectorAll('.ev-type').forEach((btn) => {
            btn.classList.toggle('is-absent', !present.has(btn.dataset.code));
        });
    }

    function setLegendOpen(open) {
        $('legendToggle').setAttribute('aria-expanded', String(open));
        $('timelineControls').hidden = !open;
    }

    function setAllTypes(shown) {
        Object.keys(filters.timelineTypes).forEach((code) => { filters.timelineTypes[code] = shown; });
        paintLegend();
        updateTimeline();
    }

    function loadTimelineFilters() {
        try {
            const saved = localStorage.getItem(STORAGE_KEY);
            // Saved values win, states added since then stay visible
            if (saved) Object.assign(filters.timelineTypes, JSON.parse(saved));
        } catch (error) {
            console.error('Failed to load timeline filters:', error);
        }
    }

    function saveTimelineFilters() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(filters.timelineTypes));
        } catch (error) {
            console.error('Failed to save timeline filters:', error);
            toast('Die Auswahl konnte nicht gespeichert werden.', 'error');
            return;
        }

        const btn = $('saveFiltersBtn');
        const label = btn.querySelector('span');
        const mark = btn.querySelector('use');
        label.textContent = 'Gespeichert';
        mark.setAttribute('href', '#vc-i-check');
        clearTimeout(savedTimer);
        savedTimer = setTimeout(() => {
            label.textContent = 'Auswahl speichern';
            mark.setAttribute('href', '#ev-i-save');
        }, SAVED_FEEDBACK_MS);
    }

    async function resetTimelineFilters() {
        const confirmed = await confirmDialog({
            title: 'Auswahl zurücksetzen?',
            text: 'Alle Zustände werden im Zeitverlauf wieder gezeigt, die im Browser gespeicherte Auswahl wird gelöscht.',
            ok: 'Zurücksetzen',
        });
        if (!confirmed) return;

        try {
            localStorage.removeItem(STORAGE_KEY);
        } catch (error) {
            console.error('Failed to remove timeline filters:', error);
        }
        setAllTypes(true);
        toast('Auswahl zurückgesetzt.', 'ok');
    }

    // ------------------------------------------------------------------
    // List
    // ------------------------------------------------------------------

    function eventTitle(event) {
        if (event.errorCode) {
            return [h('strong', { text: event.errorCode }), event.humanReadable || null];
        }
        const label = EVENT_TYPE_LABELS[event.eventType] || event.eventType || 'Ereignis';
        if (event.eventType === 'feature-changed' && event.featureName) {
            return [h('strong', { text: label }), event.featureName,
                event.featureValue ? [' ', h('span', { class: 'ev-row__value', text: '(' + event.featureValue + ')' })] : null];
        }
        return [h('strong', { text: label }), event.humanReadable || null];
    }

    function eventState(event, category) {
        if (!hasState(event)) return h('span', { class: 'ev-row__state' });
        const state = !event.active ? 'off' : category === 'fault' || category === 'error' ? 'alarm' : category === 'warning' ? 'warn' : 'on';
        return h('span', { class: 'ev-row__state', 'data-state': state },
            h('span', { class: 'vc-lamp', 'data-state': state }),
            event.active ? 'aktiv' : 'beendet');
    }

    function eventChips(event, names) {
        const chips = [];
        const model = event.modelId || 'Unbekannt';
        const deviceId = event.deviceId || '0';

        if (isGatewayEvent(event)) {
            chips.push(chip('Gateway', null, 'gateway', event.gatewaySerial ? 'Gateway ' + event.gatewaySerial : null));
        } else {
            const name = names.get(event.gatewaySerial + '/' + event.deviceId) || (model === 'Unknown' ? 'Unbekannt' : model);
            chips.push(chip(deviceId === '0' ? name : name + ' · Gerät ' + deviceId, null, null, model + ' · Geräte-ID ' + deviceId));
        }

        // Only accounts with a name of their own are worth a chip
        if (event.accountName && event.accountName !== event.accountId) {
            chips.push(chip(event.accountName, null, 'user', 'Konto'));
        }

        const house = event.installationId ? houseOf(event.installationId) : null;
        if (house) chips.push(chip(house.name || house.location, null, 'rooms', house.location || null));
        return chips;
    }

    function eventDetail(record) {
        const event = record.event;
        const row = (label, value, mono) => (value ? h('div', { class: 'vc-kv__row' },
            h('dt', { text: label }),
            h('dd', { class: mono ? 'ev-detail__mono' : null, text: value })) : null);
        const house = event.installationId ? houseOf(event.installationId) : null;
        const device = listedDevice(event);
        const body = event.body && Object.keys(event.body).length ? JSON.stringify(event.body, null, 2) : 'Keine Details verfügbar';

        return h('div', { class: 'ev-detail' },
            h('dl', { class: 'vc-kv' },
                row('Zeitpunkt', formatTimestamp(event.eventTimestamp || event.createdAt)),
                row('Ereignistyp', event.eventType, true),
                row('Feature', event.featureName, true),
                row('Wert', event.featureValue, true),
                row('Code', event.errorCode, true),
                row('Bedeutung', event.humanReadable),
                row('System-Beschreibung', event.errorDescription),
                hasState(event) ? row('Zustand', event.active ? 'aktiv' : 'beendet') : null,
                row('Gerät', (event.modelId || 'Unbekannt') + ' (ID: ' + (event.deviceId || '0') + ')'),
                row('Gateway', event.gatewaySerial || '–', true),
                house ? row('Haus', [house.name, house.location].filter(Boolean).join(' – ')) : null,
                event.accountName && event.accountName !== event.accountId ? row('Konto', event.accountName) : null),
            h('div', { class: 'ev-detail__side' },
                h('div', { class: 'vc-label', text: 'Rohdaten' }),
                h('pre', { class: 'vc-code ev-detail__raw', text: body }),
                device ? h('div', { class: 'ev-detail__actions' },
                    h('a', { class: 'vc-btn vc-btn--sm', href: dashboardUrl(device), title: 'Dieses Gerät auf der Seite Heizung öffnen' },
                        icon('heating'), h('span', { text: 'In Heizung öffnen' }))) : null));
    }

    function setRowOpen(row, record, open) {
        const head = row.querySelector('.ev-row__head');
        row.classList.toggle('is-open', open);
        head.setAttribute('aria-expanded', String(open));
        if (open && !row.querySelector('.ev-detail')) row.append(eventDetail(record));
        const detail = row.querySelector('.ev-detail');
        if (detail) detail.hidden = !open;
    }

    function eventRow(record, index, names) {
        const event = record.event;
        const category = categorize(event);
        const kind = CATEGORIES[category];
        const row = h('div', { class: 'ev-row', 'data-index': index },
            h('button', { type: 'button', class: 'ev-row__head', 'aria-expanded': 'false' },
                h('span', { class: 'ev-row__time', text: formatClock(record.time), title: formatTimestamp(event.eventTimestamp || event.createdAt) }),
                eventState(event, category),
                h('span', { class: 'ev-row__main' },
                    h('span', { class: 'ev-row__title' }, eventTitle(event)),
                    h('span', { class: 'ev-row__meta' }, eventChips(event, names))),
                h('span', { class: 'vc-chip ev-row__kind', 'data-tone': kind.tone, text: kind.label }),
                icon('chevron', 'ev-row__arrow')));
        if (openKeys.has(record.key)) setRowOpen(row, record, true);
        return row;
    }

    function dayLabel(time) {
        if (isNaN(time)) return 'Ohne Zeitangabe';
        const day = DateTime.fromMillis(time).startOf('day');
        const today = DateTime.now().startOf('day');
        const date = day.setLocale('de').toFormat('cccc, dd.MM.yyyy');
        if (day.equals(today)) return 'Heute · ' + date;
        if (day.equals(today.minus({ days: 1 }))) return 'Gestern · ' + date;
        return date;
    }

    // Appends the next page of rows, with a heading for every new day
    function appendRows() {
        const box = $('eventsList');
        const names = deviceNames();
        const until = Math.min(shownCount + PAGE_SIZE, listed.length);
        const rows = [];

        for (let index = shownCount; index < until; index++) {
            const record = listed[index];
            const day = dayLabel(record.time);
            if (day !== lastDay) {
                lastDay = day;
                rows.push(h('div', { class: 'ev-day vc-label', text: day }));
            }
            rows.push(eventRow(record, index, names));
        }
        box.append(...rows);
        shownCount = until;

        const remaining = listed.length - shownCount;
        $('evMore').hidden = remaining <= 0;
        $('loadMoreBtn').textContent = 'Mehr laden (' + plural(remaining, 'weiteres Ereignis', 'weitere Ereignisse') + ')';
    }

    function renderZoomNotice() {
        const range = filters.timeRange;
        $('zoomNotice').hidden = !range;
        if (!range) return;
        const stamp = (time) => DateTime.fromMillis(time).toFormat('dd.MM.yyyy HH:mm');
        $('zoomText').textContent = 'Die Liste zeigt den Ausschnitt des Zeitverlaufs: ' + stamp(range.start) + ' bis ' + stamp(range.end) + '.';
    }

    function renderList() {
        const box = $('eventsList');
        applyTimeRange();
        renderZoomNotice();

        const total = inPeriod.length;
        $('eventCount').textContent = !loaded ? '' : listed.length === total
            ? plural(total, 'Ereignis', 'Ereignisse')
            : count(listed.length) + ' von ' + plural(total, 'Ereignis', 'Ereignissen');

        box.textContent = '';
        shownCount = 0;
        lastDay = '';
        $('evMore').hidden = true;

        if (!loaded) {
            box.append(h('div', { class: 'ev-loading', role: 'status' }, h('span', { class: 'vc-spinner' }), h('span', { text: 'Lade Ereignisse …' })));
            return;
        }
        if (!listed.length) {
            const narrowed = filtersActive();
            const reset = h('button', { type: 'button', class: 'vc-btn', text: 'Filter zurücksetzen' });
            reset.addEventListener('click', resetFilters);
            box.append(h('div', { class: 'vc-empty' },
                icon('events'),
                h('span', { text: narrowed
                    ? 'Keine Ereignisse gefunden. Im gewählten Zeitraum passt nichts zu Gerät, Art, Suche und Ausschnitt.'
                    : 'Keine Ereignisse gefunden. Im gewählten Zeitraum liegen keine Ereignisse vor.' }),
                narrowed ? reset : null));
            return;
        }
        appendRows();
    }

    function showListError(message) {
        const box = $('eventsList');
        box.textContent = '';
        $('evMore').hidden = true;
        box.append(h('div', { class: 'vc-alert', 'data-tone': 'error', role: 'alert' },
            icon('alert'), h('span', { text: 'Fehler beim Laden der Ereignisse: ' + message })));
    }

    // ------------------------------------------------------------------
    // Export
    // ------------------------------------------------------------------

    // Saves what the list shows as a JSON file, with the raw data of every event
    function exportEvents() {
        if (!listed.length) {
            toast('Keine Ereignisse zum Exportieren vorhanden.', 'warn');
            return;
        }

        const range = filters.timeRange;
        const data = {
            exportDate: new Date().toISOString(),
            filters: {
                days: filters.days,
                device: filters.device,
                type: filters.type,
                search: filters.search,
                timeRange: range ? { start: new Date(range.start).toISOString(), end: new Date(range.end).toISOString() } : null,
            },
            eventCount: listed.length,
            events: listed.map((record) => record.event),
        };

        const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
        const link = h('a', { href: url, download: 'vicare-events-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5) + '.json' });
        document.body.append(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);

        toast(plural(listed.length, 'Ereignis', 'Ereignisse') + ' exportiert.', 'ok');
    }

    // ------------------------------------------------------------------
    // Loading
    // ------------------------------------------------------------------

    async function loadDevices() {
        try {
            const response = await fetch('/api/devices');
            if (!response.ok) throw new Error('HTTP ' + response.status);
            installations = (await response.json()) || [];
        } catch (error) {
            console.error('Failed to load devices:', error);
        }
        renderDeviceSelect();
    }

    function recordOf(event) {
        const time = new Date(event.eventTimestamp || event.createdAt).getTime();
        return {
            event,
            time,
            key: [time, event.gatewaySerial, event.deviceId, event.eventType, event.errorCode, event.active, event.featureName].join('|'),
        };
    }

    // auto: started by the timer, which leaves the connection state alone
    async function loadEvents(auto) {
        const current = ++run;
        const btn = $('refreshBtn');
        loading = true;
        btn.disabled = true;
        btn.classList.add('is-busy');
        if (!auto) loadStatus();

        try {
            const response = await fetch('/api/events?days=' + filters.days);
            if (!response.ok) {
                const reason = (await response.text()).trim();
                throw new Error(reason || 'HTTP ' + response.status);
            }
            const events = (await response.json()) || [];
            if (current !== run) return;

            // Newest first; events of the same second keep the order of the server
            records = events.map(recordOf).sort((a, b) => b.time - a.time);

            // The device list names houses and devices, so it comes before the views
            await loadDevices();
            if (current !== run) return;

            loaded = true;
            refreshViews();
            const now = new Date();
            $('lastFetch').textContent = 'Stand ' + now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
            $('lastFetch').title = 'Letzte Aktualisierung: ' + now.toLocaleTimeString('de-DE');
        } catch (error) {
            if (current !== run) return;
            console.error('Failed to load events:', error);
            // The timeline keeps what it shows
            showListError(error.message);
            if (!loaded) showTimelineEmpty('Der Zeitverlauf konnte nicht geladen werden.');
        } finally {
            if (current === run) {
                loading = false;
                btn.disabled = false;
                btn.classList.remove('is-busy');
            }
        }
    }

    function setAutoRefresh(enabled) {
        clearInterval(autoTimer);
        autoTimer = null;
        if (!enabled) return;
        autoTimer = setInterval(() => {
            // A request that is still running is not overtaken
            if (!document.hidden && !loading) loadEvents(true);
        }, AUTO_REFRESH_MS);
    }

    // ------------------------------------------------------------------
    // Operation
    // ------------------------------------------------------------------

    // A change of device, kind or search filters the loaded events
    function filtersChanged() {
        paintFilters();
        writeUrl();
        refreshViews();
    }

    function setPeriod(days) {
        if (days === filters.days) return;
        filters.days = days;
        // The section of the old period means nothing in the new one
        resetZoom();
        paintFilters();
        writeUrl();
        loadEvents(false);
    }

    function resetFilters() {
        filters.device = 'all';
        filters.type = 'all';
        filters.search = '';
        resetZoom();
        filtersChanged();
    }

    $('daysSelect').addEventListener('click', (event) => {
        const btn = event.target.closest('.vc-seg__btn');
        if (btn) setPeriod(parseFloat(btn.dataset.days));
    });

    $('typeFilter').addEventListener('click', (event) => {
        const btn = event.target.closest('.vc-seg__btn');
        if (!btn) return;
        filters.type = btn.dataset.type;
        filtersChanged();
    });

    $('deviceSelect').addEventListener('change', (event) => {
        filters.device = event.target.value;
        filtersChanged();
    });

    $('filterInput').addEventListener('input', (event) => {
        filters.search = event.target.value;
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => {
            writeUrl();
            refreshViews();
        }, SEARCH_DELAY_MS);
    });

    $('refreshBtn').addEventListener('click', () => loadEvents(false));
    $('autoRefreshBtn').addEventListener('change', (event) => setAutoRefresh(event.target.checked));
    $('exportBtn').addEventListener('click', exportEvents);

    $('resetZoomBtn').addEventListener('click', () => {
        resetZoom();
        renderList();
    });

    $('timelineControls').addEventListener('click', (event) => {
        const btn = event.target.closest('.ev-type');
        if (!btn) return;
        // Only the timeline changes; the list keeps every event
        filters.timelineTypes[btn.dataset.code] = filters.timelineTypes[btn.dataset.code] === false;
        paintLegend();
        updateTimeline();
    });

    $('legendToggle').addEventListener('click', () => setLegendOpen($('timelineControls').hidden));
    $('showAllTypesBtn').addEventListener('click', () => setAllTypes(true));
    $('hideAllTypesBtn').addEventListener('click', () => setAllTypes(false));
    $('saveFiltersBtn').addEventListener('click', saveTimelineFilters);
    $('resetFiltersBtn').addEventListener('click', resetTimelineFilters);

    $('eventsList').addEventListener('click', (event) => {
        const head = event.target.closest('.ev-row__head');
        if (!head) return;
        const row = head.parentNode;
        const record = listed[Number(row.dataset.index)];
        if (!record) return;

        const open = !row.classList.contains('is-open');
        if (open) openKeys.add(record.key);
        else openKeys.delete(record.key);
        setRowOpen(row, record, open);
    });

    $('loadMoreBtn').addEventListener('click', appendRows);

    // The house picked in the navigation becomes the device filter
    window.ViCockpit.onHouseChange((house) => {
        if (!house) return;
        filters.device = HOUSE_PREFIX + house.installationId;
        if (!Array.from($('deviceSelect').options).some((entry) => entry.value === filters.device)) filters.device = 'all';
        filtersChanged();
    });

    // Charts cannot use var(): they are drawn again with the colours of the new theme
    document.addEventListener('vc:themechange', redrawChart);

    // Window size and the width of the navigation change the room of the chart
    window.addEventListener('resize', () => {
        clearTimeout(redrawTimer);
        redrawTimer = setTimeout(redrawChart, REDRAW_DELAY_MS);
    });

    // ------------------------------------------------------------------
    // Start
    // ------------------------------------------------------------------

    loadTimelineFilters();
    readUrl();
    renderLegend();
    setLegendOpen(window.innerWidth > NARROW_PX);
    paintFilters();
    setLamp('connection', 'Verbindung', 'off', 'Verbinde …');
    renderLamps();

    // Names of houses and devices may arrive after the events
    window.ViCockpit.ready.then(() => {
        if (!loaded) return;
        renderDeviceSelect();
        refreshViews();
    });

    loadEvents(false);
})();
