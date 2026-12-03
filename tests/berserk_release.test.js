'use strict';

const { test, before, after, mock } = require('node:test');
const assert = require('node:assert/strict');
const sandbox = require('../scripts/paradise-lab/sandbox');
const { prepare } = require('../scripts/register_berserk_release');
const { shopCatalogRevision } = require('../shop_catalog');
const training = require('../training');
const { rpg } = sandbox;
const buyer = () => rpg.getUserByPrimaryId(sandbox.account.id);
let content, base;

before(async () => {
    mock.method(require('../point_usage'), 'publish', async () => {});
    base = 'http://127.0.0.1:' + await sandbox.start();
    const items = structuredClone(rpg.getDataCache('Item'));
    if (!items.some(item => item.name === '카드 전송기')) items.push({ name: '카드 전송기', type: '티켓' });
    content = prepare({ Item: items, Bundle: rpg.getDataCache('Bundle'), Shop: { 패키지: [], 포인트: [] } });
    for (const key of ['Item', 'Bundle']) await rpg.saveRpgeniusDataEntry(key, content[key]);
    await rpg.saveRpgeniusDataEntry('Shop', content.Shop, { revision: shopCatalogRevision(rpg.getDataCache('Shop')) });
    const user = await buyer();
    user.point = 20000;
    user.maxCardLimit = 100;
    await user.save();
});
after(async () => {
    await rpg.flushPointUsageOutboxes();
    await sandbox.close();
    mock.restoreAll();
});

async function request(path, body) {
    const result = await fetch(base + path, { method: body ? 'POST' : 'GET',
        headers: { Cookie: sandbox.cookie(), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await result.json();
    assert.equal(result.status, 200, JSON.stringify(data));
    return data;
}

test('한정 상품별 세 번 구매, 카드 종류와 등급, 구성품 수량, 네 번째 결제 거부', async () => {
    const expected = [
        [110, ['5성 광폭'], [['광폭 캐릭터 변환석', 1]], 0],
        [330, ['6성 광폭'], [['광폭 캐릭터 변환석', 3]], 100],
        [550, ['8성 각성', '8성 전직', '8성 일반'], [['광폭의 결정', 1]], 0],
        [1100, ['8성 광폭', '8성 광폭'], [['8성 보호 카드', 1], ['카드 전송기', 1]], 0]
    ];
    const { shop } = await request('/api/shop');
    const full = await buyer();
    full.maxCardLimit = 1;
    assert.match(await rpg.purchaseShopItem(full, '패키지', content.Shop.패키지[3].shopId, 1), /공간이 부족/);
    assert.equal((await buyer()).point, 20000);
    for (const [i, product] of content.Shop.패키지.entries()) {
        const [price, cards, items, garnet] = expected[i];
        const preview = shop.패키지[i].display.bundleContents.filter(reward => reward.type === '캐릭터카드');
        for (const entry of preview.filter(reward => ['각성', '광폭'].includes(reward.cardType))) {
            assert.ok(decodeURIComponent(entry.iconUrl).includes(entry.cardType + ' 카드팩.png'));
        }
        const start = await buyer();
        const initial = structuredClone(start.inventory);
        const points = start.point, gems = start.garnet || 0;
        assert.equal(product.purchaseScope, 'account');
        assert.match(await rpg.purchaseShopItem(start, '패키지', product.shopId, 3), /구매 완료/);
        const end = await buyer();
        assert.equal(end.point, points - 3 * price);
        assert.equal((end.garnet || 0) - gems, 3 * garnet);
        assert.deepEqual(end.inventory.card.slice(initial.card.length).map(card => (card.star + 1) + '성 ' + card.type).sort(),
            [...cards, ...cards, ...cards].sort());
        for (const [name, count] of items) {
            const id = content.Item.findIndex(item => item.name === name);
            assert.equal(rpg.getInventoryItemCount(end, id) - rpg.getInventoryItemCount({ inventory: initial }, id), 3 * count);
        }
        assert.match(await rpg.purchaseShopItem(end, '패키지', product.shopId, 1), /구매 제한/);
        assert.equal((await buyer()).point, end.point);
    }
    const edited = structuredClone(content);
    edited.Bundle[edited.Item[edited.Shop.패키지[0].item_id].pack] = [];
    edited.Shop.패키지[0].price.amount = 7;
    assert.deepEqual(prepare(edited), edited);
});

test('광폭모드 스펙터 구매, 각인 가능 등급, 기존 각인 보존과 공격력 강화 만료', async () => {
    const product = content.Shop.포인트[0], user = await buyer();
    const points = user.point;
    assert.match(await rpg.purchaseShopItem(user, '포인트', product.shopId, 1), /구매 완료/);
    const owner = await buyer();
    assert.equal(owner.point, points - 2000);
    owner.inventory.card = ['일반', '전직', '각성', '광폭'].map(type => ({ id: 0, star: type === '일반' ? 0 : 4, type }));
    Object.assign(owner.inventory.card[0], { specter: '빅뱅 스펙터', awakeningSpecter: '견고함 스펙터' });
    const name = '광폭모드 스펙터';
    await rpg.useItem(owner, name, 1);
    assert.deepEqual(rpg.getWebItemUsePending(owner).options.map(option => option.value), [1, 2, 3]);
    assert.match(rpg.resolveWebItemUsePending(owner, 4), /카드에만/);
    assert.match(rpg.resolveWebItemUsePending(owner, 1), /부여했습니다/);
    owner.main_card = owner.inventory.card.shift();
    await owner.save();
    assert.equal(owner.main_card.specter, '빅뱅 스펙터');
    assert.equal(owner.main_card.awakeningSpecter, '견고함 스펙터');
    const fighter = training.configure(owner, { player: { atk: 1000 }, target: { counterAttack: false } });
    try {
        assert.match(await rpg.useSkillInField(fighter, '광폭모드'), /충전/);
        fighter.field.rage.at -= 101000;
        assert.match(await rpg.useSkillInField(fighter, '광폭모드'), /발동/);
        const { from, until } = fighter.field.rage;
        assert.equal(until - from, 12000);
        assert.equal(fighter.field.skillCooldowns['광폭모드'] - from, 60000);
        assert.equal(rpg.calculateUserStats(fighter).atk, 1150);
        fighter.field.rage.until = Date.now();
        assert.equal(rpg.calculateUserStats(fighter).atk, 1000);
    } finally { rpg.clearFieldRuntimeTimers(fighter.name); }
});

test('골드 비약 사용과 만료가 프로필의 실제 보너스에 반영된다', async () => {
    const id = content.Item.findIndex(item => item.name === '골드 획득의 비약');
    const user = await buyer();
    rpg.addInventoryItem(user, id, 1);
    await user.save();
    const gold = async () => Number.parseFloat((await request('/api/profile')).statGroups.flatMap(group => group.items)
        .find(stat => stat.label === '골드 획득량').value);
    const initial = await gold();
    await request('/api/inventory/items/' + id + '/use', { count: 1 });
    assert.equal(await gold(), initial + 40);
    const expired = await buyer(); expired.goldPotion.expired_at = Date.now() - 1; await expired.save();
    assert.equal(await gold(), initial);
});

test('불사조 강화 중에만 불사조 재사용 시간이 4초로 고정된다', () => {
    const runtime = { rage: { name: '불사조 : 임계점', until: 9000 } };
    assert.equal(rpg.berserk.cooldown(runtime, '불사조', 32000, 1000), 5000);
    assert.equal(rpg.berserk.cooldown(runtime, '불사조', 32000, 9000), 32000);
});
