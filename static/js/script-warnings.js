// ViEventLog – Banner for warnings and maintenance notes set by scripts (setWarning / clearWarning).
// Renders into <div id="scriptWarnings"> on the event log and the dashboard.
(function () {
    'use strict';

    const LEVELS = {
        error: { icon: '🚨', label: 'Störung' },
        warning: { icon: '⚠️', label: 'Warnung' },
        maintenance: { icon: '🔧', label: 'Wartungshinweis' },
        info: { icon: 'ℹ️', label: 'Hinweis' },
    };
    const REFRESH_MS = 60 * 1000;

    function el(tag, className, text) {
        const e = document.createElement(tag);
        if (className) e.className = className;
        if (text !== undefined) e.textContent = text;
        return e;
    }

    function fmtTime(iso) {
        return new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    }

    function render(box, warnings) {
        box.innerHTML = '';
        box.hidden = !warnings.length;
        warnings.forEach((w) => {
            const level = LEVELS[w.level] || LEVELS.warning;
            const item = el('div', 'script-warning lvl-' + (LEVELS[w.level] ? w.level : 'warning'));
            item.appendChild(el('div', 'sw-icon', level.icon));

            const body = el('div', 'sw-body');
            const title = el('div', 'sw-title');
            title.appendChild(el('strong', '', level.label));
            const meta = el('span', 'sw-meta');
            meta.appendChild(document.createTextNode(' · Skript '));
            const link = el('a', '', w.scriptName || w.scriptId);
            link.href = '/scripts?id=' + encodeURIComponent(w.scriptId);
            meta.appendChild(link);
            meta.appendChild(document.createTextNode(' · seit ' + fmtTime(w.createdAt)));
            title.appendChild(meta);
            body.appendChild(title);
            body.appendChild(el('div', 'sw-message', w.message));
            if (w.updatedAt && w.updatedAt !== w.createdAt) {
                body.title = 'Zuletzt aktualisiert: ' + fmtTime(w.updatedAt);
            }
            item.appendChild(body);

            const dismiss = el('button', 'sw-dismiss', '✕');
            dismiss.type = 'button';
            dismiss.title = 'Ausblenden';
            dismiss.onclick = () => dismissWarning(box, w);
            item.appendChild(dismiss);
            box.appendChild(item);
        });
    }

    async function dismissWarning(box, w) {
        if (!confirm('Hinweis ausblenden?\n\nEr erscheint wieder, wenn das Skript ihn aufhebt und später erneut setzt.')) return;
        try {
            await fetch('/api/script-warnings/dismiss', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ scriptId: w.scriptId, id: w.id }),
            });
        } catch (e) {
            console.error('Failed to dismiss script warning:', e);
        }
        load(box);
    }

    async function load(box) {
        try {
            const res = await fetch('/api/script-warnings');
            const data = await res.json();
            if (data.success) render(box, data.warnings || []);
        } catch (e) {
            console.error('Failed to load script warnings:', e);
        }
    }

    function init() {
        const box = document.getElementById('scriptWarnings');
        if (!box) return;
        load(box);
        setInterval(() => {
            if (!document.hidden) load(box);
        }, REFRESH_MS);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
