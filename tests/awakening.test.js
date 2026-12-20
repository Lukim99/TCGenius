const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DynamoDBDocumentClient } = require('@aws-sdk/lib-dynamodb');
const characters = require('../DB/RPGenius/CharacterCards.json');
const awakening = require('../card_awakening');
const items = [...require('../scripts/init_awakening_items').definitions, ...require('../DB/RPGenius/Item.json').filter(i => i.use === '변환' || (i.use === '각성캐릭터변환' && i.can) || ['캐릭터 변환석', '[7월]만능 캐릭터 변환석'].includes(i.name))];
const equipment = structuredClone(require('../DB/RPGenius/Equipment.json'));
equipment.weapon.push(...require('../transcend_equipment').definitions.weapon.filter(i => ['초심권', '엘리멘탈 부스터'].includes(i.name)));
const writes = [];
// 실제 게임 모듈을 사용하되 모든 DB 입출력은 격리한다. 환경 파일을 읽지 않는다.
DynamoDBDocumentClient.prototype.send = async command => {
    const input = command.input;
    if (command.constructor.name === 'GetCommand') {
        if (input.TableName !== 'rpgenius_data') return {};
        const file = path.join(__dirname, '../DB/RPGenius', input.Key.key + '.json');
        if (input.Key.key === 'Item') return { Item: { data: structuredClone(items) } };
        if (input.Key.key === 'Equipment') return { Item: { data: structuredClone(equipment) } };
        return { Item: { data: fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {} } };
    }
    if (command.constructor.name === 'ScanCommand') return { Items: [] };
    if (['UpdateCommand', 'PutCommand'].includes(command.constructor.name)) { writes.push(structuredClone(input)); return {}; }
    throw new Error('Unexpected isolated DB command: ' + command.constructor.name);
};
const rpg = require('../rpgenius');
const party = require('../partyquest').__test;
const pvp = require('../pvp');
const card = (name, star = 4, type = '각성') => ({ id: characters.findIndex(c => c.name === name), star, type });
const passive = (name, star) => awakening.getPassive(card(name, star));
function user(name, star = 4, type = '각성') {
    const u = new rpg.RPGUser('각성테스트-' + name, 'awakening-' + name);
    u.main_card = card(name, star, type); u.equipments = {}; u.need_character_card_select = false;
    u.hp = u.mp = 100000; u.avatarMigrated = true;
    return u;
}
async function rolls(value, fn) {
    const original = Math.random; let i = 0;
    Math.random = () => Array.isArray(value) ? value[i++ % value.length] : value;
    try { return await fn(); } finally { Math.random = original; }
}
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, actual + ' ≠ ' + expected);

test('타이란트 슬롯은 잃은 체력이 바뀔 때만 증감하고 회복하면 원래 스탯으로 돌아온다', () => {
    const { applyMissingHp } = require('../slot_runtime');
    const stats = { atk: 1500, baseAtk: 1000, plusStats: { atk: .5 }, def: 1000, finalDamage: .1, extraDamage: .2 };
    const slots = { missingHpDef: .002, missingHpAttack: .002, missingHpFinal: .002, missingHpExtra: .002 };
    applyMissingHp(stats, slots, 500, 1000);
    assert.equal(stats.atk, 1600); assert.equal(stats.def, 1100);
    near(stats.finalDamage, .2); near(stats.extraDamage, .3);
    const once = structuredClone(stats);
    applyMissingHp(stats, slots, 500, 1000); assert.deepEqual(stats, once);
    applyMissingHp(stats, slots, 1000, 1000);
    assert.equal(stats.atk, 1500); assert.equal(stats.def, 1000);
    near(stats.finalDamage, .1); near(stats.extraDamage, .2);
});

test('빵귤 교차 공격 슬롯은 각성 없이도 발동하며 간접 공격·중복 처리에는 누적하지 않는다', () => {
    const stats = { alternateDamage: .1 }, runtime = {};
    for (const [kind, indirect, expected] of [['basic', false, 0], ['skill', false, .1], ['basic', true, 0], ['skill', false, 0], ['basic', false, .1]]) {
        const extra = { isBasic: kind === 'basic', summonAttack: indirect };
        awakening.prepareAttack(stats, runtime, {}, extra, kind, 1000);
        near(extra.damageBonusMul || 0, expected);
        awakening.prepareAttack(stats, runtime, {}, extra, kind, 1000);
        near(extra.damageBonusMul || 0, expected);
    }
});

test('소환수 공격력 슬롯은 직접 소환 공격에 적용하고 지속 피해를 중복 증폭하지 않는다', async () => {
    const stats = { atk: 1000, crit: 0, summonAttack: .2 };
    const hit = extra => rpg.calculateAttackHitResult(1000, 0, 0, stats, {}, extra, {}).finalDamage;
    await rolls(.5, () => {
        assert.equal(hit({ summonAttack: true }), 1200);
        assert.equal(hit({ summonAttack: true, dotAttack: true }), 1000);
        assert.equal(hit({ isBasic: true }), 1000);
    });
});
test.before(() => rpg.initRpgeniusData());

test('켄시의 네 타입은 수정된 고정 치명타 피해량과 확률을 적용한다', () => {
    for (const [type, critMul, crit] of [['일반', .10, 0], ['전직', .05, .05], ['각성', .15, -.05], ['광폭', 0, .10]]) {
        for (const star of [0, 11]) {
            const u = user('켄시', star, type);
            const slots = rpg.calculateCardSlotEffects(u);
            near(slots.critMul, critMul); near(slots.crit, crit);
        }
    }
});

test('공격력%는 스탯포인트·각성·슬롯·포션을 plusStats.atk에 합산한다', () => {
    const u = user('오버라이드');
    const flat = rpg.calculateUserStats({ ...u, main_card: { ...u.main_card, type: '전직' } }).atk + 40;
    u.statPointStats.atk = 20;
    u.card_slot = [card('빵귤')];
    u.battleCryPotion = { amount: .25, expired_at: Date.now() + 60000 };
    const meta = {};
    const stats = rpg.calculateUserStats(u, meta);
    const bonus = .20 + passive('오버라이드').attackValue + rpg.calculateCardSlotEffects(u).finalAttackBonus + .25;
    near(meta.plusStats.atk, bonus);
    assert.equal(stats.atk, Math.round(flat * (1 + bonus)));
    assert.equal(stats.finalAtk, undefined);
    u.battleCryPotion.expired_at = Date.now() - 1;
    const expired = rpg.calculateUserStats(u);
    near(expired.plusStats.atk, bonus - .25);
    assert.equal(expired.atk, Math.round(flat * (1 + bonus - .25)));
});

test('훈련장에 직접 입력한 공격력은 장비·스탯포인트%를 다시 적용하지 않는다', () => {
    const u = user('빵귤', 4, '일반');
    u.statPointStats.atk = 100;
    u.field = { training: { overrides: { atk: 1000 } } };
    const meta = {}, stats = rpg.calculateUserStats(u, meta);
    assert.equal(stats.atk, 1000); assert.equal(stats.baseAtk, 1000);
    assert.equal(meta.plusStats.atk, 0);
});

test('조건부·타격별·10번째 공격력%도 하나의 합계이며 최종 피해와는 구분한다', async () => {
    const stats = { atk: 2000, baseAtk: 1000, plusStats: { atk: 1 }, crit: 0, finalDamage: .20 };
    const saved = structuredClone(stats);
    await rolls(.5, () => {
        const hit = rpg.calculateAttackHitResult(stats.atk, 0, 0, stats, {}, {
            isBasic: true, comboHitCount: 2, tenthAtkStart: 8, tenthAtkBonus: .50,
            attackPercentBonus: .30, damageBonusMul: .25,
            perAttackUnitExtras: [{ attackPercentBonus: .10 }, { attackPercentBonus: .10 }]
        }, {});
        assert.deepEqual(hit.hitDamages, [3600, 4350]); // 2400/2900 × 피해 1.25 × 최종 피해 1.20
        assert.deepEqual(hit.hitDetails.map(detail => detail.isTenthAtk), [false, true]);
    });
    assert.deepEqual(stats, saved);
});

test('파티 역할·버프·보호막 공격력은 정적 공격력%와 합산하며 스냅샷을 보존한다', () => {
    const member = {
        name: '합산 테스트', position: '메인딜러',
        baseSnapshot: { stats: { atk: 1500, baseAtk: 1000, plusStats: { atk: .50 } }, slotEffects: { shieldAttack: .04 },
            transcendEquipment: { entries: [{ name: '강릉함씨 32대손', stage: 1 }], setCounts: {} } },
        runtime: { atkBuff: .20, equipmentAtkBuffs: {}, shield: 100, shieldHits: 10, shieldExpireAt: Date.now() + 10000 }
    };
    const room = { questId: 'blackHodu' };
    const saved = structuredClone(member.baseSnapshot);
    const stats = party.getPartyLiveStats(member, room);
    near(stats.plusStats.atk, .50 + .10 + .20 + .18 + .04);
    assert.equal(stats.atk, 2020);
    assert.deepEqual(member.baseSnapshot, saved);
    assert.equal(party.getPartyLiveStats(member, room).atk, 2020);
});

test('각성 자원·중첩 변화와 전투력의 조건부 공격력도 합산 공식을 따른다', () => {
    const stacks = { atk: 2100, baseAtk: 1000, plusStats: { atk: 1.10 }, awakening: { effect: 'stackAttack', value: .10 }, awakeningAttackBonus: .10 };
    near(awakening.runtimeAttackRatio(stacks, {}, 0, 0, 0, 3), 2300 / 2100);
    const hp = { atk: 2020, baseAtk: 1010, plusStats: { atk: 1 }, hp: 10000, awakening: { effect: 'hpAttack', value: 10 } };
    near(awakening.runtimeAttackRatio(hp, {}, 20000, 0, 0, 0), 2040 / 2020);
    const base = { atk: 2000, baseAtk: 1000, plusStats: { atk: 1 } };
    const power = rpg.computeCombatPowerFromStats(base, {}, {}).offense;
    const amplified = rpg.computeCombatPowerFromStats({ ...base, manaAmplifierFinalAtk: .10 }, {}, {}).offense;
    const noPercent = rpg.computeCombatPowerFromStats({ atk: 2000, manaAmplifierFinalAtk: .10 }, {}, {}).offense;
    assert.ok(amplified > power && amplified < noPercent);
});

test('공격 도중 발동한 마나번 공격력은 해당 타격과 다음 행동에 한 번씩 적용한다', async () => {
    const u = user('빵귤', 4, '일반'); u.level = 300; u.statPointStats.atk = 100;
    u.equipments.hat = { id: equipment.hat.findIndex(item => item.name === '마나번 햇'), transcendStage: 1 };
    assert.ok(u.equipments.hat.id >= 0);
    u.field = { name: '공격력 테스트', buffs: {}, equipmentState: {} };
    const before = rpg.calculateUserStats(u), extra = { isBasic: true, attackUnitCount: 1, disableCritical: true };
    u.hp = before.hp; u.mp = before.mp;
    await rolls(.5, () => {
        const raw = rpg.applyTranscendPreAttack(u, { type: 'normal' }, before.atk, extra, 'basic', null);
        const after = rpg.calculateUserStats(u);
        near(after.plusStats.atk, before.plusStats.atk + .15);
        const expected = Math.round(before.baseAtk * (1 + before.plusStats.atk + .15));
        assert.equal(rpg.calculateAttackHitResult(raw, 0, 0, after, {}, extra, {}).finalDamage, expected);
        assert.equal(after.atk, expected);
    });
});

test('PVP의 동적 공격력도 plusStats.atk에 더하며 원본 스냅샷을 보존한다', () => {
    const side = { snapshot: { stats: { atk: 1500, baseAtk: 1000, plusStats: { atk: .50 } }, slotEffects: {} },
        runtime: { equipment: { manaBurnAttackBuff: { value: .20, until: Date.now() + 10000 } } } };
    const saved = structuredClone(side.snapshot);
    assert.equal(pvp.getCorridorMirrorStats(side).atk, 1700);
    near(pvp.getCorridorMirrorStats(side).plusStats.atk, .70);
    assert.deepEqual(side.snapshot, saved);
    side.runtime.equipment.manaBurnAttackBuff.until = Date.now() - 1;
    assert.equal(pvp.getCorridorMirrorStats(side).atk, 1500);
});

test('15종 × 8등급의 패시브·슬롯·스킬과 각성 이미지 레이어', () => {
    const compositor = require('../card_composite');
    for (const definition of awakening.definitions) for (let star = 4; star <= 11; star++) {
        const u = user(definition.name, star);
        assert.ok(rpg.calculateUserStats(u).awakening);
        const base = characters[u.main_card.id];
        assert.equal(rpg.getMainCardSkills(u).length, base.skills.length + base.class.skills.length);
        assert.ok(!awakening.formatPassive(u.main_card).includes('${'));
        const layers = compositor.resolveCardLayers({ name: definition.name, star, type: '각성' });
        assert.ok(layers, definition.name + ' ' + star);
        assert.ok(layers.character.includes('각성')); assert.ok(layers.background.includes('각성카드'));
        u.main_card = {}; u.card_slot = [card(definition.name, star)];
        assert.equal(rpg.calculateUserStats(u).awakening, null);
        const effects = rpg.calculateCardSlotEffects(u);
        for (const effect of definition.slots) {
            const key = effect.effect === 'basicDamageReduction' ? 'basicDamageBonus' : effect.effect;
            const sign = effect.effect === 'basicDamageReduction' ? -1 : 1;
            const exclusive = ['ilionDeckAttack', 'ilionCardDuration', 'ilionDeckSize', 'mentalMax', 'mentalRegen', 'mentalCostReduction', 'wonyoddiBasicCooldown'].includes(key);
            const gradeAttack = key === 'finalAttackBonus' ? [.01, .02, .03, .04, .06, .08, .10, .12][star - 4] : 0;
            near(effects[key], exclusive ? 0 : sign * effect.base + gradeAttack);
        }
    }
});

test('글렌첵·일레이나의 원래 기준 및 소수 배수, 오버라이드·진필규·안성재 공격력', () => {
    for (const [name, stat, divisor] of [['글렌첵', 'hp', 10000], ['일레이나', 'mp', 1000]]) {
        const u = user(name); u.statPointStats[stat] = divisor * 1.5;
        const normal = rpg.calculateUserStats({ ...u, main_card: { ...u.main_card, type: '전직' } });
        const awakened = rpg.calculateUserStats(u);
        assert.equal(awakened.atk, Math.round(normal.atk + awakened[stat] / divisor * 20));
        near(awakening.runtimeAttackRatio({ atk: 100, hp: 10000, mp: 1000, awakening: passive(name), awakeningAttackBonus: 0 }, {}, 15000, 1500, 0, 0), 1.1);
    }
    near(awakening.getAttackBonus(passive('오버라이드', 11), 0, 0), .29);
    near(awakening.getAttackBonus(passive('진필규', 11), .4 - .1, 0), .18);
    near(awakening.getAttackBonus(passive('진필규'), -.1, 0), 0);
    near(awakening.getAttackBonus(passive('안성재', 11), 0, 12), .153);
    const jin = user('진필규'); jin.field = { buffs: { receivedDamageReduction: { value: .4, expired_at: Date.now() + 10000 }, receivedDamageMultiplier: { value: 1.1, expired_at: Date.now() + 10000 } } };
    near(rpg.calculateUserStats(jin).awakeningAttackBonus, (.4 - .1 - .05) * .25);
});

test('빵귤 공격 종류 전환·첫 공격 제외·간접 피해 제외·실제 피해 기준 추가 피해', async () => {
    const stats = { atk: 1000, crit: 0, extraDamage: .5, awakening: passive('빵귤') }, runtime = {};
    for (const [kind, indirect, expected] of [['basic', false, 0], ['skill', false, .1], ['skill', false, 0], ['ultimate', true, 0], ['ultimate', false, .1], ['basic', false, .1]]) {
        const extra = { isBasic: kind === 'basic', summonAttack: indirect };
        awakening.prepareAttack(stats, runtime, {}, extra, kind, 1000);
        near(extra.awakeningExtraDamage || 0, expected);
        awakening.prepareAttack(stats, runtime, {}, extra, kind, 1000);
        near(extra.awakeningExtraDamage || 0, expected);
    }
    await rolls(.5, () => {
        const base = rpg.calculateAttackHitResult(1000, 200, 0, stats, {}, {}, {});
        const bonus = rpg.calculateAttackHitResult(1000, 200, 0, stats, {}, { awakeningExtraDamage: .1 }, {});
        assert.equal(bonus.finalDamage, base.finalDamage + Math.round(base.finalDamage * .1));
        assert.equal(bonus.damageComponents.reduce((sum, c) => sum + c.damage, 0), bonus.finalDamage);
    });
});

test('뭔마 연격 독립 추첨, 켄시 치확 감소, 마쉐비 수속성, 딜러장 확정 치명타', async () => {
    await rolls([0, .5, .5, .99, .5, .5], () => {
        const hits = rpg.calculateAttackHitResult(1000, 0, 0, { crit: 0, awakening: passive('뭔마') }, {}, { isBasic: true, comboHitCount: 64 }, {});
        assert.deepEqual(hits.hitDamages, Array.from({ length: 64 }, (_, index) => index % 2 === 0 ? 2000 : 1000));
    });
    near(awakening.skillCritMultiplier(card('켄시', 11)), .67);
    for (const [name, expected] of [['마쉐비', '수'], ['딜러장', true]]) {
        const extra = { isBasic: true, attackElement: '화' };
        awakening.prepareAttack({ awakening: passive(name) }, {}, {}, extra, 'basic', 0);
        assert.equal(name === '마쉐비' ? extra.attackElement : extra.forceCritical, expected);
    }
});

test('연격의 타격별 속성 강화는 다음 타격에 누적되지 않고 원본 능력치를 보존한다', async () => {
    await rolls(.5, () => {
        const stats = Object.freeze({ atk: 1000, crit: 1, critMul: 1.5, allElementAtk: 100, waterAtk: 200,
            lightAtk: 50, nonElementDamage: .2, lightFinalDamage: .1, critLightBonus: .1 });
        const modifiers = [{ allElementAtk: 100, waterAtk: 200 }, { lightAtk: 250 }, { darkAtk: 200 }, {}];
        const defender = { def: 100, waterRes: 50, lightRes: 80, darkRes: 90 };
        for (const element of ['화', '수', '명', '암', null]) {
            const extra = { isBasic: true, attackElement: element, deepWaterBonus: .15, bribeDarkBonus: .2 };
            const actual = rpg.calculateAttackHitResult(1000, 100, 0, stats, {},
                { ...extra, comboHitCount: modifiers.length, perAttackUnitExtras: modifiers }, defender);
            const expected = modifiers.map((modifier, index) => {
                const unitStats = { ...stats };
                for (const key of ['allElementAtk', 'fireAtk', 'waterAtk', 'lightAtk', 'darkAtk']) {
                    unitStats[key] = Number(stats[key] || 0) + Number(modifier[key] || 0);
                }
                return rpg.calculateAttackHitResult(1000, 100, 0, unitStats, {},
                    { ...extra, hitCount: 1, deepWaterBonus: index === 0 ? .15 : 0, bribeDarkBonus: index === 0 ? .2 : 0 }, defender).finalDamage;
            });
            assert.deepEqual(actual.hitDamages, expected, String(element));
            assert.equal(actual.finalDamage, expected.reduce((sum, damage) => sum + damage, 0));
        }
        assert.equal(stats.allElementAtk, 100); assert.equal(stats.waterAtk, 200);
    });
});

test('제우스 및 켄시 슬롯 최종 피해는 치명타 여부에 맞춰 반영', async () => {
    await rolls(.5, () => {
        const stats = { crit: 0, critMul: 1.5, awakening: passive('제우스'), criticalFinalDamage: .12 };
        const hit = extra => rpg.calculateAttackHitResult(1000, 0, 0, stats, {}, extra, {}).finalDamage;
        assert.equal(hit({}), 750);
        assert.equal(hit({ forceCritical: true }), 2055);
    });
    near(awakening.summonMultiplier({ awakening: passive('이익태', 11) }), 1.6);
});

test('흠시원 최초 타격·파티 공유·최고 수치·4초 갱신·대상 분리', () => {
    const target = {}, second = {}, extra = {};
    awakening.prepareAttack({ awakening: passive('흠시원', 11) }, {}, target, extra, 'basic', 1000);
    near(extra.awakeningCritChanceBonus, .08);
    awakening.prepareAttack({ awakening: passive('흠시원') }, {}, target, {}, 'basic', 2000);
    assert.deepEqual(target.awakeningCriticalResistance, { value: .08, until: 6000 });
    awakening.prepareAttack({}, {}, target, extra, 'basic', 5999); near(extra.awakeningCritChanceBonus, .08);
    awakening.prepareAttack({}, {}, second, extra, 'basic', 5999); assert.equal(extra.awakeningCritChanceBonus, undefined);
    awakening.prepareAttack({}, {}, target, extra, 'basic', 6000); assert.equal(extra.awakeningCritChanceBonus, undefined);
    awakening.prepareAttack({ awakening: passive('흠시원') }, {}, second, extra, 'basic', 6001); near(extra.awakeningCritChanceBonus, .01);
});

test('타이란트 HP 1·3초 무적·210초 재사용·전멸 예외 및 저장 후 카드 교체', async () => {
    const state = {}, p = passive('타이란트');
    assert.equal(awakening.resolveSurvival(p, state, 100, 0, 1000), 1);
    assert.equal(awakening.resolveSurvival(p, state, 1, 0, 3999), 1);
    assert.equal(awakening.resolveSurvival(p, state, 1, 0, 4000), 0);
    assert.equal(awakening.resolveSurvival(p, state, 100, 0, 211000), 1);
    assert.equal(awakening.resolveSurvival(p, state, 100, 0, 211001, true), 0);
    assert.equal(awakening.resolveSurvival(p, state, 0, 0, 211001), 0);
    const untouched = {}; assert.equal(awakening.resolveSurvival(p, untouched, 1, 1, 1000), 1); assert.deepEqual(untouched, {});
    const u = user('타이란트'); await u.save();
    const stats = rpg.calculateUserStats(u);
    assert.equal(rpg.resolveAwakeningHp(u.name, stats, 100, 0, 1000), 1);
    u.main_card = card('빵귤'); u.field = null; await u.save();
    const saved = await rpg.getRPGUserByName(u.name);
    assert.equal(saved.awakeningSurvival.readyAt, 211000);
    assert.equal(rpg.resolveAwakeningHp(u.name, stats, 100, 0, 4000), 0);
});

test('각성조합 3장·6재료 소모와 잘못된 조합의 무차감', () => {
    const u = user('빵귤'); u.inventory.card = [card('빵귤', 4, '전직'), card('빵귤', 4, '전직'), card('빵귤', 4, '전직')];
    u.inventory.item = items.slice(0, 6).map((_, id) => ({ id, count: 1 }));
    const before = structuredClone(u.inventory);
    for (const numbers of [[1, 1, 2], [1, 2], [1, 2, 4]]) assert.ok(rpg.runAwakeningCombine(u, numbers).error);
    assert.deepEqual(u.inventory, before);
    u.inventory.card[2].type = '각성'; assert.ok(rpg.runAwakeningCombine(u, [1, 2, 3]).error);
    u.inventory = structuredClone(before); u.inventory.item[5].count = 0;
    assert.ok(rpg.runAwakeningCombine(u, [1, 2, 3]).error); assert.equal(u.inventory.card.length, 3);
    u.inventory = structuredClone(before);
    assert.deepEqual(rpg.runAwakeningCombine(u, [1, 2, 3]).resultCard, card('빵귤'));
    assert.deepEqual(u.inventory.card, [card('빵귤')]); assert.equal(u.inventory.item.length, 0);
    assert.ok(rpg.runAwakeningCombine(u, [1, 2, 3]).error);
});

test('견고함과 빅뱅 동시 장착·일반 타입 유지·메인 전용 스탯', async () => {
    const u = user('빵귤', 4, '일반');
    const before = rpg.calculateUserStats(u);
    u.inventory.card = [{ ...u.main_card, specter: '빅뱅 스펙터' }]; u.main_card = {};
    rpg.addInventoryItem(u, 6, 1);
    assert.match(await rpg.useItem(u, '견고함 스펙터', 1), /카드/);
    assert.match(rpg.resolveWebItemUsePending(u, 1), /부여했습니다/);
    u.main_card = u.inventory.card.pop();
    assert.equal(u.main_card.type, '일반'); assert.equal(u.main_card.specter, '빅뱅 스펙터'); assert.equal(u.main_card.awakeningSpecter, '견고함 스펙터');
    const after = rpg.calculateUserStats(u);
    assert.equal(after.hp - before.hp, 100); near(after.pntPercent - before.pntPercent, .05); near(after.crit - before.crit, .05); near(after.cooldown - before.cooldown, .05);
    assert.equal(after.awakening, null); assert.equal(rpg.getMainCardSkills(u).at(-1).skill.name, '빅뱅');
    assert.match(rpg.formatSpecterLines(rpg.getCardAwakeningSpecter(u.main_card), 4).join('\n'), /100/);
});

test('각성 스펙터의 전직 카드 대상 선택·부여·교체 및 전직 스킬 유지', async () => {
    const u = user('빵귤', 4, '전직');
    const before = rpg.calculateUserStats(u);
    const skills = rpg.getMainCardSkills(u);
    u.inventory.card = [card('빵귤'), { ...u.main_card }, card('빵귤', 4, '일반')];
    rpg.addInventoryItem(u, 6, 2);
    assert.match(await rpg.useItem(u, '견고함 스펙터', 1), /일반·전직/);
    const pending = rpg.getWebItemUsePending(u);
    assert.deepEqual(pending.options.map(option => option.value), [2, 3]);
    assert.match(pending.description, /일반·전직/);
    const cards = structuredClone(u.inventory.card);
    assert.match(rpg.resolveWebItemUsePending(u, 1), /일반·전직 카드에만/);
    assert.deepEqual(u.inventory.card, cards);
    assert.match(rpg.resolveWebItemUsePending(u, 2), /부여했습니다/);
    assert.equal(rpg.getInventoryItemCount(u, 6), 1);
    u.main_card = u.inventory.card[1];
    assert.equal(u.main_card.type, '전직');
    assert.equal(u.main_card.awakeningSpecter, '견고함 스펙터');
    const after = rpg.calculateUserStats(u);
    assert.equal(after.hp - before.hp, 100);
    near(after.pntPercent - before.pntPercent, .05);
    near(after.crit - before.crit, .05);
    near(after.cooldown - before.cooldown, .05);
    assert.deepEqual(rpg.getMainCardSkills(u), skills);
    assert.equal(after.awakening, null);
    assert.equal(rpg.getCardAwakeningSpecter({ ...u.main_card, type: '각성' }), null);
    await rpg.useItem(u, '견고함 스펙터', 1);
    assert.match(rpg.resolveWebItemUsePending(u, 2), /교체하시겠습니까/);
    assert.equal(rpg.getWebItemUsePending(u).confirmOnly, true);
    assert.match(rpg.resolveWebItemUsePending(u, 2, true), /부여했습니다/);
    assert.equal(rpg.getInventoryItemCount(u, 6), 0);
    assert.equal(rpg.calculateUserStats(u).hp, after.hp);
});

test('전직 타입 스펙터는 전직·각성 카드 대상에서 제외하고 직접 선택도 차단', () => {
    const u = user('빵귤');
    u.inventory.card = [card('빵귤', 4, '전직'), card('빵귤'), card('빵귤', 4, '일반')];
    u.pendingAction = { type: '스펙터부여', specterName: '빅뱅 스펙터' };
    assert.deepEqual(rpg.getWebItemUsePending(u).options.map(option => option.value), [3]);
    assert.match(rpg.resolveWebItemUsePending(u, 1), /일반 카드에만/);
    assert.match(rpg.resolveWebItemUsePending(u, 2), /일반 카드에만/);
    assert.equal(u.inventory.card[0].specter, undefined);
    assert.equal(u.inventory.card[1].specter, undefined);
    assert.match(rpg.resolveWebItemUsePending(u, 3), /부여했습니다/);
    assert.equal(u.inventory.card[2].specter, '빅뱅 스펙터');
});

test('스펙터 보석 합성은 두 독립 영역에만 표시되고 캐시가 부여 상태를 구분한다', () => {
    const compositor = require('../card_composite');
    const spec = { name: '빵귤', star: 11, type: '일반' };
    const base = compositor.decodePng(compositor.composeCardImage(spec));
    const job = compositor.decodePng(compositor.composeCardImage({ ...spec, specter: true }));
    const awake = compositor.decodePng(compositor.composeCardImage({ ...spec, awakeningSpecter: true }));
    const bothBuffer = compositor.composeCardImage({ ...spec, specter: true, awakeningSpecter: true });
    const both = compositor.decodePng(bothBuffer);
    let jobChanges = 0, awakeningChanges = 0;
    for (let y = 0; y < base.height; y++) for (let x = 0; x < base.width; x++) {
        const offset = (y * base.width + x) * 4;
        const inColumn = x >= base.width - 80 && x < base.width - 16;
        const inJob = inColumn && y >= 20 && y < 84;
        const inAwakening = inColumn && y >= 94 && y < 158;
        const original = base.rgba.readUInt32BE(offset);
        const actual = both.rgba.readUInt32BE(offset);
        assert.equal(actual, (inJob ? job : inAwakening ? awake : base).rgba.readUInt32BE(offset));
        if (inJob && actual !== original) jobChanges++;
        if (inAwakening && actual !== original) awakeningChanges++;
    }
    assert.ok(jobChanges > 0 && awakeningChanges > 0);
    assert.equal(compositor.composeCardImage({ ...spec, specter: true, awakeningSpecter: true }), bothBuffer);
    assert.deepEqual(compositor.decodePng(compositor.composeCardImage(spec)).rgba, base.rgba);
});

test('각성 카드 등급 상승 및 일반 변환석 차단·만능 변환석 각성 유지', async () => {
    const u = user('빵귤'); u.gold = 1e10;
    u.inventory.card = [card('빵귤'), card('빵귤'), card('빵귤')];
    u.pendingAction = { type: '카드조합', numbers: [1, 2, 3] };
    await rolls(0, () => assert.ok(!rpg.runCardCombine(u).startsWith('❌')));
    assert.deepEqual(u.inventory.card, [card('빵귤', 5)]);
    for (const name of ['캐릭터 변환석', '[7월]만능 캐릭터 변환석']) {
        const id = items.findIndex(i => i.name === name); rpg.addInventoryItem(u, id, 1);
        await rpg.useItem(u, name, 1);
        if (name === '캐릭터 변환석') {
            assert.equal(rpg.getWebItemUsePending(u).options.length, 0);
            assert.match(rpg.resolveWebItemUsePending(u, 1), /만능 캐릭터 변환석/);
            rpg.cancelWebItemUsePending(u);
            assert.equal(rpg.getInventoryItemCount(u, id), 1);
        } else {
            await rolls(.5, () => assert.match(rpg.resolveWebItemUsePending(u, 1), /변환되었습니다/));
            assert.notEqual(u.inventory.card[0].id, card('빵귤').id);
            assert.equal(u.inventory.card[0].type, '각성'); assert.equal(u.inventory.card[0].star, 5);
        }
    }
});

test('등급별 각성 변환석은 등급 제한을 웹 선택과 실제 변환 모두에 적용한다', async () => {
    for (const [tier, allowed] of [['제타', 9], ['시그마', 10], ['오메가', 11]]) {
        const u = user('빵귤');
        u.inventory.card = [card('빵귤', allowed), card('빵귤', allowed + 1), card('빵귤', allowed, '전직')];
        const name = tier + ' 각성 캐릭터 변환석', id = items.findIndex(item => item.name === name);
        rpg.addInventoryItem(u, id, 1);
        await rpg.useItem(u, name, 1);
        assert.equal(rpg.getWebItemUsePending(u).options.length, 1);
        assert.match(rpg.resolveWebItemUsePending(u, 2), /사용할 수 없습니다/);
        assert.ok(u.pendingAction);
        assert.match(rpg.resolveWebItemUsePending(u, 1), /변환되었습니다/);
        assert.equal(u.inventory.card[0].star, allowed);
        assert.equal(u.inventory.card[0].type, '각성');
        assert.notEqual(u.inventory.card[0].id, card('빵귤').id);
    }
});

test('모든 캐릭터가 지정 변환석과 주머니 선택지에 한 번씩 연결된다', () => {
    const catalog = require('../DB/RPGenius/Item.json');
    const pouch = catalog.find(item => item?.name === '지정 캐릭터 변환석 주머니');
    for (const [charId, character] of characters.entries()) {
        const stones = catalog.filter(item => item?.use === '변환' && item.charId === charId);
        assert.equal(stones.length, 1, character.name);
        assert.equal(pouch.choices.filter(choice => catalog[choice.id] === stones[0]).length, 1, character.name);
    }
});

test('지정 변환석은 모든 각성 등급과 스펙터 상태를 유지하고 같은 캐릭터는 제외한다', async () => {
    for (const stone of items.filter(i => i.use === '변환')) for (let star = 4; star <= 11; star++) {
        const u = user('빵귤');
        const source = stone.charId === 0 ? '뭔마' : '빵귤';
        const original = { ...card(source, star), specter: true, awakeningSpecter: true, tradeCount: 1, skin: '기존 패션' };
        u.inventory.card = [{ ...card(characters[stone.charId].name, star) }, { ...original }];
        const id = items.indexOf(stone); rpg.addInventoryItem(u, id, 2);
        await rpg.useItem(u, stone.name, 1);
        assert.deepEqual(rpg.getWebItemUsePending(u).options.map(option => option.value), [2]);
        assert.match(rpg.resolveWebItemUsePending(u, 1), /이미 변환 대상/);
        assert.ok(u.pendingAction);
        assert.match(rpg.resolveWebItemUsePending(u, 2), /변환되었습니다/);
        const { skin, ...preserved } = original;
        assert.deepEqual(u.inventory.card[1], { ...preserved, id: stone.charId });
        assert.ok(awakening.getPassive(u.inventory.card[1]));
        assert.equal(u.pendingAction, null);
        assert.equal(rpg.getInventoryItemCount(u, id), 1);
        assert.match(rpg.resolveWebItemUsePending(u, 2), /^❌/);
        assert.equal(rpg.getInventoryItemCount(u, id), 1, '재전송은 변환석을 다시 소비하지 않는다');
    }
});

test('지정 변환석은 일반·전직 카드도 유지하고 취소하면 변환석을 반환한다', async () => {
    const stone = items.find(i => i.use === '변환' && i.charId === 0), id = items.indexOf(stone);
    for (const type of ['일반', '전직', '각성']) {
        const u = user('뭔마', 6, type); u.inventory.card = [{ ...u.main_card }];
        rpg.addInventoryItem(u, id, 1); await rpg.useItem(u, stone.name, 1);
        assert.match(rpg.resolveWebItemUsePending(u, 1), /변환되었습니다/);
        assert.deepEqual(u.inventory.card, [card('빵귤', 6, type)]);
        rpg.addInventoryItem(u, id, 1);
        assert.match(await rpg.useItem(u, stone.name, 1), /변환 가능한 캐릭터 카드가 없습니다/);
        assert.equal(rpg.getInventoryItemCount(u, id), 1);
        u.inventory.card.push(card('뭔마', 6, type));
        await rpg.useItem(u, stone.name, 1);
        assert.match(rpg.resolveWebItemUsePending(u, 0), /존재하지 않는 카드/);
        rpg.cancelWebItemUsePending(u);
        assert.equal(rpg.getInventoryItemCount(u, id), 1);
        assert.equal(u.pendingAction, null);
    }
});

test('무기 속성 부여·특정 강화·스킬 고유 속성과 무속성의 우선순위를 지킨다', () => {
    const u = user('마쉐비', 4, '일반');
    u.equipments.hat = { id: equipment.hat.findIndex(item => item.name === '검은 잔향 모자') };
    const skill = { element: '명' };
    assert.equal(rpg.getAttackElement(u), null);
    assert.equal(rpg.getAttackElement(u, skill), '명');
    assert.ok(rpg.calculateUserStats(u).darkAtk > 0);
    u.equipments.weapon = { id: equipment.weapon.findIndex(item => item.name === '정수 필터망') };
    assert.equal(rpg.getAttackElement(u, skill), '수');
    u.equipments.weapon.orb = { element: '암' };
    assert.equal(rpg.getAttackElement(u, skill), '암');
    u.main_card = card('빵귤', 4, '일반');
    assert.equal(rpg.getAttackElement(u, skill), '명');
    u.equipments.weapon = { id: 0, potential: { option: [{ stat: { allElementAtk: 10 } }] } };
    assert.equal(rpg.getAttackElement(u, skill), '명');
    assert.equal(rpg.getAttackElement(u, null, { lightAtk: 20 }, { type: 'elite', dungeon: { lightRes: 500, elite: { fireRes: 500 } } }), '명');
    u.equipments.weapon.potential.option.push({ stat: { fireAtk: 10 } });
    assert.equal(rpg.getAttackElement(u, skill), '화');
});

test('엘리멘탈 부스터 초월 단계는 속성 저항·추가 피해와 일반 전투·레이드·PVP에 반영된다', async () => {
    const id = equipment.weapon.findIndex(i => i.name === '엘리멘탈 부스터');
    const u = user('빵귤', 4, '일반');
    for (const [stage, resist, bonus] of [[1, 40, .10], [2, 60, .15], [3, 80, .20]]) {
        u.equipments.weapon = { id, level: 0, transcendStage: stage };
        const stats = rpg.calculateUserStats(u);
        assert.equal(stats.allElementAtk, undefined);
        for (const key of ['fireAtk', 'waterAtk', 'lightAtk', 'darkAtk']) assert.equal(stats[key], 80);
        assert.equal(stats.allElementRes, undefined);
        for (const key of ['fireRes', 'waterRes', 'lightRes', 'darkRes']) assert.equal(stats[key], resist);
        near(stats.elementalExtraDamage, bonus);
        const lines = rpg.formatCurrentEquipmentStatLines(equipment.weapon[id], 0, null, { transcendStage: stage });
        assert.ok(lines.includes('모든 속성 저항 +' + resist));
        assert.ok(lines.includes('속성 공격 추가 피해 +' + Math.round(bonus * 100) + '%'));
        const { stats: pvpStats, elementChain } = pvp.buildSideSnapshot(u, { mainCard: u.main_card, cardSlot: [] });
        assert.equal(elementChain.weapon, '모든');
        for (const key of ['fireRes', 'waterRes', 'lightRes', 'darkRes']) assert.equal(pvpStats[key], resist);
        near(pvpStats.elementalExtraDamage, bonus);
        const member = { baseSnapshot: { stats, elementChain, slotEffects: {}, transcendEquipment: rpg.getTranscendEquipmentSnapshot(u) }, runtime: { equipmentState: {}, equipmentAtkBuffs: {}, buffs: [] } };
        const monster = { type: 'boss', hp: 1e9, hpMax: 1e9, stats: { def: 0, darkRes: -50 }, debuffs: [] };
        await rolls(.5, () => {
            for (const element of ['화', '수', '명', '암', null]) {
                const extra = { attackElement: element || '암', disableCritical: true };
                const normal = rpg.calculateAttackHitResult(10000, 0, 0, stats, {}, extra, monster.stats);
                const base = rpg.calculateAttackHitResult(10000, 0, 0, { ...stats, elementalExtraDamage: 0 }, {}, extra, monster.stats);
                assert.equal(normal.finalDamage, base.finalDamage + Math.floor(base.finalDamage * bonus));
                const raid = party.calculateOutgoingDamage(member, monster, {}, 10000, { skillElement: element, disableCritical: true });
                assert.ok(Math.abs(raid.damage - normal.finalDamage) <= 1);
            }
        });
    }
});

test('레이드·PVP는 기존 스냅샷의 공통 저항과 해방의 열쇠 버프를 속성별로 한 번씩 적용한다', () => {
    const base = { fireRes: -50, waterRes: 10, lightRes: 20, darkRes: 30, allElementRes: 40 };
    const buff = { choices: ['resist'], resistValue: 80 };
    const member = { baseSnapshot: { stats: base, slotEffects: {} }, runtime: { equipmentState: {} } };
    const side = { snapshot: member.baseSnapshot, runtime: { equipment: {} } };
    for (const active of [true, false]) {
        const expiry = Date.now() + (active ? 10000 : -1);
        member.runtime.equipmentState.liberationBuff = { ...buff, expiredAt: expiry };
        side.runtime.equipment.liberationBuff = { ...buff, until: expiry };
        for (const stats of [party.getPartyLiveStats(member), pvp.getCorridorMirrorStats(side)]) {
            assert.equal(stats.allElementRes, undefined);
            for (const [element, key] of [['화', 'fireRes'], ['수', 'waterRes'], ['명', 'lightRes'], ['암', 'darkRes']]) {
                const expected = base[key] + 40 + (active ? 80 : 0);
                assert.equal(stats[key], expected);
                near(rpg.getElementDamageMultiplier(element, {}, stats), 1 - expected * .001);
            }
        }
    }
    assert.equal(base.allElementRes, 40);
});

test('초심권 초월 단계는 궁극기 피해만 늘리고 일반 전투·레이드·PVP에 반영된다', () => {
    const id = equipment.weapon.findIndex(i => i.name === '초심권');
    const u = user('빵귤', 4, '전직'); u.field = { enteredAt: Date.now(), equipmentState: {} };
    const skills = rpg.getMainCardSkills(u), ultimate = skills[skills.length - 1].skill;
    for (const [stage, bonus] of [[1, .50], [2, .60], [3, .70]]) {
        u.equipments.weapon = { id, level: 0, transcendStage: stage };
        const stats = rpg.calculateUserStats(u); near(stats.ultimateDamage, bonus);
        assert.equal(stats.ultimateCooldownFlat, 10000);
        const lines = rpg.formatCurrentEquipmentStatLines(equipment.weapon[id], 0, null, { transcendStage: stage });
        assert.ok(lines.includes('궁극기 스킬 피해 +' + Math.round(bonus * 100) + '%'));
        near(pvp.buildSideSnapshot(u, { mainCard: u.main_card, cardSlot: [] }).stats.ultimateDamage, bonus);
        const member = { baseSnapshot: { stats, transcendEquipment: rpg.getTranscendEquipmentSnapshot(u) }, runtime: { equipmentState: {}, hp: 1000, hpMax: 1000 } };
        for (const [skill, expected] of [[ultimate, bonus], [skills[0].skill, 0]]) {
            const extra = {};
            rpg.applyTranscendPreAttack(u, { type: 'field' }, 1000, extra, 'skill', skill);
            near(Number(extra.damageBonusMul || 0), expected);
            const raid = party.preparePartyTranscendSkill(member, skill.name, skill === ultimate, {});
            near(Number(raid.extra.damageBonusMul || 0), expected);
            assert.equal(raid.cooldownFlat, skill === ultimate ? 10 : 0);
        }
    }
});

test('실제 일반 사냥의 인내의 보석 0.1%는 새 제우스 슬롯에 드랍 보너스를 추가하지 않는다', async () => {
    const dungeon = require('../DB/RPGenius/Dungeon.json')[0];
    for (const [withSlot, expected] of [[false, 0], [true, 0]]) {
        const u = user('빵귤'); u.level = Number(dungeon.requireLevel || 1) + 10; // 기존 레벨 드랍 배율 1배 구간
        if (withSlot) u.card_slot = [card('제우스', 11)];
        u.field = { name: dungeon.name, enteredAt: Date.now(), nextActionAt: 0, skillCooldowns: {}, killCount: 0, elite: null };
        await rolls(.0011, () => rpg.buildHuntResult(u, dungeon, dungeon.hp * 2, { isBasic: true }));
        assert.equal(rpg.getInventoryItemCount(u, 5), expected);
    }
});

test('공유 파티 엔진에서 제우스·딜러장·빵귤 패시브 동작', async () => {
    const member = { name: '파티각성', position: '메인딜러', baseSnapshot: { stats: { atk: 1000, crit: 0, critMul: 1.5 }, slotEffects: {}, mainCardSkills: [] }, runtime: { hp: 1000, hpMax: 1000, mp: 1000, mpMax: 1000, equipmentState: {}, equipmentAtkBuffs: {}, buffs: [], cooldownsUntil: {} } };
    const monster = { name: '테스트', type: 'boss', hp: 1e9, hpMax: 1e9, stats: { def: 0 }, debuffs: [] };
    const room = { questId: 'blackHodu', members: [member], monster };
    await rolls(.5, () => {
        const damage = () => party.calculateOutgoingDamage(member, monster, room, 1000, { isBasic: true });
        const normal = damage().damage;
        member.baseSnapshot.stats.awakening = passive('제우스'); assert.ok(Math.abs(damage().damage - normal * .75) <= 1);
        member.baseSnapshot.stats.awakening = passive('딜러장'); assert.equal(damage().criticalCount, 1);
        member.baseSnapshot.stats.awakening = passive('빵귤'); damage();
        const alternate = party.calculateOutgoingDamage(member, monster, room, 1000, { isSkill: true, skillName: '빙결' });
        assert.equal(alternate.damage, normal + Math.round(normal * .1));
    });
});

test('보석 드랍 경계 확률과 거래 가능 정의', async () => {
    const u = user('빵귤');
    await rolls(.049999, () => assert.ok(rpg.rollAwakeningGemDrop(u, '투지의 보석', .05)));
    await rolls(.05, () => assert.equal(rpg.rollAwakeningGemDrop(u, '투지의 보석', .05), null));
    await rolls(.001999, () => assert.ok(rpg.rollAwakeningGemDrop(u, '인내의 보석', .001 * 2)));
    assert.ok(items.slice(0, 6).every(item => !item.no_trade));
});

test('PvP 기본 공격은 상대 저항 변화에 맞춰 속성을 고르고 이전 기록의 방어구 속성을 무시한다', async t => {
    let now = Date.now();
    pvp.__setNow(() => now);
    t.after(() => pvp.__setNow(null));
    const attacker = user('빵귤', 4, '일반'), defender = user('일레이나', 4, '일반');
    attacker.equipments.weapon = { id: equipment.weapon.findIndex(item => item.name === '엘리멘탈 부스터') };
    await attacker.save(); await defender.save();
    pvp.ensurePvpState(attacker).daily.opponents = [{ name: defender.name, rating: 1000 }];
    assert.equal((await pvp.startBattle(attacker, defender.name)).ok, true);
    const battle = attacker.pvp.battle;
    battle.opp.hp = battle.opp.maxHp = 1e8;
    for (const [weak, expected] of [['waterRes', '수'], ['darkRes', '암'], [null, null]]) {
        for (const key of ['fireRes', 'waterRes', 'lightRes', 'darkRes']) battle.opp.snapshot.stats[key] = key === weak ? 0 : 200;
        if (!weak) battle.me.snapshot.elementChain = { weapon: null, rest: '명' };
        now = battle.me.nextActionAt;
        battle.opp.nextActionAt = now + 60000;
        assert.equal((await rolls(.5, () => pvp.playerAttack(attacker))).ok, true);
        assert.equal(battle.events.filter(event => event.action === 'attack').at(-1).effectElement, expected);
    }
});

test('PVP 실제 시작·공격 경로의 확정 치명타와 생존, 승패 무관 공격자 전용 5% 보석', async () => {
    let time = Date.now(); pvp.__setNow(() => time);
    const attacker = user('딜러장'); attacker.name = 'pvp-awake-attacker'; attacker.id = attacker.name; await attacker.save();
    const defender = user('타이란트'); defender.name = 'pvp-awake-defender'; defender.id = defender.name; await defender.save();
    const state = pvp.ensurePvpState(attacker);
    state.daily.opponents = [{ name: defender.name, rating: 1000 }];
    assert.equal((await pvp.startBattle(attacker, defender.name)).ok, true);
    const battle = attacker.pvp.battle;
    time = battle.me.nextActionAt; battle.opp.nextActionAt = time + 60000;
    battle.me.snapshot.stats.atk = 1e8; battle.opp.snapshot.stats.avd = 0; battle.opp.hp = 100;
    const result = await rolls(.5, () => pvp.playerAttack(attacker));
    assert.equal(result.ok, true); assert.equal(battle.opp.hp, 1); assert.equal(battle.phase, 'fight');
    const event = battle.events.find(e => e.action === 'attack');
    assert.ok(event && event.criticalCount > 0);
    const id = items.findIndex(i => i.name === '투지의 보석');
    await rolls(.01, () => pvp.finishBattle(attacker, battle, 'win', '테스트', time));
    assert.equal(rpg.getInventoryItemCount(attacker, id), 1);
    assert.equal(pvp.buildBattleView(attacker).result.bonusReward.name, '투지의 보석');
    await rolls(.01, () => pvp.finishBattle(attacker, battle, 'win', '중복 호출', time));
    assert.equal(rpg.getInventoryItemCount(attacker, id), 1);
    const lossBattle = { ...battle, phase: 'fight', result: null };
    await rolls(.01, () => pvp.finishBattle(attacker, lossBattle, 'lose', '테스트', time));
    assert.equal(rpg.getInventoryItemCount(attacker, id), 2);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(rpg.getInventoryItemCount(await rpg.getRPGUserByName(defender.name), id), 0);
    pvp.__setNow(null);
});

test('레이드 보상 횟수가 있을 때만 용기의 보석 5%, 드랍율 보너스 제외', async () => {
    const original = rpg.getRPGUserByName;
    try {
        for (const [questId, locked] of [['blackHodu', false], ['blackHodu', true], ['butaGame', false], ['butaGameHard', true]]) {
            const u = user('빵귤'); u.save = async () => ({ success: true });
            const week = rpg.getKoreanWeekKey(new Date());
            if (locked) u.raidRewardProgress = { hoduRewardWeek: week, hoduRewardCount: 3, butaRewardWeek: week };
            rpg.getRPGUserByName = async () => u;
            const member = { name: u.name, potions: [], position: '메인딜러', baseSnapshot: { stats: { itemDropChance: 1000 }, slotEffects: { itemDropChance: 1000 } }, runtime: { hp: 100, hpMax: 100, buffs: [], cooldownsUntil: {} } };
            const room = { id: 'test', questId, members: [member], result: {}, notices: [], combatLog: [], chatLog: [], streams: new Map(), state: 'cleared' };
            await rolls(.01, () => party.grantPartyQuestClearRewards(room));
            assert.equal(rpg.getInventoryItemCount(u, 0), locked ? 0 : 1);
            assert.equal(room.result.rewards[0].weeklyLocked, locked);
        }
        const u = user('빵귤'); u.save = async () => ({ success: true });
        rpg.getRPGUserByName = async () => u;
        const room = { id: 'test', questId: 'blackHodu', state: 'cleared', chatLog: [], members: [{ name: u.name, potions: [], baseSnapshot: { stats: { itemDropChance: 1000 }, slotEffects: {} }, runtime: {} }], result: {}, streams: new Map() };
        await rolls(.05, () => party.grantPartyQuestClearRewards(room));
        assert.equal(rpg.getInventoryItemCount(u, 0), 0);
    } finally { rpg.getRPGUserByName = original; }
});

test('파티의 일반 피해에는 타이란트가 생존하고 전멸 기믹에는 사망', () => {
    const member = { name: '파티타이란트검증', potions: [], position: '탱커', baseSnapshot: { stats: { hp: 1000, awakening: passive('타이란트') }, slotEffects: {} }, runtime: { hp: 1000, hpMax: 1000, mp: 100, mpMax: 100, buffs: [], cooldownsUntil: {}, equipmentState: {} } };
    const room = { id: 'awakening-wipe-test', questId: 'blackHodu', members: [member], state: 'inProgress', startedAt: Date.now(), phaseIndex: 2, chatLog: [], combatLog: [] };
    party.applyDamageToMember(room, member, 2000, '일반 피해');
    assert.equal(member.runtime.hp, 1); assert.ok(!member.runtime.dead);
    party.applyDamageToMember(room, member, 2000, '무적 중 피해'); assert.equal(member.runtime.hp, 1);
    party.wipeParty(room, '전멸 기믹'); assert.equal(member.runtime.hp, 0); assert.equal(member.runtime.dead, true);
});
