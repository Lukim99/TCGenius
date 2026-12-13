'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const lab = require('../scripts/paradise-lab/sandbox');
const { rpg } = lab;
const { prepare } = require('../scripts/register_midnight_post');
const { eventTicketName, ticketName, stampName, postageName } = require('../midnight_post');
const { shopCatalogRevision } = require('../shop_catalog');

let url, cookie, data, second;
const user = (id = lab.account.id) => rpg.getUserByPrimaryId(id);
const idOf = name => data.Item.findIndex(i => i?.name === name);
async function request(path, body) {
    const res = await fetch(url + path, { method: body ? 'POST' : 'GET',
        headers: { Cookie: cookie || '', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (res.headers.get('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
    return { status: res.status, data: await res.json() };
}
const login = () => request('/api/login', { name: lab.account.name });
const get = () => request('/api/midnight-post');
const act = (action, state, params) => request('/api/midnight-post/' + action, { date: state.date, revision: state.revision, ...params });
const select = id => request('/api/characters/select', { id, requestId: randomUUID() });
before(async () => {
    url = 'http://127.0.0.1:' + await lab.start();
    const items = structuredClone(rpg.getDataCache('Item'));
    for (const name of ['카드 전송기', '장비 전송기']) if (!items.some(it => it.name === name)) items.push({ name, type: '티켓', accountScope: 'account' });
    data = prepare({ Item: items, Bundle: rpg.getDataCache('Bundle'), Shop: { 패키지: [] }, Pet: rpg.getDataCache('Pet'),
        Fashion: require('../DB/RPGenius/Fashion.json'), PointMine: { active: true }, PeperoEvent: { active: true } }, true);
    for (const key of ['Item', 'Bundle', 'Pet', 'Fashion', 'MidnightPost']) await rpg.saveRpgeniusDataEntry(key, data[key]);
    await rpg.saveRpgeniusDataEntry('Shop', data.Shop, { revision: shopCatalogRevision({}) });
    assert.equal((await get()).status, 401);
    assert.equal((await request('/api/login', { name: lab.account.name, code: 'LAB' })).status, 200);
    const created = await request('/api/characters/create', { name: '우체부', cardId: 1, requestId: randomUUID() });
    assert.equal(created.status, 200);
    second = created.data.id;
    assert.equal((await select(lab.account.id)).status, 200);
});
after(() => lab.close());

test('재실행 시 운영 설정 및 비워 둔 번들을 유지한다', () => {
    assert.equal(data.PointMine.active, false);
    assert.equal(data.PeperoEvent.active, false);
    const edited = structuredClone(data);
    edited.MidnightPost.shop = [];
    edited.Shop.패키지[0].price.amount = 7;
    edited.Bundle[edited.Item[edited.Shop.패키지[0].item_id].pack] = [];
    edited.Pet.at(-1).desc = '운영자 설명';
    edited.Fashion.at(-1).requireStar = 3;
    assert.deepEqual(prepare(edited, true), edited);
});

test('한국 날짜별 사냥 또는 던전 보상은 계정당 한 번, 주말에는 둘 다 2배', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-11T23:59:59+09:00') });
    await login();
    assert.equal((await get()).status, 410);
    t.mock.timers.tick(1000);
    const initial = (await get()).data;
    assert.equal((await act('daily', initial)).status, 409);
    const first = await user(), dungeon = rpg.getRegularFieldDungeons()[0];
    first.level = dungeon.requireLevel;
    first.hp = first.mp = 1000000;
    first.field = { name: dungeon.name, killCount: 0, nextActionAt: 0, skillCooldowns: {}, equipmentState: {} };
    rpg.buildHuntResult(first, dungeon, dungeon.hp * 150, { precalculatedDamage: true, disableEquipmentBonusDamage: true });
    first.field = null;
    await first.save();
    assert.equal((await get()).data.daily.kills, 80);
    const other = await user(second);
    other.level = 101;
    other.field = { name: '마동', dailyDungeon: true, killCount: 5000 };
    rpg.grantDailyDungeonClearReward(other, rpg.findDailyDungeonByName('마동'), {}, {}, {}, () => 0);
    await other.save();
    assert.equal((await select(second)).status, 200);
    assert.equal((await get()).data.daily.cleared, true);
    const results = await Promise.all([act('daily', initial), act('daily', initial)]);
    assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
    await select(lab.account.id);
    const saturday = (await get()).data;
    assert.deepEqual([saturday.stamps, saturday.postage, saturday.daily.claimed], [2, 20, true]);
    assert.equal((await act('daily', saturday)).status, 409);
    t.mock.timers.tick(86400000);
    await login();
    const sunday = (await get()).data;
    assert.deepEqual([sunday.daily.kills, sunday.daily.ready, sunday.daily.postage], [0, false, 20]);
    t.mock.timers.tick(86400000);
    await login();
    const daily = await user();
    daily.field = { name: '마동', dailyDungeon: true, killCount: 5000 };
    rpg.grantDailyDungeonClearReward(daily, rpg.findDailyDungeonByName('마동'), {}, {}, {}, () => 0);
    await daily.save();
    const monday = (await get()).data;
    assert.equal((await act('daily', sunday)).status, 409);
    const earned = await act('daily', monday);
    assert.deepEqual([earned.data.stamps, earned.data.postage], [3, 30]);
    t.mock.timers.setTime(Date.parse('2027-01-02T23:59:59+09:00'));
    await login();
    assert.equal((await get()).status, 200);
    t.mock.timers.tick(1000);
    assert.equal((await get()).status, 410);
    assert.equal((await act('milestone', monday, { stamps: 3 })).status, 410);
});

test('누적 6종과 우표 교환 12종, 중복·한도·잔액·카드 공간과 선택권 귀속', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-27T10:00:00+09:00') });
    await login();
    const first = await user();
    rpg.addInventoryItem(first, idOf(stampName), 24 - rpg.getInventoryItemCount(first, idOf(stampName)));
    first.inventory.item = first.inventory.item.filter(i => i.id !== idOf(postageName));
    await first.save();
    let state = (await get()).data;
    assert.equal((await act('exchange', state, { id: 'trade', price: 3 })).status, 409);
    const full = await user();
    full.inventory.card = [{ id: 0, type: '일반', star: 0 }];
    full.maxCardLimit = 1;
    rpg.addInventoryItem(full, idOf(postageName), 600);
    await full.save();
    assert.equal((await act('exchange', state, { id: 'berserk', price: 30 })).status, 409);
    assert.equal((await act('milestone', state, { stamps: 18 })).status, 409);
    const buyer = await user();
    buyer.maxCardLimit = 52;
    await buyer.save();
    assert.deepEqual(state.milestones.map(r => r.stamps), [3, 6, 9, 13, 18, 24]);
    for (const { stamps } of state.milestones) {
        const result = await act('milestone', state, { stamps });
        assert.equal(result.status, 200, JSON.stringify(result.data.error));
        state = result.data;
        assert.equal(state.stamps, 24);
        assert.equal((await act('milestone', state, { stamps })).status, 409);
    }
    assert.equal(state.postage, 600);
    assert.equal(state.shop.length, 12);
    assert.equal((await act('exchange', state, { id: 'hell', price: 1 })).status, 409);
    let balance = 600;
    for (const { id, price, max } of state.shop) {
        const previous = state;
        const result = await act('exchange', state, { id, price });
        assert.equal(result.status, 200);
        state = result.data;
        assert.equal(state.postage, balance -= price);
        assert.equal((await act('exchange', previous, { id, price })).status, 409);
        if (max === 1) assert.equal((await act('exchange', state, { id, price })).status, 409);
    }
    assert.equal(state.stamps, 24);
    assert.deepEqual((await user()).inventory.card.slice(1).map(c => [c.star, c.type]), [[8, '광폭'], [7, '광폭'], [7, '각성'], [7, '전직'], [7, '일반']]);
    await select(second);
    assert.deepEqual((await get()).data.shop.map(p => p.used), Array(12).fill(1));
    const ticket = idOf(eventTicketName);
    const { detail } = (await request('/api/inventory/items/' + ticket + '/detail')).data;
    assert.equal(detail.noTrade, true);
    assert.equal(detail.count, 1);
    assert.equal(detail.choiceOptions.length, 9);
    const choose = itemId => request('/api/inventory/items/' + ticket + '/choose', { version: 0, itemId });
    assert.equal((await choose(1)).status, 400);
    assert.equal((await choose(0)).status, 200);
    assert.equal((await choose(0)).data.remainingCount, 0);
    const owner = await user(second);
    assert.equal(owner.avatars.filter(a => a.name === '2026X-MAS 빵귤').length, 1);
    const option = rpg.getAvatarOptionsForCard(owner, { id: 0, star: 0 }).find(a => a.name === '2026X-MAS 빵귤');
    assert.equal(option.grade, '한정');
    assert.equal(option.fashion.requireStar, 0);
    assert.deepEqual(option.fashion.option.stat, { atk: 80, hp: 1000 });
    assert.equal(rpg.getAvatarTradeBlockReason(owner, option.name), null);
    owner.avatars.find(a => a.name === option.name).trades = 1;
    assert.match(rpg.getAvatarTradeBlockReason(owner, option.name), /1회/);
    await select(lab.account.id);
});

test('패키지 구매는 펫·칭호·카드·거래 가능한 선택권을 지급하고 계정 구매 횟수와 결제를 함께 저장한다', async t => {
    await login();
    const buyer = await user();
    buyer.point = 50000;
    buyer.garnet = 0;
    buyer.inventory.card = [];
    await buyer.save();
    const products = data.Shop.패키지;
    assert.deepEqual(products.map(p => p.price.amount), [9900, 5900, 3300]);
    const buy = async product => rpg.purchaseShopItem(await user(), '패키지', product.shopId, 1);
    const fail = t.mock.method(rpg.getCharacterStore(), 'commit', async () => { throw Error('isolated save failure'); });
    assert.match(await buy(products[0]), /저장하지 못했습니다/);
    fail.mock.restore();
    assert.equal((await user()).point, 50000);
    for (const p of [...products, products[2]]) assert.match(await buy(p), /구매 완료/);
    const after = await user();
    assert.equal(after.point, 27600);
    assert.equal(after.garnet, 4950);
    assert.equal(after.inventory.pet.at(-1).id, data.Pet.length - 1);
    assert.deepEqual(data.Pet.at(-1).plusStat, { gold: .05, exp: .05 });
    assert.equal(after.titles.includes('midnightMiracle') && after.titles.includes('firstSnowPostman'), true);
    assert.deepEqual(after.inventory.card.map(c => c.type), ['광폭', '광폭', '광폭', '각성', '각성', '일반', '일반']);
    assert.ok(after.inventory.card.every(c => c.star === 6));
    const other = await user(second);
    for (const p of products.slice(0, 2)) assert.match(await rpg.purchaseShopItem(other, '패키지', p.shopId, 1), /구매 제한/);
    assert.equal(rpg.getInventoryItemCount(other, idOf(ticketName)), 7);
    const tradable = await request('/api/auction/sellable');
    assert.ok(tradable.data.items.some(i => i.id === idOf(ticketName)));
    assert.ok(!tradable.data.items.some(i => [idOf(stampName), idOf(postageName), idOf(eventTicketName)].includes(i.id)));
});
