// 실제 관리자 HTTP 경로를 사용하되 DB와 이미지 저장소는 메모리로 격리한다.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { once } = require('node:events');
const { isDeepStrictEqual } = require('node:util');
const { DynamoDBDocumentClient } = require('@aws-sdk/lib-dynamodb');
const catalog = require('../shop_catalog');
const { buildAddition: addStonePouch } = require('../scripts/init_character_stone_pouch');

process.env.ADMIN_SESSION_SECRET = 'admin-workflow-test';
process.env.PORT = '0';
delete process.env.SUPABASE_URL_P;
delete process.env.SUPABASE_KEY_P;
const product = name => ({ shopId: catalog.newShopItemId(), type: '가넷', name, count: 1, price: { goods: 'gold', amount: 10 } });
const [first, second, other] = ['첫 상품', '둘째 상품', '다른 상점 상품'].map(product);
const data = {
    Shop: { 일반: [first, second], 다른상점: [other], 패키지: [] }, ShopState: {}, Item: [], Bundle: [],
    Fashion: [{ name: '테스트 아바타', primary_card: [0], requireStar: 6 }],
    Equipment: Object.fromEntries(['weapon', 'hat', 'armor', 'pants', 'shoes', 'accessory', 'support', 'artifact'].map(slot =>
        [slot, [{ name: slot, rarity: slot === 'artifact' ? '레전더리' : '일반', artifact: slot === 'artifact', stat: {}, plusStat: {} }]])),
    Pet: [{ name: '테스트 펫', rarity: '일반', stat: {}, plusStat: {} }]
};
const writes = [];
DynamoDBDocumentClient.prototype.send = async function(command) {
    const input = command.input;
    if (command.constructor.name === 'GetCommand') return Object.hasOwn(data, input.Key.key) ? { Item: { key: input.Key.key, data: structuredClone(data[input.Key.key]) } } : {};
    if (command.constructor.name === 'ScanCommand') return { Items: [] };
    if (command.constructor.name === 'TransactWriteCommand') {
        const changes = input.TransactItems.map(item => item.Put);
        assert.ok(changes.every(change => isDeepStrictEqual(data[change.Item.key], change.ExpressionAttributeValues[':previous'])));
        changes.forEach(change => { data[change.Item.key] = structuredClone(change.Item.data); writes.push(change.Item.key); });
        return {};
    }
    if (command.constructor.name === 'PutCommand' && input.TableName === 'rpgenius_data') {
        data[input.Item.key] = structuredClone(input.Item.data); writes.push(input.Item.key); return {};
    }
    throw new Error('Unexpected DB access: ' + command.constructor.name);
};
const assetPath = require.resolve('../asset_store');
const images = new Map();
require.cache[assetPath] = { id: assetPath, filename: assetPath, loaded: true, exports: {
    ready: Promise.resolve(), CATEGORY_NAMES: ['itemImage'], syncState: { status: 'done', checked: 0 },
    getLocalFilePath: (category, path) => images.has(category + '/' + path) ? '/isolated-image.png' : null,
    saveAsset: async (category, path, bytes) => { images.set(category + '/' + path, Buffer.from(bytes)); return { ok: true }; }
} };
const rpg = require('../rpgenius');
const records = () => ({ '@items': Object.fromEntries([first, second, other].map(item => [item.shopId, { max: 3, global: 5 }])) });
let userSaves = 0;
const user = { id: 'isolated-admin-record', name: 'admin-workflow-test', shopPurchases: records(), save: async () => { userSaves++; } };
rpg.getAllRPGUsers = async () => [user];
rpg.getUserByPrimaryId = async () => user;
const buyer = new rpg.RPGUser(user.name, 'isolated-buyer');
buyer.gold = 1000;
buyer.save = async () => {};
rpg.getRPGUserByName = async () => buyer;
// This test isolates shop/admin logic; character migration has its own real HTTP tests.
rpg.ensureCharacterAccount = async current => current;
rpg.getCharacterStore = () => ({ accountFor: () => ({ id: 'isolated-account', activeCharacterId: buyer.id, selectionRevision: 0 }) });

(async () => {
    await rpg.initRpgeniusData();
    data.ShopState = records();
    const express = require('express');
    const originalListen = express.application.listen;
    let http;
    express.application.listen = function(...args) { http = originalListen.apply(this, args); return http; };
    require('../server')();
    express.application.listen = originalListen;
    await once(http, 'listening');
    const origin = 'http://127.0.0.1:' + http.address().port;
    const payload = Buffer.from(JSON.stringify({ name: user.name, admin: true, exp: Date.now() + 60000 })).toString('base64url');
    const cookie = 'rpg_admin=' + payload + '.' + crypto.createHmac('sha256', process.env.ADMIN_SESSION_SECRET).update(payload).digest('base64url');
    const post = (path, body, authenticated = true) => fetch(origin + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(authenticated ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) });
    const reset = body => post('/api/admin/shop-limits/reset', body);
    try {
        assert.equal((await post('/api/admin/shop-limits/reset', { scope: 'all' }, false)).status, 401);
        for (const shopIds of [[], [null], ['missing'], [first.shopId, other.shopId]]) {
            const response = await reset({ scope: 'items', shopType: '일반', shopIds });
            assert.ok([400, 409].includes(response.status));
        }
        assert.equal(userSaves, 0, '전체 선택 검증이 끝나기 전에는 유저 기록을 변경하지 않는다');
        assert.equal(writes.length, 0);
        // 화면에서 선택한 ID를 보내므로 서버에서 상품 순서가 바뀌어도 그대로 처리한다.
        data.Shop.일반.reverse();
        const response = await reset({ scope: 'items', shopType: '일반', shopIds: [first.shopId, second.shopId, first.shopId] });
        assert.equal(response.status, 200);
        const out = await response.json();
        assert.equal(out.userUpdated, 1);
        assert.equal(out.globalUpdated, 2);
        assert.deepEqual(Object.keys(user.shopPurchases['@items']), [other.shopId]);
        assert.deepEqual(Object.keys(data.ShopState['@items']), [other.shopId]);
        const repeated = await reset({ scope: 'items', shopType: '일반', shopIds: [first.shopId] });
        assert.equal((await repeated.json()).userUpdated, 0);

        const body = { name: '테스트 패키지', rewards: [{ type: '골드', count: 20 }], shopType: '일반', price: { goods: 'garnet', amount: 100 }, purchaseScope: 'character', withImage: true };
        const created = await post('/api/admin/package/create', body);
        assert.equal(created.status, 200);
        const result = await created.json();
        assert.equal(data.Item[result.itemIndex].name, body.name);
        assert.equal(data.Item[result.itemIndex].pack, result.bundleIndex);
        assert.equal(data.Shop.일반[result.shopIndex].shopId, result.shopId);
        assert.equal(data.Shop.일반[result.shopIndex].purchaseScope, 'character');
        assert.equal((await post('/api/admin/package/create', body)).status, 409, '중복 등록으로 기존 아이템 이미지를 덮어쓰지 않는다');
        images.set('itemImage/번들/기존 이미지.png', Buffer.from('existing'));
        assert.equal((await post('/api/admin/package/create', { ...body, name: '기존 이미지' })).status, 409);
        assert.equal((await post('/api/admin/package/create', { ...body, name: '../경로' })).status, 400);
        const upload = await fetch(origin + '/api/admin/assets/upload?category=itemImage', { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'image/png', 'X-Asset-Path': encodeURIComponent('번들/테스트 패키지.png') }, body: Buffer.from('isolated-image') });
        assert.equal(upload.status, 200);
        assert.ok(images.has('itemImage/번들/테스트 패키지.png'));
        const title = rpg.getTitleDefs()[0];
        // 칭호 표시와 능력치를 분리해도 일반/특수 효과는 하나의 칭호만 따른다.
        const titleUser = new rpg.RPGUser('칭호테스트', 'isolated-title');
        titleUser.main_card = { id: 0, star: 9, type: '일반' };
        titleUser.titles = rpg.getTitleDefs().map(t => t.id);
        for (const field of [null, { worldBoss: true }]) {
            titleUser.field = field;
            for (const definition of rpg.getTitleDefs()) {
                titleUser.equippedTitle = definition.id; delete titleUser.statTitle;
                const expected = rpg.calculateUserStats(titleUser);
                titleUser.equippedTitle = definition.id === 'newbieSlayer' ? 'level200' : 'newbieSlayer';
                assert.equal(rpg.equipTitle(titleUser, definition.id, true), null);
                assert.equal(rpg.getEquippedTitleDef(titleUser).id, titleUser.equippedTitle);
                assert.equal(rpg.getTitleStatsDef(titleUser).id, definition.id);
                assert.deepEqual(rpg.calculateUserStats(titleUser), expected, definition.name + '의 능력치/특수 효과만 적용');
            }
        }
        titleUser.equippedTitle = 'newbieSlayer'; titleUser.statTitle = 'level200';
        rpg.equipTitle(titleUser, 'hoduFriend');
        assert.equal(titleUser.statTitle, 'level200', '표시 칭호를 바꿔도 별도 능력치 유지');
        rpg.equipTitle(titleUser, null);
        assert.equal(rpg.getEquippedTitleDef(titleUser), null);
        assert.equal(rpg.getTitleStatsDef(titleUser).id, 'level200', '표시 없이 능력치만 적용');
        rpg.equipTitle(titleUser, null, true);
        assert.equal(rpg.getTitleStatsDef(titleUser), null);
        rpg.equipTitle(titleUser, 'newbieSlayer');
        rpg.equipTitle(titleUser, 'newbieSlayer', true);
        assert.equal(titleUser.statTitle, undefined, '표시와 같은 칭호는 중복 적용하지 않음');
        titleUser.statTitle = 'level200'; titleUser.titles = ['newbieSlayer'];
        assert.equal(rpg.getTitleStatsDef(titleUser).id, 'newbieSlayer', '미보유 칭호 스탯 차단');

        buyer.titles = ['newbieSlayer', 'level200']; buyer.equippedTitle = 'newbieSlayer';
        let savedTitleUser;
        const originalSave = buyer.save;
        buyer.save = async () => { savedTitleUser = JSON.parse(JSON.stringify(buyer)); return { success: true }; };
        assert.equal((await post('/api/titles/equip', { id: 'level200', statsOnly: true }, false)).status, 401);
        for (const body of [{ id: 'missing', statsOnly: true }, { id: 'rainDefender', statsOnly: true }, { id: 'level200', statsOnly: 'true' }]) {
            assert.equal((await post('/api/titles/equip', body)).status, 400);
            assert.equal(buyer.statTitle, undefined);
        }
        const appliedTitle = await (await post('/api/titles/equip', { id: 'level200', statsOnly: true })).json();
        assert.equal(appliedTitle.equipped, 'newbieSlayer');
        assert.equal(appliedTitle.title.id, 'newbieSlayer', '프로필/랭킹 표시 칭호 유지');
        assert.equal(appliedTitle.statsTitle, 'level200');
        assert.equal(savedTitleUser.statTitle, 'level200', '능력치 칭호도 유저 저장에 포함');
        const titleList = await (await fetch(origin + '/api/titles', { headers: { Cookie: cookie } })).json();
        assert.equal(titleList.titles.find(t => t.id === 'level200').statsApplied, true);
        assert.equal(titleList.titles.find(t => t.id === 'newbieSlayer').equipped, true);
        const clearedTitle = await (await post('/api/titles/equip', { id: null, statsOnly: true })).json();
        assert.equal(clearedTitle.statsTitle, 'newbieSlayer', '해제 시 표시 칭호의 능력치로 복귀');
        assert.equal(savedTitleUser.statTitle, undefined);
        buyer.save = async () => ({ success: false });
        assert.equal((await post('/api/titles/equip', { id: 'level200', statsOnly: true })).status, 503);
        buyer.save = originalSave; buyer.titles = []; buyer.equippedTitle = null; delete buyer.statTitle;
        const rewardGroups = [
            [
                { type: '아이템', item_id: result.itemIndex, count: { min: 2, max: 3 } },
                { type: '캐릭터카드', card_id: 0, display_star: 7, card_type: '일반', skin: '테스트 아바타', count: 2 },
                { type: '아바타', fashion: '테스트 아바타', count: 1 },
                ...Object.entries({ 무기: 'weapon_id', 갑옷: 'armor_id', 장신구: 'accessory_id', 보조: 'support_id' }).map(([type, key]) => ({ type, [key]: 0, count: 1 })),
                { type: '펫', pet_id: 0, count: 1 },
                { type: '칭호', title_id: title.id, count: 1 }
            ],
            ['골드', '가넷', '포인트', '마일리지', '경험치'].map(type => ({ type, count: 5 }))
        ];
        for (const [index, rewards] of rewardGroups.entries()) {
            const response = await post('/api/admin/package/create', { name: '확장 패키지 ' + index, rewards, shopType: '패키지', price: { goods: 'gold', amount: 10 } });
            const created = await response.json();
            assert.equal(response.status, 200, JSON.stringify(created));
            assert.deepEqual(data.Bundle[created.bundleIndex], rewards.map(reward => ({ ...reward, count: typeof reward.count === 'object' ? reward.count : { min: reward.count, max: reward.count } })));
            const purchase = await post('/api/shop/buy', { shopType: '패키지', shopId: created.shopId, count: 1 });
            const granted = await purchase.json();
            assert.equal(purchase.status, 200, JSON.stringify(granted));
            assert.equal(granted.bundleGranted.length, rewards.length);
            if (index === 0) {
                const titleReward = granted.bundleGranted.find(reward => reward.type === 'title');
                assert.equal(titleReward.name, title.name + ' 칭호');
                assert.equal(titleReward.iconUrl, rpg.getTitleImageUrl(title.name));
                assert.ok(!titleReward.name.includes('🏅'));
            }
        }
        assert.ok([2, 3].includes(rpg.getInventoryItemCount(buyer, result.itemIndex)));
        assert.equal(buyer.inventory.card.length, 2);
        assert.ok(buyer.inventory.card.every(card => card.id === 0 && card.star === 6 && card.skin === '테스트 아바타'));
        assert.equal(buyer.inventory.equipment.length, 4);
        assert.equal(buyer.inventory.pet[0].id, 0);
        assert.ok(buyer.titles.includes(title.id));
        assert.ok(rpg.hasAvatar(buyer, '테스트 아바타'));
        assert.equal(buyer.gold, 985);
        for (const key of ['garnet', 'point', 'mileage', 'exp']) assert.equal(buyer[key], 5, key);
        const writesBeforeInvalid = writes.length;
        for (const reward of [
            { type: '골드', count: { min: 3, max: 2 } }, { type: '골드', count: 1.5 },
            { type: '칭호', title_id: 'missing', count: 1 }, { type: '칭호', title_id: title.id, count: 2 },
            { type: '무기', weapon_id: 999, count: 1 }, { type: '펫', pet_id: 999, count: 1 },
            { type: '아바타', fashion: 'missing', count: 1 },
            { type: '캐릭터카드', card_id: 0, display_star: 1, skin: '테스트 아바타', count: 1 },
            { type: '캐릭터카드', card_id: 0, display_star: 13, count: 1 }
        ]) {
            assert.equal((await post('/api/admin/package/create', { ...body, name: '잘못된 보상', withImage: false, rewards: [reward] })).status, 400, JSON.stringify(reward));
        }
        assert.equal(writes.length, writesBeforeInvalid, '잘못된 보상은 운영 데이터에 저장하지 않는다');
        const stoneIds = [data.Item.length, data.Item.length + 1];
        data.Item.push({ name: '빵귤 캐릭터 변환석', type: '사용', use: '변환', charId: 0 }, { name: '뭔마 캐릭터 변환석', type: '사용', use: '변환', charId: 1 });
        const originalItems = structuredClone(data.Item), originalShop = structuredClone(data.Shop);
        const pouch = addStonePouch(data.Item, data.Shop);
        assert.deepEqual(pouch.items.slice(0, -1), originalItems);
        assert.deepEqual(pouch.shop.패키지.slice(0, -1), originalShop.패키지);
        assert.deepEqual(pouch.shop.일반, originalShop.일반);
        assert.equal(addStonePouch(pouch.items, pouch.shop).changed, false, '재실행으로 중복 상품이나 새 구매 한도를 만들지 않는다');
        data.Item = pouch.items;
        data.Shop = pouch.shop;
        await rpg.loadRpgeniusDataEntry('Item');
        await rpg.loadRpgeniusDataEntry('Shop');
        buyer.point = 4400;
        buyer.save = async () => ({ success: true });
        const purchaseBody = { shopType: '패키지', shopId: pouch.product.shopId, count: 3 };
        const choosePath = '/api/inventory/items/' + pouch.itemId + '/choose';
        const detailPath = '/api/inventory/items/' + pouch.itemId + '/detail';
        const detail = async () => (await (await fetch(origin + detailPath, { headers: { Cookie: cookie } })).json()).detail;
        assert.equal((await post(choosePath, { itemId: stoneIds[0], version: 0 }, false)).status, 401);
        assert.equal((await post(choosePath, { itemId: stoneIds[0], version: 0 })).status, 400, '구매하지 않은 주머니는 수령 불가');
        const purchase = await post('/api/shop/buy', { ...purchaseBody, choices: [stoneIds[0], stoneIds[0], stoneIds[0]] });
        assert.equal(purchase.status, 200);
        const purchased = await purchase.json();
        assert.equal(purchased.bundleGranted, null);
        assert.deepEqual(purchased.choicePouch, { itemId: pouch.itemId, purchasedCount: 3 });
        assert.equal(buyer.point, 1100);
        assert.equal(rpg.getInventoryItemCount(buyer, pouch.itemId), 3);
        assert.equal(rpg.getInventoryItemCount(buyer, stoneIds[0]), 0, '구매 전 선택값을 보내도 변환석은 지급하지 않는다');
        assert.equal(buyer.shopPurchases['@items'][pouch.product.shopId].max, 3);
        assert.equal((await post('/api/shop/buy', { ...purchaseBody, count: 1 })).status, 400);
        const portraitUrl = (await detail()).choiceOptions[0].imageUrl;
        assert.ok(portraitUrl.endsWith('&portrait=1'), '선택창은 글자가 없는 캐릭터 원화를 사용한다');
        assert.equal((await fetch(origin + portraitUrl)).status, 401);
        const portraitResponse = await fetch(origin + portraitUrl, { headers: { Cookie: cookie } });
        assert.equal(portraitResponse.status, 200);
        assert.ok(portraitResponse.headers.get('content-type').startsWith('image/png'));
        assert.equal((await fetch(origin + '/card-image?name=..&portrait=1', { headers: { Cookie: cookie } })).status, 400);
        const snapshot = JSON.stringify(buyer.inventory);
        for (const body of [{ itemId: 9999, version: 0 }, { itemId: pouch.itemId, version: 0 }, { itemId: stoneIds[0], version: -1 }, { itemId: stoneIds[0], version: 1 }, { itemId: String(stoneIds[0]), version: 0 }]) {
            assert.ok([400, 409].includes((await post(choosePath, body)).status));
            assert.equal(JSON.stringify(buyer.inventory), snapshot);
        }
        for (const [version, itemId] of [stoneIds[0], stoneIds[1], stoneIds[1]].entries()) {
            const current = await detail();
            assert.equal(current.count, 3 - version, '창을 닫거나 새로고침해도 미개봉 수량 유지');
            assert.equal(current.choiceVersion, version);
            assert.deepEqual(current.choiceOptions.map(option => option.displayName), ['빵귤', '뭔마']);
            const response = await post(choosePath, { itemId, version });
            assert.equal(response.status, 200);
            const received = await response.json();
            assert.equal(received.remainingCount, 2 - version);
            assert.equal(received.reward.itemId, itemId);
            assert.equal(received.version, version + 1);
            const inventory = JSON.stringify(buyer.inventory);
            assert.deepEqual(await (await post(choosePath, { itemId, version })).json(), received, '응답 유실 후 재시도는 같은 결과만 반환');
            assert.equal(JSON.stringify(buyer.inventory), inventory);
        }
        assert.equal(rpg.getInventoryItemCount(buyer, stoneIds[0]), 1);
        assert.equal(rpg.getInventoryItemCount(buyer, stoneIds[1]), 2);
        assert.equal(rpg.getInventoryItemCount(buyer, pouch.itemId), 0);
        assert.equal((await post(choosePath, { itemId: stoneIds[0], version: 0 })).status, 409, '오래된 요청 재전송은 차단');
        assert.equal((await post(choosePath, { itemId: stoneIds[0], version: 3 })).status, 400);
        assert.equal(buyer.point, 1100, '수령 시 포인트와 구매 횟수를 다시 차감하지 않는다');
        buyer.shopPurchases = {};
        buyer.point = 3300;
        let saved, finish;
        const saveStarted = new Promise(resolve => { saved = resolve; });
        buyer.save = async () => { saved(); await new Promise(resolve => { finish = resolve; }); return { success: true }; };
        const ongoing = post('/api/shop/buy', { ...purchaseBody, count: 1 });
        await saveStarted;
        assert.equal((await post('/api/shop/buy', { ...purchaseBody, count: 1 })).status, 409);
        assert.equal((await post(choosePath, { itemId: stoneIds[0], version: 3 })).status, 409);
        finish();
        assert.equal((await ongoing).status, 200);
        assert.equal(buyer.point, 2200);
        buyer.save = async () => ({ success: false });
        assert.equal((await post(choosePath, { itemId: stoneIds[0], version: 3 })).status, 503, '저장 실패를 수령 성공으로 표시하지 않는다');
        const failedInventory = JSON.stringify(buyer.inventory);
        buyer.save = async () => ({ success: true });
        assert.equal((await post(choosePath, { itemId: stoneIds[0], version: 3 })).status, 200);
        assert.equal(JSON.stringify(buyer.inventory), failedInventory, '저장 재시도 시 보상 중복 없음');
        buyer.pendingAction = { type: '아이템선택', choices: [{ id: stoneIds[1], count: 1 }] };
        assert.match(await rpg.purchaseShopItem(buyer, '패키지', pouch.product.shopId, 2), /^✅/);
        assert.equal(buyer.pendingAction.choices[0].id, stoneIds[1]);
        assert.equal(rpg.getInventoryItemCount(buyer, pouch.itemId), 2);
        buyer.pendingAction = null;
        const beforeStoneCounts = stoneIds.map(id => rpg.getInventoryItemCount(buyer, id));
        for (const choice of [1, 2]) {
            assert.ok(!(await rpg.useItem(buyer, pouch.items[pouch.itemId].name, 1)).startsWith('❌'));
            assert.match(rpg.resolveWebItemUsePending(buyer, choice), /^✅/);
        }
        assert.equal(rpg.getInventoryItemCount(buyer, pouch.itemId), 0);
        assert.deepEqual(stoneIds.map(id => rpg.getInventoryItemCount(buyer, id)), beforeStoneCounts.map(count => count + 1));
        const awakenedCard = { id: 1, star: 11, type: '각성', specter: true, awakeningSpecter: true };
        buyer.inventory.card = [structuredClone(awakenedCard)];
        const stonesBeforeUse = rpg.getInventoryItemCount(buyer, stoneIds[0]);
        const used = await post('/api/inventory/items/' + stoneIds[0] + '/use', { count: 1 });
        assert.equal(used.status, 200);
        const pending = (await used.json()).pending;
        assert.equal(pending.options.length, 1);
        assert.equal(pending.options[0].card.type, '각성');
        assert.equal(pending.options[0].card.star, 11);
        assert.ok(pending.options[0].iconUrl, '각성 카드 선택창에도 카드 이미지를 표시한다');
        const converted = await post('/api/inventory/item-use/resolve', { choice: pending.options[0].value });
        assert.equal(converted.status, 200);
        const target = (await converted.json()).result.target;
        assert.equal(target.before.name, '뭔마'); assert.equal(target.after.name, '빵귤');
        assert.equal(target.after.type, '각성'); assert.equal(target.after.starText, target.before.starText);
        assert.ok(target.after.imageUrl, '변환 결과에도 각성 카드 이미지를 표시한다');
        assert.deepEqual(buyer.inventory.card, [{ ...awakenedCard, id: 0 }]);
        assert.equal(rpg.getInventoryItemCount(buyer, stoneIds[0]), stonesBeforeUse - 1);
        assert.equal((await post('/api/inventory/item-use/resolve', { choice: 1 })).status, 400);
        assert.equal(rpg.getInventoryItemCount(buyer, stoneIds[0]), stonesBeforeUse - 1);

        buyer.isAdmin = true;
        const slots = { 무기: 'weapon', 모자: 'hat', 갑옷: 'armor', 하의: 'pants', 신발: 'shoes', 장신구: 'accessory', 보조: 'support', 아티팩트: 'artifact' };
        const gearProducts = Object.entries(slots).map(([type, slot]) => ({
            shopId: catalog.newShopItemId(), type, [slot + '_id']: 0, count: 2, price: { goods: 'gold', amount: 3 }
        }));
        const loadShop = async () => (await fetch(origin + '/api/data/Shop', { headers: { Cookie: cookie } })).json();
        const saveShop = async (snapshot, products) => fetch(origin + '/api/data/Shop', {
            method: 'PUT', headers: { Cookie: cookie, 'Content-Type': 'application/json' },
            body: JSON.stringify({ revision: snapshot.revision, data: { ...snapshot.data, 장비: products } })
        });
        const shop = await loadShop();
        assert.equal((await saveShop(shop, gearProducts)).status, 200);
        const savedGear = await loadShop();
        assert.deepEqual(savedGear.data.장비, gearProducts);
        for (const invalid of [{ type: '아이템', artifact_id: 0 }, { type: '무기', weapon_id: 999 }, { type: '무기', count: 0 }]) {
            assert.equal((await saveShop(savedGear, [{ ...gearProducts[0], ...invalid }])).status, 400);
        }
        assert.deepEqual((await loadShop()).data.장비, gearProducts);
        const listed = (await (await fetch(origin + '/api/shop', { headers: { Cookie: cookie } })).json()).shop.장비;
        const goldBefore = buyer.gold;
        for (const [index, product] of gearProducts.entries()) {
            const slot = slots[product.type];
            assert.equal(listed[index].display.name, '[' + data.Equipment[slot][0].rarity + '] ' + slot + ' x2');
            const before = buyer.inventory.equipment.length;
            assert.equal((await post('/api/shop/buy', { shopType: '장비', shopId: product.shopId, count: 2 })).status, 200);
            const granted = buyer.inventory.equipment.slice(before);
            assert.equal(granted.length, 4);
            assert.ok(granted.every(e => e.type === slot && e.id === 0));
            if (slot === 'artifact') {
                assert.equal(new Set(granted.map(e => e.uid)).size, 4);
                assert.ok(granted.every(e => e.artifact.options.length === 3));
            }
        }
        assert.equal(buyer.gold, goldBefore - 6 * gearProducts.length);
        data.Shop.장비[0].weapon_id = 999;
        const beforeInvalid = [buyer.gold, buyer.inventory.equipment.length];
        assert.equal((await post('/api/shop/buy', { shopType: '장비', shopId: gearProducts[0].shopId })).status, 400);
        assert.deepEqual([buyer.gold, buyer.inventory.equipment.length], beforeInvalid);
        console.log('admin_shop_actions.test.js: OK (관리자 인증, 선택 초기화, 패키지, 칭호, 변환석, 장비 8종 등록 및 구매)');
    } finally { await new Promise(resolve => http.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
