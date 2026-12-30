// 의자 양옆과 앞발을 캐릭터 발 폭만큼 넓히고 앞쪽 두 모서리는 깎는다.
// 등받이 쪽은 부두 끝이다. 좌표는 화면 크기와 무관하며 서버와 공유한다.
export const seats = [195, 365, 835, 1005];
export const seatY = 42;
const half = 64, front = seatY + 18, bevel = 16;
const speed = .155; // 부두 좌표 단위/ms

// 이동 선분이 의자의 다섯 면 안에 들어가는 최초 시점. 경계에 스치거나
// 바깥으로 걸어 나가는 경우는 통과시킨다. 접촉 후 남은 이동량은 버린다.
function contact(x, y, dx, dy, cx) {
    let enter = 0, leave = 1;
    function plane(distance, velocity) {
        if (Math.abs(velocity) < 1e-8) return distance > 1e-8;
        if (velocity < 0) enter = Math.max(enter, distance / velocity);
        else leave = Math.min(leave, distance / velocity);
        return enter < leave - 1e-8;
    }
    const left = x - cx + half, right = cx + half - x, bottom = front - y;
    if (plane(left, -dx) && plane(right, dx) && plane(bottom, dy) &&
        plane(left + bottom - bevel, dy - dx) && plane(right + bottom - bevel, dy + dx)) {
        return enter;
    }
    return 1;
}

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

// 직접 이동은 직선으로만 진행한다. 의자를 지정해 앉을 때만 앞쪽으로 돌아간다.
export function route(p, input, now) {
    const { x, y } = position(p, now);
    const seat = input.action === 'sit' ? input.seat : null;
    let toX = x, toY = y, until = now;
    const turns = [];
    function corner(cx, cy) {
        until += Math.hypot(cx - toX, cy - toY) / speed;
        turns.push({ x: cx, y: cy, at: until });
        toX = cx;
        toY = cy;
    }
    if (seat != null) {
        const direction = Math.sign(seats[seat] - x);
        if (y < front) {
            const next = seats.filter(cx => (cx - x) * direction > 0);
            const first = direction > 0 ? next[0] : next.at(-1);
            const side = first - direction * half;
            if (y < front - bevel) corner(side, front - bevel);
            corner(side + direction * bevel, front);
        }
        until += Math.hypot(seats[seat] - toX, front - toY) / speed;
        toX = seats[seat];
        toY = front;
    } else if (input.action === 'move') {
        const dx = Math.max(60, Math.min(1140, input.x)) - x;
        const dy = Math.max(15, Math.min(165, input.y)) - y;
        const t = Math.min(...seats.map(cx => contact(x, y, dx, dy, cx)));
        toX += dx * t;
        toY += dy * t;
        until += Math.hypot(dx, dy) * t / speed;
    } else if (p.seat != null && now >= p.until) {
        toY = front + 33;
        until += (toY - y) / speed;
    }
    return { x, y, toX, toY, turns, at: now, until, facing: Math.abs(toX - x) > 1 ? Math.sign(toX - x) : p.facing, seat };
}

// 한 주기에 200픽셀 전진하고, 양쪽 발은 16프레임 간격으로 착지한다.
const frames = 32;
export function advanceWalk(p, stamp, sx, sy, height, follow = false) {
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
    const span = Math.max(height * 200 / 238, sx * 160) / frames;
    p.phase = (p.phase + travel / span) % frames;
    const frame = Math.round(p.phase);
    p.step = frame % frames;
    // 카메라가 내 위치를 따라갈 때는 내 몸을 프레임 격자에 맞추면 화면에서 좌우로 떨린다.
    if (follow) {
        p.remainderX = p.remainderY = 0;
    } else if (travel > 0) {
        const remainder = (p.phase - frame) * span / travel;
        p.remainderX = dx * remainder;
        p.remainderY = dy * remainder;
    }
}
