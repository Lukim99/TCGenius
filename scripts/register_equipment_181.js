'use strict';

// 드랍 풀과 상자 필터 배포 후 node --env-file=.env.local scripts/register_equipment_181.js --apply 로 등록한다.
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, GetCommand, UpdateCommand } = require('@aws-sdk/lib-dynamodb');
const { isDeepStrictEqual } = require('node:util');
const { definitions } = require('../transcend_equipment');

async function main() {
    const db = DynamoDBDocumentClient.from(new DynamoDBClient({
        region: process.env.AWS_REGION || 'ap-northeast-2',
        credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || process.env.AWS_SECRET_KEY_ID,
            sessionToken: process.env.AWS_SESSION_TOKEN }
    }));
    const key = { TableName: 'rpgenius_data', Key: { key: 'Equipment' } };
    const read = async () => (await db.send(new GetCommand({ ...key, ConsistentRead: true }))).Item.data;
    const before = await read();
    const names = { '#data': 'data' }, values = { ':before': before }, updates = [], added = [];
    for (const [type, list] of Object.entries(definitions)) {
        const missing = list.filter(x => x.requireLevel === 181 && !before[type].some(old => old?.name === x.name));
        if (!missing.length) continue;
        names['#' + type] = type;
        values[':' + type] = missing;
        updates.push(`#data.#${type} = list_append(#data.#${type}, :${type})`);
        added.push([type, missing]);
    }
    console.log('신규 등록 대상', added.reduce((n, [, items]) => n + items.length, 0));
    if (!updates.length || !process.argv.includes('--apply')) return;
    await db.send(new UpdateCommand({ ...key, UpdateExpression: 'SET ' + updates.join(', '), ConditionExpression: '#data = :before',
        ExpressionAttributeNames: names, ExpressionAttributeValues: values }));
    const after = await read();
    for (const [type, items] of added) {
        if (!isDeepStrictEqual(items, after[type].slice(before[type].length, before[type].length + items.length))) throw Error('등록 결과가 일치하지 않습니다: ' + type);
    }
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
