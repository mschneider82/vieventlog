// ViCockpit settings page (Konten & Daten): ViCare accounts, event archive,
// recording of temperatures and operating data, and the API quota.
// All requests go to the own backend; none of them calls the Viessmann API directly.
(function () {
    'use strict';
    const { h, icon, toast } = window.ViCockpit;

    const STATS_REFRESH_MS = 30 * 1000;
    const FULL_SYNC_DAYS = 365;
    const DEFAULT_DB_PATH = './viessmann_events.db';

    // Limits of the form fields, the same as their min and max attributes
    const RANGES = {
        retentionDays: { min: 1, max: 3650, fallback: 30, label: 'Aufbewahrung' },
        refreshInterval: { min: 1, max: 1440, fallback: 60, label: 'Abrufintervall' },
        tempSampleInterval: { min: 1, max: 1440, fallback: 5, label: 'Aufzeichnungsintervall' },
        tempRetentionDays: { min: 1, max: 3650, fallback: 90, label: 'Aufbewahrung' },
    };

    // Messages of the backend that the page shows in German
    const SERVER_MESSAGES = {
        'Event archiving is not enabled': 'Das Ereignisarchiv ist nicht eingeschaltet.',
        'Email, password, and client ID are required': 'E-Mail, Passwort und Client-ID sind erforderlich.',
    };

    const $ = (id) => document.getElementById(id);

    // Settings as the backend last delivered or accepted them; null while unknown
    let archiveSaved = null;
    let tempLogSaved = null;
    let accounts = null;

    // ------------------------------------------------------------------
    // Small helpers
    // ------------------------------------------------------------------

    function number(value) {
        return Number(value).toLocaleString('de-DE');
    }

    function dateTime(timestamp) {
        const date = new Date(timestamp);
        if (isNaN(date)) return String(timestamp);
        return date.toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
    }

    // The backend answers errors either as JSON ({success: false, error}) or as plain
    // text with an HTTP error status. Both end up as the message of the thrown error.
    async function readResponse(res, fallback) {
        const body = await res.text();
        let data = null;
        try {
            data = JSON.parse(body);
        } catch (e) {
            data = null;
        }
        const failed = !res.ok || data === null || data.success === false;
        if (failed) {
            const message = (data && data.error) || (data === null && body.trim()) || fallback || 'HTTP ' + res.status;
            throw new Error(SERVER_MESSAGES[message] || message);
        }
        return data;
    }

    async function getJSON(url, fallback) {
        return readResponse(await fetch(url), fallback);
    }

    async function postJSON(url, payload, fallback) {
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        return readResponse(res, fallback);
    }

    // One message at a time, bottom right; it leaves by itself or with a click

    function setBusy(button, busy, label) {
        const text = button.querySelector('span') || button;
        if (!button.dataset.label) button.dataset.label = text.textContent;
        button.disabled = busy;
        button.classList.toggle('is-busy', busy);
        text.textContent = busy ? label : button.dataset.label;
    }

    function setLamp(id, state, value) {
        const box = $(id);
        box.dataset.state = state;
        box.querySelector('.vc-lamp').dataset.state = state;
        box.querySelector('.vc-lampbox__value').textContent = value;
    }

    // State of a recorder in the head of its card: lamp and word
    function setState(el, state, word) {
        el.dataset.state = state;
        el.firstElementChild.dataset.state = state;
        el.lastElementChild.textContent = word;
    }

    function setReadout(el, text) {
        el.classList.toggle('is-missing', text === null);
        el.textContent = text === null ? '–' : text;
    }

    function stamp() {
        const now = new Date();
        $('stStamp').textContent = 'Stand ' + now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
        $('stStamp').title = 'Letzte Aktualisierung: ' + now.toLocaleTimeString('de-DE');
    }

    // The house list of the navigation depends on the accounts
    function refreshNavigation() {
        if (window.ViCockpit && typeof window.ViCockpit.refresh === 'function') window.ViCockpit.refresh();
    }

    // ------------------------------------------------------------------
    // Dialogs
    // ------------------------------------------------------------------

    let openDialog = null;
    let returnFocus = null;
    let confirmResolve = null;

    function showDialog(dialog, focusTarget) {
        returnFocus = document.activeElement;
        openDialog = dialog;
        dialog.hidden = false;
        (focusTarget || dialog.querySelector('input, button')).focus();
    }

    function hideDialog(dialog) {
        dialog.hidden = true;
        if (openDialog === dialog) openDialog = null;
        if (returnFocus && document.contains(returnFocus)) returnFocus.focus();
        returnFocus = null;
    }

    // Closing a dialog without a decision counts as "cancel"
    function dismissDialog() {
        if (!openDialog) return;
        if (openDialog === $('stConfirmDialog')) settleConfirm(false);
        else if (!$('addButton').disabled) hideDialog(openDialog);
    }

    function settleConfirm(result) {
        const resolve = confirmResolve;
        confirmResolve = null;
        hideDialog($('stConfirmDialog'));
        if (resolve) resolve(result);
    }

    // options: { title, body: [paragraph, ...], confirm, danger }; a paragraph is a string or a list of nodes
    function confirmDialog(options) {
        return new Promise((resolve) => {
            $('stConfirmTitle').textContent = options.title;
            const body = $('stConfirmText');
            body.textContent = '';
            options.body.forEach((paragraph) => body.append(h('p', null, paragraph)));

            const ok = $('stConfirmOk');
            ok.textContent = options.confirm;
            ok.className = 'vc-btn ' + (options.danger ? 'vc-btn--danger' : 'vc-btn--primary');

            confirmResolve = resolve;
            // A destructive action must not be the default of the Enter key
            showDialog($('stConfirmDialog'), options.danger ? $('stConfirmCancel') : ok);
        });
    }

    function initDialogs() {
        $('stConfirmOk').addEventListener('click', () => settleConfirm(true));
        $('stConfirmCancel').addEventListener('click', () => settleConfirm(false));
        document.querySelectorAll('[data-st-close]').forEach((btn) => btn.addEventListener('click', dismissDialog));

        // Backdrop: only a click that starts and ends on it closes the dialog
        let pressedOn = null;
        document.addEventListener('mousedown', (event) => { pressedOn = event.target; });
        document.addEventListener('click', (event) => {
            if (openDialog && event.target === openDialog && pressedOn === openDialog) dismissDialog();
        });

        document.addEventListener('keydown', (event) => {
            if (!openDialog) return;
            if (event.key === 'Escape') {
                dismissDialog();
                return;
            }
            if (event.key !== 'Tab') return;
            // Keep the focus inside the dialog
            const focusable = Array.from(openDialog.querySelectorAll('input, button, a[href]')).filter((el) => !el.disabled && el.offsetParent !== null);
            if (!focusable.length) return;
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        });
    }

    // ------------------------------------------------------------------
    // Accounts
    // ------------------------------------------------------------------

    async function loadAccounts() {
        try {
            const data = await getJSON('/api/accounts', 'Die Konten konnten nicht geladen werden');
            // The backend keeps the accounts in a map, so their order changes between requests
            accounts = (data.accounts || []).slice().sort((a, b) => accountName(a).localeCompare(accountName(b), 'de'));
            renderAccounts();
        } catch (error) {
            console.error('Error loading accounts:', error);
            accounts = null;
            $('accountsList').replaceChildren(h('div', { class: 'vc-empty st-empty' },
                icon('alert'),
                h('span', { text: 'Die Konten konnten nicht geladen werden: ' + error.message })));
            setLamp('stLampAccounts', 'warn', 'Nicht geladen');
            toast('Fehler beim Laden der Konten: ' + error.message, 'error');
        }
    }

    function accountName(account) {
        return account.name || account.email || account.id || '';
    }

    function renderAccounts() {
        const list = $('accountsList');
        const active = accounts.filter((account) => account.active).length;

        if (!accounts.length) {
            const add = h('button', { type: 'button', class: 'vc-btn vc-btn--primary' }, icon('plus'), h('span', { text: 'Konto hinzufügen' }));
            add.addEventListener('click', openAddDialog);
            list.replaceChildren(h('div', { class: 'vc-empty st-empty' },
                icon('user'),
                h('span', { text: 'Keine Konten gespeichert. Verbinde ein ViCare-Konto, dann erscheinen dessen Anlagen in ViCockpit.' }),
                add));
            setLamp('stLampAccounts', 'off', 'Kein Konto');
            return;
        }

        list.replaceChildren(...accounts.map(accountRow));
        setLamp('stLampAccounts', active ? 'on' : 'warn',
            active === accounts.length ? active + ' aktiv' : active + ' von ' + accounts.length + ' aktiv');
    }

    function accountRow(account) {
        const name = accountName(account);
        const toggle = h('input', { type: 'checkbox', 'aria-label': 'Konto ' + name + ' aktiv' });
        toggle.checked = Boolean(account.active);
        toggle.addEventListener('change', () => toggleAccount(account, toggle));

        const remove = h('button', { type: 'button', class: 'vc-btn vc-btn--danger vc-btn--sm st-account__delete', title: 'Konto löschen' },
            icon('trash'), h('span', { text: 'Löschen' }));
        remove.addEventListener('click', () => deleteAccount(account));

        return h('div', { class: 'vc-row st-account' + (account.active ? ' is-active' : '') },
            h('span', { class: 'vc-lamp', 'data-state': account.active ? 'on' : 'off' }),
            h('span', { class: 'vc-row__main' },
                h('span', { class: 'vc-row__title', text: name }),
                account.email && account.email !== name ? h('span', { class: 'vc-row__sub', text: account.email }) : null),
            account.hasPassword === false ? h('span', { class: 'vc-chip', 'data-tone': 'warn', text: 'Passwort fehlt' }) : null,
            h('span', { class: 'st-account__actions' },
                h('label', { class: 'vc-switch', title: account.active ? 'Konto ausschalten' : 'Konto einschalten' },
                    toggle,
                    h('span', { class: 'vc-switch__track' }),
                    h('span', { class: 'st-account__state', text: account.active ? 'Aktiv' : 'Inaktiv' })),
                remove));
    }

    async function toggleAccount(account, toggle) {
        const active = toggle.checked;
        toggle.disabled = true;
        try {
            await postJSON('/api/accounts/toggle', { id: account.id, active }, 'Fehler beim Aktivieren/Deaktivieren');
            toast('Konto wurde ' + (active ? 'aktiviert' : 'deaktiviert'), 'ok');
        } catch (error) {
            console.error('Error toggling account:', error);
            toast('Fehler: ' + error.message, 'error');
        }
        // Reloading also puts the switch back after an error
        await loadAccounts();
        refreshNavigation();
    }

    async function deleteAccount(account) {
        const confirmed = await confirmDialog({
            title: 'Konto löschen?',
            body: [
                ['Das Konto ', h('strong', { text: accountName(account) }), ' wird aus ViCockpit entfernt. Seine Anlagen erscheinen danach nicht mehr.'],
                'Das ViCare-Konto selbst bleibt bestehen.',
            ],
            confirm: 'Konto löschen',
            danger: true,
        });
        if (!confirmed) return;

        try {
            await postJSON('/api/accounts/delete', { id: account.id }, 'Fehler beim Löschen');
            toast('Konto wurde gelöscht', 'ok');
            await loadAccounts();
            refreshNavigation();
        } catch (error) {
            console.error('Error deleting account:', error);
            toast('Fehler beim Löschen: ' + error.message, 'error');
        }
    }

    function openAddDialog() {
        $('stAddError').hidden = true;
        showDialog($('stAddDialog'), $('accountName'));
    }

    async function addAccount(event) {
        event.preventDefault();

        const button = $('addButton');
        const errorBox = $('stAddError');
        errorBox.hidden = true;
        setBusy(button, true, 'Füge hinzu …');

        const accountData = {
            name: $('accountName').value,
            email: $('accountEmail').value,
            password: $('accountPassword').value,
            clientId: $('accountClientId').value,
            active: true,
        };

        try {
            await postJSON('/api/accounts/add', accountData, 'Fehler beim Hinzufügen');
            setBusy(button, false);
            $('addAccountForm').reset();
            hideDialog($('stAddDialog'));
            toast('Konto wurde hinzugefügt', 'ok');
            await loadAccounts();
            refreshNavigation();
        } catch (error) {
            console.error('Error adding account:', error);
            // The error stays next to the form, so the input can be corrected
            errorBox.lastElementChild.textContent = 'Fehler beim Hinzufügen: ' + error.message;
            errorBox.hidden = false;
        } finally {
            setBusy(button, false);
        }
    }

    // ------------------------------------------------------------------
    // Form values
    // ------------------------------------------------------------------

    // Reads a number field. Returns null when the value is outside its range.
    function readNumber(id) {
        const range = RANGES[id];
        const value = parseInt($(id).value, 10);
        return Number.isInteger(value) && value >= range.min && value <= range.max ? value : null;
    }

    // Value for an estimate: the field if it holds a number, otherwise its default
    function estimateValue(id) {
        const value = parseInt($(id).value, 10);
        return value > 0 ? value : RANGES[id].fallback;
    }

    // Collects the number fields of a form. While the recorder is switched off its
    // fields are hidden: an invalid value there falls back to the saved one instead
    // of blocking the save. Returns null after pointing at the first invalid field.
    function readNumbers(enabled, fields) {
        const values = {};
        for (const [id, saved] of fields) {
            let value = readNumber(id);
            if (value === null && !enabled) value = saved || RANGES[id].fallback;
            if (value === null) {
                const range = RANGES[id];
                toast(range.label + ': Bitte eine ganze Zahl von ' + range.min + ' bis ' + number(range.max) + ' eingeben.', 'error');
                $(id).focus();
                return null;
            }
            values[id] = value;
        }
        return values;
    }

    function archiveFormState() {
        return JSON.stringify([$('archiveEnabled').checked, $('retentionDays').value, $('refreshInterval').value, $('databasePath').value]);
    }

    function tempLogFormState() {
        return JSON.stringify([$('tempLogEnabled').checked, $('tempSampleInterval').value, $('tempRetentionDays').value]);
    }

    // Marks a form whose values differ from what was loaded or saved last
    function trackChanges(form, chip, state) {
        let clean = state();
        const update = () => { chip.hidden = state() === clean; };
        form.addEventListener('input', update);
        form.addEventListener('change', update);
        return {
            markClean() { clean = state(); update(); },
            isDirty() { return state() !== clean; },
        };
    }

    // ------------------------------------------------------------------
    // Event archive
    // ------------------------------------------------------------------

    let archiveChanges = null;

    function toggleArchiveSettings(enabled) {
        $('archiveSettings').hidden = !enabled;
    }

    // Assumes one API call per installation and refresh
    function updateApiCallEstimation() {
        const refreshInterval = estimateValue('refreshInterval');
        const callsPerDay = Math.round((24 * 60) / refreshInterval);
        const callsPerMonth = Math.round(callsPerDay * 30);

        $('estRefreshInterval').textContent = number(refreshInterval);
        $('estDailyCalls').textContent = number(callsPerDay);
        $('estMonthlyCalls').textContent = number(callsPerMonth);
    }

    // The recording writes into the database of the archive; its form shows which one
    function mirrorDatabasePath() {
        $('stTempDatabasePath').textContent = $('databasePath').value || DEFAULT_DB_PATH;
    }

    // The full synchronisation needs the archive; the backend refuses it otherwise
    function updateFullSync() {
        const possible = !archiveSaved || Boolean(archiveSaved.enabled);
        const button = $('fullSyncBtn');
        if (!button.classList.contains('is-busy')) button.disabled = !possible;
        $('stFullSyncHint').hidden = possible;
    }

    async function loadArchiveSettings() {
        try {
            const settings = await getJSON('/api/event-archive/settings', 'Fehler beim Laden der Einstellungen');
            archiveSaved = settings;
            $('archiveEnabled').checked = settings.enabled || false;
            $('retentionDays').value = settings.retentionDays || RANGES.retentionDays.fallback;
            $('refreshInterval').value = settings.refreshInterval || RANGES.refreshInterval.fallback;
            $('databasePath').value = settings.databasePath || DEFAULT_DB_PATH;
            $('refreshIntervalInfo').textContent = number(settings.refreshInterval || RANGES.refreshInterval.fallback);

            updateApiCallEstimation();
            toggleArchiveSettings(settings.enabled);
            mirrorDatabasePath();
            archiveChanges.markClean();
            updateFullSync();
        } catch (error) {
            console.error('Error loading archive settings:', error);
            toast('Die Einstellungen des Ereignisarchivs konnten nicht geladen werden: ' + error.message, 'error');
        }
    }

    async function saveArchiveSettings(event) {
        event.preventDefault();

        const enabled = $('archiveEnabled').checked;
        const numbers = readNumbers(enabled, [
            ['retentionDays', archiveSaved && archiveSaved.retentionDays],
            ['refreshInterval', archiveSaved && archiveSaved.refreshInterval],
        ]);
        if (!numbers) return;

        const settings = {
            enabled,
            retentionDays: numbers.retentionDays,
            refreshInterval: numbers.refreshInterval,
            databasePath: $('databasePath').value,
        };

        const button = $('saveArchiveButton');
        setBusy(button, true, 'Speichere …');
        try {
            await postJSON('/api/event-archive/settings/set', settings, 'Fehler beim Speichern');
            archiveSaved = settings;
            archiveChanges.markClean();
            toast('Die Einstellungen des Ereignisarchivs wurden gespeichert', 'ok');

            $('refreshIntervalInfo').textContent = number(settings.refreshInterval);
            updateApiCallEstimation();
            updateFullSync();
            // The backend restarts its scheduler in the background
            setTimeout(loadArchiveStats, 1000);
        } catch (error) {
            console.error('Error saving archive settings:', error);
            toast('Fehler beim Speichern: ' + error.message, 'error');
        } finally {
            setBusy(button, false);
        }
    }

    async function loadArchiveStats() {
        try {
            const stats = await getJSON('/api/event-archive/stats', 'Fehler beim Laden der Statistiken');
            const enabled = Boolean(stats.enabled);
            const running = Boolean(stats.schedulerRunning);
            const state = !enabled ? 'off' : running ? 'on' : 'warn';
            const word = !enabled ? 'Ausgeschaltet' : running ? 'Läuft' : 'Gestoppt';

            setState($('statsSchedulerStatus'), state, word);
            setReadout($('statsTotalEvents'), enabled ? number(stats.totalEvents || 0) : null);
            setReadout($('statsOldestEvent'), !enabled ? null : stats.oldestEvent ? dateTime(stats.oldestEvent) : 'Keine Ereignisse');
            $('statsDatabasePath').textContent = stats.databasePath || '–';
            $('stArchiveNote').hidden = !enabled;
            setLamp('stLampArchive', state, enabled && running ? 'Läuft · ' + number(stats.totalEvents || 0) + ' Ereignisse' : word);
            stamp();
        } catch (error) {
            console.error('Error loading archive stats:', error);
            setState($('statsSchedulerStatus'), 'warn', 'Unbekannt');
            setLamp('stLampArchive', 'warn', 'Nicht geladen');
        }
    }

    async function startFullSync() {
        const confirmed = await confirmDialog({
            title: 'Vollständige Synchronisation starten?',
            body: [
                'Holt alle verfügbaren Ereignisse von der Viessmann-API und speichert sie in der Datenbank.',
                'Die API liefert üblicherweise nur die Ereignisse der letzten 10 bis 15 Tage.',
                'Der Vorgang läuft im Hintergrund.',
            ],
            confirm: 'Synchronisation starten',
        });
        if (!confirmed) return;

        const button = $('fullSyncBtn');
        setBusy(button, true, 'Synchronisation läuft …');
        try {
            await postJSON('/api/accounts/fullsync', { days: FULL_SYNC_DAYS }, 'Fehler beim Starten der Synchronisation');
            toast('Die vollständige Synchronisation wurde gestartet und läuft im Hintergrund. Den Fortschritt zeigen die Server-Logs.', 'ok');
        } catch (error) {
            console.error('Error starting full sync:', error);
            toast('Fehler beim Starten der Synchronisation: ' + error.message, 'error');
        } finally {
            // The button rests for a moment, so the synchronisation is not started twice
            setTimeout(() => {
                setBusy(button, false);
                updateFullSync();
            }, 3000);
        }
    }

    // ------------------------------------------------------------------
    // Recording of temperatures and operating data
    // ------------------------------------------------------------------

    let tempLogChanges = null;

    function toggleTempLogSettings(enabled) {
        $('tempLogSettings').hidden = !enabled;
    }

    // Assumes one API call per installation and sample
    function updateTempApiCallEstimation() {
        const sampleInterval = estimateValue('tempSampleInterval');
        const callsPerDay = Math.round((24 * 60) / sampleInterval);
        const callsPerMonth = Math.round(callsPerDay * 30);
        const callsPer10Min = Math.round(10 / sampleInterval);

        $('tempEstSampleInterval').textContent = number(sampleInterval);
        $('tempEstDailyCalls').textContent = number(callsPerDay);
        $('tempEstMonthlyCalls').textContent = number(callsPerMonth);
        $('tempEst10MinCalls').textContent = number(callsPer10Min);
    }

    async function loadTempLogSettings() {
        try {
            const settings = await getJSON('/api/temperature-log/settings', 'Fehler beim Laden der Einstellungen');
            tempLogSaved = settings;
            $('tempLogEnabled').checked = settings.enabled || false;
            $('tempSampleInterval').value = settings.sample_interval || RANGES.tempSampleInterval.fallback;
            $('tempRetentionDays').value = settings.retention_days || RANGES.tempRetentionDays.fallback;
            $('tempSampleIntervalInfo').textContent = number(settings.sample_interval || RANGES.tempSampleInterval.fallback);

            updateTempApiCallEstimation();
            toggleTempLogSettings(settings.enabled);
            tempLogChanges.markClean();
        } catch (error) {
            console.error('Error loading temperature log settings:', error);
            toast('Die Einstellungen der Datenaufzeichnung konnten nicht geladen werden: ' + error.message, 'error');
        }
    }

    async function saveTempLogSettings(event) {
        event.preventDefault();

        const enabled = $('tempLogEnabled').checked;
        const numbers = readNumbers(enabled, [
            ['tempSampleInterval', tempLogSaved && tempLogSaved.sample_interval],
            ['tempRetentionDays', tempLogSaved && tempLogSaved.retention_days],
        ]);
        if (!numbers) return;

        const settings = {
            enabled,
            sample_interval: numbers.tempSampleInterval,
            retention_days: numbers.tempRetentionDays,
            // The recording shares the database with the event archive
            database_path: $('databasePath').value || DEFAULT_DB_PATH,
        };

        const button = $('saveTempLogButton');
        setBusy(button, true, 'Speichere …');
        try {
            await postJSON('/api/temperature-log/settings/set', settings, 'Fehler beim Speichern');
            tempLogSaved = settings;
            tempLogChanges.markClean();
            toast('Die Einstellungen der Datenaufzeichnung wurden gespeichert', 'ok');

            $('tempSampleIntervalInfo').textContent = number(settings.sample_interval);
            updateTempApiCallEstimation();
            setTimeout(loadTempLogStats, 1000);
        } catch (error) {
            console.error('Error saving temperature log settings:', error);
            toast('Fehler beim Speichern: ' + error.message, 'error');
        } finally {
            setBusy(button, false);
        }
    }

    // Also delivers the API usage of the whole application
    async function loadTempLogStats() {
        try {
            const stats = await getJSON('/api/temperature-log/stats', 'Fehler beim Laden der Statistiken');
            const enabled = Boolean(stats.enabled);
            const running = Boolean(stats.scheduler_running);
            const state = !enabled ? 'off' : running ? 'on' : 'warn';
            const word = !enabled ? 'Ausgeschaltet' : running ? 'Läuft' : 'Gestoppt';

            setState($('tempStatsSchedulerStatus'), state, word);
            setReadout($('tempStatsTotalSnapshots'), number(stats.total_snapshots || 0));
            $('stTempLogNote').hidden = !enabled;
            setLamp('stLampTempLog', state, enabled && running && stats.sample_interval
                ? 'Läuft · alle ' + number(stats.sample_interval) + ' Min.' : word);

            renderQuota(stats);
            stamp();
        } catch (error) {
            console.error('Error loading temperature log stats:', error);
            setState($('tempStatsSchedulerStatus'), 'warn', 'Unbekannt');
            setLamp('stLampTempLog', 'warn', 'Nicht geladen');
            setLamp('stLampApi', 'warn', 'Nicht geladen');
        }
    }

    // ------------------------------------------------------------------
    // API quota
    // ------------------------------------------------------------------

    function renderQuota(stats) {
        const windows = [
            { usage: stats.api_usage_10min || 0, limit: stats.api_limit_10min || 110, value: 'tempStatsApiUsage10Min', max: 'tempStatsApiLimit10Min', text: 'stLimit10MinText', meter: 'stMeter10Min' },
            { usage: stats.api_usage_24hr || 0, limit: stats.api_limit_24hr || 1400, value: 'tempStatsApiUsage24Hr', max: 'tempStatsApiLimit24Hr', text: 'stLimit24HrText', meter: 'stMeter24Hr' },
        ];

        let worst = 0;
        windows.forEach((entry) => {
            const share = entry.usage / entry.limit;
            worst = Math.max(worst, share);
            $(entry.value).textContent = number(entry.usage);
            $(entry.max).textContent = number(entry.limit);
            $(entry.text).textContent = number(entry.limit);

            const meter = $(entry.meter);
            meter.dataset.tone = share >= 1 ? 'error' : share >= 0.8 ? 'warn' : 'accent';
            meter.firstElementChild.style.setProperty('--value', Math.min(100, Math.round(share * 100)) + '%');
        });

        const day = windows[1];
        setLamp('stLampApi', worst >= 1 ? 'alarm' : worst >= 0.8 ? 'warn' : 'on',
            number(day.usage) + ' von ' + number(day.limit) + ' in 24 h');
    }

    // ------------------------------------------------------------------
    // Jump marks
    // ------------------------------------------------------------------

    function initAnchors() {
        const bar = $('stAnchors');
        const links = Array.from(bar.querySelectorAll('a'));
        const sections = links.map((link) => $(link.getAttribute('href').slice(1)));
        let scheduled = false;

        const update = () => {
            scheduled = false;
            const line = bar.getBoundingClientRect().bottom + 32;
            let current = 0;
            sections.forEach((section, index) => {
                if (section.getBoundingClientRect().top <= line) current = index;
            });
            // The last section may be too short to reach the line
            if (window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) {
                current = sections.length - 1;
            }
            links.forEach((link, index) => {
                if (index === current) link.setAttribute('aria-current', 'true');
                else link.removeAttribute('aria-current');
            });
        };

        const schedule = () => {
            if (scheduled) return;
            scheduled = true;
            requestAnimationFrame(update);
        };
        window.addEventListener('scroll', schedule, { passive: true });
        window.addEventListener('resize', schedule);
        update();
    }

    // ------------------------------------------------------------------
    // Page
    // ------------------------------------------------------------------

    // Reloads what the backend knows. Forms with unsaved changes keep their values.
    async function refresh() {
        const button = $('stRefresh');
        button.disabled = true;
        button.classList.add('is-busy');
        await Promise.all([
            loadAccounts(),
            archiveChanges.isDirty() ? null : loadArchiveSettings(),
            tempLogChanges.isDirty() ? null : loadTempLogSettings(),
            loadArchiveStats(),
            loadTempLogStats(),
        ]);
        button.disabled = false;
        button.classList.remove('is-busy');
    }

    archiveChanges = trackChanges($('archiveSettingsForm'), $('stArchiveDirty'), archiveFormState);
    tempLogChanges = trackChanges($('tempLogSettingsForm'), $('stTempLogDirty'), tempLogFormState);

    initDialogs();
    initAnchors();

    $('stRefresh').addEventListener('click', refresh);
    $('stAddOpen').addEventListener('click', openAddDialog);
    $('addAccountForm').addEventListener('submit', addAccount);

    $('archiveEnabled').addEventListener('change', (event) => toggleArchiveSettings(event.target.checked));
    $('refreshInterval').addEventListener('input', updateApiCallEstimation);
    $('databasePath').addEventListener('input', mirrorDatabasePath);
    $('archiveSettingsForm').addEventListener('submit', saveArchiveSettings);
    $('fullSyncBtn').addEventListener('click', startFullSync);

    $('tempLogEnabled').addEventListener('change', (event) => toggleTempLogSettings(event.target.checked));
    $('tempSampleInterval').addEventListener('input', updateTempApiCallEstimation);
    $('tempLogSettingsForm').addEventListener('submit', saveTempLogSettings);

    refresh();

    setInterval(() => {
        if (document.hidden) return;
        loadArchiveStats();
        loadTempLogStats();
    }, STATS_REFRESH_MS);
})();
