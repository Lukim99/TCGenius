'use strict';

// 운영 데이터에 없는 신규 항목만 명시적 실행으로 등록한다. 상점 공개는 --publish로 분리한다.
const fs = require('fs');
const path = require('path');
const { isDeepStrictEqual } = require('node:util');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, GetCommand, TransactWriteCommand } = require('@aws-sdk/lib-dynamodb');
const { newShopItemId, validateShopCatalog } = require('../shop_catalog');
const { CARD_ID } = require('../ehyu');
const weapons = require('../transcend_equipment').definitions.weapon;
const orbs = require('../DB/RPGenius/Orb.json').orbs.filter(orb => orb.series === 'TIME PRISON');
const card = (card_type, display_star) => ({ type: '캐릭터카드', card_type, display_star, card_id: CARD_ID, count: 1 });
const choiceName = '에휴에요 스타터 카드 선택팩';
const randomName = 'TIME PRISON 랜덤 보주';
const stoneName = '에휴에요 캐릭터 변환석';

function prepare(before, publish = false) {
    const after = structuredClone(before);
    const { Item, Equipment, Fashion, Bundle, Pack, Shop } = after;
    if (![Item, Equipment?.weapon, Equipment?.support, Fashion, Bundle, Pack, Shop?.패키지].every(Array.isArray)
        || orbs.length !== 18 || require('../DB/RPGenius/CharacterCards.json')[CARD_ID]?.name !== '에휴에요') throw Error('등록 대상과 운영 데이터를 확인해주세요.');
    function add(list, value) {
        const id = list.findIndex(old => old?.name === value.name);
        return id < 0 ? list.push(value) - 1 : id;
    }
    const item = (name, count = 1) => {
        const item_id = Item.findIndex(entry => entry?.name === name);
        if (item_id < 0) throw Error('구성품 누락 ' + name);
        return { type: '아이템', item_id, count };
    };
    const weapon = name => ({ type: '무기', weapon_id: add(Equipment.weapon, { ...weapons.find(w => w.name === name), require: [] }), count: 1 });
    const tail = { type: '보조', count: 1, support_id: add(Equipment.support, {
        name: '탈부착 꼬리', rarity: '고유', require: [], requireMainCard: [CARD_ID], upgrade: [],
        stat: { atk: 110, hp: 500 }, statRange: { atk: 90, hp: 1000 }, plusStat: { afterSkill: .05 }, plusStatRange: { afterSkill: .05 },
        desc: '에휴에요 전용 보조장비. 공격력 +110~200, 스킬 공격 피해 +5~10%, 최대 HP +500~1500.'
    }) };
    add(Fashion, { name: '캔디팝', primary_card: [CARD_ID], requireStar: 6, option: { stat: { atk: 80, hp: 1000 }, plusStat: {} } });
    add(Item, { name: stoneName, type: '사용', use: '변환', charId: CARD_ID, no_trade: true, accountScope: 'account', desc: '지정한 캐릭터 카드의 캐릭터를 에휴에요로 변환한다.' });
    add(Item, { name: choiceName, type: '사용', use: '카드선택', no_trade: true, accountScope: 'account',
        desc: '사용한 캐릭터에게 에휴에요 카드 1장을 지급합니다.\n9성 광폭, 9성 각성, 제타 전직, 제타 일반 중 선택',
        choices: [card('광폭', 9), card('각성', 9), card('전직', 10), card('일반', 10)] });
    for (const orb of orbs) add(Item, { name: orb.name, type: '사용', use: '보주', accountScope: 'character',
        desc: 'TIME PRISON 보주\n- 부여 가능 부위: 신발\n- ' + orb.effect });
    if (!Item.some(entry => entry?.name === randomName)) {
        add(Item, { name: randomName, type: '가챠', no_trade: true, accountScope: 'character', pack: Pack.length,
            desc: '신발에 부여하는 TIME PRISON 보주 18종 중 1개를 동일한 확률로 획득합니다.' });
        Pack.push(orbs.map(orb => ({ ...item(orb.name), roll: 1 / orbs.length })));
    }
    const packages = [
        ['에휴에요베이직스타터팩', 330, 1, '8성 전직 카드 1장, 에휴에요 캐릭터 변환석 1개, 헬 초대장 150장',
            [{ type: '캐릭터카드', card_type: '전직', display_star: 8, count: 1 }, item(stoneName), item('헬 초대장', 150)]],
        ['에휴에요스탠다드스타터팩', 3300, 1, '9성 광폭 에휴에요 카드 1장, [고유] 탈부착 꼬리 1개, 헬 초대장 500장',
            [card('광폭', 9), tail, item('헬 초대장', 500)]],
        ['에휴에요퍼스트스타터팩', 15900, 1, '에휴에요 스타터 카드 선택팩 2개, 카드 전송기·장비 전송기 각 1개, 초월 무기 2종, [고유] 탈부착 꼬리, 캔디팝 아바타',
            [item(choiceName, 2), item('카드 전송기'), item('장비 전송기'), weapon('마룡의 애완마검'), weapon('용가리 기상알람'), tail, { type: '아바타', fashion: '캔디팝', count: 1 }]],
        ['타임프리즌보주출시패키지', 990, 3, 'TIME PRISON 신발 보주 18종 중 1개를 동일한 확률로 즉시 획득합니다.', [{ ...item(randomName), autoUse: true }]]
    ];
    for (const [name, amount, max, desc, rewards] of packages) {
        const item_id = add(Item, { name, type: '번들', no_trade: true, accountScope: 'character', pack: Bundle.length, desc });
        if (item_id >= before.Item.length) Bundle.push(rewards);
        if (!publish || Object.values(Shop).flat().some(p => p.type === '아이템' && p.item_id === item_id)) continue;
        const product = Item[item_id];
        if (product.type !== '번들' || !isDeepStrictEqual(Bundle[product.pack], rewards)) throw Error('기존 패키지 구성을 확인해주세요. ' + name);
        Shop.패키지.push({ shopId: newShopItemId(), contentKey: 'ehyu-release', type: '아이템', item_id, count: 1,
            purchaseScope: 'account', price: { goods: 'point', amount }, limits: { max } });
    }
    validateShopCatalog(Shop, before.Shop, Equipment);
    return after;
}

async function main() {
    for (const name of ['.env', '.env.local']) {
        const file = path.join(__dirname, '..', name);
        if (!fs.existsSync(file)) continue;
        for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
            const match = line.match(/^\s*([^#=]+)=(.*)$/);
            if (match && !process.env[match[1].trim()]) process.env[match[1].trim()] = match[2].trim().replace(/^(['"])(.*)\1$/, '$2');
        }
    }
    const db = DynamoDBDocumentClient.from(new DynamoDBClient({ region: 'ap-northeast-2', credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_KEY_ID } }));
    const keys = ['Item', 'Equipment', 'Fashion', 'Bundle', 'Pack', 'Shop'];
    const read = async key => (await db.send(new GetCommand({ TableName: 'rpgenius_data', Key: { key }, ConsistentRead: true }))).Item?.data;
    const before = Object.fromEntries(await Promise.all(keys.map(async key => [key, await read(key)])));
    const after = prepare(before, process.argv.includes('--publish')), changed = keys.filter(key => !isDeepStrictEqual(before[key], after[key]));
    console.log(JSON.stringify({ changed, addedItems: after.Item.slice(before.Item.length).map(i => i.name),
        weapons: after.Equipment.weapon.slice(before.Equipment.weapon.length).map(i => i.name),
        support: after.Equipment.support.slice(before.Equipment.support.length).map(i => i.name),
        avatars: after.Fashion.filter(f => f.primary_card?.includes(CARD_ID)).map(f => f.name),
        packages: after.Shop.패키지.filter(p => p.contentKey === 'ehyu-release').map(p => ({
            name: after.Item[p.item_id].name, price: p.price.amount, max: p.limits.max, scope: p.purchaseScope,
            rewards: after.Bundle[after.Item[p.item_id].pack] })) }, null, 2));
    if (!process.argv.includes('--apply') || !changed.length) return;
    const dir = path.join(__dirname, '..', 'output', 'ehyu');
    fs.mkdirSync(dir, { recursive: true });
    const backup = path.join(dir, 'registration-before-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json');
    fs.writeFileSync(backup, JSON.stringify(before, null, 2), { flag: 'wx' });
    await db.send(new TransactWriteCommand({ TransactItems: keys.map(key => {
        const contract = { TableName: 'rpgenius_data', Key: { key }, ConditionExpression: '#data = :before', ExpressionAttributeNames: { '#data': 'data' }, ExpressionAttributeValues: { ':before': before[key] } };
        return changed.includes(key) ? { Update: { ...contract, UpdateExpression: 'SET #data = :after', ExpressionAttributeValues: { ...contract.ExpressionAttributeValues, ':after': after[key] } } } : { ConditionCheck: contract };
    }) }));
    for (const key of keys) if (!isDeepStrictEqual(await read(key), after[key])) throw new Error('등록 후 운영 데이터가 변경되었습니다: ' + key);
    console.log('운영 등록·읽기 검증 완료. 백업: ' + backup);
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { prepare };
