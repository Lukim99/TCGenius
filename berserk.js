'use strict';

const cards = require('./DB/RPGenius/CharacterCards.json');
const skills = require('./DB/RPGenius/Berserk.json');
const ilion = require('./ilion_cards');
const rando = require('./rando_characters');
const ehyu = require('./ehyu');
const attackStats = require('./attack_stats');
const modeSpecters = require('./DB/RPGenius/Specter.json').specters.filter(specter => specter.type === '광폭');

function definition(card) {
    const modeSpecter = card?.berserkSpecter && modeSpecters.find(spec => spec.name === card.berserkSpecter);
    if (modeSpecter && cards[card.id] && ['일반', '전직', '각성'].includes(card.type || '일반')) {
        return modeSpecter.berserkSkill;
    }
    return card?.type === '광폭' && card.star >= 4 ? skills[cards[card.id]?.name] : null;
}

function scene(card, name, runtime) {
    const skill = definition(card);
    if (!skill || skill.name !== name) return null;
    const character = cards[card.id].name;
    const path = '/static/assets/berserk/cutscenes/' + encodeURIComponent(character);
    return { character, skill: name, url: path + '.webp', posterUrl: path + '-still.webp', duration: skills[character].cutsceneMs, berserk: true,
        detail: runtime?.rage?.shown?.skill === name ? runtime.rage.shown : null };
}

function gauge(stats, runtime, start, now, gain = 0) {
    if (!stats?.berserkCard || !runtime) return null;
    const s = runtime.rage ||= { value: 0, at: start ?? now, uses: 0 };
    const speed = stats.equipment181?.['이름 없는 한 수'] >= 3 ? 1.5 : 1;
    const elapsed = Math.max(0, now - Math.max(s.at, s.until || 0));
    s.value = Math.min(100, s.value + speed * (elapsed / 1000 + (now < s.until ? 0 : gain)));
    s.at = Math.max(s.at, now);
    // rate(초당 %)와 activeFrom은 화면의 원형 게이지가 서버 응답 사이를 매끄럽게 잇는 데 쓴다.
    return { name: definition(stats.berserkCard).name, charge: Math.floor(s.value), rate: speed, activeFrom: s.from || 0, activeUntil: s.until || 0, readyAt: now + Math.max(0, (s.until || 0) - now) + (100 - s.value) * 1000 / speed };
}

function castError(stats, runtime, start, now, summons) {
    const bar = gauge(stats, runtime, start, now);
    if (!bar || bar.charge < 100) return '광폭 충전이 부족합니다.';
    if (bar.name === '상트페테르부르크 역설' && !summons) return '익테봇 또는 수나타를 소환해주세요.';
    return null;
}

function skillMultiplier(stats, slots) { return 1 + Number(stats.afterSkill || 0) + Number(slots?.skillDamageBonus || 0); }
function basicMultiplier(stats, slots) { return 1 + Number(stats.afterBasic || 0) + Number(slots?.basicDamageBonus || 0); }

function cast({ stats, runtime, resources, cooldowns, slots, now, target, allies, summons, mark, deckStage, motherStage }) {
    const card = stats.berserkCard, skill = definition(card), s = runtime.rage;
    const gear = stats.equipment181 || {}, rank = Number(card.star);
    const val = (base, step) => base + step * rank;
    const stageBonus = stage => [0, .20, .30, .40][stage || 0] || 0;
    s.uses++;
    s.bonus = 1 + stageBonus(gear['백지 훈장']) + stageBonus(gear['전술 수첩']) + (gear['완성된 수읽기'] ? .15 : 0)
        + (gear['이름 없는 한 수'] >= 3 && s.uses % 3 === 0 ? .70 : 0);
    s.value = 0; s.at = now; s.from = now; s.until = now; s.target = target; s.name = skill.name; s.rank = rank;
    s.power = stats.atk * skillMultiplier(stats, slots) * s.bonus;
    const hits = [], shown = {};
    const hit = (rate, element, extra = {}, power = s.power) => hits.push({ rawDamage: power * rate, element, extra, label: skill.name });
    const duration = seconds => { s.until = now + seconds * 1000; };
    switch (skill.name) {
    case '적색 점화':
        duration(8); s.ignition = { basic: true, skill: true }; break;
    case '최후의 연료': {
        duration(8);
        const self = allies.find(ally => ally.runtime === runtime);
        if (self && self.canRecover !== false && !stats.block181Recovery && resources.hp > 0)
            resources.hp += Math.max(0, Math.round((self.maxHp - resources.hp) * .25));
        break;
    }
    case '광폭모드': duration(12); break;
    case '유드 베트':
        duration(11); s.echo = 0; s.count = 0; s.previous = 'skill'; hit(val(2, .1)); break;
    case '수성못박기': {
        const until = runtime.sivalon?.expired_at ?? runtime.sivalon?.until ?? runtime.sivalonUntil ?? 0;
        const used = Math.min(6000, Math.max(0, until - now));
        if (runtime.sivalon?.expired_at) runtime.sivalon.expired_at -= used;
        else if (runtime.sivalon?.until) runtime.sivalon.until -= used;
        else if (runtime.sivalonUntil) runtime.sivalonUntil -= used;
        shown.used = used;
        hit(val(2.3, .1) + used / 1000 * val(.1, .01), null, { isBasic: true, basicAttackSkill: true, hitCount: 1 }, stats.atk * basicMultiplier(stats, slots) * s.bonus);
        break;
    }
    case '구국의 결단':
        duration(8);
        for (const ally of allies) {
            ally.shield(Math.round(ally.maxHp * val(.5, .01) * (1 + (stats.shieldEfficiency || 0))), s.until);
            ally.runtime.rageGuard = { until: s.until, heal: Math.round(ally.maxHp * val(.05, .0025)) };
        }
        break;
    case '불사조 : 임계점':
        duration(8); cooldowns['불사조'] = now;
        if (!(s.stackUntil > now)) s.stacks = 0;
        break;
    case '남아있는 온기':
        duration(8); s.mana = 0; s.nextTick = now + 2000;
        for (const ally of allies) if (!ally.kino && ally.canRecover !== false)
            ally.resources.mp = Math.min(ally.maxMp, (ally.resources.mp ?? ally.maxMp) + Math.round(stats.mp * val(.2, .01)));
        break;
    case '햄이다':
        duration(6); hit(val(2, .25), null, { disableCritical: true });
        for (const ally of allies) ally.runtime.rageMitigation = { until: s.until, rate: ally.runtime === runtime ? .3 : .1 };
        break;
    case '클라이맥스': hit(val(2.4, .1), null, { forceCritical: true }); break;
    case '11수': duration(11); s.count = 0; s.procAt = now; hit(val(.33, .03), '명'); break;
    case '윌리더키드 암살':
        shown.lost = Math.max(0, 1 - (resources.hp ?? stats.hp) / (resources.maxHp ?? resources.hpMax ?? stats.hp));
        hit(val(2.2, .05) + shown.lost * val(1, .05));
        if (runtime.gunryeok && (runtime.gunryeok.expired_at ?? runtime.gunryeok.until ?? Infinity) > now) hit(val(.3, .01));
        break;
    case '청정해역': duration(10); s.procAt = now; break;
    case '이중인격':
        hit(val(2.7, .05), '암', { forceCritical: true }, stats.atk * Math.max(skillMultiplier(stats, slots), basicMultiplier(stats, slots)) * s.bonus); break;
    case '상트페테르부르크 역설': {
        const factor = shown.factor = Math.random() < .5 ? (Math.random() < .5 ? 4 : 2) : 1;
        for (let i = 0; i < summons; i++) hit(val(2.4, .2) * factor, null, { summonAttack: true });
        break;
    }
    case '악몽': duration(10); break;
    case '의미있는 도전': duration(15); s.count = 0; mark(); break;
    case '샷 업':
        duration(val(9, .2)); ilion.freeze(runtime, cooldowns, deckStage, motherStage, slots, now, s.until); break;
    case '나이트피버':
        duration(12); s.mode = runtime.wonyoddi?.previous || '기본'; break;
    case '잠깐!!': {
        const self = allies.find(ally => ally.runtime === runtime);
        const amount = ehyu.shield(runtime, self.maxHp, now);
        if (amount && self.shield(amount, now + 5000) !== false) shown.shield = amount;
        hit(val(1.80, .12));
        break;
    }
    case '정신붕괴': {
        const mental = rando.mentalState(stats, runtime, now);
        s.spent = mental.value * .60;
        rando.spendMental(stats, runtime, s.spent, now);
        hit(val(1.5, .08) + s.spent * val(.01, .0005));
        duration(10); s.nextTick = now + 2000; break;
    }
    }
    // 연출이 읽는 값: 타수와 스킬마다의 세부값.
    s.shown = { ...shown, skill: skill.name, strikes: hits.length };
    return hits;
}

function active(runtime, name, now) { return runtime?.rage?.name === name && now < runtime.rage.until; }
function actionRate(runtime, now) { return active(runtime, '악몽', now) ? 1 - .30 - .01 * runtime.rage.rank : 1; }
function incoming(runtime, now) {
    const mitigation = runtime?.rageMitigation?.until > now ? 1 - runtime.rageMitigation.rate : 1;
    return mitigation * (active(runtime, '최후의 연료', now) ? .88 : 1);
}
function ignite(runtime, kind, extra, now) {
    if (!active(runtime, '적색 점화', now) || !runtime.rage.ignition?.[kind]
        || extra.rageHit || extra.summonAttack || extra.dotAttack || extra.isBotAutoAttack || extra.counterDamage) return 1;
    runtime.rage.ignition[kind] = false;
    return 1.25;
}
function survive(runtime, nextHp, now) {
    if (nextHp > 0 || !(runtime?.rageGuard?.until > now)) return nextHp;
    const heal = runtime.rageGuard.heal; delete runtime.rageGuard;
    return 1 + heal;
}
function spendMp(runtime, amount, now) {
    if (active(runtime, '남아있는 온기', now)) runtime.rage.mana += amount * .25;
}
function liveStats(stats, runtime, now) {
    const s = runtime?.rage;
    if (active(runtime, '광폭모드', now)) attackStats.addPercent(stats, .15);
    if (s?.dotUntil > now) stats.dotDamage = (stats.dotDamage || 0) + .40 + .03 * s.rank;
    if (active(runtime, '불사조 : 임계점', now) && s.stackUntil > now) {
        stats.finalDamage = (stats.finalDamage || 0) + s.stacks * (.02 + .002 * s.rank);
        stats.takenDamage = (stats.takenDamage || 0) + .03 * s.stacks;
    }
    return stats;
}
// cue: 후속 타격의 연출 이름. 전투 화면은 '<스킬명> <cue>' 장면을 찾는다.
function queue(s, rawDamage, element, extra, cue) {
    (s.pending ||= []).push({ rawDamage, element, extra, label: s.name, cue });
}
function onSkill(runtime, name, now) {
    const s = runtime?.rage;
    if (name === '불사조' && active(runtime, '불사조 : 임계점', now)) {
        s.stacks = Math.min(6, 1 + (s.stackUntil > now ? s.stacks : 0)); s.stackUntil = now + 100000;
        s.pendingAt = now; queue(s, s.power * (.20 + .01 * s.rank), '화', undefined, '폭발');
    }
}
function cooldown(runtime, name, until, now) {
    if (name === '불사조' && active(runtime, '불사조 : 임계점', now)) return now + 4000;
    if (name === '백억이요' && active(runtime, '11수', now)) return Math.max(now, until - 1000);
    return until;
}
function onHit(runtime, extra, damage, critical, target, cooldowns, now) {
    const s = runtime?.rage;
    if (!s || now >= s.until || !(damage > 0) || extra?.rageHit || extra?.dotAttack || extra?.summonAttack || extra?.isBotAutoAttack || extra?.counterDamage) return;
    if (target !== s.target && (s.name === '11수' || s.name === '의미있는 도전')) return;
    if (s.name === '유드 베트') {
        const kind = extra.awakeningAttackKind || (extra.isBasic ? 'basic' : 'skill');
        if (s.previous && s.previous !== kind && s.count < 6) { s.echo += damage * .30; s.count++; }
        s.previous = kind;
    } else if (s.name === '11수' && critical && now >= s.procAt && s.count < 4) {
        s.count++; s.pendingAt = now; s.procAt = now + 1000; queue(s, s.power * (.20 + .02 * s.rank), '명', undefined, '번개');
    } else if (s.name === '청정해역' && now >= s.procAt) {
        s.pendingAt = now; s.procAt = now + 1000; queue(s, s.power * (.30 + .02 * s.rank), '수', { pntBonus: 50 }, '청정수');
    } else if (s.name === '의미있는 도전' && ++s.count === 4) {
        for (const key of Object.keys(cooldowns)) cooldowns[key] = now;
        s.dotUntil = now + 20000; s.until = now;
    }
}
function ticks(stats, runtime, target, now) {
    const s = runtime?.rage;
    if (!s?.name) return [];
    const targetBound = s.name === '11수' || s.name === '정신붕괴';
    const hits = s.pending || []; delete s.pending;
    const add = (rawDamage, element, extra, cue) => { if (rawDamage > 0) hits.push({ rawDamage, element, extra, label: s.name, cue }); };
    while (s.nextTick && s.nextTick <= Math.min(now, s.until)) {
        s.nextTick += 2000;
        if (s.name === '남아있는 온기') { add(s.mana * (1.5 + .05 * s.rank) * s.bonus, '수', undefined, '물결'); s.mana = 0; }
        if (s.name === '정신붕괴') {
            add(s.power * (.15 + .01 * s.rank) * (1 + (stats.dotDamage || 0)), null, { dotAttack: true }, '잔향');
            if (s.target === target) rando.recoverMental(stats, runtime, s.spent * .10, now);
        }
    }
    if (now >= s.until) {
        if (s.name === '유드 베트') add(s.echo * (1 + .05 * s.rank) * s.bonus, null, { precalculatedDamage: true }, '잔상');
        if (s.name === '11수') add(s.power * (.20 + .02 * s.rank), '명', undefined, '폭발');
        if (s.name === '청정해역') add(s.power * (1.15 + .05 * s.rank), '수', { pntBonus: 100 }, '파도');
        delete s.name; delete s.nextTick;
    }
    return !targetBound || s.target === target ? hits : [];
}

const cueName = hit => hit.cue ? hit.label + ' ' + hit.cue : hit.label;

module.exports = { skills, definition, scene, cueName, gauge, castError, cast, active, ignite, actionRate, incoming, survive, spendMp, liveStats, onSkill, cooldown, onHit, ticks };
