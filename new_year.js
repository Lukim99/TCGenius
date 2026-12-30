'use strict';

const { eventTicketName } = require('./midnight_post');
const { readdirSync } = require('node:fs');
const { join } = require('node:path');
const walkSheets = new Set(readdirSync(join(__dirname, 'public/assets/new-year/walk')));
const midnight = Date.parse('2027-01-01T00:00:00+09:00');
const open = midnight - 30 * 60000;
const end = midnight + 86400000;
const windowMs = 60000;
const movement = import('./public/new-year-walk.mjs');

function homeLink() {
    if (Date.now() >= end) return '';
    return `<link rel="stylesheet" href="/static/new-year-link.css">
    <a class="new-year-link" href="/new-year">
      <img src="/static/assets/new-year/sunrise-seal.svg" alt="" width="120" height="112">
      <span>신년</span>
      <svg width="64" height="28" viewBox="0 0 64 28" fill="currentColor" aria-hidden="true">
        <path d="M0 14 36 12.800 43 11 46 1 49.500 11 64 14 49.500 17 46 27 43 17 36 15.200Z"/><path d="M14 9.500 34 8.800v.8ZM14 18.500l20 .7v-.8Z" opacity=".6"/>
      </svg>
    </a>`;
}

function page(locked, now, claimed = false) {
    const back = `<a id="exit" href="/" aria-label="메인으로"><svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 6C12 11.500 9 14.700 3 16c6 1.300 9 4.500 11 10M4 16h20M30 8c-1 4.500-3 6.800-6 8 3 1.200 5 3.500 6 8"/></svg></a>`;
    return `<!doctype html><html lang="ko"><head><meta charset="utf-8">
    <title>신년 · RPGenius</title>
    <link rel="icon" href="/static/assets/new-year/sun.svg">
    <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,interactive-widget=resizes-content">
    <link rel="stylesheet" href="/static/game-font.css">
    <link rel="stylesheet" href="/static/new-year.css"></head>
    <body data-now="${now}" data-open="${open}" data-midnight="${midnight}" data-end="${end}" data-window="${windowMs}" data-claimed="${claimed}">
    ${back}
    ${locked ? `<main id="locked"><img src="/static/assets/new-year/gate.svg" alt=""><h1>12.31 23:30 OPEN</h1></main>` : `
    <main id="world">
      <canvas id="sky"></canvas><canvas id="water"></canvas>
      <div id="pier"></div><canvas id="stage" aria-label="신년 바다. 바닥을 누르거나 방향키로 이동"></canvas>
      <div id="chairs"></div>
    </main>
    <div id="status">
      <svg viewBox="0 0 28 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
        <circle cx="11" cy="7" r="4"/><path d="M2 21v-2a9 7 0 0 1 18 0v2M18 3a4 4 0 1 1 0 8m3 2q5 1 5 8"/>
      </svg><span id="online">–</span><time id="clock"></time>
    </div>
    <section id="chat" aria-label="바다 채팅">
      <header>
        <span><svg viewBox="0 0 24 20" aria-hidden="true"><path d="M4 2h14l3 3v7l-3 3h-7l-5 4v-4H4l-3-3V5Z"/><path fill="currentColor" stroke="none" d="m11 4 1.4 3.2L17 8.5l-4.6 1.2L11 13l-1.4-3.3L5 8.5l4.6-1.3Z"/></svg>일반</span>
        <button type="button" aria-label="최근 채팅으로" hidden><svg viewBox="0 0 16 16"><path d="M3 3h10L8 9ZM3 11h10v2H3Z"/></svg></button>
        <button type="button" aria-label="채팅 펼치기" aria-expanded="false" aria-controls="messages"><svg viewBox="0 0 16 16"><path d="m3 11 5-6 5 6Z"/></svg></button>
      </header>
      <div id="messages" role="log"></div>
      <form autocomplete="off">
        <input aria-label="채팅" placeholder="Enter로 대화" maxlength="100" enterkeyhint="send">
        <button aria-label="전송"><svg viewBox="0 0 16 16"><path d="M13 3v6H3m3.500-3.500L3 9l3.500 3.500"/></svg></button>
      </form>
    </section>
    <button id="sit" disabled><svg viewBox="0 0 26 26"><path d="M5 14V5Q5 3 7 3h12q2 0 2 2v9M4 14h18v4H4zM6 18v5m14-5v5M5 9h16"/></svg><span>앉기</span></button>
    <button id="pray" hidden><img src="/static/assets/new-year/star.svg" alt="">기도하기<time></time></button>
    <div id="notice" role="status"></div>
    <dialog id="reward" aria-labelledby="reward-title">
      <img class="crest" src="/static/assets/new-year/sunrise-seal.svg" alt="">
      <h2 id="reward-title">신년의 축복</h2>
      <div id="gifts"></div>
      <form method="dialog"><button>확인</button></form>
    </dialog>`}
    <script type="module" src="/static/new-year.js"></script></body></html>`;
}

function appearance(card, name, sprite) {
    const look = name + '__' + (card.skinKey || card.skin || card.type);
    const sheet = walkSheets.has(look + '.webp') ? look : name;
    // 기존 4×2 파일의 하루 캐시를 8×4로 잘라 그리지 않도록 주소를 구분한다.
    const walk = '/static/assets/new-year/walk/' + encodeURIComponent(sheet) + '.webp?v=32';
    // 필드용 고급 산타는 얼굴만 있어 신년 화면에서 별도로 그린 전신을 쓴다.
    const image = look === '딜러장__고급 산타'
        ? '/static/assets/new-year/santa.webp'
        : sprite({ ...card, name });
    const seated = '/static/assets/new-year/seated/' + encodeURIComponent(sheet) + '.webp';
    return { image, walk, seated };
}

function register(server, { rpg, requireUser, serializeItemUse, getItemIconUrl, getCardImageUrl, sprite, cards, assetsReady }) {
    const room = new Map();
    let serial = 0;
    const locked = (req, now) => now < open && !req.characterSession?.admin;
    function write(res, frame) {
        if (res.destroyed || res.writableEnded) return;
        if (res.writableNeedDrain) return res.destroy();
        res.write(frame);
    }
    const send = (res, data) => write(res, 'data: ' + JSON.stringify(data) + '\n\n');
    function broadcast(data) {
        const frame = 'data: ' + JSON.stringify(data) + '\n\n';
        for (const player of room.values()) {
            for (const res of player.clients) write(res, frame);
        }
    }

    server.get('/new-year', async (req, res) => {
        const now = Date.now();
        res.set('Cache-Control', 'no-store');
        if (!req.characterSession || now >= end) return res.redirect('/');
        if (locked(req, now)) return res.type('html').send(page(true, now));
        const user = await rpg.getUserByPrimaryId(req.characterSession.characterId);
        if (req.dispatching || !user?.main_card || user.need_character_card_select) return res.redirect('/characters');
        res.type('html').send(page(false, now, !!user.newYear2027));
    });

    function checkGate(req, res, next) {
        const now = req.prayedAt ?? Date.now();
        if (now >= end) return res.status(410).json({ error: '신년 행사가 끝났습니다.' });
        if (locked(req, now)) return res.status(403).json({ error: '12.31 23:30 OPEN' });
        next();
    }

    server.get('/api/new-year/stream', requireUser, checkGate, async (req, res) => {
        await assetsReady;
        const { seats, seatY, position } = await movement;
        const session = req.session;
        const user = await rpg.getUserByPrimaryId(session.characterId);
        if (req.dispatching || !user?.accountId || user.accountId !== session.accountId || !user.main_card || user.need_character_card_select) {
            return res.status(403).json({ error: '캐릭터를 먼저 선택해주세요.' });
        }
        const now = Date.now();
        if (res.destroyed || now >= end) return res.end();
        let player = room.get(user.id);
        if (!player) {
            const card = user.main_card;
            const name = cards()[card.id]?.name;
            const { image, walk, seated } = appearance({ ...card, skinKey: rpg.getCardFashion(card)?.key }, name, sprite);
            const occupied = Array.from(room.values(), p => position(p.state, now));
            const x = [600, 455, 745, 280, 920, 120, 1080].find(place =>
                occupied.every(other => Math.abs(place - other.x) > 115)) ?? 100 + Math.round(Math.random() * 1000);
            const y = room.size ? 85 + Math.round(Math.random() * 65) : 110;
            player = { clients: new Set(), state: { id: ++serial, name: user.name, image, walk, seated, character: name,
                x, y, toX: x, toY: y, at: now, until: now, facing: 1, seat: null } };
            room.set(user.id, player);
            broadcast({ join: player.state });
        }
        res.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' });
        player.clients.add(res);
        send(res, { now, me: player.state.id, seats, seatY, claimed: !!user.newYear2027,
            players: Array.from(room.values(), p => p.state) });

        const timer = setInterval(() => {
            const account = rpg.getCharacterStore().accountFor(user);
            const time = Date.now();
            if (time >= end || time >= session.exp || account?.activeCharacterId !== user.id ||
                account.selectionRevision !== Number(session.selectionRevision || 0) || time < open && !account.isAdmin) {
                send(res, { exit: true });
                return res.end();
            }
            send(res, { now: time, claimed: !!account.newYear2027 });
        }, 10000);
        res.once('close', () => {
            clearInterval(timer);
            player.clients.delete(res);
            if (!player.clients.size) {
                room.delete(user.id);
                broadcast({ leave: player.state.id });
            }
        });
    });

    server.post('/api/new-year/action', requireUser, checkGate, async (req, res) => {
        const { seats, route } = await movement;
        const player = room.get(req.session.characterId);
        if (!player) return res.status(409).json({ error: '바다에 다시 입장해주세요.' });
        const p = player.state, now = Date.now();
        const { action, x, y, seat, text } = req.body || {};
        if (action === 'chat') {
            const line = typeof text === 'string' && text.replace(/\s+/g, ' ').trim();
            if (!line || line.length > 100) return res.status(400).json({ error: '100자 이내로 입력해주세요.' });
            if (now - player.lastChat < 700) return res.status(429).json({ error: '잠시 후 전송해주세요.' });
            player.lastChat = now;
            broadcast({ chat: { id: p.id, text: line } });
        } else {
            if (action !== 'stop' && !(action === 'move' && Number.isFinite(x) && Number.isFinite(y)) &&
                !(action === 'sit' && Number.isInteger(seat) && seats[seat] != null)) return res.sendStatus(400);
            // 키를 놓은 뒤 뒤늦게 도착한 이동 명령이 다시 출발시키지 않도록 한다.
            const { control, seq } = req.body;
            if (control != null || seq != null) {
                if (typeof control !== 'string' || control.length > 36 || !Number.isSafeInteger(seq)) return res.sendStatus(400);
                if (player.control === control && seq <= player.seq) return res.json({ ok: true });
                player.control = control;
                player.seq = seq;
            }
            if (action === 'sit' && Array.from(room.values()).some(other => other !== player && other.state.seat === seat)) {
                return res.status(409).json({ error: '이미 다른 사람이 앉아 있습니다.', move: p });
            }
            Object.assign(p, route(p, { action, x, y, seat }, now));
            broadcast({ move: p, control, seq });
        }
        res.json({ ok: true });
    });

    server.post('/api/new-year/pray', (req, res, next) => {
        // 계정 작업 대기 시간과 관계없이 서버에 도착한 시각으로 판정한다.
        req.prayedAt = Date.now();
        next();
    }, requireUser, checkGate, serializeItemUse(async (req, res) => {
        const { position } = await movement;
        const now = req.prayedAt;
        if (now < midnight || (now - midnight) % 3600000 >= windowMs) {
            return res.status(409).json({ error: '기도 시간이 아닙니다.' });
        }
        try {
            const user = await rpg.getUserByPrimaryId(req.session.characterId);
            if (!user?.accountId || user.accountId !== req.session.accountId || !user.main_card || user.need_character_card_select) {
                return res.status(403).json({ error: '계정의 캐릭터로 접속해주세요.' });
            }
            if (user.newYear2027) return res.status(409).json({ claimed: true, error: '이미 받은 신년 보상입니다.' });
            if (rpg.getRemainingCardInventorySpace(user) < 2) {
                return res.status(409).json({ error: '카드 인벤토리에 두 칸을 비워주세요.' });
            }
            const items = rpg.getDataCache('Item', []);
            const gifts = [['장비 전송기', 1], ['고급 장비 보호권', 1], [eventTicketName, 1], ['거래권', 10]].map(([name, count]) => {
                const id = items.findIndex(it => it?.name === name);
                if (id < 0) throw Error('미등록 아이템 ' + name);
                if (name === eventTicketName && !items[id].no_trade) throw Error('선택권 거래 설정 오류');
                return { id, name, count, icon: getItemIconUrl(items[id]) };
            });
            const roster = cards();
            const received = [[9, '일반'], [8, '각성']].map(([display_star, card_type]) =>
                rpg.buildCharacterCardReward({ display_star, card_type }));
            const rewards = received.map(card => ({
                name: (card.star + 1) + '성 ' + card.type + ' 카드', character: roster[card.id].name,
                icon: getCardImageUrl(card, user, false, roster[card.id]), count: 1
            })).concat(gifts);
            user.inventory.card.push(...received);
            for (const gift of gifts) rpg.grantItemReward(user, gift.id, gift.count);
            user.newYear2027 = { at: now, characterId: user.id };
            await rpg.commitProtectedUserChange(user, ['newYear2027', 'inventory']);
            const player = room.get(user.id);
            if (player) {
                for (const client of player.clients) send(client, { claimed: true });
                const at = Date.now();
                broadcast({ lantern: { at, x: position(player.state, at).x } });
            }
            res.json({ rewards });
        } catch (error) {
            console.error('[new-year]', error.message);
            res.status(503).json({ error: '수령 내역을 확인하지 못했습니다. 다시 확인해주세요.' });
        }
    }));
}

module.exports = { register, homeLink, appearance };
