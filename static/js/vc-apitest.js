// ViCockpit API test (templates/apitest.html): sends one request to the Viessmann API
// through the backend (POST /api/test-request) and shows the answer.
// Every request counts against the quota of the API, and POST, PUT and DELETE can change
// the heating system. Therefore nothing is sent with the Enter key, only with the button.
(function () {
    'use strict';
    const { h, icon, toast } = window.ViCockpit;

    const API_BASE = 'https://api.viessmann-climatesolutions.com/iot/v2';
    // Quick selection: a click fills the URL and changes nothing else
    const PRESETS = [
        { label: 'HEMS Timeseries', url: API_BASE + '/analytics-api/dataLake/hems/v0/timeseries' },
        { label: 'Installations', url: API_BASE + '/equipment/installations' },
        { label: 'Features', url: API_BASE + '/features/installations' },
    ];
    // Methods whose request carries the JSON body
    const BODY_METHODS = ['POST', 'PUT'];
    const COPIED_MS = 2000;

    const $ = (id) => document.getElementById(id);

    let selectedMethod = 'GET';
    let authMode = 'account'; // 'account' or 'custom'
    let sending = false;

    // ------------------------------------------------------------------
    // Small helpers
    // ------------------------------------------------------------------

    function formatDuration(ms) {
        if (ms < 1000) return Math.round(ms) + ' ms';
        return (ms / 1000).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 2 }) + ' s';
    }

    // The backend passes a JSON answer on as parsed JSON and everything else as text
    function formatBody(body) {
        if (body === undefined || body === null) return '';
        if (typeof body === 'string') {
            try {
                return JSON.stringify(JSON.parse(body), null, 2);
            } catch (e) {
                return body;
            }
        }
        try {
            return JSON.stringify(body, null, 2);
        } catch (e) {
            return String(body);
        }
    }

    // Without HTTPS the browser has no clipboard API, and it may refuse it without focus:
    // copy through a selection instead
    async function copyText(text) {
        if (navigator.clipboard && window.isSecureContext) {
            try {
                await navigator.clipboard.writeText(text);
                return;
            } catch (e) {
                // falls back to the selection below
            }
        }
        const area = h('textarea', { class: 'at-clip', readonly: true, 'aria-hidden': 'true', tabindex: '-1' });
        area.value = text;
        document.body.append(area);
        area.select();
        const copied = document.execCommand('copy');
        area.remove();
        if (!copied) throw new Error('vom Browser nicht erlaubt');
    }

    // ------------------------------------------------------------------
    // Request form
    // ------------------------------------------------------------------

    // Problems of the input and of loading the accounts stay next to the send button, where
    // the eyes are after a click. The field in question is marked and gets the focus without
    // scrolling the message away.
    function showFormError(message, field) {
        const box = $('errorContainer');
        box.lastElementChild.textContent = message;
        box.hidden = false;
        if (field) {
            field.setAttribute('aria-invalid', 'true');
            field.focus({ preventScroll: true });
        }
    }

    function clearFormError() {
        $('errorContainer').hidden = true;
        document.querySelectorAll('#atForm [aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'));
    }

    function setAuthMode(mode) {
        authMode = mode;
        $('authModeAccount').setAttribute('aria-pressed', String(mode === 'account'));
        $('authModeCustom').setAttribute('aria-pressed', String(mode === 'custom'));
        $('accountSelectGroup').hidden = mode !== 'account';
        $('customCredentialsGroup').hidden = mode !== 'custom';
    }

    function setMethod(method) {
        selectedMethod = method;
        document.querySelectorAll('#atMethods [data-method]').forEach((btn) => {
            btn.setAttribute('aria-pressed', String(btn.dataset.method === method));
        });
        $('requestBodyGroup').hidden = BODY_METHODS.indexOf(method) === -1;
        $('atWriteHint').hidden = method === 'GET';
    }

    function accountLabel(account) {
        return account.name || account.id || '';
    }

    // All stored accounts, also the inactive ones; an active one is preselected
    async function loadAccounts() {
        const select = $('accountSelect');
        try {
            const response = await fetch('/api/accounts');
            if (!response.ok) throw new Error('HTTP ' + response.status);
            const data = await response.json();
            // The backend keeps the accounts in a map, so their order changes between requests
            const accounts = (data.accounts || []).slice().sort((a, b) => accountLabel(a).localeCompare(accountLabel(b), 'de'));

            if (!accounts.length) {
                select.replaceChildren(h('option', { value: '', text: 'Keine Konten vorhanden' }));
                return;
            }
            select.replaceChildren(...accounts.map((account) => h('option', {
                value: account.id,
                text: accountLabel(account) + (account.active ? '' : ' (inaktiv)'),
            })));
            const active = accounts.find((account) => account.active);
            if (active) select.value = active.id;
        } catch (error) {
            console.error('Error loading accounts:', error);
            select.replaceChildren(h('option', { value: '', text: 'Konten nicht geladen' }));
            showFormError('Fehler beim Laden der Konten: ' + error.message);
        }
    }

    function renderPresets() {
        const buttons = PRESETS.map((preset) => {
            const button = h('button', { type: 'button', class: 'vc-btn vc-btn--sm', title: preset.url, text: preset.label });
            button.addEventListener('click', () => { $('apiUrl').value = preset.url; });
            return button;
        });
        $('atDeviceSelect').before(...buttons);
    }

    function houseLabel(house) {
        return house.name || house.location || 'Installation ' + house.installationId;
    }

    // The devices of all houses as a further quick selection: picking one fills the URL
    // of its features. The list comes from the navigation (/api/structure, no API request);
    // the house chosen there comes first.
    function renderDevices() {
        const select = $('atDeviceSelect');
        const current = window.ViCockpit.house();
        const currentId = current ? current.installationId : null;
        const houses = window.ViCockpit.houses().slice()
            .sort((a, b) => (b.installationId === currentId) - (a.installationId === currentId));
        const groups = houses.map((house) => {
            const seen = new Set();
            const devices = (house.areas || []).flatMap((area) => area.devices || []).concat(house.other || []);
            const options = devices.map((device) => {
                // A device with ventilation features is listed twice
                const key = device.gatewaySerial + '/' + device.deviceId;
                if (seen.has(key)) return null;
                seen.add(key);
                return h('option', {
                    value: API_BASE + '/features/installations/' + encodeURIComponent(house.installationId) +
                        '/gateways/' + encodeURIComponent(device.gatewaySerial) +
                        '/devices/' + encodeURIComponent(device.deviceId) + '/features',
                    text: (device.name || device.modelId || device.deviceType) + ' · Gateway ' + device.gatewaySerial + ' · Gerät ' + device.deviceId,
                });
            }).filter(Boolean);
            return options.length ? h('optgroup', { label: houseLabel(house) }, options) : null;
        }).filter(Boolean);

        select.replaceChildren(h('option', { value: '', text: 'Features eines Geräts …' }), ...groups);
        select.hidden = !groups.length;
    }

    // ------------------------------------------------------------------
    // Response
    // ------------------------------------------------------------------

    function setResult(...nodes) {
        $('atResult').replaceChildren(...nodes);
    }

    function showIdle() {
        setResult(h('div', { class: 'vc-empty' },
            icon('code'),
            h('span', { text: 'Noch keine Anfrage gesendet. Die Antwort erscheint hier mit Status und Dauer.' })));
    }

    function showLoading() {
        setResult(h('div', { class: 'vc-empty', id: 'loadingIndicator', role: 'status' },
            h('span', { class: 'vc-spinner' }),
            h('span', { text: 'Sende Anfrage …' })));
    }

    // The request did not get an answer of the API: the backend refused it or was not reachable
    function showFailure(message) {
        setResult(h('div', { class: 'vc-alert', 'data-tone': 'error', role: 'alert' },
            icon('alert'),
            h('span', { class: 'at-message', text: message })));
    }

    function showResponse(request, statusCode, body, durationMs) {
        const ok = statusCode >= 200 && statusCode < 300;
        const text = formatBody(body);

        const copy = h('button', { type: 'button', class: 'vc-btn vc-btn--sm at-copy', title: 'Antwort in die Zwischenablage kopieren' },
            icon('copy'), h('span', { text: 'Kopieren' }));
        copy.addEventListener('click', () => copyResponse(copy, text));

        setResult(
            h('div', { class: 'at-meta', role: 'status' },
                h('span', { class: 'vc-chip', id: 'statusBadge', 'data-tone': ok ? 'ok' : 'error', text: 'Status: ' + (statusCode || 'unbekannt') }),
                h('span', { class: 'vc-stamp', title: 'Dauer der Anfrage über ViCockpit', text: formatDuration(durationMs) }),
                h('span', { class: 'at-reqline', title: request.method + ' ' + request.url },
                    h('strong', { text: request.method }), ' ' + request.url),
                text ? copy : null),
            text
                ? h('pre', { class: 'vc-code at-code', id: 'responseBody', tabindex: '0', text })
                : h('p', { class: 'vc-card__note', id: 'responseBody', text: 'Die Antwort hat keinen Inhalt.' }));
    }

    async function copyResponse(button, text) {
        try {
            await copyText(text);
        } catch (error) {
            toast('Kopieren nicht möglich: ' + error.message, 'error');
            return;
        }
        if (button.dataset.done) return;
        button.dataset.done = '1';
        button.replaceChildren(icon('check'), h('span', { text: 'Kopiert' }));
        setTimeout(() => {
            delete button.dataset.done;
            button.replaceChildren(icon('copy'), h('span', { text: 'Kopieren' }));
        }, COPIED_MS);
    }

    // ------------------------------------------------------------------
    // Sending
    // ------------------------------------------------------------------

    function setSending(busy) {
        sending = busy;
        $('submitBtn').disabled = busy;
    }

    // Returns the payload of /api/test-request, or null after pointing at the first problem
    function readRequest() {
        const url = $('apiUrl').value.trim();
        const bodyText = $('requestBody').value.trim();

        if (!url) {
            showFormError('Bitte gib eine URL ein.', $('apiUrl'));
            return null;
        }

        const payload = { method: selectedMethod, url };

        if (authMode === 'account') {
            const accountId = $('accountSelect').value;
            if (!accountId) {
                showFormError('Bitte wähle ein Konto aus.', $('accountSelect'));
                return null;
            }
            payload.account_id = accountId;
        } else {
            const email = $('customEmail').value.trim();
            const password = $('customPassword').value.trim();
            const clientId = $('customClientId').value.trim();
            const clientSecret = $('customClientSecret').value.trim();

            if (!email || !password || !clientId) {
                showFormError('Bitte fülle alle Pflichtfelder aus (E-Mail, Passwort, Client-ID).',
                    $(!email ? 'customEmail' : !password ? 'customPassword' : 'customClientId'));
                return null;
            }
            payload.custom_credentials = { email, password, client_id: clientId, client_secret: clientSecret || '' };
        }

        if (BODY_METHODS.indexOf(selectedMethod) !== -1 && bodyText) {
            try {
                payload.body = JSON.parse(bodyText);
            } catch (error) {
                showFormError('Ungültiges JSON im Body: ' + error.message, $('requestBody'));
                return null;
            }
        }
        return payload;
    }

    async function sendRequest() {
        if (sending) return;
        clearFormError();

        const payload = readRequest();
        if (!payload) {
            $('errorContainer').scrollIntoView({ block: 'nearest' });
            return;
        }

        setSending(true);
        showLoading();
        revealResponse();

        const started = performance.now();
        try {
            const response = await fetch('/api/test-request', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            const answer = await response.text();
            let data;
            try {
                data = JSON.parse(answer);
            } catch (e) {
                throw new Error(answer.trim() || 'HTTP ' + response.status);
            }

            if (data && data.success) {
                showResponse(payload, data.status_code, data.response, performance.now() - started);
            } else {
                showFailure('Fehler: ' + ((data && data.error) || 'Unbekannter Fehler'));
            }
        } catch (error) {
            showFailure('Anfrage fehlgeschlagen: ' + error.message);
        } finally {
            setSending(false);
            revealResponse();
        }
    }

    // On a narrow window the response follows below the form: bring its head into view,
    // once for the busy state and again when the answer has made the page longer
    function revealResponse() {
        const card = $('responseContainer');
        const top = card.getBoundingClientRect().top;
        if (top < 0 || top > window.innerHeight * 0.4) card.scrollIntoView({ block: 'start' });
    }

    // ------------------------------------------------------------------
    // Start
    // ------------------------------------------------------------------

    $('authModeAccount').addEventListener('click', () => setAuthMode('account'));
    $('authModeCustom').addEventListener('click', () => setAuthMode('custom'));
    document.querySelectorAll('#atMethods [data-method]').forEach((btn) => {
        btn.addEventListener('click', () => setMethod(btn.dataset.method));
    });
    $('atDeviceSelect').addEventListener('change', (event) => {
        const select = event.target;
        if (!select.value) return;
        $('apiUrl').value = select.value;
        // The select works like a menu: it shows its title again
        select.selectedIndex = 0;
    });
    $('submitBtn').addEventListener('click', sendRequest);
    $('atForm').addEventListener('submit', (event) => event.preventDefault());
    $('atForm').addEventListener('input', (event) => event.target.removeAttribute('aria-invalid'));

    renderPresets();
    showIdle();
    loadAccounts();
    if (window.ViCockpit) {
        window.ViCockpit.ready.then(renderDevices);
        // Choosing another house in the navigation only reorders the list, the form stays
        window.ViCockpit.onHouseChange(renderDevices);
    }
})();
