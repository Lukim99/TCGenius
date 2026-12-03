// 광폭 연출: 17종 스킬과 후속 타격마다 장면이 있고, 컷인 뒤에 시작해 타격 시각을 호스트에 알려 주며, 오류 없이 돌아가는지 본다.
// 브라우저 없이 엔진을 돌리려고 캔버스, WebGL, 시계를 흉내 낸다(combat_fx_augments.test.js와 같은 방식). 화면은 보지 않는다.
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
const element = () => ({ style: {}, width: 0, height: 0, isConnected: true, setAttribute() {}, addEventListener() {}, remove() {}, getContext: () => gl, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 450 }) });
const frames = new Map();
let frameId = 0;
globalThis.document = { hidden: false, createElement: element, addEventListener() {}, removeEventListener() {} };
globalThis.requestAnimationFrame = fn => { frames.set(++frameId, fn); return frameId; };
globalThis.cancelAnimationFrame = id => frames.delete(id);
globalThis.getComputedStyle = () => ({ zIndex: '1' });
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.matchMedia = () => ({ matches: false });
globalThis.Image = class { set src(value) { this.naturalWidth = 600; this.naturalHeight = 500; if (this.onload) this.onload(); } };
const warnings = [];
console.warn = (...args) => warnings.push(args.map(value => value && value.stack || String(value)).join(' '));

globalThis.CombatEffects = require('../public/combat-effects');
const effects = globalThis.CombatEffects;
const CombatFX = require('../public/combat-fx');
require('../public/combat-fx-kit');
require('../public/combat-fx-scenes');
require('../public/combat-fx-skills');
require('../public/combat-fx-berserk');
const B = CombatFX.berserk, ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

// ---- 장면 목록: 스킬 표의 17종과 후속 타격 ----
const table = Object.values(require('../DB/RPGenius/Berserk.json')).map(skill => skill.name);
assert.strictEqual(table.length, 17, '광폭 스킬 17종');
assert.deepStrictEqual([...B.skills].sort(), [...table].sort(), '장면집의 스킬 목록은 스킬 표와 같다.');
table.forEach(name => {
    const definition = CombatFX.resolve('skill:' + name), hits = definition.hits || [definition.impact];
    assert.ok(CombatFX.defined('skill:' + name) && definition.cast != null, name + ' 장면');
    assert.ok(['actor', 'target'].includes(effects.SKILL_TARGETS[name]), name + '의 대상');
    assert.ok((definition.images || []).every(id => id.startsWith('paint:')), name + '는 이펙트 그림 파일을 받지 않는다.');
    assert.strictEqual(hits[0], definition.impact, name + ' 첫 타수는 타격 시각과 같다.');
    hits.forEach((time, index) => assert.ok(!index || time > hits[index - 1], name + ' 타수 시각은 뒤로 갈수록 늦다.'));
    // 자신에게 거는 스킬은 타격이 없고(0), 때리는 스킬은 1.7초 안에 닿는다. 시전은 2.5초 안에 끝난다.
    assert.ok(effects.SKILL_TARGETS[name] === 'actor' ? definition.impact === 0 : definition.impact >= 1 && definition.impact <= 1.7, name + ' 타격 시각');
    assert.ok(definition.cast >= hits[hits.length - 1] && definition.cast <= 2.5, name + ' 시전 길이');
});
assert.strictEqual(CombatFX.resolve('skill:윌리더키드 암살').hits.length, 2, '암살은 건력이면 한 번 더 쏜다.');
assert.strictEqual(B.procs[0], 'ignite');
assert.ok(CombatFX.defined('berserk:ignite') && CombatFX.resolve('berserk:ignite').impact === 0, '점화 장면');
// 후속 타격의 이름은 서버가 보내는 '<스킬명> <cue>'이다. berserk.js의 cue와 장면이 서로 빠짐없이 맞는다.
const engine = read('berserk.js'), cues = new Set([...engine.matchAll(/(?:queue|add)\([^;]*?, '([가-힣]+)'\);/g)].map(match => match[1]));
const followups = B.procs.slice(1);
followups.forEach(name => {
    const skill = table.find(entry => name.startsWith(entry + ' ')), definition = CombatFX.resolve('berserk:' + name);
    assert.ok(skill && cues.has(name.slice(skill.length + 1)), name + '는 berserk.js가 보내는 신호다.');
    assert.ok(CombatFX.defined('berserk:' + name) && definition.impact <= .6 && Array.isArray(definition.images), name + ' 장면은 0.6초 안에 닿는다.');
    assert.deepStrictEqual(effects.sourceEffects(name), ['berserk:' + name], name + '의 이펙트 이름');
});
cues.forEach(cue => assert.ok(followups.some(name => name.endsWith(' ' + cue)), cue + ' 신호의 장면'));
const tick = effects.annotateEvent({ action: 'tick', source: '11수 폭발', damage: 10, hits: [{ damage: 10 }] });
assert.strictEqual(effects.presentationEffectIds(tick.hits[0].effectIds, 3)[0], 'berserk:11수 폭발', '후속 타격은 제 장면이 주 장면이 된다.');

// ---- 돌려 보기: 컷인 뒤(after)에 시작하고, 타격 시각을 그만큼 늦춰 알려 준다 ----
const host = element();
host.parentNode = { insertBefore() {} };
const fx = CombatFX.create({ scene: host, muted: () => true });
assert.ok(fx, '흉내 낸 WebGL로 엔진을 만들 수 있어야 한다.');
function run(seconds) {
    for (let t = 0; t < seconds; t += 1 / 30) {
        clock += 1000 / 30;
        const pending = Array.from(frames.values()); frames.clear();
        pending.forEach(fn => fn(clock));
    }
}
const me = { x: .25, y: .5 }, foe = { x: .76, y: .47 }, CUT = 1800;
for (const flipped of [false, true]) {
    const src = flipped ? foe : me, dst = flipped ? me : foe, tags = flipped ? { a: 'foe', t: 'me' } : { a: 'me', t: 'foe' };
    table.forEach(name => {
        const event = { action: 'skill', skillName: name, berserkCutscene: { skill: name, detail: { skill: name, strikes: 2, factor: 4, used: 5000, lost: .5 } } };
        const role = effects.SKILL_TARGETS[name], definition = CombatFX.resolve('skill:' + name);
        assert.strictEqual(fx.play(['berserk:ignite'], { role: 'actor', src, dst, tags, event: Object.assign({}, event, { cutMs: CUT }), cool: 0 }).count, 1, name + ' 점화');
        const played = fx.play(['skill:' + name], { role, src, dst, tags, event, after: CUT - 70, cool: 0 });
        assert.strictEqual(played.count, 1, name + ' 재생');
        assert.strictEqual(played.delay, Math.round((CUT - 70) + definition.impact * 1000), name + '의 수치는 컷인 뒤 타격 시각에 낸다.');
        assert.strictEqual(played.cast, Math.round((CUT - 70) + definition.cast * 1000), name + '의 시전 멈춤은 컷인 길이를 더한 만큼이다.');
        if (definition.hits) assert.deepStrictEqual(played.hits, definition.hits.map(time => Math.round(CUT - 70 + time * 1000)), name + '의 타수 시각');
        run(4.8);
        assert.strictEqual(fx.count, 0, name + ' 장면이 끝나면 노드가 남지 않는다: ' + fx.count);
    });
    followups.forEach(name => {
        assert.strictEqual(fx.play(['berserk:' + name], { role: 'target', src, dst, tags, event: { action: 'tick', source: name }, cool: 0 }).count, 1, name + ' 재생');
        run(1.6);
    });
}
run(2);
assert.strictEqual(fx.count, 0, '후속 타격 장면이 끝나면 노드가 남지 않는다: ' + fx.count);
assert.deepStrictEqual(warnings.filter(text => text.includes('[combat-fx]')), [], '장면이 오류 없이 돈다.');

// ---- 충전 계기 ----
const at = 1000000;
assert.deepStrictEqual(effects.rageDialText(effects.rageState({ rate: 1, activeUntil: 0, readyAt: at + 27000 }, at)), '73');
assert.strictEqual(effects.rageDialText(effects.rageState({ rate: 1.5, activeUntil: 0, readyAt: at + 20000 }, at)), '70', '충전 속도가 다르면 남은 시간도 그만큼 다르게 읽는다.');
assert.strictEqual(effects.rageDialText(effects.rageState({ rate: 1, activeUntil: 0, readyAt: at - 1 }, at)), '발동');
assert.strictEqual(effects.rageDialText(effects.rageState({ rate: 1, activeUntil: 0, readyAt: at - 1 }, at, 12.2)), '13', '충전이 끝나도 쿨타임이 남으면 그 초를 보인다.');
const live = effects.rageState({ rate: 1, activeFrom: at - 2000, activeUntil: at + 6000, readyAt: at + 106000 }, at);
assert.ok(live.active && !live.ready && live.charge === 0 && Math.abs(live.drain - .75) < 1e-9 && effects.rageDialText(live) === '6.0', '발동 중에는 남은 지속 시간이 줄어든다.');

// ---- 호스트 연결 ----
const server = read('server.js');
assert.strictEqual(server.split('<script src="/static/combat-fx-skills.js"></script>\r\n<script src="/static/combat-fx-berserk.js"></script>').length + server.split('<script src="/static/combat-fx-skills.js"></script>\n<script src="/static/combat-fx-berserk.js"></script>').length - 2, 4, '네 전투 페이지가 스킬 장면집 다음에 광폭 장면집을 싣는다.');
assert.ok(read('paradise_web.js').includes('combat-fx-augments.js" defer></script><script src="/static/combat-fx-berserk.js" defer></script>'), '낙원 페이지도 광폭 장면집을 싣는다.');
for (const file of ['hfield.js', 'pvp.js', 'worldboss.js']) {
    const client = read('public/' + file);
    assert.ok(/cut\s*>\s*0\s*&&\s*event\.berserkCutscene/.test(client) && client.includes("['berserk:ignite']"), file + '는 컷인이 도는 동안 점화 장면을 낸다.');
    assert.ok(client.includes('effectCatalog.drawRageDial(') && client.includes('rage:skill.rage'), file + '는 광폭 버튼에 원형 충전 계기를 그린다.');
}
for (const file of ['public/hfield.js', 'public/pvp.js', 'public/worldboss.js', 'public/party.js']) assert.ok(!read(file).includes('\u{1F525}'), file + '의 광폭 표시에는 불 그림 글자를 쓰지 않는다.');
assert.ok(read('public/party.js').includes("class: 'rage-dial'") && read('public/party.css').includes('.pq-skill-btn .rage-dial{'), '레이드도 원형 충전 계기를 쓴다.');
assert.ok(/BERSERK_LEAD = \.6, lead = clip => fold && clip\.berserk/.test(read('public/ultimate-cutscene.js')), '광폭 컷인은 접지 않고, 스킬 장면을 시작할 시각을 돌려준다.');
// 광폭 스킬은 세 번째 칸에 둔다(사용자 지정 2026-12-03).
for (const [file, text] of [['rpgenius.js', "result.splice(Math.min(2, result.length), 0, { index: 'berserk'"], ['server.js', 'entries.splice(Math.min(2, entries.length), 0, { name: rage.name'], ['pvp.js', 'list.splice(Math.min(2, list.length), 0, rage)'], ['partyquest.js', 'm.skills.splice(Math.min(2, m.skills.length), 0, rageSkill.name)']])
    assert.ok(read(file).includes(text), file + '는 광폭 스킬을 세 번째 칸에 넣는다.');
console.log('combat fx berserk test passed (' + table.length + ' skills, ' + followups.length + ' follow-ups)');
