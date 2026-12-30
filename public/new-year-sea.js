// 동해안 위도 37.7°, 1월 1일 태양 적위 -23°. 상단이 처음 닿는 순간을 자정으로 옮긴다.
// NOAA 태양 고도식과 표준 일출 기준(태양 반지름 16′, 지평선 굴절 34′).
const rad = Math.PI / 180;
const a = Math.sin(37.7 * rad) * Math.sin(-23 * rad);
const b = Math.cos(37.7 * rad) * Math.cos(-23 * rad);
const first = -Math.acos((Math.sin(-50 / 60 * rad) - a) / b);
function sunrise(seconds) {
    if (seconds <= 0) return 0;
    const angle = first + Math.min(900, seconds) * rad / 240;
    const altitude = Math.asin(a + b * Math.cos(angle)) / rad;
    return Math.max(0, (altitude * 60 + 50) / 32);
}

export const horizonRatio = .405;
const clamp = x => Math.max(0, Math.min(1, x));

// 원근에 따라 파장을 줄이고, 서로 다른 방향의 물결로 반사광을 분산한다.
const fragment = `
precision highp float;
varying vec2 uv;
uniform sampler2D coast, ripples;
uniform float time, light, sun, crop;
void main() {
    float z = 1.0 - uv.y;
    float x = (uv.x - .5) * crop + .5;
    float d = z + .092;
    vec2 p = vec2((x-.5)*1.38, 1.0) / d;
    vec2 t = vec2(time*.005, time*.013);
    vec2 swell = texture2D(ripples, p*vec2(.042,.065) + t*.28).rg - .5;
    vec2 chop = texture2D(ripples, p*vec2(.15,.18) - t*.72 + swell*.005).ba - .5;
    float wind = texture2D(ripples, p*vec2(.39,.49)+t*1.3+chop*.003).r - .5;
    float slope = swell.r*.71 + chop.r*.64 + wind*.28;
    float crest = smoothstep(.06,.5,slope);
    vec2 mirror = vec2(x + (swell.y*.04 + chop.y*.023)*d,
        .885 + .108 * clamp(z + slope * d * .08,0.,1.));
    vec3 base = texture2D(coast, mirror).rgb;
    vec3 sky = texture2D(coast, vec2(mirror.x,.865 - clamp(z * (.38 - slope*1.32), .0, .82))).rgb;
    vec3 col = mix(base, sky, .14 + .45*crest);
    col = mix(col,vec3(.018,.094,.204), .32*z + max(0.,-slope)*.75);
    col += vec3(.21,.25,.31)*slope * smoothstep(0.,.16,z);
    col *= mix(vec3(.11,.24,.47), vec3(1.02,1.,1.),light);
    float offset = (x - .5 + (chop.y*.16+swell.y*.14)*d);
    float glow = exp(-abs(offset)*10.);
    float trail = exp(-abs(offset)*32./(.36+z)) * (.9 + wind*.35);
    float glint = smoothstep(.21,.38, slope + chop.y*.26 + .16*trail);
    col += vec3(1.,.53,.2) * (.12*glow+.38*trail) * sun;
    col += vec3(1.,.87,.6) * glint * (2.5*trail + .17*glow + .025) * (.025+.18*light+sun);
    col += vec3(.75,.64,.48)*smoothstep(.48,.61,wind+chop.x*.44)*light;
    vec3 edge = texture2D(coast,vec2(x,.885+z*.19)).rgb;
    edge *= mix(vec3(.11,.22,.46), vec3(1.),light);
    col = mix(edge, col, smoothstep(.0,.095,z));
    gl_FragColor = vec4(col,1.);
}`;

function ocean(canvas, image) {
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' });
    if (!gl) return null;
    const program = gl.createProgram();
    function shader(type, source) {
        const s = gl.createShader(type);
        gl.shaderSource(s, source);
        gl.compileShader(s);
        gl.attachShader(program, s);
        gl.deleteShader(s);
    }
    shader(gl.VERTEX_SHADER, 'attribute vec2 pos; varying vec2 uv; void main(){uv=pos*.5+.5;gl_Position=vec4(pos,0.,1.);}');
    shader(gl.FRAGMENT_SHADER, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    gl.useProgram(program);
    const vertex = gl.getAttribLocation(program, 'pos');
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(vertex);
    gl.vertexAttribPointer(vertex, 2, gl.FLOAT, false, 0, 0);
    function sampler(name, i, wrap) {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
        gl.uniform1i(gl.getUniformLocation(program, name), i);
    }
    sampler('coast', 0, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    sampler('ripples', 1, gl.REPEAT);
    const random = new Uint8Array(256 * 256 * 4);
    for (let i = 0; i < random.length; i++) random[i] = Math.random() * 256;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, random);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const uniforms = ['time', 'light', 'sun', 'crop'].map(key => gl.getUniformLocation(program, key));
    return (...params) => {
        gl.viewport(0, 0, canvas.width, canvas.height);
        uniforms.forEach((u, i) => gl.uniform1f(u, params[i]));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
}

function simpleOcean(canvas, image) {
    const ctx = canvas.getContext('2d', { alpha: false });
    return (time, light, sun, crop) => {
        const w = canvas.width, h = canvas.height;
        for (let i = 0; i < h; i += 2) {
            const depth = i / h;
            const wave = Math.sin(45 / (.32 + depth) + time * 1.5) + Math.cos(137 / (.52 + depth) + time);
            const sy = (.885 + .109 * depth + wave * .003 * depth) * image.height;
            const sw = image.width * crop - depth * 36;
            ctx.drawImage(image, (image.width - sw) / 2 + wave * 9 * depth, sy, sw, 2, 0, i, w, 2);
            ctx.fillStyle = 'rgba(255,224,145,' + sun * Math.max(.04, wave * .38) + ')';
            ctx.fillRect(w * (.5 + depth * Math.sin(i) * .09), i, w * wave * .06, 1);
        }
        ctx.fillStyle = 'rgba(1,9,34,' + (.84 * (1 - light)) + ')';
        ctx.fillRect(0, 0, w, h);
    };
}

export function createSea(sky, water, midnight, reduced) {
    const ctx = sky.getContext('2d', { alpha: false });
    const image = new Image();
    let paint, horizon, w, h, crop, lastSky = -1, lastWater = -1;
    let quality = navigator.hardwareConcurrency <= 4 ? .58 : 1;
    let glActive = false;
    const stars = Array.from({ length: 130 }, () => [Math.random(), Math.random() * .78, .4 + Math.random()]);
    image.onload = () => {
        paint = ocean(water, image);
        if (paint) {
            glActive = true;
            water.addEventListener('webglcontextlost', fallback);
        } else fallback();
        resize(w, h);
    };
    image.src = '/static/assets/new-year/sky.webp';

    function fallback() {
        const next = water.cloneNode();
        water.replaceWith(next);
        water = next;
        glActive = false;
        paint = simpleOcean(water, image);
        resize(w, h);
    }

    function resize(width, height) {
        w = width; h = height;
        horizon = Math.round(h * horizonRatio);
        crop = Math.min(1, Math.max(.61, w / (h * 1.42)));
        sky.width = Math.min(2100, Math.round(w * devicePixelRatio));
        sky.height = Math.round(horizon * sky.width / w);
        sky.style.height = horizon + 'px';
        const span = Math.ceil(h * .70) - horizon;
        water.style.top = horizon - 1 + 'px';
        water.style.height = span + 2 + 'px';
        water.width = Math.round(Math.min(glActive ? 1440 : 760, w) * quality);
        water.height = Math.max(1, Math.round(span * water.width / w));
        lastSky = lastWater = -1;
    }

    function draw(now, time) {
        if (!paint) return;
        const seconds = (now - midnight) / 1000;
        // 첫 햇살이 닿기 전에는 하늘과 수면 모두 한밤의 조도를 유지한다.
        const dawn = clamp(seconds / 210);
        const light = dawn * (2 - dawn);
        const rise = sunrise(seconds);
        const sun = clamp(rise * 2);
        if (now - lastSky >= 1000 || lastSky < 0 || (lastSky < midnight && now >= midnight)) {
            lastSky = now;
            const W = sky.width, H = sky.height;
            const sh = image.height * .885;
            const height = Math.min(sh, image.width * crop * H / W * 1.15);
            ctx.drawImage(image, image.width * (1 - crop) / 2, sh - height, image.width * crop, height, 0, 0, W, H);
            const tint = ctx.createLinearGradient(0, 0, 0, H);
            tint.addColorStop(0, '#010620eb');
            tint.addColorStop(.66, '#061336d1');
            tint.addColorStop(1, '#0c2054de');
            ctx.globalAlpha = 1 - light;
            ctx.fillStyle = tint;
            ctx.fillRect(0, 0, W, H);
            ctx.fillStyle = '#d5e6ffbf';
            for (const [x, y, r] of stars) {
                ctx.beginPath(); ctx.arc(x * W, y * H, r, 0, Math.PI * 2); ctx.fill();
            }
            ctx.globalAlpha = 1;
            if (rise > 0) {
                const R = Math.min(H * .119, W * .092);
                // 원반이 전부 드러나면 첫 아침의 구도로 천천히 정착한다.
                const travel = rise <= 1 ? rise : 2.17 - 1.17 * Math.exp((1 - rise) / 1.17);
                const y = H * .981 + R - travel * 2 * R;
                ctx.save();
                ctx.beginPath(); ctx.rect(0, 0, W, H * .981); ctx.clip();
                ctx.globalAlpha = Math.min(1, seconds / 45);
                const glow = ctx.createRadialGradient(W/2, y, 0, W/2, y, R * 5.5);
                glow.addColorStop(0, '#ffffdd');
                glow.addColorStop(.22, '#ffcc5596');
                glow.addColorStop(.65, '#ff813829');
                glow.addColorStop(1, '#ff814500');
                ctx.fillStyle = glow;
                ctx.fillRect(0, 0, W, H);
                ctx.globalAlpha = 1;
                ctx.fillStyle = '#ffffe2';
                ctx.beginPath(); ctx.arc(W / 2, y, R, 0, Math.PI * 2); ctx.fill();
                ctx.restore();
            }
            document.getElementById('pier').style.filter = 'brightness(' + (.43 + light * .57) + ')';
            document.getElementById('world').style.setProperty('--night', (1 - light) * .22);
        }
        if (lastWater < 0 || time - lastWater > (reduced ? 1000 : quality < .8 || !glActive ? 62 : 32)) {
            paint(reduced ? 0 : time / 1000, light, sun, crop);
            lastWater = time;
        }
    }
    return { resize, draw, lowerQuality() { if (quality > .55) { quality *= .7; resize(w, h); } } };
}
