// 의자 뒷줄은 바다로 이어진다. 모두 같은 줄에 놓여 있어 앞쪽 두 모서리만 거치면 된다.
export const seats = [195, 365, 835, 1005];
export const seatY = 42;
const half = 72, front = seatY + 32;
const speed = .155; // 부두 좌표 단위/ms

export function position(p, now) {
    if (now >= p.until) return { x: p.toX, y: p.toY };
    let { x, y, at } = p;
    for (const turn of p.turns || []) {
        if (now < turn.at) return between(x, y, turn.x, turn.y, (now - at) / (turn.at - at));
        ({ x, y, at } = turn);
    }
    return between(x, y, p.toX, p.toY, (now - at) / (p.until - at));
}

function between(x, y, tx, ty, t) {
    return { x: x + (tx - x) * Math.max(0, t), y: y + (ty - y) * Math.max(0, t) };
}

// 서버와 입력 직후의 내 화면에서 같은 경로를 계산한다. 착석할 때도 의자 앞까지만 걷는다.
export function route(p, input, now) {
    const { x, y } = position(p, now);
    const seat = input.action === 'sit' ? input.seat : null;
    let toX = x, toY = y;
    if (seat != null) {
        toX = seats[seat];
        toY = front;
    } else if (input.action === 'move') {
        toX = Math.max(60, Math.min(1140, input.x));
        toY = Math.max(15, Math.min(165, input.y));
        if (toY < front && seats.some(cx => Math.abs(cx - toX) < half)) toY = front;
    } else if (p.seat != null && now >= p.until) {
        toY = front + 33;
    }

    const turns = [];
    let lastX = x, lastY = y, until = now;
    function corner(cx) {
        until += Math.hypot(cx - lastX, front - lastY) / speed;
        turns.push({ x: cx, y: front, at: until });
        lastX = cx;
        lastY = front;
    }
    const dx = toX - x;
    if (dx && (y < front || toY < front)) {
        const across = seats.filter(cx => cx - half < Math.max(x, toX) && cx + half > Math.min(x, toX));
        if (across.length) {
            const near = dx > 0 ? across[0] - half : across.at(-1) + half;
            const far = dx > 0 ? across.at(-1) + half : across[0] - half;
            const depth = cx => y + (toY - y) * (cx - x) / dx;
            if (y < front && depth(near) < front) corner(near);
            if (toY < front && depth(far) < front) corner(far);
        }
    }
    until += Math.hypot(toX - lastX, toY - lastY) / speed;
    return { x, y, toX, toY, turns, at: now, until, facing: Math.abs(dx) > 1 ? Math.sign(dx) : p.facing, seat };
}

// 전신 원화 8장 사이마다 중간 동작 3장을 미리 보간했다. 한 걸음은 16장이다.
const frames = 32;
export function advanceWalk(p, stamp, sx, sy, height) {
    const { x, y } = position(p, stamp);
    const dx = (x - p.px) * sx, dy = (y - p.py) * sy;
    p.px = x;
    p.py = y;
    p.sitting = p.seat != null && stamp >= p.until;
    if (stamp >= p.until) {
        p.step = null;
        return;
    }

    // 방향을 틀 때는 디디던 발부터 이어 걷는다.
    if (p.step == null) {
        p.phase = frames / 4;
        p.remainderX = p.remainderY = 0;
    }
    p.heading = p.facing;
    // 세로 화면에서 깊이 방향의 원근 투영이 가로보다 크게 늘어나는 것을 보정한다.
    const travel = Math.hypot(dx, dy * Math.min(1, sx / sy));
    // 넓은 가로 화면에서 작아진 인물의 보폭을 기준으로 재생 속도가 치솟지 않게 한다.
    const span = Math.max(height * .816, sx * 160) / frames;
    p.phase = (p.phase + travel / span) % frames;
    const frame = Math.round(p.phase);
    p.step = frame % frames;
    if (travel > 0) {
        const remainder = (p.phase - frame) * span / travel;
        p.remainderX = dx * remainder;
        p.remainderY = dy * remainder;
    }
}
