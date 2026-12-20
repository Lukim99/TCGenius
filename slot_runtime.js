'use strict';

const attackStats = require('./attack_stats');

function applyMissingHp(stats, slots, hp, maxHp) {
    if (!slots) return stats;
    const previous = Number(stats.slotMissingHpPercent || 0);
    const missing = Math.max(0, Math.min(100, (1 - Number(hp ?? maxHp) / Math.max(1, Number(maxHp || 1))) * 100));
    const difference = missing - previous;
    if (slots.missingHpDef) stats.def = Math.round(Number(stats.def || 0) / (1 + previous * slots.missingHpDef) * (1 + missing * slots.missingHpDef));
    if (slots.missingHpFinal) stats.finalDamage = Number(stats.finalDamage || 0) + difference * slots.missingHpFinal;
    if (slots.missingHpExtra) stats.extraDamage = Number(stats.extraDamage || 0) + difference * slots.missingHpExtra;
    if (slots.missingHpAttack) attackStats.addPercent(stats, difference * slots.missingHpAttack);
    // 레이드·PVP 기본 스냅샷에 이미 포함된 효과는 경계를 넘을 때만 변경한다.
    const crossed = Number(missing > 50) - Number(previous > 50);
    if (slots.highHpAttack) attackStats.addPercent(stats, ((stats.slotMissingHpPercent == null ? 1 : 0) - crossed) * slots.highHpAttack);
    if (slots.lowHpReduction && crossed) stats.takenDamage = Number(stats.takenDamage || 0) - crossed * slots.lowHpReduction;
    if (stats.awakening?.effect === 'lostHpDamage') {
        const steps = percent => Math.floor((percent + 1e-9) / 4);
        stats.extraDamage = Number(stats.extraDamage || 0) + (steps(missing) - steps(previous)) * stats.awakening.value;
    }
    stats.slotMissingHpPercent = missing;
    return stats;
}

module.exports = { applyMissingHp };
