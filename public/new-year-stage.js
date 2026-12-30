import { createSea } from './new-year-sea.js';
import { loadSprite, drawActor, drawChair } from './new-year-actors.js';
import { advanceWalk, route } from './new-year-walk.mjs';
import { createSky } from './new-year-sky.js';

const $ = id => document.getElementById(id);
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

export function createStage(now, midnight, action) {
    const canvas = $('stage'), ctx = canvas.getContext('2d');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const sea = createSea($('sky'), $('water'), midnight, reduced);
    const sky = createSky(reduced);
    const players = new Map();
    let me, seats = [], seatY, chairButtons = [], seatFor;
    let w, h, scale, camera = 0, size, dpr;
    // 접속할 때 움직임의 기준 시각을 잡는다. 이후 시계 동기화로 걷던 길을 되감지 않는다.
    let motionOrigin;
    const motionNow = () => motionOrigin + performance.now();
    const reach = 52;
    let frame, previous = 0, slow = 0, target, slide;
    let heading, touch, ignoreClick = false;
    const projectX = x => x * scale - camera;
    const projectY = y => h * (.671 + y * .00131);
    const heightAt = y => size * (.88 + y * .0016);

    function resize() {
        w = canvas.clientWidth; h = canvas.clientHeight;
        dpr = Math.min(devicePixelRatio, 2, Math.sqrt(2400000 / (w * h)));
        canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const width = Math.max(w, Math.min(h * 1.22, w * 1.78));
        scale = width / 1200;
        size = Math.min(h * .246, width * .217);
        $('pier').style.width = width + 'px';
        $('pier').style.height = h * .5 + 'px';
        sea.resize(w, h);
        layout();
    }

    function layout() {
        const chairSize = heightAt(seatY) * .59;
        chairButtons.forEach((button, i) => {
            button.style.cssText = 'width:' + chairSize + 'px;height:' + chairSize +
                'px;left:' + seats[i] * scale + 'px;top:' + projectY(seatY) + 'px';
        });
    }

    function predict(input) {
        if (!me) return;
        const path = route(me, input, motionNow());
        // 서버가 자리를 확정하기 전에는 의자 앞까지만 접근한다.
        Object.assign(me, path, { seat: null });
        if (input.action === 'sit') me.sprite.prepareSeat();
    }

    function cancelPrediction() {
        if (me) Object.assign(me, route(me, { action: 'stop' }, motionNow()));
    }

    function update(data, confirmed = false) {
        function join(state) {
            let sprite;
            for (const other of players.values()) {
                if (state.image === other.image && state.walk === other.walk) {
                    sprite = other.sprite;
                    break;
                }
            }
            sprite ??= loadSprite(state.image, state.walk, state.seated);
            if (state.seat != null) sprite.prepareSeat();
            players.set(state.id, { ...state, sprite, px: state.x, py: state.y });
        }
        if (data.lantern) sky.release(data.lantern);
        if (!data.players && !data.move && !data.join && !data.leave) return;
        if (data.players) {
            motionOrigin = now() - performance.now();
            players.clear();
            heading = slide = touch = null;
            data.players.forEach(join);
            me = players.get(data.me);
            seats = data.seats; seatY = data.seatY;
            chairButtons = seats.map((x, i) => {
                const button = document.createElement('button');
                button.setAttribute('aria-label', (i + 1) + '번 의자에 앉기');
                button.onclick = e => { if (!ignoreClick || !e.detail) sit(i); };
                return button;
            });
            $('chairs').replaceChildren(...chairButtons);
            layout();
        }
        if (data.join) join(data.join);
        if (data.leave) players.delete(data.leave);
        if (data.move) {
            const actor = players.get(data.move.id);
            const previousSeat = actor?.seat;
            if (!actor) return;
            // 목적지가 같으면 이미 재생 중인 내 걸음을 네트워크 지연만큼 되감지 않는다.
            if (confirmed && Math.hypot(me.toX - data.move.toX, me.toY - data.move.toY) < .001) {
                me.seat = data.move.seat;
            } else {
                Object.assign(actor, data.move);
            }
            if (actor.seat != null) actor.sprite.prepareSeat();
            if (previousSeat === actor.seat && actor !== me) return;
        }
        if (!me) return;
        $('online').textContent = players.size;
        seatFor = seats.map(() => null);
        players.forEach(p => { if (p.seat != null) seatFor[p.seat] = p; });
        chairButtons.forEach((button, i) => { button.disabled = !!seatFor[i]; });
        $('sit').lastElementChild.textContent = me.seat != null ? '일어나기' : '앉기';
        $('sit').disabled = me.seat == null && seatFor.every(Boolean);
    }

    // 새 목적지나 의자를 고르면 누르고 있던 방향은 놓은 것으로 본다.
    function go(body) {
        heading = slide = touch = null;
        action(body);
    }

    function sit(index) {
        if (!me) return;
        if (index == null && me.seat != null) return go({ action: 'stop' });
        if (index == null) {
            let nearest = Infinity;
            seats.forEach((x, i) => {
                const distance = Math.abs(x - me.px);
                if (!seatFor[i] && distance < nearest) { nearest = distance; index = i; }
            });
        }
        if (index != null) go({ action: 'sit', seat: index });
    }

    // 화면에서 가리킨 방향으로 경계까지 걷는다. 방향이 바뀔 때만 요청한다.
    function walk(dx, dy) {
        if (!me) return;
        const length = Math.hypot(dx, dy) || 1;
        dx /= length; dy /= length;
        if (heading && heading.dx === dx && heading.dy === dy) return;
        slide = null;
        heading = dx || dy ? { dx, dy } : null;
        if (!heading) return action({ action: 'stop' });
        const edgeX = dx ? (dx > 0 ? 1140 : 60) : me.px;
        const edgeY = dy ? (dy > 0 ? 165 : 15) : me.py;
        const vx = dx / scale, vy = dy / (h * .00131);
        const timeX = dx ? (edgeX - me.px) / vx : Infinity;
        const timeY = dy ? (edgeY - me.py) / vy : Infinity;
        const time = Math.max(0, Math.min(timeX, timeY));
        const corner = { action: 'move', x: me.px + vx * time, y: me.py + vy * time };
        // 비스듬히 경계에 닿으면 나머지 방향으로 계속 걷고, 경계를 거의 정면으로 향하면 멈춘다.
        if (Math.abs(timeX < timeY ? dy : dx) > .38) {
            const edge = { action: 'move', x: edgeX, y: edgeY };
            if (time * Math.hypot(vx, vy) < 1) return action(edge);
            slide = { corner, edge };
        }
        action(corner);
    }

    // 키를 떼는 것은 키로 걷고 있을 때만 이동에 영향을 준다.
    function steer(dx, dy, pressed) {
        if (pressed) touch = null;
        else if (!heading || touch?.dragging) return;
        walk(dx, dy);
    }

    function release() {
        const held = !!(heading || touch);
        touch = null;
        if (heading) walk(0, 0);
        return held;
    }

    function tap(e) {
        const x = clamp((e.clientX + camera) / scale, 60, 1140);
        const y = clamp((e.clientY / h - .671) / .00131, 15, 165);
        target = { x, y, at: performance.now() };
        go({ action: 'move', x, y });
    }

    function lift() {
        const dragging = touch.dragging;
        touch = null;
        if (dragging && heading) walk(0, 0);
    }

    const world = $('world');
    world.onpointerdown = e => {
        if (touch || !e.isPrimary) return;
        // 채팅을 닫은 누르기는 이동이나 앉기로 이어지지 않는다.
        ignoreClick = e.defaultPrevented;
        if (ignoreClick || !me || e.button !== 0) return;
        const mouse = e.pointerType === 'mouse';
        if (mouse && e.target.closest('button')) return;
        if (document.activeElement.tagName === 'INPUT') {
            ignoreClick = true;
            return document.activeElement.blur();
        }
        if (mouse) return tap(e);
        touch = { id: e.pointerId, x: e.clientX, y: e.clientY };
    };
    world.onpointermove = e => {
        if (e.pointerId !== touch?.id) return;
        const dx = e.clientX - touch.x, dy = e.clientY - touch.y;
        const distance = Math.hypot(dx, dy);
        if (distance < 10 && !touch.dragging) return;
        if (!touch.dragging) {
            touch.dragging = ignoreClick = true;
            world.setPointerCapture(e.pointerId);
        }
        touch.toX = e.clientX; touch.toY = e.clientY;
        // 중심이 손가락을 따라와 어디서든 짧게 되돌려도 바로 방향이 바뀐다.
        if (distance > reach) {
            touch.x = e.clientX - dx / distance * reach;
            touch.y = e.clientY - dy / distance * reach;
        }
        if (distance < 10) {
            if (heading) walk(0, 0);
            return;
        }
        const x = dx / distance, y = dy / distance;
        // 약 9도 안의 손떨림은 무시하고, 가로세로에 가까우면 곧게 걷는다.
        if (heading && heading.dx * x + heading.dy * y > .987) return;
        walk(Math.abs(x) < .16 ? 0 : x, Math.abs(y) < .16 ? 0 : y);
    };
    world.onpointerup = e => {
        if (e.pointerId !== touch?.id) return;
        // 의자를 누른 경우는 이어지는 click이 처리한다.
        if (touch.dragging || e.target.closest('button')) lift();
        else tap(e);
    };
    world.onpointercancel = e => { if (e.pointerId === touch?.id) lift(); };
    // 의자에서 시작한 드래그를 넘겨받을 때 의자가 보내는 이벤트는 제외한다.
    world.onlostpointercapture = e => { if (e.target === world && e.pointerId === touch?.id) lift(); };

    function drawCompass() {
        ctx.save();
        ctx.translate(touch.x, touch.y);
        ctx.globalAlpha = .72;
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = ctx.fillStyle = '#ffe9bd';
        ctx.beginPath(); ctx.arc(0, 0, reach, 0, 2 * Math.PI);
        ctx.save(); ctx.fillStyle = '#08132947'; ctx.fill(); ctx.restore();
        ctx.stroke();
        ctx.beginPath();
        for (const [x, y] of [[reach, 0], [0, reach], [-reach, 0], [0, -reach]]) {
            ctx.moveTo(x - 4, y); ctx.lineTo(x, y - 4); ctx.lineTo(x + 4, y); ctx.lineTo(x, y + 4); ctx.closePath();
        }
        ctx.fill();
        if (!heading) { ctx.restore(); return; }
        ctx.save();
        ctx.rotate(Math.atan2(heading.dy, heading.dx));
        ctx.beginPath();
        ctx.moveTo(reach - 9, 0); ctx.lineTo(0, -5); ctx.lineTo(-13, 0); ctx.lineTo(0, 5);
        ctx.fill();
        ctx.restore();
        ctx.beginPath(); ctx.arc(touch.toX - touch.x, touch.toY - touch.y, 13, 0, 2 * Math.PI);
        ctx.fillStyle = '#fff9e93d'; ctx.fill(); ctx.stroke();
        ctx.restore();
    }

    function talk(chat) {
        const p = players.get(chat.id);
        if (p) {
            p.message = chat.text;
            p.messageUntil = performance.now() + 5500;
        }
        return p;
    }

    function shadow(x, y, radius) {
        ctx.save(); ctx.translate(x, y); ctx.scale(radius, radius * .23);
        const fade = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        fade.addColorStop(0, '#100c1bd1'); fade.addColorStop(1, '#120f2100');
        ctx.fillStyle = fade; ctx.fillRect(-1, -1, 2, 2); ctx.restore();
    }

    const bubbles = [];
    function label(p, x, y, time) {
        if (x < 0 || x > w) return;
        ctx.save();
        ctx.font = 'bold ' + clamp(size * .082, 12, 17) + 'px "NEXON Warhaven",sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const own = p === me;
        const half = ctx.measureText(p.name).width/2 + 18;
        x = clamp(x, half, w-half);
        const ink = ctx.createLinearGradient(x-half,0,x+half,0);
        ink.addColorStop(0,'#08132900'); ink.addColorStop(.22,'#081329da');
        ink.addColorStop(.78,'#081329da'); ink.addColorStop(1,'#08132900');
        ctx.fillStyle = ink;
        ctx.fillRect(x-half, y-12, half*2, 24);
        ctx.fillStyle = own ? '#ffe3a3' : '#fcfbff';
        window.NicknameColors.draw(ctx, p.name, () => ctx.fillText(p.name, x, y));
        if (own) {
            ctx.strokeStyle = '#ffda89';
            ctx.beginPath();
            ctx.moveTo(x-half+5, y+8); ctx.quadraticCurveTo(x-half*.52,y+12,x-5,y+11);
            ctx.moveTo(x+half-5, y+8); ctx.quadraticCurveTo(x+half*.52,y+12,x+5,y+11);
            ctx.stroke();
            ctx.beginPath(); ctx.moveTo(x-4,y+11); ctx.lineTo(x,y+9); ctx.lineTo(x+4,y+11);
            ctx.lineTo(x,y+16); ctx.fill();
        }
        if (time < p.messageUntil) {
            ctx.font = '15px "NEXON Warhaven",sans-serif';
            const lines = [''];
            for (const ch of p.message) {
                if (ctx.measureText(lines.at(-1) + ch).width > Math.min(w - 58, 230)) lines.push('');
                lines[lines.length - 1] += ch;
            }
            const boxW = Math.max(...lines.map(line => ctx.measureText(line).width)) + 26;
            const boxH = lines.length * 19 + 14;
            const left = clamp(x - boxW / 2, 5, w - boxW - 5);
            let bottom = y - 21;
            for (const box of bubbles) {
                if (left < box.right && box.left < left + boxW && box.top < bottom && bottom - boxH < box.bottom) {
                    bottom = box.top - 8;
                }
            }
            if (bottom < boxH + 6) { ctx.restore(); return; }
            bubbles.push({ left, right: left + boxW, top: bottom - boxH, bottom });
            ctx.fillStyle = '#fffbecf7';
            ctx.beginPath(); ctx.roundRect(left, bottom - boxH, boxW, boxH, 11); ctx.fill();
            ctx.beginPath(); ctx.moveTo(x - 5, bottom - 1); ctx.lineTo(x + 5, bottom - 1); ctx.lineTo(x, bottom + 5); ctx.fill();
            ctx.fillStyle = '#151d37';
            lines.forEach((line, i) => ctx.fillText(line, left + boxW / 2, bottom - boxH + 17 + i * 19));
        }
        ctx.restore();
    }

    function draw(time) {
        frame = requestAnimationFrame(draw);
        const elapsed = time - previous;
        if (document.hidden || elapsed < (reduced || navigator.hardwareConcurrency <= 4 ? 32 : 15)) return;
        previous = time;
        if (elapsed > 45 && elapsed < 300 && !reduced) {
            if (++slow > 25) { sea.lowerQuality(); slow = 0; }
        } else slow = Math.max(0, slow - 1);
        const stamp = now();
        ctx.clearRect(0, 0, w, h);
        sea.draw(stamp, time);
        sky.draw(ctx, time, w, h, stamp, projectX);
        if (!me) return;

        const movementTime = motionNow();
        const actors = [];
        for (const p of players.values()) {
            advanceWalk(p, movementTime, scale, h * .00131, heightAt(p.py), p === me && scale * 1200 > w + .01);
            if (!p.sitting || !p.sprite.seated?.naturalWidth) actors.push(p);
        }
        if (slide && movementTime >= me.until) {
            const { corner, edge } = slide;
            slide = null;
            // 의자에 막혀 부두 경계에 도달하지 못한 경우 옆으로 밀지 않는다.
            if (Math.hypot(me.toX - corner.x, me.toY - corner.y) < .001) action(edge);
        }
        const nextCamera = clamp(me.px * scale - w / 2, 0, scale * 1200 - w);
        if (camera !== nextCamera) {
            camera = nextCamera;
            $('pier').style.transform = $('chairs').style.transform = 'translateX(' + -camera + 'px)';
        }

        if (target && time - target.at < 500 && !reduced) {
            const t = (time - target.at) / 500;
            ctx.strokeStyle = 'rgba(255,241,185,' + (1 - t) + ')'; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.ellipse(projectX(target.x), projectY(target.y), 12 + t * 22, 5 + t * 9, 0, 0, 2 * Math.PI); ctx.stroke();
            ctx.lineWidth = 1;
        }
        const labels = [];
        function drawStanding(p) {
            const x = projectX(p.px), y = projectY(p.py), height = heightAt(p.py);
            if (x < -height || x > w + height) return;
            shadow(x, y, height * (p.step == null ? .39 : .31));
            ctx.save(); ctx.translate(x, y);
            drawActor(ctx, p, height, time, reduced);
            ctx.restore();
            labels.push([p, x, y - height - 21]);
        }
        actors.sort((a, b) => a.py - b.py);
        for (const p of actors) if (p.py < seatY) drawStanding(p);
        seats.forEach((sx, i) => {
            const x = projectX(sx), y = projectY(seatY), height = heightAt(seatY);
            const occupant = seatFor[i];
            const p = occupant?.sitting && occupant.sprite.seated?.naturalWidth ? occupant : null;
            shadow(x, y - 3, height * .34);
            ctx.save(); ctx.translate(x, y);
            const settling = p && !reduced ? clamp(1 - (movementTime - p.until) / 230, 0, 1) ** 2 : 0;
            drawChair(ctx, height, p, reduced ? 0 : time, settling);
            ctx.restore();
            if (p) labels.push([p, x, y - height * .89 - 19]);
        });
        for (const p of actors) if (p.py >= seatY) drawStanding(p);
        bubbles.length = 0;
        for (const entry of labels) if (entry[0] !== me) label(...entry, time);
        const own = labels.find(entry => entry[0] === me);
        if (own) label(...own, time);
        if (touch?.dragging) drawCompass();
    }
    resize();
    addEventListener('resize', resize);
    frame = requestAnimationFrame(draw);
    return { update, predict, cancelPrediction, talk, sit, steer, release, celebrate: sky.celebrate, close() { cancelAnimationFrame(frame); } };
}
