'use strict';

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { rpg } = require('../scripts/paradise-lab/sandbox');
const gear = require('../equipment_181');
const tables = require('../hell_fields');
let equipment;
before(async () => {
    await rpg.initRpgeniusData();
    equipment = rpg.getDataCache('Equipment');
});

function player(...names) {
    const user = new rpg.RPGUser('장비검증', 'equipment-test');
    user.level = 181;
    user.main_card = { id: 0, star: 6, type: '전직' };
    user.equipments = { accessory: {}, pet: [] };
    for (const name of names) {
        const [type, list] = Object.entries(equipment).find(([, list]) => list.some(item => item?.name === name));
        const ref = { id: list.findIndex(item => item?.name === name), level: 0, transcendStage: 3 };
        if (type === 'accessory') user.equipments.accessory[Object.keys(user.equipments.accessory).length] = ref;
        else user.equipments[type] = ref;
    }
    return user;
}

test('181제 착용 레벨, 초월 단계별 효과와 일반 스킬 전용 쿨타임', () => {
    const user = player('가면', '경쟁');
    const base = rpg.getSkillCooldownRate(rpg.calculateUserStats(player()));
    for (const stage of [1, 2, 3]) {
        user.equipments.hat.transcendStage = stage;
        const stats = rpg.calculateUserStats(user);
        assert.equal(stats.equipment181['시간감옥'], 2);
        assert.equal(rpg.getSkillCooldownRate(stats), base);
        assert.ok(Math.abs(rpg.getSkillCooldownRate(stats, true) - (base - .07 - .015 * (stage - 1))) < 1e-9);
    }
    user.level = 180;
    user.inventory.equipment = [{ type: 'shoes', id: equipment.shoes.findIndex(item => item.name === '정진') }];
    assert.match(rpg.equipItemByNumber(user, 1), /Lv. 181/);
    user.level = 181;
    assert.match(rpg.equipItemByNumber(user, 1), /✅/);
});

test('란도랜드2에 두 세대의 초월·신화가 나오고 부타게임에는 기존 장비만 나온다', t => {
    // 입장권·조각은 미당첨, 첫 번째 장비는 초월, 두 번째는 신화. 모자 부위에서 양 끝 장비를 선택한다.
    for (const [field, newest, expected181] of [['란도랜드2[H]', false, false], ['란도랜드2[H]', true, true], ['부타게임[H]', true, false]]) {
        const index = newest ? .99999 : 0;
        const rolls = [.99, .99, .99, .99999, .16, index, .0999, .99999, .16, index];
        const user = player();
        const rng = t.mock.method(Math, 'random', () => { assert.ok(rolls.length); return rolls.shift(); });
        try { rpg.grantHellRewards(user, .10, [], tables[field]); }
        finally { rng.mock.restore(); }
        assert.equal(rolls.length, 0);
        const items = user.inventory.equipment.map(entry => equipment[entry.type][entry.id]);
        assert.deepEqual(items.map(item => item.rarity), ['초월', '신화']);
        assert.ok(items.every(item => (item.requireLevel === 181) === expected181), field + ' ' + items.map(item => item.name).join(', '));
    }
});

test('두 종류의 무작위 초월상자와 선택 상자에서 181제가 제외된다', async t => {
    const candidates = rpg.getTranscendChoiceCandidates();
    assert.ok(candidates.length > 0 && candidates.every(item => item.data.requireLevel !== 181));
    const user = player(), items = rpg.getDataCache('Item');
    t.mock.method(Math, 'random', () => .99999);
    for (const [id, item] of items.entries()) {
        if (item.use !== '초월상자') continue;
        rpg.addInventoryItem(user, id, 1);
        assert.match(await rpg.useItem(user, item.name, 1), /초월 1단계/);
        const last = user.inventory.equipment.at(-1);
        assert.notEqual(equipment[last.type][last.id].requireLevel, 181);
    }
    assert.equal(user.inventory.equipment.length, 2);
    const choice = items.findIndex(item => item.name === '초월 선택 상자');
    rpg.addInventoryItem(user, choice, 1);
    const text = await rpg.useItem(user, items[choice].name, 1);
    assert.ok(!text.includes('첫 번째 쿼터'));
    assert.match(rpg.resolveWebItemUsePending(user, candidates.length, true), /✅/);
    const last = user.inventory.equipment.at(-1);
    assert.deepEqual([last.type,last.id], [candidates.at(-1).type,candidates.at(-1).id]);
});

test('오로라 횡단은 장착 중에만 사용 가능하며 실전에서 MP와 쿨타임을 적용한다', async () => {
    const user = player('항로 없는 두건', '접힌 별표', '항로 기록판');
    user.field = { name: '란도랜드2[H]', hell: true, phase: 'elite', elite: { hp: 999999 }, enteredAt: Date.now(), skillCooldowns: {}, nextActionAt: 0 };
    user.hp = 500000; user.mp = 600;
    assert.ok(rpg.getMainCardSkills(user).some(entry => entry.skill.name === '오로라 횡단'));
    const duration = 20000 * rpg.getSkillCooldownRate(rpg.calculateUserStats(user), true);
    const before = Date.now();
    const text = await rpg.useSkillInField(user, '오로라 횡단');
    assert.doesNotMatch(text, /^❌/);
    assert.ok(user.field.elite.hp < 999999, text);
    assert.equal(user.mp, 520);
    assert.ok(user.field.skillCooldowns['오로라 횡단'] >= before + duration);
    user.field.nextActionAt = 0;
    assert.match(await rpg.useSkillInField(user, '오로라 횡단'), /쿨타임/);
    user.equipments.support = null;
    assert.ok(!rpg.getMainCardSkills(user).some(entry => entry.skill.name === '오로라 횡단'));
});

test('3연격 제한과 첫 타격 그림자, 유리별 3개 소비, 속성 추가타의 독립 재발동', t => {
    t.mock.method(Math, 'random', () => 0);
    const user = player('달을 가린 흔적','남겨진 검은 빛','밤이 밴 천','그림자 밟기');
    const stats = rpg.calculateUserStats(user), state = {};
    const attack = { isBasic: true, powerPreview: true, comboHitCount: 7, extraOnCrit: { max: 8 }, forceCritical: true };
    gear.prepareAttack(stats, state, user, {}, 0, attack, 10000);
    const hit = rpg.calculateAttackHitResult(1000, 0, 0, stats, {}, attack, {});
    assert.equal(hit.hitDamages.length, 3);
    const shadow = hit.damageComponents.find(component => component.label === '그림자');
    assert.equal(shadow.damage, Math.round((hit.hitDamages[0] - shadow.damage) * .15));
    const glass = rpg.calculateUserStats(player('유리별이 담긴 탄창','깨지지 않은 포화','흩어진 유성편','마지막 섬광'));
    for (const time of [1000, 2000]) gear.skillUsed(glass, state, user, {}, '자인', () => false, {}, time);
    const basic = { isBasic: true };
    gear.prepareAttack(glass, state, user, {}, 0, basic, 3000);
    assert.equal(basic.glassStars, 3);
    assert.equal(basic.critMulBonus, .20);
    assert.equal(state.stars, 0);
    const quarter = rpg.calculateUserStats(player('첫 번째 쿼터','두 번째 쿼터','세 번째 쿼터','네 번째 쿼터'));
    for (const [now, count] of [[10000, 5], [11000, 0], [13000, 4], [22000, 5]]) {
        const extra = { isBasic: true }, parts = [];
        gear.prepareAttack(quarter, state, user, {}, 0, extra, now);
        extra.on181Hit(false, true, 100, () => 1, (...args) => parts.push(args));
        assert.equal(parts.length, count);
    }
});

test('시간감옥과 시계의 초기화 확률, 내장 쿨타임과 일반 스킬 선별', t => {
    const user = player('가면','경쟁','해방','정진');
    const stats = rpg.calculateUserStats(user), state = {}, cooldowns = { 일반: 80000, 궁극기: 100000 };
    let roll = .15;
    t.mock.method(Math, 'random', () => roll);
    const ultimate = name => name === '궁극기';
    user.mp = 0;
    gear.skillUsed(stats, state, user, cooldowns, '일반', ultimate, {}, 1000);
    assert.equal(cooldowns.일반, 78000);
    assert.equal(cooldowns.궁극기, 100000);
    assert.ok(user.mp > 0);
    roll = 0;
    gear.skillUsed(stats, state, user, cooldowns, '궁극기', ultimate, {}, 2000);
    assert.equal(cooldowns.일반, 2000);
    assert.equal(state['시간감옥'], 32000);
    gear.skillUsed(stats, state, user, cooldowns, '궁극기', ultimate, {}, 3000);
    assert.equal(cooldowns.궁극기, 100000);
    const clock = rpg.calculateUserStats(player('멈춘 시곗바늘','부서진 태엽','되돌린 숫자판','시간 기록 장치'));
    cooldowns.일반 = 70000; roll = .10;
    gear.skillUsed(clock, state, user, cooldowns, '일반', ultimate, {}, 4000);
    assert.equal(cooldowns.일반, 70000);
    roll = .09999;
    gear.skillUsed(clock, state, user, cooldowns, '일반', ultimate, {}, 5000);
    assert.equal(cooldowns.일반, 5000);
    assert.equal(state['시계의 주인'], 50000);
});

test('블라인드 경매의 세 구간과 교환권 20초, 광폭 장비의 현재 일반 효과', t => {
    const user = player('물품 카드 교환권','wt와의 식사권','파이널쇼다운 시드권','10년 연장 마법');
    const stats = rpg.calculateUserStats(user), state = {};
    let roll = 0;
    t.mock.method(Math, 'random', () => roll);
    for (const [index, [chance, value]] of [[.49999, .18], [.50, .27], [.85, .42]].entries()) {
        roll = chance;
        gear.skillUsed(stats, state, user, {}, '자인', () => false, {}, index * 10000);
        assert.equal(state.auctionDamage, value);
    }
    const extra = { isBasic: true };
    gear.prepareAttack(stats, state, user, {}, user.main_card.id, extra, 20000);
    extra.on181Hit(false, true, 100, () => 1, () => {});
    assert.notEqual(state.borrowed.id, user.main_card.id);
    assert.equal(gear.bonusSkills(stats.equipment181, state, 39999).length, 1);
    assert.equal(gear.bonusSkills(stats.equipment181, state, 40000).length, 0);
    const base = rpg.calculateUserStats(player());
    const deferred = rpg.calculateUserStats(player('미완의 수읽기','백지 훈장','전술 수첩'));
    assert.equal(deferred.pnt - base.pnt, 60 + 150);
    assert.ok(Math.abs(deferred.afterSkill - base.afterSkill - .14 - (.08 + .03 * 2)) < 1e-9);
});

test('원문에서 동시 착용을 금지한 세 쌍은 실제 장착 메뉴에서도 차단된다', () => {
    for (const [normal, mythic] of [['되돌린 숫자판','다시 돌아간 숫자판'],['새벽 봉인','새벽 이슬'],['보폭 계수기','발맞춤의 장단']]) {
        const user = player(normal);
        user.inventory.equipment = [{ type: 'accessory', id: equipment.accessory.findIndex(item => item.name === mythic) }];
        assert.match(rpg.equipItemByNumber(user, 1), /같은 분류/);
        assert.equal(user.inventory.equipment.length, 1);
    }
});

test('롤링 워드의 독립 쿨타임, 보호막 주기 및 박자 6개 소모', () => {
    const user = player('크시 워드','두기 워드','칸나 워드','즈르렁즈르렁');
    const stats = rpg.calculateUserStats(user), state = {};
    user.hp = 1; user.mp = 0;
    assert.deepEqual(gear.chat('유아용', stats, state, user, 1000), ['유아용']);
    assert.deepEqual(gear.chat('롤링 워드', stats, state, user, 2000), ['연고점', '정수기']);
    const previous = stats.bossDmg || 0;
    gear.liveStats(stats, state, 0, 3000);
    assert.ok(Math.abs(stats.bossDmg - previous - .50) < 1e-9);
    assert.deepEqual(gear.chat('롤링 워드', stats, state, user, 31000), ['유아용']);
    const dawn = rpg.calculateUserStats(player('틈새빛 외투','새벽 봉인','잔광 보관함')), store = {};
    gear.shieldCycle(dawn, state, store, 1000, 1000, 10000);
    assert.equal(store.shieldLayers[0].amount, 1180);
    assert.equal(store.shieldLayers[0].expiresAt, 9000);
    gear.shieldCycle(dawn, state, store, 1000, 22000, 10000);
    assert.equal(state.dawnCycle, 21000);
    const rhythm = rpg.calculateUserStats(player('일곱 번째 보폭','보폭 계수기','여행자의 추')), cooldowns = { 자인: 20000 };
    for (let i = 0; i < 6; i++) {
        const extra = { isBasic: true };
        gear.prepareAttack(rhythm, state, user, cooldowns, 0, extra, 1000+i);
        extra.on181Hit(true, true, 100, () => 1, () => {});
    }
    assert.equal(cooldowns.자인, 19000);
    const extra = {};
    gear.skillUsed(rhythm, state, user, cooldowns, '자인', () => false, extra, 1100);
    assert.equal(cooldowns.자인, 18000);
    assert.equal(state.beats, 0);
    assert.equal(extra.damageBonusMul, .30);
});
