// 조합 장면집. 카드조합, 전직조합, 각성조합, 광폭조합 무대(fusion-stage.js)의 연출을 전투 연출 엔진(combat-fx.js)으로 그린다.
// 엔진과 재료집(combat-fx-kit.js) 다음에 싣는다. 판정은 다루지 않는다: 서버가 정한 결과를 무대가 넘겨주면 그것을 보이는 것으로 옮긴다.
//
// 좌표는 모두 무대 캔버스의 픽셀이고, 무대가 넘긴 배치(layout)에서 읽는다:
//   { dais: { x, y, rx, ry }, core: { x, y }, slots: [{ x, y, w, h, url }], sockets: [{ x, y, r, url }], result: { x, y, w, h, url } }
// 카드와 보석 그림은 'img:' + 주소를 그림 id로 쓴다(무대가 엔진을 만들 때 assetUrl로 풀어 준다).
// 순서: 재료가 달아오르는 장면(fusion:forge:*)이 meta.impact에 한 점으로 모이고, 서버 답이 올 때까지 알이 그 자리에서 뛴다.
// 답이 오면 무대가 그 장면을 끝내고 결과 장면(fusion:reveal:*, fusion:fail)을 튼다. 결과 카드는 장면 끝에서 DOM 카드로 바뀐다.
(function (root) {
    'use strict';
    const F = typeof module == 'object' && module.exports ? require('./combat-fx.js') : root.CombatFX;
    if (!F || !F.kit) return;
    const K = F.kit, C = K.C, path = K.path, mix = K.mix, dark = K.dark, lite = K.lite, clamp = K.clamp, lerp = K.lerp;
    const PI = Math.PI, TAU = PI * 2;
    // 소리의 타격점(초). 전투 장면집을 싣지 않는 화면에서도 맺음에 맞춰 틀 수 있게 여기서도 적어 둔다.
    Object.assign(F.soundHits, { reverse_swell: 1.36, thunder_crack: .12, boom_low: .22, hammer_nail: .03, rage_ignite: .09, tiger_roar: .66 });
    // 무대마다의 빛깔. tone은 주된 빛, deep은 그 그늘, hot은 달아오른 흰빛, sides는 받침 위 진의 각 수.
    const MODES = {
        combine: { tone: [.4, .86, 1], deep: [.08, .3, .85], hot: [.86, .97, 1], sides: 6 },
        job: { tone: [1, .8, .32], deep: [.8, .38, .04], hot: [1, .95, .78], sides: 4 },
        awaken: { tone: [.76, .52, 1], deep: [.22, .08, .6], hot: [.96, .9, 1], sides: 6 },
        berserk: { tone: [1, .17, .1], deep: [.42, 0, .03], hot: [1, .78, .5], sides: 3 }
    };
    const modeOf = S => MODES[S.event.mode] || MODES.combine;
    const key = url => url ? 'img:' + url : null;
    // 카드 한 장. 엔진의 그림은 정사각형으로 치므로 높이를 size로, 폭은 sx로 맞춘다.
    function card(S, slot, props, t) {
        if (!slot || !slot.url) return null;
        return S.sprite(Object.assign({ x: slot.x, y: slot.y, size: slot.h, sx: slot.w / slot.h, z: 5 }, props), t || 0, key(slot.url));
    }
    function gem(S, socket, props, t) {
        if (!socket || !socket.url) return null;
        return S.sprite(Object.assign({ x: socket.x, y: socket.y, size: socket.r * 2, z: 5.5 }, props), t || 0, key(socket.url));
    }
    // 달아오른 재료가 가운데로 빨려 들어 한 점이 된다. 모든 무대가 같은 맺음을 쓴다.
    function collapse(S, L, m, T, o) {
        const q = o || {}, u = S.U, c = L.core;
        S.lens('pinch', { x: c.x, y: c.y, p0: 0, p1: .34, p2: 0 }, T - .42).to({ p0: .4, p2: q.twist == null ? .9 : q.twist }, .4, 'in').to({ p0: -.18, p2: 0 }, .08, 'out').to({ p0: 0 }, .3, 'out').end();
        K.impact(S, c.x, c.y, T, { power: 1, color: m.tone, core: m.hot, zoom: .04, flash: false });
        S.flash(m.hot, .12, .3, T);
        K.ring(S, L.dais.x, L.dais.y, L.dais.rx * 1.25, m.tone, T, { flat: L.dais.ry / L.dais.rx, th: .1, dur: .6, dust: .5, z: -1 });
        // 알: 서버 답이 올 때까지 가운데에서 뛴다. 무대가 장면을 끝내면 사라진다.
        const base = u * .34;
        const egg = K.orb(S, c.x, c.y, base / 4, T, { color: m.hot, color2: m.tone, spin: 3, arcs: q.arcs == null ? .6 : q.arcs, z: 4 });
        egg.p.keep = true;
        egg.tick((p, age) => { p.w = p.h = base * (1 + .07 * Math.sin(age * 7)); });
        S.shape('glow', { x: c.x, y: c.y, w: u * .5, h: u * .5, color: m.tone, alpha: .55, p0: 1.4, keep: true, z: 3 }, T)
            .tick((p, age) => { p.alpha = .42 + .16 * Math.sin(age * 7); });
    }
    // 재료 카드 세 장이 떠오른다. 돌려준 노드에 무대마다의 움직임을 잇는다.
    function lift(S, L, each) {
        return L.slots.map((slot, i) => {
            const node = card(S, slot, null, 0);
            if (node) node.to({ y: slot.y - slot.h * .1, size: slot.h * 1.04 }, .3, 'out');
            if (node && each) each(node, slot, i);
            return node;
        });
    }
    // 가운데로 빨려 드는 마지막 걸음.
    function rush(node, L, T, slot, spin) {
        if (!node) return;
        node.at(T - .4).to({ x: L.core.x, y: L.core.y, size: slot.h * .16, rot: spin || 0, flash: 1 }, .38, 'in3').to({ alpha: 0 }, .04).end();
    }
    // 가운데에서 자라는 기운. 맺음 직전에 사라진다.
    function swell(S, L, m, t, T, o) {
        const q = o || {}, u = S.U, c = L.core;
        K.orb(S, c.x, c.y, u * .012, t, { color: m.tone, color2: m.deep, spin: q.spin || 2.4, arcs: q.arcs || .3, z: 4 })
            .to({ w: u * .5, h: u * .5 }, T - t, 'in').to({ w: u * .1, h: u * .1, alpha: 0 }, .06).end();
        S.dim(.42, .05, T + .15, c, .3, .5);
    }

    // ================= 가만히 있을 때의 무대 =================
    // 받침 위의 진, 카드 발밑의 빛, 떠다니는 빛가루. 돌려준 손잡이로 상태를 알려 주고 끝낸다.
    //   set({ ready, busy, filled: [0|1...], seated: [0|1...] })
    function ambient(fx, L, mode) {
        const m = MODES[mode] || MODES.combine, state = { ready: 0, busy: 0, filled: L.slots.map(() => 0), seated: L.sockets.map(() => 0) };
        const at = { x: L.core.x / L.W, y: L.core.y / L.H };
        const handle = fx.persist('fusion:ambient', { images: [], src: at, dst: at }, S => {
            const u = S.U, d = L.dais, ease = (p, name, want, dt, rate) => { p[name] += (want - p[name]) * Math.min(1, dt * (rate || 4)); };
            S.field('circle', { x: d.x, y: d.y, w: d.rx * 2, h: d.ry * 2, color: m.tone, color2: dark(m.deep, .8), p0: 1, p1: m.sides, p2: .22, p3: 0, alpha: 0, keep: true, z: -3 })
                .tick((p, age, dt) => ease(p, 'alpha', state.busy ? 1 : state.ready ? .82 : .24 + .1 * state.filled.filter(Boolean).length, dt));
            S.field('aura', { x: L.core.x, y: d.y - d.rx * .62, w: d.rx * 1.5, h: d.rx * 1.24, color: m.tone, color2: m.deep, p0: 1, p1: 1.3, p2: .5, alpha: 0, keep: true, z: -2 })
                .tick((p, age, dt) => ease(p, 'alpha', state.busy ? 0 : state.ready ? .42 : 0, dt, 3));
            L.slots.forEach((slot, i) => {
                S.shape('glow', { x: slot.x, y: slot.y + slot.h * .6, w: slot.w * 1.7, h: slot.w * .44, color: m.tone, alpha: 0, p0: 1.5, keep: true, z: -2 })
                    .tick((p, age, dt) => ease(p, 'alpha', state.busy ? 0 : state.filled[i] ? .5 + .1 * Math.sin(age * 2.4 + i) : .08, dt));
            });
            L.sockets.forEach((socket, i) => {
                S.shape('glow', { x: socket.x, y: socket.y, w: socket.r * 3.4, h: socket.r * 3.4, color: m.tone, alpha: 0, p0: 1.8, keep: true, z: -2 })
                    .tick((p, age, dt) => ease(p, 'alpha', state.busy ? 0 : state.seated[i] ? .5 + .12 * Math.sin(age * 3 + i * 1.3) : 0, dt));
            });
            // 빛가루: 무대마다 다른 것이 떠다닌다.
            let owed = 0;
            S.shape('glow', { x: -99, y: -99, w: 1, h: 1, alpha: 0, keep: true }).tick((p, age, dt) => {
                if (S.reduced) return;
                owed += dt * (state.busy ? 26 : state.ready ? 13 : 6);
                while (owed >= 1) {
                    owed -= 1;
                    if (mode === 'job') S.burst({ t: age, n: 1, x: d.x, y: d.y - d.rx * 1.1, radius: d.rx * .9, flat: .5, cell: 'dot', color: lite(m.tone, .4), color2: m.tone, alpha: .7, angle: PI / 2, spread: .3, speed: [u * .02, u * .06], life: [2.4, 4], size: [u * .004, u * .009], grow: .2, turb: u * .02, layer: 0 });
                    else if (mode === 'awaken') S.burst({ t: age, n: 1, x: d.x, y: d.y - d.rx * .3, radius: d.rx, flat: .6, cell: 'star', color: m.hot, color2: m.tone, alpha: .85, angle: -PI / 2, spread: .8, speed: [u * .015, u * .05], life: [1.8, 3.4], size: [u * .008, u * .018], grow: .1, spin: 1.2, turb: u * .015, layer: 0 });
                    else if (mode === 'berserk') S.burst({ t: age, n: 1, x: d.x, y: d.y, radius: d.rx * .95, flat: d.ry / d.rx, cell: 'spark', color: m.hot, color2: m.tone, angle: -PI / 2, spread: .7, speed: [u * .1, u * .3], life: [.9, 1.9], size: [u * .006, u * .013], grow: .2, stretch: .5, turb: u * .06, layer: 0 });
                    else S.burst({ t: age, n: 1, x: d.x, y: d.y, radius: d.rx * .9, flat: d.ry / d.rx, cell: 'dot', color: m.hot, color2: m.tone, alpha: .8, angle: -PI / 2, spread: .5, speed: [u * .04, u * .13], life: [1.8, 3.2], size: [u * .005, u * .011], grow: .2, turb: u * .03, layer: 0 });
                }
            });
        });
        return { set(next) { Object.assign(state, next); }, stop() { handle.stop(); } };
    }

    // ================= 고르는 동안의 작은 장면 =================
    // 카드를 칸에 올렸다.
    F.define('fusion:place', { images: [], sounds: ['card_snap'] }, S => {
        const m = modeOf(S), s = S.event.slot, foot = s.y + s.h * .56;
        S.sfx('card_snap', 0, { vol: .7 });
        K.ring(S, s.x, foot, s.w * .95, m.tone, 0, { flat: .28, th: .1, dur: .42, dust: .3, z: -1 });
        K.glow(S, s.x, s.y, s.h * .55, m.tone, 0, .34, .3, 7);
        K.embers(S, s.x, foot, 9, m.tone, 0, { radius: s.w * .42, flat: .2, speed: .34 });
    });
    // 카드를 칸에서 내렸다.
    F.define('fusion:lift', { images: [], sounds: ['card_a'] }, S => {
        const m = modeOf(S), s = S.event.slot;
        S.sfx('card_a', 0, { vol: .5 });
        K.dust(S, s.x, s.y + s.h * .5, 5, dark(m.tone, .5), 0, { radius: s.w * .4, flat: .2, alpha: .3 });
    });
    // 여러 장을 한꺼번에 올렸다(자동 선택).
    F.define('fusion:deal', { images: [], sounds: ['card_fan'] }, S => {
        const m = modeOf(S);
        S.sfx('card_fan', 0, { vol: .7 });
        (S.event.slots || []).forEach((s, i) => {
            const t = .05 + i * .09, foot = s.y + s.h * .56;
            K.ring(S, s.x, foot, s.w * .95, m.tone, t, { flat: .28, th: .1, dur: .42, dust: .3, z: -1 });
            K.embers(S, s.x, foot, 7, m.tone, t, { radius: s.w * .42, flat: .2, speed: .34 });
        });
    });
    // 보조 카드(보호, 럭키)를 걸었다.
    F.define('fusion:assist', { images: [], sounds: ['lock'] }, S => {
        const s = S.event.slot, color = S.event.protect ? [.6, .85, 1] : [.5, 1, .45];
        S.sfx('lock', 0, { vol: .6 });
        S.shape('hex', { x: s.x, y: s.y, w: s.h * 1.25, h: s.h * 1.25, color, alpha: 0, p0: 4, p1: .08, p2: .04, z: 7 }, 0).to({ alpha: .75 }, .1, 'out').to({ alpha: 0, w: s.h * 1.5, h: s.h * 1.5 }, .45, 'in').end();
        K.sparks(S, s.x, s.y, 10, color, .04, { speed: .5 });
    });
    // 보석이나 결정이 받침의 자리에 앉는다.
    F.define('fusion:seat', { images: [], sounds: ['stone_click'] }, S => {
        const m = modeOf(S), u = S.U;
        (S.event.sockets || []).forEach((socket, i) => {
            const t = i * .085;
            K.dart(S, socket.x + (i % 2 ? 1 : -1) * u * .05, socket.y - u * .3, socket.x, socket.y, t, .2, { color: m.tone, width: u * .02 });
            K.glow(S, socket.x, socket.y, socket.r * 2.4, m.hot, t + .18, .3, .7, 7);
            K.sparks(S, socket.x, socket.y, 6, m.tone, t + .18, { speed: .35, angle: -PI / 2, spread: 2 });
            S.sfx('stone_click', t + .16, { vol: .5, rate: .92 + (i % 3) * .05, cool: 0 });
        });
    });
    // 조각이 모여 결정 하나가 된다. event: { from, to, n }
    F.define('fusion:craft', { images: [], sounds: ['ice_crack', 'rock_break', 'stone_click'], impact: .62 }, S => {
        const m = MODES.berserk, e = S.event, u = S.U, a = e.from, b = e.to, hit = .62;
        S.sfx('ice_crack', 0, { vol: .55 });
        S.burst({ t: 0, n: 26, over: .34, x: a.x, y: a.y, radius: u * .03, cell: 'shard', add: .5, color: m.hot, color2: m.tone, life: [.34, .5], size: [u * .012, u * .022], grow: .6, spin: 9,
            each(P, i, k, rnd) { const d = Math.hypot(b.x - P.x, b.y - P.y), ang = Math.atan2(b.y - P.y, b.x - P.x) + (rnd() - .5) * .5, sp = d / P.life; P.vx = Math.cos(ang) * sp; P.vy = Math.sin(ang) * sp; } });
        K.dart(S, a.x, a.y, b.x, b.y, .08, .5, { color: m.tone, width: u * .03, lift: u * .08 });
        S.hit('rock_break', hit, { vol: .6, rate: 1.25 });
        S.sfx('stone_click', hit + .05, { vol: .7 });
        K.impact(S, b.x, b.y, hit, { power: .5, color: m.tone, core: m.hot, ripple: false, flash: false });
        K.glow(S, b.x, b.y, u * .12, m.hot, hit, .5, .8, 7);
    });

    // ================= 달아오르는 장면 =================
    // 카드조합. 세 장이 가운데를 돌며 풀려 한 점으로 모인다. event: { protect: 칸 번호, lucky: 배율 }
    const FORGE = { combine: 1.9, job: 2.05, awaken: 2.4, berserk: 2.75 };
    F.define('fusion:forge:combine', { images: [], impact: FORGE.combine, sounds: ['card_fan', 'air_long', 'reverse_swell', 'whoosh_heavy', 'boom_low', 'metal_slam', 'shield_block', 'cast_a'] }, S => {
        const L = S.event.layout, m = MODES.combine, u = S.U, c = L.core, T = FORGE.combine, R = Math.min(L.dais.rx * .62, u * .34);
        S.sfx('card_fan', 0, { vol: .6 }); S.sfx('air_long', .25, { vol: .4 });
        S.hit('reverse_swell', T, { vol: .5 }); S.sfx('whoosh_heavy', T - .42, { vol: .7 });
        S.hit('boom_low', T, { vol: .95 }); S.sfx('metal_slam', T, { vol: .5 });
        swell(S, L, m, .4, T);
        K.circle(S, L.dais.x, L.dais.y, L.dais.rx * .8, .2, T - .3, { flat: L.dais.ry / L.dais.rx, color: m.hot, color2: m.tone, sides: 3, spin: 2.6, draw: .5, z: -2 });
        lift(S, L, (node, slot, i) => {
            // 가운데를 한 바퀴 돈다: 세 장이 120도씩 벌어져 따라 돈다.
            const a0 = Math.atan2(slot.y - c.y, slot.x - c.x), r0 = Math.hypot(slot.x - c.x, slot.y - c.y), lean = slot.x < c.x - 1 ? PI / 6 : slot.x > c.x + 1 ? -PI / 6 : 0;
            node.at(.34).to({ size: slot.h * .78 }, .5, 'io');
            node.tick((p, age) => {
                if (age < .34 || age > T - .4) return;
                const k = clamp((age - .34) / (T - .74)), e = k * k * (3 - 2 * k), near = Math.min(1, k * 2.2), r = lerp(r0, R, near);
                const a = a0 + lean * near + e * TAU;
                p.x = c.x + Math.cos(a) * r; p.y = lerp(slot.y - slot.h * .1, c.y + Math.sin(a) * r * .5, near); p.rot = Math.sin(a) * .16 * near;
            });
            rush(node, L, T, slot, i % 2 ? 1.4 : -1.4);
            for (let j = 0; j < 4; j++) {
                const t = .55 + j * .24 + i * .07;
                S.at(t, () => { const p = node.p; K.dart(S, p.x, p.y, c.x, c.y, t, .26, { color: m.tone, width: u * .016, lift: u * .05 * (j % 2 ? 1 : -1) }); });
            }
        });
        if (S.event.protect != null && L.slots[S.event.protect]) {
            const s = L.slots[S.event.protect];
            S.sfx('shield_block', .12, { vol: .45 });
            S.shape('hex', { x: s.x, y: s.y, w: s.h * 1.3, h: s.h * 1.3, color: [.6, .85, 1], alpha: 0, p0: 4, p1: .08, p2: .05, z: 6 }, .1).to({ alpha: .8 }, .12, 'out').wait(.3).to({ alpha: 0 }, .3, 'in').end();
        }
        if (S.event.lucky) {
            S.sfx('cast_a', .5, { vol: .5 });
            S.burst({ t: .5, n: 22, over: .9, x: c.x, y: c.y, ring: R * 1.5, flat: .5, radial: -1, cell: 'star5', color: [.75, 1, .55], color2: [.3, .9, .3], speed: [u * .3, u * .5], life: [.5, .8], size: [u * .012, u * .024], grow: .3, spin: 5 });
        }
        collapse(S, L, m, T);
    });
    // 전직조합. 빛기둥이 세 장을 차례로 내리쳐 금빛으로 벼리고, 세 장이 한 장으로 포개진다.
    F.define('fusion:forge:job', { images: [], impact: FORGE.job, sounds: ['sword_draw', 'hammer_nail', 'air_long', 'whoosh_heavy', 'boom_low', 'metal_slam'] }, S => {
        const L = S.event.layout, m = MODES.job, u = S.U, c = L.core, T = FORGE.job;
        S.sfx('sword_draw', 0, { vol: .55 }); S.sfx('air_long', .3, { vol: .3 });
        S.sfx('whoosh_heavy', T - .42, { vol: .65 }); S.hit('boom_low', T, { vol: .9 }); S.sfx('metal_slam', T, { vol: .75 });
        swell(S, L, m, .5, T, { spin: 1.2, arcs: 0 });
        K.circle(S, L.dais.x, L.dais.y, L.dais.rx * .8, .2, T - .3, { flat: L.dais.ry / L.dais.rx, color: m.hot, color2: m.tone, sides: 4, spin: 1.2, draw: .5, z: -2 });
        lift(S, L, (node, slot, i) => {
            const strike = .5 + i * .34, y = slot.y - slot.h * .1;
            K.beam(S, slot.x, -u * .05, slot.x, y, u * .11, strike, .3, { color: m.hot, color2: m.tone, thick: .8, rush: 3, shoot: .06, z: 6 });
            S.hit('hammer_nail', strike + .06, { vol: .8, rate: 1 - i * .07 });
            K.impact(S, slot.x, y, strike + .06, { power: .5, color: m.tone, core: m.hot, ripple: false, flash: false });
            S.shake(7, .16, strike + .06);
            // 내리친 뒤로는 금빛이 돈다.
            node.at(strike + .06).to({ flash: .9, size: slot.h * .96 }, .05, 'out').to({ flash: .32, size: slot.h * 1.04 }, .3, 'out');
            node.p.tint = [1, 1, 1];
            S.at(strike + .08, () => { node.p.tint = [1, .9, .6]; node.p.glow = .5; });
            K.embers(S, slot.x, slot.y + slot.h * .4, 12, m.tone, strike + .08, { radius: slot.w * .4, speed: .5 });
            // 포개지기: 가운데로 미끄러져 한 장이 된다.
            node.at(T - .52).to({ x: c.x + (i - 1) * slot.w * .12, y: c.y, rot: (i - 1) * .1 }, .2, 'io');
            rush(node, L, T, slot, 0);
        });
        collapse(S, L, m, T, { twist: 0, arcs: 0 });
    });
    // 각성조합. 여섯 보석이 자리에서 떠올라 고리를 이루고, 하나씩 가운데로 빛을 쏜다. 카드는 별가루로 풀려 오른다.
    F.define('fusion:forge:awaken', { images: [], impact: FORGE.awaken, sounds: ['soul_breath', 'lock', 'tick', 'air_long', 'whoosh_heavy', 'thunder_crack', 'boom_low'] }, S => {
        const L = S.event.layout, m = MODES.awaken, u = S.U, c = L.core, T = FORGE.awaken, R = Math.min(L.dais.rx * .7, u * .36);
        S.sfx('soul_breath', 0, { vol: .6 }); S.sfx('air_long', .5, { vol: .35 });
        S.sfx('whoosh_heavy', T - .42, { vol: .7 }); S.hit('thunder_crack', T, { vol: .8 }); S.hit('boom_low', T, { vol: .9 });
        swell(S, L, m, .6, T, { spin: 3, arcs: .5 });
        K.circle(S, L.dais.x, L.dais.y, L.dais.rx * .86, .15, T - .25, { flat: L.dais.ry / L.dais.rx, color: m.hot, color2: m.tone, sides: 6, spin: 1.8, draw: .6, z: -2 });
        L.sockets.forEach((socket, i) => {
            const t = .2 + i * .17, a = -PI / 2 + i * TAU / 6, gx = c.x + Math.cos(a) * R, gy = c.y + Math.sin(a) * R * .46;
            const node = gem(S, socket, null, 0);
            if (node) node.at(t).to({ x: gx, y: gy, size: socket.r * 2.5, glow: .6 }, .34, 'back').at(T - .4).to({ x: c.x, y: c.y, size: socket.r * .5, flash: 1 }, .36, 'in3').to({ alpha: 0 }, .04).end();
            S.sfx(i % 2 ? 'tick' : 'lock', t + .3, { vol: .5, cool: 0 });
            K.glow(S, gx, gy, socket.r * 3, m.hot, t + .3, .3, .6, 6);
            K.beam(S, gx, gy, c.x, c.y, u * .03, t + .36, T - .81 - t, { color: m.hot, color2: m.tone, thick: .5, rush: 4, z: 3.5 });
        });
        lift(S, L, (node, slot, i) => {
            node.p.edge = m.tone;
            node.at(.9 + i * .12).to({ dis: .55, y: slot.y - slot.h * .2 }, T - 1.3 - i * .12, 'in');
            S.burst({ t: 1 + i * .12, n: 26, over: T - 1.5, x: slot.x, y: slot.y, radius: slot.w * .45, cell: 'star', color: m.hot, color2: m.tone, life: [.5, .8], size: [u * .01, u * .02], grow: .3, spin: 4,
                each(P, j, k, rnd) { const d = Math.hypot(c.x - P.x, c.y - P.y), ang = Math.atan2(c.y - P.y, c.x - P.x) + (rnd() - .5) * 1.1, sp = d / P.life; P.vx = Math.cos(ang) * sp; P.vy = Math.sin(ang) * sp; } });
            rush(node, L, T, slot, i % 2 ? .8 : -.8);
        });
        collapse(S, L, m, T, { twist: 1.4 });
    });
    // 광폭조합. 사슬이 세 장을 묶고, 맥박마다 결정이 깨져 붉은 번개가 카드를 친다. 금이 받침을 가르고, 사슬째 한 점으로 끌려 든다.
    F.define('fusion:forge:berserk', { images: [], impact: FORGE.berserk, sounds: ['chain_b', 'chain_a', 'heartbeat', 'land_thud', 'ice_crack', 'growl', 'whoosh_heavy', 'rage_ignite', 'boom_a', 'metal_slam'] }, S => {
        const L = S.event.layout, m = MODES.berserk, u = S.U, c = L.core, d = L.dais, T = FORGE.berserk, beats = [.6, 1.15, 1.7];
        S.sfx('chain_b', 0, { vol: .7 }); S.sfx('growl', T - .9, { vol: .6 });
        S.sfx('whoosh_heavy', T - .42, { vol: .7 }); S.hit('rage_ignite', T, { vol: .8 }); S.hit('boom_a', T, { vol: .9 }); S.sfx('metal_slam', T, { vol: .6 });
        swell(S, L, m, .5, T, { spin: 4, arcs: .9 });
        const crack = S.field('crack', { x: d.x, y: d.y, w: d.rx * 2.1, h: d.ry * 2.1, color: m.tone, color2: [.05, 0, 0], p0: .05, p1: 9, p2: 1, add: .7, seed: S.rnd(3), z: -2 }, .3);
        beats.forEach((t, b) => crack.at(t).to({ p0: .34 + b * .33 }, .12, 'out3'));
        crack.at(T + .1).to({ alpha: 0 }, .5, 'in').end();
        const nodes = lift(S, L, (node, slot, i) => {
            // 사슬: 위쪽 구석에서 날아와 카드에 감긴다.
            const from = [L.W * (i === 0 ? -.02 : i === 2 ? 1.02 : .5 + (S.rnd(i) - .5) * .2), -u * .06];
            const chain = S.trail('chain', { path: s => { const p = node.p; return [lerp(from[0], p.x, s), lerp(from[1], p.y, s) + Math.sin(s * PI) * u * .05]; }, head: 0, tail: 0, width: u * .034, p0: 16, color: [.62, .6, .64], color2: [.16, .14, .16], add: 0, seg: 26, z: 4.5 }, .05 + i * .08);
            chain.to({ head: 1 }, .22, 'out3').at(T - .05).to({ alpha: 0 }, .08).end();
            if (i) S.sfx('chain_a', .12 + i * .08, { vol: .5, cool: 0 });
            node.at(.3).to({ rot: (i - 1) * .05 }, .1);
            rush(node, L, T, slot, (i - 1) * .6);
        });
        beats.forEach((t, b) => {
            S.sfx('heartbeat', t, { vol: .95, cool: 0 }); S.sfx('land_thud', t, { vol: .4, rate: .8, cool: 0 });
            S.shake(8 + b * 5, .2, t);
            S.shape('glow', { x: c.x, y: c.y, w: u * 1.6, h: u * 1.6, color: m.tone, alpha: .22 + b * .06, p0: 1.2, z: 2 }, t).to({ alpha: 0 }, .34, 'out').end();
            nodes.forEach((node, i) => { if (node) node.at(t).to({ size: L.slots[i].h * 1.13, chroma: .012 }, .06, 'out').to({ size: L.slots[i].h * 1.04, chroma: 0 }, .22, 'out'); });
            // 결정이 두 개씩 깨져 번개가 카드를 친다.
            [b * 2, b * 2 + 1].forEach((index, n) => {
                const socket = L.sockets[index], target = L.slots[(index + b) % L.slots.length];
                if (!socket) return;
                const stone = gem(S, socket, null, 0);
                if (stone) stone.at(t).to({ flash: 1, size: socket.r * 2.6 }, .05, 'out').to({ alpha: 0, dis: 1 }, .1).end();
                K.shards(S, socket.x, socket.y, 9, m.tone, t + .03, { speed: .7, color2: m.deep });
                if (target) K.bolt(S, socket.x, socket.y, target.x, target.y - target.h * .1, m.tone, t + .04 + n * .03, { color2: m.deep, width: u * .04, flashes: 2 });
                if (!n) S.sfx('ice_crack', t + .03, { vol: .55, cool: 0 });
            });
        });
        // 깨지지 않고 남은 결정이 없게, 맥박에 들지 못한 자리도 맺음에서 사라진다.
        L.sockets.slice(beats.length * 2).forEach(socket => { const stone = gem(S, socket, null, 0); if (stone) stone.at(T - .3).to({ alpha: 0 }, .2).end(); });
        collapse(S, L, m, T, { twist: .4, arcs: 1 });
    });

    // ================= 결과 장면 =================
    // 결과 카드가 한 점에서 풀려 나와 제자리에 선다. 장면 끝(meta.dur)에 무대가 DOM 카드로 바꾼다.
    function emerge(S, L, m, o) {
        const q = o || {}, r = L.result, c = L.core, t = q.t || 0, dur = q.dur || .55;
        const node = card(S, Object.assign({}, r, { x: c.x, y: c.y }), { size: r.h * .3, alpha: 0, flash: 1, dis: .85, edge: m.tone, glow: .8, z: 6, keep: true }, t);
        if (node) node.to({ alpha: 1 }, .06).with({ x: r.x, y: r.y, size: r.h * 1.06, dis: 0 }, dur, 'out3').with({ flash: 0 }, dur * 1.2, 'out').to({ size: r.h, glow: 0 }, .22, 'io');
        return node;
    }
    const REVEAL = 1.15;
    F.define('fusion:reveal:combine', { images: [], dur: REVEAL, sounds: ['boom_b', 'fire_whoosh', 'holy_big'] }, S => {
        const L = S.event.layout, m = MODES.combine, u = S.U, c = L.core, r = L.result;
        S.sfx('boom_b', 0, { vol: .8 }); S.sfx('fire_whoosh', .02, { vol: .6 }); S.sfx('holy_big', .1, { vol: .5 });
        K.rays(S, r.x, r.y, r.h * 1.15, .02, 1.6, { color: m.hot, color2: m.tone, n: 9, spin: .5, alpha: .8, z: 1 });
        K.ring(S, c.x, c.y, u * .62, m.tone, 0, { th: .1, dur: .6 });
        K.ripple(S, c.x, c.y, 0, { amp: .02, reach: .6, dur: .55 });
        K.sparks(S, c.x, c.y, 40, m.tone, 0, { speed: 1.3 });
        K.embers(S, r.x, r.y + r.h * .3, 26, m.hot, .2, { radius: r.w * .7, speed: .4, cell: 'star' });
        S.flash(m.hot, .14, .4, 0); S.shake(12, .3, 0);
        emerge(S, L, m);
    });
    F.define('fusion:reveal:job', { images: [], dur: REVEAL + .1, sounds: ['metal_slam', 'war_horn', 'fire_whoosh'] }, S => {
        const L = S.event.layout, m = MODES.job, u = S.U, c = L.core, r = L.result, foot = r.y + r.h * .52;
        S.sfx('metal_slam', 0, { vol: .8 }); S.sfx('fire_whoosh', .02, { vol: .5 }); S.sfx('war_horn', .12, { vol: .5 });
        K.rays(S, r.x, r.y, r.h * 1.2, .02, 1.7, { color: m.hot, color2: m.tone, n: 12, spin: .25, sharp: .75, alpha: .85, z: 1 });
        // 좌우의 빛기둥이 솟아 카드를 세운다.
        [-1, 1].forEach(side => K.aura(S, r.x + side * r.w * .78, foot, r.w * .5, r.h * 1.5, .08, 1.5, { color: m.tone, color2: m.deep, speed: 2.6 }));
        K.ring(S, r.x, foot, r.w * 1.6, m.tone, 0, { flat: .3, th: .12, dur: .55, z: -1 });
        K.sparks(S, c.x, c.y, 36, m.tone, 0, { speed: 1.2 });
        K.embers(S, r.x, foot, 30, m.tone, .15, { radius: r.w * .9, flat: .2, speed: .55 });
        S.flash(m.hot, .14, .4, 0); S.shake(14, .3, 0); S.punch(.03, 0, .4, c);
        emerge(S, L, m, { dur: .5 });
    });
    F.define('fusion:reveal:awaken', { images: [], dur: REVEAL + .25, sounds: ['boom_b', 'fire_whoosh', 'holy_big', 'soul_hit'] }, S => {
        const L = S.event.layout, m = MODES.awaken, u = S.U, c = L.core, r = L.result;
        S.sfx('boom_b', 0, { vol: .75 }); S.sfx('soul_hit', .04, { vol: .6 }); S.sfx('fire_whoosh', .1, { vol: .5 }); S.sfx('holy_big', .22, { vol: .55 });
        // 세계의 색이 잠깐 빠졌다가, 카드가 서면 돌아온다.
        S.lens('mono', { x: c.x, y: c.y, p0: 0, p1: .9, p2: 0, p3: .4, color2: m.tone }, 0).to({ p0: 1.5 }, .16, 'out3').wait(.3).to({ p1: 0 }, .5, 'out').end();
        K.aura(S, r.x, L.dais.y, r.w * 2.2, L.H * 1.2, 0, 1.7, { color: m.hot, color2: m.tone, speed: 3, alpha: .7 });
        K.rays(S, r.x, r.y, r.h * 1.25, .1, 1.7, { color: m.hot, color2: m.tone, n: 6, spin: .9, sharp: .4, alpha: .8, z: 1 });
        K.ripple(S, c.x, c.y, .02, { amp: .022, reach: .7, dur: .6 });
        for (let i = 0; i < 6; i++) { const a = -PI / 2 + i * TAU / 6; K.dart(S, c.x, c.y, c.x + Math.cos(a) * u * .6, c.y + Math.sin(a) * u * .6, .02, .4, { color: m.hot, width: u * .02, ease: 'out3' }); }
        S.burst({ t: .1, n: 46, over: .5, x: r.x, y: r.y, radius: r.h * .7, cell: 'star', color: m.hot, color2: m.tone, life: [.6, 1.3], size: [u * .012, u * .03], grow: .1, spin: 3, angle: -PI / 2, spread: 1.4, speed: [u * .03, u * .16] });
        S.flash(m.hot, .15, .45, 0); S.shake(12, .3, 0);
        emerge(S, L, m, { t: .12, dur: .6 });
    });
    F.define('fusion:reveal:berserk', { images: [], dur: REVEAL + .35, sounds: ['rock_break', 'tiger_roar', 'fire_big', 'boom_a'] }, S => {
        const L = S.event.layout, m = MODES.berserk, u = S.U, c = L.core, r = L.result, d = L.dais, foot = r.y + r.h * .52;
        S.sfx('rock_break', 0, { vol: .8 }); S.sfx('boom_a', 0, { vol: .7 }); S.hit('tiger_roar', .5, { vol: .8 }); S.sfx('fire_big', .08, { vol: .5 });
        S.lens('shatter', { x: c.x, y: c.y, p0: 0, p1: 11, p2: .5, p3: 0, color: [.5, 0, 0], color2: m.tone }, 0).to({ p0: .3, p3: 1 }, .5, 'out').end();
        K.crack(S, d.x, d.y, d.rx * 1.2, 0, 1.2, { flat: d.ry / d.rx, color: m.tone, n: 11 });
        // 카드 양옆으로 불기둥이 솟는다.
        [-1, 1].forEach((side, i) => K.fire(S, r.x + side * r.w * .82, foot, r.w * .7, r.h * 1.25, .1 + i * .06, 1.5, { color: m.tone, color2: m.deep, speed: 3.2, rough: .5 }));
        K.rays(S, r.x, r.y, r.h * 1.2, .05, 1.5, { color: m.tone, color2: m.deep, n: 8, spin: 1.4, sharp: .8, alpha: .8, z: 1 });
        for (let i = 0; i < 5; i++) { const a = -PI / 2 + (i - 2) * .62 + (S.rnd(i) - .5) * .3; K.bolt(S, c.x, c.y, c.x + Math.cos(a) * u * .7, c.y + Math.sin(a) * u * .6, m.tone, .02 + i * .04, { color2: m.deep, width: u * .05 }); }
        K.shards(S, c.x, c.y, 24, [.2, .04, .05], 0, { speed: 1.3, color2: m.tone });
        K.sparks(S, c.x, c.y, 44, m.hot, 0, { speed: 1.5 });
        S.flash(m.tone, .14, .4, 0); S.shake(20, .45, 0); S.stop(70, .02); S.punch(.05, 0, .45, c);
        const node = emerge(S, L, m, { t: .1, dur: .5 });
        // 포효에 맞춰 한 번 더 떤다.
        if (node) node.at(.5).to({ chroma: .014, size: r.h * 1.05 }, .06, 'out').to({ chroma: 0, size: r.h }, .3, 'out');
        S.shake(10, .3, .5);
    });
    // 카드조합 실패. 알이 깨지고 같은 등급의 카드가 재 속에서 나온다. event.kept: 보호 카드로 재료 한 장을 지켰다.
    F.define('fusion:fail', { images: [], dur: REVEAL, sounds: ['glass_big', 'land_thud', 'shield_block', 'air_puff'] }, S => {
        const L = S.event.layout, u = S.U, c = L.core, r = L.result, ash = [.5, .52, .58];
        S.sfx('glass_big', 0, { vol: .75 }); S.sfx('land_thud', .05, { vol: .6 }); S.sfx('air_puff', .3, { vol: .4 });
        S.lens('shatter', { x: c.x, y: c.y, p0: 0, p1: 14, p2: .3, p3: 0, color: [.26, 0, 0], color2: ash }, 0).to({ p0: .22, p3: 1 }, .45, 'out').end();
        K.shards(S, c.x, c.y, 26, [.75, .82, .9], 0, { speed: 1.1, color2: ash });
        K.smoke(S, c.x, c.y, u * .3, .02, 1, { color: ash, dense: .6 });
        K.dust(S, c.x, c.y, 14, ash, .02, { radius: u * .08, alpha: .5 });
        S.shake(9, .25, 0);
        if (S.event.kept) {
            S.sfx('shield_block', .3, { vol: .7 });
            S.shape('hex', { x: c.x, y: c.y, w: u * .5, h: u * .5, color: [.6, .85, 1], alpha: 0, p0: 4, p1: .08, p2: .06, z: 7 }, .3).to({ alpha: .85 }, .1, 'out').wait(.25).to({ alpha: 0, w: u * .62, h: u * .62 }, .35, 'in').end();
        }
        // 재빛으로 나와 제 빛을 되찾는다.
        const node = card(S, Object.assign({}, r, { x: c.x, y: c.y }), { size: r.h * .5, alpha: 0, dis: .7, edge: ash, z: 6, keep: true }, .18);
        if (node) node.to({ alpha: 1 }, .1).with({ x: r.x, y: r.y, size: r.h, dis: 0 }, .55, 'out').tick((p, age) => { const k = clamp((age - .45) / .4); p.tint = [lerp(.6, 1, k), lerp(.62, 1, k), lerp(.68, 1, k)]; });
    });

    F.fusion = {
        MODES, ambient,
        forge: mode => 'fusion:forge:' + mode,
        reveal: mode => 'fusion:reveal:' + mode,
        scenes: ['fusion:place', 'fusion:lift', 'fusion:deal', 'fusion:assist', 'fusion:seat', 'fusion:craft', 'fusion:fail']
            .concat(Object.keys(MODES).flatMap(mode => ['fusion:forge:' + mode, 'fusion:reveal:' + mode]))
    };
})(typeof globalThis != 'undefined' ? globalThis : this);
