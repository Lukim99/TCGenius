// 전신 원화 8장 사이마다 중간 동작 3장을 미리 보간했다. 한 걸음은 16장이다.
const frames = 32;
export function advanceWalk(p, stamp, sx, sy, height) {
    const t = p.until > p.at ? Math.max(0, Math.min(1, (stamp - p.at) / (p.until - p.at))) : 1;
    const x = p.x + (p.toX - p.x) * t, y = p.y + (p.toY - p.y) * t;
    const dx = (x - p.px) * sx, dy = (y - p.py) * sy;
    p.px = x;
    p.py = y;
    p.sitting = p.seat != null && t === 1;
    if (t === 1) {
        p.step = null;
        return;
    }

    if (p.step == null || p.heading !== p.facing) {
        p.phase = frames / 4;
        p.heading = p.facing;
        p.remainderX = p.remainderY = 0;
    }
    // 세로 화면에서 깊이 방향의 원근 투영이 가로보다 크게 늘어나는 것을 보정한다.
    const travel = Math.hypot(dx, dy * Math.min(1, sx / sy));
    const span = height * .816 / frames;
    p.phase = (p.phase + travel / span) % frames;
    const frame = Math.round(p.phase);
    p.step = frame % frames;
    if (travel > 0) {
        const remainder = (p.phase - frame) * span / travel;
        p.remainderX = dx * remainder;
        p.remainderY = dy * remainder;
    }
}
