'use strict';

// node --env-file=.env --env-file=.env.local scripts/register_winter_express.js [--apply]
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, GetCommand, TransactWriteCommand } = require('@aws-sdk/lib-dynamodb');
const { newShopItemId, readShopCatalog } = require('../shop_catalog');

const item = (name, count = 1) => ({ name, count });
const card = (star, card_type, count = 1) => ({ type: '캐릭터카드', display_star: star, card_type, count });
const hell = count => item('헬 초대장', count);
const pack = (number, price, max, rewards) => ({ name: '겨울1차업데이트기념패키지' + number, price, max, rewards });
const packages = [
    pack(1, 330, 3, [card(8, '일반'), hell(100), item('거래권', 5)]),
    pack(2, 550, 3, [card(8, '전직'), card(7, '전직', 3), hell(200), item('8성 보호 카드')]),
    pack(3, 1100, 3, [card(8, '각성', 3), card(7, '각성', 3), hell(300), item('9성 보호 카드'), item('카드 전송기'), item('장비 전송기')]),
    pack(4, 3300, 2, [card(9, '각성', 1), card(9, '전직', 2), card(9, '일반', 3), item('9성 보호 카드'), item('찬란한 지옥 열쇠'), { type: '가넷', count: 500 }]),
    pack(5, 5500, 2, [card(10, '일반', 2), item('거래권', 20), item('카드 전송기', 3)]),
    { name: '부캐육성패키지', price: 110, max: 5, rewards: [item('경험치 획득의 비약 IV', 3), item('익명 지렁이', 200)] },
    { name: '골획패키지', price: 110, max: 5, rewards: [item('골드 획득의 비약', 5), item('황금 주머니', 50)] }
];
const ticket = '101레벨 점핑권';
const potion = amount => item(amount + '경험치비약');
const gear = (slot, name, level) => ({ type: '장비', slot, name, level });
const gem = item('하급 고유의 보석');
const title = title_id => ({ type: '칭호', title_id });
const milestones = [
    [1, [item(ticket)], []],
    [101, [card(9, '전직'), gear('weapon', '운명의 아이온', 10), potion(8000000)], [card(9, '일반'), potion(8000000)]],
    [111, [gem, gear('hat', '천리안의 왕관', 9), potion(16000000)], [card(9, '일반'), potion(16000000)]],
    [121, [gem, gear('armor', '가이아의 보루', 9), potion(32000000)], [card(9, '일반'), potion(32000000)]],
    [131, [gem, gear('pants', '불멸하는 업화의 하의', 9), potion(48000000)], [item('9성 보호 카드'), potion(48000000)]],
    [141, [item('지정 캐릭터 변환석 주머니'), gear('shoes', '폭풍을 걷는 발걸음', 9), potion(64000000), hell(300)], [item('소원의 돌'), potion(64000000), hell(300)]],
    [151, [item('지옥 열쇠')], [item('화려한 지옥 열쇠')]],
    [161, [item('지옥 열쇠')], [item('화려한 지옥 열쇠'), title('megaBurning')]]
];
const complete = [title('burning'), ...['유생', '신성한 유생', '루킴'].map(name => item(name + '의 축복 사용권 (30일)')), hell(500)];

function prepare(before) {
    if (!Array.isArray(before.Item) || !Array.isArray(before.Bundle) || !Array.isArray(before.Shop?.패키지)) throw Error('운영 상점 목록을 확인해주세요.');
    const after = structuredClone(before);
    const add = definition => {
        if (!after.Item.some(it => it?.name === definition.name)) after.Item.push(definition);
    };
    add({ name: ticket, type: '사용', use: '101레벨점핑', accountScope: 'character', no_trade: true, desc: '100레벨 이하에서 사용하면 즉시 101레벨이 된다. 101레벨 이상이면 100가넷을 획득한다.' });
    for (const amount of [16000000, 32000000, 48000000, 64000000]) {
        add({ name: potion(amount).name, type: '소모품', no_trade: true, use_func: [{ type: '경험치획득', amount }], desc: '사용 시 경험치를 ' + amount.toLocaleString('ko-KR') + ' 획득한다.' });
    }
    function resolve(reward) {
        if (!reward.name) return { ...reward };
        if (reward.type === '장비') {
            const id = after.Equipment[reward.slot]?.findIndex(it => it?.name === reward.name);
            if (!(id >= 0)) throw Error('운영 장비가 없습니다: ' + reward.name);
            return { type: '장비', slot: reward.slot, id, level: reward.level };
        }
        const id = after.Item.findIndex(it => it?.name === reward.name);
        if (id < 0) throw Error('운영 구성품이 없습니다: ' + reward.name);
        return { type: '아이템', item_id: id, count: reward.count };
    }
    for (const def of packages) {
        let id = after.Item.findIndex(it => it?.name === def.name);
        if (id < 0) {
            id = after.Item.length;
            after.Item.push({ name: def.name, type: '번들', no_trade: true, pack: after.Bundle.length, desc: '구매 즉시 구성품을 획득한다.' });
            after.Bundle.push(def.rewards.map(resolve));
        }
        if (!Object.values(after.Shop).flat().some(it => it.type === '아이템' && it.item_id === id)) {
            after.Shop.패키지.push({ shopId: newShopItemId(), contentKey: 'winter-2026', type: '아이템', item_id: id, count: 1,
                purchaseScope: 'account', price: { goods: 'point', amount: def.price }, limits: { max: def.max } });
        }
    }
    readShopCatalog(after.Shop);
    if (before.WinterExpress === undefined) after.WinterExpress = {
        stages: milestones.map(([level, express, hyper]) => ({ level, express: express.map(resolve), hyper: hyper.map(resolve) })),
        complete: complete.map(resolve)
    };
    return after;
}

async function main() {
    const db = DynamoDBDocumentClient.from(new DynamoDBClient({ region: process.env.AWS_REGION || 'ap-northeast-2',
        credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || process.env.AWS_SECRET_KEY_ID, sessionToken: process.env.AWS_SESSION_TOKEN } }));
    const keys = ['Item', 'Bundle', 'Shop', 'Equipment', 'WinterExpress'];
    const record = key => ({ TableName: 'rpgenius_data', Key: { key } });
    const read = async key => (await db.send(new GetCommand({ ...record(key), ConsistentRead: true }))).Item?.data;
    const before = Object.fromEntries(await Promise.all(keys.map(async key => [key, await read(key)])));
    const after = prepare(before), changed = keys.filter(key => !isDeepStrictEqual(before[key], after[key]));
    console.log(JSON.stringify({ changed, addedItems: after.Item.slice(before.Item.length).map(it => it.name), products: after.Shop.패키지.slice(before.Shop.패키지.length).map(it => [after.Item[it.item_id].name, it.price.amount, it.limits.max]) }));
    if (!changed.length || !process.argv.includes('--apply')) return;
    const backup = path.join(os.tmpdir(), 'winter-express-before-' + Date.now() + '.json');
    fs.writeFileSync(backup, JSON.stringify(before), { flag: 'wx' });
    await db.send(new TransactWriteCommand({ TransactItems: keys.map(key => {
        if (before[key] === undefined) return { Put: { TableName: 'rpgenius_data', Item: { key, data: after[key] }, ConditionExpression: 'attribute_not_exists(#key)', ExpressionAttributeNames: { '#key': 'key' } } };
        const guard = { ...record(key), ConditionExpression: '#data = :before', ExpressionAttributeNames: { '#data': 'data' }, ExpressionAttributeValues: { ':before': before[key] } };
        return changed.includes(key) ? { Update: { ...guard, UpdateExpression: 'SET #data = :after', ExpressionAttributeValues: { ':before': before[key], ':after': after[key] } } } : { ConditionCheck: guard };
    }) }));
    for (const key of keys) if (!isDeepStrictEqual(await read(key), after[key])) throw Error('등록 후 확인이 필요합니다: ' + key);
    console.log('변경 후 운영 데이터 확인 완료. 백업 ' + backup);
}

module.exports = { prepare, packages };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
