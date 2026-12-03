// 소리 설정: 계정 메뉴의 '전체 효과음', '전체 배경음' 두 값이 페이지의 모든 소리에 적용되고, 화면마다 따로 둔 소리 단추가 남아 있지 않은지 본다.
// 브라우저 없이 돌리려고 AudioContext와 <audio>를 흉내 낸다. 실제로 들리는 크기는 확인하지 못한다.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..'), read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const source = read('public/sound-settings.js');

function boot(saved) {
    const store = new Map(saved === undefined ? [] : [['sound-settings', typeof saved === 'string' ? saved : JSON.stringify(saved)]]);
    class Param { constructor() { this.value = 1; } setTargetAtTime(value) { this.value = value; } }
    class Gain { constructor() { this.gain = new Param(); this.to = null; } connect(node) { this.to = node; } }
    class BaseAudioContext { get destination() { return this.out || (this.out = { speakers: true }); } }
    class AudioContext extends BaseAudioContext { constructor() { super(); this.state = 'running'; this.currentTime = 0; } createGain() { return new Gain(); } }
    class HTMLMediaElement {
        constructor() { this.realVolume = 1; this.realMuted = false; this.loop = false; this.on = {}; }
        get volume() { return this.realVolume; } set volume(value) { this.realVolume = value; }
        get muted() { return this.realMuted; } set muted(value) { this.realMuted = value; }
        play() { return Promise.resolve(); }
        addEventListener(type, fn) { this.on[type] = fn; }
    }
    const events = {};
    const window = { localStorage: { getItem: key => store.has(key) ? store.get(key) : null, setItem: (key, value) => store.set(key, value) },
        AudioContext, HTMLMediaElement, addEventListener: (type, fn) => { events[type] = fn; }, console };
    vm.runInNewContext(source, { window });
    return { sound: window.SoundSettings, store, events, AudioContext, HTMLMediaElement };
}
const near = (a, b) => Math.abs(a - b) < 1e-9;

test('기본은 모두 100이고, 값을 바꾸면 저장되고 듣는 쪽에 알린다', () => {
    const p = boot(), seen = [];
    assert.deepEqual(Object.keys(p.sound).sort(), ['gain', 'get', 'muted', 'onChange', 'set']);
    assert.equal(p.sound.get('sfx'), 1); assert.equal(p.sound.get('bgm'), 1); assert.equal(p.sound.muted('sfx'), false);
    const off = p.sound.onChange(state => seen.push(state));
    p.sound.set('sfx', .5);
    assert.equal(p.sound.get('sfx'), .5);
    assert.ok(near(p.sound.gain('sfx'), .25), '가운데가 절반쯤으로 들리게 제곱으로 줄인다.');
    assert.equal(p.store.get('sound-settings'), '{"sfx":0.5,"bgm":1}');
    assert.equal(seen.length, 1); assert.equal(seen[0].sfx, .5); assert.equal(seen[0].bgm, 1);
    p.sound.set('sfx', .5); assert.equal(seen.length, 1, '같은 값은 다시 알리지 않는다.');
    off(); p.sound.set('bgm', 0); assert.equal(seen.length, 1);
    assert.equal(p.sound.muted('bgm'), true); assert.equal(p.sound.muted('sfx'), false);
    p.sound.set('sfx', 7); assert.equal(p.sound.get('sfx'), 1, '범위를 벗어난 값은 0과 1 사이로 자른다.');
    p.sound.set('voice', .2); assert.equal(p.store.get('sound-settings'), '{"sfx":1,"bgm":0}', '없는 채널은 무시한다.');
});

test('저장된 값으로 시작하고, 깨진 값이나 다른 탭의 변경도 견딘다', () => {
    assert.equal(boot({ sfx: .3, bgm: .6 }).sound.get('bgm'), .6);
    const broken = boot('{not json');
    assert.equal(broken.sound.get('sfx'), 1);
    const p = boot({ sfx: 1, bgm: 1 }), seen = [];
    p.sound.onChange(state => seen.push(state.sfx));
    p.store.set('sound-settings', '{"sfx":0.2,"bgm":1}');
    p.events.storage({ key: 'other' }); assert.deepEqual(seen, []);
    p.events.storage({ key: 'sound-settings' });
    assert.deepEqual(seen, [.2]); assert.equal(p.sound.get('sfx'), .2);
});

test('Web Audio는 컨텍스트마다 하나 둔 볼륨 노드를 거쳐 나간다', () => {
    const p = boot({ sfx: .5, bgm: 1 }), context = new p.AudioContext();
    const bus = context.destination;
    assert.ok(bus.gain && !bus.speakers, '코드가 받는 destination은 볼륨 노드다.');
    assert.ok(bus.to && bus.to.speakers, '볼륨 노드는 실제 출력에 이어져 있다.');
    assert.equal(context.destination, bus, '같은 컨텍스트는 같은 노드를 돌려준다.');
    assert.ok(near(bus.gain.value, .25));
    p.sound.set('sfx', 0); assert.equal(bus.gain.value, 0, '이미 만든 컨텍스트도 바로 따라간다.');
    p.sound.set('sfx', 1); assert.equal(bus.gain.value, 1);
    assert.ok(near(new p.AudioContext().destination.gain.value, 1));
});

test('<audio>는 코드가 정한 크기에 설정값을 곱하고, 되풀이하는 곡은 배경음으로 센다', () => {
    const p = boot({ sfx: .5, bgm: 1 });
    const effect = new p.HTMLMediaElement(), music = new p.HTMLMediaElement();
    music.loop = true;
    effect.volume = .8; music.volume = .2;
    assert.equal(effect.volume, .8, '코드가 읽는 값은 코드가 넣은 값 그대로다.');
    assert.ok(near(effect.realVolume, .8 * .25)); assert.ok(near(music.realVolume, .2));
    effect.play(); music.play();
    p.sound.set('bgm', 0);
    assert.equal(music.realMuted, true, '0이면 재생 중인 곡을 끈다.'); assert.equal(music.muted, false, '코드가 보는 muted는 코드가 정한 값이다.');
    assert.equal(effect.realMuted, false);
    p.sound.set('bgm', .5);
    assert.equal(music.realMuted, false); assert.ok(near(music.realVolume, .2 * .25), '재생 중인 곡은 설정을 바로 따라간다.');
    // 코드가 스스로 끈 소리는 설정을 올려도 켜지지 않는다.
    effect.muted = true; p.sound.set('sfx', 1);
    assert.equal(effect.realMuted, true); assert.ok(near(effect.realVolume, .8));
    // 재생이 끝난 요소는 더 따라가지 않아도 되므로 목록에서 뺀다. 다음에 틀 때 그때의 설정이 들어간다.
    music.on.ended(); p.sound.set('bgm', 1); assert.ok(near(music.realVolume, .2 * .25));
    music.play(); assert.ok(near(music.realVolume, .2));
});

test('소리 설정은 계정 메뉴 한 곳에만 있고, 모든 게임 페이지가 다른 스크립트보다 먼저 싣는다', () => {
    const menu = read('public/account-gameplay.js');
    assert.ok(menu.includes("[['sfx', '전체 효과음'], ['bgm', '전체 배경음']]") && menu.includes("input.type = 'range'"), '계정 메뉴에 슬라이더 두 줄이 있다.');
    assert.ok(menu.includes("'a[href],button:not(:disabled),input:not(:disabled)'"), '슬라이더도 창의 Tab 순서에 들어간다.');
    assert.ok(read('public/account-gameplay.css').includes('.ag-sound-row input::-webkit-slider-thumb'));
    const server = read('server.js');
    assert.ok(server.includes("body.replace('</head>', '<script src=\"/static/sound-settings.js\"></script><script src=\"/static/character-session.js\""), '로그인한 모든 페이지의 head에 넣는다.');
    assert.ok(read('account_screens.js').includes('<script src="/static/sound-settings.js"></script>'), '로그인, 캐릭터 선택 화면도 싣는다.');
    // 화면마다 따로 두던 소리 단추와 저장 키는 남기지 않는다.
    // 예외 두 곳: 전체 메뉴가 없는 로그인, 캐릭터 선택 화면(account-stage.js)과 레이드의 자체 음량 슬라이더(party.js의 pqSound).
    const own = /localStorage\.(?:get|set)Item\([^)]*(?:muted|Muted|Sound|-sound)[^)]*\)|(?:MUTE|SOUND)_KEY\b|소리 (?:켜짐|꺼짐|켜기|끄기)|효과음 (?:켜짐|꺼짐|켬|끔|켜기|끄기)/;
    const allowed = new Set(['account-stage.js', 'party.js', 'enhance-effects.js', 'sound-settings.js']);
    const left = fs.readdirSync(path.join(ROOT, 'public')).filter(name => name.endsWith('.js') && !allowed.has(name) && own.test(read('public/' + name)));
    assert.deepEqual(left, [], '따로 소리를 켜고 끄는 화면');
    for (const file of ['public/hfield.js', 'public/pvp.js', 'public/worldboss.js', 'public/paradise-audio.js']) assert.ok(!/toggle\(\)\s*\{[^}]*muted/.test(read(file)), file + '에 소리 토글이 없다.');
    for (const file of ['public/hfield.js', 'public/pvp.js', 'public/worldboss.js']) assert.ok(/get muted\(\)\s*\{\s*return !!window\.SoundSettings\?\.muted\('sfx'\);\s*\}/.test(read(file)) && !read(file).includes('audio.toggle()'), file + '는 전체 효과음 설정을 따른다.');
    assert.ok(!/id="dexSound"|class="pd-sound"|class="yut-sound"/.test(server + read('public/personal-draw.js') + read('public/yut.js')));
});
