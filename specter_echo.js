'use strict';

// Keep each cast's target and power, including casts made after a cooldown reset.
function schedule(runtime, target, rawDamage, now) {
    (runtime.specterEchoes ||= []).push({ target, rawDamage, due: now + 4000 });
}

function take(runtime, target, now) {
    const due = [], waiting = [];
    for (const echo of runtime.specterEchoes || []) {
        if (echo.target !== target) continue;
        if (echo.due > now) waiting.push(echo);
        else due.push({ target, label: '종말 유예', rawDamage: echo.rawDamage, element: null });
    }
    if (waiting.length) runtime.specterEchoes = waiting;
    else delete runtime.specterEchoes;
    return due;
}

module.exports = { schedule, take };
