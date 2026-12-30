const chair = new Image();
chair.src = '/static/assets/new-year/chair.webp';

// 외형별 8×4 보행 원화. 같은 외형은 접속 중인 캐릭터끼리 공유한다.
export function loadSprite(url, walkUrl, seatedUrl) {
    const walk = new Image();
    walk.src = walkUrl;
    const sprite = {
        walk,
        prepareSeat() {
            if (this.seated) return;
            this.seated = new Image();
            this.seated.src = seatedUrl;
        }
    };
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
        const ratio = size / 238;
        ctx.drawImage(walk, (p.step % 8) * 192, (p.step >> 3) * 256, 192, 256,
            -96 * ratio, -248 * ratio, 192 * ratio, 256 * ratio);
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
    const seated = actor?.sprite.seated;
    if (seated?.naturalWidth) {
        const breath = Math.sin(time * .0028) * .007;
        const torso = h * (216 / 256 + breath);
        // 등받이 너머 상체와 의자 아래의 신발을 분리해 발은 바닥에 고정한다.
        ctx.drawImage(seated, 0, 0, 256, 216, -h / 2, -h * (.66 + settling * .10) - torso, h, torso);
        ctx.drawImage(seated, 0, 216, 256, 136, -h / 2, -h * 136 / 256, h, h * 136 / 256);
    }
    if (chair.naturalWidth) ctx.drawImage(chair, -h / 2, -h, h, h);
}
