'use strict';

// 공격력 증감은 모두 plusStats.atk에 합산한다. baseAtk는 % 적용 전 수치다.
function addPercent(stats, amount, flat = 0) {
    if (!amount && !flat) return stats;
    const previous = Number(stats.plusStats?.atk || 0);
    if (stats.baseAtk == null) stats.baseAtk = Number(stats.atk || 0) / (1 + previous);
    stats.baseAtk += flat;
    stats.plusStats = { ...stats.plusStats, atk: previous + Number(amount) };
    stats.atk = Math.max(0, Math.round(stats.baseAtk * (1 + stats.plusStats.atk)));
    return stats;
}

// 이미 공격력으로 만든 스킬/일반 공격 피해에 타격 시점의 공격력%를 합산한다.
function ratio(stats, amount, flat = 0) {
    if (!amount && !flat) return 1;
    const percent = Number(stats.plusStats?.atk || 0);
    const base = Number(stats.baseAtk ?? (Number(stats.atk || 0) / (1 + percent)));
    return Number(stats.atk || 0) > 0 ? Math.max(0, (base + flat) * (1 + percent + amount)) / stats.atk : 1;
}

// 장비 옵션과 이전 전투 스냅샷의 공통 수치를 개별 속성에 한 번만 합산한다.
function applyAllElements(stats, attackBonus = 0, resistBonus = 0) {
    const attack = Number(stats.allElementAtk || 0) + attackBonus;
    const resist = Number(stats.allElementRes || 0) + resistBonus;
    if (attack || resist) for (const element of ['fire', 'water', 'light', 'dark']) {
        if (attack) stats[element + 'Atk'] = Number(stats[element + 'Atk'] || 0) + attack;
        if (resist) stats[element + 'Res'] = Number(stats[element + 'Res'] || 0) + resist;
    }
    delete stats.allElementAtk;
    delete stats.allElementRes;
    return stats;
}

module.exports = { addPercent, ratio, applyAllElements };
