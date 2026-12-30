'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { appearance } = require('../new_year');
const lab = require('../scripts/paradise-lab/sandbox');
const { eventTicketName } = require('../midnight_post');
const { rpg } = lab;
const start = Date.parse('2027-01-01T00:00:00+09:00');
const gifts = ['장비 전송기', '고급 장비 보호권', eventTicketName, '거래권'];
const user = () => rpg.getUserByPrimaryId(lab.account.id);
let base, cookie, items;
function request(path, data, session = cookie) {
    return fetch(base + path, { method: data ? 'POST' : 'GET', redirect: 'manual',
        headers: { Cookie: session, 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
}
async function login() {
    const res = await request('/api/login', { name: lab.account.name }, '');
    cookie = res.headers.get('set-cookie').split(';')[0];
}
const pray = () => request('/api/new-year/pray', {});

before(async () => {
    base = 'http://127.0.0.1:' + await lab.start();
    items = rpg.getDataCache('Item');
    for (const name of gifts) {
        if (!items.some(i => i?.name === name)) items.push({ name, type: name === eventTicketName ? '사용' : '티켓', no_trade: true });
        items.find(i => i?.name === name).accountScope = 'account';
    }
    const login = await request('/api/login', { name: lab.account.name, code: 'LAB' }, '');
    assert.equal(login.status, 200);
});
after(() => lab.close());

test('보행은 능력치 아바타와 무관하게 현재 착용 외형을 따르고 모든 전신은 32프레임이다', () => {
    const dir = path.join(__dirname, '../public/assets/new-year/walk');
    const sheets = fs.readdirSync(dir).filter(file => file.endsWith('.webp'));
    const sprite = card => card.name;
    const counts = { 기본: 0, 전직: 0, 각성: 0, 광폭: 0, 아바타: 0 };
    for (const file of sheets) {
        const [name, key] = path.basename(file, '.webp').split('__');
        const type = !key ? '기본' : ['전직', '각성', '광폭'].includes(key) ? key : '아바타';
        counts[type]++;
        const card = type === '아바타' ? { type: '전직', skin: key } : { type: key || '일반', statSkin: '수영장 파티' };
        const { walk, seated } = appearance(card, name, sprite);
        assert.equal(decodeURIComponent(seated), '/static/assets/new-year/seated/' + file);
        const back = fs.readFileSync(path.join(dir, '../seated', file));
        assert.equal(back.toString('ascii', 8, 16), 'WEBPVP8X', file);
        assert.equal(back.readUIntLE(24, 3) + 1, 256, file);
        assert.equal(back.readUIntLE(27, 3) + 1, 352, file);
        assert.equal(decodeURIComponent(walk), '/static/assets/new-year/walk/' + file + '?v=walk2');
        const data = fs.readFileSync(path.join(dir, file));
        assert.equal(data.toString('ascii', 8, 16), 'WEBPVP8X', file);
        assert.equal(data.readUIntLE(24, 3) + 1, 8 * 192, file);
        assert.equal(data.readUIntLE(27, 3) + 1, 4 * 256, file);
    }
    assert.deepEqual(counts, { 기본: 18, 전직: 18, 각성: 4, 광폭: 18, 아바타: 80 });
    const santa = appearance({ skin: '고급 산타' }, '딜러장', sprite);
    assert.equal(santa.image, '/static/assets/new-year/santa.webp');
    assert.ok(fs.existsSync(path.join(dir, '../santa.webp')));
});

test('걸음은 누적 이동 거리로 결정되며 같은 원화가 보일 때는 발이 바닥에 고정된다', async () => {
    const { advanceWalk } = await import('../public/new-year-walk.mjs');
    const start = { x: 100, y: 110, px: 100, py: 110, toX: 600, toY: 110, at: 0, until: 2000, facing: 1 };
    const p = { ...start };
    const frames = new Set();
    for (let ms = 0; ms < 800; ms += 25) {
        advanceWalk(p, ms, 1, 1, 238);
        frames.add(p.step);
        const foot = p.px - p.remainderX;
        advanceWalk(p, ms + 5, 1, 1, 238);
        assert.ok(Math.abs(foot - (p.px - p.remainderX)) < .001);
    }
    assert.equal(frames.size, 32);
    const late = { ...start };
    advanceWalk(late, 780, 1, 1, 238);
    assert.equal(late.step, p.step);
    assert.ok(Math.abs(late.remainderX - p.remainderX) < .001);
    Object.assign(p, { x: p.px, toX: 90, at: 780, until: 1510, facing: -1, seat: 0 });
    advanceWalk(p, 785, 1, 1, 238);
    assert.equal(p.heading, -1);
    assert.ok(p.remainderX < 0);
    advanceWalk(p, 1510, 1, 1, 238);
    assert.equal(p.step, null);
    assert.equal(p.sitting, true);
});

test('모바일 추적 중에는 프레임이 바뀌어도 몸의 중심을 카메라와 같은 좌표에 둔다', async () => {
    const { advanceWalk, route } = await import('../public/new-year-walk.mjs');
    const sx = 390 * 1.78 / 1200;
    const start = { toX: 600, toY: 110, until: 0 };
    const p = { ...route(start, { action: 'move', x: 60, y: 110 }, 0), px: 600, py: 110 };
    const steps = new Set();
    for (let ms = 0; ms < 1500; ms += 16) {
        advanceWalk(p, ms, sx, 844 * .00131, 159, true);
        const camera = p.px * sx - 195;
        assert.equal(p.px * sx - p.remainderX - camera, 195);
        assert.equal(p.remainderY, 0);
        steps.add(p.step);
    }
    assert.equal(steps.size, 32);
});

test('의자 정면·옆면·모서리에 닿으면 진행선 위에서 멈추며, 다시 누르거나 빠져나올 때 밀리지 않는다', async () => {
    const { position, route, seats, seatY } = await import('../public/new-year-walk.mjs');
    const standing = (x, y) => ({ x, y, toX: x, toY: y, at: 0, until: 0, facing: 1, seat: null });
    const move = (x, y) => ({ action: 'move', x, y });
    const front = seatY + 18;
    for (const [seat, x] of seats.entries()) {
        for (const sign of [-1, 1]) {
            const side = x + sign * 64;
            const from = standing(x + sign * 80, 20);
            const hit = route(from, move(x - sign * 100, 20), 0);
            assert.deepEqual(position(hit, hit.until), { x: side, y: 20 });
            const press = route(hit, move(x, 40), hit.until);
            assert.equal(press.until, hit.until);
            assert.deepEqual(position(press, press.until), { x: side, y: 20 });
            const away = route(press, move(from.x, 20), press.until);
            assert.deepEqual(position(away, away.until), { x: from.x, y: 20 });

            const corner = route(standing(x + sign * 80, front + 16), move(x + sign * 40, front - 24), 0);
            assert.deepEqual(position(corner, corner.until), { x: x + sign * 56, y: front - 8 });
            assert.deepEqual(corner.turns, []);
            const glance = route(standing(side, front - 16), move(x, front + 48), 0);
            assert.equal(glance.toX, x);
            assert.equal(glance.toY, front + 48);
        }
        const click = route(standing(x, 160), move(x, 15), 0);
        assert.deepEqual(position(click, click.until), { x, y: front });
        assert.equal(click.seat, null);
        for (const start of [standing(60, 15), standing(1140, 15), standing(x, 144)]) {
            const sit = route(start, { action: 'sit', seat }, 0);
            assert.deepEqual(position(sit, sit.until), { x, y: front });
            assert.equal(sit.seat, seat);
            for (let t = 0; t < sit.until; t += 10) {
                const p = position(sit, t);
                assert.ok(seats.every(cx => p.y >= front || Math.abs(cx - p.x) >= 64 ||
                    Math.abs(cx - p.x) + front - p.y >= 48 - 1e-6));
            }
            const stand = route(sit, { action: 'stop' }, sit.until);
            assert.equal(stand.seat, null);
            assert.ok(stand.toY > front);
        }
    }
    assert.equal(route(standing(60, 15), move(1140, 15), 0).toX, seats[0] - 64);
    const across = route(standing(60, front), move(1140, front), 0);
    assert.equal(position(across, 1000).x, 215);
    const stopped = route(across, { action: 'stop' }, 600);
    assert.deepEqual(position(stopped, 1500), position(across, 600));
});

test('23:30 전에는 관리자만 미리 입장할 수 있고 관리자도 자정 전 보상은 없다', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: start - 1800001 });
    await login();
    assert.equal((await request('/api/new-year/stream', undefined, '')).status, 401);
    assert.equal((await request('/api/new-year/pray', {}, '')).status, 401);
    assert.equal((await request('/new-year', undefined, '')).headers.get('location'), '/');
    const locked = await (await request('/new-year')).text();
    assert.match(locked, /12\.31 23:30 OPEN/);
    assert.doesNotMatch(locked, /id="world"/);
    assert.equal((await request('/api/new-year/stream')).status, 403);
    assert.equal((await request('/api/new-year/action', { action: 'stop' })).status, 403);
    assert.equal((await pray()).status, 403);
    const admin = await user();
    admin.isAdmin = true;
    await admin.save();
    assert.match(await (await request('/new-year')).text(), /id="world"/);
    const preview = await request('/api/new-year/stream');
    assert.equal(preview.status, 200);
    await preview.body.cancel();
    assert.equal((await pray()).status, 409);
    admin.isAdmin = false;
    await admin.save();
    t.mock.timers.tick(1);
    assert.match(await (await request('/new-year')).text(), /id="world"/);
    assert.equal((await pray()).status, 409);
});

test('두 계정이 같은 의자를 선점할 수 없고, 채팅과 이동은 현재 캐릭터로만 공유한다', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: start - 60000 });
    await login();
    const second = await fetch(base + '/api/register', { method: 'POST', headers: {
        'user-agent': 'second player', 'content-type': 'application/json' }, body: JSON.stringify({ name: '해돋이' }) });
    const other = second.headers.get('set-cookie').split(';')[0];
    const { characters } = await (await request('/api/characters', undefined, other)).json();
    const starter = await request('/api/characters/starter', { id: characters[0].id, cardId: 1, requestId: randomUUID() }, other);
    assert.equal(starter.status, 200);
    const stream = await request('/api/new-year/stream');
    const friend = await request('/api/new-year/stream', undefined, other);
    const reader = friend.body.pipeThrough(new TextDecoderStream()).getReader();
    const read = async () => JSON.parse((await reader.read()).value.split('\n')[0].slice(6));
    const state = await read();
    assert.equal(state.players.length, 2);
    const current = state.players.find(p => p.id === state.me);
    assert.equal(current.character, '뭔마');
    assert.equal(decodeURIComponent(current.walk), '/static/assets/new-year/walk/뭔마.webp?v=walk2');
    const act = (data, session) => request('/api/new-year/action', data, session);
    const sit = { action: 'sit', seat: 0 };
    assert.equal((await act(sit)).status, 200);
    assert.equal((await read()).move.seat, 0);
    assert.equal((await act(sit, other)).status, 409);
    assert.equal((await act({ action: 'move', x: 9000, y: -15 })).status, 200);
    const { move } = await read();
    // 부두 밖을 찍어도 목적지(1140, 15)를 향한 직선의 마지막 의자 모서리에서 멈춘다.
    assert.equal(move.seat, null);
    assert.ok(move.toX > 941 && move.toX < 957);
    assert.ok(Math.abs(move.toX - move.toY - 897) < .001);
    assert.ok(Math.abs((move.toY - move.y) / (move.toX - move.x) - (15 - move.y) / (1140 - move.x)) < .001);
    assert.equal((await act(sit, other)).status, 200);
    assert.equal((await read()).move.id, state.me);
    assert.equal((await act({ action: 'sit', seat: -1 })).status, 400);
    const control = randomUUID();
    assert.equal((await act({ action: 'stop', control, seq: 2 })).status, 200);
    const stopped = await read();
    assert.equal(stopped.seq, 2);
    assert.equal(stopped.move.x, stopped.move.toX);
    // 키를 뗀 다음 늦게 도착한 이동은 방송되지 않아야 한다. 다음 메시지는 채팅이다.
    assert.equal((await act({ action: 'move', x: 300, y: 140, control, seq: 1 })).status, 200);
    assert.equal((await act({ action: 'chat', text: ' '.repeat(20) })).status, 400);
    assert.equal((await act({ action: 'chat', text: '가'.repeat(101) })).status, 400);
    assert.equal((await act({ action: 'chat', id: state.me, text: ' 새해\n복 ' })).status, 200);
    assert.deepEqual((await read()).chat, { id: move.id, text: '새해 복' });
    assert.equal((await act({ action: 'chat', text: '다시' })).status, 429);
    await stream.body.cancel();
    assert.equal((await read()).leave, move.id);
    await reader.cancel();
});

test('정각부터 59.999초까지 총 24회 열리고, 보관함 부족 시 아무것도 지급하지 않는다', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: start });
    await login();
    assert.match(await (await request('/new-year')).text(), /data-window="60000"/);
    const full = await user();
    full.maxCardLimit = full.inventory.card.length + 1;
    await full.save();
    for (let hour = 0; hour < 24; hour++) {
        const time = start + hour * 3600000;
        for (const delta of [0, 30000, 59999]) {
            t.mock.timers.setTime(time + delta);
            assert.match((await (await pray()).json()).error, /두 칸/);
        }
        t.mock.timers.setTime(time + 60000);
        assert.match((await (await pray()).json()).error, /기도 시간/);
    }
    const after = await user();
    assert.deepEqual(after.inventory, full.inventory);
    assert.equal(after.newYear2027, undefined);
    after.maxCardLimit = 50;
    await after.save();
});

test('선택권이 없거나 거래 가능 상태이거나 저장에 실패하면 일부 지급과 수령 기록이 남지 않는다', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: start });
    await login();
    const original = await user();
    const ticket = items.find(it => it.name === eventTicketName);
    ticket.name = '미등록';
    assert.equal((await pray()).status, 503);
    ticket.name = eventTicketName;
    ticket.no_trade = false;
    assert.equal((await pray()).status, 503);
    ticket.no_trade = true;
    const db = require('@aws-sdk/lib-dynamodb').DynamoDBDocumentClient.prototype;
    const send = db.send;
    let writes = 0;
    t.mock.method(db, 'send', async function(command) {
        if (command.constructor.name === 'TransactWriteCommand') {
            writes++;
            throw Error('격리 저장 실패');
        }
        return send.call(this, command);
    });
    assert.equal((await pray()).status, 503);
    assert.equal(writes, 1);
    assert.equal((await user()).newYear2027, undefined);
    assert.deepEqual((await user()).inventory, original.inventory);
});

test('동시 클릭, 캐릭터 전환, 다음 정각 재시도에도 6종을 계정당 한 번만 지급한다', { timeout: 10000 }, async t => {
    t.mock.timers.enable({ apis: ['Date'], now: start });
    await login();
    const original = await user();
    const stream = await request('/api/new-year/stream');
    const reader = stream.body.pipeThrough(new TextDecoderStream()).getReader();
    await reader.read();
    const results = await Promise.all([pray(), pray()]);
    assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
    const { rewards } = await results.find(r => r.ok).json();
    let events = '';
    while (!events.includes('lantern')) {
        const { done, value } = await reader.read();
        assert.equal(done, false);
        events += value;
    }
    assert.deepEqual(events.trim().split('\n\n').map(frame => JSON.parse(frame.slice(6))),
        [{ claimed: true }, { lantern: { at: start, x: 600 } }]);
    await reader.cancel();
    assert.deepEqual(rewards.map(gift => gift.name), ['9성 일반 카드', '8성 각성 카드', ...gifts]);
    const after = await user();
    assert.deepEqual(after.inventory.card.slice(-2).map(c => [c.star, c.type]), [[8, '일반'], [7, '각성']]);
    assert.equal(after.inventory.card.length, original.inventory.card.length + 2);
    function counts(player) {
        return gifts.map(name => rpg.getInventoryItemCount(player, items.findIndex(i => i?.name === name)));
    }
    assert.deepEqual(counts(after).map((n, i) => n - counts(original)[i]), [1, 1, 1, 10]);
    const create = await request('/api/characters/create', { name: '새아침', cardId: 3, requestId: randomUUID() });
    const id = (await create.json()).id;
    const select = await request('/api/characters/select', { id, requestId: randomUUID() });
    assert.equal(select.status, 200);
    const old = cookie;
    cookie = select.headers.get('set-cookie').split(';')[0];
    t.mock.timers.tick(3600000);
    assert.equal((await request('/api/new-year/pray', {}, old)).status, 409);
    assert.equal((await (await pray()).json()).claimed, true);
    const alt = await rpg.getUserByPrimaryId(id);
    assert.equal(alt.newYear2027.characterId, after.id);
    assert.deepEqual(counts(alt), counts(after));
    assert.deepEqual((await user()).inventory, after.inventory);
    t.mock.timers.setTime(start + 86400000);
    assert.equal((await pray()).status, 410);
    assert.equal((await request('/api/new-year/stream')).status, 410);
    assert.equal((await request('/new-year')).headers.get('location'), '/');
    assert.doesNotMatch(await (await request('/')).text(), /class="new-year-link"/);
});
