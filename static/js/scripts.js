// ViCockpit automation: user scripts with list, editor, test run, run log, AI help and weather settings.
(function () {
    'use strict';
    const { h, icon, lampbox, readEvents } = window.ViCockpit;

    const $ = (id) => document.getElementById(id);
    const esc = ViMarkdown.escapeHtml;

    const TEMPLATES = {
        outside: {
            name: 'Warmwasser nach Außentemperatur',
            description: 'Über 18,5 °C (2-h-Mittel) Warmwasser 50 °C, unter 17,5 °C 53 °C',
            schedule: '*/5 * * * *',
            code: [
                '// Mittelwert der letzten 2 Stunden glättet kurze Schwankungen',
                'let t = history("outside_temp", 120, "avg") ?? outsideTemp();',
                'log("Außentemperatur (Mittel):", t);',
                'if t > 18.5 {',
                '  setDhwTemperature(50)',
                '} else if t < 17.5 {',
                '  setDhwTemperature(53)',
                '} else {',
                '  false // Schaltlücke: nichts ändern',
                '}',
            ].join('\n'),
        },
        charge: {
            name: 'Warmwasser um 17 Uhr',
            description: 'Startet täglich um 17:00 eine einmalige Warmwasserbereitung',
            schedule: '0 17 * * *',
            code: 'startDhwOneTimeCharge()',
        },
        sun: {
            name: 'Warmwasser bei Sonne',
            description: 'Mittags bei sonniger Vorhersage einmal täglich Warmwasser bereiten (z.B. mit PV-Strom)',
            schedule: '0 11-14 * * *',
            code: [
                '// Benötigt die Wetter-Einstellungen (Schaltfläche „Wetter“ oben auf der Seite Automatisierung)',
                'let today = now().Format("2006-01-02");',
                'log("Wetter:", weather().description, "– sonnig in den nächsten 3 h:", sunny(3));',
                'if sunny(3) && get("sunCharge") != today {',
                '  startDhwOneTimeCharge(); set("sunCharge", today)',
                '} else {',
                '  false',
                '}',
            ].join('\n'),
        },
        pv: {
            name: 'PV-Überschuss → Warmwasser (evcc)',
            description: 'Warmwasser bereiten, wenn evcc seit 30 Minuten mehr als 2 kW Einspeisung meldet',
            schedule: '*/5 * * * *',
            code: [
                '// IP-Adresse durch die des evcc-Rechners ersetzen.',
                '// grid.power: positiv = Netzbezug, negativ = Einspeisung (W)',
                'let grid = httpGet("http://192.168.1.10:7070/api/state", "grid.power");',
                'let since = grid != nil && grid < -2000 ? get("surplusSince", now().Unix()) : nil;',
                'set("surplusSince", since); // Beginn des Überschusses merken, nil = kein Überschuss',
                'let minutes = since == nil ? 0 : (now().Unix() - since) / 60;',
                'log("Netz:", grid, "W, Überschuss seit", round(minutes), "min");',
                'if minutes >= 30 && (dhwTemp() ?? 99) < 45 {',
                '  startDhwOneTimeCharge()',
                '} else {',
                '  false',
                '}',
            ].join('\n'),
        },
        filter: {
            name: 'Wartungshinweis Filter',
            description: 'Hinweis im Dashboard, wenn der Volumenstrom im Heizbetrieb gegenüber dem Referenzwert um 25 % gesunken ist',
            schedule: '*/15 * * * *',
            code: [
                '// Benötigt Temperatur-Logging. Referenzwert im Heizbetrieb bei sauberem Filter, z.B. aus dem Diagramm im Dashboard',
                'let ref = 1400; // l/h',
                '// Nur auswerten, wenn der Verdichter die letzten 30 Minuten durchlief (beim Takten ist der Volumenstrom zeitweise 0)',
                '// und, falls die Anlage die Stellung des 4/3-Wege-Ventils meldet, das Ventil die ganze Zeit auf Heizen stand',
                'let running = history("compressor_active", 30, "min") == 1;',
                'let valve = history("four_way_valve", 30, "max");',
                'let heating = valve == nil || (valve == "climateCircuitOne" && history("four_way_valve", 30, "min") == valve);',
                '// Median statt Mittelwert: einzelne Spitzen und kurze Warmwasser-Phasen verschieben ihn nicht',
                'let flow = history("volumetric_flow", 30, "median");',
                'let drop = running && heating && flow != nil ? (1 - flow / ref) * 100 : nil;',
                'log("Volumenstrom (Median):", flow, "l/h, Abfall:", drop == nil ? "–" : round(drop), "%, Verdichter lief:", running, ", Ventil:", valve ?? "nicht aufgezeichnet");',
                'if drop != nil && drop >= 25 {',
                '  setWarning("filter", "Der Volumenstrom ist im Heizbetrieb gegenüber dem Referenzwert um " + string(round(drop)) +',
                '    " % gesunken. Bitte Filter der Außeneinheit und Hydraulik prüfen.", "maintenance")',
                '} else if drop != nil && drop < 15 {',
                '  clearWarning("filter")',
                '} else {',
                '  false // Verdichter aus, Warmwasser, Abtauen oder Übergangsbereich: Hinweis unverändert lassen',
                '}',
            ].join('\n'),
        },
        flowpump: {
            name: 'Warnung Volumenstrom',
            description: 'Hinweis im Dashboard, wenn der Volumenstrom trotz hoher Pumpenleistung zu niedrig ist',
            schedule: '*/15 * * * *',
            code: [
                '// Benötigt Temperatur-Logging. Grenze an die eigene Anlage anpassen, z.B. aus dem Diagramm im Dashboard',
                'let minFlow = 800; // l/h, darunter ist der Volumenstrom zu niedrig',
                'let running = history("compressor_active", 30, "min") == 1; // Verdichter lief die letzten 30 Minuten durch',
                'let pump = history("internal_pump_target", 30, "avg");',
                'let flow = history("volumetric_flow", 30, "avg");',
                'log("Pumpe soll:", pump, "%, Volumenstrom:", flow, "l/h, Verdichter lief:", running);',
                'if running && (pump ?? 0) >= 80 && flow != nil && flow < minFlow {',
                '  setWarning("flow", "Volumenstrom nur " + string(round(flow)) + " l/h, obwohl die interne Pumpe " + string(round(pump)) +',
                '    " % Leistung anfordert (Mittel 30 min). Bitte Filter, Entlüftung und Ventile prüfen.")',
                '} else if running && flow != nil && flow >= minFlow * 1.1 {',
                '  clearWarning("flow")',
                '} else {',
                '  false // Verdichter aus oder Wert im Übergangsbereich: Hinweis unverändert lassen',
                '}',
            ].join('\n'),
        },
        blank: { name: 'Neues Skript', description: '', schedule: '*/5 * * * *', code: 'log("Außen:", outsideTemp())' },
    };

    const STATUS_LABELS = {
        executed: 'ausgeführt', 'dry-run': 'würde ausführen', unchanged: 'unverändert',
        'recently-done': 'kürzlich erledigt', updated: 'aktualisiert', error: 'Fehler',
    };
    // Chip tone of an action: done is green, "would do" carries the accent, faults are red
    const STATUS_TONES = { executed: 'ok', 'dry-run': 'accent', error: 'error' };

    const state = { scripts: [], devices: [], current: null, dirty: false };

    // ------------------------------------------------------------------
    // Small helpers
    // ------------------------------------------------------------------

    async function api(url, body) {
        const opts = body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
        const res = await fetch(url, opts);
        return res.json();
    }

    function fmtTime(iso) {
        if (!iso) return '–';
        return new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }

    // Time of day for today, date and time otherwise
    function fmtShort(iso) {
        const date = new Date(iso);
        if (!iso || isNaN(date)) return '–';
        const clock = date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
        if (date.toDateString() === new Date().toDateString()) return clock;
        return date.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) + ' ' + clock;
    }

    function iconHtml(name) { return icon(name).outerHTML; }

    // Status line: tone is ok, error or busy; without a tone the text is a plain note
    function setStatus(el, text, tone) {
        el.textContent = '';
        if (tone) el.dataset.tone = tone; else delete el.dataset.tone;
        if (!text) return;
        if (tone === 'busy') el.append(h('span', { class: 'vc-spinner vc-status__spinner' }));
        else if (tone === 'ok') el.append(icon('check'));
        else if (tone === 'error') el.append(icon('alert'));
        el.append(h('span', { text: text }));
    }

    // Replaces confirm(): resolves with true when the user confirms
    function askConfirm(options) {
        return new Promise((resolve) => {
            const ok = h('button', { type: 'button', class: 'vc-btn ' + (options.danger ? 'vc-btn--danger' : 'vc-btn--primary'), text: options.ok || 'OK' });
            const cancel = h('button', { type: 'button', class: 'vc-btn is-push', text: 'Abbrechen' });
            const dialog = h('div', { class: 'vc-dialog au-confirm' },
                h('div', { class: 'vc-dialog__panel', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': options.title },
                    h('div', { class: 'vc-dialog__head' }, h('h2', { class: 'vc-dialog__title', text: options.title })),
                    options.text ? h('div', { class: 'vc-dialog__body' }, h('p', { class: 'au-confirm__text', text: options.text })) : null,
                    h('div', { class: 'vc-dialog__foot' }, cancel, ok)));
            const previous = document.activeElement;
            const close = (result) => {
                document.removeEventListener('keydown', onKey, true);
                dialog.remove();
                if (previous && previous.focus) previous.focus();
                resolve(result);
            };
            // Capturing, so that Escape closes only this question and not the dialog below it
            const onKey = (e) => {
                if (e.key !== 'Escape') return;
                e.stopPropagation();
                close(false);
            };
            ok.onclick = () => close(true);
            cancel.onclick = () => close(false);
            dialog.addEventListener('click', (e) => { if (e.target === dialog) close(false); });
            document.addEventListener('keydown', onKey, true);
            document.body.appendChild(dialog);
            ok.focus();
        });
    }

    function setDirty(dirty) {
        state.dirty = dirty;
        $('dirtyChip').hidden = !dirty;
    }

    function discardChanges() {
        if (!state.dirty) return Promise.resolve(true);
        return askConfirm({ title: 'Ungespeicherte Änderungen verwerfen?', text: 'Die Änderungen am geöffneten Skript gehen verloren.', ok: 'Verwerfen', danger: true });
    }

    function deviceKey(d) { return [d.accountId, d.installationId, d.gatewaySerial, d.deviceId].join('|'); }

    function deviceLabel(d) {
        const found = state.devices.find((x) => deviceKey(x) === deviceKey(d));
        if (!found) return d.installationId + ' / ' + d.gatewaySerial;
        return (found.installationName || found.installationId) + ' – ' + found.modelId.replace(/^E3_/, '');
    }

    // Lamp of a script: red after a failed run, green while it is scheduled
    function scriptLamp(s) {
        if (s.lastStatus === 'error') return 'alarm';
        return s.enabled ? 'on' : null;
    }

    // ------------------------------------------------------------------
    // State of all scripts and list
    // ------------------------------------------------------------------
    async function loadScripts() {
        const data = await api('/api/scripts');
        state.scripts = data.success ? data.scripts : [];
        renderList();
        renderLamps();
    }

    function lampBox(label, value, state) {
        return lampbox({ label, value, state, title: value });
    }

    function renderLamps() {
        const box = $('auLamps');
        const scripts = state.scripts;
        box.hidden = !scripts.length;
        box.textContent = '';
        if (!scripts.length) return;

        const active = scripts.filter((s) => s.enabled);
        const failed = scripts.filter((s) => s.lastStatus === 'error');
        // The run that comes first among all active scripts
        let next = null;
        active.forEach((s) => {
            const at = s.nextRuns && s.nextRuns[0];
            if (at && (!next || new Date(at) < new Date(next.at))) next = { at: at, name: s.name };
        });
        const notices = document.querySelectorAll('#scriptWarnings .script-warning');
        const faults = document.querySelectorAll('#scriptWarnings .script-warning.lvl-error').length;

        box.append(
            lampBox('Aktiv', active.length + ' von ' + scripts.length + (scripts.length === 1 ? ' Skript' : ' Skripten'), active.length ? 'on' : 'off'),
            lampBox('Letzter Lauf', failed.length ? (failed.length === 1 ? 'Fehler in „' + failed[0].name + '“' : failed.length + ' Skripte mit Fehler') : 'Ohne Fehler',
                failed.length ? 'alarm' : null),
            lampBox('Nächster Lauf', next ? fmtShort(next.at) + ' · ' + next.name : 'Keiner geplant', next ? null : 'off'),
            lampBox('Hinweise', notices.length ? notices.length + ' aktiv' : 'Keine', notices.length ? (faults ? 'alarm' : 'warn') : 'off'));
    }

    function renderList() {
        const list = $('scriptList');
        list.textContent = '';
        $('auWork').classList.toggle('is-empty', !state.scripts.length);
        $('scriptCount').hidden = !state.scripts.length;
        $('scriptCount').textContent = state.scripts.length;
        if (!state.scripts.length) {
            list.append(h('div', { class: 'au-items__empty', text: 'Noch keine Skripte.' }));
            return;
        }
        state.scripts.forEach((s) => {
            const current = Boolean(state.current) && state.current.id === s.id;
            const item = h('button', {
                type: 'button', class: 'vc-row au-item', 'aria-current': String(current),
                title: (s.description || '') + (s.lastError ? '\nLetzter Fehler: ' + s.lastError : ''),
            },
                h('span', { class: 'vc-lamp', 'data-state': scriptLamp(s) }),
                h('span', { class: 'vc-row__main' },
                    h('span', { class: 'vc-row__title', text: s.name }),
                    h('span', { class: 'vc-row__sub' + (s.enabled ? ' vc-mono' : ''), text: s.enabled ? s.schedule : 'inaktiv' })),
                s.lastStatus === 'error' ? h('span', { class: 'vc-chip', 'data-tone': 'error', text: 'Fehler' }) : null);
            item.onclick = () => openScript(s);
            list.appendChild(item);
        });
    }

    // ------------------------------------------------------------------
    // Editor
    // ------------------------------------------------------------------
    function fillDevices(selected) {
        const sel = $('fDevice');
        sel.innerHTML = '';
        state.devices.forEach((d) => {
            const o = document.createElement('option');
            o.value = deviceKey(d);
            o.textContent = (d.installationName || d.installationId) + ' – ' + d.modelId.replace(/^E3_/, '') + ' (' + d.accountName + ')';
            sel.appendChild(o);
        });
        if (selected) {
            const key = deviceKey(selected);
            if (![...sel.options].some((o) => o.value === key)) {
                const o = document.createElement('option');
                o.value = key;
                o.textContent = deviceLabel(selected) + ' (nicht verfügbar)';
                sel.appendChild(o);
            }
            sel.value = key;
        }
    }

    function showStart() {
        $('editorView').hidden = true;
        $('emptyState').hidden = false;
        $('auWork').classList.remove('is-editing', 'is-list-open');
    }

    // Head of the editor: name, lamp and state of the script as stored
    function renderHead() {
        const s = state.current;
        if (!s) return;
        $('edTitle').textContent = $('fName').value.trim() || 'Neues Skript';

        const lamp = $('edLamp');
        const chip = $('edState');
        const lampState = s.id ? scriptLamp(s) : null;
        if (lampState) lamp.dataset.state = lampState; else delete lamp.dataset.state;
        if (!s.id) { chip.textContent = 'Nicht gespeichert'; delete chip.dataset.tone; }
        else if (s.lastStatus === 'error') { chip.textContent = 'Fehler im letzten Lauf'; chip.dataset.tone = 'error'; }
        else if (s.enabled) { chip.textContent = 'Aktiv'; chip.dataset.tone = 'ok'; }
        else { chip.textContent = 'Inaktiv'; delete chip.dataset.tone; }

        $('edError').hidden = !(s.id && s.lastStatus === 'error' && s.lastError);
        $('edErrorText').textContent = s.lastError || '';
        $('edMeta').textContent = s.id ? 'Zuletzt: ' + fmtTime(s.lastRun) + (s.lastStatus ? ' (' + s.lastStatus + ')' : '') : 'Noch nicht gespeichert';
    }

    // Resolves with false if the user keeps the unsaved changes of the script that is open
    async function openScript(s) {
        if (!(await discardChanges())) return false;
        state.current = s;
        setDirty(false);
        $('emptyState').hidden = true;
        $('editorView').hidden = false;
        $('auWork').classList.add('is-editing');
        $('auWork').classList.remove('is-list-open');
        $('fName').value = s.name || '';
        $('fDescription').value = s.description || '';
        $('fSchedule').value = s.schedule || '';
        $('fEnabled').checked = !!s.enabled;
        $('fCode').value = s.code || '';
        fillDevices(s.id ? s : null);
        $('result').hidden = true;
        setStatus($('editorStatus'), '');
        $('deleteBtn').hidden = !s.id;
        $('runBtn').hidden = !s.id;
        updateNextRuns(s.nextRuns);
        renderHead();
        resetAi();
        renderList();
        loadRuns();
        return true;
    }

    function updateNextRuns(next) {
        $('nextRuns').textContent = next && next.length ? 'Nächste Läufe: ' + next.map(fmtTime).join(' · ') : '';
    }

    function formData() {
        const key = $('fDevice').value.split('|');
        return {
            id: state.current && state.current.id || '',
            name: $('fName').value,
            description: $('fDescription').value,
            schedule: $('fSchedule').value,
            enabled: $('fEnabled').checked,
            code: $('fCode').value,
            accountId: key[0] || '', installationId: key[1] || '', gatewaySerial: key[2] || '', deviceId: key[3] || '0',
        };
    }

    function renderResult(res, title, box) {
        box = box || $('result');
        const ok = res.status === 'ok';
        box.hidden = false;
        box.className = 'au-result';
        box.dataset.status = ok ? 'ok' : 'error';

        let html = '<div class="au-result__head"><span class="au-result__title">' + esc(title) + '</span>' +
            '<span class="vc-chip" data-tone="' + (ok ? 'ok' : 'error') + '">' + iconHtml(ok ? 'check' : 'close') + (ok ? 'erfolgreich' : 'Fehler') + '</span>' +
            (res.duration ? '<span class="au-result__time">' + esc(res.duration) + '</span>' : '') + '</div>';
        if (res.error) html += '<div class="au-result__error">' + esc(res.error) + '</div>';
        if (res.actions && res.actions.length) {
            html += '<div class="au-result__part"><div class="vc-label">Aktionen</div><ul class="au-acts">' + res.actions.map((a) =>
                '<li class="au-act"><span class="vc-chip"' + (STATUS_TONES[a.status] ? ' data-tone="' + STATUS_TONES[a.status] + '"' : '') + '>' +
                esc(STATUS_LABELS[a.status] || a.status) + '</span><code>' +
                esc(a.function + '(' + (a.args || []).map((x) => JSON.stringify(x)).join(', ') + ')') + '</code>' +
                (a.detail ? '<span class="au-act__detail">' + esc(a.detail) + '</span>' : '') + '</li>').join('') + '</ul></div>';
        }
        if (res.logs && res.logs.length) html += '<div class="au-result__part"><div class="vc-label">Log</div><pre class="vc-code">' + esc(res.logs.join('\n')) + '</pre></div>';
        if (res.result !== undefined && res.result !== null) html += '<div class="au-result__part"><div class="vc-label">Ergebnis</div><pre class="vc-code">' + esc(JSON.stringify(res.result, null, 2)) + '</pre></div>';
        if (res.state && Object.keys(res.state).length) html += '<div class="au-result__part"><div class="vc-label">Variablen' + (res.dryRun ? ' (nicht gespeichert)' : '') + '</div><pre class="vc-code">' + esc(JSON.stringify(res.state, null, 2)) + '</pre></div>';
        box.innerHTML = html;
    }

    function runsNote(text) {
        const runs = $('runs');
        runs.textContent = '';
        runs.append(h('p', { class: 'au-runs__empty', text: text }));
    }

    async function loadRuns() {
        const runs = $('runs');
        if (!state.current || !state.current.id) { runsNote('Noch keine Läufe.'); return; }
        const data = await api('/api/scripts/runs?id=' + encodeURIComponent(state.current.id) + ($('runsAll').checked ? '&all=1' : ''));
        if (!data.success || !data.runs.length) { runsNote('Noch keine Läufe' + ($('runsAll').checked ? '' : ' mit Änderungen oder Fehlern') + '.'); return; }
        runs.textContent = '';
        data.runs.forEach((r) => {
            const res = r.result || {};
            const executed = (res.actions || []).filter((a) => a.status === 'executed').length;
            const kind = res.status === 'error' ? 'error' : (executed ? 'executed' : 'none');
            const summary = kind === 'error' ? (res.error || 'Fehler') :
                (executed ? executed + ' Aktion(en) ausgeführt' : 'keine Änderung');
            const detail = h('div', { class: 'au-run__body' });
            const d = h('details', { class: 'au-run', 'data-kind': kind },
                h('summary', null,
                    icon({ error: 'alert', executed: 'energy', none: 'check' }[kind], 'au-run__icon'),
                    h('span', { class: 'au-run__time', text: fmtTime(r.timestamp) }),
                    h('span', { class: 'au-run__text', text: summary.slice(0, 140) }),
                    h('span', { class: 'vc-chip', text: r.trigger === 'manual' ? 'manuell' : 'Zeitplan' }),
                    icon('chevron', 'au-run__chevron')),
                detail);
            d.addEventListener('toggle', () => {
                if (d.open && !detail.firstChild) {
                    const box = h('div');
                    detail.append(box);
                    renderResult(res, 'Lauf', box);
                }
            });
            runs.appendChild(d);
        });
    }

    async function save(e) {
        e.preventDefault();
        const status = $('editorStatus');
        setStatus(status, 'Speichere …', 'busy');
        const data = await api('/api/scripts/save', formData());
        if (!data.success) { setStatus(status, data.error, 'error'); return; }
        setDirty(false);
        await loadScripts();
        const saved = state.scripts.find((s) => s.id === data.script.id) || data.script;
        await openScript(saved);
        setStatus($('editorStatus'), 'Gespeichert' + (saved.enabled ? '' : ' (inaktiv)'), 'ok');
    }

    async function test() {
        const f = formData();
        setStatus($('editorStatus'), 'Teste …', 'busy');
        const data = await api('/api/scripts/test', { scriptId: f.id, code: f.code, accountId: f.accountId, installationId: f.installationId, gatewaySerial: f.gatewaySerial, deviceId: f.deviceId });
        setStatus($('editorStatus'), '');
        if (!data.success) { renderResult({ status: 'error', error: data.error }, 'Testlauf'); return; }
        renderResult(data.result, 'Testlauf (ohne Aktionen)');
    }

    async function runNow() {
        if (state.dirty) { alertBox('Bitte zuerst speichern – ausgeführt wird die gespeicherte Version.'); return; }
        const sure = await askConfirm({
            title: 'Skript „' + state.current.name + '“ jetzt ausführen?',
            text: 'Aktionen werden wirklich ausgeführt.', ok: 'Jetzt ausführen',
        });
        if (!sure) return;
        setStatus($('editorStatus'), 'Führe aus …', 'busy');
        const data = await api('/api/scripts/run', { id: state.current.id });
        setStatus($('editorStatus'), '');
        renderResult(data.result, 'Ausführung');
        await loadScripts();
        // The list was loaded anew: show the state of this run in the head as well
        const fresh = state.scripts.find((s) => s.id === state.current.id);
        if (fresh) { state.current = fresh; renderHead(); updateNextRuns(fresh.nextRuns); }
        loadRuns();
    }

    function alertBox(msg) { setStatus($('editorStatus'), msg, 'error'); }

    async function remove() {
        const sure = await askConfirm({
            title: 'Skript „' + state.current.name + '“ löschen?',
            text: 'Variablen, Protokoll und Hinweise des Skripts werden mit gelöscht.', ok: 'Löschen', danger: true,
        });
        if (!sure) return;
        await api('/api/scripts/delete', { id: state.current.id });
        state.current = null;
        setDirty(false);
        showStart();
        loadScripts();
    }

    async function newScript(templateKey) {
        const t = TEMPLATES[templateKey || 'blank'];
        if (await openScript({ name: t.name, description: t.description, schedule: t.schedule, code: t.code, enabled: false })) setDirty(true);
    }

    // ------------------------------------------------------------------
    // AI help (read-only assistant with the current script as context)
    // ------------------------------------------------------------------
    const AI_PROMPTS = {
        explain: 'Erklär mir in einfachen Worten, was dieses Skript macht, wann es läuft und was es an meiner Anlage ändert.',
        check: 'Prüfe das Skript auf Fehler und Risiken (z.B. ständiges Umschalten, fehlende Werte, ungünstiger Zeitplan) und mach einen Testlauf.',
        improve: 'Verbessere das Skript (Robustheit, Hysterese, Lesbarkeit, sparsamer Zeitplan) und erkläre kurz die Änderungen.',
    };
    const ai = { messages: [], busy: false, abort: null, ready: true };

    async function loadAiModels() {
        const sel = $('aiModel');
        let settings;
        try { settings = await api('/api/ai/settings'); } catch (e) { return; }
        sel.innerHTML = '';
        (settings.providers || []).forEach((p) => (p.models || []).forEach((m) => {
            const o = document.createElement('option');
            o.value = JSON.stringify({ providerId: p.id, model: m });
            o.textContent = m;
            if (p.id === settings.defaultProviderId && m === settings.defaultModel) o.selected = true;
            sel.appendChild(o);
        }));
        ai.ready = sel.options.length > 0;
        if (!ai.ready) {
            sel.hidden = true;
            document.querySelectorAll('[data-ask], #aiSend').forEach((b) => { b.disabled = true; });
            showAiSetupNote();
        }
    }

    function showAiSetupNote() {
        $('aiMessages').innerHTML = '<p class="vc-hint">Kein KI-Modell eingerichtet – bitte im <a href="/assistant">Assistenten</a> unter Einstellungen anlegen.</p>';
    }

    function resetAi() {
        if (ai.abort) ai.abort.abort();
        ai.messages = [];
        $('aiMessages').innerHTML = '';
        if (!ai.ready) showAiSetupNote();
    }

    function addApplyButtons(container) {
        container.querySelectorAll('pre[data-lang="expr"], pre[data-lang=""]').forEach((pre) => {
            const btn = h('button', { type: 'button', class: 'vc-btn vc-btn--sm au-ai__apply' }, icon('arrow'), h('span', { text: 'In Editor übernehmen' }));
            btn.onclick = () => {
                $('fCode').value = pre.textContent;
                setDirty(true);
                btn.textContent = '';
                btn.append(icon('check'), h('span', { text: 'Übernommen – Testlauf/Speichern nicht vergessen' }));
                $('fCode').scrollIntoView({ behavior: 'smooth', block: 'center' });
            };
            pre.after(btn);
        });
    }

    function typing(text) { return '<span class="vc-typing">' + esc(text) + '</span>'; }

    async function askAi(question) {
        if (ai.busy || !question.trim()) return;
        $('aiPanel').open = true;
        const box = $('aiMessages');
        box.appendChild(h('div', { class: 'au-ai__msg au-ai__msg--user' },
            h('span', { class: 'vc-label', text: 'Frage' }), h('div', { text: question })));
        ai.messages.push({ role: 'user', content: question });

        const out = h('div', { class: 'vc-md' });
        out.innerHTML = typing('Denke nach');
        box.appendChild(h('div', { class: 'au-ai__msg' }, h('span', { class: 'vc-label', text: 'Antwort' }), out));
        let text = '';
        const tools = [];
        const render = (final) => {
            out.innerHTML = tools.map((t) => '<div class="au-ai__tool">' + iconHtml('play') + esc(t) + '</div>').join('') +
                (text ? ViMarkdown.render(text, { streaming: !final }) : typing('Arbeite'));
            if (final) addApplyButtons(out);
            box.scrollTop = box.scrollHeight;
        };

        ai.busy = true;
        $('aiSend').hidden = true;
        $('aiStop').hidden = false;
        ai.abort = new AbortController();
        let sel = {};
        try { sel = JSON.parse($('aiModel').value || '{}'); } catch (e) { /* default model */ }
        const ctx = formData();
        try {
            const res = await fetch('/api/ai/chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ providerId: sel.providerId || '', model: sel.model || '', messages: ai.messages, scriptContext: ctx }),
                signal: ai.abort.signal,
            });
            await readEvents(res, (event, d) => {
                if (event === 'delta') { text += d.text; render(false); }
                else if (event === 'message') {
                    ai.messages.push(d.message);
                    (d.message.tool_calls || []).forEach((tc) => tools.push(tc.function.name === 'test_script' ? 'Testlauf' : tc.function.name));
                    if (d.message.role === 'assistant' && d.message.tool_calls && d.message.tool_calls.length) text += '\n\n';
                    render(false);
                } else if (event === 'error') { text += '\n\n**Fehler:** ' + d.error; }
            });
        } catch (e) {
            text += e.name === 'AbortError' ? '\n\n_Abgebrochen._' : '\n\n**Fehler:** ' + e.message;
        } finally {
            render(true);
            ai.busy = false;
            ai.abort = null;
            $('aiSend').hidden = false;
            $('aiStop').hidden = true;
        }
    }

    // ------------------------------------------------------------------
    // Docs
    // ------------------------------------------------------------------
    let docsLoaded = false;
    async function openDocs(e) {
        if (e) e.preventDefault();
        $('docsModal').hidden = false;
        if (docsLoaded) return;
        const text = await (await fetch('/api/scripts/docs')).text();
        $('docsBody').innerHTML = ViMarkdown.render(text);
        docsLoaded = true;
    }

    // ------------------------------------------------------------------
    // Weather settings
    // ------------------------------------------------------------------
    const WEATHER_ICONS = { Drizzle: 'au-drizzle', Rain: 'au-rain', Thunderstorm: 'au-storm', Snow: 'au-snow' };

    function weatherIcon(w) {
        if (w.condition === 'Clear') return w.daylight === false ? 'moon' : 'sun';
        if (w.condition === 'Clouds') return w.clouds !== null && w.clouds < 50 ? 'au-cloud-sun' : 'au-cloud';
        return WEATHER_ICONS[w.condition] || 'au-fog';
    }

    function num(v, unit) {
        return v === null || v === undefined ? '–' : v.toLocaleString('de-DE', { maximumFractionDigits: 1 }) + (unit || '');
    }

    function dayLabel(date, i) {
        if (i === 0) return 'Heute';
        if (i === 1) return 'Morgen';
        return new Date(date + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
    }

    function readout(label, value, unit, sub) {
        return '<div class="vc-readout vc-readout--sm"><span class="vc-label">' + esc(label) + '</span>' +
            '<span class="vc-readout__value">' + esc(value) + (unit ? '<span class="vc-readout__unit">' + esc(unit) + '</span>' : '') + '</span>' +
            (sub ? '<span class="vc-readout__sub">' + esc(sub) + '</span>' : '') + '</div>';
    }

    function renderWeather(data) {
        if (!data.success) { setStatus($('wStatus'), data.error, 'error'); return; }
        const s = data.settings;
        $('wApiKey').value = '';
        $('wApiKey').placeholder = s.hasApiKey ? '•••••• gespeichert (leer lassen = unverändert)' : 'API-Key von openweathermap.org';
        $('wLocation').value = s.location || '';
        $('wCountry').value = s.country || '';
        $('wRefresh').value = s.refreshMinutes;
        $('wRemoveBtn').hidden = !s.hasApiKey && !s.location;

        const w = data.weather;
        if (data.weatherError) setStatus($('wStatus'), data.weatherError, 'error');
        else if (w) setStatus($('wStatus'), 'Abgerufen ' + fmtTime(w.fetchedAt), 'ok');
        else setStatus($('wStatus'), 'Noch nicht eingerichtet');
        $('wDataSection').hidden = !w;
        if (!w) return;
        const c = w.current;
        $('wTitle').textContent = w.location;
        let html = '<div class="au-weather__now">' +
            '<div class="au-weather__main">' + iconHtml(weatherIcon(c)) +
            '<div class="vc-readout"><span class="vc-label">Jetzt</span><span class="vc-readout__value">' + num(c.temp) + '<span class="vc-readout__unit">°C</span></span>' +
            '<span class="vc-readout__sub">' + esc(c.description) + '</span></div></div>' +
            '<div class="vc-readouts au-weather__facts">' +
            readout('Gefühlt', num(c.feelsLike), '°C') +
            readout('Bewölkung', num(c.clouds), '%') +
            readout('Wind', num(c.wind), 'm/s') +
            (w.sunrise ? readout('Sonne', w.sunrise + '–' + w.sunset, '', 'Auf- und Untergang') : '') +
            '</div></div>';
        html += '<div class="vc-table-wrap"><table class="vc-table au-days"><thead><tr><th>Tag</th><th>Wetter</th><th class="is-num">Temperatur</th>' +
            '<th class="is-num">Bewölkung</th><th class="is-num">Sonne</th><th class="is-num">Niederschlag</th></tr></thead><tbody>' +
            w.days.map((d, i) => '<tr><td>' + esc(dayLabel(d.date, i)) + '</td><td><span class="au-days__sky">' + iconHtml(weatherIcon(d)) + esc(d.description) + '</span></td>' +
                '<td class="is-num">' + num(d.min) + ' – ' + num(d.max, ' °C') + '</td><td class="is-num">' + num(d.clouds, ' %') + '</td><td class="is-num">' + num(d.sunHours, ' h') + '</td>' +
                '<td class="is-num">' + num(d.rain + d.snow, ' mm') + ' <small>(' + num(d.pop, ' %') + ')</small></td></tr>').join('') + '</tbody></table></div>';
        html += '<p class="vc-hint">Heute: nur die restlichen Stunden. Sonnenstunden geschätzt aus der Bewölkung. ' +
            'Testen im Editor z.B. mit <code>[weather(), dayForecast(1)]</code>.</p>';
        $('wData').innerHTML = html;
    }

    async function openWeather() {
        $('weatherModal').hidden = false;
        setStatus($('wStatus'), 'Lade …', 'busy');
        renderWeather(await api('/api/weather'));
    }

    async function saveWeather() {
        setStatus($('wStatus'), 'Speichere und rufe Wetter ab …', 'busy');
        renderWeather(await api('/api/weather/settings/set', {
            apiKey: $('wApiKey').value.trim(),
            location: $('wLocation').value,
            country: $('wCountry').value,
            refreshMinutes: parseInt($('wRefresh').value, 10) || 0,
        }));
    }

    async function removeWeather() {
        const sure = await askConfirm({
            title: 'Wetter-Einstellungen inkl. API-Key entfernen?',
            text: 'Skripte mit Wetter-Funktionen schlagen dann fehl.', ok: 'Entfernen', danger: true,
        });
        if (!sure) return;
        renderWeather(await api('/api/weather/settings/set', { remove: true }));
    }

    // ------------------------------------------------------------------
    // Init
    // ------------------------------------------------------------------
    $('newScriptBtn').onclick = async () => {
        if (!(await discardChanges())) return;
        setDirty(false);
        state.current = null;
        showStart();
        renderList();
        $('emptyState').scrollIntoView({ block: 'nearest' });
    };
    document.querySelectorAll('[data-template]').forEach((el) => { el.onclick = () => newScript(el.dataset.template); });
    $('editor').onsubmit = save;
    $('editor').addEventListener('input', () => { setDirty(true); renderHead(); });
    $('testBtn').onclick = test;
    $('runBtn').onclick = runNow;
    $('deleteBtn').onclick = remove;
    $('runsAll').onchange = loadRuns;
    $('fPreset').onchange = () => { if ($('fPreset').value) { $('fSchedule').value = $('fPreset').value; setDirty(true); } $('fPreset').value = ''; };
    $('docsBtn').onclick = openDocs;
    $('docsLink').onclick = openDocs;
    $('docsLinkStart').onclick = openDocs;
    $('weatherBtn').onclick = openWeather;
    $('wSaveBtn').onclick = saveWeather;
    $('wRemoveBtn').onclick = removeWeather;
    // Narrow windows show either the list or the editor
    $('sidebarToggle').onclick = () => $('auWork').classList.toggle('is-list-open');
    const modals = document.querySelectorAll('#docsModal, #weatherModal');
    document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => { b.closest('.vc-dialog').hidden = true; }; });
    modals.forEach((m) => m.addEventListener('click', (e) => { if (e.target === m) m.hidden = true; }));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') modals.forEach((m) => { m.hidden = true; }); });
    $('aiBtn').onclick = (e) => {
        e.preventDefault();
        const q = state.current && state.current.code
            ? 'Hilf mir mit meinem ViCockpit-Skript „' + $('fName').value + '“:\n\n```\n' + $('fCode').value + '\n```\n\n'
            : 'Erstelle mir ein ViCockpit-Skript, das ';
        location.href = '/assistant?q=' + encodeURIComponent(q);
    };
    // Tab key inserts two spaces in the code editor
    $('fCode').addEventListener('keydown', (e) => {
        if (e.key !== 'Tab') return;
        e.preventDefault();
        const ta = e.target, s = ta.selectionStart;
        ta.value = ta.value.slice(0, s) + '  ' + ta.value.slice(ta.selectionEnd);
        ta.selectionStart = ta.selectionEnd = s + 2;
        setDirty(true);
    });
    document.querySelectorAll('[data-ask]').forEach((b) => { b.onclick = () => askAi(AI_PROMPTS[b.dataset.ask]); });
    $('aiSend').onclick = () => { const q = $('aiQuestion').value; $('aiQuestion').value = ''; askAi(q); };
    $('aiQuestion').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('aiSend').click(); } });
    $('aiStop').onclick = () => { if (ai.abort) ai.abort.abort(); };
    window.addEventListener('beforeunload', (e) => { if (state.dirty) e.preventDefault(); });
    // The banner with the notices of scripts is filled by script-warnings.js: the lamp follows it
    new MutationObserver(renderLamps).observe($('scriptWarnings'), { childList: true });

    (async function init() {
        const [devices] = await Promise.all([api('/api/scripts/devices'), loadScripts(), loadAiModels()]);
        state.devices = devices.success ? devices.devices : [];
        // A script opened while the device list was loading gets the proper device names now
        if (state.current) fillDevices(state.current.id ? state.current : null);
        const id = new URLSearchParams(location.search).get('id');
        const s = id && state.scripts.find((x) => x.id === id);
        if (s) openScript(s);
    })();
})();
