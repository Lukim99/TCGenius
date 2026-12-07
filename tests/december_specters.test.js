'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { rpg, close } = require('../scripts/paradise-lab/sandbox');
const training = require('../training');

before(() => rpg.initRpgeniusData());
after(() => close());

function player(name, marks) {
    const user = new rpg.RPGUser(name, name);
    user.main_card = { id: 0, star: 4, type: '일반', ...marks };
    user.need_character_card_select = false;
    return user;
}

for (const [name, mp, cooldown, damage] of [['종말 유예', 550, 120000, 3600], ['별똥별', 300, 75000, 4000]]) {
    test(name + '의 즉시 피해, 마나 소모, 재사용 시간과 후속 타격', async t => {
        const user = training.configure(player(name, { specter: name + ' 스펙터' }), {
            player: { atk: 1000, mp: 5000, crit: 0, cmb: 0 }, target: { def: 0 }
        });
        t.after(() => rpg.clearFieldRuntimeTimers(user.name));
        t.mock.method(Math, 'random', () => .5);
        const now = Date.now();
        const clock = t.mock.method(Date, 'now', () => now);
        const result = await rpg.useSkillInField(user, name);
        assert.doesNotMatch(result, /^❌/);
        assert.equal(user.field.training.metrics.damage, damage);
        assert.equal(user.mp, 5000 - mp);
        assert.equal(user.field.skillCooldowns[name], now + cooldown * rpg.getSkillCooldownRate(rpg.calculateUserStats(user)));
        clock.mock.mockImplementation(() => now + 3999);
        await rpg.tickTrainingCombat(user);
        assert.equal(user.field.training.metrics.damage, damage);
        clock.mock.mockImplementation(() => now + 4000);
        await rpg.tickTrainingCombat(user);
        assert.equal(user.field.training.metrics.damage, name === '종말 유예' ? 2 * damage : damage);
        assert.equal(user.field.specterEchoes, undefined);
    });
}

test('종말 유예가 처치한 적의 후속 타격이 새 적에게 넘어가지 않는다', async t => {
    const user = training.configure(player('후속 타격', { specter: '종말 유예 스펙터' }), { target: { hp: 10 }, player: { atk: 1000, mp: 5000 } });
    t.after(() => rpg.clearFieldRuntimeTimers(user.name));
    await rpg.useSkillInField(user, '종말 유예');
    assert.equal(user.field.training.metrics.kills, 1);
    const due = user.field.specterEchoes[0].due;
    t.mock.method(Date, 'now', () => due);
    await rpg.tickTrainingCombat(user);
    assert.equal(user.field.training.metrics.kills, 1);
    assert.equal(user.field.specterEchoes, undefined);
});

test('송곳과 불침번의 메인 카드 능력치', () => {
    const user = player('각성 스펙터', {}), base = rpg.calculateUserStats(user);
    user.main_card.awakeningSpecter = '송곳 스펙터';
    const spike = rpg.calculateUserStats(user);
    assert.equal(spike.pntPercent - base.pntPercent, .08);
    assert.equal(spike.bossDmg - base.bossDmg, .06);
    user.main_card.awakeningSpecter = '불침번 스펙터';
    const watch = rpg.calculateUserStats(user);
    assert.equal(watch.hp - base.hp, 250);
    assert.equal(watch.takenDamage - base.takenDamage, -.03);
});

for (const name of ['적색 점화', '최후의 연료']) {
    test(name + '의 충전, 발동, 효과와 만료', async t => {
        const user = training.configure(player(name, { berserkSpecter: name + ' 스펙터' }), { player: { hp: 1000 } });
        t.after(() => rpg.clearFieldRuntimeTimers(user.name));
        user.hp = 200;
        assert.match(await rpg.useSkillInField(user, name), /충전/);
        user.field.rage.at -= 101000;
        assert.match(await rpg.useSkillInField(user, name), /발동/);
        const { from, until } = user.field.rage;
        assert.equal(until - from, 8000);
        if (name === '최후의 연료') {
            assert.equal(user.hp, 400);
            assert.equal(rpg.berserk.incoming(user.field, until - 1), .88);
            assert.equal(rpg.berserk.incoming(user.field, until), 1);
        } else {
            const ignite = kind => rpg.berserk.ignite(user.field, kind, {}, from);
            assert.equal(ignite('ultimate'), 1);
            assert.equal(ignite('basic'), 1.25);
            assert.equal(ignite('basic'), 1);
            assert.equal(ignite('skill'), 1.25);
            assert.equal(ignite('skill'), 1);
        }
    });
}


test('레이드와 PvP에서 종말 유예의 두 타격을 같은 적에게 적용한다', async t => {
    const party = require('../partyquest'), pvp = require('../pvp');
    const user = player('레이드 별', { specter: '종말 유예 스펙터' }), opponent = player('결투 별', {});
    user.level = opponent.level = 300;
    user.unlockedRaids = ['mansionNormal'];
    await user.save(); await opponent.save();
    assert.ok((await party.createRoom(user.name, 'mansionNormal')).roomId);
    try {
        party.setReady(user.name, true);
        assert.ok((await party.start(user.name)).ok);
        const room = party.getRoomOf(user.name), caster = room.members[0];
        room.introUntil = 0;
        // 저택의 일반 몬스터는 공격 1회마다 교체된다. 보스 관문에서 같은 적을 추적한다.
        for (let phase = 0; !room.monster && phase < 5; phase++) party.__test.proceedToNextPhase(room);
        assert.ok(room.monster);
        room.introUntil = 0;
        room.monster.hp = room.monster.hpMax = 1e9;
        caster.runtime.mp = caster.runtime.mpMax = 10000;
        caster.runtime.cooldownsUntil = {};
        const startHp = room.monster.hp;
        const cast = party.useSkill(user.name, '종말 유예');
        assert.equal(cast.ok, true, JSON.stringify(cast));
        assert.ok(room.monster.hp < startHp);
        const firstHp = room.monster.hp, due = caster.runtime.specterEchoes[0].due;
        const clock = t.mock.method(Date, 'now', () => due);
        party.__test.stepRoom(room);
        clock.mock.restore();
        assert.ok(room.monster.hp < firstHp);
        assert.equal(caster.runtime.specterEchoes, undefined);
    } finally { party.leaveRoom(user.name); }
    let now = Date.now(); pvp.__setNow(() => now);
    try {
        pvp.ensurePvpState(user).daily.opponents = [{ name: opponent.name, rating: 1000 }];
        assert.ok((await pvp.startBattle(user, opponent.name)).ok);
        const battle = user.pvp.battle;
        now = battle.me.nextActionAt;
        battle.opp.nextActionAt = now + 200000; battle.opp.hp = 1e9;
        battle.me.mp = 10000; battle.me.skillCooldowns = {};
        const cast = pvp.playerSkill(user, '종말 유예');
        assert.equal(cast.ok, true, cast.message);
        const firstHp = battle.opp.hp;
        assert.ok(firstHp < 1e9);
        now += 4000;
        pvp.advanceBattle(user, now);
        assert.ok(battle.opp.hp < firstHp);
        assert.ok(battle.events.some(event => event.action === 'tick' && event.skillName === '종말 유예' && event.damage > 0));
    } finally { pvp.__setNow(null); }
});
