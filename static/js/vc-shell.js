// ViCockpit shell: theme, navigation and the house that all pages share.
// Loaded by templates/partials/shell.html, right after the navigation markup.
(function () {
    'use strict';

    const THEME_KEY = 'vicockpit_theme';
    const NAV_KEY = 'vicockpit_nav';
    const HOUSE_KEY = 'vicockpit_house';
    const STRUCTURE_KEY = 'vicockpit_structure';
    // Pages that show one house and read it from ?installationId=
    const HOUSE_PAGES = ['overview', 'heating', 'rooms', 'ventilation', 'energy'];
    const NOTICE_REFRESH_MS = 5 * 60 * 1000;

    const root = document.documentElement;
    const $ = (id) => document.getElementById(id);
    const store = {
        get(key) { try { return localStorage.getItem(key); } catch (e) { return null; } },
        set(key, value) { try { localStorage.setItem(key, value); } catch (e) { /* storage blocked */ } },
    };

    const page = document.body.dataset.vcPage || '';
    const urlHouse = new URLSearchParams(location.search).get('installationId');
    const houseListeners = [];

    let houses = [];
    let houseId = urlHouse || store.get(HOUSE_KEY) || '';

    // ------------------------------------------------------------------
    // Theme
    // ------------------------------------------------------------------

    const systemLight = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;

    function applyTheme() {
        const preference = store.get(THEME_KEY) || 'dark';
        const light = preference === 'light' || (preference === 'auto' && Boolean(systemLight) && systemLight.matches);
        const theme = light ? 'light' : 'dark';
        const changed = root.getAttribute('data-theme') !== theme;

        root.setAttribute('data-theme', theme);
        document.querySelectorAll('[data-vc-theme]').forEach((btn) => {
            btn.setAttribute('aria-pressed', String(btn.dataset.vcTheme === preference));
        });

        // Charts read their colours from the tokens and redraw on this event
        if (changed) document.dispatchEvent(new CustomEvent('vc:themechange', { detail: { theme } }));
    }

    // ------------------------------------------------------------------
    // Navigation: rail on desktop, drawer on phones
    // ------------------------------------------------------------------

    function toggleRail() {
        const next = root.getAttribute('data-vc-nav') === 'rail' ? 'full' : 'rail';
        root.setAttribute('data-vc-nav', next);
        store.set(NAV_KEY, next);
        // Charts follow the new content width
        window.dispatchEvent(new Event('resize'));
    }

    function setDrawer(open) {
        root.classList.toggle('vc-nav-open', open);
        $('vcScrim').hidden = !open;
        $('vcMenuBtn').setAttribute('aria-expanded', String(open));
    }

    // ------------------------------------------------------------------
    // House
    // ------------------------------------------------------------------

    function currentHouse() {
        return houses.find((house) => house.installationId === houseId) || houses[0] || null;
    }

    function houseLabel(house) {
        return house.name || house.location || 'Installation ' + house.installationId;
    }

    function setHouseMenu(open) {
        $('vcHouseMenu').hidden = !open;
        $('vcHouseBtn').setAttribute('aria-expanded', String(open));
    }

    function renderHouse() {
        const house = currentHouse();

        document.querySelectorAll('[data-vc-house-name]').forEach((el) => {
            el.textContent = house ? houseLabel(house) : '–';
        });

        const btn = $('vcHouseBtn');
        btn.disabled = houses.length < 2;
        btn.title = house && house.name && house.location ? house.location : '';

        const menu = $('vcHouseMenu');
        menu.textContent = '';
        houses.forEach((entry) => {
            const option = document.createElement('button');
            option.type = 'button';
            option.className = 'vc-house__option';
            option.textContent = houseLabel(entry);
            option.setAttribute('aria-current', String(Boolean(house) && entry.installationId === house.installationId));
            if (entry.name && entry.location) {
                const location = document.createElement('small');
                location.textContent = entry.location;
                option.appendChild(location);
            }
            option.addEventListener('click', () => selectHouse(entry.installationId));
            menu.appendChild(option);
        });

        // Areas the house certainly does not have leave the navigation; their pages stay reachable by URL
        document.querySelectorAll('.vc-nav__item[data-vc-area]').forEach((item) => {
            const absent = Boolean(house) && (house.absent || []).indexOf(item.dataset.vcArea) !== -1;
            item.hidden = absent && item.getAttribute('aria-current') !== 'page';
        });

        // With several houses the links carry the selected one
        document.querySelectorAll('.vc-nav__item[data-vc-house-link]').forEach((item) => {
            const path = item.getAttribute('href').split('?')[0];
            const query = house && houses.length > 1 ? '?installationId=' + encodeURIComponent(house.installationId) : '';
            item.setAttribute('href', path + query);
        });
    }

    // fromPage: the page itself switched the house, so there is nothing to load
    function selectHouse(id) {
        setHouseMenu(false);
        if (!id || id === houseId) return;

        houseId = id;
        store.set(HOUSE_KEY, id);
        renderHouse();

        if (houseListeners.length) {
            houseListeners.forEach((listener) => listener(currentHouse()));
        } else if (HOUSE_PAGES.indexOf(page) !== -1) {
            location.assign(urlWithHouse(id));
        }
    }

    function applyStructure(structure) {
        houses = (structure && structure.houses) || [];
        if (houses.length && !houses.some((house) => house.installationId === houseId)) {
            houseId = houses[0].installationId;
        }
        renderHouse();
    }

    // After a server restart the server cannot yet tell whether a house has an area whose devices are
    // only found in loaded features (ventilation): such an area is then neither in areas nor in absent.
    // For it the last known answer of the same house holds, so that the entry does not flash up.
    function keepKnownAbsence(structure, previous) {
        const before = {};
        ((previous && previous.houses) || []).forEach((house) => { before[house.installationId] = house; });
        ((structure && structure.houses) || []).forEach((house) => {
            const old = before[house.installationId];
            if (!old) return;
            const known = (house.areas || []).map((area) => area.kind).concat(house.absent || []);
            (old.absent || []).forEach((kind) => {
                if (known.indexOf(kind) === -1) house.absent = (house.absent || []).concat(kind);
            });
        });
        return structure;
    }

    let structureRequest = null;

    function loadStructure(force) {
        if (!structureRequest || force) {
            structureRequest = fetch('/api/structure')
                .then((res) => {
                    if (!res.ok) throw new Error('HTTP ' + res.status);
                    return res.json();
                })
                .then((structure) => {
                    let previous = null;
                    try {
                        previous = JSON.parse(store.get(STRUCTURE_KEY) || 'null');
                    } catch (e) {
                        previous = null;
                    }
                    keepKnownAbsence(structure, previous);
                    store.set(STRUCTURE_KEY, JSON.stringify(structure));
                    applyStructure(structure);
                    return structure;
                })
                .catch((err) => {
                    console.error('Failed to load house structure:', err);
                    return { houses: houses, error: err.message };
                });
        }
        return structureRequest;
    }

    // ------------------------------------------------------------------
    // Notices set by scripts
    // ------------------------------------------------------------------

    function loadNotices() {
        fetch('/api/script-warnings')
            .then((res) => res.json())
            .then((data) => {
                const warnings = (data && data.success && data.warnings) || [];
                const notice = $('vcNotice');
                notice.hidden = !warnings.length;
                if (!warnings.length) return;

                const text = warnings.length === 1 ? '1 Hinweis' : warnings.length + ' Hinweise';
                notice.dataset.level = warnings.some((warning) => warning.level === 'error') ? 'error' : 'warning';
                notice.title = text + ' aus Skripten';
                $('vcNoticeText').textContent = text;
            })
            .catch((err) => console.error('Failed to load script warnings:', err));
    }

    // ------------------------------------------------------------------
    // Start
    // ------------------------------------------------------------------

    // The last known structure avoids a flickering navigation while the current one loads
    let remembered = null;
    try {
        remembered = JSON.parse(store.get(STRUCTURE_KEY) || 'null');
    } catch (e) {
        remembered = null;
    }

    // Address of this page for another house; other parameters (?debug ...) stay
    function urlWithHouse(id) {
        const params = new URLSearchParams(location.search);
        params.set('installationId', id);
        return location.pathname + '?' + params.toString() + location.hash;
    }

    // A page opened without ?installationId= shows the house that was selected last
    const rememberedHouses = (remembered && remembered.houses) || [];
    if (!urlHouse && houseId && HOUSE_PAGES.indexOf(page) !== -1 && page !== 'overview' &&
        rememberedHouses.length > 1 && rememberedHouses.some((house) => house.installationId === houseId)) {
        location.replace(urlWithHouse(houseId));
        return;
    }
    if (urlHouse) store.set(HOUSE_KEY, urlHouse);

    if (remembered) applyStructure(remembered);
    applyTheme();

    document.querySelectorAll('[data-vc-theme]').forEach((btn) => {
        btn.addEventListener('click', () => {
            store.set(THEME_KEY, btn.dataset.vcTheme);
            applyTheme();
        });
    });
    if (systemLight && systemLight.addEventListener) systemLight.addEventListener('change', applyTheme);

    $('vcNavToggle').addEventListener('click', toggleRail);
    $('vcMenuBtn').addEventListener('click', () => setDrawer(!root.classList.contains('vc-nav-open')));
    $('vcScrim').addEventListener('click', () => setDrawer(false));
    $('vcHouseBtn').addEventListener('click', () => setHouseMenu($('vcHouseMenu').hidden));

    document.addEventListener('click', (event) => {
        if (!$('vcHouse').contains(event.target)) setHouseMenu(false);
    });
    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        setHouseMenu(false);
        setDrawer(false);
    });

    // ------------------------------------------------------------------
    // Building blocks for the page scripts
    // ------------------------------------------------------------------

    // Element with attributes and children. Attributes: class, text (textContent), anything else as
    // attribute; null, undefined and false are left out, true sets an empty attribute. Children may be
    // nested arrays, strings and nodes; null, undefined and false are skipped.
    function h(tag, attrs, ...children) {
        const el = document.createElement(tag);
        Object.entries(attrs || {}).forEach(([key, value]) => {
            if (value === null || value === undefined || value === false) return;
            if (key === 'class') el.className = value;
            else if (key === 'text') el.textContent = value;
            else el.setAttribute(key, value === true ? '' : value);
        });
        children.flat(Infinity).forEach((child) => {
            if (child !== null && child !== undefined && child !== false) el.append(child);
        });
        return el;
    }

    // Icon from the sprite: icon('refresh') is #vc-i-refresh. A page's own icons carry its prefix,
    // icon('rm-radiator') is #rm-i-radiator (templates of the page define them).
    const PAGE_ICON = /^(rm|vt|en|au|as|ev|at|lg|hz|st|ov)-(.+)$/;
    function icon(name, className) {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
        const own = PAGE_ICON.exec(name);
        svg.setAttribute('class', 'vc-icon' + (className ? ' ' + className : ''));
        svg.setAttribute('aria-hidden', 'true');
        use.setAttribute('href', own ? '#' + own[1] + '-i-' + own[2] : '#vc-i-' + name);
        svg.appendChild(use);
        return svg;
    }

    // Short message in the corner of the window. tone: ok, warn, error or none. It stays a few seconds,
    // a click closes it; at most three are shown, the oldest goes first.
    const TOAST_MS = { ok: 3000, warn: 6000, error: 8000 };
    function toast(message, tone) {
        let stack = $('vcToasts');
        if (!stack) {
            stack = h('div', { class: 'vc-toasts', id: 'vcToasts', 'aria-live': 'polite' });
            document.body.append(stack);
        }
        const node = h('div', { class: 'vc-toast', 'data-tone': tone || null, role: tone === 'error' ? 'alert' : 'status',
            title: 'Meldung schließen', text: message });
        node.addEventListener('click', () => node.remove());
        stack.append(node);
        while (stack.children.length > 3) stack.firstElementChild.remove();
        setTimeout(() => node.remove(), TOAST_MS[tone] || 5000);
    }

    // One box of a lamp field (.vc-lamps): lamp, label, value. A number stays with the word after it
    // ("68 %", "2 von 4"), so a narrow box never breaks between them.
    function lampbox({ label, state, value, title }) {
        const text = String(value ?? '–').replace(/(\d) (?=\S)/g, '$1\u00a0');
        return h('div', { class: 'vc-lampbox', 'data-state': state, title: title || label + ': ' + value },
            h('span', { class: 'vc-lamp', 'data-state': state }),
            h('span', { class: 'vc-label', text: label }),
            h('span', { class: 'vc-lampbox__value', text }));
    }

    // Value of a design token of the current theme, e.g. token('--color-text'). Charts cannot read var().
    function token(name) {
        return getComputedStyle(root).getPropertyValue(name).trim();
    }

    // Reads the server-sent events of a fetch response (the AI chat streams its answer so) and
    // calls onEvent(name, data) with the parsed JSON of each event. Ends with the stream; an
    // HTTP error is thrown with the text of the answer.
    async function readEvents(response, onEvent) {
        if (!response.ok || !response.body) throw new Error('HTTP ' + response.status + ': ' + (await response.text()));
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            let end;
            while ((end = buffer.indexOf('\n\n')) >= 0) {
                const raw = buffer.slice(0, end);
                buffer = buffer.slice(end + 2);
                let event = 'message';
                let data = '';
                raw.split('\n').forEach((line) => {
                    if (line.startsWith('event:')) event = line.slice(6).trim();
                    else if (line.startsWith('data:')) data += line.slice(5).trim();
                });
                if (data) onEvent(event, JSON.parse(data));
            }
        }
    }

    // ------------------------------------------------------------------
    // Spark: the last hours of a value as a small curve below it (.vc-spark in vc-ui.css).
    // The rows come from the local data recording; a curve costs no request to Viessmann.
    // ------------------------------------------------------------------

    const SPARK_HOURS = 24;
    const HOUR = 3600 * 1000;
    // Below this range the curve would turn sensor noise into mountains
    const SPARK_MIN_SPAN = 2;

    // Recorded rows of the last hours of a device; none without recording
    async function sparkHistory(installationId, gatewaySerial, deviceId) {
        try {
            const res = await fetch('/api/temperature-log/data?installationId=' + encodeURIComponent(installationId) +
                '&gatewayId=' + encodeURIComponent(gatewaySerial) +
                '&deviceId=' + encodeURIComponent(deviceId) +
                '&hours=' + SPARK_HOURS);
            if (!res.ok) return [];
            return (await res.json()).data || [];
        } catch (err) {
            return [];
        }
    }

    // One column of the recorded rows as points, oldest first
    function sparkPoints(rows, column) {
        return (rows || [])
            .map((row) => ({ t: Date.parse(row.timestamp), v: row[column] }))
            .filter((point) => typeof point.v === 'number' && !isNaN(point.t))
            .sort((a, b) => a.t - b.t);
    }

    function sparkTime(t) {
        const date = new Date(t);
        const clock = date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
        if (date.toDateString() === new Date().toDateString()) return clock;
        return date.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) + ' ' + clock;
    }

    function svgNode(tag, attrs) {
        const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
        Object.entries(attrs).forEach(([key, value]) => el.setAttribute(key, value));
        return el;
    }

    // options: points (from sparkPoints), value (the number shown above, or null), unit ('°C'),
    // digits (1), label (name of the value), href (where a click leads, the full history),
    // onOpen (optional: called instead of following href, when the history is on the same page).
    // The time axis always ends now, so a recording that stopped shows as a gap at the end.
    // Returns null when there is nothing worth drawing.
    function spark(options) {
        const unit = options.unit || '';
        const digits = options.digits ?? 1;
        const format = (v) => v.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits }) + (unit ? ' ' + unit : '');
        const end = Date.now();
        const start = end - SPARK_HOURS * HOUR;
        const points = (options.points || []).filter((point) => point.t >= start && point.t <= end);
        if (points.length < 2) return null;

        // Recording interval. A missed point or two is normal and stays connected; only a real
        // pause breaks the line.
        const steps = points.slice(1).map((point, i) => point.t - points[i].t).sort((a, b) => a - b);
        const interval = steps[Math.floor(steps.length / 2)];
        const gap = Math.max(interval * 4, 1.5 * HOUR);
        const age = end - points[points.length - 1].t;
        // A recording that stopped hours ago says nothing about the value shown now
        if (age > Math.max(gap, 2 * HOUR)) return null;
        // Only a line that reaches now ends in the value shown above
        const live = typeof options.value === 'number' && !isNaN(options.value) &&
            age <= Math.max(interval * 2.5, 40 * 60 * 1000);
        if (live) points.push({ t: end, v: options.value, now: true });

        const values = points.map((point) => point.v);
        const lowest = Math.min(...values);
        const highest = Math.max(...values);
        const middle = (highest + lowest) / 2;
        const low = Math.min(lowest, middle - SPARK_MIN_SPAN / 2);
        const high = Math.max(highest, middle + SPARK_MIN_SPAN / 2);
        // Percent of the plot; the margin keeps the dots inside
        const x = (t) => ((t - start) / (end - start)) * 100;
        const y = (v) => 10 + ((high - v) / (high - low)) * 80;
        const at = (point) => '--x: ' + x(point.t).toFixed(2) + '%; --y: ' + y(point.v).toFixed(2) + '%';

        let d = '';
        points.forEach((point, i) => {
            const broken = i === 0 || point.t - points[i - 1].t > gap;
            d += (broken ? 'M' : 'L') + x(point.t).toFixed(2) + ' ' + y(point.v).toFixed(2);
        });
        const plot = svgNode('svg', { class: 'vc-spark__plot', viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
        plot.append(svgNode('path', { d, 'vector-effect': 'non-scaling-stroke' }));

        const cursor = h('span', { class: 'vc-spark__cursor' });
        const tip = h('span', { class: 'vc-spark__tip', 'aria-hidden': 'true' });
        const el = h('a', {
            class: 'vc-spark',
            href: options.href,
            'aria-label': options.label + ', letzte ' + SPARK_HOURS + ' Stunden: ' + format(lowest) + ' bis ' + format(highest) + '. Verlauf öffnen',
        }, plot, live ? h('span', { class: 'vc-spark__end', style: at(points[points.length - 1]) }) : null, cursor, tip);

        const show = (event) => {
            const box = plot.getBoundingClientRect();
            if (!box.width) return;
            const t = start + Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)) * (end - start);
            let near = points[0];
            points.forEach((point) => { if (Math.abs(point.t - t) < Math.abs(near.t - t)) near = point; });
            cursor.setAttribute('style', at(near));
            tip.setAttribute('style', at(near));
            tip.dataset.side = x(near.t) > 50 ? 'left' : 'right';
            tip.textContent = (near.now ? 'jetzt' : sparkTime(near.t)) + ' · ' + format(near.v);
            el.classList.add('is-active');
        };

        // Touch: the first tap shows the value, the second one opens the history
        let reveal = false;
        el.addEventListener('pointerdown', (event) => {
            reveal = event.pointerType !== 'mouse' && !el.classList.contains('is-active');
            closeSparks(el);
            show(event);
        });
        el.addEventListener('pointermove', show);
        el.addEventListener('pointerleave', (event) => {
            if (event.pointerType === 'mouse') el.classList.remove('is-active');
        });
        el.addEventListener('click', (event) => {
            if (reveal) {
                event.preventDefault();
            } else if (options.onOpen && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
                // The history is on the same page: no navigation, the page shows it itself
                event.preventDefault();
                options.onOpen();
            }
            reveal = false;
        });
        return el;
    }

    function closeSparks(except) {
        document.querySelectorAll('.vc-spark.is-active').forEach((el) => {
            if (el !== except) el.classList.remove('is-active');
        });
    }

    // A tap elsewhere hides the value of a touched curve
    document.addEventListener('pointerdown', (event) => {
        if (!(event.target instanceof Element) || !event.target.closest('.vc-spark')) closeSparks(null);
    });

    window.ViCockpit = {
        h,
        spark,
        sparkHistory,
        sparkPoints,
        icon,
        toast,
        lampbox,
        token,
        readEvents,
        // Resolves with the house structure once it has been loaded
        ready: loadStructure(false),
        refresh: () => loadStructure(true),
        house: currentHouse,
        houses: () => houses,
        // Pages that can switch the house without reloading register here
        onHouseChange(listener) { houseListeners.push(listener); },
    };

    loadNotices();
    setInterval(() => {
        if (!document.hidden) loadNotices();
    }, NOTICE_REFRESH_MS);
})();
