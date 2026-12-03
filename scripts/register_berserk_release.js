'use strict';

// node --env-file=.env --env-file=.env.local scripts/register_berserk_release.js [--apply]
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, GetCommand, TransactWriteCommand } = require('@aws-sdk/lib-dynamodb');
const { newShopItemId, readShopCatalog } = require('../shop_catalog');

const specter = require('../DB/RPGenius/Specter.json').specters.find(entry => entry.type === '광폭');
const item = (name, count = 1) => ({ name, count });
const card = (display_star, card_type, count = 1) => ({ type: '캐릭터카드', display_star, card_type, count });
const packages = [
    { name: '미니광폭패키지', price: 110, rewards: [card(5, '광폭'), item('광폭 캐릭터 변환석')] },
    { name: '광폭출시기념패키지1', price: 330, rewards: [card(6, '광폭'), item('광폭 캐릭터 변환석', 3), { type: '가넷', count: 100 }] },
    { name: '광폭출시기념패키지2', price: 550, rewards: [item('광폭의 결정'), card(8, '각성'), card(8, '전직'), card(8, '일반')] },
    { name: '광폭출시기념패키지3', price: 1100, rewards: [card(8, '광폭', 2), item('8성 보호 카드'), item('카드 전송기')] }
];

function prepare(before) {
    if (![before.Item, before.Bundle, before.Shop?.포인트, before.Shop?.패키지].every(Array.isArray)) throw Error('운영 아이템, 꾸러미와 상점을 확인해주세요.');
    const after = structuredClone(before);
    const idOf = name => after.Item.findIndex(entry => entry?.name === name);
    function list(tab, itemId, price, limit) {
        if (Object.values(after.Shop).flat().some(entry => entry.type === '아이템' && entry.item_id === itemId)) return;
        // 현재 운영 서버에서도 겨울 상품의 카드 공간 검사와 결제 동시성 보호를 적용한다.
        after.Shop[tab].push({ shopId: newShopItemId(), contentKey: 'winter-2026', type: '아이템', item_id: itemId, count: 1,
            price: { goods: 'point', amount: price }, ...(limit && { purchaseScope: 'account', limits: { max: limit } }) });
    }
    if (idOf(specter.name) < 0) after.Item.push({ name: specter.name, type: '사용', use: '스펙터', specter: specter.name, no_trade: true,
        desc: '일반·전직·각성 카드에 각인하면 광폭 스킬 ‘광폭모드’를 사용할 수 있습니다. 12초간 공격력이 15% 증가합니다. (쿨타임 60초)' });
    list('포인트', idOf(specter.name), 2000);
    for (const pack of packages) {
        if (idOf(pack.name) < 0) {
            const rewards = pack.rewards.map(entry => {
                if (!entry.name) return { ...entry };
                const id = idOf(entry.name);
                if (id < 0) throw Error('운영 구성품이 없습니다: ' + entry.name);
                return { type: '아이템', item_id: id, count: entry.count };
            });
            after.Item.push({ name: pack.name, type: '번들', no_trade: true, pack: after.Bundle.length, desc: '구매 즉시 구성품을 획득합니다.' });
            after.Bundle.push(rewards);
        }
        list('패키지', idOf(pack.name), pack.price, 3);
    }
    readShopCatalog(after.Shop);
    return after;
}

async function main() {
    const db = DynamoDBDocumentClient.from(new DynamoDBClient({ region: process.env.AWS_REGION || 'ap-northeast-2',
        credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || process.env.AWS_SECRET_KEY_ID, sessionToken: process.env.AWS_SESSION_TOKEN } }));
    const keys = ['Item', 'Bundle', 'Shop'];
    const record = key => ({ TableName: 'rpgenius_data', Key: { key } });
    const read = async key => (await db.send(new GetCommand({ ...record(key), ConsistentRead: true }))).Item?.data;
    const before = Object.fromEntries(await Promise.all(keys.map(async key => [key, await read(key)])));
    const after = prepare(before), changed = keys.filter(key => !isDeepStrictEqual(before[key], after[key]));
    console.log(JSON.stringify({ changed, addedItems: after.Item.slice(before.Item.length).map(it => it.name), products: after.Shop.패키지.slice(before.Shop.패키지.length).map(it => [after.Item[it.item_id].name, it.price.amount, it.limits.max]) }));
    if (!changed.length || !process.argv.includes('--apply')) return;
    const backup = path.join(os.tmpdir(), 'berserk-release-before-' + Date.now() + '.json');
    fs.writeFileSync(backup, JSON.stringify(before), { flag: 'wx' });
    await db.send(new TransactWriteCommand({ TransactItems: keys.map(key => {
        const guard = { ...record(key), ConditionExpression: '#data = :before', ExpressionAttributeNames: { '#data': 'data' }, ExpressionAttributeValues: { ':before': before[key] } };
        return changed.includes(key) ? { Update: { ...guard, UpdateExpression: 'SET #data = :after', ExpressionAttributeValues: { ':before': before[key], ':after': after[key] } } } : { ConditionCheck: guard };
    }) }));
    for (const key of keys) if (!isDeepStrictEqual(await read(key), after[key])) throw Error('등록 후 확인이 필요합니다: ' + key);
    console.log('변경 후 운영 데이터 확인 완료. 백업 ' + backup);
}

module.exports = { prepare, packages };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
