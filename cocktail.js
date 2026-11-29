'use strict';

const attackStats = require('./attack_stats');
const passiveId = 101;
const passive = { name: '취기', desc: '물약을 3번 사용할 때마다 15초간 [취함] 상태가 되어 최종 공격력이 5% 감소하고 최종 피해가 15% 증가합니다. (쿨타임 15초)', format: [] };
const potionTypes = new Set(['체력회복', '마나회복', '체력회복%', '마나회복%', '최종공격력비약', '경험치비약', '골드비약']);

function drink(owner, count, now = Date.now()) {
    const state = owner.cocktail ||= { uses: 0, until: 0 };
    const total = state.uses + count;
    state.uses = total % 3;
    if (total < 3 || now < state.until) return false;
    state.until = now + 15000;
    return true;
}

// 파티와 대전은 능력치 스냅샷을 쓰므로 적용 여부를 함께 기록해 만료 시 한 번만 되돌린다.
function applyStats(stats, until, now = Date.now()) {
    const active = Number(until || 0) > now;
    if (active !== !!stats.intoxicated) {
        const direction = active ? 1 : -1;
        attackStats.addPercent(stats, -.05 * direction);
        stats.finalDamage = Number(stats.finalDamage || 0) + .15 * direction;
        stats.intoxicated = active;
    }
    return stats;
}

module.exports = { passiveId, passive, potionTypes, drink, applyStats };
