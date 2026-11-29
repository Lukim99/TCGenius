'use strict';

const attackStats = require('./attack_stats');
const shields = require('./combat_shields');
const cards = require('./DB/RPGenius/CharacterCards.json');
const skills = require('./DB/RPGenius/Skills.json');

const aurora = { name: '오로라 횡단', mp_cost: 80, cooltime: 20000, format: [{ base: 1.2 }],
    desc: '강화가 가장 높은 두 속성으로 각각 공격력의 120% 피해를 입힙니다.' };
const elements = { '화': 'fireAtk', '수': 'waterAtk', '명': 'lightAtk', '암': 'darkAtk' };
const quarters = { '첫 번째 쿼터': '명', '두 번째 쿼터': '화', '세 번째 쿼터': '수', '네 번째 쿼터': '암', '파이널 쇼다운': '암' };
const words = { '유아용': '크시 워드', '연고점': '두기 워드', '정수기': '칸나 워드' };
const isWord = text => Object.hasOwn(words, text) || text === '롤링 워드';
const ready = (state, key, now) => !(state[key] > now);
const add = (object, key, value) => { object[key] = (object[key] || 0) + value; };

function recover(resources, stats, hp, mp) {
    if (stats.block181Recovery) return;
    const efficiency = 1 + (stats.recoveryEfficiency || 0);
    if (hp && resources.hp > 0) {
        const max = resources.maxHp ?? resources.hpMax ?? stats.hp;
        resources.hp = Math.min(max, resources.hp + Math.round(max * hp * efficiency));
    }
    if (mp && !stats.kino) {
        const max = resources.maxMp ?? resources.mpMax ?? stats.mp;
        resources.mp = Math.min(max, (resources.mp ?? max) + Math.round(max * mp * efficiency));
    }
}

const duration = (stats, seconds) => (seconds + Number(stats.equipmentEffectDurationFlat || 0)) * 1000;
const cooldown = (stats, seconds) => Math.max(0, seconds - Number(stats.equipmentEffectCooldownFlat || 0)) * 1000;
const wordByItem = Object.fromEntries(Object.entries(words).map(([word, name]) => [name, word]));
const recovery = {
    '해방': stage => [0, .01 * stage],
    '시간 기록 장치': stage => [0, .005 + .005 * stage],
    '형사 벡스트룀 시리즈': stage => [0, .005 + .005 * stage],
    '즈르렁즈르렁': () => [.03, .03],
    '그림자 밟기': stage => [.001 + .001 * stage, 0]
};
const pieces = [...Object.keys(quarters), ...Object.keys(wordByItem), ...Object.keys(recovery),
    '정진', '마지막 섬광', '유리별이 담긴 탄창', '보폭 계수기', '발맞춤의 장단', '물품 카드 교환권'];

function longestSkill(ctx) {
    return Object.keys(ctx.cooldowns || {}).filter(key => ctx.cooldowns[key] > ctx.now && !ctx.isUltimate(key))
        .sort((a, b) => ctx.cooldowns[b] - ctx.cooldowns[a])[0];
}

function applyPiece(name, ctx) {
    const { stats, state, resources, now } = ctx;
    const g = stats.equipment181, stage = g[name];
    if (!stage) return false;
    if (quarters[name]) {
        const element = quarters[name], rate = name === '파이널 쇼다운' ? .50 : .35 + .05 * stage;
        ctx.damage(stats.atk * rate * ctx.element(element) * (g['S2TG의 사계절'] >= 4 ? 1.25 : 1), name);
        if (g['S2TG의 사계절'] >= 4) {
            state.quarters ||= {}; state.quarters[element] = true;
            if (Object.keys(state.quarters).length === 4 && ready(state, 'S2TG의 사계절', now)) {
                ctx.damage(stats.atk, 'S2TG의 사계절'); state.quarters = {};
                state['S2TG의 사계절'] = now + cooldown(stats, 12);
            }
        }
    } else if (wordByItem[name]) {
        state.words ||= {};
        state.words[wordByItem[name]] = { until: now + duration(stats, g['유사이어티 잔해'] >= 4 ? 30 : 20) };
    } else if (recovery[name]) {
        recover(resources, stats, ...recovery[name](stage));
    } else if (name === '정진') {
        const key = longestSkill(ctx);
        if (!key) return false;
        ctx.cooldowns[key] -= Math.min(2000, (ctx.cooldowns[key] - now) * (.02 + .01 * stage));
    } else if (name === '마지막 섬광') state.flashUntil = now + duration(stats, 6);
    else if (name === '유리별이 담긴 탄창') {
        if (!(g['유리별의 포화'] >= 4)) return false;
        state.stars = Math.min(3, (state.stars || 0) + 1);
    } else if (name === '보폭 계수기' || name === '발맞춤의 장단') {
        state.strideUntil = now + duration(stats, name === '발맞춤의 장단' ? 10 : 8);
    } else if (name === '물품 카드 교환권') {
        // 전용 덱·모드·정신력이 필요한 스킬은 다른 직업에서 사용할 수 없다.
        const options = cards.flatMap((card, id) => id === ctx.cardId ? [] : (card.skills || [])
            .filter(index => !['헤즈업', '모드 전환', '아이돌 할래?'].includes(skills[index]?.name))
            .map(index => ({ index, id })));
        if (!options.length) return false;
        state.borrowed = { ...options[Math.floor(Math.random() * options.length)], until: now + duration(stats, 20) };
    }
    return true;
}

function triggerPiece(name, ctx, seconds) {
    const { stats, state, now } = ctx;
    if (!ready(state, name, now) || !applyPiece(name, ctx)) return false;
    if (seconds) state[name] = now + cooldown(stats, seconds);
    if (stats.equipment181['TCG의 유산'] >= 4) (state.tcgSources ||= []).push(name);
    return true;
}

function addRepeatEffects(ctx, effect) {
    const g = ctx.stats.equipment181;
    if (!g) return;
    const run = { ...ctx, resources: ctx.resources || ctx.actor, damage: amount => add(ctx.extra, 'oneTimeFinalDamage', Math.round(amount)) };
    for (const name of pieces) {
        if (!g[name] || (name === '정진' && !longestSkill(run)) || (name === '유리별이 담긴 탄창' && !(g['유리별의 포화'] >= 4))) continue;
        effect(name, () => applyPiece(name, run));
    }
}

function triggerWord(word, stats, state, resources, now) {
    const ctx = { stats, state, resources, now };
    if (!triggerPiece(words[word], ctx, 30)) return false;
    triggerPiece('형사 벡스트룀 시리즈', ctx, 10);
    triggerPiece('즈르렁즈르렁', ctx, 15);
    return true;
}

function chat(text, stats, state, resources, now = Date.now()) {
    const count = stats?.equipment181?.['유사이어티 잔해'];
    if (!(count >= 2) || !state || !isWord(text) || (text === '롤링 워드' && count < 4)) return [];
    return (text === '롤링 워드' ? Object.keys(words) : [text]).filter(word => triggerWord(word, stats, state, resources, now));
}

function skillUsed(stats, state, resources, cooldowns, skill, isUltimate, extra, now) {
    const g = stats.equipment181;
    if (!g) return;
    const normal = !isUltimate(skill);
    const ctx = { stats, state, resources, cooldowns, now, isUltimate };
    triggerPiece('해방', ctx, 10);
    if (normal) { triggerPiece('시간 기록 장치', ctx, 10); triggerPiece('정진', ctx, 6); }

    if (g['시간감옥'] >= 4 && ready(state, '시간감옥', now) && Math.random() < .15) {
        const running = Object.keys(cooldowns).filter(key => cooldowns[key] > now);
        if (running.length) { cooldowns[running[Math.floor(Math.random() * running.length)]] = now; state['시간감옥'] = now + cooldown(stats, 30); }
    }
    if (g['시계의 주인'] >= 4 && cooldowns[skill] > now && ready(state, '시계의 주인', now) && Math.random() < .10) {
        cooldowns[skill] = now; state['시계의 주인'] = now + cooldown(stats, 45);
    }
    if (g['유리별의 포화'] >= 4) {
        state.stars = Math.min(3, (state.stars || 0) + 1);
        triggerPiece('유리별이 담긴 탄창', ctx);
    }
    triggerPiece('마지막 섬광', ctx);
    for (const [word, name] of Object.entries(words)) if (g[name] && Math.random() < .10) triggerWord(word, stats, state, resources, now);
    if (g['블라인드 경매품'] >= 4 && ready(state, '블라인드 경매품', now)) {
        const roll = Math.random(); state.auctionDamage = roll < .5 ? .12 : roll < .85 ? .18 : .28;
        state['블라인드 경매품'] = now + cooldown(stats, 10);
        state.auctionUntil = now + duration(stats, 10);
    }
    if (g['먼 길의 박자'] >= 3 && state.beats >= 6) {
        state.beats = 0; add(extra, 'damageBonusMul', .15);
        if (cooldowns[skill] > now) cooldowns[skill] = Math.max(now, cooldowns[skill] - 1000);
    }
}

function shieldCycle(stats, state, store, start, now, maxHp) {
    if (!(stats.equipment181?.['금 간 새벽'] >= 3) || stats.disableShield || !start || start > now) return;
    const cycle = start + Math.floor((now - start) / 20000) * 20000;
    if (state.dawnCycle === cycle || now >= cycle + duration(stats, 8)) return;
    state.dawnCycle = cycle;
    shields.grant(store, { source: '금 간 새벽', caster: '', amount: Math.round(maxHp * .10 * (1 + (stats.shieldEfficiency || 0))), expiresAt: cycle + duration(stats, 8) });
}

function liveStats(stats, state, shield, now) {
    const g = stats.equipment181;
    if (!g || !state) return;
    if (shield > 0) {
        if (g['잔광 보관함']) add(stats, 'extraDamage', .03 + .02 * g['잔광 보관함']);
        if (g['새벽 이슬']) attackStats.addPercent(stats, .10);
        if (g['금 간 새벽'] >= 3) add(stats, 'finalDamage', .10);
    }
    if (g['금 간 새벽'] >= 3 && state.dawnBrokenUntil > now) add(stats, 'finalDamage', .15);
    if (state.strideUntil > now) add(stats, 'crit', g['발맞춤의 장단'] ? .10 : g['보폭 계수기'] ? .08 : 0);
    if (g['블라인드 경매품'] >= 4 && state.auctionUntil > now) add(stats, 'finalDamage', state.auctionDamage);
    const active = word => g[words[word]] && state.words?.[word]?.until > now;
    if (active('유아용')) attackStats.addPercent(stats, .04 + .02 * g['크시 워드']);
    if (active('연고점')) add(stats, 'afterSkill', .07 + .03 * g['두기 워드']);
    if (active('정수기')) add(stats, 'critMul', .10 + .05 * g['칸나 워드']);
    if (g['유사이어티 잔해'] >= 4 && Object.keys(words).every(active)) add(stats, 'bossDmg', .20);
}

function bonusSkills(g, state, now = Date.now()) {
    const result = [];
    if (g?.['별을 접은 지도'] >= 3) result.push({ index: 'equipment:aurora', skill: aurora });
    if (g?.['물품 카드 교환권'] && state?.borrowed?.until > now) {
        const index = state.borrowed.index;
        result.push({ index, skill: skills[index] });
    }
    return result;
}

function prepareAttack(stats, state, resources, cooldowns, cardId, extra, now) {
    const g = stats.equipment181;
    if (!g || extra.summonAttack || extra.dotAttack || extra.counterDamage || extra.disableEquipmentBonusDamage || extra.precalculatedDamage) return;
    const basic = extra.isBasic && !extra.isSkill;
    if (basic && !extra.danceStrike && g['저문 달의 발자국'] >= 2) {
        delete extra.hitCount;
        extra.comboHitCount = 3;
        extra.moonCombo = true;
    }
    if (basic && state.flashUntil > now && g['마지막 섬광']) {
        add(extra, 'damageBonusMul', .05 + .03 * g['마지막 섬광']); delete state.flashUntil;
    }
    if (basic && state.stars && g['유리별의 포화'] >= 4) {
        extra.glassStars = state.stars; state.stars = 0;
        if (extra.glassStars === 3) add(extra, 'critMulBonus', .20);
    }
    if (extra.skillName === aurora.name) {
        extra.auroraElements = Object.keys(elements).sort((a,b) => (stats[elements[b]] || 0) - (stats[elements[a]] || 0)).slice(0,2);
        extra.attackElement = extra.auroraElements[0];
        extra.hitCount = 2;
    }
    extra.shadowFirst181 = basic && g['저문 달의 발자국'] >= 4;
    extra.on181Hit = (critical, first, damage, elementMul, component) => {
        if (first && extra.glassStars) for (let i=0; i<extra.glassStars; i++) component(stats.atk * .30, 'additional', '유리별');
        const ctx = { stats, state, resources, cooldowns, cardId, now, element: elementMul,
            damage: (amount, label) => component(amount, 'additional', label) };
        for (const name of Object.keys(quarters)) {
            if (g[name] && ready(state, name, now) && Math.random() < .25) triggerPiece(name, ctx, 3);
        }
        if (basic) triggerPiece('그림자 밟기', ctx, 3);
        if (!critical) triggerPiece(g['발맞춤의 장단'] ? '발맞춤의 장단' : '보폭 계수기', ctx);

        if (critical && g['먼 길의 박자'] >= 2 && ready(state, '먼 길의 박자', now)) {
            for (const key of Object.keys(cooldowns)) if (cooldowns[key] > now) cooldowns[key] = Math.max(now, cooldowns[key] - 1000);
            state['먼 길의 박자'] = now + cooldown(stats, 2);
        }
        if (g['먼 길의 박자'] >= 3) state.beats = Math.min(6, (state.beats || 0) + 1);
        triggerPiece('물품 카드 교환권', ctx, 20);

    };
}

module.exports = { aurora, duration, addRepeatEffects, isWord, chat, skillUsed, shieldCycle, liveStats, bonusSkills, prepareAttack };
