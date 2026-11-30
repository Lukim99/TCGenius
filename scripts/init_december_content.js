'use strict';

// node --env-file=.env.local scripts/init_december_content.js [--apply]
const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, GetCommand, TransactWriteCommand } = require('@aws-sdk/lib-dynamodb');

const orbs = [
    { previous: '[11월]보주 상자', name: '[12월]헬 초대장 고급 구슬', count: 600, sellPrice: 60000000 },
    { previous: '[11월]11강 장비강화권 상자', name: '[12월]헬 초대장 구슬', count: 300, sellPrice: 30000000 }
];

function prepare(before) {
    const { Item, Bundle, Pack } = structuredClone(before);
    const ticketId = Item.findIndex(item => item?.name === '헬 초대장');
    const lockbox = Item.find(item => item?.name === '봉인된 자물쇠');
    const rewards = Pack[lockbox?.pack];
    if (ticketId < 0 || !Array.isArray(rewards) || !Array.isArray(Bundle)) throw new Error('헬 초대장과 자물쇠 운영 구성을 확인해주세요.');
    for (const { previous, name, count, sellPrice } of orbs) {
        const slots = rewards.filter(reward => reward?.type === '아이템' && [previous, name].includes(Item[reward.item_id]?.name));
        if (slots.length !== 1) throw new Error('이달의 아이템 슬롯을 확인해주세요: ' + name);
        let id = Item.findIndex(item => item?.name === name);
        if (id < 0) {
            id = Item.length;
            Item.push({ name, type: '번들', pack: Bundle.length, sellPrice, desc: '사용 시 헬 초대장 ' + count + '장을 획득한다.' });
            Bundle.push([{ type: '아이템', item_id: ticketId, count: { min: count, max: count } }]);
        }
        slots[0].item_id = id;
    }
    return { Item, Bundle, Pack };
}

async function main() {
    const db = DynamoDBDocumentClient.from(new DynamoDBClient({
        region: process.env.AWS_REGION || 'ap-northeast-2',
        credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || process.env.AWS_SECRET_KEY_ID, sessionToken: process.env.AWS_SESSION_TOKEN }
    }));
    const keys = ['Item', 'Bundle', 'Pack'];
    const record = key => ({ TableName: 'rpgenius_data', Key: { key } });
    const read = async key => (await db.send(new GetCommand({ ...record(key), ConsistentRead: true }))).Item?.data;
    const before = Object.fromEntries(await Promise.all(keys.map(async key => [key, await read(key)])));
    const after = prepare(before);
    const changed = keys.filter(key => !isDeepStrictEqual(before[key], after[key]));
    const rewards = after.Pack[after.Item.find(item => item?.name === '봉인된 자물쇠').pack];
    console.log(JSON.stringify({ changed, monthly: orbs.map(({ name }) => {
        const id = after.Item.findIndex(item => item?.name === name);
        return { id, ...after.Item[id], contents: after.Bundle[after.Item[id].pack], slot: rewards.find(reward => reward.item_id === id) };
    }) }, null, 2));
    if (!process.argv.includes('--apply') || !changed.length) return;
    const dir = path.join(__dirname, '../output/december-monthly');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'before-' + Date.now() + '.json'), JSON.stringify(before), { flag: 'wx' });
    await db.send(new TransactWriteCommand({ TransactItems: keys.map(key => {
        const guard = { ...record(key), ConditionExpression: '#data = :before', ExpressionAttributeNames: { '#data': 'data' }, ExpressionAttributeValues: { ':before': before[key] } };
        return changed.includes(key)
            ? { Update: { ...guard, UpdateExpression: 'SET #data = :after', ExpressionAttributeValues: { ...guard.ExpressionAttributeValues, ':after': after[key] } } }
            : { ConditionCheck: guard };
    }) }));
    for (const key of keys) if (!isDeepStrictEqual(await read(key), after[key])) throw new Error('운영 등록 후 데이터가 달라졌습니다: ' + key);
    console.log('12월 구슬과 자물쇠 보상 등록 완료');
}

module.exports = { prepare };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
