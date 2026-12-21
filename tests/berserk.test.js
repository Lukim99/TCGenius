const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DynamoDBDocumentClient } = require('@aws-sdk/lib-dynamodb');
const fs = require('node:fs');
const path = require('node:path');

DynamoDBDocumentClient.prototype.send = async command => {
    if (command.constructor.name === 'ScanCommand') return { Items: [] };
    if (['PutCommand', 'UpdateCommand'].includes(command.constructor.name)) return {};
    assert.equal(command.constructor.name, 'GetCommand', '운영 DB 쓰기 금지');
    if (command.input.TableName !== 'rpgenius_data') return {};
    const file = path.join(__dirname, '../DB/RPGenius', command.input.Key.key + '.json');
    return { Item: { data: fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : {} } };
};
const rpg = require('../rpgenius');
const training = require('../training');
const art = require('../card_composite');
const cards = require('../DB/RPGenius/CharacterCards.json');

test('18종 광폭 카드는 전용 표지·아이콘·필드 이미지·컷씬을 가지며 훈련장에서 고유 스킬을 사용한다', async () => {
    await rpg.initRpgeniusData();
    for (const [id, data] of cards.entries()) {
        const card = { id, name: data.name, type: '광폭', star: 4 };
        const skill = rpg.berserk.definition(card);
        assert.ok(skill, data.name);
        assert.ok(art.getCoverPath(data.name, '광폭'));
        for (const square of [true, false]) for (const star of [4, 8, 11]) {
            const layers = art.resolveCardLayers({ ...card, square, star });
            assert.ok(layers?.character.includes('광폭') && layers.border, data.name);
        }
        assert.ok(fs.existsSync(path.join(__dirname, '../public/assets/berserk/field', data.name + '.png')));
        const scene = rpg.berserk.scene(card, skill.name);
        assert.ok(scene.duration > 0);
        for (const url of [scene.url, scene.posterUrl]) assert.ok(fs.existsSync(path.join(__dirname, '../public', decodeURIComponent(url.slice(8)))));

        const user = new rpg.RPGUser('광폭검증' + id, 'rage-test-' + id);
        user.main_card = card; user.need_character_card_select = false;
        const u = training.configure(user, { player: { atk: 1000, hp: 10000, mp: 5000 }, target: { def: 0, counterAttack: false } });
        assert.match(await rpg.useSkillInField(u, skill.name), /충전/);
        u.field.rage.at -= 101000;
        if (data.name === '이익태') {
            assert.match(await rpg.useSkillInField(u, skill.name), /소환/);
            assert.equal(u.field.rage.value, 100);
            u.field.sunata = { expired_at: Date.now() + 20000, buff: 0 };
        }
        const message = await rpg.useSkillInField(u, skill.name);
        assert.doesNotMatch(message, /^❌/, data.name + ' ' + message);
        assert.equal(u.field.rage.value, 0, data.name);
        assert.equal(u.field.skillCooldowns[skill.name], undefined);
        const later = u.field.rage.until + 1;
        rpg.berserk.ticks(rpg.calculateUserStats(u), u.field, u.field.rage.target, later);
        assert.equal(u.field.rage.name, undefined);
        rpg.clearFieldRuntimeTimers(u.name);
    }
});

test('실제 레이드 구국의 결단과 PvP 클라이맥스의 충전 제한 및 치명타', async () => {
    const party = require('../partyquest'), pvp = require('../pvp');
    const member = async (name, id) => {
        const u = new rpg.RPGUser(name, name);
        u.main_card = { id, type: '광폭', star: 4 };
        u.need_character_card_select = false; u.level = 300; u.unlockedRaids = ['mansionNormal'];
        await u.save(); return u;
    };
    const glen = await member('광폭레이드검증', 2), ken = await member('광폭결투검증', 6);
    const created = await party.createRoom(glen.name, 'mansionNormal');
    assert.ok(created.roomId, JSON.stringify(created));
    try {
        party.setReady(glen.name, true);
        assert.equal((await party.start(glen.name)).ok, true);
        const room = party.getRoomOf(glen.name), caster = room.members[0];
        room.introUntil = 0;
        assert.ok(caster.skills.includes('구국의 결단'));
        assert.match(party.useSkill(glen.name, '구국의 결단').error, /충전/);
        caster.runtime.rage.at -= 101000;
        assert.equal(party.useSkill(glen.name, '구국의 결단').ok, true);
        assert.ok(caster.runtime.shield > 0);
        party.__test.applyDamageToMember(room, caster, caster.runtime.hpMax * 10, '검증 공격');
        assert.equal(caster.runtime.hp, 1 + Math.round(caster.runtime.hpMax * .06));
    } finally { party.leaveRoom(glen.name); }

    let time = Date.now(); pvp.__setNow(() => time);
    try {
        pvp.ensurePvpState(ken).daily.opponents = [{ name: glen.name, rating: 1000 }];
        assert.equal((await pvp.startBattle(ken, glen.name)).ok, true);
        const battle = ken.pvp.battle;
        time = battle.me.nextActionAt;
        battle.opp.nextActionAt = time + 200000; battle.opp.hp = 1e9;
        battle.me.skillCooldowns = {};
        assert.match(pvp.playerSkill(ken, '클라이맥스').message, /충전/);
        battle.me.runtime.rage.at -= 101000;
        const result = pvp.playerSkill(ken, '클라이맥스');
        assert.equal(result.ok, true);
        assert.ok(battle.events.some(event => event.berserkCutscene?.skill === '클라이맥스'));
        assert.ok(battle.events.some(event => event.skillName === '클라이맥스' && event.damage > 0 && event.criticalCount > 0));
    } finally { pvp.__setNow(null); }
});

test('18종 광폭 스킬을 레이드와 PvP의 스킬 입력으로 시전한다', async () => {
    const party = require('../partyquest'), pvp = require('../pvp');
    const makeUser = async (name, id) => {
        const u = new rpg.RPGUser(name, name);
        u.main_card = { id, type: '광폭', star: 4 };
        u.level = 300; u.need_character_card_select = false; u.unlockedRaids = ['mansionNormal'];
        await u.save();
        return u;
    };
    const opponent = await makeUser('광폭결투상대', 2);
    for (const [id, data] of cards.entries()) {
        const u = await makeUser('광폭통합검증' + id, id);
        const skill = rpg.berserk.definition(u.main_card).name;
        const created = await party.createRoom(u.name, 'mansionNormal');
        assert.ok(created.roomId);
        try {
            party.setReady(u.name, true);
            assert.ok((await party.start(u.name)).ok);
            const room = party.getRoomOf(u.name), runtime = room.members[0].runtime;
            room.introUntil = 0;
            assert.match(party.useSkill(u.name, skill).error, /충전/);
            if (id === 17) {
                assert.equal(runtime.mpMax, 0);
                const hp = runtime.hp = Math.floor(runtime.hpMax / 2);
                assert.equal(party.useSkill(u.name, '후하요').ok, true);
                assert.equal(runtime.hp, hp - Math.round(hp * .10));
                runtime.actionUntil = 0;
            }
            runtime.rage.at -= 101000;
            if (data.name === '이익태') runtime.sunata = { expired_at: Date.now() + 30000, nextAttackAt: Date.now() + 5000 };
            assert.equal(party.useSkill(u.name, skill).ok, true, data.name);
            assert.equal(runtime.cooldownsUntil[skill], undefined);
            if (id === 17) assert.equal(runtime.shield, Math.round(Math.floor(runtime.hpMax / 2) * .10));
        } finally { party.leaveRoom(u.name); }

        let time = Date.now(); pvp.__setNow(() => time);
        try {
            pvp.ensurePvpState(u).daily.opponents = [{ name: opponent.name, rating: 1000 }];
            assert.ok((await pvp.startBattle(u, opponent.name)).ok);
            const battle = u.pvp.battle;
            time = battle.me.nextActionAt;
            battle.opp.nextActionAt = time + 200000; battle.opp.hp = 1e9;
            battle.me.skillCooldowns = {};
            assert.match(pvp.playerSkill(u, skill).message, /충전/);
            if (id === 17) {
                const hp = battle.me.hp = Math.floor(battle.me.maxHp / 2);
                assert.equal(pvp.playerSkill(u, '후하요').ok, true);
                assert.equal(battle.me.hp, hp - Math.round(hp * .10));
                time = battle.me.nextActionAt;
            }
            battle.me.runtime.rage.at -= 101000;
            if (data.name === '이익태') battle.me.runtime.summon = { name: '수나타', until: time + 30000, nextAttackAt: time + 5000 };
            assert.equal(pvp.playerSkill(u, skill).ok, true, data.name);
            assert.ok(battle.events.some(event => event.berserkCutscene?.skill === skill));
            if (id === 17) {
                assert.equal(battle.me.shield.amount, Math.round(Math.floor(battle.me.maxHp / 2) * .10));
                assert.equal(battle.me.shield.until, time + 5000);
            }
        } finally { pvp.__setNow(null); }
    }
});

test('충전력 50%와 3회째 광폭 피해, 지속 중 충전 차단', () => {
    const stats = { berserkCard: { id: 6, star: 4, type: '광폭' }, atk: 100, equipment181: { '이름 없는 한 수': 3, '백지 훈장': 2 } };
    const runtime = {};
    assert.equal(rpg.berserk.gauge(stats, runtime, 1000, 11000, 3).charge, 19);
    assert.equal(rpg.berserk.gauge(stats, runtime, 1000, 11000, 3).charge, 24);
    assert.equal(rpg.berserk.gauge(stats, runtime, 1000, 11000, 8).charge, 36);
    const ctx = { stats, runtime, cooldowns: {}, resources: {}, allies: [], now: 20000, target: '훈련장' };
    for (let i = 1; i <= 3; i++) {
        rpg.berserk.gauge(stats, runtime, 1000, ctx.now, 100);
        const [hit] = rpg.berserk.cast(ctx);
        assert.ok(Math.abs(hit.rawDamage - 280 * (i === 3 ? 2 : 1.30)) < 1e-8);
        assert.equal(hit.extra.forceCritical, true);
    }
    runtime.rage.until = 30000;
    assert.equal(rpg.berserk.gauge(stats, runtime, 1000, 25000, 40).charge, 0);
    assert.equal(rpg.berserk.gauge(stats, runtime, 1000, 32000).charge, 3);
});

test('광폭 변환석은 광폭 카드만 선택해 성급을 유지하고 다른 캐릭터로 변환한다', async () => {
    await rpg.initRpgeniusData();
    const u = new rpg.RPGUser('광폭변환검증', 'rage-stone');
    const name = '광폭 캐릭터 변환석';
    const id = rpg.getDataCache('Item', []).findIndex(item => item?.name === name);
    u.inventory.card = [{ id: 0, type: '각성', star: 8 }, { id: 0, type: '광폭', star: 8 }];
    rpg.addInventoryItem(u, id, 1);
    await rpg.useItem(u, name, 1);
    assert.equal(rpg.getWebItemUsePending(u).options.length, 1);
    assert.match(rpg.resolveWebItemUsePending(u, 1), /광폭 카드만/);
    assert.ok(u.pendingAction);
    assert.match(rpg.resolveWebItemUsePending(u, 2), /변환되었습니다/);
    assert.equal(u.inventory.card[1].type, '광폭');
    assert.equal(u.inventory.card[1].star, 8);
    assert.notEqual(u.inventory.card[1].id, 0);
    assert.ok(rpg.berserk.definition(u.inventory.card[1]));
});

test('광폭 변환석은 이름의 등급까지만 쓸 수 있고 등급 표시가 없으면 제타 미만에만 쓴다', async () => {
    await rpg.initRpgeniusData();
    const items = rpg.getDataCache('Item', []), itemId = name => items.findIndex(item => item?.name === name);
    // 변환석마다 쓸 수 있는 가장 높은 등급. 8은 9성, 9는 제타, 10은 시그마, 11은 오메가다.
    for (const [name, top] of [['광폭 캐릭터 변환석', 8], ['제타 광폭 캐릭터 변환석', 9], ['시그마 광폭 캐릭터 변환석', 10], ['오메가 광폭 캐릭터 변환석', 11]]) {
        const u = new rpg.RPGUser('광폭등급검증' + top, 'rage-stone-' + top);
        u.inventory.card = [{ id: 0, type: '광폭', star: top + 1 }, { id: 0, type: '광폭', star: top }];
        rpg.addInventoryItem(u, itemId(name), 2);
        await rpg.useItem(u, name, 1);
        assert.deepEqual(rpg.getWebItemUsePending(u).options.map(option => option.value), [2], name);
        if (top < 11) assert.match(rpg.resolveWebItemUsePending(u, 1), /해당 등급 카드는/, name);
        assert.match(rpg.resolveWebItemUsePending(u, 2), /변환되었습니다/, name);
        assert.equal(u.inventory.card[1].star, top);
        u.inventory.card = [{ id: 0, type: '광폭', star: top + 1 }];
        if (top < 11) assert.match(await rpg.useItem(u, name, 1), /변환할 광폭 카드가 없습니다/, name);
    }
    // 등급 표시가 없는 각성 변환석은 예전처럼 오메가 각성 카드에도 쓸 수 있다.
    const u = new rpg.RPGUser('각성등급검증', 'awaken-stone');
    u.inventory.card = [{ id: 0, type: '각성', star: 11 }];
    rpg.addInventoryItem(u, itemId('각성 캐릭터 변환석'), 1);
    await rpg.useItem(u, '각성 캐릭터 변환석', 1);
    assert.match(rpg.resolveWebItemUsePending(u, 1), /변환되었습니다/);
});

test('샷 업은 고정 덱의 남은 시간을 보존하고 실제 조커 교체에만 제외 효과를 적용한다', t => {
    const deck = require('../ilion_cards');
    const runtime = { ilion: { deck: [{ name: '별', until: 4000 }], balanceHits: 0 } };
    const cooldowns = { '헤즈업': 20000 };
    // 빈칸을 무작위로 채우므로 환희와 균형이 고정 덱에 들어가지 않도록 한다.
    t.mock.method(Math, 'random', () => 0);
    deck.freeze(runtime, cooldowns, 0, 0, {}, 1000, 9000);
    const fixed = runtime.ilion.deck.map(card => card.name);
    assert.equal(fixed.length, 2);
    const draw = (name, now) => {
        const available = deck.cards.filter(card => !runtime.ilion.deck.some(held => held.name === card.name));
        const index = available.findIndex(card => card.name === name);
        assert.ok(index >= 0);
        return deck.draw(runtime, cooldowns, 0, 0, now, () => (index + .5) / available.length);
    };
    assert.equal(draw('환희', 2000).excluded, null);
    assert.equal(draw('균형', 3000).excluded, '환희');
    assert.equal(cooldowns['헤즈업'], 18300);
    assert.equal(deck.views(runtime, 4000)[0].until - 4000, 3000);
    assert.deepEqual(deck.views(runtime, 9000).map(card => card.name), fixed);
    assert.equal(runtime.ilion.balanceHits, 0);
    assert.equal(deck.views(runtime, 10000)[0].until - 10000, 2000);
});

test('최상급 편린 한 주기의 보상 1,000회와 141 이상 일반 필드 경계', async t => {
    await rpg.initRpgeniusData();
    const user = new rpg.RPGUser('최상급편린검증', 'fragment-test');
    user.main_card = { id: 0, type: '일반', star: 7 };
    t.mock.method(Math, 'random', () => 0);
    const fields = rpg.getRegularFieldDungeons();
    const first = fields.find(field => field.requireLevel === 141);
    for (const dungeon of [...fields.filter(f => f.requireLevel >= 141), { ...first, requireLevel: 191 }, fields.find(f => f.requireLevel === 131)]) {
        user.level = dungeon.requireLevel; user.hp = 1e9;
        user.field = { name: dungeon.name, killCount: 0, skillCooldowns: {}, equipmentState: {} };
        user.pendingFragment = null;
        rpg.buildHuntResult(user, dungeon, dungeon.hp * 5, { hitCount: 1, disableCritical: true, disableEquipmentBonusDamage: true, isBotAutoAttack: true });
        assert.equal(user.pendingFragment, dungeon.requireLevel >= 141 ? 'supreme' : 'high', dungeon.name);
        rpg.clearFieldRuntimeTimers(user.name);
    }
    const counts = {};
    for (let i = 0; i < 1000; i++) {
        user.pendingFragment = 'supreme';
        const before = user.inventory.card.length;
        const message = rpg.consumeFragment(user);
        assert.doesNotMatch(message, /^❌/);
        const card = user.inventory.card.length > before && user.inventory.card.at(-1);
        const reward = card ? (card.star + 1) + '성 ' + card.type : message.split('\n').at(-1).replace(/^- /, '');
        counts[reward] = (counts[reward] || 0) + 1;
        if (card) user.inventory.card.pop();
    }
    assert.deepEqual(counts, {
        '🪙 +1,000,000': 330, '🪙 +3,000,000': 150, '🪙 +5,000,000': 65, '🪙 +10,000,000': 15,
        '상급 강화석 x30': 110, '상급 강화석 x50': 60, '상급 강화석 x100': 20,
        '8성 일반': 55, '8성 전직': 15, '9성 일반': 20, '9성 전직': 5,
        '헬 초대장 x100': 50, '헬 초대장 x300': 22, '헬 초대장 x500': 10, '헬 초대장 x1,000': 3,
        '헬 도전장 x50': 40, '헬 도전장 x150': 18, '헬 도전장 x250': 8, '헬 도전장 x500': 2, '초월 상자 x1': 2
    });
});

test('광폭조합은 같은 캐릭터, 같은 등급의 일반, 전직, 각성 1장씩과 결정 1개를 소모하고 잘못된 조합은 차감하지 않는다', async () => {
    await rpg.initRpgeniusData();
    const items = rpg.getDataCache('Item', []);
    const crystalId = items.findIndex(item => item?.name === rpg.BERSERK_CRYSTAL_NAME);
    assert.ok(crystalId >= 0 && rpg.BERSERK_COMBINE_CRYSTALS === 1);
    const user = new rpg.RPGUser('광폭조합검증', 'rage-combine-test');
    const card = (type, star = 4, id = 0) => ({ id, star, type });
    user.inventory.card = [card('일반'), card('전직'), card('각성'), card('각성', 5), card('일반', 4, 1), card('전직')];
    user.inventory.item = [{ id: crystalId, count: 2 }];
    const before = structuredClone(user.inventory);
    // 장수 부족, 중복 번호, 없는 번호, 종류 중복, 등급 불일치, 캐릭터 불일치
    for (const numbers of [[1, 2], [1, 1, 3], [1, 2, 9], [1, 2, 6], [1, 2, 4], [5, 2, 3]]) assert.ok(rpg.runBerserkCombine(user, numbers).error, numbers.join());
    assert.deepEqual(user.inventory, before);
    user.inventory.item[0].count = 0;
    assert.match(rpg.runBerserkCombine(user, [3, 1, 2]).error, /광폭의 결정 0\/1/);
    assert.equal(user.inventory.card.length, 6);
    user.inventory.item[0].count = 2;
    // 4성 이하는 광폭이 될 수 없다.
    user.inventory.card.push(card('일반', 3), card('전직', 3), card('각성', 3));
    assert.ok(rpg.runBerserkCombine(user, [7, 8, 9]).error);
    const result = rpg.runBerserkCombine(user, [3, 1, 2]);
    assert.deepEqual(result.resultCard, { id: 0, star: 4, type: '광폭' });
    assert.ok(rpg.berserk.definition(result.resultCard));
    assert.deepEqual(user.inventory.card.slice(0, 3), [card('각성', 5), card('일반', 4, 1), card('전직')]);
    assert.deepEqual(user.inventory.card.at(-1), result.resultCard);
    assert.equal(rpg.getBerserkMaterials(user).crystal.count, 1);
});

test('광폭의 결정 조각은 일반 사냥에서 0.5%에 드랍률 보정을 곱해 떨어지고 100개로 결정 1개를 제작한다', async t => {
    await rpg.initRpgeniusData();
    const items = rpg.getDataCache('Item', []);
    const fragmentId = items.findIndex(item => item?.name === rpg.BERSERK_FRAGMENT_NAME);
    const count = (user, id) => (user.inventory.item.find(entry => entry.id === id) || { count: 0 }).count;
    assert.ok(fragmentId >= 0 && rpg.BERSERK_FRAGMENT_DROP_CHANCE === .005);
    const user = new rpg.RPGUser('광폭조각검증', 'rage-fragment-test');
    user.main_card = { id: 0, type: '일반', star: 7 };
    const dungeon = rpg.getRegularFieldDungeons().find(field => field.requireLevel === 131);
    const hunt = () => {
        user.level = dungeon.requireLevel; user.hp = 1e9; user.pendingFragment = null;
        user.field = { name: dungeon.name, killCount: 0, skillCooldowns: {}, equipmentState: {} };
        rpg.buildHuntResult(user, dungeon, dungeon.hp * 5, { hitCount: 1, disableCritical: true, disableEquipmentBonusDamage: true, isBotAutoAttack: true });
        rpg.clearFieldRuntimeTimers(user.name);
    };
    // 다른 사냥 드랍처럼 0.5%에 아이템 드랍률과 레벨 차 보정(제 레벨 사냥터 1.2배)을 곱한다: 0.6%.
    let roll = .0059;
    t.mock.method(Math, 'random', () => roll);
    hunt();
    assert.equal(count(user, fragmentId), 1);
    roll = .006; hunt();
    assert.equal(count(user, fragmentId), 1);
    // 아이템 드랍률 +10%(루킴의 축복)면 0.66%: 0.0063은 축복이 있을 때만 떨어진다.
    roll = .0063; hunt();
    assert.equal(count(user, fragmentId), 1);
    user.blessings.rukim = Date.now() + 60_000; hunt();
    assert.equal(count(user, fragmentId), 2);
    user.blessings.rukim = 0;
    assert.match(fs.readFileSync(path.join(__dirname, '../rpgenius.js'), 'utf8'), /rollAwakeningGemDrop\(user, BERSERK_FRAGMENT_NAME, BERSERK_FRAGMENT_DROP_CHANCE \* dropMultiplier \* levelMultiplier\);/);

    user.inventory.item = [{ id: fragmentId, count: 199 }];
    assert.equal(rpg.getCraftRecipeStatus(user, rpg.BERSERK_CRYSTAL_NAME, 1).maxCraftable, 1);
    assert.doesNotMatch(rpg.craftRecipeByName(user, rpg.BERSERK_CRYSTAL_NAME, 1), /^❌/);
    assert.equal(count(user, fragmentId), 99);
    assert.equal(rpg.getBerserkMaterials(user).crystal.count, 1);
    assert.match(rpg.craftRecipeByName(user, rpg.BERSERK_CRYSTAL_NAME, 1), /^❌/);
});
