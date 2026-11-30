'use strict';

const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const sandbox = require('../scripts/paradise-lab/sandbox');
const { rpg } = sandbox;
const field = '란도랜드2', hell = field + '[H]', cocktail = '야화 시그니처 칵테일';
let base, cookie;

async function request(route, body) {
    const res = await fetch(base + route, { method: body ? 'POST' : 'GET',
        headers: { Cookie: cookie || '', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (res.headers.get('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
    assert.equal(res.status, 200);
    return res.json();
}
before(async () => {
    base = 'http://127.0.0.1:' + await sandbox.start();
    await request('/api/login', { name: sandbox.account.name, code: 'LAB' });
});
after(() => sandbox.close());

const itemId = name => rpg.getDataCache('Item', []).findIndex(item => item?.name === name);
const character = () => rpg.getUserByPrimaryId(sandbox.account.id);
async function save(user) { await rpg.getCharacterStore().commit([user]); }

test('시계의 주인은 조우 시에만 결정되고 헬에서는 기둥 장비 보상을 한 번 대체한다', async t => {
    const name = 'SCG - 503 시계의 주인';
    let user = await character();
    user.level = 181; user.hp = 1000000; user.statPointStats.atk = 5000;
    await save(user);
    let roll = .00999;
    t.mock.method(Math, 'random', () => roll);
    for (const [route, fieldName, defense] of [['/api/field', field, 1261], ['/api/hfield', hell, 1325]]) {
        roll = .00999;
        user = await character();
        rpg.addInventoryItem(user, itemId('헬 초대장'), 40);
        await save(user);
        assert.ok((await request(route + '/enter', { fieldName, confirmed: true })).ok);
        if (fieldName === field) {
            user = await character(); user.field.killCount = 100; user.field.basicUntil = user.field.nextActionAt = 0; await save(user);
            assert.ok((await request(route + '/attack', {})).event.eliteEncountered);
        }
        roll = fieldName === field ? .10 : .99;
        const resumed = await request(route);
        assert.equal(resumed.target.name, name);
        assert.equal(resumed.target.def, defense);
        assert.equal(new URL(resumed.activeField.encounterBackgroundUrl, base).searchParams.get('file'), '필드/란도랜드2-시계의 주인.png');
        assert.equal(new URL(resumed.activeField.bgmUrl, base).searchParams.get('file'), 'sfx/시계의 주인.mp3');
        assert.equal(new URL(resumed.activeField.monster.eliteUrl, base).searchParams.get('file'), '필드/몬스터/' + name + '.png');
        user = await character(); user.field.elite.hp = 1; user.field.basicUntil = user.field.nextActionAt = 0; await save(user);
        let hit = await request(route + '/attack', {});
        assert.ok(!hit.state.activeField.encounterBackgroundUrl);
        if (fieldName === hell) {
            assert.equal(new URL(hit.state.activeField.bgmUrl, base).searchParams.get('file'), 'sfx/란도랜드2H.mp3');
            assert.equal(new URL(hit.state.activeField.pillarUrl, base).searchParams.get('file'), '필드/란도랜드2H-기둥.png');
            assert.equal(hit.event.rewards.filter(r => r.kind === 'equipment').length, 0);
            assert.equal(hit.state.target.name, name + '의 기둥');
            for (let i = 0; i < 2; i++) {
                user = await character(); user.field.basicUntil = user.field.nextActionAt = 0; await save(user);
                hit = await request(route + '/attack', {});
            }
            assert.ok(hit.event.cleared);
        } else {
            assert.ok(hit.event.eliteDefeated);
            assert.ok(!hit.state.activeField.bgmUrl);
            assert.ok(!(await character()).field.eliteVariant);
            await request(route + '/leave', {});
        }
        const equipment = hit.event.rewards.filter(r => r.kind === 'equipment');
        assert.equal(equipment.length, 1);
        assert.match(equipment[0].rarity, fieldName === field ? /초월/ : /신화/);
    }
});

test('일반·일던 입장, 글렀노젠 처치와 고유 드랍, 클리어 보상', async t => {
    let user = await character();
    user.level = 180; user.hp = 1000000; user.statPointStats.atk = 1000000;
    await save(user);
    const enter = { fieldName: field, confirmed: true };
    for (const prefix of ['/api/field', '/api/daily-dungeon']) assert.equal((await request(prefix + '/enter', enter)).ok, false);
    user = await character(); user.level = 181; await save(user);
    const regular = await request('/api/field/enter', enter);
    assert.ok(regular.ok, regular.message);
    const selected = regular.state.activeField;
    assert.equal(new URL(selected.monster.eliteSprite, base).searchParams.get('file'), '필드/몬스터/글렀노젠.png');
    for (const url of [selected.backgroundUrl, selected.monster.eliteSprite, selected.monster.atlasUrl]) {
        assert.equal((await fetch(base + url, { headers: { Cookie: cookie } })).headers.get('content-type'), 'image/png');
    }
    user = await character(); user.field.elite = { hp: 1 }; await save(user);
    const random = t.mock.method(Math, 'random', () => .0499);
    const killed = await request('/api/field/attack', {});
    random.mock.restore();
    assert.ok(killed.event.eliteDefeated);
    assert.ok(killed.event.rewards.some(reward => reward.name === cocktail && reward.iconUrl));
    await request('/api/field/leave', {});
    assert.ok((await request('/api/daily-dungeon/enter', enter)).ok);
    const dungeon = rpg.findDailyDungeonByName(field);
    assert.deepEqual([dungeon.atk, dungeon.pnt, dungeon.def, dungeon.hp], [5800, 460, 410, 16740]);
    assert.deepEqual([dungeon.elite.atk, dungeon.elite.pnt, dungeon.elite.def, dungeon.elite.hp], [19600, 900, 970, 222600]);
    const low = rpg.rollDailyDungeonClearReward(dungeon, () => 0);
    const high = rpg.rollDailyDungeonClearReward(dungeon, () => 1 - Number.EPSILON);
    assert.deepEqual([low.exp, low.gold, high.gold], [100000000, 16000000, 18000000]);
    assert.deepEqual(low.items, { '일반 떡밥': 3500, '강화석': 3500, '상급 강화석': 16, '6성 카드팩': 1, '헬 초대장': 200 });
    assert.deepEqual(high.items, { '일반 떡밥': 4000, '강화석': 4000, '상급 강화석': 25, '7성 각성 카드팩': 1, '헬 도전장': 160 });
    assert.deepEqual(dungeon.dailyDungeon.itemChoices[0].map(item => item.weight), [2340, 600, 60, 5460, 1400, 140]);
    user = await character(); user.field.killCount = 4999; user.field.nextActionAt = 0; user.field.basicUntil = 0; await save(user);
    const clear = await request('/api/daily-dungeon/attack', {});
    assert.ok(clear.event.cleared, clear.message);
    assert.ok((await character()).dailyDungeonDaily.clearReward);
});

test('헬 필드 선택, 서버 입장 검증, 40장 차감, 재접속과 기둥 보상', async t => {
    let user = await character();
    user.level = 180; user.hp = 1000000; user.field = null; user.inventory.item = [];
    const id = itemId('헬 초대장'); rpg.addInventoryItem(user, id, 39); await save(user);
    const lobby = await request('/api/hfield');
    assert.equal(lobby.fields.find(f => f.name === '부타게임[H]').bgmUrl, null);
    assert.deepEqual(lobby.fields.map(f => [f.name, f.ticketCost]), [['부타게임[H]', 30], [hell, 40]]);
    const enter = fieldName => request('/api/hfield/enter', { fieldName, confirmed: true });
    assert.equal((await enter(field)).ok, false);
    assert.equal((await enter(hell)).ok, false);
    user = await character(); user.level = 181; await save(user);
    assert.equal((await enter(hell)).ok, false);
    user = await character(); assert.equal(rpg.getInventoryItemCount(user, id), 39);
    rpg.addInventoryItem(user, id, 1); await save(user);
    const defaultElite = t.mock.method(Math, 'random', () => .01);
    assert.ok((await enter(hell)).ok);
    defaultElite.mock.restore();
    const active = await request('/api/hfield');
    for (const [url, file, type] of [
        [active.activeField.monster.eliteUrl, '필드/몬스터/글렀노젠H.png', 'image/png'],
        [active.activeField.bgmUrl, 'sfx/란도랜드2H.mp3', 'audio/mpeg']
    ]) {
        assert.equal(new URL(url, base).searchParams.get('file'), file);
        const asset = await fetch(base + url, { method: 'HEAD', headers: { Cookie: cookie } });
        assert.equal(asset.status, 200);
        assert.equal(asset.headers.get('content-type'), type);
    }
    assert.equal(active.target.name, '글렀노젠');
    assert.equal(active.target.maxHp, Math.round(222600 * 1.05));
    assert.equal(active.ticket.count, 0);
    assert.equal((await enter(hell)).ok, false);
    assert.deepEqual(active.activeField.guaranteed, { 일반: 300, 레어: 450, 유니크: 140, 레전더리: 10, 초월: 100 });
    assert.deepEqual(active.activeField.extra, { 일반: 347, 레어: 440, 유니크: 100, 레전더리: 10, 초월: 100, 신화: 3 });
    for (const phase of ['elite', 'pillar', 'pillar']) {
        user = await character(); assert.equal(user.field.phase, phase);
        if (phase === 'elite') user.field.elite.hp = 1;
        user.field.nextActionAt = 0; user.field.basicUntil = 0; await save(user);
        const hit = await request('/api/hfield/attack', {});
        assert.ok(hit.ok, hit.message);
        if (!hit.state.inField) {
            assert.ok(hit.event.cleared);
            assert.ok(hit.event.rewards.some(reward => reward.kind === 'equipment'));
        }
    }
    assert.equal((await character()).field, null);
});

test('란도랜드2 헬 장비 추첨은 확정 레전더리와 추가 신화의 경계를 구분한다', async t => {
    const tables = require('../hell_fields')[hell];
    const user = await character();
    for (const [first, extraChance, second, expected] of [
        [.8899, .20, 0, ['유니크']], [.89, .1999, .9969, ['레전더리', '초월 1단계']],
        [.90, .1999, .997, ['초월 1단계', '신화']]
    ]) {
        const rolls = [.99, .99, .99, first, 0, 0, extraChance, second, 0, 0];
        const random = t.mock.method(Math, 'random', () => rolls.shift() ?? 0);
        const rewards = [];
        rpg.grantHellRewards(user, .20, rewards, tables);
        random.mock.restore();
        assert.deepEqual(rewards.map(reward => reward.rarity), expected);
    }
});

test('취기는 실제 소비한 물약을 세고 15초 동안만 전투 능력치를 바꾼다', async t => {
    const user = await character();
    const before = rpg.calculateUserStats(user);
    const id = rpg.getDataCache('Equipment', {}).accessory.findIndex(item => item.name === cocktail);
    user.equipments.accessory = { 0: { id, level: 0 } };
    const sober = rpg.calculateUserStats(user);
    assert.equal(sober.recoveryEfficiency, before.recoveryEfficiency + .25);
    const name = '하급 체력 포션';
    rpg.addInventoryItem(user, itemId(name), 9);
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    assert.match(await rpg.useItem(user, name, 10), /부족/);
    await rpg.useItem(user, name, 2);
    assert.equal(rpg.calculateUserStats(user).atk, sober.atk);
    assert.match(await rpg.useItem(user, name, 1), /취함/);
    const drunk = rpg.calculateUserStats(user);
    assert.equal(drunk.atk, Math.round(sober.baseAtk * (1 + sober.plusStats.atk - .05)));
    assert.equal(drunk.finalDamage, sober.finalDamage + .15);
    const party = require('../partyquest').__test;
    const member = { baseSnapshot: { stats: drunk, slotEffects: {} }, runtime: { buffs: [], cocktail: { ...user.cocktail } } };
    const pvp = require('../pvp'), mirror = pvp.createCorridorMirror(user);
    assert.equal(party.getPartyLiveStats(member).atk, drunk.atk);
    assert.equal(pvp.getCorridorMirrorStats(mirror).finalDamage, drunk.finalDamage);
    t.mock.timers.tick(14999);
    assert.doesNotMatch(await rpg.useItem(user, name, 3), /취함/);
    assert.equal(rpg.calculateUserStats(user).intoxicated, true);
    t.mock.timers.tick(1);
    assert.equal(rpg.calculateUserStats(user).atk, sober.atk);
    assert.equal(rpg.calculateUserStats(user).finalDamage, sober.finalDamage);
    assert.equal(party.getPartyLiveStats(member).atk, sober.atk);
    assert.equal(pvp.getCorridorMirrorStats(mirror).finalDamage, sober.finalDamage);
    assert.match(await rpg.useItem(user, name, 3), /취함/);
});
