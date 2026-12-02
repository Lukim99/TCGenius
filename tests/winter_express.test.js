'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const sandbox = require('../scripts/paradise-lab/sandbox');
const pointUsage = require('../point_usage');
const { prepare } = require('../scripts/register_winter_express');
const catalog = require('../shop_catalog');
const { rpg } = sandbox;
let base, cookie, content, second;
async function request(path, body) {
    const response = await fetch(base + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { Cookie: cookie || '', 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body)
    });
    if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
    return { status: response.status, data: await response.json() };
}
const event = (action, body) => request('/api/winter-express' + (action ? '/' + action : ''), body);
const select = id => request('/api/characters/select', { id, requestId: randomUUID() });
const user = id => rpg.getUserByPrimaryId(id || sandbox.account.id);
const itemId = name => content.Item.findIndex(it => it?.name === name);
before(async () => {
    base = 'http://127.0.0.1:' + await sandbox.start();
    const originalShop = rpg.getDataCache('Shop');
    const items = structuredClone(rpg.getDataCache('Item'));
    for (const name of ['카드 전송기', '장비 전송기', '찬란한 지옥 열쇠']) if (!items.some(it => it.name === name)) items.push({ name, type: '티켓' });
    content = prepare({ Item: items, Equipment: rpg.getDataCache('Equipment'), Bundle: rpg.getDataCache('Bundle'), Shop: { 패키지: [] } });
    for (const key of ['Item', 'Bundle', 'WinterExpress']) await rpg.saveRpgeniusDataEntry(key, content[key]);
    await rpg.saveRpgeniusDataEntry('Shop', content.Shop, { revision: catalog.shopCatalogRevision(originalShop) });
    const first = await user();
    first.point = 0; first.level = 100; first.exp = 3; await first.save();
    assert.equal((await request('/api/login', { name: sandbox.account.name, code: 'LAB' })).status, 200);
    const created = await request('/api/characters/create', { name: '겨울부캐', cardId: 1, requestId: randomUUID() });
    assert.equal(created.status, 200); second = created.data.id;
});
after(() => sandbox.close());

test('재등록은 기존 상품 가격과 빈 꾸러미 및 운영 보상을 보존한다', () => {
    const edited = structuredClone(content);
    edited.Shop.패키지[0].price.amount = 7;
    edited.Bundle[edited.Item[edited.Shop.패키지[0].item_id].pack] = [];
    edited.WinterExpress.complete = [];
    assert.deepEqual(prepare(edited), edited);
});

test('한 계정의 지정 캐릭터, 결제와 레벨별 수령을 함께 보호한다', async t => {
    const usage = [];
    t.mock.method(pointUsage, 'publish', async events => { usage.push(...events); });
    const id = sandbox.account.id;
    const buy = (track, characterId = id) => event('purchase', { track, characterId });
    const claim = (level, track = 'express') => event('claim', { track, level });
    assert.deepEqual((await event()).data.prices, { express: 0, hyper: 900 });
    assert.equal((await buy('express', 'other-account')).status, 409);
    assert.equal((await buy('hyper')).status, 409);
    assert.equal((await select(second)).status, 200);
    const purchases = await Promise.all([buy('express'), buy('express')]);
    assert.deepEqual(purchases.map(x => x.status).sort(), [200, 409], JSON.stringify(purchases));
    assert.equal((await user()).point, 0);
    assert.equal((await buy('hyper')).status, 409);
    assert.equal((await claim(101)).status, 409);
    assert.equal((await claim(1, 'hyper')).status, 409);
    assert.equal((await event()).data.characterId, id);
    assert.equal((await claim(1)).status, 409);
    assert.equal((await buy('express', second)).status, 409);
    assert.equal((await select(id)).status, 200);
    assert.equal((await claim(101)).status, 409);
    assert.equal((await claim(0, 'complete')).status, 409);
    assert.equal((await claim(1)).status, 200);
    assert.equal((await claim(1)).status, 409);
    const useTicket = () => request('/api/inventory/items/' + itemId('101레벨 점핑권') + '/use', { count: 1 });
    assert.equal(content.Item[itemId('101레벨 점핑권')].no_trade, true);
    const tradable = await request('/api/auction/sellable');
    assert.equal(tradable.status, 200);
    assert.ok(!tradable.data.items.some(it => it.id === itemId('101레벨 점핑권')));
    const old = await user();
    assert.equal((await useTicket()).status, 200);
    const jumped = await user();
    assert.equal(jumped.level, 101); assert.equal(jumped.exp, 0);
    assert.equal(jumped.statPoint, (old.statPoint || 0) + 1);
    rpg.addInventoryItem(jumped, itemId('101레벨 점핑권'), 1); await jumped.save();
    assert.equal((await useTicket()).status, 200);
    assert.equal((await user()).garnet, (old.garnet || 0) + 100);
    assert.equal((await claim(101, 'hyper')).status, 409);
    const grants = await Promise.all([claim(101), claim(101)]);
    assert.deepEqual(grants.map(x => x.status).sort(), [200, 409]);
    const at101 = await user();
    assert.equal(at101.inventory.card.at(-1).type, '전직');
    assert.equal(at101.inventory.card.at(-1).star, 8);
    assert.equal(at101.inventory.equipment.at(-1).level, 10);
    assert.equal(rpg.getInventoryItemCount(at101, itemId('8000000경험치비약')), 1);
    at101.level = 161; at101.point = 900; await at101.save();
    for (const level of [111, 121, 131, 141, 151, 161]) assert.equal((await claim(level)).status, 200);
    assert.equal((await claim(0, 'complete')).status, 200, '하이퍼 구매 전에도 컴플리트 수령');
    assert.equal((await claim(0, 'complete')).status, 409);
    assert.equal((await buy('hyper')).status, 200); assert.equal((await buy('hyper')).status, 409);
    for (const level of [101, 111, 121, 131, 141, 151, 161]) assert.equal((await claim(level, 'hyper')).status, 200);
    const final = await user();
    assert.equal(final.point, 0); assert.equal(final.mileage, (old.mileage || 0) + 90);
    assert.deepEqual(final.inventory.equipment.slice(-5).map(g => [rpg.getEquipmentData(g.type, g.id).name, g.level]),
        [['운명의 아이온', 10], ['천리안의 왕관', 9], ['가이아의 보루', 9], ['불멸하는 업화의 하의', 9], ['폭풍을 걷는 발걸음', 9]]);
    assert.ok(final.titles.includes('burning') && final.titles.includes('megaBurning'));
    assert.equal(rpg.getInventoryItemCount(final, itemId('헬 초대장')), 1100);
    for (const name of ['유생', '신성한 유생', '루킴']) assert.equal(rpg.getInventoryItemCount(final, itemId(name + '의 축복 사용권 (30일)')), 1);
    assert.equal(rpg.getInventoryItemCount(final, itemId('64000000경험치비약')), 2);
    assert.equal((await user(second)).winterExpress.claimed.length, 16);
    await rpg.flushPointUsageOutboxes();
    assert.deepEqual(usage.map(e => [e.category, e.product_name, e.amount, e.balance_before, e.balance_after]), [
        ['winter_express', '하이퍼 익스프레스', 900, 900, 0]
    ]);
    assert.ok(usage.every(e => e.kind === 'consumption' && e.source === 'web' && e.user_id === id && e.details.designatedCharacterId === id));
});

test('패키지 7종의 실제 구성품, 계정 한도와 포인트 차감을 확인한다', async t => {
    const usage = [];
    t.mock.method(pointUsage, 'publish', async events => { usage.push(...events); });
    const products = content.Shop.패키지;
    assert.deepEqual(products.map(p => [p.price.amount, p.limits.max, p.purchaseScope]), [
        [330,3,'account'], [550,3,'account'], [1100,3,'account'], [3300,2,'account'], [5500,2,'account'], [110,5,'account'], [110,5,'account']
    ]);
    const buyer = await user(second); buyer.point = 100000; buyer.maxCardLimit = 100; await buyer.save();
    for (const product of products) {
        const before = await user(second), start = structuredClone(before.inventory), point = before.point, garnet = before.garnet;
        const result = await rpg.purchaseShopItem(before, '패키지', product.shopId, 1);
        assert.match(result, /구매 완료/, result);
        const after = await user(second);
        assert.equal(after.point, point - product.price.amount);
        if (product === products[3]) {
            assert.deepEqual(after.inventory.card.slice(start.card.length).map(c => [c.type, c.star]),
                [['각성', 8], ['각성', 8], ['전직', 8], ['전직', 8], ['일반', 8], ['일반', 8], ['일반', 8]]);
        }
        for (const reward of content.Bundle[content.Item[product.item_id].pack]) {
            if (reward.type === '캐릭터카드') {
                const cards = after.inventory.card.slice(start.card.length).filter(c => c.type === reward.card_type && c.star === reward.display_star - 1);
                const expected = content.Bundle[content.Item[product.item_id].pack].filter(r => r.type === reward.type && r.card_type === reward.card_type && r.display_star === reward.display_star).reduce((sum,r) => sum + r.count, 0);
                assert.equal(cards.length, expected);
            } else if (reward.type === '아이템') assert.equal(rpg.getInventoryItemCount(after, reward.item_id) - rpg.getInventoryItemCount({ inventory: start }, reward.item_id), reward.count);
            else assert.equal(after.garnet - garnet, 500);
        }
        const other = await user();
        assert.equal(rpg.getShopRemainingLimits(other, '패키지', products.indexOf(product), product, new Date()).remaining.max, product.limits.max - 1);
        assert.match(await rpg.purchaseShopItem(other, '패키지', product.shopId, product.limits.max), /구매 제한/);
    }
    const full = await user(second); full.maxCardLimit = full.inventory.card.length; await full.save();
    assert.match(await rpg.purchaseShopItem(full, '패키지', products[0].shopId, 1), /공간이 부족/);
    assert.equal((await user(second)).point, full.point);
    await rpg.flushPointUsageOutboxes();
    assert.deepEqual(usage.map(e => [e.category, e.product_id, e.product_name, e.amount, e.quantity]),
        products.map(p => ['shop', p.shopId, content.Item[p.item_id].name, p.price.amount, 1]));
});
