'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const accounts = require('../character_accounts');
const { createStore } = require('../character_store');
const usage = require('../point_usage');
const items = [{ name: '물약', type: '소모품' }, { name: '[이벤트]상자', type: '가챠' }, { name: '송편', type: '가챠' }, { name: '이벤트 리스트 종이', type: '재료' }];
const original = () => ({ id: 'original-id', name: '원래이름', code: 'login-code', level: 200, exp: 123,
    gold: 900, point: 5000, prestige: true, avatars: [{ id: 'avatar-1', name: '의상' }],
    main_card: { id: 0, type: '일반', star: 4 }, card_slot: [{ id: 0, type: '전직', star: 5 }, { id: 1, type: '일반', star: 4 }, { id: 1, type: '각성', star: 8 }],
    inventory: { card: [{ id: 2, star: 9, type: '일반', skin: '보존' }], equipment: [{ id: 3, uid: 'equip', soul: { value: 7 } }], pet: [], item: [{ id: 0, count: 20 }, { id: 1, count: 4 }, { id: 2, count: 8 }] },
    boundItems: { 0: 2, 1: 3 }, quests: { quest: 'accepted' }, paradiseWeekly: { bestFloor: 10 }, shopPurchases: { shop: { max: 1 } },
    unknownFutureCharacterField: { keep: true } });
const load = raw => {
    const user = structuredClone(raw);
    Object.defineProperty(user, '__loaded', { value: Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, JSON.stringify(value)])) });
    return user;
};

test('기존 사용자는 1번 캐릭터로 보존되고 공유 재화와 이벤트 아이템만 계정에 옮긴다', () => {
    const legacy = original(), untouched = structuredClone(legacy);
    const { account, character } = accounts.migrate(legacy, items);
    assert.deepEqual(legacy, untouched);
    assert.equal(character.id, legacy.id);
    assert.equal(character.characterNumber, 1);
    assert.equal(account.capacity, 6);
    assert.equal(account.activeCharacterId, legacy.id);
    assert.equal(account.gold, 900);
    assert.equal(character.gold, undefined);
    assert.deepEqual(account.items, [{ id: 1, count: 4 }, { id: 2, count: 8 }]);
    assert.deepEqual(character.inventory.item, [{ id: 0, count: 20 }]);
    for (const key of ['level', 'exp', 'avatars', 'quests', 'paradiseWeekly', 'unknownFutureCharacterField']) assert.deepEqual(character[key], legacy[key]);
    assert.deepEqual(character.inventory.equipment, legacy.inventory.equipment);
    assert.deepEqual(character.card_slot, []);
    assert.deepEqual(character.inventory.card, [...legacy.inventory.card, ...legacy.card_slot]);
    assert.deepEqual(accounts.hydrate(character, account).boundItems, legacy.boundItems);
});

test('기존 슬롯 카드 전부를 속성 그대로 반환하고 다시 실행해도 복제하지 않는다', () => {
    const user = original();
    user.card_slot.unshift({ ...user.main_card, marker: 'duplicate' });
    accounts.normalizeSlots(user);
    assert.equal(user.card_slot.length, 0);
    assert.equal(user.inventory.card.find(card => card.marker === 'duplicate').id, 0);
    const cards = structuredClone(user.inventory.card);
    accounts.normalizeSlots(user);
    assert.deepEqual(user.inventory.card, cards);
});

test('이벤트 리스트 종이는 공유 분류에서 제외하고 초기 계정 분리에서도 캐릭터에 보존한다', () => {
    assert.equal(accounts.isAccountItem(items[3]), false);
    assert.equal(accounts.isAccountItem({ ...items[3], type: '이벤트', accountScope: 'account' }), true);
    const legacy = original();
    legacy.inventory.item.push({ id: 3, count: 5 }); legacy.boundItems[3] = 2;
    const { account, character } = accounts.migrate(legacy, items);
    assert.deepEqual(character.inventory.item.find(item => item.id === 3), { id: 3, count: 5 });
    assert.equal(character.boundItems[3], 2);
    assert.ok(!account.items.some(item => item.id === 3));
    assert.equal(account.boundItems[3], undefined);
    assert.deepEqual(account.items, [{ id: 1, count: 4 }, { id: 2, count: 8 }]);
});

test('하루 골드 한도는 승인된 레벨 구간과 5레벨 단위를 따른다', () => {
    for (const [level, limit] of [[1, 20], [99, 20], [100, 40], [199, 40], [200, 80], [204, 80], [205, 85], [259, 135], [260, 150], [265, 160], [300, 230]]) {
        assert.equal(accounts.goldLimit(level), limit * 1e6, String(level));
    }
});

function fixture() {
    const { account, character } = accounts.migrate(original(), items);
    const records = new Map([account, character].map(raw => [raw.id, structuredClone(raw)]));
    const entries = new Map(), commands = [];
    const putEntry = raw => entries.set(raw.id, { raw: structuredClone(raw), dbSnap: Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, JSON.stringify(value)])), dirty: false });
    [account, character].forEach(putEntry);
    let reject = false, loseResponse = false;
    const client = { async send(command) {
        const input = command.input, type = command.constructor.name;
        commands.push(type);
        if (type === 'GetCommand') return { Item: structuredClone(records.get(input.Key.id)) };
        if (reject) throw new Error('isolated write failure');
        const operations = type === 'UpdateCommand' ? [{ Update: input }] : input.TransactItems;
        const staged = new Map([...records].map(([id, raw]) => [id, structuredClone(raw)]));
        for (const op of operations) {
            if (op.Put) {
                if (staged.has(op.Put.Item.id) && op.Put.ConditionExpression === 'attribute_not_exists(id)') {
                    throw Object.assign(new Error('isolated receipt conflict'), { name: 'TransactionCanceledException', CancellationReasons: [{ Code: 'ConditionalCheckFailed' }] });
                }
                staged.set(op.Put.Item.id, structuredClone(op.Put.Item)); continue;
            }
            const update = op.Update, raw = staged.get(update.Key.id), values = update.ExpressionAttributeValues || {};
            for (const [alias, key] of Object.entries(update.ExpressionAttributeNames)) {
                const index = alias.slice(2);
                if (update.ConditionExpression.includes(alias + ' = :p' + index)) assert.deepEqual(raw[key], values[':p' + index]);
                else assert.equal(raw[key], undefined);
                if (Object.hasOwn(values, ':v' + index)) raw[key] = structuredClone(values[':v' + index]);
                else delete raw[key];
            }
        }
        records.clear(); staged.forEach((raw, id) => records.set(id, raw));
        if (loseResponse) { loseResponse = false; throw new Error('isolated lost response'); }
        return {};
    } };
    const store = createStore({ table: 'test-only', client, entries, putEntry, flush: async () => ({ success: true }),
        items: () => items, usage, deliver: () => {}, schedule: () => {} });
    return { store, records, entries, commands, account, character, reject: () => { reject = true; }, recover: () => { reject = false; }, loseResponse: () => { loseResponse = true; },
        user: () => load(store.hydrate(entries.get(character.id).raw)) };
}

test('귀속 변경 시 기존 재고·거래 제한 수량을 합산하고 공유 해제 시 1번 캐릭터에 보존한다', async () => {
    const f = fixture(), account = f.entries.get(f.account.id).raw;
    const second = { id: 'second', accountId: account.id, characterNumber: 2,
        inventory: { card: [], equipment: [], pet: [], item: [{ id: 0, count: 5 }] }, boundItems: { 0: 1 } };
    account.characterIds.push(second.id);
    f.records.get(account.id).characterIds.push(second.id);
    f.store.remember(second);
    f.records.set(second.id, structuredClone(second));
    try {
        items[0].accountScope = 'account';
        const sibling = load(f.store.hydrate(second));
        assert.equal(sibling.inventory.item.find(stack => stack.id === 0).count, 25);
        assert.equal(sibling.boundItems[0], 3);
        sibling.inventory.item.find(stack => stack.id === 0).count--;
        await f.store.commit([sibling]);
        assert.equal(f.records.get(account.id).items.find(stack => stack.id === 0).count, 24);
        assert.equal(f.records.get(f.character.id).inventory.item.length, 0);
        items[0].accountScope = 'character';
        assert.ok(!f.store.hydrate(f.entries.get(second.id).raw).inventory.item.some(stack => stack.id === 0));
        const main = f.user();
        assert.equal(main.boundItems[0], 3);
        main.inventory.item.find(stack => stack.id === 0).count--;
        await f.store.commit([main]);
        assert.equal(f.records.get(main.id).inventory.item.find(stack => stack.id === 0).count, 23);
        assert.equal(f.records.get(main.id).boundItems[0], 3);
        assert.ok(!f.records.get(account.id).items.some(stack => stack.id === 0));
        assert.equal(f.records.get(account.id).boundItems[0], undefined);
    } finally { delete items[0].accountScope; }
});

test('공유 지갑만 바꾸면 트랜잭션 추가 비용 없이 조건부 쓰기 한 번만 한다', async () => {
    const f = fixture(), user = f.user();
    user.gold += 10;
    await f.store.commit([user]);
    assert.deepEqual(f.commands, ['UpdateCommand']);
    assert.equal(f.records.get(f.account.id).gold, 910);
    assert.equal(f.records.get(user.id).gold, undefined);
    await f.store.commit([user]);
    assert.equal(f.commands.length, 1, '변경 없는 저장은 DB를 호출하지 않는다');
});

test('계정과 캐릭터를 바꾸는 보상은 한 트랜잭션으로 저장한다', async () => {
    const f = fixture(), user = f.user();
    user.gold += 10; user.exp += 20;
    await f.store.commit([user]);
    assert.deepEqual(f.commands, ['TransactWriteCommand']);
    assert.equal(f.records.get(user.id).exp, 143);
    assert.equal(f.records.get(f.account.id).gold, 910);
});

test('중첩 undefined는 기존 JSON 저장 형식대로 정리하고 배열 위치와 다음 저장 조건을 보존한다', async () => {
    const f = fixture(), user = f.user();
    user.paradise = { combatEvents: [{ damage: 20, optional: undefined }], slots: [undefined, { value: 0, active: false }], nullable: null };
    const expected = { combatEvents: [{ damage: 20 }], slots: [null, { value: 0, active: false }], nullable: null };
    const plan = accounts.splitChanges(user, ['paradise'], items)[0];
    assert.doesNotThrow(() => require('@aws-sdk/util-dynamodb').marshall(accounts.updateInput('test', user.id, plan.changes, plan.before).ExpressionAttributeValues));
    await f.store.commit([user]);
    assert.deepEqual(f.records.get(user.id).paradise, expected);
    assert.deepEqual(f.user().paradise, expected);
    assert.deepEqual(JSON.parse(user.__loaded.paradise), expected);
    user.paradise.combatEvents.push({ damage: 30, optional: undefined });
    await f.store.commit([user]);
    assert.equal(f.user().paradise.combatEvents.length, 2);
    delete user.paradise;
    await f.store.commit([user]);
    assert.equal(f.user().paradise, undefined);
});

test('반복 사냥 저장은 합쳐지고 전환 전 flush에서 계정과 캐릭터를 함께 확정한다', async () => {
    const f = fixture();
    for (let i = 0; i < 10; i++) {
        const user = f.user(); user.gold += 10; user.exp += 20;
        await f.store.commit([user], { defer: true });
    }
    assert.equal(f.commands.length, 0);
    assert.equal(f.user().gold, 1000);
    assert.equal(f.records.get(f.account.id).gold, 900);
    assert.equal((await f.store.flushGroup(f.account.id)).success, true);
    assert.deepEqual(f.commands, ['TransactWriteCommand']);
    assert.equal(f.records.get(f.account.id).gold, 1000);
    assert.equal(f.records.get(f.character.id).exp, 323);
});

test('지연 보상과 즉시 소지품 변경을 중간 저장 없이 한 트랜잭션으로 확정한다', async () => {
    const f = fixture();
    let user = f.user(); user.gold += 10; user.exp += 20;
    await f.store.commit([user], { defer: true });
    user = f.user(); user.inventory.card.push({ id: 9, star: 4, type: '일반' });
    await f.store.commit([user]);
    assert.deepEqual(f.commands, ['TransactWriteCommand']);
    assert.equal(f.records.get(f.account.id).gold, 910);
    assert.equal(f.records.get(user.id).exp, 143);
    assert.equal(f.records.get(user.id).inventory.card.at(-1).id, 9);
    await f.store.flushGroup(f.account.id);
    assert.equal(f.commands.length, 1, '기존 타이머와 반복 flush는 다시 저장하지 않는다');
});

test('합친 저장이 실패하면 지연 보상은 메모리에 유지하고 즉시 변경은 적용하지 않으며 재시도한다', async () => {
    const f = fixture();
    let user = f.user(); user.gold += 10; user.exp += 20;
    await f.store.commit([user], { defer: true });
    user = f.user(); user.inventory.card.pop();
    f.reject();
    await assert.rejects(f.store.commit([user]), /isolated write failure/);
    assert.equal(f.records.get(f.account.id).gold, 900);
    assert.equal(f.records.get(user.id).exp, 123);
    assert.equal(f.user().gold, 910);
    assert.equal(f.user().inventory.card.length, 4);
    assert.equal(f.entries.get(user.id).dirty, true);
    f.recover(); await f.store.commit([user]);
    assert.equal(f.records.get(f.account.id).gold, 910);
    assert.equal(f.records.get(user.id).exp, 143);
    assert.equal(f.records.get(user.id).inventory.card.length, 3);
});

test('서로 다른 행의 단독 저장은 비싼 트랜잭션으로 묶지 않는다', async () => {
    const f = fixture();
    let user = f.user(); user.gold += 10;
    await f.store.commit([user], { defer: true });
    user = f.user(); user.inventory.card.pop();
    await f.store.commit([user]);
    assert.deepEqual(f.commands, ['UpdateCommand', 'UpdateCommand']);
    assert.equal(f.records.get(f.account.id).gold, 910);
    assert.equal(f.records.get(user.id).inventory.card.length, 3);
});

test('즉시 저장의 오래된 값은 지연 보상을 덮지 못하고 불필요한 사전 쓰기도 하지 않는다', async () => {
    const f = fixture(), old = f.user(), fresh = f.user();
    fresh.gold += 10; await f.store.commit([fresh], { defer: true });
    old.gold += 5;
    await assert.rejects(f.store.commit([old]), error => error.status === 409);
    assert.equal(f.commands.length, 0);
    assert.equal(f.user().gold, 910);
    await f.store.commit([f.user()]);
    assert.equal(f.records.get(f.account.id).gold, 910, '변경 없는 즉시 save도 대기 중 보상은 확정한다');
});

test('지연 보상과 포인트 원장을 함께 확정하고 응답 유실 뒤에도 두 번 차감하지 않는다', async () => {
    const f = fixture();
    let user = f.user(); user.gold += 10; user.exp += 20;
    await f.store.commit([user], { defer: true });
    user = f.user(); user.point -= 300;
    usage.record(user, { amount: 300, category: 'character', action: 'rename', productName: '닉네임 변경권' });
    f.loseResponse(); await f.store.commit([user]);
    assert.equal(f.commands.filter(command => command === 'TransactWriteCommand').length, 1);
    const account = f.records.get(f.account.id);
    assert.equal(account.gold, 910); assert.equal(account.point, 4700);
    assert.equal(Object.keys(account[usage.OUTBOX]).length, 1);
    await f.store.commit([user]);
    assert.equal(f.records.get(f.account.id).point, 4700);
    assert.equal(f.commands.filter(command => command === 'TransactWriteCommand').length, 1);
});

test('중복 영수증으로 합친 거래가 취소되어도 먼저 얻은 지연 보상은 보존한다', async () => {
    const f = fixture();
    let user = f.user(); user.gold += 10; user.exp += 20;
    await f.store.commit([user], { defer: true });
    user = f.user(); user.inventory.card.pop();
    const receipt = { id: 'receipt', result: 'already committed' };
    f.records.set(receipt.id, receipt);
    await assert.rejects(f.store.commit([user], { extras: [{ Put: { TableName: 'test-only', Item: receipt, ConditionExpression: 'attribute_not_exists(id)' } }] }), /receipt conflict/);
    assert.equal(f.records.get(f.account.id).gold, 910);
    assert.equal(f.records.get(user.id).exp, 143);
    assert.equal(f.records.get(user.id).inventory.card.length, 4);
    assert.equal(f.user().gold, 910);
    assert.equal(f.user().exp, 143);
});

test('오래된 화면의 지연 저장이 최신 공유 잔액을 덮어쓰지 못한다', async () => {
    const f = fixture(), old = f.user(), fresh = f.user();
    fresh.gold += 20; await f.store.commit([fresh], { defer: true });
    old.gold += 5;
    await assert.rejects(f.store.commit([old], { defer: true }), /변경/);
    assert.equal(f.user().gold, 920);
});

test('전송·보상 저장 실패 시 캐시와 DB에는 차감·지급이 모두 반영되지 않는다', async () => {
    const f = fixture(), user = f.user();
    const before = structuredClone([...f.records]);
    user.gold -= 100; user.inventory.card.pop();
    f.reject();
    await assert.rejects(f.store.commit([user]), /isolated write failure/);
    assert.deepEqual([...f.records], before);
    assert.equal(f.user().gold, 900);
    assert.equal(f.user().inventory.card.length, 4);
});

test('공용 상자를 열면 수량만 계정에서 줄고 결과 카드는 여는 캐릭터에 생긴다', async () => {
    const f = fixture(), user = f.user();
    user.inventory.item.find(item => item.id === 1).count--;
    user.inventory.card.push({ id: 3, star: 11, type: '각성' });
    await f.store.commit([user]);
    assert.equal(f.records.get(f.account.id).items.find(item => item.id === 1).count, 3);
    assert.equal(f.records.get(user.id).inventory.card.at(-1).star, 11);
    assert.equal(f.records.get(f.account.id).inventory, undefined);
});

test('새로 얻은 이벤트 리스트 종이는 캐릭터에만 저장하고 다른 캐릭터에게 공유하지 않는다', async () => {
    const f = fixture(), user = f.user();
    user.inventory.item.push({ id: 3, count: 2 }); user.boundItems[3] = 1;
    await f.store.commit([user]);
    assert.deepEqual(f.commands, ['UpdateCommand'], '캐릭터 저장 한 번만 필요하다');
    assert.deepEqual(f.records.get(user.id).inventory.item.find(item => item.id === 3), { id: 3, count: 2 });
    assert.equal(f.records.get(user.id).boundItems[3], 1);
    const account = f.records.get(f.account.id);
    assert.ok(!account.items.some(item => item.id === 3));
    const other = accounts.hydrate({ id: 'second', inventory: { item: [{ id: 3, count: 7 }] } }, account);
    assert.deepEqual(other.inventory.item.filter(item => item.id === 3), [{ id: 3, count: 7 }]);
    assert.equal(other.boundItems[3], undefined);
    assert.equal(other.inventory.item.find(item => item.id === 1).count, 4, '나머지 이벤트 아이템은 공유한다');
});

test('부캐에서 쓴 포인트도 기존 계정 ID와 계정 이름으로 집계한다', () => {
    const user = { id: 'character:second', accountId: 'account:original-id', accountName: '원래이름', name: '새이름', point: 700 };
    usage.record(user, { amount: 300, category: 'character', action: 'rename', productName: '닉네임 변경권' });
    const event = usage.pending(user, 1000)[0];
    assert.equal(event.user_id, 'original-id');
    assert.equal(event.nickname, '원래이름');
    assert.equal(event.details.characterName, '새이름');
});

test('신규 티켓 등록은 기존 운영 설정과 인덱스를 보존하며 재실행해도 중복하지 않는다', () => {
    const { prepare } = require('../scripts/register_character_items');
    const before = { Item: [{ name: '기존 아이템', type: '재료', desc: '운영 설정' }], Shop: { 포인트: [], 패키지: [] } };
    const after = prepare(before);
    assert.deepEqual(after.Item[0], before.Item[0]);
    assert.equal(before.Item.length, 1);
    assert.equal(after.Item.length, 5);
    assert.equal(after.Shop.포인트.length, 1);
    assert.equal(after.Shop.포인트[0].price.amount, 300);
    after.Item[1].desc = '운영자가 수정'; after.Shop.포인트[0].price.amount = 123;
    assert.deepEqual(prepare(after), after);
    const itemsOnly = prepare(before, { itemsOnly: true });
    assert.equal(itemsOnly.Item.length, 5);
    assert.deepEqual(itemsOnly.Shop, before.Shop);
});
