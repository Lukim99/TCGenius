'use strict';

// 명시 실행 전용. 먼저 콘텐츠를 준비하고 새 서버 배포 후 --publish로 판매와 배너를 연다.
const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const { newShopItemId, validateShopCatalog } = require('../shop_catalog');
const { stampName, postageName, ticketName, eventTicketName } = require('../midnight_post');
const characters = require('../DB/RPGenius/CharacterCards.json');
const roster = ['딜러장', '마쉐비', '빵귤', '안성재', '오버라이드', '워뇨띠', '일레이나', '진필규', '타이란트'];
const petName = '2026X-MAS 루돌프';
const card = (display_star, card_type, count = 1) => ({ type: '캐릭터카드', display_star, card_type, count });
const packages = [
    { name: '프리미엄 2026X-MAS 패키지', price: 9900, title: 'midnightMiracle', pet: true, cards: card(7, '광폭', 3), garnet: 2500 },
    { name: '고급 2026X-MAS 패키지', price: 5900, title: 'firstSnowPostman', cards: card(7, '각성', 2), garnet: 1250 },
    { name: '2026X-MAS 패키지', price: 3300, cards: card(7, '일반'), garnet: 600 }
];
const item = (name, count = 1) => ({ name, count });
const config = {
    active: true, start: '2026-12-12', end: '2027-01-02', target: 80, stamps: 1, postage: 10,
    milestones: [
        [3, item('헬 초대장', 300)], [6, item('장비 보호권', 2)], [9, item('9성 보호 카드')],
        [13, item(eventTicketName)], [18, card(9, '광폭')], [24, item('축복받은 장비 보호권')]
    ].map(([stamps, reward]) => ({ stamps, ...reward })),
    shop: [
        ['hell', 10, 3, item('헬 초대장', 100)], ['stone', 10, 3, item('상급 강화석', 50)],
        ['artifact', 20, 2, item('아티팩트 옵션 변경열쇠')], ['berserk', 30, 1, card(8, '광폭')],
        ['awakening', 25, 1, card(8, '각성')], ['job', 20, 1, card(8, '전직')], ['normal', 10, 3, card(8, '일반')],
        ['protection', 30, 2, item('고급 장비 보호권')], ['choice', 60, 1, item('지정 캐릭터 변환석 주머니')],
        ['cardTransfer', 20, 1, item('카드 전송기')], ['gearTransfer', 20, 3, item('장비 전송기')], ['trade', 3, 20, item('거래권')]
    ].map(([id, price, max, reward]) => ({ id, price, max, ...reward }))
};

function prepare(before, publish = false) {
    const after = structuredClone(before);
    const { Item, Pet, Fashion, Shop, Bundle } = after;
    validateShopCatalog(Shop);
    const add = (list, entry) => {
        const id = list.findIndex(it => entry.key ? (it?.key || it?.name) === entry.key : it?.name === entry.name);
        return id < 0 ? list.push(entry) - 1 : id;
    };
    const choices = roster.map(name => {
        const id = characters.findIndex(c => c.name === name);
        if (id < 0) throw Error('캐릭터 누락 ' + name);
        const key = '2026X-MAS ' + name;
        add(Fashion, { name: '2026X-MAS', key, primary_card: [id], exclusive: true, requireStar: 0,
            option: { stat: { atk: 80, hp: 1000 }, plusStat: {} } });
        return key;
    });
    const petId = add(Pet, { name: petName, rarity: '고유', stat: {}, plusStat: { gold: 0.05, exp: 0.05 }, special: {}, upgrade: [],
        desc: '자정의 우편물을 배달하는 루돌프. 골드와 경험치 획득량이 각각 5% 증가한다.' });
    add(Item, { name: stampName, type: '이벤트', no_trade: true, accountScope: 'account', desc: '자정의 선물 우체국 누적 보상에 사용한다. 보상을 받아도 도장은 사라지지 않는다.' });
    add(Item, { name: postageName, type: '이벤트', no_trade: true, accountScope: 'account', desc: '자정의 선물 우체국에서 원하는 선물로 교환할 수 있다.' });
    const ticket = { type: '사용', use: '아바타선택', accountScope: 'account', choices, desc: '2026X-MAS 한정 아바타 9종 중 하나를 선택한다. 현재 캐릭터가 받으며 모든 성급에서 착용할 수 있다.' };
    const ticketId = add(Item, { ...ticket, name: ticketName, no_trade: false });
    add(Item, { ...ticket, name: eventTicketName, no_trade: true });
    if (before.MidnightPost === undefined) {
        for (const reward of [...config.milestones, ...config.shop]) {
            if (reward.name && !Item.some(it => it?.name === reward.name)) throw Error('운영 아이템 누락 ' + reward.name);
        }
        after.MidnightPost = structuredClone(config);
    }
    for (const key of ['PeperoEvent', 'PointMine']) if (after[key]?.active === true) after[key].active = false;
    for (const [tab, products] of Object.entries(Shop)) {
        Shop[tab] = products.filter(p => p.type !== '아이템' || !/^(곡괭이 상자 열쇠|26빼빼로데이[123]패키지)$/.test(Item[p.item_id]?.name));
    }
    for (const p of packages) {
        if (!Item.some(it => it?.name === p.name)) {
            const rewards = [];
            if (p.pet) rewards.push({ type: '펫', pet_id: petId, count: 1 });
            if (p.title) rewards.push({ type: '칭호', title_id: p.title, count: 1 });
            rewards.push({ type: '아이템', item_id: ticketId, count: p.cards.count }, { ...p.cards }, { type: '가넷', count: p.garnet });
            Item.push({ type: '번들', name: p.name, pack: Bundle.length, no_trade: true, accountScope: 'account', desc: '구매 즉시 구성품을 지급한다.' });
            Bundle.push(rewards);
        }
        const id = Item.findIndex(it => it?.name === p.name);
        if (publish && !Object.values(Shop).flat().some(product => product.type === '아이템' && product.item_id === id)) {
            if (!Bundle[Item[id].pack]?.length) throw Error('비어 있는 패키지 ' + p.name);
            Shop.패키지.push({ shopId: newShopItemId(), contentKey: 'xmas-2026', type: '아이템', item_id: id, count: 1,
                price: { goods: 'point', amount: p.price }, limits: p.title ? { max: 1 } : {} });
        }
    }
    validateShopCatalog(Shop, before.Shop);
    return after;
}

async function main() {
    const AWS = require('aws-sdk');
    const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
    const { DynamoDBDocumentClient, GetCommand, TransactWriteCommand } = require('@aws-sdk/lib-dynamodb');
    const credentials = { accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || process.env.AWS_SECRET_KEY_ID };
    const region = process.env.AWS_REGION || 'ap-northeast-2';
    const db = DynamoDBDocumentClient.from(new DynamoDBClient({ region, credentials }));
    const s3 = new AWS.S3({ region, credentials: new AWS.Credentials(credentials) });
    const apply = process.argv.includes('--apply'), publish = process.argv.includes('--publish');
    const root = path.join(__dirname, '..'), art = path.join(root, 'DB/RPGenius');
    const keys = ['Item', 'Pet', 'Fashion', 'Shop', 'Bundle', 'MidnightPost', 'PeperoEvent', 'PointMine', 'Banner'];
    const record = key => ({ TableName: 'rpgenius_data', Key: { key } });
    const read = async key => (await db.send(new GetCommand({ ...record(key), ConsistentRead: true }))).Item?.data;
    const before = Object.fromEntries(await Promise.all(keys.map(async key => [key, await read(key)])));
    const after = prepare(before, publish);
    const assets = [
        ...[stampName, postageName].map(name => 'itemImage/이벤트/' + name),
        'itemImage/사용/' + ticketName, 'itemImage/아바타/2026X-MAS 아바타', 'itemImage/펫/고유 ' + petName,
        ...packages.map(p => 'itemImage/번들/' + p.name), 'ui/칭호/첫눈의 우체부', 'ui/칭호/자정에 도착한 기적',
        ...roster.flatMap(name => ['ui/필드/캐릭터/' + name + '__일반__2026X-MAS ' + name,
            ...['일반', '전직', '각성', '광폭'].map(type => 'cardImage/카드분리/캐릭터/' + name + '/' + type + ' 2026X-MAS ' + name)])
    ].map(file => ({ Key: 'tcgenius/assets/' + file + '.png', Body: fs.readFileSync(path.join(art, file + '.png')) }));
    after.Banner = after.Banner.filter(b => !['mw55le2d_f4d92203e6', 'mv4kc9xi_1331338ef3'].includes(b.id));
    const banners = [];
    for (const [id, targetTab, originalName] of [['midnight-post-2026', '자정의 선물 우체국', '261212 01.png'], ['xmas-2026', '패키지', '261212 02.png']]) {
        const key = 'tcgenius/banners/' + id + '.png', Body = fs.readFileSync(path.join(art, 'ui', '자정의 선물 우체국', originalName));
        assets.push({ Key: key, Body });
        if (publish && !after.Banner.some(b => b.id === id)) banners.push({ id, key, originalName, size: Body.length, contentType: 'image/png', createdAt: Date.now(), targetTab, targetUrl: '' });
    }
    after.Banner.unshift(...banners);
    const changed = keys.filter(key => !isDeepStrictEqual(before[key], after[key]));
    console.log({ changed, addedItems: after.Item.slice(before.Item.length).map(it => it.name), avatars: after.Fashion.length - before.Fashion.length,
        products: after.Shop.패키지.filter(p => p.contentKey === 'xmas-2026').map(p => [after.Item[p.item_id].name, p.price.amount, p.limits.max]),
        banners: after.Banner.map(b => b.originalName) });
    if (apply && changed.length) {
        const output = path.join(root, 'output/midnight-post');
        fs.mkdirSync(output, { recursive: true });
        fs.writeFileSync(path.join(output, 'before-' + Date.now() + '.json'), JSON.stringify(before, null, 2), { flag: 'wx' });
    }
    let missing = 0;
    for (const { Key, Body } of assets) {
        const bucket = process.env.S3_BANNER_BUCKET || 'eefl-image';
        const params = { Key, Bucket: Key.startsWith('tcgenius/banners/') ? bucket : process.env.S3_ASSET_BUCKET || bucket };
        const get = async () => (await s3.getObject(params).promise()).Body;
        let stored;
        try { stored = await get(); }
        catch (error) {
            if (error.code !== 'NoSuchKey') throw error;
            missing++;
            if (!apply) continue;
            await s3.putObject({ ...params, Body, ContentType: 'image/png', IfNoneMatch: '*' }).promise();
            stored = await get();
        }
        if (!stored.equals(Body)) throw Error('기존 S3 파일과 다름 ' + Key);
    }
    console.log({ assets: assets.length, missing, apply });
    if (!apply || !changed.length) return;
    await db.send(new TransactWriteCommand({ TransactItems: keys.map(key => {
        if (before[key] === undefined) return { Put: { TableName: 'rpgenius_data', Item: { key, data: after[key] },
            ConditionExpression: 'attribute_not_exists(#key)', ExpressionAttributeNames: { '#key': 'key' } } };
        const guard = { ...record(key), ConditionExpression: '#data = :before', ExpressionAttributeNames: { '#data': 'data' }, ExpressionAttributeValues: { ':before': before[key] } };
        return changed.includes(key) ? { Update: { ...guard, UpdateExpression: 'SET #data = :after', ExpressionAttributeValues: { ':before': before[key], ':after': after[key] } } } : { ConditionCheck: guard };
    }) }));
    for (const key of keys) if (!isDeepStrictEqual(await read(key), after[key])) throw Error('운영 데이터 재조회 불일치 ' + key);
    console.log('운영 데이터 재조회 확인 완료');
}

module.exports = { prepare, roster };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
