// 조합 무대. 카드조합, 전직조합, 각성조합, 광폭조합을 화면 가득 한 무대에서 한다.
// 배경은 생성한 그림이고, 그 위의 빛과 연출은 전투 연출 엔진(combat-fx.js)과 조합 장면집(fusion-fx.js)이 WebGL로 그린다.
// 판정은 모두 서버가 한다. 무대는 재료를 고르게 하고, 서버가 준 결과를 보이는 것으로 옮긴다.
//   FusionStageUI.mount({ mode, api, postApi, alert, onProfile, onClose, onMode, bulk })   mode: combine | job | awaken | berserk
//   FusionStageUI.unmount()   FusionStageUI.reload()   FusionStageUI.busy
(function (root) {
    'use strict';
    const doc = root.document;
    const RATIO = 399 / 515, IMAGE = [1536, 1024];
    const art = name => '/static/assets/fusion-stage/' + name + '.webp';
    const GOLD = '/item-image?dir=' + encodeURIComponent('화폐') + '&file=' + encodeURIComponent('골드.png');
    const assistArt = file => '/combine-ui?file=' + encodeURIComponent(file);
    // dais: 배경 그림에서 받침 윗면의 자리(그림 비율: 가운데 x, 가운데 y, 가로 반지름, 세로 반지름).
    const MODES = {
        combine: { page: 'combine', tab: '카드', go: '조합', bg: 'sanctum', dais: [.5, .651, .335, .042], sockets: 0, url: '/api/combine/cards', post: '/api/combine', done: '조합 성공' },
        job: { page: 'jobcombine', tab: '전직', go: '전직', bg: 'oath', dais: [.5, .70, .30, .034], sockets: 0, url: '/api/jobcombine/cards', post: '/api/jobcombine', done: '전직 완료' },
        awaken: { page: 'awakeningcombine', tab: '각성', go: '각성', bg: 'observatory', dais: [.5, .70, .288, .043], sockets: 6, url: '/api/awakeningcombine/cards', post: '/api/awakeningcombine', done: '각성 완료' },
        berserk: { page: 'berserkcombine', tab: '광폭', go: '광폭', bg: 'pit', dais: [.5, .70, .353, .049], sockets: 1, url: '/api/berserkcombine/cards', post: '/api/berserkcombine', done: '광폭 완료' }
    };
    const ORDER = ['combine', 'job', 'awaken', 'berserk'], TYPES = ['일반', '전직', '각성'];
    const SVG = 'http://www.w3.org/2000/svg';
    const ICON = {
        back: 'M12.5 4 6.5 10l6 6',
        lock: 'M6 9V6.5a4 4 0 0 1 8 0V9M5 9h10v7H5z',
        shield: 'M10 2.5 16 5v4.6c0 3.6-2.5 6.3-6 7.9-3.5-1.6-6-4.3-6-7.9V5z',
        check: 'M4.5 10.5 8.5 14.5 15.5 6'
    };
    function h(tag, props) {
        const node = doc.createElement(tag);
        for (const name in props || {}) {
            const value = props[name];
            if (value == null || value === false) continue;
            if (name === 'class') node.className = value;
            else if (name === 'text') node.textContent = value;
            else if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
            else node.setAttribute(name, value === true ? '' : value);
        }
        for (let i = 2; i < arguments.length; i++) if (arguments[i] != null && arguments[i] !== false) node.append(arguments[i]);
        return node;
    }
    function icon(name) {
        const svg = doc.createElementNS(SVG, 'svg'), path = doc.createElementNS(SVG, 'path');
        svg.setAttribute('viewBox', '0 0 20 20'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'fz-ico');
        path.setAttribute('d', ICON[name]); svg.appendChild(path);
        return svg;
    }
    const comma = value => Number(value || 0).toLocaleString('ko-KR');
    // 서버의 자동 선택이 받는 등급 이름(명령어와 같은 표기). 화면에는 카드의 starText(𝛧 𝛴 𝛀)를 쓴다.
    const gradeArg = star => star === 9 ? '제타' : star === 10 ? '시그마' : star === 11 ? '오메가' : star + 1 + '성';
    const key = url => url ? 'img:' + url : null;
    const still = () => !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);

    let M = null;   // 떠 있는 무대

    // ---------- 규칙: 무엇을 올릴 수 있는가 ----------
    // 카드조합은 같은 등급과 종류, 나머지는 같은 캐릭터와 등급이 한 묶음이다.
    const groupOf = card => M.mode === 'combine' ? card.star + '|' + (card.type || '일반') : card.id + '|' + card.star;
    const complete = list => M.mode === 'berserk' ? TYPES.every(type => list.some(card => card.type === type)) : list.length >= 3;
    function regroup() {
        const groups = new Map();
        M.data.cards.forEach(card => {
            if (M.mode === 'combine' && !card.combinable) return;
            const name = groupOf(card);
            if (!groups.has(name)) groups.set(name, []);
            groups.get(name).push(card);
        });
        M.groups = groups;
    }
    const chosen = card => M.slots.some(slot => slot && slot.number === card.number);
    function eligible(card) {
        const list = M.groups.get(groupOf(card));
        if (!list || !complete(list)) return false;
        const anchor = M.slots.find(Boolean);
        if (!anchor) return true;
        if (groupOf(anchor) !== groupOf(card)) return false;
        // 광폭조합은 종류마다 칸이 정해져 있어, 같은 종류를 다시 고르면 그 칸의 카드를 바꾼다.
        return M.mode === 'berserk' || M.slots.some(slot => !slot);
    }
    const seatedAt = i => M.mode === 'awaken' ? !!(M.data.materials[i] && M.data.materials[i].count >= M.data.materials[i].required)
        : M.mode === 'berserk' ? !!(M.data.crystal && M.data.crystal.count > i) : false;
    const socketArt = i => M.mode === 'awaken' ? (M.data.materials[i] && M.data.materials[i].iconUrl) || null : M.mode === 'berserk' ? (M.data.crystal && M.data.crystal.iconUrl) || null : null;
    function cost() {
        const anchor = M.slots.find(Boolean);
        if (!anchor) return null;
        if (M.mode === 'combine') { const row = (M.data.meta.table || {})[anchor.star]; return row ? Number(row.gold || 0) : null; }
        return M.mode === 'job' && anchor.cost != null ? Number(anchor.cost) : null;
    }
    const purse = () => M.mode === 'combine' ? Number(M.data.meta.gold || 0) : M.mode === 'job' ? Number(M.data.gold || 0) : null;
    function ready() {
        if (M.loading || !M.slots.every(Boolean)) return false;
        const price = cost();
        if (price != null && purse() < price) return false;
        if (M.mode === 'combine') return !!(M.data.meta.table || {})[M.slots[0].star];
        if (M.mode === 'awaken') return M.data.materials.length === 6 && M.data.materials.every(item => item.count >= item.required);
        if (M.mode === 'berserk') return !!M.data.crystal && M.data.crystal.count >= M.data.crystal.required;
        return true;
    }
    // 지금 걸 수 있는 보조 카드(카드조합, 세 장을 올린 뒤).
    function assists() {
        if (M.mode !== 'combine' || !M.slots.every(Boolean)) return [];
        const grade = M.slots[0].star, meta = M.data.meta;
        if (grade >= 11 || !(meta.table || {})[grade]) return [];
        const list = (meta.lucky || []).map(item => ({ kind: 'lucky', rate: Number(item.rate), name: item.name || '럭키 카드', art: assistArt('럭키' + Math.round(item.rate * 100) + '%.png'), label: '+' + Math.round(item.rate * 100) + '%' }));
        if ((meta.protect || {})[grade]) list.push({ kind: 'guard', name: '보호 카드', art: assistArt((grade + 1) + '성 보호 카드.png'), label: '보호' });
        return list;
    }

    // ---------- 배치 ----------
    // 받침을 무대의 정해진 높이에 놓고, 그 위에 카드 세 장과 결과 카드, 앞쪽 테에 보석 자리를 둔다. 좌표는 무대(altar)의 픽셀이다.
    function measure() {
        const rect = M.el.altar.getBoundingClientRect(), W = Math.max(1, rect.width), H = Math.max(1, rect.height);
        const cfg = MODES[M.mode], d = cfg.dais, bar = M.el.top.offsetHeight || 52, tall = H > W * 1.02;
        const anchor = H * (tall ? .55 : .63), scale = Math.max(W / IMAGE[0], anchor / (d[1] * IMAGE[1]));
        const dais = { x: W / 2, y: anchor, rx: d[2] * IMAGE[0] * scale, ry: d[3] * IMAGE[1] * scale };
        const floor = dais.y - dais.ry * .25, room = floor - bar - 12, gap = Math.max(6, Math.min(22, W * .018));
        const span = Math.min(W * .95, dais.rx * 2.06);
        const ch = Math.max(56, Math.min(room * .74, (span - gap * 2) / 3 / RATIO, 340)), cw = ch * RATIO;
        const slots = [0, 1, 2].map(i => ({ x: dais.x + (i - 1) * (cw + gap), y: floor - ch / 2 - (i === 1 ? 0 : dais.ry * .45), w: cw, h: ch }));
        const rh = Math.max(80, Math.min(room * .95, W * .74 / RATIO, 470));
        const r = Math.max(12, Math.min(30, cw * .2)), reach = Math.min(dais.rx, W / 2 - r - 8) * .92;
        const sockets = Array.from({ length: cfg.sockets }, (_, i) => {
            const a = Math.PI * (1 - (i + .5) / cfg.sockets);
            return { x: dais.x + Math.cos(a) * reach, y: dais.y + Math.sin(a) * dais.ry * 1.7 + r * .5, r };
        });
        // 결정 자리 하나(광폭)는 받침 앞 한가운데라 좁은 화면에서 아래 계기에 가려진다: 계기 위로 올린다.
        if (sockets.length === 1) sockets[0].y = Math.min(sockets[0].y, M.el.hud.offsetTop - r - 4);
        return { W, H, bar, dais, slots, sockets, core: { x: dais.x, y: floor - ch * .58 }, result: { x: dais.x, y: floor - rh / 2, w: rh * RATIO, h: rh },
            image: { x: W / 2 - d[0] * IMAGE[0] * scale, y: anchor - d[1] * IMAGE[1] * scale, w: IMAGE[0] * scale, h: IMAGE[1] * scale } };
    }
    // 장면집에 넘길 배치: 자리에 지금 놓인 그림의 주소를 붙인다.
    function staged(resultUrl) {
        const L = M.layout;
        return Object.assign({}, L, {
            slots: L.slots.map((slot, i) => Object.assign({}, slot, { url: M.slots[i] ? M.slots[i].imageUrl : null })),
            sockets: L.sockets.map((socket, i) => Object.assign({}, socket, { url: seatedAt(i) ? socketArt(i) : null })),
            result: Object.assign({}, L.result, { url: resultUrl || null })
        });
    }
    const center = () => ({ x: M.layout.core.x / M.layout.W, y: M.layout.core.y / M.layout.H });
    function paint() {
        const L = M.layout, canvas = M.el.bg, ratio = Math.min(root.devicePixelRatio || 1, 2);
        canvas.width = Math.round(L.W * ratio); canvas.height = Math.round(L.H * ratio);
        const g = canvas.getContext('2d');
        g.setTransform(ratio, 0, 0, ratio, 0, 0);
        g.fillStyle = '#05060a'; g.fillRect(0, 0, L.W, L.H);
        const image = M.images[MODES[M.mode].bg];
        if (image && image.complete && image.naturalWidth) g.drawImage(image, L.image.x, L.image.y, L.image.w, L.image.h);
        const shade = (y0, y1, a0, a1) => { const fade = g.createLinearGradient(0, y0, 0, y1); fade.addColorStop(0, 'rgba(5,6,10,' + a0 + ')'); fade.addColorStop(1, 'rgba(5,6,10,' + a1 + ')'); g.fillStyle = fade; g.fillRect(0, y0, L.W, y1 - y0); };
        // 그림이 아래까지 닿지 않으면 어둠으로 잇고, 단추가 놓일 위아래는 조금 눌러 둔다.
        const end = L.image.y + L.image.h;
        if (end < L.H + 1) { shade(end - L.image.h * .2, end, 0, 1); g.fillStyle = '#05060a'; g.fillRect(0, end - 1, L.W, L.H - end + 2); }
        shade(0, L.bar * 2, .72, 0);
        shade(L.dais.y + L.dais.ry * 2, L.H, 0, .86);
    }
    function place(node, x, y, w, h) { node.style.left = (x - w / 2) + 'px'; node.style.top = (y - h / 2) + 'px'; node.style.width = w + 'px'; node.style.height = h + 'px'; }
    function relayout() {
        if (!M || M.busy) { if (M) M.stale = true; return; }
        const el = M.el, L = M.layout = measure();
        M.stale = false;
        L.slots.forEach((slot, i) => {
            place(el.slots[i], slot.x, slot.y, slot.w, slot.h);
            const size = Math.max(22, Math.min(34, slot.w * .24));
            place(el.guards[i], slot.x + slot.w / 2 - size * .3, slot.y - slot.h / 2 + size * .3, size, size);
        });
        el.sockets.forEach((node, i) => { const socket = L.sockets[i]; node.hidden = !socket; if (socket) place(node, socket.x, socket.y, socket.r * 2, socket.r * 2); });
        place(el.result, L.result.x, L.result.y, L.result.w, L.result.h);
        el.banner.style.top = Math.round(L.dais.y + L.dais.ry * .6) + 'px';
        paint();
        ambience();
    }

    // ---------- 엔진 ----------
    function engine() {
        if (M.fx || M.plain) return M.fx;
        const F = root.CombatFX;
        try {
            M.fx = F && F.fusion ? F.create({
                scene: M.el.fxhost, snapshot: () => M.el.bg, volume: () => .85,
                muted: () => !!(root.SoundSettings && root.SoundSettings.muted('sfx')),
                assetUrl: id => id.startsWith('img:') ? id.slice(4) : null, cameraTargets: [M.el.bg, M.el.layer]
            }) : null;
        } catch (_) { M.fx = null; }
        if (M.fx) M.fx.preload(F.fusion.scenes); else M.plain = true;
        return M.fx;
    }
    function ambience() {
        if (M.ambient) { M.ambient.stop(); M.ambient = null; }
        const fx = engine();
        if (!fx) return;
        M.ambient = root.CombatFX.fusion.ambient(fx, M.layout, M.mode);
        glow();
    }
    function glow() {
        if (M.ambient) M.ambient.set({ ready: ready() && M.phase === 'idle' ? 1 : 0, busy: M.busy ? 1 : 0, filled: M.slots.map(slot => slot && M.phase === 'idle' ? 1 : 0), seated: M.layout.sockets.map((_, i) => seatedAt(i) && M.phase === 'idle' ? 1 : 0) });
    }
    function cue(id, event) {
        const fx = engine();
        if (fx) fx.play([id], { src: center(), dst: center(), cool: 0, event: Object.assign({ mode: M.mode, layout: M.layout }, event) });
    }
    const warm = url => { const fx = engine(); if (fx && url) fx.preload([key(url)]); };

    // ---------- 화면 만들기 ----------
    function build() {
        const el = M.el = {};
        el.bg = h('canvas', { class: 'fz-bg', 'aria-hidden': 'true' });
        el.slots = [0, 1, 2].map(i => h('button', { type: 'button', class: 'fz-slot', onclick: () => tapSlot(i) }, h('img', { class: 'fz-card', alt: '', draggable: 'false' }), h('span', { class: 'fz-tag' })));
        el.guards = [0, 1, 2].map(i => h('button', { type: 'button', class: 'fz-guard', hidden: true, 'aria-label': (i + 1) + '번 카드 보호', onclick: event => { event.stopPropagation(); setGuard(i); } }, icon('shield')));
        el.sockets = Array.from({ length: 6 }, () => h('span', { class: 'fz-socket', hidden: true }, h('img', { alt: '', draggable: 'false' })));
        el.result = h('button', { type: 'button', class: 'fz-result', hidden: true, 'aria-label': '결과 확인', onclick: dismiss }, h('img', { alt: '', draggable: 'false' }));
        el.layer = h('div', { class: 'fz-layer' }, ...el.sockets, ...el.slots, ...el.guards, el.result);
        el.fxhost = h('div', { class: 'fz-fxhost', 'aria-hidden': 'true' });
        el.tabs = ORDER.map(mode => h('button', { type: 'button', role: 'tab', class: 'fz-tab', 'data-mode': mode, onclick: () => { if (!M.busy && M.mode !== mode) (M.deps.onMode ? M.deps.onMode(MODES[mode].page) : enter(mode)); } }, MODES[mode].tab));
        el.gold = h('b');
        el.purse = h('span', { class: 'fz-purse' }, h('img', { src: GOLD, alt: '골드' }), el.gold);
        el.top = h('div', { class: 'fz-top' },
            h('button', { type: 'button', class: 'fz-exit', 'aria-label': '조합 나가기', onclick: () => { if (!M.busy && M.deps.onClose) M.deps.onClose(); } }, icon('back'), h('span', { text: '나가기' })),
            h('div', { class: 'fz-tabs', role: 'tablist', 'aria-label': '조합 종류' }, ...el.tabs),
            h('div', { class: 'fz-side' }, el.purse));
        el.aids = h('div', { class: 'fz-aids', role: 'group', 'aria-label': '보조 카드', hidden: true });
        el.chips = h('div', { class: 'fz-chips', role: 'status', 'aria-live': 'polite' });
        el.go = h('button', { type: 'button', class: 'fz-go', disabled: true, onclick: () => (M.phase === 'result' ? dismiss() : go()) });
        el.hud = h('div', { class: 'fz-hud' }, el.aids, el.chips, el.go);
        el.banner = h('div', { class: 'fz-banner', role: 'status', 'aria-live': 'assertive' });
        el.altar = h('div', { class: 'fz-altar', onpointerdown: event => { if (M.busy && !event.target.closest('.fz-top')) hurry(); } }, el.bg, el.layer, el.fxhost, el.top, el.hud, el.banner);
        el.search = h('input', { class: 'fz-search', type: 'search', placeholder: '이름', autocomplete: 'off', 'aria-label': '카드 이름 검색', oninput: () => { M.search = el.search.value; sift(); } });
        el.only = h('button', { type: 'button', class: 'fz-only', 'aria-pressed': 'true', onclick: () => { M.only = !M.only; sift(); } }, '가능한 카드');
        el.count = h('output', { class: 'fz-count' });
        el.grades = h('div', { class: 'fz-grades', role: 'group', 'aria-label': '등급' });
        el.grid = h('div', { class: 'fz-grid' });
        el.auto = h('button', { type: 'button', class: 'fz-btn', onclick: auto }, '자동 선택');
        el.bulk = h('button', { type: 'button', class: 'fz-btn', onclick: () => { if (!M.busy && M.deps.bulk) M.deps.bulk(); } }, '일괄 조합');
        el.clear = h('button', { type: 'button', class: 'fz-btn', onclick: () => { if (!M.busy) { reset(); render(); } } }, '초기화');
        el.rail = h('aside', { class: 'fz-rail', 'aria-label': '재료 카드' },
            h('div', { class: 'fz-find' }, el.search, el.only, el.count), el.grades, el.grid, h('div', { class: 'fz-foot' }, el.auto, el.bulk, el.clear));
        el.root = h('div', { class: 'fz', role: 'region', 'aria-label': '조합' }, el.altar, el.rail);
        el.root.addEventListener('keydown', event => { if (event.key === 'Escape' && !M.busy && !event.defaultPrevented) { if (M.phase === 'result') dismiss(); else if (M.deps.onClose) M.deps.onClose(); } });
        doc.body.appendChild(el.root);
        doc.body.classList.add('fz-open');
        let queued = 0;
        M.watch = new ResizeObserver(() => { cancelAnimationFrame(queued); queued = requestAnimationFrame(() => { if (M) relayout(); }); });
        M.watch.observe(el.altar);
    }

    // ---------- 그리기 ----------
    function setPhase(phase) { M.phase = phase; M.el.root.dataset.phase = phase; }
    function chip(label, value, tone, image) {
        return h('span', { class: 'fz-chip' + (tone ? ' is-' + tone : '') }, image ? h('img', { src: image, alt: label }) : h('i', { text: label }), h('b', { text: value }));
    }
    function renderHud() {
        const el = M.el, data = M.data, count = M.slots.filter(Boolean).length, chips = [], price = cost();
        if (M.phase !== 'result') {
            chips.push(chip('카드', count + '/3', count === 3 ? 'good' : null));
            if (M.mode === 'combine' && count) {
                const row = (data.meta.table || {})[M.slots.find(Boolean).star];
                if (row) {
                    const rate = Math.min(1, row.rate * (1 + (M.lucky || 0)) + Number(data.meta.petBonus || 0));
                    chips.push(chip('확률', Math.round(rate * 1000) / 10 + '%', M.lucky ? 'good' : null));
                    if (row.guarantee) chips.push(chip('확정', comma(row.count) + '/' + comma(row.guarantee)));
                }
            }
            if (M.mode !== 'combine') chips.push(chip('확률', '100%'));
            if (price != null) chips.push(chip('골드', comma(price), purse() < price ? 'bad' : null, GOLD));
            if (M.mode === 'awaken') { const have = data.materials.filter(item => item.count >= item.required).length; chips.push(chip('보석', have + '/6', have === 6 ? 'good' : 'bad')); }
            if (M.mode === 'berserk' && data.crystal) {
                chips.push(chip('결정', comma(data.crystal.count) + '/' + data.crystal.required, data.crystal.count >= data.crystal.required ? 'good' : 'bad', data.crystal.iconUrl));
                const piece = data.fragment;
                if (piece) {
                    el.piece = chip('조각', comma(piece.count) + '/' + comma(piece.perCrystal), null, piece.iconUrl);
                    chips.push(el.piece);
                    if (piece.recipe) chips.push(h('button', { type: 'button', class: 'fz-btn fz-craft', disabled: M.busy || M.crafting || piece.craftable < 1, onclick: craft }, '결정 제작'));
                }
            }
        }
        el.chips.replaceChildren(...chips);
        const list = M.phase === 'result' ? [] : assists();
        el.aids.hidden = !list.length;
        el.aids.replaceChildren(...list.map(item => {
            const on = item.kind === 'guard' ? M.guard != null : M.lucky != null && Math.abs(M.lucky - item.rate) < 1e-9;
            const image = h('img', { src: item.art, alt: '' });
            image.addEventListener('error', () => { image.hidden = true; });
            return h('button', { type: 'button', class: 'fz-aid' + (on ? ' is-on' : ''), 'aria-pressed': String(on), 'aria-label': item.name + ' ' + item.label, onclick: () => setAssist(item) }, image, h('b', { text: item.label }));
        }));
        el.go.textContent = M.phase === 'result' ? '확인' : MODES[M.mode].go;
        el.go.disabled = M.phase === 'result' ? false : M.busy || !ready();
        const gold = purse();
        el.purse.hidden = gold == null;
        el.gold.textContent = gold == null ? '' : comma(gold);
        el.auto.disabled = el.clear.disabled = el.bulk.disabled = M.busy || M.loading;
        el.bulk.hidden = M.mode !== 'combine';
    }
    function renderSlots() {
        const el = M.el;
        M.slots.forEach((card, i) => {
            const node = el.slots[i], image = node.firstChild;
            if (card) { if (image.getAttribute('src') !== card.imageUrl) image.src = card.imageUrl; } else image.removeAttribute('src');
            node.classList.toggle('is-full', !!card);
            node.lastChild.textContent = M.mode === 'berserk' ? TYPES[i] : '';
            node.setAttribute('aria-label', card ? card.formatted + ' 내리기' : (M.mode === 'berserk' ? TYPES[i] + ' 카드 자리' : (i + 1) + '번 재료 자리'));
            el.guards[i].hidden = !(M.guard != null && card && M.phase === 'idle');
            el.guards[i].classList.toggle('is-on', M.guard === i);
        });
        el.sockets.forEach((node, i) => {
            const url = i < MODES[M.mode].sockets ? socketArt(i) : null, image = node.firstChild;
            if (url) { if (image.getAttribute('src') !== url) image.src = url; } else image.removeAttribute('src');
            node.classList.toggle('is-set', seatedAt(i));
            if (M.mode === 'awaken' && M.data.materials[i]) node.title = M.data.materials[i].name + ' ' + comma(M.data.materials[i].count) + '/' + M.data.materials[i].required;
            else node.removeAttribute('title');
        });
        const result = M.phase === 'result' ? M.result : null;
        el.result.hidden = !result || !result.card;
        if (result && result.card && result.card.imageUrl) el.result.firstChild.src = result.card.imageUrl;
        el.banner.className = 'fz-banner' + (result && !result.ok ? ' is-fail' : '');
        el.banner.replaceChildren(...(result ? [h('b', { text: result.head }), result.card ? h('span', { text: result.card.formatted || result.card.name || '' }) : null, result.note ? h('i', { text: result.note }) : null].filter(Boolean) : []));
    }
    // 목록의 타일을 새로 만든다(자료가 바뀌었을 때만). 고른 상태와 걸러내기는 sift가 클래스만 바꾼다.
    function buildGrid() {
        const el = M.el, cards = M.data.cards;
        M.tiles = new Map();
        el.grid.replaceChildren(...cards.map(card => {
            const tile = h('button', { type: 'button', class: 'fz-tile', onclick: () => pick(card) },
                h('img', { src: card.imageUrl, alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' }), h('span', { text: card.formatted || card.name || '' }),
                card.locked ? h('i', { class: 'fz-lock', title: '잠금' }, icon('lock')) : null, h('i', { class: 'fz-pick' }, icon('check')));
            M.tiles.set(card.number, tile);
            return tile;
        }));
        if (!cards.length) el.grid.append(h('p', { class: 'fz-empty', text: M.error || (M.loading ? '' : '카드 없음') }));
        const grades = [...new Map(cards.map(card => [card.star, card.starText])).entries()].sort((a, b) => b[0] - a[0]);
        if (M.grade != null && !grades.some(([star]) => star === M.grade)) M.grade = null;
        el.grades.replaceChildren(...(grades.length > 1 ? [[null, '전체'], ...grades] : []).map(([star, label]) =>
            h('button', { type: 'button', class: 'fz-grade', 'data-star': star == null ? '' : star, onclick: () => { M.grade = star; sift(); } }, String(label))));
        sift();
    }
    function sift() {
        const el = M.el, query = M.search.trim().toLowerCase();
        let shown = 0;
        M.data.cards.forEach(card => {
            const tile = M.tiles.get(card.number), on = chosen(card), off = !on && !eligible(card);
            tile.classList.toggle('is-on', on); tile.classList.toggle('is-off', off);
            tile.setAttribute('aria-pressed', String(on));
            tile.hidden = !on && (query && !String(card.formatted || card.name || '').toLowerCase().includes(query) || M.grade != null && card.star !== M.grade || M.only && off);
            if (!tile.hidden) shown++;
        });
        el.only.setAttribute('aria-pressed', String(M.only));
        el.count.textContent = String(shown);
        el.grades.querySelectorAll('.fz-grade').forEach(node => node.setAttribute('aria-pressed', String(node.dataset.star === (M.grade == null ? '' : String(M.grade)))));
    }
    function render() { renderSlots(); renderHud(); if (M.tiles) sift(); glow(); }

    // ---------- 고르기 ----------
    function reset() { M.slots = [null, null, null]; M.lucky = M.guard = null; M.requestId = null; }
    function dismiss() { if (!M.busy && M.phase === 'result') { M.result = null; setPhase('idle'); render(); } }
    function lower(i) {
        if (!M.slots[i]) return;
        M.slots[i] = null; M.lucky = M.guard = null; M.requestId = null;
        cue('fusion:lift', { slot: M.layout.slots[i] });
    }
    function tapSlot(i) {
        if (M.busy) return;
        if (M.phase === 'result') { dismiss(); return; }
        if (M.slots[i]) { lower(i); render(); }
    }
    function pick(card) {
        if (M.busy || M.loading) return;
        if (M.phase === 'result') { M.result = null; setPhase('idle'); }
        const at = M.slots.findIndex(slot => slot && slot.number === card.number);
        if (at >= 0) lower(at);
        else if (eligible(card)) {
            const i = M.mode === 'berserk' ? TYPES.indexOf(card.type) : M.slots.findIndex(slot => !slot);
            if (i < 0) return;
            M.slots[i] = card; M.requestId = null;
            warm(card.imageUrl);
            cue('fusion:place', { slot: M.layout.slots[i] });
        }
        render();
    }
    function setAssist(item) {
        if (M.busy) return;
        if (item.kind === 'guard') { M.guard = M.guard == null ? 0 : null; M.lucky = null; }
        else { M.lucky = M.lucky != null && Math.abs(M.lucky - item.rate) < 1e-9 ? null : item.rate; M.guard = null; }
        if (M.guard != null || M.lucky != null) cue('fusion:assist', { slot: M.layout.slots[M.guard == null ? 1 : M.guard], protect: M.guard != null });
        render();
    }
    function setGuard(i) {
        if (M.busy || M.guard == null || M.guard === i) return;
        M.guard = i;
        cue('fusion:assist', { slot: M.layout.slots[i], protect: true });
        render();
    }
    function deal(cards) {
        if (M.phase === 'result') { M.result = null; setPhase('idle'); }
        reset();
        cards.forEach((card, i) => { M.slots[M.mode === 'berserk' ? TYPES.indexOf(card.type) : i] = card; warm(card.imageUrl); });
        cue('fusion:deal', { slots: M.layout.slots.filter((_, i) => M.slots[i]) });
        render();
    }
    // 자동 선택: 카드조합은 서버가 고르고, 나머지는 완성할 수 있는 묶음을 차례로 돈다.
    async function auto() {
        if (M.busy || M.loading) return;
        if (M.mode === 'combine') {
            const anchor = M.slots.find(Boolean);
            const sets = [...M.groups.values()].filter(complete).sort((a, b) => a[0].star - b[0].star);
            const want = M.grade != null ? sets.find(list => list[0].star === M.grade) : anchor ? sets.find(list => list[0].star === anchor.star) : sets[0];
            if (!want) { M.deps.alert('조합할 수 있는 카드가 없습니다.'); return; }
            const token = M.token;
            M.loading = true; renderHud();
            try {
                const data = await M.deps.postApi('/api/combine/auto-select', { star: gradeArg(want[0].star) });
                if (!M || token !== M.token) return;
                M.loading = false;
                M.data.cards = data.cards || []; regroup(); buildGrid();
                deal((data.numbers || []).map(number => M.data.cards.find(card => card.number === number)).filter(Boolean));
            } catch (error) { if (M && token === M.token) { M.loading = false; render(); M.deps.alert(error.message); } }
            return;
        }
        const query = M.search.trim().toLowerCase();
        const sets = [...M.groups.values()].filter(list => complete(list) && (M.grade == null || list[0].star === M.grade) && (!query || String(list[0].formatted || '').toLowerCase().includes(query)));
        if (!sets.length) { M.deps.alert('조합할 수 있는 카드가 없습니다.'); return; }
        const list = sets[M.turn++ % sets.length];
        deal(M.mode === 'berserk' ? TYPES.map(type => list.find(card => card.type === type)) : list.slice(0, 3));
    }

    // ---------- 자료 ----------
    const blank = () => ({ cards: [], meta: { table: {}, protect: {}, lucky: [] }, materials: [], gold: 0, crystal: null, fragment: null, revision: 0 });
    function absorb(data) {
        const next = M.data;
        if (Array.isArray(data.cards)) next.cards = data.cards;
        if (data.meta) next.meta = data.meta;
        if (Array.isArray(data.materials)) next.materials = data.materials;
        if (data.gold != null) next.gold = data.gold;
        if (data.crystal) next.crystal = data.crystal;
        if (data.fragment) next.fragment = data.fragment;
        if (data.revision != null) next.revision = data.revision;
        regroup();
    }
    async function load(keep) {
        const token = ++M.token, mode = M.mode;
        M.loading = true; M.error = '';
        renderHud();
        try {
            const data = await M.deps.api(MODES[mode].url);
            if (!M || token !== M.token) return;
            M.loading = false;
            absorb(data);
            // 다시 읽은 뒤에도 같은 카드가 그대로 있으면 올려 둔 것을 지킨다(결정 제작 뒤).
            if (keep) M.slots = M.slots.map(card => card && M.data.cards.find(next => next.number === card.number && next.id === card.id && next.star === card.star && next.type === card.type) || null);
            else reset();
            if (!M.slots.every(Boolean)) M.lucky = M.guard = null;
            buildGrid(); render();
            if (!keep && M.layout.sockets.some((_, i) => seatedAt(i))) cue('fusion:seat', { sockets: staged().sockets.filter(socket => socket.url) });
        } catch (error) {
            if (!M || token !== M.token) return;
            M.loading = false; M.error = error.message;
            M.data = blank(); regroup(); reset(); buildGrid(); render();
        }
    }
    function enter(mode) {
        const el = M.el, cfg = MODES[mode];
        M.mode = mode; M.data = blank(); M.result = null; M.grade = null; M.turn = 0; M.tiles = null;
        reset(); regroup(); setPhase('idle');
        el.root.dataset.mode = mode;
        el.tabs.forEach(tab => { const on = tab.dataset.mode === mode; tab.setAttribute('aria-selected', String(on)); tab.tabIndex = on ? 0 : -1; });
        if (!M.images[cfg.bg]) {
            const image = M.images[cfg.bg] = new Image();
            image.decoding = 'async';
            image.onload = () => { if (M && M.mode === mode && M.layout && !M.busy) paint(); };
            image.src = art(cfg.bg);
        }
        relayout(); buildGrid(); render();
        load(false);
    }

    // ---------- 결정 제작 ----------
    async function craft() {
        const piece = M.data.fragment;
        if (M.busy || M.crafting || !piece || !piece.recipe || piece.craftable < 1) return;
        const token = M.token, L = M.layout, box = M.el.altar.getBoundingClientRect(), from = M.el.piece ? M.el.piece.getBoundingClientRect() : null;
        const seat = L.sockets[Math.min(M.data.crystal.count, L.sockets.length - 1)];
        M.crafting = true; renderHud();
        try {
            await M.deps.postApi('/api/inventory/craft', { name: piece.recipe, times: 1 });
            if (!M || token !== M.token) return;
            if (from && seat) cue('fusion:craft', { from: { x: from.left + from.width / 2 - box.left, y: from.top + from.height / 2 - box.top }, to: seat });
            M.crafting = false;
            await load(true);
        } catch (error) { if (M && token === M.token) { M.crafting = false; renderHud(); M.deps.alert(error.message); } }
    }

    // ---------- 조합 ----------
    // 기다림. 서버 답이 온 뒤로는 무대를 누르면 남은 연출을 건너뛴다.
    function pause(ms) {
        if (!M || M.rushed || ms <= 0) return Promise.resolve();
        return new Promise(resolve => { const done = () => { clearTimeout(timer); if (M && M.hurry === done) M.hurry = null; resolve(); }; const timer = setTimeout(done, ms); M.hurry = done; });
    }
    function hurry() { if (M.answered) { M.rushed = true; if (M.hurry) M.hurry(); } }
    function outcome(mode, data) {
        const card = data.resultCard || null;
        if (mode !== 'combine') return { card, ok: true, head: MODES[mode].done };
        const text = typeof data.message === 'string' ? data.message : '', omega = text.startsWith('🌟 오메가'), ok = !!data.success || omega;
        const kept = text.includes('재료 카드 1장을 보존');
        return { card, ok, kept, head: omega ? '𝛀 조합' : text.includes('확정') ? '확정 성공' : ok ? '조합 성공' : '등급 상승 실패', note: kept ? '보호 발동' : '' };
    }
    async function go() {
        if (M.busy || M.phase !== 'idle' || !ready()) return;
        const mode = M.mode, cfg = MODES[mode], token = M.token, numbers = M.slots.map(card => card.number), el = M.el;
        const body = mode === 'combine' ? Object.assign({ numbers, version: M.slots[0].version }, M.guard != null ? { protectIndex: M.guard } : M.lucky != null ? { luckyRate: M.lucky } : null)
            : mode === 'job' ? { numbers } : { numbers, revision: M.data.revision, requestId: M.requestId || (M.requestId = root.crypto.randomUUID()) };
        const alive = () => M && token === M.token;
        const fx = still() ? null : engine(), F = root.CombatFX, L = staged(), at = center(), began = performance.now();
        M.busy = true; M.answered = M.rushed = false; M.hurry = null;
        setPhase('busy'); renderHud(); glow();
        let forge = null, lit = 0;
        if (fx) {
            const id = F.fusion.forge(mode), images = L.slots.concat(L.sockets).map(spot => key(spot.url)).filter(Boolean);
            forge = fx.persist(id, { images, src: at, dst: at, event: { layout: L, mode, protect: M.guard, lucky: M.lucky } }, S => {
                lit = performance.now();
                el.root.classList.add('is-forging');   // 재료를 엔진이 같은 자리에 그리기 시작했으니 화면의 카드와 보석을 가린다
                F.resolve(id).run(S);
            });
        }
        const settle = () => { if (forge) forge.stop(); el.root.classList.remove('is-forging'); M.busy = false; M.answered = M.rushed = false; M.hurry = null; if (M.stale) relayout(); };
        let data;
        try { data = await M.deps.postApi(cfg.post, body); }
        catch (error) {
            if (!alive()) return;
            settle(); setPhase('idle'); render();
            M.deps.alert(error.message);
            return;
        }
        if (!alive()) return;
        M.answered = true;
        const result = outcome(mode, data), url = result.card && result.card.imageUrl;
        if (url) el.result.firstChild.src = url;
        if (forge) await pause((lit || began) + F.resolve(F.fusion.forge(mode)).impact * 1000 - performance.now());
        if (!alive()) return;
        let reveal = null;
        if (fx && url && !M.rushed) {
            const id = result.ok ? F.fusion.reveal(mode) : 'fusion:fail', scene = F.resolve(id), next = Object.assign({}, L, { result: Object.assign({}, L.result, { url }) });
            let shown = 0;
            reveal = fx.persist(id, { images: [key(url)], src: at, dst: at, event: { layout: next, mode, kept: result.kept } }, S => { shown = performance.now(); if (forge) forge.stop(); scene.run(S); });
            // 결과 그림이 오기를 기다린다. 그동안은 알이 뛴다.
            for (const limit = performance.now() + 2500; !shown && performance.now() < limit && !M.rushed;) { await pause(50); if (!alive()) return; }
            if (shown) await pause(shown + scene.dur * 1000 - performance.now());
            if (!alive()) return;
        }
        absorb(data);
        reset();
        M.result = result;
        settle(); setPhase('result');
        buildGrid(); render();
        if (reveal) requestAnimationFrame(() => reveal.stop());   // 화면의 카드가 먼저 보이고 나서 엔진의 카드를 거둔다
        if (data.profile && M.deps.onProfile) M.deps.onProfile(data.profile);
    }

    function mount(options) {
        const mode = MODES[options && options.mode] ? options.mode : 'combine';
        if (M) { M.deps = options; if (M.mode !== mode && !M.busy) enter(mode); return; }
        M = { deps: options, mode: null, data: blank(), groups: new Map(), slots: [null, null, null], lucky: null, guard: null, result: null, phase: 'idle', busy: false, loading: false, crafting: false,
            search: '', only: true, grade: null, turn: 0, requestId: null, token: 0, images: {}, layout: null, fx: null, ambient: null, tiles: null, error: '' };
        build();
        enter(mode);
    }
    function unmount() {
        if (!M) return;
        const old = M;
        M = null;
        if (old.hurry) old.hurry();
        old.watch.disconnect();
        if (old.ambient) old.ambient.stop();
        if (old.fx) old.fx.destroy();
        old.el.root.remove();
        doc.body.classList.remove('fz-open');
    }
    root.FusionStageUI = {
        mount, unmount, MODES,
        reload() { return M && !M.busy ? load(false) : Promise.resolve(); },
        get busy() { return !!(M && M.busy); },
        get mounted() { return !!M; }
    };
})(typeof window != 'undefined' ? window : globalThis);
