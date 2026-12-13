'use strict';

const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DynamoDBDocumentClient } = require('@aws-sdk/lib-dynamodb');
const AWS = require('aws-sdk');
const { KEY_NAME, KEY_DEFINITION, DEFAULT_CONFIG } = require('../point_mine_config');
const { validateConfig, oreDistribution } = require('../point_mine_event');
const { newShopItemId, shopCatalogRevision } = require('../shop_catalog');

// 기존 서버와 RPGUser를 실행한다. AWS 경계만 메모리로 대체하며 환경 파일은 읽지 않는다.
AWS.S3 = class { listObjectsV2() { return { promise: async () => ({ Contents: [] }) }; } };
const fixture = { id: 'mine-test-id', name: '광산테스트', code: 'MINE-TEST-ONLY', _get: 1, avatarMigrated: true, logged_in: [], logged_in_agent: [], need_character_card_select: false };
const itemData = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'DB/RPGenius/Item.json'), 'utf8'));
for (const item of [KEY_DEFINITION, ...DEFAULT_CONFIG.rewards.map(({ name }) => ({ name, type: '가챠' }))]) if (!itemData.some(entry => entry?.name === item.name)) itemData.push(item);
const keyId = itemData.findIndex(item => item?.name === KEY_NAME);
let writes = [];
DynamoDBDocumentClient.prototype.send = async command => {
    const input = command.input;
    if (command.constructor.name === 'GetCommand') {
        if (input.TableName !== 'rpgenius_data') return {};
        const key = input.Key.key;
        const file = path.join(__dirname, '..', 'DB/RPGenius', key + '.json');
        const data = key === 'Item' ? itemData : key === 'PointMine' ? DEFAULT_CONFIG : fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
        return { Item: { key, data: structuredClone(data) } };
    }
    if (command.constructor.name === 'ScanCommand') return { Items: input.TableName === 'rpgenius_user' ? [structuredClone(fixture)] : [] };
    if (['UpdateCommand', 'PutCommand', 'TransactWriteCommand'].includes(command.constructor.name)) {
        writes.push(structuredClone(input)); return {};
    }
    throw new Error('Unexpected isolated command: ' + command.constructor.name);
};
const rpg = require('../rpgenius');
const startServer = require('../server');
let server, base, cookie;
async function request(action, data, authenticated = true) {
    const response = await fetch(base + '/api/point-mine' + (action ? '/' + action : ''), { method: data ? 'POST' : 'GET', headers: { ...(authenticated ? { Cookie: cookie } : {}), ...(data ? { 'Content-Type': 'application/json' } : {}) }, body: data ? JSON.stringify(data) : undefined });
    return { status: response.status, data: await response.json() };
}
async function setState(changes = {}) {
    const user = await rpg.getRPGUserByName(fixture.name);
    Object.assign(user, changes); await user.save(); return user;
}
before(async () => {
    await rpg.initRpgeniusData();
    process.env.PORT = '0'; server = startServer();
    await new Promise(resolve => server.on('listening', resolve));
    base = 'http://127.0.0.1:' + server.address().port;
    const login = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: fixture.name, code: fixture.code }) });
    assert.equal(login.status, 200); cookie = login.headers.get('set-cookie').split(';')[0];
});
beforeEach(async () => {
    Object.assign(rpg.getDataCache('PointMine'), structuredClone(DEFAULT_CONFIG));
    await setState({ pointMine: null, pointMineDropDaily: null, songpyeonDropDaily: { date: '2026-10-10', count: 10 }, yutEvent: { position: 7, laps: 3, bonusRoll: true },
        main_card: { id: 0, star: 6, type: '일반' }, level: 1, hp: 1000000000, mp: 1000000000,
        inventory: { item: [{ id: keyId, count: 20 }], card: [], equipment: [], pet: [] } });
    writes = [];
});
after(() => new Promise(resolve => server.close(resolve)));

test('종료된 광산은 모든 행동을 차단하고 기존 계정 진행과 재고를 유지한다', async () => {
    assert.equal((await request('', undefined, false)).status, 401);
    const user = await setState({ pointMine: { points: 100, pickaxes: [{ uid: 'saved' }] } });
    const before = structuredClone({ pointMine: user.pointMine, inventory: user.inventory });
    const html = await (await fetch(base + '/', { headers: { Cookie: cookie } })).text();
    assert.match(html, /data-page="자정의 선물 우체국"/);
    assert.doesNotMatch(html, /data-page="포인트 광산"/);
    writes = [];
    assert.equal((await request('')).status, 410);
    for (const action of ['open', 'equip', 'mine', 'repair', 'sell', 'exchange']) assert.equal((await request(action, {})).status, 410);
    const current = await rpg.getRPGUserByName(fixture.name);
    assert.deepEqual({ pointMine: current.pointMine, inventory: current.inventory }, before);
    assert.equal(writes.length, 0);
});

test('이전 상점에 남아 있는 두 가지 열쇠 상품도 구매할 수 없다', async () => {
    const user = await setState({ point: 1000, gold: 1000 });
    const products = [['일반', newShopItemId(), 'gold'], ['포인트', newShopItemId(), 'point']];
    const current = rpg.getDataCache('Shop');
    const data = Object.fromEntries(products.map(([tab, shopId, goods]) => [tab, [
        { type: '아이템', shopId, item_id: keyId, count: 1, price: { goods, amount: 100 } }
    ]]));
    await rpg.saveRpgeniusDataEntry('Shop', data, { revision: shopCatalogRevision(current) });
    for (const [tab] of products) assert.match(await rpg.purchaseShopItem(user, tab, data[tab][0].shopId, 1), /종료된 이벤트/);
    assert.equal(user.gold, 1000);
    assert.equal(user.point, 1000);
    assert.equal(rpg.getInventoryItemCount(user, keyId), 20);
});

test('원본의 전용 광물·황금 제한과 운영 설정 검증', () => {
    assert.equal(validateConfig(DEFAULT_CONFIG), DEFAULT_CONFIG);
    for (const type of DEFAULT_CONFIG.pickaxes) {
        const ores = oreDistribution(DEFAULT_CONFIG, type);
        assert.ok(ores.length > 0);
        assert.ok(ores.every(ore => !ore.exactPickaxe || ore.exactPickaxe === type.id));
        if (type.id === 'gold') assert.ok(!ores.some(ore => ore.id === 'jade'));
    }
    for (const edit of [config => { config.rewards[0].cost = -1; }, config => { config.mineIntervalMs = 0; }, config => { config.pickaxes[0].weight = 0; }]) {
        const config = structuredClone(DEFAULT_CONFIG); edit(config); assert.throws(() => validateConfig(config));
    }
});
