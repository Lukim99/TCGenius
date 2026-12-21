'use strict';

const attackStats = require('./attack_stats');
const CARD_ID = 17;
const insufficient = 'HP가 부족합니다. 스킬 사용 후 HP가 1 이상 남아야 합니다.';

function configure(stats, equipment, slots) {
    stats.ehyu = true;
    stats.mp = 0;
    stats.hpRateChange = (slots.ehyuCostIncrease || 0) - (slots.ehyuCostReduction || 0);
    stats.alarmStage = equipment['용가리 기상알람'] || 0;
    stats.swordStage = equipment['마룡의 애완마검'] || 0;
}

// 빌린 후하요도 HP로 지불한다. 다른 캐릭터의 MP 스킬은 표시 비용만큼 HP를 쓴다.
function cost(stats, skill, currentHp = stats.hp) {
    if (!skill.hp_rate) return stats.ehyu ? Number(skill.mp_cost ?? skill.mp ?? 0) : null;
    const rate = Math.max(0, skill.hp_rate + (stats.hpRateChange || 0));
    const reduction = stats.alarmStage ? .30 + .10 * (stats.alarmStage - 1) : 0;
    return Math.max(1, Math.round(currentHp * rate * (1 - reduction)));
}

function spend(stats, runtime, resources, amount, now, hpAfter = resources.hp, maxHp = stats.hp) {
    if (hpAfter <= amount) return false;
    resources.hp = hpAfter - amount;
    if (stats.ehyu && amount > 0) {
        const recent = (runtime.skillHpSpent || []).filter(entry => entry.at > now - 8000);
        recent.push({ at: now, amount, rate: amount / maxHp });
        runtime.skillHpSpent = recent;
    }
    return true;
}

function shield(runtime, maxHp, now) {
    const spent = (runtime?.skillHpSpent || []).reduce((sum, e) => sum + (e.at > now - 8000 ? e.amount : 0), 0);
    return Math.min(spent, Math.floor(maxHp * .20));
}

function applySword(stats, runtime, now) {
    if (!stats.swordStage) return;
    const recent = (runtime?.skillHpSpent || []).slice(-2);
    const rate = recent.reduce((sum, e) => sum + (e.at > now - 5000 ? e.rate : 0), 0);
    attackStats.addPercent(stats, rate * (1 + .5 * (stats.swordStage - 1)));
}

module.exports = { CARD_ID, insufficient, configure, cost, spend, shield, applySword };
