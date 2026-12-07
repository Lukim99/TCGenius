'use strict';

// Explicit operation: node --env-file=.env --env-file=.env.local scripts/update_december_balance.js [--apply]
const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, GetCommand, TransactWriteCommand } = require('@aws-sdk/lib-dynamodb');
const patch = require('./december_equipment_patch.json');
const { specters } = require('../DB/RPGenius/Specter.json');
const newSpecters = ['종말 유예', '별똥별', '송곳', '불침번', '적색 점화', '최후의 연료'];

function update(record, path, [old, value]) {
    const [group, field] = path.split('.');
    const target = field ? record[group] : record, key = field || group;
    if (target?.[key] === value) return;
    if ((target?.[key] ?? null) !== old) throw Error(record.name + ' 운영 값이 변경되었습니다 (' + path + ').');
    if (field) (record[group] ||= {})[key] = value;
    else record[key] = value;
}

function prepare(before) {
    const after = structuredClone(before);
    const equipment = Object.values(after.Equipment).flat().filter(Boolean);
    for (const [name, fields] of Object.entries(patch.equipment)) {
        const matches = equipment.filter(item => item.name === name);
        if (matches.length !== 1) throw Error('운영 장비 확인 필요: ' + name);
        for (const [field, values] of Object.entries(fields)) update(matches[0], field, values);
    }
    for (const item of equipment) {
        for (const [tier, values] of Object.entries(patch.sets[item.set] || {})) update(item, 'setEffects.' + tier, values);
    }
    const mode = after.Item.find(item => item?.name === '광폭모드 스펙터');
    if (!mode) throw Error('광폭모드 스펙터를 찾을 수 없습니다.');
    mode.desc = mode.desc.replace(' (쿨타임 60초)', '');
    for (const base of newSpecters) {
        const name = base + ' 스펙터', def = specters.find(s => s.name === name);
        const existing = after.Item.filter(item => item?.name === name);
        if (existing.length > 1 || existing.length && existing[0].use !== '스펙터') throw Error('운영 아이템 확인 필요: ' + name);
        if (!existing.length) after.Item.push({ name, type: '사용', use: '스펙터', specter: name, accountScope: 'character', no_trade: true,
            desc: def.type + ' 스펙터. ' + def.desc });
    }
    return after;
}

async function main() {
    const db = DynamoDBDocumentClient.from(new DynamoDBClient({ region: 'ap-northeast-2', credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_KEY_ID, sessionToken: process.env.AWS_SESSION_TOKEN
    } }));
    const record = key => ({ TableName: 'rpgenius_data', Key: { key } });
    const read = async key => (await db.send(new GetCommand({ ...record(key), ConsistentRead: true }))).Item.data;
    const keys = ['Equipment', 'Item'];
    const before = Object.fromEntries(await Promise.all(keys.map(async key => [key, await read(key)])));
    const after = prepare(before), changes = keys.filter(key => !isDeepStrictEqual(before[key], after[key]));
    const changedGear = Object.entries(after.Equipment).flatMap(([slot, items]) => items.filter((item, i) => !isDeepStrictEqual(item, before.Equipment[slot][i])));
    console.log(JSON.stringify({ changedRecords: changes, equipment: changedGear.length, newItems: after.Item.slice(before.Item.length).map(item => item.name) }));
    if (!changes.length || !process.argv.includes('--apply')) return;
    const backup = path.join(__dirname, '..', 'output', 'december-balance', 'before-' + Date.now() + '.json');
    fs.mkdirSync(path.dirname(backup), { recursive: true });
    fs.writeFileSync(backup, JSON.stringify(before), { flag: 'wx' });
    await db.send(new TransactWriteCommand({ TransactItems: changes.map(key => ({ Update: { ...record(key),
        UpdateExpression: 'SET #data = :after', ConditionExpression: '#data = :before', ExpressionAttributeNames: { '#data': 'data' },
        ExpressionAttributeValues: { ':before': before[key], ':after': after[key] }
    } })) }));
    for (const key of keys) if (!isDeepStrictEqual(await read(key), after[key])) throw Error(key + ' 적용 후 검증 실패');
    console.log('운영 데이터 재조회 검증 완료. 백업 ' + backup);
}

module.exports = { prepare };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
