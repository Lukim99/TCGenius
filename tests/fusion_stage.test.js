// 조합 무대: 카드, 전직, 각성, 광폭 조합의 장면이 모두 있고 오류 없이 돌며, 대시보드가 네 조합을 한 무대에 잇는지 본다.
// 브라우저 없이 엔진을 돌리려고 캔버스, WebGL, 시계를 흉내 낸다(combat_fx_berserk.test.js와 같은 방식). 화면과 소리는 보지 않는다.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

let clock = 1000;
Object.defineProperty(globalThis, 'performance', { value: { now: () => clock }, configurable: true, writable: true });
const gl = new Proxy({}, {
    get(target, prop) {
        if (typeof prop === 'string' && /^[A-Z0-9_]+$/.test(prop)) return 1;
        if (prop === 'getShaderParameter' || prop === 'getProgramParameter') return () => true;
        if (prop === 'getParameter') return () => 4096;
        if (prop === 'getExtension') return () => null;
        if (prop === 'measureText') return () => ({ width: 40 });
        return () => gl;
    },
    set() { return true; }
});
const element = () => ({ style: {}, width: 0, height: 0, isConnected: true, setAttribute() {}, addEventListener() {}, remove() {}, getContext: () => gl, getBoundingClientRect: () => ({ left: 0, top: 0, width: 880, height: 720 }) });
const frames = new Map();
let frameId = 0;
globalThis.document = { hidden: false, createElement: element, addEventListener() {}, removeEventListener() {} };
globalThis.requestAnimationFrame = fn => { frames.set(++frameId, fn); return frameId; };
globalThis.cancelAnimationFrame = id => frames.delete(id);
globalThis.getComputedStyle = () => ({ zIndex: '1' });
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.matchMedia = () => ({ matches: false });
globalThis.Image = class { set src(value) { this.naturalWidth = 512; this.naturalHeight = 512; if (this.onload) this.onload(); } };
const warnings = [];
console.warn = (...args) => warnings.push(args.map(value => value && value.stack || String(value)).join(' '));

const CombatFX = require('../public/combat-fx');
require('../public/combat-fx-kit');
require('../public/fusion-fx');
const ROOT = path.join(__dirname, '..'), read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const U = CombatFX.fusion, MODES = ['combine', 'job', 'awaken', 'berserk'];

// ---- 장면 목록 ----
assert.deepStrictEqual(Object.keys(U.MODES), MODES, '조합 네 가지');
assert.strictEqual(U.scenes.length, 15);
U.scenes.forEach(id => assert.ok(CombatFX.defined(id), id + ' 장면'));
MODES.forEach(mode => {
    const forge = CombatFX.resolve(U.forge(mode)), reveal = CombatFX.resolve(U.reveal(mode));
    // 달아오르는 장면은 서버 답을 기다리기에 넉넉하되 3초를 넘기지 않고, 결과 장면은 1.5초 안에 카드를 넘긴다.
    assert.ok(forge.impact >= 1.5 && forge.impact <= 3, mode + ' 맺음 시각 ' + forge.impact);
    assert.ok(reveal.dur >= 1 && reveal.dur <= 1.5, mode + ' 결과 장면 길이 ' + reveal.dur);
});
assert.ok(CombatFX.resolve('fusion:fail').dur <= 1.5);

// ---- 소리와 셰이더: 녹음 파일만 쓰고, 모두 실제로 있다 ----
const source = read('public/fusion-fx.js');
const files = new Set(fs.readdirSync(path.join(ROOT, 'public/assets/combat-fx/sfx')).filter(name => name.endsWith('.mp3')).map(name => path.basename(name, '.mp3')));
const sounds = new Set();
U.scenes.forEach(id => (CombatFX.resolve(id).sounds || []).forEach(name => sounds.add(name)));
const used = new Set([...source.matchAll(/S\.(?:sfx|hit)\(\s*'([a-z_]+)'/g)].map(match => match[1]));
// 'tick' : 'lock'처럼 조건으로 고르는 이름까지 센다.
for (const match of source.matchAll(/S\.(?:sfx|hit)\([^,]*\? '([a-z_]+)' : '([a-z_]+)'/g)) { used.add(match[1]); used.add(match[2]); }
used.forEach(name => assert.ok(sounds.has(name), name + '는 장면이 미리 받는 소리 목록에 있어야 한다.'));
sounds.forEach(name => assert.ok(files.has(name), '효과음 파일 ' + name + '.mp3'));
assert.ok(sounds.size >= 25, '조합 장면이 쓰는 녹음 ' + sounds.size + '종');
assert.ok(!/createOscillator|OscillatorNode|AudioContext/.test(source + read('public/fusion-stage.js')), '조합 무대는 소리를 합성하지 않는다.');
for (const match of source.matchAll(/S\.(field|trail|lens)\('([a-z:]+)'/g)) { const name = (match[1] === 'field' ? '' : match[1] + ':') + match[2]; assert.ok(CombatFX.shaders().has(name), '셰이더 ' + name); }
for (const match of source.matchAll(/shader: '([a-z:]+)'/g)) assert.ok(CombatFX.shaders().has(match[1]), '셰이더 ' + match[1]);

// ---- 돌려 보기 ----
const host = element();
host.parentNode = { insertBefore() {} };
const fx = CombatFX.create({ scene: host, muted: () => true, assetUrl: id => id.startsWith('img:') ? id.slice(4) : '' });
assert.ok(fx, '흉내 낸 WebGL로 엔진을 만들 수 있어야 한다.');
function run(seconds) {
    for (let t = 0; t < seconds; t += 1 / 30) {
        clock += 1000 / 30;
        const pending = Array.from(frames.values()); frames.clear();
        pending.forEach(fn => fn(clock));
    }
}
const src = { x: .5, y: .45 };
function layout(mode, withResult) {
    const sockets = mode === 'awaken' ? 6 : mode === 'berserk' ? 1 : 0;
    return {
        W: 880, H: 720, bar: 52, dais: { x: 440, y: 454, rx: 300, ry: 44 }, core: { x: 440, y: 300 },
        slots: [0, 1, 2].map(i => ({ x: 440 + (i - 1) * 190, y: 320, w: 170, h: 238, url: '/card' + i + '.png' })),
        sockets: Array.from({ length: sockets }, (_, i) => ({ x: 200 + i * 96, y: 500, r: 24, url: '/gem.png' })),
        result: { x: 440, y: 290, w: 260, h: 364, url: withResult ? '/result.png' : null }
    };
}
for (const mode of MODES) {
    const L = layout(mode, false);
    for (const [id, event, seconds] of [
        ['fusion:place', { mode, slot: L.slots[0] }, 1.2], ['fusion:lift', { mode, slot: L.slots[0] }, 1.2], ['fusion:deal', { mode, slots: L.slots }, 1.5],
        ['fusion:assist', { mode, slot: L.slots[1], protect: true }, 1.2], ['fusion:assist', { mode, slot: L.slots[1] }, 1.2],
        ['fusion:seat', { mode, sockets: L.sockets }, 1.6], ['fusion:craft', { mode, from: { x: 300, y: 660 }, to: L.sockets[0] || { x: 440, y: 500, r: 24 } }, 1.8]
    ]) {
        assert.strictEqual(fx.play([id], { src, dst: src, cool: 0, event }).count, 1, mode + ' ' + id + ' 재생');
        run(seconds);
    }
    run(2);
    assert.strictEqual(fx.count, 0, mode + '의 작은 장면이 끝나면 노드가 남지 않는다: ' + fx.count);
    // 달아오르는 장면은 서버 답이 올 때까지 남아 있다가, 무대가 멈추면 사라진다.
    let ran = 0;
    const forge = fx.persist(U.forge(mode), { images: L.slots.map(slot => 'img:' + slot.url), src, dst: src, event: { layout: L, mode, protect: mode === 'combine' ? 1 : null, lucky: mode === 'combine' ? 30 : 0 } },
        S => { ran++; CombatFX.resolve(U.forge(mode)).run(S); });
    run(CombatFX.resolve(U.forge(mode)).impact + 1.5);
    assert.strictEqual(ran, 1, mode + ' 달아오르는 장면이 시작됐다.');
    assert.ok(fx.count > 0, mode + ' 답을 기다리는 동안 알이 남아 있다.');
    forge.stop();
    const done = layout(mode, true), reveal = U.reveal(mode);
    const shown = fx.persist(reveal, { images: ['img:' + done.result.url], src, dst: src, event: { layout: done, mode } }, S => CombatFX.resolve(reveal).run(S));
    run(CombatFX.resolve(reveal).dur + .2);
    assert.ok(fx.count > 0, mode + ' 결과 카드는 무대가 치울 때까지 남는다.');
    shown.stop(); run(1.5);
    assert.strictEqual(fx.count, 0, mode + ' 결과를 치우면 노드가 남지 않는다: ' + fx.count);
}
// 실패: 보호 발동과 그냥 실패.
for (const kept of [true, false]) {
    const done = layout('combine', true);
    const shown = fx.persist('fusion:fail', { images: ['img:' + done.result.url], src, dst: src, event: { layout: done, mode: 'combine', kept } }, S => CombatFX.resolve('fusion:fail').run(S));
    run(1.6); shown.stop(); run(1.5);
    assert.strictEqual(fx.count, 0, '실패 장면을 치우면 노드가 남지 않는다: ' + fx.count);
}
// 무대 둘레의 상시 효과(받침의 진, 떠오르는 불티).
MODES.forEach(mode => { const air = U.ambient(fx, layout(mode, false), mode); air.set({ ready: true, heat: 1 }); run(1); air.stop(); run(1.5); });
assert.strictEqual(fx.count, 0, '상시 효과를 끄면 노드가 남지 않는다: ' + fx.count);
assert.deepStrictEqual(warnings.filter(text => text.includes('[combat-fx]')), [], '조합 장면이 오류 없이 돈다.');
fx.destroy();

// ---- 대시보드 연결 ----
const server = read('server.js'), app = read('public/app.js'), stage = read('public/fusion-stage.js');
for (const page of ['combine', 'jobcombine', 'awakeningcombine', 'berserkcombine']) assert.ok(server.includes('<div class="page" data-page="' + page + '"></div>'), page + ' 페이지는 무대가 채우는 빈 자리다.');
const order = ['fusion-stage.css', 'combat-fx.js', 'combat-fx-kit.js', 'fusion-fx.js', 'fusion-stage.js', 'app.js'].map(file => server.indexOf('/static/' + file + '"'));
assert.ok(order.every((at, i) => at > 0 && (!i || at > order[i - 1])), '대시보드는 엔진, 재료집, 조합 장면집, 무대, app.js 순서로 싣는다: ' + order);
assert.ok(app.includes("const FUSION_PAGES = { combine: 'combine', jobcombine: 'job', awakeningcombine: 'awaken', berserkcombine: 'berserk' };"));
assert.ok(/if \(FUSION_PAGES\[pageId\]\) window\.FusionStageUI\.mount\(\{ mode: FUSION_PAGES\[pageId\], api, postApi, alert: showAlert,[^\n]*\n\s*else window\.FusionStageUI\?\.unmount\(\);/.test(app.replace(/\r\n/g, '\n')), '조합 페이지에 들어가면 무대를 올리고 나가면 내린다.');
assert.ok(app.includes("PAGE_LABELS.berserkcombine = '광폭조합';"));
// 무대가 부르는 주소는 서버에 있다.
const urls = [...stage.matchAll(/'(\/api\/[a-z/-]+)'/g)].map(match => match[1]);
assert.ok(urls.length >= 9, '무대가 쓰는 API ' + urls.length + '개');
const routes = server + read('web_game_actions.js');
urls.forEach(url => assert.ok(new RegExp("(?:server\\.(?:get|post)\\(|route\\('(?:get|post)', )'" + url.replace(/\//g, '\\/') + "'").test(routes), url + ' 라우트'));
// 네이티브 창을 쓰지 않고, 화면 안에 소리 단추를 두지 않는다(소리는 계정 메뉴의 전체 효과음이 정한다).
assert.ok(!/\b(alert|confirm|prompt)\(/.test(stage.replace(/M\.deps\.alert\(/g, '')), '조합 무대는 네이티브 창을 쓰지 않는다.');
assert.ok(!/SoundSettings\.(button|open|rows)|fz-sound/.test(stage + read('public/fusion-stage.css')), '조합 무대 안에는 소리 설정이 없다.');
// 등급 글자: 화면은 서버가 준 기호(𝛧 𝛴 𝛀)를 쓰고, 자동 선택 요청에만 한글 등급 이름을 보낸다.
assert.ok(stage.includes("const gradeArg = star => star === 9 ? '제타' : star === 10 ? '시그마' : star === 11 ? '오메가' : star + 1 + '성';") && stage.includes('{ star: gradeArg('), '자동 선택은 서버가 알아듣는 등급 이름을 보낸다.');
// (서버 결과 문구 '🌟 오메가…'를 알아보는 곳은 화면 글자가 아니다.)
assert.ok(!/오메가|시그마|제타/.test(stage.replace(/const gradeArg[^\n]*\n/, '').replace("text.startsWith('🌟 오메가')", '')), '화면 글자에는 등급 이름을 한글로 적지 않는다.');
assert.ok(stage.includes("'𝛀 조합'"));

console.log('fusion stage test passed (' + U.scenes.length + ' scenes, ' + sounds.size + ' sounds)');
