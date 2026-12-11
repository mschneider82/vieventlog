// ViCockpit: banner for warnings and maintenance notes set by scripts (setWarning / clearWarning).
// Renders into <div id="scriptWarnings">. The icons come from the sprite of the shell.
(function () {
    'use strict';
    const { icon } = window.ViCockpit;

    const LEVELS = {
        error: { icon: 'alert', label: 'Störung' },
        warning: { icon: 'alert', label: 'Warnung' },
        maintenance: { icon: 'wrench', label: 'Wartungshinweis' },
        info: { icon: 'info', label: 'Hinweis' },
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
            const mark = el('div', 'sw-icon');
            mark.appendChild(icon(level.icon));
            item.appendChild(mark);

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

            const dismiss = el('button', 'vc-btn vc-btn--ghost vc-btn--sm vc-btn--icon sw-dismiss');
            dismiss.type = 'button';
            dismiss.title = 'Ausblenden';
            dismiss.setAttribute('aria-label', 'Hinweis ausblenden');
            dismiss.appendChild(icon('close'));
            dismiss.onclick = () => askDismiss(box, w, body, dismiss);
            item.appendChild(dismiss);
            box.appendChild(item);
        });
    }

    // Asks inside the banner instead of a browser dialog
    function askDismiss(box, w, body, dismiss) {
        if (body.querySelector('.sw-confirm')) return;
        const row = el('div', 'sw-confirm');
        row.appendChild(el('span', '', 'Ausblenden? Der Hinweis erscheint wieder, wenn das Skript ihn aufhebt und später erneut setzt.'));
        const yes = el('button', 'vc-btn vc-btn--sm', 'Ausblenden');
        const no = el('button', 'vc-btn vc-btn--ghost vc-btn--sm', 'Abbrechen');
        yes.type = no.type = 'button';
        yes.onclick = () => { yes.disabled = no.disabled = true; dismissWarning(box, w); };
        no.onclick = () => { row.remove(); dismiss.hidden = false; dismiss.focus(); };
        row.append(yes, no);
        body.appendChild(row);
        dismiss.hidden = true;
        yes.focus();
    }

    async function dismissWarning(box, w) {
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
