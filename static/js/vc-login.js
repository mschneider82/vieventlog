// ViCockpit sign-in (templates/login.html): the backend tests the ViCare credentials
// (POST /api/login {email, password, clientId}), stores them and the page goes on to the
// start page. Credentials the backend already has are shown and fill the form.
(function () {
    'use strict';

    const REDIRECT_MS = 1500;
    const BUTTON_LABEL = 'Anmelden & Testen';

    // Messages of the backend that the page shows in German
    const SERVER_MESSAGES = {
        'Email, password, and client ID are required': 'E-Mail, Passwort und Client-ID sind erforderlich.',
    };

    // Look of the three kinds of message: tone of .vc-alert and icon
    const MESSAGE_LOOK = {
        info: { tone: null, icon: 'info' },
        success: { tone: 'ok', icon: 'check' },
        warn: { tone: 'warn', icon: 'alert' },
        error: { tone: 'error', icon: 'alert' },
    };

    const $ = (id) => document.getElementById(id);

    let isLoading = false;

    function showMessage(text, type) {
        const box = $('message');
        const look = MESSAGE_LOOK[type] || MESSAGE_LOOK.info;
        if (look.tone) box.dataset.tone = look.tone;
        else delete box.dataset.tone;
        box.querySelector('use').setAttribute('href', '#vc-i-' + look.icon);
        box.lastElementChild.textContent = text;
        box.hidden = false;
    }

    function setLoading(loading) {
        isLoading = loading;
        const button = $('submitBtn');
        button.disabled = loading;
        button.classList.toggle('is-busy', loading);
        $('lgSpinner').hidden = !loading;
        $('buttonText').textContent = loading ? 'Wird getestet …' : BUTTON_LABEL;
    }

    // The backend answers with JSON ({success, error}); anything else (a proxy, a server
    // error) becomes the error text, as long as it is short enough to be read
    function errorOf(response, body, data) {
        if (data && data.error) return SERVER_MESSAGES[data.error] || data.error;
        if (data === null) {
            const text = body.trim();
            return text && text.length <= 200 ? text : 'HTTP ' + response.status;
        }
        return 'Anmeldung fehlgeschlagen';
    }

    async function checkStoredCredentials() {
        try {
            const response = await fetch('/api/credentials/check');
            const data = await response.json();

            if (data.hasCredentials) {
                $('storedEmail').textContent = 'E-Mail: ' + data.email;
                $('storedInfo').hidden = false;
                $('email').value = data.email;
                if (data.clientId) $('clientId').value = data.clientId;
            }
        } catch (error) {
            console.error('Error checking credentials:', error);
        }
    }

    async function login(event) {
        event.preventDefault();
        if (isLoading) return;

        const email = $('email').value;
        const password = $('password').value;
        const clientId = $('clientId').value;

        setLoading(true);
        showMessage('Verbindung wird getestet …', 'info');

        let signedIn = false;
        try {
            const response = await fetch('/api/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password, clientId }),
            });
            const body = await response.text();
            let data = null;
            try {
                data = JSON.parse(body);
            } catch (e) {
                data = null;
            }

            if (response.ok && data && data.success) {
                signedIn = true;
                // "stored" is missing when the server could not keep the login (build without keyring)
                if (!data.stored) {
                    showMessage('Angemeldet, aber nicht gespeichert: gilt bis zum Neustart. Weiterleitung …', 'warn');
                    setTimeout(() => { window.location.href = '/'; }, REDIRECT_MS * 3);
                } else {
                    showMessage('Erfolgreich angemeldet. Weiterleitung …', 'success');
                    setTimeout(() => { window.location.href = '/'; }, REDIRECT_MS);
                }
            } else {
                showMessage('Fehler: ' + errorOf(response, body, data), 'error');
            }
        } catch (error) {
            showMessage('Verbindungsfehler: ' + error.message, 'error');
        } finally {
            setLoading(false);
            // Until the redirect the form must not be sent a second time
            if (signedIn) $('submitBtn').disabled = true;
        }
    }

    $('loginForm').addEventListener('submit', login);
    checkStoredCredentials();
})();
