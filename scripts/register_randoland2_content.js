'use strict';

// node --env-file=.env.local scripts/register_randoland2_content.js [--apply]
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, GetCommand, UpdateCommand } = require('@aws-sdk/lib-dynamodb');
const { isDeepStrictEqual } = require('node:util');
const accessory = require('../DB/RPGenius/Equipment.json').accessory.find(item => item.name === '야화 시그니처 칵테일');

async function main() {
    const db = DynamoDBDocumentClient.from(new DynamoDBClient({
        region: process.env.AWS_REGION || 'ap-northeast-2',
        credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID,
            secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || process.env.AWS_SECRET_KEY_ID,
            sessionToken: process.env.AWS_SESSION_TOKEN }
    }));
    const key = { TableName: 'rpgenius_data', Key: { key: 'Equipment' } };
    const read = async () => (await db.send(new GetCommand({ ...key, ConsistentRead: true }))).Item?.data;
    const equipment = await read(), previous = equipment?.accessory;
    if (!Array.isArray(previous)) throw new Error('운영 장신구 목록을 읽을 수 없습니다.');
    if (previous.some(item => item?.name === accessory.name)) return console.log('이미 등록된 장신구입니다.');
    if (Object.values(equipment).flat().some(item => item?.passive_id === accessory.passive_id)) throw new Error('취기 패시브 ID가 이미 사용 중입니다.');
    if (!process.argv.includes('--apply')) return console.log('등록 예정:', accessory.name);
    await db.send(new UpdateCommand({ ...key,
        UpdateExpression: 'SET #data.#acc = list_append(#data.#acc, :new)',
        ConditionExpression: '#data = :previous',
        ExpressionAttributeNames: { '#data': 'data', '#acc': 'accessory' },
        ExpressionAttributeValues: { ':previous': equipment, ':new': [accessory] }
    }));
    if (!isDeepStrictEqual((await read()).accessory[previous.length], accessory)) throw new Error('신규 장신구 읽기 검증 실패');
    console.log('등록 확인:', accessory.name, previous.length);
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
