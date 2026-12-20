// --check는 읽기 전용, --link=이름은 주머니만 대상이다. 기본 실행은 기존 상품 등록 미리보기다.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { isDeepStrictEqual } = require('node:util');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, GetCommand, UpdateCommand, TransactWriteCommand } = require('@aws-sdk/lib-dynamodb');
const { newShopItemId, readShopCatalog } = require('../shop_catalog');

const NAME = '지정 캐릭터 변환석 주머니';
const cards = require('../DB/RPGenius/CharacterCards.json');

// 명시적인 캐릭터 등록 작업에서만 호출한다. 운영 아이템 번호는 로컬 목록과 다르다.
function linkCharacterStone(items, charId) {
    const pouches = items.filter(item => item?.name === NAME);
    const pouch = pouches[0];
    if (pouches.length !== 1 || pouch.use !== '아이템선택' || !Array.isArray(pouch.choices) || !pouch.choices.length) {
        throw new Error('기존 지정 캐릭터 변환석 주머니의 선택지를 확인해주세요. 초기화하지 않습니다.');
    }
    const stones = items.filter(item => item?.use === '변환' && item.charId === charId);
    if (!cards[charId] || stones.length !== 1) throw new Error((cards[charId]?.name || charId) + ' 지정 변환석이 없거나 중복됩니다.');
    const id = items.indexOf(stones[0]);
    const matches = pouch.choices.filter(choice => Number(choice.id) === id);
    if (matches.length > 1) throw new Error(stones[0].name + ' 선택지가 중복됩니다.');
    if (matches.length) return false;
    pouch.choices.push({ id, count: 1 });
    return true;
}

function registerCharacterStone(items, charId) {
    const definition = require('../DB/RPGenius/Item.json').find(item => item?.use === '변환' && item.charId === charId);
    if (!cards[charId] || !definition) throw new Error('신규 캐릭터와 지정 변환석 정의를 확인해주세요.');
    const name = definition.name;
    const existing = items.find(item => item?.name === name);
    if (existing) {
        if (existing.use !== '변환' || existing.charId !== charId) throw new Error(name + '의 대상이 일치하지 않습니다.');
        return name;
    }
    items.push(structuredClone(definition));
    linkCharacterStone(items, charId);
    return name;
}

function buildAddition(items, shop) {
    if (!Array.isArray(items) || !Array.isArray(shop?.패키지)) throw new Error('운영 Item 또는 패키지 상점 데이터가 없습니다. 초기화하지 않습니다.');
    const choices = items.flatMap((item, id) => item?.use === '변환' && Number.isInteger(item.charId) && cards[item.charId] ? [{ id, count: 1 }] : []);
    if (!choices.length) throw new Error('운영 데이터에 지정 캐릭터 변환석이 없습니다.');
    const definition = { name: NAME, type: '사용', use: '아이템선택', no_trade: true, desc: '지정 캐릭터 변환석 1개를 선택해 획득한다. 주머니마다 각각 선택할 수 있다.', choices };
    const existing = items.findIndex(item => item?.name === NAME);
    const itemId = existing < 0 ? items.length : existing;
    if (existing >= 0 && (items[existing].use !== '아이템선택' || !isDeepStrictEqual(items[existing].choices, choices))) throw new Error('같은 이름의 기존 아이템 구성이 다릅니다. 덮어쓰지 않습니다.');
    const product = { shopId: newShopItemId(), type: '아이템', item_id: itemId, count: 1, price: { goods: 'point', amount: 1100 }, limits: { max: 3 } };
    const existingProduct = shop.패키지.find(item => item.type === '아이템' && item.item_id === itemId);
    if (existingProduct && (existingProduct.count !== 1 || !isDeepStrictEqual(existingProduct.price, product.price) || !isDeepStrictEqual(existingProduct.limits, product.limits))) throw new Error('기존 상품의 판매 조건이 다릅니다. 덮어쓰지 않습니다.');
    const nextItems = existing < 0 ? [...items, definition] : items;
    const nextShop = existingProduct ? shop : { ...shop, 패키지: [...shop.패키지, product] };
    readShopCatalog(nextShop);
    return { items: nextItems, shop: nextShop, itemId, product: existingProduct || product, changed: nextItems !== items || nextShop !== shop };
}

async function main() {
    for (const file of ['.env', '.env.local']) {
        const full = path.join(__dirname, '..', file);
        if (!fs.existsSync(full)) continue;
        for (const line of fs.readFileSync(full, 'utf8').split(/\r?\n/)) {
            const match = line.match(/^\s*([^#=]+)=(.*)$/);
            if (match && !process.env[match[1].trim()]) process.env[match[1].trim()] = match[2].trim().replace(/^(['"])(.*)\1$/, '$2');
        }
    }
    const db = DynamoDBDocumentClient.from(new DynamoDBClient({ region: 'ap-northeast-2', credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_KEY_ID } }));
    const read = async key => (await db.send(new GetCommand({ TableName: 'rpgenius_data', Key: { key }, ConsistentRead: true }))).Item?.data;
    const args = process.argv.slice(2);
    if (args.includes('--check')) {
        if (args.length !== 1) throw new Error('--check는 단독으로 실행해주세요.');
        const [items, equipment, fashion] = await Promise.all(['Item', 'Equipment', 'Fashion'].map(read));
        const augments = require('../paradise_augments_characters');
        const sprites = new Set(fs.readdirSync(path.join(__dirname, '../DB/RPGenius/ui/필드/캐릭터')));
        const avatarNames = new Set(fashion.map(entry => entry?.name).filter(Boolean));
        const missing = [], review = [];
        for (const [id, card] of cards.entries()) {
            // 읽어 온 사본에 추가가 필요했는지만 확인한다. 운영에 쓰지 않는다.
            try { if (linkCharacterStone(items, id)) missing.push(card.name + ' 주머니 선택지'); }
            catch (error) { missing.push(error.message); }
            const owned = entry => entry?.requireMainCard?.includes(id);
            const options = [];
            if (!equipment.weapon.some(owned)) options.push('전용 무기');
            if (!equipment.support.some(owned)) options.push('전용 보조장비');
            const skins = fashion.filter(entry => entry?.primary_card?.includes(id));
            if (!skins.length) options.push('아바타');
            for (const name of avatarNames) {
                if (skins.some(skin => skin.name === name)) continue;
                if (['일반', '전직', '각성'].some(type => sprites.has([card.name, type, name].join('__') + '.png'))) {
                    options.push(name + ' 착용 대상');
                }
            }
            if (!skins.some(entry => entry.uniqueSeries === 1)) options.push('1차 유니크 아바타');
            if (!augments.some(entry => entry.character === id)) options.push('천상 전용 증강');
            if (options.length) review.push({ name: card.name, options });
        }
        console.log(JSON.stringify({ characters: cards.length, missing, review }, null, 2));
        if (missing.length) process.exitCode = 1;
        return;
    }
    const links = args.filter(arg => arg.startsWith('--link='));
    if (args.some(arg => arg !== '--apply' && !links.includes(arg))) throw new Error('지원하지 않는 인자입니다. --check 또는 --link=캐릭터이름 [--apply]를 사용해주세요.');
    if (links.length) {
        const items = await read('Item'), next = structuredClone(items);
        const added = [];
        for (const arg of links) {
            const name = arg.slice('--link='.length).trim();
            const charId = cards.findIndex(card => card.name === name);
            if (charId < 0) throw new Error('알 수 없는 캐릭터 ' + name);
            if (linkCharacterStone(next, charId)) added.push(name);
        }
        const index = items.findIndex(item => item?.name === NAME);
        const choices = next[index].choices;
        console.log(JSON.stringify({ pouch: NAME, added, choices: choices.length }));
        if (!added.length || !args.includes('--apply')) return;
        const backup = path.join(os.tmpdir(), 'character-stone-choices-' + Date.now() + '.json');
        fs.writeFileSync(backup, JSON.stringify(items[index], null, 2), { flag: 'wx' });
        await db.send(new UpdateCommand({
            TableName: 'rpgenius_data', Key: { key: 'Item' },
            UpdateExpression: 'SET #data[' + index + '].#choices = :choices',
            ConditionExpression: '#data = :before', ExpressionAttributeNames: { '#data': 'data', '#choices': 'choices' },
            ExpressionAttributeValues: { ':before': items, ':choices': choices }
        }));
        if (!isDeepStrictEqual(await read('Item'), next)) throw new Error('반영 후 아이템 데이터가 변경되었습니다. 다시 확인해주세요.');
        console.log('주머니 선택지 추가 및 읽기 검증 완료. 백업: ' + backup);
        return;
    }

    const [items, shop] = await Promise.all([read('Item'), read('Shop')]);
    const next = buildAddition(items, shop);
    console.log(JSON.stringify({ itemId: next.itemId, item: next.items[next.itemId], product: next.product, changed: next.changed }, null, 2));
    if (!next.changed || !process.argv.includes('--apply')) return;
    const backupDir = path.join(os.tmpdir(), 'tcgenius-shop-backups');
    fs.mkdirSync(backupDir, { recursive: true });
    const backup = path.join(backupDir, 'character-stone-pouch-' + Date.now() + '.json');
    fs.writeFileSync(backup, JSON.stringify({ Item: items, Shop: shop }, null, 2));
    // 두 목록의 동시 편집을 확인하고 함께 저장한다. 기존 행·다른 상점·구매 기록은 수정하지 않는다.
    await db.send(new TransactWriteCommand({ TransactItems: [
        ['Item', items, next.items], ['Shop', shop, next.shop]
    ].map(([key, before, after]) => ({ Update: {
        TableName: 'rpgenius_data', Key: { key }, UpdateExpression: 'SET #data = :after',
        ConditionExpression: '#data = :before', ExpressionAttributeNames: { '#data': 'data' },
        ExpressionAttributeValues: { ':before': before, ':after': after }
    } })) }));
    const [savedItems, savedShop] = await Promise.all([read('Item'), read('Shop')]);
    if (!isDeepStrictEqual(savedItems, next.items) || !isDeepStrictEqual(savedShop, next.shop)) throw new Error('등록 후 동시 운영 변경이 감지되었습니다. 다시 확인해주세요.');
    console.log('등록 완료. 기존 아이템·상품·구매 기록 보존. 백업: ' + backup);
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { NAME, buildAddition, linkCharacterStone, registerCharacterStone };
