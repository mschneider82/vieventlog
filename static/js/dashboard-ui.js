// Dashboard UI building blocks
// Markup helpers for the ViCockpit components (vc-ui.css). All of them return HTML strings,
// because the dashboard renders by assembling strings.

        function escapeHtml(value) {
            return String(value ?? '').replace(/[&<>"']/g, char => ({
                '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
            })[char]);
        }

        function uiIcon(name) {
            return `<svg class="vc-icon" aria-hidden="true"><use href="#vc-i-${name}"/></svg>`;
        }

        // Status light; state: 'on' | 'warn' | 'alarm' | '' (off)
        function uiLamp(state) {
            return `<span class="vc-lamp"${state ? ` data-state="${state}"` : ''}></span>`;
        }

        // Lamp with a word, e.g. "An" / "Aus"
        function uiState(on, onText = 'An', offText = 'Aus') {
            return `<span class="vc-state">${uiLamp(on ? 'on' : '')}${on ? onText : offText}</span>`;
        }

        function uiChip(text, tone = '') {
            return `<span class="vc-chip"${tone ? ` data-tone="${tone}"` : ''}>${text}</span>`;
        }

        // Measured value with label and unit.
        // opts: size ('xl' | 'sm'), setpoint, text, sub, title, lamp ('on' | 'warn' | 'alarm'),
        // history (column of the data recording: a small curve of the last hours goes below the value,
        // see attachHistoryCurves) with historyValue (the shown value as a number), historyScale (factor
        // from the recorded unit to the shown one, e.g. 0.001 for W shown as kW) and historyDigits (1)
        function uiReadout(label, value, unit = '', opts = {}) {
            const valueClasses = ['vc-readout__value'];
            if (opts.setpoint) valueClasses.push('is-setpoint');
            if (opts.text) valueClasses.push('is-text');
            if (value === '--') valueClasses.push('is-missing');
            const history = opts.history ? ` data-history="${escapeHtml(opts.history)}" data-history-unit="${escapeHtml(unit)}"` +
                (typeof opts.historyValue === 'number' && isFinite(opts.historyValue) ? ` data-history-value="${opts.historyValue}"` : '') +
                (typeof opts.historyScale === 'number' && isFinite(opts.historyScale) ? ` data-history-scale="${opts.historyScale}"` : '') +
                (typeof opts.historyDigits === 'number' ? ` data-history-digits="${opts.historyDigits}"` : '') : '';

            return `
                <div class="vc-readout${opts.size ? ' vc-readout--' + opts.size : ''}"${opts.title ? ` title="${escapeHtml(opts.title)}"` : ''}${history}>
                    <span class="vc-label">${opts.lamp ? uiLamp(opts.lamp) : ''}${label}</span>
                    <span class="${valueClasses.join(' ')}">${value}${unit ? `<span class="vc-readout__unit">${unit}</span>` : ''}</span>
                    ${opts.sub ? `<span class="vc-readout__sub">${opts.sub}</span>` : ''}
                </div>
            `;
        }

        // Readout for a feature as delivered by the API ({value, unit})
        function uiFeatureReadout(label, feature, opts = {}) {
            const [value, ...unitParts] = formatValue(feature).split(' ');
            const number = feature ? unwrapValue(feature.value) : null;
            return uiReadout(label, value, unitParts.join(' '), typeof number === 'number' ? { historyValue: number, ...opts } : opts);
        }

        // One line of a key and value list (inside uiKvList)
        function uiKv(label, value, title = '') {
            return `<div class="vc-kv__row"${title ? ` title="${escapeHtml(title)}"` : ''}><dt>${label}</dt><dd>${value}</dd></div>`;
        }

        function uiKvGroup(label) {
            return `<div class="vc-kv__group vc-label">${label}</div>`;
        }

        function uiKvList(rows) {
            return `<dl class="vc-kv">${rows}</dl>`;
        }

        // Share of a range as a bar; percent 0..100
        function uiMeter(percent, tone = '') {
            const value = Math.max(0, Math.min(100, percent));
            return `<div class="vc-meter"${tone ? ` data-tone="${tone}"` : ''}><span style="--value: ${value}%"></span></div>`;
        }

        // Card. opts: icon, actions (HTML at the right of the head), wide, id, className
        function uiCard(title, body, opts = {}) {
            const classes = ['vc-card'];
            if (opts.wide) classes.push('is-wide');
            if (opts.className) classes.push(opts.className);

            return `
                <div class="${classes.join(' ')}"${opts.id ? ` id="${opts.id}"` : ''}>
                    <div class="vc-card__head">
                        ${opts.icon ? uiIcon(opts.icon) : ''}
                        <h3 class="vc-card__title">${title}</h3>
                        ${opts.actions ? `<div class="vc-card__actions">${opts.actions}</div>` : ''}
                    </div>
                    ${body}
                </div>
            `;
        }

        // Form field: label above the control
        function uiField(label, control, hint = '') {
            return `
                <label class="vc-field">
                    <span class="vc-field__label">${label}</span>
                    ${control}
                    ${hint ? `<span class="vc-field__hint">${hint}</span>` : ''}
                </label>
            `;
        }

        // Select for a setpoint. attrs: raw attributes (id, onchange, disabled ...)
        function uiSelect(attrs, options) {
            return `<select class="vc-select is-setpoint" ${attrs}>${options}</select>`;
        }

        // Short confirmation or error at the bottom right; tone: 'ok' | 'warn' | 'error' | ''
        function uiToast(message, tone = '') {
            window.ViCockpit.toast(message, tone);
        }

        // Dialog over the page.
        // opts: id, title, sub, body (HTML), foot (HTML), size ('wide' | 'full'), onClose.
        // Closes with the cross, the Escape key, a click beside the panel or on [data-dialog-close].
        function uiDialog(opts) {
            const dialog = document.createElement('div');
            dialog.className = 'vc-dialog' + (opts.size ? ` vc-dialog--${opts.size}` : '');
            if (opts.id) dialog.id = opts.id;
            const titleId = (opts.id || 'vcDialog') + 'Title';

            dialog.innerHTML = `
                <div class="vc-dialog__panel" role="dialog" aria-modal="true" aria-labelledby="${titleId}">
                    <div class="vc-dialog__head">
                        <div>
                            <h2 class="vc-dialog__title" id="${titleId}">${opts.title}</h2>
                            ${opts.sub ? `<p class="vc-dialog__sub">${opts.sub}</p>` : ''}
                        </div>
                        <button type="button" class="vc-btn vc-btn--ghost vc-btn--icon vc-dialog__close" data-dialog-close title="Schließen" aria-label="Schließen">
                            ${uiIcon('close')}
                        </button>
                    </div>
                    <div class="vc-dialog__body">${opts.body || ''}</div>
                    ${opts.foot ? `<div class="vc-dialog__foot">${opts.foot}</div>` : ''}
                </div>
            `;

            dialog._onClose = opts.onClose;
            dialog._onKey = (e) => {
                // Only the dialog on top reacts
                const open = document.querySelectorAll('body > .vc-dialog');
                if (e.key === 'Escape' && open[open.length - 1] === dialog) uiCloseDialog(dialog);
            };
            dialog.addEventListener('click', (e) => {
                if (e.target === dialog || e.target.closest('[data-dialog-close]')) uiCloseDialog(dialog);
            });
            document.addEventListener('keydown', dialog._onKey);
            document.body.appendChild(dialog);
            return dialog;
        }

        // Accepts the dialog or its id
        function uiCloseDialog(dialog) {
            if (typeof dialog === 'string') dialog = document.getElementById(dialog);
            if (!dialog) return;
            document.removeEventListener('keydown', dialog._onKey);
            dialog.remove();
            if (dialog._onClose) dialog._onClose();
        }

        // Question before an action that cannot be undone or reaches the heating system.
        // Resolves to true if confirmed. opts: ok (label of the confirming button), danger
        function uiConfirm(title, text = '', opts = {}) {
            return new Promise(resolve => {
                let confirmed = false;
                const dialog = uiDialog({
                    id: 'vcConfirm',
                    title,
                    body: `<p class="vc-dialog__text">${text}</p>`,
                    foot: `
                        <button type="button" class="vc-btn is-push" data-dialog-close>Abbrechen</button>
                        <button type="button" class="vc-btn ${opts.danger ? 'vc-btn--danger' : 'vc-btn--primary'}" data-confirm>${opts.ok || 'OK'}</button>
                    `,
                    onClose: () => resolve(confirmed)
                });
                const ok = dialog.querySelector('[data-confirm]');
                ok.addEventListener('click', () => { confirmed = true; uiCloseDialog(dialog); });
                ok.focus();
            });
        }

        // Switch with its label. attrs: raw attributes of the checkbox (id, checked ...)
        function uiSwitch(label, attrs) {
            return `<label class="vc-switch"><input type="checkbox" ${attrs}><span class="vc-switch__track"></span><span>${label}</span></label>`;
        }

        // Value of a CSS custom property, for charts that cannot use var() themselves
        function uiToken(name) {
            return window.ViCockpit.token(name);
        }
