// ViCockpit assistant: chat about the heating system with saved conversations, tool calls,
// confirmation of changes and charts, plus the settings of providers, behaviour and the MCP endpoint.
(function () {
    'use strict';
    const { h, icon, toast, token, readEvents } = window.ViCockpit;

    const $ = (id) => document.getElementById(id);
    const renderMarkdown = ViMarkdown.render;

    const TOOL_LABELS = {
        list_devices: 'Geräte & Datenbestand abrufen',
        get_database_schema: 'Datenbankschema lesen',
        query_database: 'SQL-Abfrage',
        get_consumption_stats: 'Energiestatistik',
        get_live_features: 'Live-Werte abrufen',
        get_weather: 'Wetter abrufen',
        run_javascript: 'Berechnung (JavaScript)',
        set_dhw_temperature: 'Warmwasser-Soll setzen',
        set_dhw_temperature2: 'Warmwasser-Soll 2 setzen',
        set_dhw_hysteresis: 'Warmwasser-Hysterese setzen',
        set_dhw_mode: 'Warmwasser-Betriebsart setzen',
        start_dhw_one_time_charge: 'Einmalige Warmwasserbereitung',
        set_heating_curve: 'Heizkurve setzen',
        set_heating_mode: 'Heizkreis-Betriebsart setzen',
        set_supply_temp_max: 'Max. Vorlauftemperatur setzen',
        set_room_temperature: 'Raumtemperatur setzen',
        set_noise_reduction_mode: 'Geräuschreduzierung setzen',
        set_schedule: 'Zeitprogramm setzen',
        get_script_docs: 'Skript-Dokumentation lesen',
        list_scripts: 'Skripte auflisten',
        test_script: 'Skript testen (Trockenlauf)',
        get_script_runs: 'Skript-Protokoll lesen',
        save_script: 'Skript speichern',
        delete_script: 'Skript löschen',
        run_script_now: 'Skript jetzt ausführen',
    };

    const EXAMPLES = [
        { icon: 'pulse', text: 'Wie oft hat meine Wärmepumpe in den letzten 14 Tagen pro Tag getaktet, und welche Einstellungen könnten wir ändern, um weniger Takte zu haben?' },
        { icon: 'water', text: 'Wie viel Energie würde ich voraussichtlich sparen, wenn ich das Warmwasser 1 °C kühler einstelle?' },
        { icon: 'chart', text: 'Zeig mir Stromverbrauch, Wärme und COP der letzten 30 Tage pro Tag als Diagramm.' },
        { icon: 'events', text: 'Welche Fehler- und Statusmeldungen gab es im letzten Monat, und was bedeuten sie?' },
    ];

    // What the assistant may do with the settings of the heating system
    const WRITE_MODES = {
        read: { label: 'Nur lesen', icon: 'eye', tone: null, title: 'Schreibzugriff: Der Assistent liest Werte und ändert nichts.' },
        confirm: { label: 'Schreiben mit Bestätigung', icon: 'edit', tone: 'warn', title: 'Schreibzugriff: Jede Änderung muss im Chat bestätigt werden.' },
        auto: { label: 'Schreiben ohne Bestätigung', icon: 'energy', tone: 'error', title: 'Schreibzugriff: Der Assistent ändert Einstellungen sofort, ohne Rückfrage.' },
    };

    // State of a tool call, shown at the right of its line
    const TOOL_STATES = {
        running: { text: 'läuft …' },
        done: { icon: 'check', title: 'fertig' },
        failed: { icon: 'alert', text: 'Fehler' },
        waiting: { icon: 'clock', text: 'wartet auf Bestätigung' },
        stopped: { text: 'nicht ausgeführt' },
    };

    const NEAR_BOTTOM_PX = 150;
    const INPUT_MAX_PX = 220;
    const CHART_THEME = 'vicockpit';
    const SERIES_COUNT = 8;

    const state = {
        settings: null,
        settingsError: '',
        conversationId: '',
        title: '',
        messages: [],           // OpenAI format history (without system prompt)
        busy: false,
        abort: null,
        run: null,              // the answer that is being streamed; stale once the chat was left
        pendingConfirm: null,   // {calls: [...], decisions: {id: bool}}
        list: { status: 'loading', error: '', items: [] },
        deleting: '',           // id of the conversation whose deletion waits for confirmation
    };

    const els = {
        work: $('asWork'), messages: $('messages'), input: $('input'), composer: $('composer'),
        sendBtn: $('sendBtn'), stopBtn: $('stopBtn'), modelSelect: $('modelSelect'),
        convList: $('convList'), writeBadge: $('writeBadge'), chatTitle: $('chatTitle'),
    };

    // ------------------------------------------------------------------
    // Small helpers
    // ------------------------------------------------------------------

    function button(cls, iconName, text) {
        return h('button', { type: 'button', class: 'vc-btn' + (cls ? ' ' + cls : '') }, iconName ? icon(iconName) : null, text ? h('span', { text: text }) : null);
    }

    // Answers that are not JSON (a proxy, an error page) become an error with a readable text
    async function api(url, body) {
        const opts = body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
        const res = await fetch(url, opts);
        const text = await res.text();
        try {
            return JSON.parse(text);
        } catch (e) {
            throw new Error(res.ok ? 'Unerwartete Antwort des Servers' : 'HTTP ' + res.status + ': ' + text.trim().slice(0, 300));
        }
    }

    function prettyJSON(s) {
        try { return JSON.stringify(typeof s === 'string' ? JSON.parse(s) : s, null, 2); } catch (e) { return String(s); }
    }

    function parseModel(value) {
        try { return JSON.parse(value || '{}'); } catch (e) { return {}; }
    }

    // Time of day for today, date and time within this year, the date otherwise
    function fmtShort(iso) {
        const date = new Date(iso);
        if (!iso || isNaN(date)) return '';
        const now = new Date();
        const clock = date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
        if (date.toDateString() === now.toDateString()) return clock;
        if (date.getFullYear() === now.getFullYear()) return date.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) + ' ' + clock;
        return date.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
    }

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

    // Whoever reads further up is not pulled down by new text
    function nearBottom() {
        const m = els.messages;
        return m.scrollHeight - m.scrollTop - m.clientHeight < NEAR_BOTTOM_PX;
    }

    function scrollToBottom(force) {
        if (force || nearBottom()) els.messages.scrollTop = els.messages.scrollHeight;
    }

    // Touch devices would open the keyboard over the answer
    function focusInput() {
        if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) return;
        els.input.focus();
    }

    function autoGrow() {
        const ta = els.input;
        const borders = ta.offsetHeight - ta.clientHeight;
        ta.style.height = 'auto';
        ta.style.height = Math.min(ta.scrollHeight + borders, INPUT_MAX_PX) + 'px';
    }

    // ------------------------------------------------------------------
    // Charts: a code block "echarts" in an answer holds the option as JSON (markdown.js)
    // ------------------------------------------------------------------
    const charts = [];   // { el, option, chart } of the conversation that is open

    // ECharts cannot read var(): the theme is built from the tokens, and again when they change
    function registerChartTheme() {
        const ink = {
            strong: token('--color-text-strong'), text: token('--color-text'), muted: token('--color-text-muted'),
            line: token('--color-border-strong'), grid: token('--color-border-subtle'),
            surface: token('--color-surface-opaque'), font: token('--font-sans'),
        };
        const series = [];
        for (let i = 1; i <= SERIES_COUNT; i++) series.push(token('--color-series-' + i));
        const axis = {
            axisLine: { lineStyle: { color: ink.line } },
            axisTick: { lineStyle: { color: ink.line } },
            axisLabel: { color: ink.muted },
            nameTextStyle: { color: ink.muted },
            splitLine: { lineStyle: { color: ink.grid } },
        };
        echarts.registerTheme(CHART_THEME, {
            color: series,
            backgroundColor: 'transparent',
            textStyle: { color: ink.text, fontFamily: ink.font },
            title: { textStyle: { color: ink.strong }, subtextStyle: { color: ink.muted } },
            legend: { textStyle: { color: ink.text }, pageTextStyle: { color: ink.muted }, pageIconColor: ink.muted },
            tooltip: {
                backgroundColor: ink.surface, borderColor: ink.line, textStyle: { color: ink.strong },
                axisPointer: { lineStyle: { color: ink.line }, crossStyle: { color: ink.line } },
            },
            categoryAxis: axis, valueAxis: axis, timeAxis: axis, logAxis: axis,
            dataZoom: { textStyle: { color: ink.muted }, borderColor: ink.line },
            visualMap: { textStyle: { color: ink.muted } },
            toolbox: { iconStyle: { borderColor: ink.muted } },
        });
    }

    function drawChart(entry) {
        if (entry.chart) entry.chart.dispose();
        entry.chart = echarts.init(entry.el, CHART_THEME);
        entry.chart.setOption(entry.option);
    }

    // Charts of messages that left the page are released
    function liveCharts() {
        for (let i = charts.length - 1; i >= 0; i--) {
            if (charts[i].el.isConnected) continue;
            if (charts[i].chart) charts[i].chart.dispose();
            charts.splice(i, 1);
        }
        return charts;
    }

    // container must be part of the page, otherwise ECharts measures a size of 0
    function renderCharts(container) {
        container.querySelectorAll('.chart[data-chart]').forEach((el) => {
            const code = el.getAttribute('data-chart');
            el.removeAttribute('data-chart');
            const entry = { el: el, option: null, chart: null };
            try {
                if (typeof echarts === 'undefined') throw new Error('ECharts ist nicht geladen');
                entry.option = JSON.parse(code);
                entry.option.backgroundColor = entry.option.backgroundColor || 'transparent';
                drawChart(entry);
                charts.push(entry);
            } catch (e) {
                if (entry.chart) entry.chart.dispose();
                el.replaceWith(h('pre', null, h('code', { text: code })),
                    h('p', { class: 'vc-hint', text: 'Diagramm konnte nicht dargestellt werden: ' + e.message }));
            }
        });
    }

    function resizeCharts() {
        liveCharts().forEach((entry) => entry.chart.resize());
    }

    // ------------------------------------------------------------------
    // Messages
    // ------------------------------------------------------------------

    // The renderer escapes everything it does not produce itself
    function markdownNode(text, streaming) {
        const node = h('div', { class: 'vc-md' });
        node.innerHTML = renderMarkdown(text, streaming ? { streaming: true } : undefined);
        return node;
    }

    function userNode(msg) {
        return h('div', { class: 'as-msg as-msg--user' }, h('div', { class: 'as-bubble', text: msg.content }));
    }

    // Placeholder of the answer that is being written
    function liveNode(text) {
        return h('div', { class: 'as-msg as-msg--assistant' }, h('div', { class: 'vc-typing', text: text }));
    }

    function toolResultOf(callId) {
        return state.messages.find((m) => m.role === 'tool' && m.tool_call_id === callId);
    }

    function findTool(callId) {
        return els.messages.querySelector('.as-tool[data-call-id="' + CSS.escape(callId) + '"]');
    }

    function toolLabel(call) {
        return TOOL_LABELS[call.function.name] || call.function.name;
    }

    // Code and SQL are shown as written, everything else as formatted JSON
    function toolArgs(call) {
        const raw = call.function.arguments || '';
        try {
            const parsed = JSON.parse(raw);
            if (call.function.name === 'run_javascript' && parsed.code) return parsed.code;
            if (call.function.name === 'query_database' && parsed.sql) return parsed.sql;
            return JSON.stringify(parsed, null, 2);
        } catch (e) {
            return raw;
        }
    }

    function toolNode(call) {
        const tool = h('details', { class: 'as-tool', 'data-call-id': call.id },
            h('summary', null,
                icon('wrench'),
                h('span', { class: 'as-tool__name', text: toolLabel(call) }),
                h('span', { class: 'as-tool__state' }),
                icon('chevron', 'as-tool__chevron')),
            h('div', { class: 'as-tool__body' },
                h('div', { class: 'vc-label', text: 'Argumente' }),
                h('pre', { class: 'vc-code as-tool__code', text: toolArgs(call) }),
                h('div', { class: 'vc-label', text: 'Ergebnis' }),
                h('pre', { class: 'vc-code as-tool__code as-tool__result', text: '–' })));
        updateToolState(tool, toolResultOf(call.id));
        return tool;
    }

    function updateToolState(tool, resultMsg) {
        let key;
        if (resultMsg) {
            const content = resultMsg.content || '';
            key = content.startsWith('{"error"') ? 'failed' : 'done';
            tool.querySelector('.as-tool__result').textContent = prettyJSON(content);
        } else if (state.pendingConfirm && state.pendingConfirm.calls.some((c) => c.id === tool.dataset.callId)) {
            key = 'waiting';
        } else {
            // Without an answer in progress nothing will come any more (stopped, or abandoned earlier)
            key = state.busy ? 'running' : 'stopped';
        }
        const info = TOOL_STATES[key];
        const box = tool.querySelector('.as-tool__state');
        tool.dataset.state = key;
        box.textContent = '';
        box.title = info.title || '';
        if (key === 'running') box.append(h('span', { class: 'vc-spinner as-tool__spinner' }));
        if (info.icon) box.append(icon(info.icon));
        if (info.text) box.append(h('span', { text: info.text }));
    }

    // Tool calls that were still running when the answer ended
    function settleTools() {
        els.messages.querySelectorAll('.as-tool[data-state="running"]').forEach((tool) => updateToolState(tool, toolResultOf(tool.dataset.callId)));
    }

    // Fills the container of an assistant message: text with charts, then the tool calls
    function fillAssistant(wrap, msg) {
        wrap.textContent = '';
        if (msg.content) wrap.append(markdownNode(msg.content));
        if (msg.tool_calls && msg.tool_calls.length) wrap.append(h('div', { class: 'as-tools' }, msg.tool_calls.map(toolNode)));
        if (wrap.isConnected) renderCharts(wrap);
        return wrap;
    }

    function alertNode(tone, text, action) {
        return h('div', { class: 'vc-alert as-alert', 'data-tone': tone }, icon(tone === 'error' ? 'alert' : 'info'), h('div', { class: 'as-alert__text', text: text }), action || null);
    }

    function renderError(text) {
        els.messages.append(alertNode('error', text));
        scrollToBottom(true);
    }

    // A remark that is not a fault, e.g. after the user stopped the answer
    function renderNote(text) {
        els.messages.append(h('p', { class: 'as-note' }, icon('stop'), h('span', { text: text })));
        scrollToBottom(true);
    }

    // What keeps the assistant from answering, with the way out
    function setupNote() {
        const settingsButton = (text) => {
            const btn = button('vc-btn--sm as-alert__action', 'settings', text);
            btn.onclick = openSettings;
            return btn;
        };
        if (state.settingsError) {
            const retry = button('vc-btn--sm as-alert__action', 'refresh', 'Erneut laden');
            retry.onclick = start;
            return alertNode('error', 'Einstellungen konnten nicht geladen werden: ' + state.settingsError, retry);
        }
        const s = state.settings;
        if (!s) return null;
        if (!s.providers.length) {
            return alertNode('warn', 'Noch kein KI-Anbieter eingerichtet. Der Assistent braucht einen Anbieter mit API-Key und mindestens ein Modell.', settingsButton('Einstellungen öffnen'));
        }
        if (!s.providers.some((p) => (p.models || []).length)) {
            return alertNode('warn', 'Bei keinem Anbieter ist ein Modell eingetragen. Ohne Modell kann der Assistent nicht antworten.', settingsButton('Modell eintragen'));
        }
        return null;
    }

    function renderEmpty() {
        const examples = EXAMPLES.map((example) => {
            const tile = h('button', { type: 'button', class: 'vc-pick vc-pick--compact' }, icon(example.icon), h('span', { text: example.text }));
            tile.onclick = () => { els.input.value = example.text; autoGrow(); els.input.focus(); };
            return tile;
        });
        els.messages.append(h('div', { class: 'as-empty' },
            h('div', { class: 'as-empty__lead' },
                h('h2', { class: 'as-empty__title', text: 'Was möchtest du über deine Anlage wissen?' }),
                h('p', { class: 'as-empty__text', text: 'Der Assistent hat Zugriff auf Live-Werte, die Temperatur- und Verbrauchshistorie und das Ereignisprotokoll.' })),
            setupNote(),
            h('div', { class: 'as-empty__examples' },
                h('div', { class: 'as-empty__label' },
                    h('span', { class: 'vc-label', text: 'Beispiele' }),
                    h('span', { class: 'vc-hint', text: 'Ein Klick setzt die Frage ins Eingabefeld, gesendet wird sie erst von dir.' })),
                h('div', { class: 'as-examples' }, examples))));
    }

    function renderAll() {
        els.messages.textContent = '';
        liveCharts();
        els.chatTitle.textContent = state.title || 'Neue Unterhaltung';
        els.chatTitle.title = state.title || '';
        if (!state.messages.length) { renderEmpty(); return; }
        state.messages.forEach((m) => {
            if (m.role === 'user') els.messages.append(userNode(m));
            else if (m.role === 'assistant' && (m.content || (m.tool_calls && m.tool_calls.length))) els.messages.append(fillAssistant(h('div', { class: 'as-msg as-msg--assistant' }), m));
        });
        renderCharts(els.messages);
        if (state.pendingConfirm) renderConfirm();
        scrollToBottom(true);
    }

    // Changes to the heating system wait here until each one is approved or declined
    function renderConfirm() {
        const pc = state.pendingConfirm;
        const old = $('confirmCard');
        if (old) old.remove();
        const card = h('div', { class: 'as-confirm', id: 'confirmCard' },
            h('div', { class: 'as-confirm__head' }, icon('alert'), h('h3', { class: 'as-confirm__title', text: 'Der Assistent möchte Einstellungen ändern' })));
        pc.calls.forEach((call) => {
            const ok = button('vc-btn--sm vc-btn--primary', 'check', 'Ausführen');
            const no = button('vc-btn--sm', 'close', 'Ablehnen');
            const decision = h('span', { class: 'as-confirm__decision' });
            const decide = (approved) => {
                pc.decisions[call.id] = approved;
                ok.remove();
                no.remove();
                decision.dataset.tone = approved ? 'ok' : 'declined';
                decision.append(icon(approved ? 'check' : 'close'), h('span', { text: approved ? 'bestätigt' : 'abgelehnt' }));
                if (pc.calls.every((c) => c.id in pc.decisions)) {
                    const confirmations = pc.decisions;
                    state.pendingConfirm = null;
                    card.remove();
                    runChat(confirmations);
                }
            };
            ok.onclick = () => decide(true);
            no.onclick = () => decide(false);
            card.append(h('div', { class: 'as-confirm__item' },
                h('div', { class: 'as-confirm__name', text: toolLabel(call) }),
                h('pre', { class: 'vc-code as-tool__code', text: prettyJSON(call.function.arguments) }),
                h('div', { class: 'as-confirm__actions' }, ok, no, decision)));
        });
        els.messages.append(card);
        scrollToBottom(true);
    }

    // ------------------------------------------------------------------
    // Chat
    // ------------------------------------------------------------------
    function setBusy(busy) {
        state.busy = busy;
        els.sendBtn.hidden = busy;
        els.stopBtn.hidden = !busy;
    }

    function selectedModel() {
        return parseModel(els.modelSelect.value);
    }

    function sendMessage(text) {
        if (!state.messages.length) els.messages.textContent = '';
        const msg = { role: 'user', content: text.trim() };
        state.messages.push(msg);
        els.messages.append(userNode(msg));
        scrollToBottom(true);
        return runChat(null);
    }

    // Sends the history and follows the answer, which arrives as server-sent events:
    // delta {text}, message {message}, confirm {calls}, error {error}, done {conversationId, title, persisted}
    async function runChat(confirmations) {
        const run = { stale: false };
        const controller = new AbortController();
        state.run = run;
        state.abort = controller;
        setBusy(true);
        const sel = selectedModel();

        // Container of the assistant message that is being streamed
        let live = liveNode('Denke nach');
        let liveText = '';
        els.messages.append(live);
        scrollToBottom(true);

        let framePending = false;
        const renderLive = () => {
            if (framePending) return;
            framePending = true;
            requestAnimationFrame(() => {
                framePending = false;
                // The message may be complete by now, or the chat was left
                if (run.stale || !liveText) return;
                // Measured before the text grows, so that a table or chart does not end following
                const follow = nearBottom();
                live.textContent = '';
                live.append(markdownNode(liveText, true));
                scrollToBottom(follow);
            });
        };

        const handlers = {
            delta(d) { liveText += d.text; renderLive(); },
            message(d) {
                const m = d.message;
                const follow = nearBottom();
                state.messages.push(m);
                if (m.role === 'assistant') {
                    fillAssistant(live, m);
                    if (!live.firstChild) live.remove();
                    // New container for whatever comes next
                    live = liveNode('Arbeite');
                    liveText = '';
                    els.messages.append(live);
                } else if (m.role === 'tool') {
                    const tool = findTool(m.tool_call_id);
                    if (tool) updateToolState(tool, m);
                }
                scrollToBottom(follow);
            },
            confirm(d) {
                state.pendingConfirm = { calls: d.calls, decisions: {} };
                d.calls.forEach((c) => {
                    const tool = findTool(c.id);
                    if (tool) updateToolState(tool, null);
                });
            },
            error(d) { renderError(d.error); },
            done(d) {
                state.conversationId = d.conversationId;
                state.title = d.title;
                els.chatTitle.textContent = d.title || 'Neue Unterhaltung';
                els.chatTitle.title = d.title || '';
                // The list shows the conversation that was changed last at the top
                if (d.persisted) loadConversations();
                else highlightConversation();
            },
        };

        try {
            const res = await fetch('/api/ai/chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    conversationId: state.conversationId,
                    providerId: sel.providerId || '',
                    model: sel.model || '',
                    messages: state.messages,
                    confirmations: confirmations || {},
                }),
                signal: controller.signal,
            });
            await readEvents(res, (event, data) => {
                if (handlers[event] && !run.stale) handlers[event](data);
            });
        } catch (e) {
            if (run.stale) return;
            if (e.name === 'AbortError') renderNote('Abgebrochen.');
            else renderError(e.message);
        } finally {
            // A chat that was left has been reset by newChat already
            if (!run.stale) {
                if (liveText) {
                    // Stream ended without a final message event (e.g. aborted): keep text in history
                    const partial = { role: 'assistant', content: liveText };
                    state.messages.push(partial);
                    fillAssistant(live, partial);
                } else {
                    live.remove();
                }
                state.abort = null;
                state.run = null;
                setBusy(false);
                settleTools();
                if (state.pendingConfirm) renderConfirm();
                focusInput();
            }
        }
    }

    // ------------------------------------------------------------------
    // Conversations
    // ------------------------------------------------------------------
    async function loadConversations() {
        const list = state.list;
        if (!state.settings) {
            list.status = state.settingsError ? 'nosettings' : 'loading';
        } else if (!state.settings.persistChats) {
            list.status = 'off';
        } else {
            try {
                const data = await api('/api/ai/conversations');
                list.status = data.success ? 'ready' : 'error';
                list.error = data.error || 'Fehler';
                list.items = data.success ? data.conversations || [] : [];
            } catch (e) {
                list.status = 'error';
                list.error = e.message;
            }
        }
        if (list.status !== 'ready') list.items = [];
        if (!list.items.some((c) => c.id === state.deleting)) state.deleting = '';
        renderList();
    }

    // Explains an empty list: what is missing and what to do
    function listNote(text, sub, action) {
        return h('div', { class: 'as-items__note' }, h('strong', { text: text }), sub ? h('span', { text: sub }) : null, action || null);
    }

    function renderList() {
        const box = els.convList;
        const list = state.list;
        const scrollTop = box.scrollTop;
        const count = $('convCount');
        count.hidden = !list.items.length;
        count.textContent = list.items.length;
        box.textContent = '';

        if (list.status === 'loading') {
            box.append(listNote('Lade …'));
        } else if (list.status === 'nosettings') {
            const btn = button('vc-btn--sm', 'refresh', 'Erneut laden');
            btn.onclick = start;
            box.append(listNote('Liste nicht geladen', 'Die Einstellungen des Assistenten konnten nicht geladen werden.', btn));
        } else if (list.status === 'off') {
            const btn = button('vc-btn--sm', 'settings', 'Einstellungen');
            btn.onclick = openSettings;
            box.append(listNote('Speichern ist deaktiviert', 'Die Unterhaltung bleibt nur, bis die Seite neu geladen wird. Speichern lässt sich in den Einstellungen einschalten.', btn));
        } else if (list.status === 'error') {
            const btn = button('vc-btn--sm', 'refresh', 'Erneut laden');
            btn.onclick = loadConversations;
            box.append(listNote('Liste nicht geladen', list.error, btn));
        } else if (!list.items.length) {
            box.append(listNote('Noch keine Unterhaltungen', 'Stell im Chat eine Frage. Die Unterhaltung erscheint nach der ersten Antwort hier.'));
        } else {
            list.items.forEach((c) => box.append(conversationRow(c)));
            box.scrollTop = scrollTop;
        }
    }

    function conversationRow(c) {
        const model = (c.model || '').split('/').pop();
        const open = h('button', {
            type: 'button', class: 'vc-row__main as-item__open',
            title: c.title + '\n' + new Date(c.updatedAt).toLocaleString('de-DE'),
        },
            h('span', { class: 'vc-row__title', text: c.title }),
            h('span', { class: 'vc-row__sub', text: [fmtShort(c.updatedAt), model].filter(Boolean).join(' · ') }));
        open.onclick = () => openConversation(c.id);
        const row = h('div', { class: 'vc-row as-item', 'data-id': c.id, 'aria-current': String(c.id === state.conversationId) }, open);

        if (state.deleting !== c.id) {
            const del = button('vc-btn--sm vc-btn--ghost vc-btn--icon as-item__delete', 'trash');
            del.title = 'Löschen';
            del.setAttribute('aria-label', 'Unterhaltung „' + c.title + '“ löschen');
            del.onclick = () => {
                state.deleting = c.id;
                renderList();
                const confirm = els.convList.querySelector('.as-item__confirm .vc-btn--danger');
                if (confirm) confirm.focus();
            };
            row.append(del);
            return row;
        }

        // Replaces confirm(): the row itself asks before the conversation is deleted
        const yes = button('vc-btn--sm vc-btn--danger', 'trash', 'Löschen');
        const no = button('vc-btn--sm', null, 'Abbrechen');
        yes.onclick = () => deleteConversation(c);
        no.onclick = cancelDelete;
        row.classList.add('is-confirming');
        row.append(h('div', { class: 'as-item__confirm', role: 'group', 'aria-label': 'Unterhaltung „' + c.title + '“ löschen?' },
            h('span', { class: 'as-item__question', text: 'Endgültig löschen?' }), no, yes));
        return row;
    }

    function cancelDelete() {
        if (!state.deleting) return false;
        state.deleting = '';
        renderList();
        return true;
    }

    async function deleteConversation(c) {
        let data;
        try {
            data = await api('/api/ai/conversations/delete', { id: c.id });
        } catch (e) {
            data = { success: false, error: e.message };
        }
        state.deleting = '';
        if (!data.success) {
            toast('Löschen fehlgeschlagen: ' + (data.error || 'Fehler'), 'error');
            renderList();
            return;
        }
        // The list stays in view on narrow windows, where it was opened for this
        if (state.conversationId === c.id) newChat(true);
        toast('Unterhaltung gelöscht.', 'ok');
        loadConversations();
    }

    function highlightConversation() {
        els.convList.querySelectorAll('.as-item').forEach((row) => row.setAttribute('aria-current', String(row.dataset.id === state.conversationId)));
    }

    let openRequest = 0;

    async function openConversation(id) {
        if (state.busy) { toast('Erst die laufende Antwort abwarten oder stoppen.', 'warn'); return; }
        const request = ++openRequest;
        let data;
        try {
            data = await api('/api/ai/conversations/get?id=' + encodeURIComponent(id));
        } catch (e) {
            data = { success: false, error: e.message };
        }
        // Another conversation was clicked, or a message was sent, while this one was loading
        if (request !== openRequest || state.busy) return;
        if (!data.success) {
            toast('Unterhaltung nicht geöffnet: ' + (data.error || 'Fehler'), 'error');
            loadConversations();
            return;
        }
        const c = data.conversation;
        state.conversationId = c.id;
        state.title = c.title;
        state.messages = c.messages || [];
        state.pendingConfirm = null;
        // Restore pending confirmation if the last assistant message has unanswered write calls
        const last = state.messages[state.messages.length - 1];
        const lastAssistant = [...state.messages].reverse().find((m) => m.role === 'assistant');
        if (lastAssistant && lastAssistant.tool_calls && last && last.role !== 'user') {
            const open = lastAssistant.tool_calls.filter((tc) => !toolResultOf(tc.id));
            if (open.length) state.pendingConfirm = { calls: open, decisions: {} };
        }
        selectModel(c.providerId, c.model);
        setListOpen(false);
        renderAll();
        highlightConversation();
    }

    // keepList: the list stays in view on narrow windows
    function newChat(keepList) {
        if (state.busy) {
            // The answer that is still arriving belongs to the chat that is left
            if (state.run) state.run.stale = true;
            if (state.abort) state.abort.abort();
            state.abort = null;
            state.run = null;
            setBusy(false);
        }
        openRequest++;
        state.conversationId = '';
        state.title = '';
        state.messages = [];
        state.pendingConfirm = null;
        if (keepList !== true) setListOpen(false);
        renderAll();
        highlightConversation();
        if (keepList !== true) focusInput();
    }

    // Narrow windows show either the list or the chat
    function setListOpen(open) {
        if (els.work.classList.contains('is-list-open') === open) return;
        const scrollTop = els.messages.scrollTop;
        els.work.classList.toggle('is-list-open', open);
        $('sidebarToggle').setAttribute('aria-expanded', String(open));
        if (open) return;
        // The chat was hidden: its scroll position and the size of its charts are restored
        els.messages.scrollTop = scrollTop || els.messages.scrollHeight;
        resizeCharts();
    }

    // ------------------------------------------------------------------
    // Settings
    // ------------------------------------------------------------------
    async function loadSettings() {
        try {
            const settings = await api('/api/ai/settings');
            settings.providers = settings.providers || [];
            state.settings = settings;
            state.settingsError = '';
        } catch (e) {
            state.settingsError = e.message;
            return false;
        }
        fillModelSelect(els.modelSelect, state.settings);
        selectModel(state.settings.defaultProviderId, state.settings.defaultModel);
        els.modelSelect.hidden = false;
        const s = state.settings;
        const mode = WRITE_MODES[s.allowWrite ? (s.autoApproveWrite ? 'auto' : 'confirm') : 'read'];
        const badge = els.writeBadge;
        badge.hidden = false;
        badge.textContent = '';
        badge.append(icon(mode.icon), mode.label);
        badge.title = mode.title;
        if (mode.tone) badge.dataset.tone = mode.tone; else delete badge.dataset.tone;
        return true;
    }

    // One group per provider; the value of an option is JSON {providerId, model}
    function fillModelSelect(select, settings) {
        select.textContent = '';
        settings.providers.forEach((p) => {
            const group = h('optgroup', { label: p.name || p.baseUrl });
            (p.models || []).forEach((m) => group.append(h('option', { value: JSON.stringify({ providerId: p.id, model: m }), text: m })));
            select.append(group);
        });
        if (!select.options.length) select.append(h('option', { value: '', text: 'Kein Modell konfiguriert' }));
    }

    function selectModel(providerId, model, select) {
        select = select || els.modelSelect;
        const v = JSON.stringify({ providerId: providerId, model: model });
        for (const o of select.options) { if (o.value === v) { select.value = v; return; } }
    }

    // Working copy of the settings while the dialog is open
    let draft = null;
    let focusBeforeDialog = null;

    async function openSettings() {
        if (!state.settings && !(await loadSettings())) {
            toast('Einstellungen konnten nicht geladen werden: ' + state.settingsError, 'error');
            return;
        }
        const s = state.settings;
        draft = JSON.parse(JSON.stringify(s));
        draft.providers.forEach((p) => { p.apiKey = ''; });
        $('persistChats').checked = s.persistChats;
        $('allowWrite').checked = s.allowWrite;
        $('autoApproveWrite').checked = s.autoApproveWrite;
        updateWriteOptions();
        $('customPrompt').value = s.customPrompt || '';
        $('mcpEnabled').checked = s.mcpEnabled;
        $('mcpAllowWrite').checked = s.mcpAllowWrite;
        $('mcpToken').value = s.mcpToken || '';
        setStatus($('settingsStatus'), '');
        // A selection left over from a dialog that was closed without saving does not count
        $('defaultModelSelect').textContent = '';
        renderProviders();
        updateMcpDetails();
        focusBeforeDialog = document.activeElement;
        $('settingsModal').hidden = false;
        $('settingsModal').querySelector('.vc-dialog__panel').focus();
    }

    function closeSettings() {
        if ($('settingsModal').hidden) return false;
        $('settingsModal').hidden = true;
        if (focusBeforeDialog && focusBeforeDialog.isConnected) focusBeforeDialog.focus();
        return true;
    }

    function providerBox(p, idx) {
        const field = (label, control, wide) => h('label', { class: 'vc-field' + (wide ? ' is-wide' : '') }, h('span', { class: 'vc-field__label', text: label }), control);
        const name = h('input', { class: 'vc-input', 'data-f': 'name', placeholder: 'OpenRouter' });
        const baseUrl = h('input', { class: 'vc-input vc-mono', 'data-f': 'baseUrl', placeholder: 'https://openrouter.ai/api/v1', spellcheck: 'false' });
        // "new-password" keeps the browser from filling in the password of the login
        const apiKey = h('input', {
            class: 'vc-input vc-mono', type: 'password', 'data-f': 'apiKey', autocomplete: 'new-password',
            placeholder: p.hasApiKey ? '•••••••• (gespeichert, leer lassen zum Beibehalten)' : 'sk-…',
        });
        const models = h('textarea', { class: 'vc-textarea vc-mono', rows: '4', 'data-f': 'models', spellcheck: 'false' });
        name.value = p.name || '';
        baseUrl.value = p.baseUrl || '';
        models.value = (p.models || []).join('\n');
        [name, baseUrl, apiKey, models].forEach((input) => {
            input.oninput = () => {
                const f = input.dataset.f;
                p[f] = f === 'models' ? input.value.split('\n').map((x) => x.trim()).filter(Boolean) : input.value;
                fillDefaultModelSelect();
            };
        });

        const status = h('span', { class: 'vc-status', role: 'status' });
        const pick = h('select', { class: 'vc-select vc-select--sm as-provider__pick', hidden: true, 'aria-label': 'Modell hinzufügen' });
        const load = button('vc-btn--sm', 'download', 'Modelle laden');
        const remove = button('vc-btn--sm vc-btn--danger', 'trash', 'Entfernen');
        load.title = 'Modelle beim Anbieter abfragen';
        remove.onclick = () => { draft.providers.splice(idx, 1); renderProviders(); };
        load.onclick = async () => {
            if (!p.id || !state.settings.providers.some((sp) => sp.id === p.id)) { setStatus(status, 'Bitte zuerst speichern.'); return; }
            setStatus(status, 'Lade …', 'busy');
            let data;
            try {
                data = await api('/api/ai/models?providerId=' + encodeURIComponent(p.id));
            } catch (e) {
                data = { success: false, error: e.message };
            }
            if (!data.success) { setStatus(status, data.error, 'error'); return; }
            setStatus(status, data.models.length + ' Modelle', 'ok');
            pick.textContent = '';
            pick.append(h('option', { value: '', text: '+ Modell hinzufügen …' }), data.models.map((m) => h('option', { text: m })));
            pick.hidden = false;
        };
        pick.onchange = () => {
            if (!pick.value) return;
            p.models = p.models || [];
            if (!p.models.includes(pick.value)) p.models.push(pick.value);
            models.value = p.models.join('\n');
            pick.value = '';
            fillDefaultModelSelect();
        };

        return h('div', { class: 'as-provider' },
            h('div', { class: 'vc-fields as-provider__fields' },
                field('Name', name),
                field('Base-URL', baseUrl),
                field('API-Key', apiKey, true),
                field('Modelle (eins pro Zeile, z.B. anthropic/claude-sonnet-5)', models, true)),
            h('div', { class: 'as-provider__bar' }, load, pick, status, remove));
    }

    function renderProviders() {
        const list = $('providerList');
        list.textContent = '';
        if (!draft.providers.length) list.append(h('p', { class: 'vc-hint as-providers__empty', text: 'Noch kein Anbieter angelegt.' }));
        draft.providers.forEach((p, idx) => list.append(providerBox(p, idx)));
        fillDefaultModelSelect();
    }

    // Follows the providers and models as they are typed
    function fillDefaultModelSelect() {
        const select = $('defaultModelSelect');
        const current = select.value || JSON.stringify({ providerId: draft.defaultProviderId, model: draft.defaultModel });
        fillModelSelect(select, draft);
        for (const o of select.options) { if (o.value === current) select.value = current; }
    }

    function updateWriteOptions() {
        const enabled = $('allowWrite').checked;
        $('autoApproveWrite').disabled = !enabled;
        $('autoApproveWrite').closest('.as-option').classList.toggle('is-disabled', !enabled);
    }

    // Token and snippets exist once the endpoint was saved as enabled
    function updateMcpDetails() {
        const enabled = $('mcpEnabled').checked;
        const token = $('mcpToken').value;
        $('mcpDetails').hidden = !enabled || !token;
        $('mcpPending').hidden = !enabled || Boolean(token);
        const url = location.origin + '/mcp';
        $('mcpSnippetCode').textContent = 'claude mcp add --transport http vieventlog ' + url + ' \\\n  --header "Authorization: Bearer ' + token + '"';
        const args = ['-y', 'mcp-remote', url, '--header', 'Authorization: Bearer ' + token];
        if (location.protocol === 'http:') args.push('--allow-http');
        $('mcpSnippetDesktop').textContent = JSON.stringify({ mcpServers: { vieventlog: { command: 'npx', args: args } } }, null, 2);
    }

    async function saveSettings() {
        const def = parseModel($('defaultModelSelect').value);
        const body = {
            providers: draft.providers.map((p) => ({ id: p.id || '', name: p.name || '', baseUrl: p.baseUrl || '', apiKey: p.apiKey || '', models: p.models || [] })),
            defaultProviderId: def.providerId || '',
            defaultModel: def.model || '',
            persistChats: $('persistChats').checked,
            allowWrite: $('allowWrite').checked,
            autoApproveWrite: $('allowWrite').checked && $('autoApproveWrite').checked,
            customPrompt: $('customPrompt').value,
            mcpEnabled: $('mcpEnabled').checked,
            mcpToken: $('mcpToken').value,
            mcpAllowWrite: $('mcpAllowWrite').checked,
        };
        const status = $('settingsStatus');
        const save = $('saveSettingsBtn');
        setStatus(status, 'Speichere …', 'busy');
        save.disabled = true;
        try {
            const res = await api('/api/ai/settings/set', body);
            if (!res.success) { setStatus(status, res.error, 'error'); return; }
            if (!(await loadSettings())) throw new Error(state.settingsError);
            // Default model of a newly created provider: pick first model if none chosen
            const first = state.settings.providers[0];
            if (!state.settings.defaultModel && first && (first.models || []).length) {
                await api('/api/ai/settings/set', Object.assign({}, body, {
                    providers: state.settings.providers.map((x) => ({ id: x.id, name: x.name, baseUrl: x.baseUrl, apiKey: '', models: x.models || [] })),
                    defaultProviderId: first.id, defaultModel: first.models[0],
                    // The server created the token with the first request
                    mcpToken: state.settings.mcpToken || '',
                }));
                if (!(await loadSettings())) throw new Error(state.settingsError);
            }
        } catch (e) {
            setStatus(status, e.message, 'error');
            return;
        } finally {
            save.disabled = false;
        }
        loadConversations();
        if (!state.messages.length) renderAll();
        setStatus(status, 'Gespeichert', 'ok');
        $('mcpToken').value = state.settings.mcpToken || '';
        draft = JSON.parse(JSON.stringify(state.settings));
        $('defaultModelSelect').textContent = '';
        renderProviders();
        updateMcpDetails();
    }

    // ------------------------------------------------------------------
    // Init
    // ------------------------------------------------------------------
    els.composer.onsubmit = (e) => {
        e.preventDefault();
        const text = els.input.value;
        // What was typed while an answer is running stays in the field
        if (state.busy || !text.trim()) return;
        if (state.pendingConfirm) {
            toast('Bitte zuerst die ausstehende Änderung bestätigen oder ablehnen.', 'warn');
            const card = $('confirmCard');
            if (card) card.scrollIntoView({ block: 'nearest' });
            return;
        }
        els.input.value = '';
        autoGrow();
        sendMessage(text);
    };
    els.input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); els.composer.requestSubmit(); }
    });
    els.input.addEventListener('input', autoGrow);
    els.stopBtn.onclick = () => { if (state.abort) state.abort.abort(); };
    $('newChatBtn').onclick = () => newChat();
    $('settingsBtn').onclick = openSettings;
    $('sidebarToggle').onclick = () => setListOpen(true);
    $('listClose').onclick = () => setListOpen(false);
    $('addProviderBtn').onclick = () => {
        draft.providers.push({ id: '', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', apiKey: '', models: [] });
        renderProviders();
    };
    $('saveSettingsBtn').onclick = saveSettings;
    $('mcpEnabled').onchange = updateMcpDetails;
    $('allowWrite').onchange = updateWriteOptions;
    $('mcpRegenBtn').onclick = () => {
        $('mcpToken').value = '';
        updateMcpDetails();
        setStatus($('settingsStatus'), 'Neues Token wird beim Speichern erzeugt.');
    };
    document.querySelectorAll('#settingsModal [data-close]').forEach((b) => { b.onclick = closeSettings; });
    $('settingsModal').addEventListener('click', (e) => { if (e.target.id === 'settingsModal') closeSettings(); });
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (!closeSettings()) cancelDelete();
    });

    // The charts take their colours from the theme and their width from the window
    document.addEventListener('vc:themechange', () => {
        if (typeof echarts === 'undefined') return;
        registerChartTheme();
        liveCharts().forEach(drawChart);
    });
    window.addEventListener('resize', resizeCharts);
    if (typeof echarts !== 'undefined') registerChartTheme();

    // Loads settings and list; also the way out of a failed start
    async function start() {
        await loadSettings();
        loadConversations();
        if (!state.messages.length) renderAll();
        return state.settings;
    }

    (async function init() {
        renderAll();
        renderList();
        const settings = await start();
        if (settings && !settings.providers.length) openSettings();
        const q = new URLSearchParams(location.search).get('q');
        if (q) { els.input.value = q; autoGrow(); history.replaceState(null, '', location.pathname); }
        // The dialog that opened by itself keeps the focus
        if ($('settingsModal').hidden) focusInput();
    })();
})();
