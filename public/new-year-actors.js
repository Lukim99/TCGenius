const frames = [
    ['글렌첵', '딜러장', '마쉐비', '뭔마', '빵귤', '안성재'],
    ['에휴에요', '오버라이드', '워뇨띠', '이익태', '일레이나', '일리온'],
    ['제우스', '진필규', '켄시', '키노', '타이란트', '흠시원']
];
const cuts = [[0, 334, 600, 869, 1200, 1461, 1766], [0, 323, 595, 880, 1192, 1475, 1766], [0, 295, 604, 883, 1180, 1487, 1766]];
const backs = new Map();
frames.forEach((row, i) => row.forEach((name, j) => {
    backs.set(name, [cuts[i][j] + 2, [0, 296, 596][i], cuts[i][j + 1] - cuts[i][j] - 4, [292, 293, 290][i]]);
}));
const seated = new Image(), chair = new Image();
seated.src = '/static/assets/new-year/seated.webp';
chair.src = '/static/assets/new-year/chair.webp';
const sprites = new Map();

// 캐릭터별 4×2 보행 원화. 좌우 한 주기는 키의 약 82%를 전진한다.
const walks = new Map();
export function loadSprite(url, character) {
    if (sprites.has(url)) return sprites.get(url);
    if (backs.has(character) && !walks.has(character)) {
        const walk = new Image();
        walk.src = '/static/assets/new-year/walk/' + encodeURIComponent(character) + '.webp';
        walks.set(character, walk);
    }
    const sprite = { walk: walks.get(character) };
    sprites.set(url, sprite);
    const image = new Image();
    image.onload = () => {
        const bitmap = document.createElement('canvas');
        bitmap.width = Math.round(384 * image.width / image.height);
        bitmap.height = 384;
        const g = bitmap.getContext('2d');
        g.drawImage(image, 0, 0, bitmap.width, bitmap.height);
        const alpha = g.getImageData(0, 0, bitmap.width, bitmap.height).data;
        let top = 384, foot = 0;
        for (let i = 3; i < alpha.length; i += 4) {
            if (alpha[i] < 110) continue;
            const y = Math.floor(i / 4 / bitmap.width);
            if (y < top) top = y;
            foot = y;
        }
        Object.assign(sprite, { bitmap, top, height: foot + 1 - top });
    };
    image.src = url;
    return sprite;
}

export function drawActor(ctx, p, size, time, reduced) {
    const { bitmap, top, height, walk } = p.sprite;
    const walking = p.step != null && walk?.naturalWidth;
    ctx.save();
    if (walking) {
        // 한 장을 보여 주는 동안 발이 부두 위에 그대로 남도록 남은 이동량을 뺀다.
        ctx.translate(-p.remainderX, -p.remainderY);
        ctx.scale(p.facing, 1);
        const ratio = size / 370;
        ctx.drawImage(walk, (p.step % 4) * 320, (p.step >> 2) * 384, 320, 384,
            -160 * ratio, -378 * ratio, 320 * ratio, 384 * ratio);
    } else if (bitmap && height > 0) {
        const breath = reduced ? 0 : Math.sin(time * .0026 + p.id) * size * .005;
        const width = bitmap.width * size / height;
        ctx.scale(p.facing * (p.character === '뭔마' ? -1 : 1), 1);
        ctx.drawImage(bitmap, 0, top, bitmap.width, height, -width / 2, -size - breath, width, size + breath);
    }
    ctx.restore();
}

export function drawChair(ctx, size, actor, time, settling) {
    const h = size * .59;
    if (actor && seated.naturalWidth) {
        const frame = backs.get(actor.character);
        const bh = size * (.49 + Math.sin(time * .0028) * .004);
        if (frame) {
            const bw = bh * frame[2] / frame[3];
            ctx.drawImage(seated, ...frame, -bw * .5, -h * (.53 + settling * .14) - bh, bw, bh);
        }
        // 등받이 너머에 드러나는 부츠의 뒤축.
        for (const side of [-1, 1]) {
            ctx.save();
            ctx.scale(h * side / 100, h / 100);
            ctx.translate(0, side > 0 ? -2 : 0);
            const leather = ctx.createLinearGradient(5, 0, 19, 0);
            leather.addColorStop(0, '#101224');
            leather.addColorStop(.52, '#322736');
            leather.addColorStop(.83, '#1a1522');
            leather.addColorStop(1, '#dda17c');
            ctx.fillStyle = leather;
            ctx.beginPath();
            ctx.moveTo(4, -42); ctx.lineTo(18, -42); ctx.lineTo(16, -24);
            ctx.quadraticCurveTo(24, -19, 19, -16); ctx.lineTo(18, -12);
            ctx.quadraticCurveTo(13, -10, 8, -12); ctx.lineTo(9, -22);
            ctx.closePath(); ctx.fill();
            ctx.fillStyle = '#0e0d1a'; ctx.beginPath(); ctx.roundRect(7, -14, 12, 4, 2); ctx.fill();
            ctx.strokeStyle = '#ad8474'; ctx.lineWidth = .8;
            ctx.beginPath(); ctx.moveTo(9, -14); ctx.lineTo(18, -14); ctx.lineTo(21, -17);
            ctx.moveTo(10, -23); ctx.lineTo(16, -25); ctx.stroke();
            ctx.restore();
        }
    }
    if (chair.naturalWidth) ctx.drawImage(chair, -h / 2, -h, h, h);
}
