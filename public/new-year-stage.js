import { createSea } from './new-year-sea.js';
import { loadSprite, drawActor, drawChair } from './new-year-actors.js';
import { advanceWalk } from './new-year-walk.mjs';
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
    let frame, previous = 0, slow = 0, target, slide;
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
        $('pier').style.transform = 'translateX(' + -camera + 'px)';
        chairButtons.forEach((button, i) => {
            button.style.cssText = 'width:' + chairSize + 'px;height:' + chairSize +
                'px;left:' + projectX(seats[i]) + 'px;top:' + projectY(seatY) + 'px';
        });
    }

    function update(data) {
        function join(state) {
            let sprite;
            for (const other of players.values()) {
                if (state.image === other.image && state.walk === other.walk) {
                    sprite = other.sprite;
                    break;
                }
            }
            sprite ??= loadSprite(state.image, state.walk);
            players.set(state.id, { ...state, sprite, px: state.x, py: state.y });
        }
        if (data.lantern) sky.release(data.lantern);
        if (!data.players && !data.move && !data.join && !data.leave) return;
        if (data.players) {
            players.clear();
            data.players.forEach(join);
            me = players.get(data.me);
            seats = data.seats; seatY = data.seatY;
            chairButtons = seats.map((x, i) => {
                const button = document.createElement('button');
                button.setAttribute('aria-label', (i + 1) + '번 의자에 앉기');
                button.onclick = () => sit(i);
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
            if (actor) Object.assign(actor, data.move);
            if (previousSeat === data.move.seat) return;
        }
        if (!me) return;
        $('online').textContent = players.size;
        seatFor = seats.map(() => null);
        players.forEach(p => { if (p.seat != null) seatFor[p.seat] = p; });
        chairButtons.forEach((button, i) => {
            button.disabled = !!seatFor[i];
            button.style.pointerEvents = seatFor[i] ? 'none' : '';
        });
        $('sit').lastElementChild.textContent = me.seat != null ? '일어나기' : '앉기';
        $('sit').disabled = me.seat == null && seatFor.every(Boolean);
    }

    function sit(index) {
        if (!me) return;
        if (index == null && me.seat != null) return action({ action: 'stop' });
        if (index == null) {
            let nearest = Infinity;
            seats.forEach((x, i) => {
                const distance = Math.abs(x - me.px);
                if (!seatFor[i] && distance < nearest) { nearest = distance; index = i; }
            });
        }
        if (index != null) action({ action: 'sit', seat: index });
    }

    function steer(dx, dy) {
        slide = null;
        if (!me) return;
        if (!dx && !dy) return action({ action: 'stop' });
        const edgeX = dx ? (dx > 0 ? 1140 : 60) : me.px;
        const edgeY = dy ? (dy > 0 ? 165 : 15) : me.py;
        const rangeX = Math.abs(edgeX - me.px), rangeY = Math.abs(edgeY - me.py);
        const range = Math.min(rangeX, rangeY);
        const edge = { action: 'move', x: edgeX, y: edgeY };
        if (range < 1) return action(edge);
        // 대각선으로 걷다가 한쪽 경계에 닿으면 나머지 방향으로 계속 걷는다.
        const corner = { action: 'move', x: me.px + dx * range, y: me.py + dy * range };
        slide = { corner, edge };
        action(corner);
    }
    $('world').onpointerdown = e => {
        if (!me || e.button !== 0 || e.target.closest('button')) return;
        if (document.activeElement.tagName === 'INPUT') return document.activeElement.blur();
        const x = clamp((e.clientX + camera) / scale, 60, 1140);
        const y = clamp((e.clientY / h - .671) / .00131, 15, 165);
        target = { x, y, at: performance.now() };
        action({ action: 'move', x, y });
    };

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

        const actors = [];
        for (const p of players.values()) {
            advanceWalk(p, stamp, scale, h * .00131, heightAt(p.py));
            if (!p.sitting) actors.push(p);
        }
        if (slide && stamp >= me.until && Math.hypot(me.px - slide.corner.x, me.py - slide.corner.y) < 1) {
            action(slide.edge);
            slide = null;
        }
        const nextCamera = clamp(me.px * scale - w / 2, 0, scale * 1200 - w);
        if (camera !== nextCamera) { camera = nextCamera; layout(); }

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
            const p = seatFor[i]?.sitting ? seatFor[i] : null;
            shadow(x, y - 3, height * .34);
            ctx.save(); ctx.translate(x, y);
            const settling = p && !reduced ? clamp(1 - (stamp - p.until) / 230, 0, 1) ** 2 : 0;
            drawChair(ctx, height, p, reduced ? 0 : time, settling);
            ctx.restore();
            if (p) labels.push([p, x, y - height * .8 - 19]);
        });
        for (const p of actors) if (p.py >= seatY) drawStanding(p);
        bubbles.length = 0;
        for (const entry of labels) if (entry[0] !== me) label(...entry, time);
        const own = labels.find(entry => entry[0] === me);
        if (own) label(...own, time);
    }
    resize();
    addEventListener('resize', resize);
    frame = requestAnimationFrame(draw);
    return { update, talk, sit, steer, celebrate: sky.celebrate, close() { cancelAnimationFrame(frame); } };
}
