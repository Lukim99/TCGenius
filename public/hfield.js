(function () {
    'use strict';

    const sceneCanvas = document.getElementById('hfCanvas');
    const hudCanvas = document.getElementById('hfHud');
    if (!sceneCanvas || !hudCanvas) return;

    const uiAsset = file => '/rpg-ui?file=' + encodeURIComponent(file);
    const effectCatalog = window.CombatEffects || null;
    const ultimateCutscene = window.UltimateCutscene?.create({ now: () => Date.now() + clockOffset, fold: .64 });
    const embedded = window.FIELD_MODE === 'paradise';
    const combatFx = window.CombatFX || null;
    const dailyMode = window.FIELD_MODE === 'daily';
    const trainingMode = window.FIELD_MODE === 'training';
    const regularMode = window.FIELD_MODE === 'regular' || dailyMode || trainingMode || embedded;
    // 천상의 2마리 전투에서 첫 적이 쓰러지는 시간과 다음 적이 등장하는 시간(ms).
    const WAVE_FALL = 480, WAVE_ENTER = 420;
    // 쓰러지는 시간: 0 다음 적이 남은 처치, 1 전투의 마지막 적, 2 혼자 싸우는 큰 적(엘리트, 보스, 심판자 등)의 마지막. 마지막 적은 한 박자 멎었다가 빛으로 부서진다.
    const FALL_MS = [WAVE_FALL, 760, 1000], FALL_BEAT = [.28, .26, .3], GRAND_KINDS = ['elite', 'boss', 'judge', 'mirror', 'moonDuel', 'rift', 'final'];
    // 그때의 효과음은 증강 장면집의 표(CombatFX.augments.wave)에서 고른다. 소리를 바꿀 때는 그 표만 바꾼다.
    const waveSfx = () => window.CombatFX && window.CombatFX.augments && window.CombatFX.augments.wave || {};
    const apiBase = trainingMode ? '/api/training' : dailyMode ? '/api/daily-dungeon' : regularMode ? '/api/field' : '/api/hfield';
    const ASSETS = {
        background: uiAsset(regularMode ? '필드/뉴비즈.png' : '필드/부타게임H.png'),
        pillar: uiAsset('필드/hfield-pillar.png'),
        impact: uiAsset('필드/hfield-impact-v2.png'),
        mythicSigil: uiAsset('필드/hfield-mythic-sigil.png'),
        transcendSigil: uiAsset('필드/hfield-transcend-sigil.png')
    };
    const SOUNDS = {
        bgm: uiAsset(regularMode ? 'sfx/사냥.mp3' : 'sfx/부타게임H.mp3'), start: uiAsset('sfx/start.mp3'),
        hit0: uiAsset('sfx/hit_0.mp3'), hit1: uiAsset('sfx/hit_1.mp3'), hit2: uiAsset('sfx/hit_2.mp3'),
        crit: uiAsset('sfx/crit.mp3'), skill: uiAsset('sfx/skill.mp3'), clear: uiAsset('sfx/clear.mp3'),
        fail: uiAsset('sfx/fail.mp3'), count: uiAsset('sfx/count.mp3'), potion: uiAsset('sfx/potion.mp3')
    };
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const CARD_AURA_COLORS = {
        9: [.5,1,.18,1],
        10: [.2,.76,1,1],
        11: [1,.12,.1,1]
    };
    const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
    const ratio = (value, max) => clamp(Number(value || 0) / Math.max(1, Number(max || 1)), 0, 1);
    const number = value => Number(value || 0).toLocaleString('ko-KR');
    const cleanText = value => String(value || '')
        .replace(/\p{Extended_Pictographic}/gu, '').replace(/[\uFE0E\uFE0F\u200D]/g, '')
        .replace(/^[-•]\s*/, '').trim();
    const ELEMENT_EFFECT_COLORS = {
        '화': [1,.2,.04,1], '수': [.05,.68,1,1], '명': [1,.86,.25,1], '암': [.58,.16,1,1]
    };
    function combatEffectProfile(event, hit) {
        const action = String(event && event.action || '');
        const name = String(event && (event.skillName || event.source) || '');
        const label = String(hit && hit.label || '');
        const text = name + ' ' + label;
        const element = event && event.effectElement || null;
        const explicit = event && event.effectKind;
        if (['burn','summon','element','equipment','skill'].includes(explicit)) return { kind: explicit, element };
        if (action === 'summon' || /익테봇|수나타|소환/.test(text)) return { kind: 'summon', element };
        if (/화상|겁화|장송곡/.test(text)) return { kind: 'burn', element: '화' };
        if (/그림자 공격|심판 폭발|천공 폭발|가시 반사/.test(text)) return { kind: 'equipment', element: /그림자|가시/.test(text) ? '암' : '명' };
        if (/프리즘|속성 추가 피해|추가 피해|고정 피해|000|Celestia|징수의 총|중퇴/.test(label)) return { kind: label.includes('속성') ? 'element' : 'equipment', element };
        if (action === 'skill' && hit && Number(hit.presentationIndex || 0) > 0) return { kind: 'hit', element };
        if (action === 'skill') return { kind: 'skill', element };
        if (action === 'dot' || action === 'tick') return { kind: 'skill', element };
        if (element) return { kind: 'element', element };
        return { kind: 'hit', element: null };
    }

    let state = null;
    let busy = false;
    let clockOffset = 0;
    let pollTimer = null;
    let logs = [];
    let dialog = null;
    let rewards = null;
    let selectedFieldName = '';
    let rewardMeta = null;
    let requestVersion = 0;
    let syncing = false;
    let trainingEditor = null;
    let trainingAuto = false;
    let autoAttackAt = 0;
    let lastDailyClearKey = '';

    async function request(url, body) {
        const options = body === undefined ? {} : {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {})
        };
        const response = await fetch(url, options);
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error || '요청을 처리하지 못했습니다.');
        return payload;
    }

    class FieldAudio {
        constructor() {
            this.context = null;
            this.bgm = new Audio();
            this.bgm.loop = true;
            this.bgm.volume = .2;
        }
        // 소리 크기와 끄기는 계정 메뉴의 '전체 효과음', '전체 배경음'(sound-settings.js)이 정한다.
        get muted() { return !!window.SoundSettings?.muted('sfx'); }
        unlock() {
            if (this.muted) return;
            const Context = window.AudioContext || window.webkitAudioContext;
            if (Context && !this.context) this.context = new Context();
            if (this.context && this.context.state === 'suspended') this.context.resume().catch(() => {});
        }
        play(name, volume) {
            if (this.muted || !SOUNDS[name]) return;
            const sound = new Audio(SOUNDS[name]);
            sound.volume = volume == null ? .5 : volume;
            sound.play().catch(() => {});
        }
        hit() { this.play('hit' + Math.floor(Math.random() * 3), .48); }
        playBgm() {
            if (window.SoundSettings?.muted('bgm') || !state?.inField) return;
            const src = state.activeField?.bgmUrl || SOUNDS.bgm;
            if (this.bgm.getAttribute('src') !== src) this.bgm.src = src;
            this.bgm.play().catch(() => {});
        }
        stopBgm() { this.bgm.pause(); }
        fanfare(tier) {
            if (this.muted) return;
            this.unlock();
            if (!this.context) return;
            const now = this.context.currentTime;
            const notes = tier === 'mythic' ? [392, 523.25, 659.25, 783.99, 1046.5] : [329.63, 440, 554.37, 659.25];
            notes.forEach((frequency, index) => {
                const oscillator = this.context.createOscillator();
                const gain = this.context.createGain();
                oscillator.type = index % 2 ? 'triangle' : 'sine';
                oscillator.frequency.setValueAtTime(frequency, now + index * .09);
                gain.gain.setValueAtTime(.0001, now + index * .09);
                gain.gain.exponentialRampToValueAtTime(tier === 'mythic' ? .11 : .07, now + index * .09 + .025);
                gain.gain.exponentialRampToValueAtTime(.0001, now + index * .09 + .42);
                oscillator.connect(gain).connect(this.context.destination);
                oscillator.start(now + index * .09);
                oscillator.stop(now + index * .09 + .45);
            });
            const sweep=this.context.createOscillator(),sweepGain=this.context.createGain();
            sweep.type='sawtooth';sweep.frequency.setValueAtTime(tier==='mythic'?110:82,now);sweep.frequency.exponentialRampToValueAtTime(tier==='mythic'?880:660,now+.55);
            sweepGain.gain.setValueAtTime(.0001,now);sweepGain.gain.exponentialRampToValueAtTime(.045,now+.08);sweepGain.gain.exponentialRampToValueAtTime(.0001,now+.7);sweep.connect(sweepGain).connect(this.context.destination);sweep.start(now);sweep.stop(now+.72);
            const buffer=this.context.createBuffer(1,Math.floor(this.context.sampleRate*.32),this.context.sampleRate),data=buffer.getChannelData(0);for(let i=0;i<data.length;i++)data[i]=(Math.random()*2-1)*Math.pow(1-i/data.length,2);const noise=this.context.createBufferSource(),noiseGain=this.context.createGain();noise.buffer=buffer;noiseGain.gain.setValueAtTime(.075,now);noiseGain.gain.exponentialRampToValueAtTime(.0001,now+.32);noise.connect(noiseGain).connect(this.context.destination);noise.start(now);
        }
    }

    class FieldRenderer {
        constructor(canvas) {
            this.canvas = canvas;
            this.gl = canvas.getContext('webgl', { alpha: false, antialias: true, premultipliedAlpha: false });
            if (!this.gl) throw new Error('WebGL을 지원하지 않는 브라우저입니다.');
            this.textures = {};
            this.particles = [];
            this.effectSprites = [];
            this.recentEffects = new Map();
            this.playerUrl = '';
            this.frame = 0;
            this.last = performance.now();
            this.ambientAt = 0;
            this.attackAt = 0;
            this.attackKind = 'attack';
            this.targetHitUntil = 0;
            this.playerHitUntil = 0;
            this.impactUntil = 0;
            this.impactStarted = 0;
            this.impactCritical = false;
            this.impactSkill = false;
            this.impactX = .74;
            this.impactY = .54;
            this.holdState = null;
            this.backgroundUrl = ASSETS.background;
            this.encounterOpacity = 0;
            this.pillarUrl = ASSETS.pillar;
            this.monsterAtlasUrl = '';
            this.mobFlights = [];
            this.mobImpactIndex = 1;
            this.mobLastImpactIndex = 1;
            this.mobHiddenUntil = [];
            this.mobRespawnAt = 0;
            this.eliteIntro = null;
            this.mobReturnAt = 0;
            this.initGl();
            // 이펙트 그림을 장면 단위로 움직이는 연출 엔진. 만들 수 없으면 기존의 정적 그림 표시로 남는다.
            this.fx = combatFx && effectCatalog ? combatFx.create({ scene: canvas, muted: () => audio.muted }) : null;
            this.fxTarget = null;
            this.fxSkills = '';
            // 궁극기 컷씬 뒤에 장면을 시작할 시간(ms), 시전이 끝나는 시각, 장면이 시키는 몸짓.
            this.fxAfter = 0;
            this.castUntil = 0;
            this.poses = { me: { on: false, x: 0, y: 0, sx: 1, sy: 1, rot: 0, alpha: 1, flash: 0 }, foe: { on: false, x: 0, y: 0, sx: 1, sy: 1, rot: 0, alpha: 1, flash: 0 } };
            Object.entries(ASSETS).forEach(([name, url]) => this.loadTexture(name, url));
            if (!embedded) this.frame = requestAnimationFrame(time => this.render(time));
        }
        compile(type, source) {
            const shader = this.gl.createShader(type);
            this.gl.shaderSource(shader, source);
            this.gl.compileShader(shader);
            if (!this.gl.getShaderParameter(shader, this.gl.COMPILE_STATUS)) throw new Error(this.gl.getShaderInfoLog(shader));
            return shader;
        }
        initGl() {
            const gl = this.gl;
            const vertex = this.compile(gl.VERTEX_SHADER, `
                attribute vec2 aPosition; uniform vec4 uRect; uniform float uRotation; varying vec2 vUv;
                void main(){float c=cos(uRotation),s=sin(uRotation);vec2 p=vec2(aPosition.x*c-aPosition.y*s,aPosition.x*s+aPosition.y*c)*uRect.zw;vec2 w=uRect.xy+p;gl_Position=vec4(w.x*2.0-1.0,1.0-w.y*2.0,0.0,1.0);vUv=aPosition+0.5;}`);
            const fragment = this.compile(gl.FRAGMENT_SHADER, `
                precision mediump float; uniform sampler2D uTexture; uniform vec4 uColor; uniform vec4 uUvRect; uniform float uMode; uniform float uFlash; varying vec2 vUv;
                void main(){vec4 p;if(uMode<0.5){p=texture2D(uTexture,uUvRect.xy+vUv*uUvRect.zw);p.rgb*=uColor.rgb;p.a*=uColor.a;}else if(uMode<1.5){float d=length((vUv-.5)*2.0);p=vec4(uColor.rgb,(1.0-smoothstep(0.0,1.0,d))*uColor.a);}else if(uMode<2.5){float l=1.0-smoothstep(.025,.22,abs(vUv.y-.5));float e=smoothstep(0.0,.2,vUv.x)*smoothstep(0.0,.2,1.0-vUv.x);p=vec4(uColor.rgb,l*e*uColor.a);}else if(uMode<3.5){p=uColor;}else if(uMode<4.5){float d=length((vUv-.5)*2.0);float ring=1.0-smoothstep(.04,.16,abs(d-.7));float glow=(1.0-smoothstep(.55,1.0,d))*.22;p=vec4(uColor.rgb,max(ring,glow)*uColor.a);}else if(uMode<5.5){float taper=1.0-abs(vUv.y*2.0-1.0);float width=.018+.12*taper*taper;float bend=(vUv.y-.5)*.12;float blade=1.0-smoothstep(width,width+.035,abs(vUv.x-.5+bend));float edge=smoothstep(0.0,.14,vUv.y)*smoothstep(0.0,.14,1.0-vUv.y);p=vec4(uColor.rgb,blade*edge*uColor.a);}else if(uMode<6.5){vec4 t=texture2D(uTexture,vUv);float b=0.0;b+=texture2D(uTexture,vUv+vec2(.006,0.0)).a*3.0;b+=texture2D(uTexture,vUv-vec2(.006,0.0)).a*3.0;b+=texture2D(uTexture,vUv+vec2(0.0,.004)).a*3.0;b+=texture2D(uTexture,vUv-vec2(0.0,.004)).a*3.0;b+=texture2D(uTexture,vUv+vec2(.012,.008)).a*2.0;b+=texture2D(uTexture,vUv+vec2(-.012,.008)).a*2.0;b+=texture2D(uTexture,vUv+vec2(.012,-.008)).a*2.0;b+=texture2D(uTexture,vUv-vec2(.012,.008)).a*2.0;b+=texture2D(uTexture,vUv+vec2(.022,0.0)).a;b+=texture2D(uTexture,vUv-vec2(.022,0.0)).a;b+=texture2D(uTexture,vUv+vec2(0.0,.015)).a;b+=texture2D(uTexture,vUv-vec2(0.0,.015)).a;b+=texture2D(uTexture,vUv+vec2(.026,.018)).a*.7;b+=texture2D(uTexture,vUv+vec2(-.026,.018)).a*.7;b+=texture2D(uTexture,vUv+vec2(.026,-.018)).a*.7;b+=texture2D(uTexture,vUv-vec2(.026,.018)).a*.7;b/=24.8;float glow=pow(clamp(b,0.0,1.0),1.35)*(1.0-t.a*.72);p=vec4(uColor.rgb,glow*uColor.a);}else{vec4 t=texture2D(uTexture,vUv);float b=0.0;b+=texture2D(uTexture,vUv+vec2(.018,0.0)).a*2.0;b+=texture2D(uTexture,vUv-vec2(.018,0.0)).a*2.0;b+=texture2D(uTexture,vUv+vec2(0.0,.012)).a*2.0;b+=texture2D(uTexture,vUv-vec2(0.0,.012)).a*2.0;b+=texture2D(uTexture,vUv+vec2(.035,.024)).a;b+=texture2D(uTexture,vUv+vec2(-.035,.024)).a;b+=texture2D(uTexture,vUv+vec2(.035,-.024)).a;b+=texture2D(uTexture,vUv-vec2(.035,.024)).a;b+=texture2D(uTexture,vUv+vec2(.052,.036)).a*.6;b+=texture2D(uTexture,vUv+vec2(-.052,.036)).a*.6;b+=texture2D(uTexture,vUv+vec2(.052,-.036)).a*.6;b+=texture2D(uTexture,vUv-vec2(.052,.036)).a*.6;b/=14.4;float glow=pow(clamp(b,0.0,1.0),1.18)*(1.0-t.a*.88);p=vec4(uColor.rgb,glow*uColor.a);}p.rgb=mix(p.rgb,vec3(1.0),uFlash);if(p.a<.01)discard;gl_FragColor=p;}`);
            const program = gl.createProgram();
            gl.attachShader(program, vertex); gl.attachShader(program, fragment); gl.linkProgram(program);
            if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
            this.program = program;
            this.loc = {
                position: gl.getAttribLocation(program, 'aPosition'), rect: gl.getUniformLocation(program, 'uRect'),
                rotation: gl.getUniformLocation(program, 'uRotation'), texture: gl.getUniformLocation(program, 'uTexture'),
                color: gl.getUniformLocation(program, 'uColor'), uvRect: gl.getUniformLocation(program, 'uUvRect'),
                mode: gl.getUniformLocation(program, 'uMode'), flash: gl.getUniformLocation(program, 'uFlash')
            };
            this.buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-.5,-.5,.5,-.5,-.5,.5,.5,.5]), gl.STATIC_DRAW);
            this.white = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.white);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255,255,255,255]));
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.useProgram(program); gl.uniform1i(this.loc.texture, 0);
        }
        loadTexture(name, url, transparent) {
            const gl = this.gl;
            const previous = this.textures[name];
            const texture = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(transparent ? [0,0,0,0] : [8,12,24,255]));
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            const entry = this.textures[name] = { texture, aspect: 1, ready: false };
            if (previous && previous.texture) gl.deleteTexture(previous.texture);
            const image = new Image(); image.decoding = 'async';
            image.onload = () => {
                if (this.textures[name] !== entry) { gl.deleteTexture(texture); return; }
                gl.bindTexture(gl.TEXTURE_2D, texture); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
                gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
                entry.aspect = image.naturalWidth / Math.max(1, image.naturalHeight); entry.ready = true;
            };
            image.onerror = () => { entry.failed = true; };
            image.src = url;
        }
        setState(next) {
            if (!next?.inField || next.inField && !this.state?.inField) ultimateCutscene?.reset();
            ultimateCutscene?.prepare(next?.skills, next?.player?.cardName);
            if (next && next.player && next.player.spriteUrl && this.playerUrl !== next.player.spriteUrl) {
                this.playerUrl = next.player.spriteUrl; this.loadTexture('player', this.playerUrl);
            }
            if (next) {
                const active = next.activeField || next.currentField || (next.fields || []).find(field => field && field.name === next.fieldName);
                if (active) this.previewField(active);
            }
            this.state = next;
            this.syncFx(next);
        }
        // 연출 엔진에 곁에 둘 소환수와 미리 받아 둘 이펙트를 알린다.
        syncFx(next) {
            if (!this.fx) return;
            const inField = !!(next && next.inField);
            combatFx.companions(this.fx, 'me', inField && next.player && next.player.summons || [], { src: this.playerEffectPoint('actor'), dst: this.fxTarget || this.targetEffectPoint(next || {}, null, false) });
            // 천상 증강의 지속 상태(중첩, 소환수, 계절, 표식)를 곁에 그린다. 매 프레임 불리므로 바뀐 것이 없으면 바로 돌아온다.
            // 타마다 상태가 실려 온 사건(검무)은 춤이 끝날 때까지 그 타까지의 상태를 보인다.
            if (this.auraHold && performance.now() >= this.auraHold.until) this.auraHold = null;
            if (embedded && combatFx.augmentAuras) combatFx.augmentAuras(this.fx, inField && (this.auraHold ? this.auraHold.auras : next.augmentAuras) || null, this.augmentView || (this.augmentView = { clock: () => Date.now() + clockOffset, fig: () => this.augmentFigures() }));
            const names = inField ? (next.skills || []).map(skill => skill.name).join('|') : '';
            if (!names || names === this.fxSkills) return;
            this.fxSkills = names;
            const ids = ['combat:기본 공격', 'combat:치명타', 'combat:HP 회복', 'combat:MP 회복'];
            (next.skills || []).forEach(skill => ids.push(...effectCatalog.skillEffects(skill.name)));
            this.fx.preload(ids, embedded ? combatFx.commonSounds.concat(Object.values(waveSfx())) : combatFx.commonSounds);
        }
        // 천상 전투 화면에서 플레이어와 적의 몸이 차지하는 범위(화면 비율). 증강 연출이 머리 위, 발밑 같은 자리를 여기서 잡는다.
        augmentFigures() {
            const narrow = innerWidth < 700, me = this.fit('player', narrow ? .47 : .68, narrow ? .48 : .36), foe = this.paradiseTargetLayout(this.holdState || this.state || {});
            return { me: { x: narrow ? .24 : .25, top: .90 - me.height, bottom: .90, w: me.width }, foe: { x: foe.x, top: foe.bottom - foe.height, bottom: foe.bottom, w: foe.width } };
        }
        // 한 사건의 증강 장면은 한 번만 재생한다(타수마다 같은 신호가 다시 실려 오기 때문이다).
        freshAugments(effectIds, event) {
            const ids = effectIds || [];
            if (!embedded || !event || event.id == null || !ids.some(id => String(id).startsWith('augment:'))) return ids;
            const played = this.augmentPlayed || (this.augmentPlayed = new Map());
            if (!played.has(event.id)) { if (played.size > 16) played.delete(played.keys().next().value); played.set(event.id, new Set()); }
            const seen = played.get(event.id);
            return ids.filter(id => { if (!String(id).startsWith('augment:')) return true; if (seen.has(id)) return false; seen.add(id); return true; });
        }
        // 다른 연출에 실리지 못한 증강 신호(피해 없는 사건, 막아 낸 공격)를 재생한다.
        augmentRest(x, y, event, role) {
            if (!embedded || !this.fx || !event) return null;
            const ids = (event.triggeredEffectIds || []).filter(id => String(id).startsWith('augment:'));
            return ids.length ? this.playFx(x, y, ids, { role, event }) : null;
        }
        // 공격이 없는 순간의 증강 신호(action: 'augment'). 돌진도 수치도 없이 장면만 낸다.
        augmentCue(event, previous) {
            const actor = event.effectTarget === 'actor', point = actor ? this.playerEffectPoint('actor') : this.targetEffectPoint(previous, event, false);
            if (!actor) this.fxTarget = point;
            return this.augmentRest(point.x, point.y, event, actor ? 'actor' : 'target');
        }
        // 타마다 신호가 실려 온 사건에서 사건 전체에 묶인 증강 신호를 덜어 낸다. 증강 장면은 stageStrikes가 타마다 낸다.
        withoutAugments(event) {
            const plain = ids => Array.isArray(ids) ? ids.filter(id => !String(id).startsWith('augment:')) : ids;
            return Object.assign({}, event, { triggeredEffectIds: [], effectIds: plain(event.effectIds), hits: (event.hits || []).map(hit => hit && hit.effectIds ? Object.assign({}, hit, { effectIds: plain(hit.effectIds) }) : hit) });
        }
        // 타(strike)마다 그 타의 증강 장면과 지속 상태를 그 타가 닿는 시각에 낸다. 장면은 자기 타격점이 그 시각에 오도록 앞당겨 시작하고,
        // 0.1초 간격으로 겹치므로 모두 가벼운 곁장면(minor)으로 낸다. 춤이 끝나면 지속 상태 표시는 평소 상태로 돌아간다.
        stageStrikes(event, previous, strikeAt, point) {
            const strikes = event.strikes;
            this.auraHold = { until: performance.now() + strikeAt(strikes.length) + 160, auras: previous && previous.augmentAuras || null };
            strikes.forEach((strike, index) => {
                const at = strikeAt(index + 1);
                (strike && strike.cues || []).filter(id => String(id).startsWith('augment:')).forEach(id => {
                    const own = combatFx && combatFx.resolve && combatFx.resolve(id);
                    this.later(() => this.playFx(point.x, point.y, [id], { role: 'target', event, strike: true }), Math.max(0, at - (own && own.impact || 0) * 1000));
                });
                if (strike && strike.auras) this.later(() => { if (this.auraHold) this.auraHold.auras = strike.auras; }, at);
            });
        }
        // 천상의 2마리 전투: 쓰러진 적은 흰 빛으로 번져 위로 흩어지고, 다음 적은 그 빛 속에서 걸어 나온다.
        waveShift(soft) { this.fallAt = 0; this.fallKind = 0; this.fallBurst = false; this.fallBroke = false; this.auraHold = null; this.enterWait = !!soft; this.enterAt = 0; }
        waveSound(key, options) { const name = waveSfx()[key]; if (name && this.fx && this.fx.sound) this.fx.sound(name, options); }
        enemyStage(time, fit, texture) {
            const out = this.stageOut || (this.stageOut = {});
            out.x = 0; out.sx = 1; out.sy = 1; out.alpha = 1; out.flash = 0; out.rot = 0;
            if (this.fallAt && time >= this.fallAt) {
                const kind = this.fallKind || 0, beat = FALL_BEAT[kind], p = clamp((time - this.fallAt) / FALL_MS[kind], 0, 1), reel = Math.sin(Math.min(1, p / beat) * Math.PI / 2), rise = clamp((p - beat) / (1 - beat), 0, 1);
                if (!this.fallBurst) {
                    this.fallBurst = true;
                    this.waveSound('fall', { vol: .5, rate: 1.15 });
                    const top = fit.bottom - fit.height;
                    for (let i = 0; i < (reducedMotion ? 6 : kind ? 12 : 28); i++) { const s = .008 + Math.random() * .014; this.particle({ x: fit.x + (Math.random() - .5) * fit.width * .7, y: top + (.1 + Math.random() * .85) * fit.height, vx: (Math.random() - .5) * .04, vy: -.07 - Math.random() * .2, life: .45 + Math.random() * .5, maxLife: .95, width: s, height: s, gravity: -.08, color: i % 3 ? [1, .93, .74, .85] : [.76, .88, 1, .85], mode: 1, delay: .12 + Math.random() * .3 }); }
                    this.particle({ x: fit.x, y: fit.bottom - .012, life: .55, maxLife: .55, width: fit.width * .8, height: .05, grow: .7, gravity: 0, color: [1, .9, .64, .5], mode: 4, delay: .1 });
                }
                // 마지막 적: 멎은 한 박자가 지나면 흰 윤곽이 터지듯 부풀며 빛기둥과 빛조각으로 부서진다. 큰 적일수록 크게.
                if (kind && p >= beat && !this.fallBroke) {
                    this.fallBroke = true;
                    this.waveSound('end', { vol: kind > 1 ? .75 : .6 }); if (kind > 1) this.waveSound('endGrand', { vol: .5, rate: .85 });
                    const cy = fit.bottom - fit.height * .5;
                    this.particle({ x: fit.x, y: cy - fit.height * .1, life: .5, maxLife: .5, width: fit.width * (kind > 1 ? .5 : .36), height: fit.height * (kind > 1 ? 2 : 1.5), grow: .25, gravity: 0, color: [1, .95, .8, .75], mode: 5 });
                    for (let i = 0; i < kind; i++) this.particle({ x: fit.x, y: fit.bottom - .012, life: .6, maxLife: .6, width: fit.width * (.9 + i * .5), height: .055 + i * .03, grow: 1 + i * .5, gravity: 0, color: i ? [.76, .88, 1, .5] : [1, .9, .64, .6], mode: 4, delay: i * .1 });
                    if (!reducedMotion) for (let i = 0; i < (kind > 1 ? 48 : 30); i++) { const a = Math.random() * Math.PI * 2, v = .08 + Math.random() * (kind > 1 ? .34 : .24), streak = i % 4 === 0, s = .007 + Math.random() * .013; this.particle({ x: fit.x + Math.cos(a) * fit.width * .18, y: cy + Math.sin(a) * fit.height * .28, vx: Math.cos(a) * v, vy: Math.sin(a) * v - .1, life: .5 + Math.random() * .6, maxLife: 1.1, width: streak ? .04 + Math.random() * .04 : s, height: streak ? .004 : s, rotation: streak ? a : 0, gravity: -.06, color: i % 3 ? [1, .93, .74, .9] : [.76, .88, 1, .9], mode: streak ? 2 : 1 }); }
                }
                out.flash = clamp(p / .1, 0, 1) * (kind ? 1 : .9); out.alpha = kind ? (1 - rise) * (1 - rise) : 1 - rise * rise;
                if (!reducedMotion) {
                    if (kind) { out.x = p < beat ? Math.sin(time * .11) * .004 * reel : 0; out.sy = 1 + rise * (.16 + kind * .06); out.sx = 1 + rise * (.05 + kind * .05); }
                    else { out.x = .014 * reel; out.rot = -.045 * reel; out.sy = 1 + rise * .13; out.sx = 1 - rise * .2; }
                }
            } else if (this.enterWait) {
                // 다음 적의 그림이 준비된 순간부터 등장한다.
                if (texture && (texture.ready || texture.failed)) { this.enterWait = false; this.enterAt = time; this.enterDust = false; this.enterLanded = false; this.waveSound('arrive', { vol: .45, rate: 1.1 }); } else out.alpha = 0;
            }
            if (this.enterAt) {
                const p = clamp((time - this.enterAt) / WAVE_ENTER, 0, 1), ease = 1 - Math.pow(1 - p, 3), land = Math.sin(clamp((p - .5) / .5, 0, 1) * Math.PI);
                if (p >= 1) this.enterAt = 0;
                out.alpha = clamp(p * 2.6, 0, 1); out.flash = (1 - p) * (1 - p) * .85;
                if (p > .5 && !this.enterLanded) { this.enterLanded = true; this.waveSound('land', { vol: .6 }); }
                if (!reducedMotion) {
                    out.x = (1 - ease) * .12; out.sy = 1 - land * .05; out.sx = 1 + land * .035;
                    if (p > .5 && !this.enterDust) { this.enterDust = true; for (let i = 0; i < 10; i++) { const s = .012 + Math.random() * .016, dir = i % 2 ? 1 : -1; this.particle({ x: fit.x + dir * fit.width * (.12 + Math.random() * .25), y: fit.bottom - .012, vx: dir * (.04 + Math.random() * .09), vy: -.02 - Math.random() * .04, life: .4 + Math.random() * .25, maxLife: .65, width: s, height: s * .7, grow: 1.4, gravity: 0, color: [.86, .8, .68, .3], mode: 1 }); } }
                }
            }
            return out;
        }
        // 장면이 시전자와 대상에게 시키는 몸짓(돌진, 넉백, 번쩍임)을 읽는다. 장면이 없으면 제자리다.
        poseOf(tag) {
            const out = this.poses[tag], pose = this.fx ? this.fx.pose(tag) : null;
            out.on = !!pose;
            out.x = pose ? pose.nx : 0; out.y = pose ? pose.ny : 0; out.sx = pose ? pose.sx : 1; out.sy = pose ? pose.sy : 1;
            out.rot = pose ? pose.rot : 0; out.alpha = pose ? pose.alpha : 1; out.flash = pose ? pose.flash : 0;
            return out;
        }
        // 정적 그림 대신 연출 엔진으로 재생한다. 시전자와 대상의 자리를 함께 넘겨 장면이 둘 사이를 오가게 한다.
        playFx(x, y, effectIds, options) {
            const opts = options || {}, role = opts.role === 'actor' ? 'actor' : 'target', player = this.playerEffectPoint('actor');
            const foe = this.fxTarget || this.targetEffectPoint(this.holdState || this.state || {}, opts.event, false);
            const onPlayer = Math.abs(x - player.x) < .06;
            const src = role === 'actor' ? { x, y } : onPlayer ? foe : player;
            const dst = role === 'actor' ? (onPlayer ? foe : player) : { x, y };
            // 발밑 위치: 플레이어는 몸 중심에서 .19, 보스와 엘리트는 .28, 잡몹은 .2만큼 아래다(화면 단위).
            const display = this.holdState || this.state || {}, foeHalf = regularMode && display.phase === 'normal' ? .2 : .28, toFoe = dst === foe || role === 'target' && !onPlayer;
            const mine = role === 'actor' ? onPlayer : !onPlayer;
            if (!opts.strike) effectIds = this.freshAugments(effectIds, opts.event);
            const augments = embedded ? effectIds.filter(id => String(id).startsWith('augment:')).length : 0;
            return this.fx.play(effectIds, { limit: augments ? 3 + Math.min(3, augments) : undefined, role, src, dst, srcHalf: toFoe ? .19 : foeHalf, dstHalf: toFoe ? foeHalf : .19, scale: toFoe && foeHalf === .2 ? .72 : 1, event: opts.event, hit: opts.hit, minor: !!opts.strike, cool: opts.strike ? 0 : undefined, after: this.fxAfter, tags: mine ? { a: 'me', t: 'foe' } : { a: 'foe', t: 'me' } });
        }
        hitWindow(time) { return time >= (this.targetHitFrom || 0) && time < this.targetHitUntil; }
        previewField(field) {
            if (!field) return;
            const backgroundUrl = field.backgroundUrl || field.background || '';
            const monster = field.monster || {};
            if (monster.spriteUrl && monster.spriteUrl !== this.dummyUrl) { this.dummyUrl = monster.spriteUrl; this.loadTexture('dummy', monster.spriteUrl, true); }
            if (monster.eliteUrl && monster.eliteUrl !== this.eliteUrl) {
                this.eliteUrl = monster.eliteUrl;
                this.loadTexture('fieldElite', this.eliteUrl, true);
            }
            const atlasUrl = monster.atlasUrl || field.atlasUrl || '';
            if (backgroundUrl && backgroundUrl !== this.backgroundUrl) {
                this.backgroundUrl = backgroundUrl; this.loadTexture('background', backgroundUrl);
                this.encounterOpacity = 0;
            }
            this.showEncounterBackground = !!field.encounterBackgroundUrl;
            if (field.encounterBackgroundUrl && field.encounterBackgroundUrl !== this.encounterBackgroundUrl) {
                this.encounterBackgroundUrl = field.encounterBackgroundUrl;
                this.loadTexture('encounterBackground', field.encounterBackgroundUrl);
            }
            const pillarUrl = field.pillarUrl || ASSETS.pillar;
            if (this.pillarUrl !== pillarUrl) {
                this.pillarUrl = pillarUrl;
                this.loadTexture('pillar', pillarUrl, true);
            }
            if (atlasUrl && atlasUrl !== this.monsterAtlasUrl) {
                this.monsterAtlasUrl = atlasUrl; this.loadTexture('monsterAtlas', atlasUrl);
            }
        }
        later(callback, delay) {
            const targetId=this.state?.target?.id;
            setTimeout(()=>{if(!embedded||this.state?.target?.id===targetId)callback();},delay);
        }
        releaseHold() { this.holdState = null; }
        resize() {
            const dpr = Math.min(2, devicePixelRatio || 1), w = Math.max(1, Math.round(innerWidth * dpr)), h = Math.max(1, Math.round(innerHeight * dpr));
            if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; this.gl.viewport(0, 0, w, h); }
        }
        draw(entry, x, y, w, h, options) {
            const gl = this.gl, opts = options || {}, color = opts.color || [1,1,1,1], uv = opts.uv || [0,0,1,1];
            gl.useProgram(this.program); gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer); gl.enableVertexAttribArray(this.loc.position);
            gl.vertexAttribPointer(this.loc.position, 2, gl.FLOAT, false, 0, 0); gl.uniform4f(this.loc.rect, x, y, w, h);
            gl.uniform1f(this.loc.rotation, opts.rotation || 0); gl.uniform4f(this.loc.color, color[0], color[1], color[2], color[3] == null ? 1 : color[3]);
            gl.uniform4f(this.loc.uvRect, uv[0], uv[1], uv[2], uv[3]);
            gl.uniform1f(this.loc.mode, opts.mode || 0); gl.uniform1f(this.loc.flash, opts.flash || 0); gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, entry && entry.texture || this.white); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }
        fit(name, height, maxWidth) {
            const aspect = this.canvas.width / Math.max(1, this.canvas.height);
            let width = height * Number(this.textures[name] && this.textures[name].aspect || .7) / Math.max(.35, aspect);
            if (width > maxWidth) { height *= maxWidth / width; width = maxWidth; }
            return { width, height };
        }
        fitAtlas(height, maxWidth, rows) {
            const aspect = this.canvas.width / Math.max(1, this.canvas.height);
            const cellAspect = Number(this.textures.monsterAtlas && this.textures.monsterAtlas.aspect || 1) * Math.max(1, Number(rows || 4)) / 2;
            let width = height * cellAspect / Math.max(.35, aspect);
            if (width > maxWidth) { height *= maxWidth / width; width = maxWidth; }
            return { width, height };
        }
        paradiseTargetLayout(display) {
            const narrow = innerWidth < 700, sprite = display?.target?.sprite, mirror = ['mirror','moonDuel'].includes(display?.target?.kind);
            const height = narrow ? .60 : mirror ? .68 : .72, width = narrow ? .66 : mirror ? .36 : .40;
            const fit = typeof sprite === 'string' ? this.fit('dummy', height, width) : this.fitAtlas(height, width, sprite?.rows);
            return { ...fit, x: narrow ? .65 : .76, bottom: narrow ? .84 : .90 };
        }
        monsterUv(monster, elite) {
            const rows = Math.max(1, Number(monster && monster.rows || 4));
            const row = clamp(Number(monster && monster.row || 0), 0, rows - 1);
            return [elite ? .5 : 0, row / rows, .5, 1 / rows];
        }
        cover(name) {
            const sourceAspect=Number(this.textures[name]&&this.textures[name].aspect||1),canvasAspect=this.canvas.width/Math.max(1,this.canvas.height);
            return sourceAspect>canvasAspect?{width:sourceAspect/canvasAspect,height:1}:{width:1,height:canvasAspect/sourceAspect};
        }
        particle(p) {
            if (this.particles.length > 120 || (reducedMotion && this.particles.length > 24)) return;
            this.particles.push(Object.assign({x:.5,y:.5,vx:0,vy:0,life:.7,maxLife:.7,width:.014,height:.014,rotation:0,spin:0,gravity:.07,grow:0,delay:0,color:[1,.3,.2,1],mode:1}, p));
        }
        burst(x, y, color, count) {
            for (let i = 0; i < (reducedMotion ? 8 : count); i++) {
                const angle = Math.random() * Math.PI * 2, speed = .08 + Math.random() * .25;
                const spark = i % 3 === 0;
                this.particle({x,y,vx:Math.cos(angle)*speed,vy:Math.sin(angle)*speed,life:.45+Math.random()*.55,maxLife:1,width:spark?.045+Math.random()*.05:.008+Math.random()*.014,height:spark?.0035:.008+Math.random()*.014,spin:spark?angle:(Math.random()-.5)*5,color,mode:spark?2:1});
            }
        }
        effectTexture(effectId) {
            if (!effectCatalog) return null;
            const url = effectCatalog.assetUrl(effectId);
            if (!url) return null;
            const key = 'effect:' + effectId;
            if (!this.textures[key]) this.loadTexture(key, url, true);
            return key;
        }
        playEffectAssets(x, y, effectIds, options) {
            if (!effectCatalog) return;
            if (this.fx) return this.playFx(x, y, effectIds, options);
            const opts = options || {}, role = opts.role === 'actor' ? 'actor' : 'target', now = performance.now();
            if (this.recentEffects.size > 128) this.recentEffects.forEach((at, token) => { if (now - at > 5000) this.recentEffects.delete(token); });
            const candidates = effectCatalog.unique(effectIds || []).filter(effectId => {
                const token = role + ':' + Math.round(x * 20) + ':' + effectId;
                return now - Number(this.recentEffects.get(token) || 0) >= 760;
            });
            const visible = effectCatalog.presentationEffectIds ? effectCatalog.presentationEffectIds(candidates, opts.limit || 2) : candidates.slice(0, opts.limit || 2);
            visible.forEach((effectId, index) => {
                const key = this.effectTexture(effectId);
                if (!key) return;
                const profile = effectCatalog.motionProfile(effectId);
                const token = role + ':' + Math.round(x * 20) + ':' + effectId;
                this.recentEffects.set(token, now);
                this.effectSprites.push({ effectId, key, x, y, role, start: now + index * 80, duration: reducedMotion ? Math.max(320, profile.duration * .7) : profile.duration, profile });
            });
            this.effectSprites = this.effectSprites.slice(-8);
        }
        drawEffectAssets(time) {
            this.effectSprites = this.effectSprites.filter(sprite => {
                if (time < sprite.start) return true;
                const progress = (time - sprite.start) / Math.max(1, sprite.duration);
                if (progress >= 1) return false;
                const entry = this.textures[sprite.key];
                if (!entry || entry.failed) return false;
                if (!entry.ready) return true;
                const pulse = Math.sin(Math.min(1, progress) * Math.PI), profile = sprite.profile;
                const scale = (.72 + pulse * .3) * (profile.aura ? .92 + progress * .08 : 1);
                const alpha = clamp(Math.min(progress * 6, (1 - progress) * 2.8), 0, 1) * Number(profile.alpha || .5);
                const fit = this.fit(sprite.key, profile.size * scale, sprite.role === 'actor' ? .34 : .4);
                this.draw(entry, sprite.x, sprite.y - (profile.aura ? progress * .018 : 0), fit.width, fit.height, {
                    color: [1,1,1,alpha], rotation: profile.rotation * (1 - progress) + (profile.aura ? 0 : progress * .025)
                });
                return true;
            });
        }
        combatEffect(x, y, event, hit, originX) {
            if (embedded && event.skillName === '돌 던지기' && !event.dot) {
                const colors = { billiards:[.5,.82,.78,1], siege:[.79,.54,.29,1], tower:[.66,.71,.78,1], chance:[.9,.82,.54,1], element:[.95,.4,.19,1], orbit:[.62,.55,1,1], dig:[.55,.48,.37,1], guard:[.78,.8,.84,1], time:[.48,.69,1,1] };
                const tint = colors[event.stoneBranch] || [.72,.75,.8,1], primary = !hit?.presentationIndex;
                const impact = () => {
                    this.particle({x,y,life:.22,maxLife:.22,width:.055,height:.055,grow:1.5,gravity:0,color:[...tint.slice(0,3),.5],mode:4});
                    const count = reducedMotion ? 3 : primary ? event.stoneBranch === 'siege' ? 14 : 9 : 4;
                    for (let i=0;i<count;i++) { const a=Math.random()*Math.PI*2,s=.12+Math.random()*.16; this.particle({x,y,vx:Math.cos(a)*s,vy:Math.sin(a)*s-.12,life:.36,maxLife:.36,width:.006+Math.random()*.009,height:.008+Math.random()*.012,spin:(Math.random()-.5)*12,gravity:.7,color:i%2?tint:[.42,.44,.49,1],mode:3}); }
                };
                if (!primary || reducedMotion) impact();
                else {
                    const from=this.playerEffectPoint('actor'), duration=.28, dx=x-from.x, dy=y-from.y;
                    this.particle({x:from.x,y:from.y,vx:dx/duration,vy:dy/duration-.20,life:duration,maxLife:duration,width:event.stoneBranch==='siege'?.032:.02,height:event.stoneBranch==='siege'?.038:.025,spin:10.5,gravity:1.43,color:tint,mode:3});
                    this.later(impact,280);
                }
                return;
            }
            const effectIds = effectCatalog && effectCatalog.effectIdsFor
                ? effectCatalog.effectIdsFor(event, 'target', hit)
                : hit && hit.effectIds && hit.effectIds.length ? hit.effectIds : event && event.effectIds;
            if (this.fx) return this.playFx(x, y, effectIds, { role: 'target', event, hit });
            this.playEffectAssets(x, y, effectIds, { role: 'target' });
            const effect = combatEffectProfile(event, hit), color = ELEMENT_EFFECT_COLORS[effect.element] || [.35,.72,1,1];
            const count = reducedMotion ? 4 : 10;
            const ring = (ringColor, size, delay) => this.particle({x,y,life:.48,maxLife:.48,width:size,height:size,color:ringColor,mode:4,grow:.72,gravity:0,delay:delay||0});
            if (effect.kind === 'hit') { this.burst(x,y,[1,.2,.12,.68],14); return; }
            if (effect.kind === 'burn') {
                ring([1,.14,.02,.62],.1,0);
                for(let i=0;i<count;i++)this.particle({x:x+(Math.random()-.5)*.08,y:y+.055+Math.random()*.035,vx:(Math.random()-.5)*.025,vy:-.09-Math.random()*.13,life:.45+Math.random()*.35,maxLife:.8,width:.012+Math.random()*.016,height:.028+Math.random()*.035,color:i%3?[1,.16,.02,.66]:[1,.72,.08,.62],mode:i%4===0?5:1,gravity:-.025});
                return;
            }
            if (effect.kind === 'summon') {
                const origin = this.playerEffectPoint('actor'), fromX = Number.isFinite(originX) ? originX : origin.x, fromY = origin.y, dx=x-fromX, dy=y-fromY, distance=Math.sqrt(dx*dx+dy*dy);
                if(distance>.04)this.particle({x:(fromX+x)/2,y:(fromY+y)/2,life:.34,maxLife:.34,width:distance,height:.011,rotation:Math.atan2(dy,dx),color:[.25,1,.72,.55],mode:2,grow:.08,gravity:0});
                ring([.18,1,.68,.62],.11,0); ring([.4,.65,1,.48],.075,.08);
                this.burst(x,y,[.24,1,.72,.62],14);
                return;
            }
            if (effect.kind === 'equipment') {
                ring([1,.72,.12,.62],.095,0); ring([.82,.22,1,.5],.13,.07);
                for(let i=0;i<count;i++){const a=i/count*Math.PI*2;this.particle({x:x+Math.cos(a)*.08,y:y+Math.sin(a)*.08,vx:-Math.cos(a)*.09,vy:-Math.sin(a)*.09,life:.45,maxLife:.45,width:i%3===0?.05:.009,height:i%3===0?.003:.009,rotation:a,color:i%2?[1,.72,.12,.64]:[.8,.25,1,.58],mode:i%3===0?2:1,gravity:0});}
                return;
            }
            if (effect.kind === 'skill') {
                ring([color[0],color[1],color[2],.62],.115,0);
                for(let i=0;i<(reducedMotion?2:4);i++){const a=i*Math.PI/(reducedMotion?2:4)+.3;this.particle({x,y,life:.42,maxLife:.42,width:.16+Math.random()*.1,height:.005,rotation:a,color:i%2?[.65,.85,1,.55]:[color[0],color[1],color[2],.58],mode:2,grow:.18,gravity:0});}
                this.burst(x,y,[color[0],color[1],color[2],.6],12);
                return;
            }
            if (effect.element === '명') {
                ring([1,.88,.28,.62],.11,0);
                for(let i=0;i<(reducedMotion?3:7);i++)this.particle({x:x+(Math.random()-.5)*.11,y:y-.1+Math.random()*.05,life:.4,maxLife:.4,width:.13+Math.random()*.1,height:.005,rotation:Math.PI/2,color:[1,.9,.38,.6],mode:2,gravity:0,delay:i*.015});
            } else if (effect.element === '암') {
                ring([.55,.12,1,.62],.13,0);
                for(let i=0;i<count;i++){const a=Math.random()*Math.PI*2,r=.07+Math.random()*.08;this.particle({x:x+Math.cos(a)*r,y:y+Math.sin(a)*r,vx:-Math.cos(a)*.1,vy:-Math.sin(a)*.1,life:.5,maxLife:.5,width:.009,height:.009,color:[.62,.15,1,.6],mode:1,gravity:0});}
            } else if (effect.element === '수') {
                ring([.05,.7,1,.6],.1,0);
                for(let i=0;i<count;i++)this.particle({x:x+(Math.random()-.5)*.1,y:y-.05+Math.random()*.08,vx:(Math.random()-.5)*.08,vy:-.03-Math.random()*.08,life:.5,maxLife:.5,width:.007,height:.024,color:i%3?[.04,.68,1,.58]:[.55,.95,1,.6],mode:i%4===0?2:1,gravity:.18});
            } else {
                ring([1,.2,.03,.62],.105,0); this.burst(x,y,[1,.26,.04,.62],14);
            }
        }
        castEffect(x, y, event, role) {
            const side = role === 'target' ? 'target' : 'actor';
            const effectIds = effectCatalog && effectCatalog.effectIdsFor ? effectCatalog.effectIdsFor(event, side) : event && event.effectIds;
            if (!effectIds || !effectIds.length) return;
            if (this.fx) return this.playFx(x, y, effectIds, { role: side, event });
            this.playEffectAssets(x, y, effectIds, { role: side });
            const profile = combatEffectProfile(event, null), color = profile.kind === 'summon' ? [.2,1,.68,1] : ELEMENT_EFFECT_COLORS[profile.element] || [.38,.72,1,1];
            this.particle({x,y:y+.012,life:.48,maxLife:.48,width:.095,height:.095,color:[color[0],color[1],color[2],.42],mode:4,grow:.5,gravity:0});
            this.burst(x,y+.012,[color[0],color[1],color[2],.46],reducedMotion?4:7);
        }
        auraInfo(player) {
            const star=Number(player&&player.cardStar),tier=star>=11?11:star>=10?10:star>=9?9:0;
            return tier ? {color:CARD_AURA_COLORS[tier],job:player.cardType==='전직'} : null;
        }
  drawPlayerAura(player,x,y,fit,time) {
      const aura=this.auraInfo(player),texture=this.textures.player;
      if(!aura||!texture||!texture.ready)return;
      const color=aura.color,
        pulse=reducedMotion?.5:(Math.sin(time/(aura.job?300:520))+1)*.5,
        shimmer=reducedMotion?.5:(Math.sin(time/(aura.job?155:260)+1.2)+1)*.5,
        bright=[Math.min(1,color[0]*.72+.28),Math.min(1,color[1]*.72+.28),Math.min(1,color[2]*.72+.28),1],
        rgba=(source,alpha)=>[source[0],source[1],source[2],alpha],
        outerAlpha=(aura.job?.34:.25)+pulse*(aura.job?.2:.14),
        innerAlpha=(aura.job?.62:.46)+shimmer*(aura.job?.2:.14);
      this.draw(texture,x,y,fit.width,fit.height,{mode:7,color:rgba(color,outerAlpha)});
      this.draw(texture,x,y,fit.width,fit.height,{mode:6,color:rgba(bright,innerAlpha)});
  }
        regularField(display) {
            return display && (display.activeField || display.currentField || (display.fields || []).find(field => field && field.name === display.fieldName));
        }
        mobPositions(narrow) {
            return narrow
                ? [[.59,.72,.72],[.72,.66,.9],[.84,.73,.7],[.65,.82,.58],[.79,.83,.55],[.9,.82,.5]]
                : [[.57,.72,.68],[.67,.64,.88],[.78,.69,.78],[.88,.63,.86],[.61,.82,.52],[.73,.82,.56],[.84,.81,.52],[.94,.79,.46]];
        }
        playerEffectPoint(role) {
            const narrow = innerWidth < 700;
            if (embedded) return { x: narrow ? .24 : .25, y: .90 - this.fit('player', narrow ? .47 : .68, narrow ? .48 : .36).height * .60 };
            return { x: narrow ? .24 : .25, y: role === 'target' ? (narrow ? .64 : .61) : .64 };
        }
        targetEffectPoint(display, event, advanceMob) {
            const narrow = innerWidth < 700, phase = display && display.phase;
            if (embedded) {
                const fit = this.paradiseTargetLayout(display);
                return { x: fit.x, y: fit.bottom - fit.height * .60 };
            }
            if (phase === 'pillar') {
                const destroyed = event && event.pillarDestroyed;
                let index = destroyed === 0 || destroyed === 1 ? destroyed : -1;
                if (index < 0) {
                    const alive = display && display.target && display.target.pillars || [true, true];
                    index = alive[0] ? 0 : 1;
                }
                return { x: narrow ? (index ? .78 : .61) : (index ? .81 : .65), y: narrow ? .58 : .54 };
            }
            if (regularMode && phase === 'normal') {
                const positions = this.mobPositions(narrow), start = Math.abs(Number(this.mobImpactIndex || 0)) % positions.length, now = performance.now();
                let index = start;
                for (let offset = 0; offset < positions.length; offset++) {
                    const candidate = (start + offset) % positions.length;
                    if (Number(this.mobHiddenUntil[candidate] || 0) <= now) { index = candidate; break; }
                }
                const position = positions[index];
                if (advanceMob) {
                    this.mobLastImpactIndex = index;
                    this.mobImpactIndex = (index + 1) % positions.length;
                }
                return { x: position[0], y: position[1] - (narrow ? .07 : .085) * position[2] };
            }
            if (regularMode && phase === 'elite') return { x: narrow ? .75 : .76, y: narrow ? .57 : .52 };
            return { x: narrow ? .75 : .74, y: narrow ? .57 : .52 };
        }
        drawAtlasMonster(monster, elite, x, y, height, maxWidth, options) {
            if (elite && monster?.eliteUrl) {
                const fit = this.fit('fieldElite', height, maxWidth);
                this.draw(this.textures.fieldElite, x, y, fit.width, fit.height, options);
                return;
            }
            const entry = this.textures.monsterAtlas;
            if (!entry) return;
            const fit = this.fitAtlas(height, maxWidth, monster && monster.rows);
            const opts = Object.assign({}, options || {}, {uv:this.monsterUv(monster, elite)});
            this.draw(entry, x, y, fit.width, fit.height, opts);
        }
        scatterMobs(killedCount, strong) {
            if (!regularMode) return;
            const now = performance.now(), positions = this.mobPositions(innerWidth < 700);
            const killed = Math.max(0, Math.floor(Number(killedCount || 0)));
            const requested = strong ? Math.max(14, killed) : killed;
            const count = strong
                ? Math.min(reducedMotion ? 8 : 120, requested)
                : Math.min(killed, positions.length);
            if (count < 1) return;
            const impactIndex = Math.abs(Number(this.mobLastImpactIndex || 0)) % positions.length;
            const visibleSlots = positions.map((_, index) => (impactIndex + index) % positions.length)
                .filter(index => Number(this.mobHiddenUntil[index] || 0) <= now);
            const slots = strong
                ? Array.from({ length: count }, (_, index) => (impactIndex + index) % positions.length)
                : visibleSlots.slice(0, count);
            slots.forEach((slot, index) => {
                const start = positions[slot], side = index % 2 ? 1 : -1;
                this.mobFlights.push({
                    x:start[0]+(Math.random()-.5)*.035, y:start[1]+(Math.random()-.5)*.025,
                    vx:side*(strong?.34:.2)+side*Math.random()*(strong?.42:.28),
                    vy:-(strong?.58:.36)-Math.random()*(strong?.5:.34),
                    rotation:(Math.random()-.5)*.5, spin:side*(3+Math.random()*7),
                    scale:start[2]*(.72+Math.random()*.35), life:strong?1.45:1.18, maxLife:strong?1.45:1.18,
                    delay:Math.random()*(strong?.18:.09)
                });
                if (!strong) this.mobHiddenUntil[slot] = now + 780;
            });
            this.mobFlights = this.mobFlights.slice(-160);
            if (strong) this.mobRespawnAt = now + 2100;
        }
        startEliteIntro(killedCount) {
            const now = performance.now();
            this.scatterMobs(Math.max(18, Number(killedCount || 0)), true);
            this.eliteIntro = {start:now,duration:2200};
            this.mobReturnAt = 0;
            this.burst(.76,.56,[1,.08,.04,1],reducedMotion?24:96);
        }
        startMobReturn() {
            this.eliteIntro = null;
            this.mobFlights = [];
            this.mobHiddenUntil = [];
            this.mobRespawnAt = 0;
            this.mobReturnAt = performance.now();
            this.burst(.76,.57,[1,.72,.18,1],reducedMotion?20:70);
        }
        drawRegularMobs(display, time, narrow) {
            const field = this.regularField(display), monster = field && field.monster || {};
            const positions = this.mobPositions(narrow), returning = this.mobReturnAt > 0;
            const returnProgress = returning ? clamp((time-this.mobReturnAt)/1150,0,1) : 1;
            const settle = 1-Math.pow(1-returnProgress,3);
            const allHidden = time < this.mobRespawnAt && !returning;
            positions.forEach((position,index) => {
                const sway = reducedMotion ? 0 : Math.sin(time/(430+index*31)+index)*.005;
                const fromX = index%2 ? 1.18 : .42, fromY = .48+(index%3)*.15;
                const x = fromX+(position[0]-fromX)*settle;
                const y = fromY+(position[1]-fromY)*settle+sway;
                const slotReturnAt = Number(this.mobHiddenUntil[index] || 0);
                const slotHidden = time < slotReturnAt && !returning;
                const returnAt = allHidden ? this.mobRespawnAt : slotReturnAt;
                const alpha = allHidden || slotHidden ? clamp((time-(returnAt-220))/220,0,1) : clamp(returnProgress*2.4,0,1);
                const h = (narrow?.31:.37)*position[2];
                this.draw(null,x,y+.14*position[2],(narrow?.22:.15)*position[2],.055,{mode:1,color:[.05,.02,.01,.22*alpha]});
                this.drawAtlasMonster(monster,false,x,y,h,narrow?.24:.19,{color:[1,1,1,alpha]});
                if (slotReturnAt && time >= slotReturnAt) this.mobHiddenUntil[index] = 0;
            });
            if (returning && returnProgress >= 1) this.mobReturnAt = 0;
        }
        drawRegularElite(display, time, narrow) {
            const field = this.regularField(display), monster = field && field.monster || {}, intro = this.eliteIntro;
            let x=narrow?.75:.76,y=narrow?.62:.61,scale=1,alpha=1,introProgress=1,flash=this.hitWindow(time)?.85:0;
            if (intro) {
                const elapsed=time-intro.start,p=clamp((elapsed-420)/1250,0,1),ease=1-Math.pow(1-p,3);
                introProgress=p;
                scale=.28+.72*ease; y=-.08+(.69)*ease; alpha=clamp(p*3,0,1);
                if(elapsed>=intro.duration)this.eliteIntro=null;
            }
            this.draw(null,x,.81,narrow?.46:.34,.14,{mode:1,color:[1,.02,.04,.32*alpha]});
            this.drawAtlasMonster(monster,true,x+(flash?Math.sin(time*.18)*.007:0),y,(narrow?.76:.91)*scale,narrow?.54:.46,{flash,color:[1,1,1,alpha]});
            if(intro){const pulse=.65+.35*Math.sin(time/90);this.draw(null,x,.56,.58*scale,.58*scale,{mode:4,color:[1,.08,.03,.28*pulse*alpha*introProgress]});}
        }
        drawMobFlights(display, dt) {
            const field=this.regularField(display),monster=field&&field.monster||{};
            this.mobFlights=this.mobFlights.filter(flight=>{
                if(flight.delay>0){flight.delay-=dt;return true;}
                flight.life-=dt;if(flight.life<=0)return false;
                flight.x+=flight.vx*dt;flight.y+=flight.vy*dt;flight.vy+=1.18*dt;flight.rotation+=flight.spin*dt;
                const alpha=clamp(flight.life/flight.maxLife*2.3,0,1),h=(innerWidth<700?.29:.34)*flight.scale;
                this.drawAtlasMonster(monster,false,flight.x,flight.y,h,innerWidth<700?.24:.18,{rotation:flight.rotation,color:[1,1,1,alpha],flash:.12});
                return flight.y<1.3;
            });
        }
        // 소환수/지속 피해 틱: 플레이어 공격 모션 없이 대상 피격 연출만
        tickHit(previous, event) {
            const now = performance.now(), target = this.targetEffectPoint(previous, event, true), player = this.playerEffectPoint('actor');
            this.fxTarget = target;
            // 연출이 대상에 닿는 순간까지 피격 반응을 늦춘다.
            const played = this.combatEffect(target.x, target.y, event, event && event.hits && event.hits[0], player.x), lead = played ? played.delay : 0, at = now + lead;
            this.targetHitFrom = at; this.targetHitUntil = at + 360; this.impactStarted = at; this.impactUntil = at + 390; this.impactCritical = false; this.impactSkill = false;
            this.impactX = target.x; this.impactY = target.y;
            if (regularMode && previous && previous.phase === 'normal' && !event.eliteEncountered && Number(event && event.killedCount || 0) > 0) this.later(() => this.scatterMobs(event.killedCount, false), lead + 90);
            return lead;
        }
        receiveHit(hit, event) {
            const now = performance.now(), critical = !!(hit && hit.critical), destiny = !!(hit && hit.destiny);
            const player = this.playerEffectPoint('target'), target = this.targetEffectPoint(this.state || {}, event, false);
            const played = this.combatEffect(player.x,player.y,event?.actor==='enemy'?event:{action:'attack',effectElement:event&&event.receivedEffectElement||null},hit,target.x), lead = played ? played.delay : 0;
            this.playerHitFrom = now + lead; this.playerHitUntil = now + lead + (critical ? 440 : 320);
            if(!this.fx&&(critical||destiny))this.burst(player.x,player.y,destiny?[.72,.3,1,.65]:[1,.58,.14,.65],critical?14:10);
            return played;
        }
        animateEnemy(event, previous) {
            // 궁극기는 컷씬이 접힌 뒤에 장면을 시작한다.
            const cut = ultimateCutscene?.play(event, previous?.player?.cardName) || 0;
            const now = performance.now(), actor = this.targetEffectPoint(previous, event, false), target = this.playerEffectPoint('target');
            const audience = event.action === 'skill' ? effectCatalog?.skillTarget(event) : null;
            if (event.action !== 'tick') {
                this.enemyAttackAt = now;
                this.enemyAttackKind = audience === 'actor' ? 'buff' : event.action;
            }
            this.fxAfter = this.fx && cut > 0 ? Math.max(0, cut - 70) : 0;
            let lead = 0, cast = 0, times = null;
            const note = played => { if (played) { lead = Math.max(lead, played.delay); cast = Math.max(cast, played.cast || 0); if (played.hits) times = played.hits; } };
            if (event.action === 'skill' && (audience === 'actor' || audience === 'both')) note(this.castEffect(actor.x, actor.y, event, 'actor'));
            const hits = (event.receivedHits || []).filter(hit => hit.damage > 0);
            // 첫 타격의 장면을 바로 시작해 닿는 시각을 알아내고, 이어지는 타격은 장면이 정한 시각에 맞춘다.
            if (hits.length || event.received > 0) {
                note(this.receiveHit(hits[0] || { damage: event.received }, event));
                const at = index => times && index < times.length ? times[index] : (times ? times[times.length - 1] : lead) + (index - (times ? times.length - 1 : 0)) * 95;
                hits.slice(1).forEach((hit, index) => this.later(() => this.receiveHit(hit, event), at(index + 1)));
            } else if (event.action === 'skill' && audience !== 'actor') note(this.castEffect(target.x, target.y, event, 'target'));
            note(this.augmentRest(target.x, target.y, event, 'target'));
            this.fxAfter = 0;
            if (this.fx && event.action === 'skill') this.castUntil = now + cast;
            return { delay: lead, cast };
        }
        animate(event, previous) {
            // 궁극기는 컷씬이 먼저 나오고, 컷씬이 접힌 뒤에 이 사건의 장면을 시작한다.
            const cut = ultimateCutscene?.play(event, previous?.player?.cardName || this.state?.player?.cardName) || 0;
            // 타마다 신호와 상태가 실려 온 사건(검무): 증강 장면은 사건 전체가 아니라 그 타의 시각에 낸다.
            const dance = embedded && Array.isArray(event.strikes) && event.strikes.length ? event : null;
            if (dance) event = this.withoutAugments(event);
            this.fxAfter = this.fx && cut > 0 ? Math.max(0, cut - 70) : 0;
            const now = performance.now();
            const flight = embedded && event.skillName === '돌 던지기' && !reducedMotion ? 280 : 0;
            const skillAudience = event.action === 'skill' && effectCatalog && effectCatalog.skillTarget ? effectCatalog.skillTarget(event) : event.action === 'skill' ? 'target' : null;
            const player = this.playerEffectPoint('actor');
            // 광폭: 컷인이 도는 동안 시전자에게 점화 장면을 먼저 낸다. 스킬 장면은 그 뒤(fxAfter)에 시작한다.
            if (this.fx && cut > 0 && event.berserkCutscene) { const after = this.fxAfter; this.fxAfter = 0; this.playFx(player.x, player.y, ['berserk:ignite'], { role: 'actor', event: Object.assign({}, event, { cutMs: cut }) }); this.fxAfter = after; }
            this.attackAt = now; this.attackKind = skillAudience === 'actor' ? 'buff' : event.action || 'attack';
            const outgoingHits = Array.isArray(event.hits) ? event.hits.filter(hit => Number(hit && hit.damage || 0) > 0) : [];
            const receivedHits = Array.isArray(event.receivedHits) ? event.receivedHits.filter(hit => Number(hit && hit.damage || 0) > 0) : [];
            // 연출이 대상에 닿기까지 걸리는 시간(lead)만큼 피격 반응과 수치를 늦춘다. 천상의 돌 던지기는 자체 비행 시간(flight)을 따른다.
            let lead = 0, sound = false, cast = 0, hitTimes = null;
            const note = played => { if (played) { lead = Math.max(lead, played.delay); sound = sound || played.sound; cast = Math.max(cast, played.cast || 0); if (played.hits) hitTimes = played.hits; } };
            // 타수마다 수치와 피격 반응을 낼 시각(ms). 여러 번 때리는 장면은 장면이 정한 시각을 따르고, 그 밖의 줄은 타격 뒤에 잇따른다.
            // 타가 나뉜 사건은 타(strike)의 시각을 따른다: 장면이 정한 시각이 있으면 그것, 없으면 서버가 알려 준 간격이다. 한 타에 딸린 추가 타격은 바로 뒤에 붙는다.
            const strikeAt = k => hitTimes && hitTimes[k - 1] != null ? hitTimes[k - 1] : lead + (k - 1) * (Number(dance.strikeInterval) || 100);
            const strikeOf = index => Number(outgoingHits[index] && outgoingHits[index].strike) || 1;
            const hitAt = dance ? index => strikeAt(strikeOf(index)) + outgoingHits.slice(0, index).filter(hit => (Number(hit.strike) || 1) === strikeOf(index)).length * 45
                : index => !index || !hitTimes ? lead + index * 95 : index < hitTimes.length ? hitTimes[index] : hitTimes[hitTimes.length - 1] + (index - hitTimes.length + 1) * 95;
            const strikes = event.damage > 0 || outgoingHits.length > 0 || Number(event.killedCount || 0) > 0, aims = event.action === 'skill' && (skillAudience === 'target' || skillAudience === 'both');
            const target = strikes || aims ? this.targetEffectPoint(previous, event, true) : null;
            if (target) this.fxTarget = target;
            if (event.action === 'skill' && (skillAudience === 'actor' || skillAudience === 'both')) note(this.castEffect(player.x,player.y,event,'actor'));
            if (strikes) {
                note(this.combatEffect(target.x, target.y, event, outgoingHits[0], player.x));
                this.targetHitFrom = now + lead;
                this.targetHitUntil = now + lead + (event.criticalCount ? 520 : 360);
                this.impactStarted = now + flight + lead;
                this.impactUntil = now + flight + lead + (event.action === 'skill' ? 520 : 390);
                this.impactCritical = Number(event.criticalCount || 0) > 0;
                this.impactSkill = event.action === 'skill';
                this.impactX = target.x;
                this.impactY = target.y;
                if (event.criticalCount && !this.fx) this.burst(this.impactX,this.impactY,[1,.68,.12,.68],16);
                outgoingHits.slice(1).forEach((hit, index) => {
                    const presentationHit = Object.assign({}, hit, { presentationIndex: index + 1 });
                    this.later(() => this.tickHit(previous, Object.assign({},event,{hits:[presentationHit],damage:hit.damage,killedCount:0,eliteEncountered:false,eliteDefeated:false})), flight + hitAt(index + 1));
                });
            } else if (aims) note(this.castEffect(target.x,target.y,event,'target'));
            if (dance) this.stageStrikes(dance, previous, strikeAt, target || this.targetEffectPoint(previous, event, false));
            if (regularMode) {
                if (event.eliteEncountered) this.startEliteIntro(event.killedCount);
                else if (event.eliteDefeated) this.startMobReturn();
                else if (previous && previous.phase === 'normal' && Number(event.killedCount || 0) > 0) this.later(() => this.scatterMobs(event.killedCount, false), Math.max(lead + 90, hitAt(outgoingHits.length - 1) + 60));
            }
            const receivedDelay = flight + Math.max(lead + 80, hitAt(Math.max(0, outgoingHits.length - 1)) + 175);
            if (receivedHits.length) receivedHits.forEach((hit, index) => this.later(() => this.receiveHit(hit,event), receivedDelay + index * 95));
            else if (event.received > 0) this.later(() => this.receiveHit({ damage: event.received },event), receivedDelay);
            if (event.pillarDestroyed != null) {
                const pillar = this.targetEffectPoint(previous, event, false);
                this.burst(pillar.x, pillar.y, [1,.16,.05,1], 78);
                for(let i=0;i<18;i++) this.particle({x:pillar.x,y:pillar.y,vx:(Math.random()-.5)*.28,vy:-.1-Math.random()*.2,life:.7+Math.random()*.6,maxLife:1.3,width:.008+Math.random()*.018,height:.012+Math.random()*.025,spin:(Math.random()-.5)*8,color:[.32,.15,.09,1],mode:3});
            }
            if (event.cleared && previous) { this.holdState = JSON.parse(JSON.stringify(previous)); if (!regularMode && this.holdState.target) this.holdState.target.pillars = [false, false]; }
            if (embedded) { const point = this.fxTarget || this.targetEffectPoint(previous, event, false); this.augmentRest(point.x, point.y, event, 'target'); }
            this.fxAfter = 0;
            // 장면이 시전자를 직접 움직이는 스킬은 기본 돌진을 쉬게 한다. 기본 돌진은 타격 순간에 닿도록 늦춘다.
            // 적이 도중에 쓰러져 타가 줄면 춤도 그만큼 일찍 끝난다.
            if (dance && cast) cast = Math.min(cast, strikeAt(dance.strikes.length) + 430);
            if (this.fx && event.action === 'skill') this.castUntil = now + cast; else if (lead > 150) this.attackAt = now + lead - 150;
            return { delay: lead, sound: !!this.fx && sound, cut: !!this.fx && cut > 0, cast: event.action === 'skill' ? cast : 0, times: outgoingHits.map((hit, index) => hitAt(index)), receivedAt: receivedDelay, strikeTimes: dance ? dance.strikes.map((strike, index) => strikeAt(index + 1)) : null };
        }
        timeBurst(type) {
            const colors = { fever: [1,.25,.04,1], punch: [.1,.8,1,1], hit: [1,.75,.15,1], lucky: [.25,1,.45,1] };
            const color = colors[type] || colors.hit;
            this.burst(.74,.54,color,reducedMotion ? 12 : 48);
            for (let i=0;i<3;i++) this.particle({ x:.74,y:.54,life:.75,maxLife:.75,width:.18+i*.1,height:.18+i*.1,grow:2,gravity:0,color:color.slice(),mode:4,delay:i*.08 });
        }
        rewardBurst(tier) {
            const colors = tier === 'mythic' ? [[.2,.78,1,1],[.75,.32,1,1],[1,.8,.2,1]] : [[1,.1,.2,1],[1,.55,.1,1],[1,.8,.2,1]];
            for (let i=0;i<(reducedMotion?16:tier==='mythic'?100:60);i++) { const a=Math.random()*Math.PI*2,s=.07+Math.random()*.34; this.particle({x:.5,y:.48,vx:Math.cos(a)*s,vy:Math.sin(a)*s,life:.8+Math.random()*1.2,maxLife:2,width:.008+Math.random()*.018,height:.008+Math.random()*.028,spin:(Math.random()-.5)*5,color:colors[i%colors.length]}); }
        }
        recoveryBurst(event) {
            const player = this.playerEffectPoint('actor');
            this.playEffectAssets(player.x, player.y, event && event.effectIds, { role: 'actor' });
            if (this.fx) return;
            const hp=Number(event&&event.recoveredHp||0),mp=Number(event&&event.recoveredMp||0),colors=hp>0&&mp>0?[[.18,1,.5,1],[.2,.65,1,1]]:hp>0?[[.14,1,.42,1],[.7,1,.35,1]]:[[.18,.58,1,1],[.4,.85,1,1]];
            for(let i=0;i<(reducedMotion?8:18);i++){const a=Math.random()*Math.PI*2,s=.02+Math.random()*.08,color=colors[i%colors.length].slice();color[3]=.64;this.particle({x:player.x+(Math.random()-.5)*.055,y:player.y+.01+Math.random()*.09,vx:Math.cos(a)*s,vy:-.06-Math.random()*.12,life:.55+Math.random()*.5,maxLife:1.05,width:.006+Math.random()*.009,height:.006+Math.random()*.013,spin:(Math.random()-.5)*3,color,mode:i%4===0?2:1});}
        }
        render(time) {
            this.resize(); const gl = this.gl, dt = Math.min(.04, Math.max(0, (time-this.last)/1000)); this.last=time;
            gl.clearColor(.005,.01,.025,1); gl.clear(gl.COLOR_BUFFER_BIT);
            const bg = this.cover('background');
            this.draw(this.textures.background, .5, .5, bg.width, bg.height);
            if (this.textures.encounterBackground?.ready) {
                const step = reducedMotion ? 1 : dt / .8;
                this.encounterOpacity = clamp(this.encounterOpacity + (this.showEncounterBackground ? step : -step), 0, 1);
                if (this.encounterOpacity > 0) {
                    const fit = this.cover('encounterBackground');
                    const alpha = this.encounterOpacity;
                    this.draw(this.textures.encounterBackground, .5, .5, fit.width, fit.height, {color: [1, 1, 1, alpha * alpha * (3 - 2 * alpha)]});
                }
            }
            this.draw(null,.5,.5,1,1,{mode:3,color:[.01,.02,.05,regularMode&&!(this.state&&this.state.inField)?.38:.16]});
            const display = this.holdState || this.state || {}, narrow = innerWidth < 700, phase = display.phase || 'elite';
            const idle = reducedMotion ? 0 : Math.sin(time/520)*.005, progress=clamp((time-this.attackAt)/(this.attackKind==='skill'?620:430),0,1), lunge=this.attackKind==='buff'?0:progress<1?Math.sin(progress*Math.PI)*.12:0;
            const pm=this.poseOf('me'),pf=this.poseOf('foe');
            if (display.inField) {
                const playerFit=this.fit('player',embedded?(narrow?.47:.68):narrow?.62:.78,narrow?.48:.36), playerX=(narrow?.24:.25)+(pm.on||time<this.castUntil?0:lunge)+pm.x,playerY=embedded?.90-playerFit.height/2-idle:narrow?.68:.66-idle;
                if (embedded) {
                    const enemyProgress=clamp((time-(this.enemyAttackAt??-10000))/(this.enemyAttackKind==='skill'?620:430),0,1);
                    const enemyLunge=reducedMotion||this.enemyAttackKind==='buff'?0:Math.sin(enemyProgress*Math.PI)*.12;
                    const target=display.target||{},sprite=target.sprite,fit=this.paradiseTargetLayout(display),hit=this.hitWindow(time),es=this.enemyStage(time,fit,typeof sprite==='string'?this.textures.dummy:this.textures.monsterAtlas),x=es.x+fit.x-(pf.on||time<this.castUntil?0:enemyLunge)+pf.x+(hit&&!reducedMotion?Math.sin(time*.12)*.006:0);
                    const opts={flash:Math.max(hit?(this.fx?.42:.65):0,pf.flash*.85,es.flash),color:[1,1,1,pf.alpha*es.alpha],rotation:pf.rot+es.rot,uv:['mirror','moonDuel'].includes(target.kind)?[1,0,-1,1]:[0,0,1,1]},fy=fit.bottom-fit.height*pf.sy*es.sy/2+pf.y,fw=fit.width*pf.sx*es.sx,fh=fit.height*pf.sy*es.sy;
                    if(typeof sprite==='string')this.draw(this.textures.dummy,x,fy,fw,fh,opts);
                    else if(sprite)this.draw(this.textures.monsterAtlas,x,fy,fw,fh,{...opts,uv:this.monsterUv(sprite,sprite.column===1)});
                } else if (trainingMode) {
                    const fit=this.fit('dummy',narrow?.55:.66,narrow?.42:.34),hit=this.hitWindow(time);
                    this.draw(null,.76,.82,fit.width,.1,{mode:1,color:[.1,.05,.01,.36]});
                    this.draw(this.textures.dummy,.76+pf.x+(hit?Math.sin(time*.12)*.008:0),(narrow?.64:.62)+pf.y+fit.height*(1-pf.sy)/2,fit.width*pf.sx,fit.height*pf.sy,{uv:[1,0,-1,1],rotation:pf.rot+(hit?Math.sin(time*.05)*.035:0),flash:Math.max(hit?.65:0,pf.flash*.85),color:[1,1,1,pf.alpha]});
                } else if (regularMode) {
                    if (phase === 'elite') this.drawRegularElite(display,time,narrow);
                    else this.drawRegularMobs(display,time,narrow);
                    this.drawMobFlights(display,dt);
                } else if (phase === 'pillar') {
                    const alive = display.target && display.target.pillars || [true,true];
                    [0,1].forEach(index => { if (!alive[index]) return; const x=narrow?(index?.78:.61):(index?.81:.65), fit=this.fit('pillar',narrow?.48:.62,narrow?.34:.25),hit=this.hitWindow(time)&&Math.abs(x-this.impactX)<.11; this.draw(null,x,.78,fit.width*.9,.12,{mode:1,color:[1,.08,.02,.25]}); this.draw(this.textures.pillar,x+(hit?Math.sin(time*.16)*.008:0),.62+idle,fit.width,fit.height,{flash:hit?.85:0}); });
                } else {
                    const fit=this.fit('fieldElite',narrow?.72:.88,narrow?.5:.44),hit=this.hitWindow(time); this.draw(null,narrow?.75:.74,.8,narrow?.43:.32,.13,{mode:1,color:[1,.04,.12,.24]}); this.draw(this.textures.fieldElite,(narrow?.75:.74)+pf.x+(hit?Math.sin(time*.18)*.006:0),(narrow?.62:.61+idle)+pf.y+fit.height*(1-pf.sy)/2,fit.width*pf.sx,fit.height*pf.sy,{rotation:pf.rot,flash:Math.max(hit?.85:0,pf.flash*.85),color:[1,1,1,(display.inField?1:.82)*pf.alpha]});
                }
                // 좁은 화면이나 돌진 중 겹쳐도 플레이어가 몬스터 앞에 보이도록 마지막에 그린다.
                if(pm.alpha>.5&&!pm.rot)this.drawPlayerAura(display.player,playerX,playerY+pm.y,playerFit,time);
                this.draw(null,playerX,.83,narrow?.4:.27,.11,{mode:1,color:[.08,.45,1,.25*pm.alpha]});
                this.draw(this.textures.player,playerX,playerY+pm.y+playerFit.height*(1-pm.sy)/2,playerFit.width*pm.sx,playerFit.height*pm.sy,{rotation:pm.rot,color:[1,1,1,pm.alpha],flash:Math.max(pm.flash*.85,time>=(this.playerHitFrom||0)&&time<this.playerHitUntil?.75:0)});
            }
            if(!this.fx&&display.inField&&time>=this.impactStarted&&time<this.impactUntil){const p=clamp((time-this.impactStarted)/Math.max(1,this.impactUntil-this.impactStarted),0,1),pulse=Math.sin(p*Math.PI),fit=this.fit('impact',(this.impactSkill?.36:.3)*(.76+pulse*.28),this.impactSkill?.32:.26),alpha=Math.pow(1-p,.5)*.68;this.draw(this.textures.impact,this.impactX,this.impactY,fit.width,fit.height,{color:[1,1,1,alpha],rotation:(this.impactSkill?-.06:.06)+p*.035});if(this.impactCritical)this.draw(this.textures.impact,this.impactX-.008,this.impactY+.008,fit.width*.66,fit.height*.66,{color:[1,.86,.52,alpha*.55],rotation:-.75});}
            this.drawEffectAssets(time);
            if (time>this.ambientAt) { this.ambientAt=time+(reducedMotion?500:170); this.particle({x:Math.random()<.5?.04:.96,y:.55+Math.random()*.4,vx:(Math.random()-.5)*.01,vy:-.025,life:3,maxLife:3,width:.005+Math.random()*.008,height:.005+Math.random()*.008,color:Math.random()<.5?[.4,.2,1,.55]:[1,.15,.25,.5]}); }
            this.particles=this.particles.filter(p=>{if(p.delay>0){p.delay-=dt;return true;}p.life-=dt;if(p.life<=0)return false;p.x+=p.vx*dt;p.y+=p.vy*dt;p.vy+=p.gravity*dt;p.rotation+=p.spin*dt;const progress=1-p.life/p.maxLife,scale=1+p.grow*progress,c=p.color.slice();c[3]*=clamp(p.life/p.maxLife*2.4,0,1);this.draw(null,p.x,p.y,p.width*scale,p.height*scale,{mode:p.mode,color:c,rotation:p.rotation});return true;});
            if (!embedded) this.frame=requestAnimationFrame(next=>this.render(next));
        }
    }

    class Hud {
        constructor(canvas) {
            this.canvas=canvas;this.ctx=canvas.getContext('2d');this.regions=[];this.images=new Map();this.flashUntil=0;this.flashDuration=1;this.shakeUntil=0;this.banner=null;this.bannerSub='';this.bannerUntil=0;this.pops=DamageNumbers.create({reducedMotion});this.rewardStarted=0;this.bossLagHp=null;this.bossKey='';this.entryTransition=null;this.consumableMenu=false;this.consumablePage=0;this.fieldPage=0;if(!embedded)this.frame=requestAnimationFrame(()=>this.draw());
            canvas.addEventListener('pointerdown',event=>{audio.unlock();this.pointer={x:event.clientX,y:event.clientY,id:event.pointerId};canvas.setPointerCapture(event.pointerId);});
            canvas.addEventListener('pointerup',event=>{if(!this.pointer||this.pointer.id!==event.pointerId)return;const hit=this.regions.slice().reverse().find(r=>event.clientX>=r.x&&event.clientX<=r.x+r.w&&event.clientY>=r.y&&event.clientY<=r.y+r.h);this.pointer=null;if(hit&&!busy)hit.action();});
            canvas.addEventListener('pointercancel',()=>{this.pointer=null;});
        }
        resize(){const dpr=Math.min(2,devicePixelRatio||1),w=Math.round(innerWidth*dpr),h=Math.round(innerHeight*dpr);if(this.canvas.width!==w||this.canvas.height!==h){this.canvas.width=w;this.canvas.height=h;this.canvas.style.width=innerWidth+'px';this.canvas.style.height=innerHeight+'px';}this.ctx.setTransform(dpr,0,0,dpr,0,0);return{w:innerWidth,h:innerHeight};}
        image(url){if(!url)return null;if(!this.images.has(url)){const img=new Image();img.decoding='async';img.src=url;this.images.set(url,img);}const img=this.images.get(url);return img.complete&&img.naturalWidth?img:null;}
        text(value,x,y,size,weight,align,color,maxWidth,nickname){const c=this.ctx;c.font=(weight||700)+' '+size+'px Pretendard, sans-serif';c.textAlign=align||'left';c.textBaseline='middle';c.fillStyle=color||'#fff';const draw=()=>{if(maxWidth)c.fillText(String(value||''),x,y,maxWidth);else c.fillText(String(value||''),x,y);};if(nickname&&window.NicknameColors)window.NicknameColors.draw(c,nickname,draw);else draw();}
        gameText(value,x,y,size,align,color,maxWidth){const c=this.ctx;c.font='400 '+size+'px "Black Han Sans", Pretendard, sans-serif';c.textAlign=align||'center';c.textBaseline='middle';c.fillStyle=color||'#fff';if(maxWidth)c.fillText(String(value||''),x,y,maxWidth);else c.fillText(String(value||''),x,y);}
        line(x1,y1,x2,y2,color,width){const c=this.ctx;c.beginPath();c.moveTo(x1,y1);c.lineTo(x2,y2);c.strokeStyle=color;c.lineWidth=width||1;c.stroke();}
        cutPath(x,y,w,h,cut){const c=this.ctx,k=Math.min(cut||7,w*.2,h*.35);c.beginPath();c.moveTo(x+k,y);c.lineTo(x+w,y);c.lineTo(x+w,y+h-k);c.lineTo(x+w-k,y+h);c.lineTo(x,y+h);c.lineTo(x,y+k);c.closePath();}
        panel(x,y,w,h,accent,solid){const c=this.ctx,g=c.createLinearGradient(x,y,x,y+h);g.addColorStop(0,solid?'rgba(26,29,36,.98)':'rgba(18,21,28,.91)');g.addColorStop(1,solid?'rgba(8,10,14,.99)':'rgba(6,8,13,.82)');this.cutPath(x,y,w,h,9);c.fillStyle=g;c.fill();c.strokeStyle=accent||'rgba(92,100,116,.72)';c.lineWidth=1;c.stroke();this.line(x+10,y+.5,x+Math.min(w*.44,150),y+.5,accent||'rgba(232,176,75,.72)',2);this.line(x+w-14,y+h-.5,x+w-3,y+h-11,accent||'rgba(232,176,75,.45)',1);}
        region(x,y,w,h,action,label){this.regions.push({x,y,w,h,action,label:label||'전투 조작'});}
        bar(x,y,w,h,value,max,color,lagValue,shield=0){const c=this.ctx;max=Math.max(Number(max||1),Number(value||0)+shield);this.cutPath(x,y,w,h,3);c.fillStyle='rgba(0,0,0,.8)';c.fill();if(lagValue!=null){const lag=w*ratio(lagValue,max);if(lag>0){this.cutPath(x,y,lag,h,3);c.fillStyle='rgba(240,176,75,.62)';c.fill();}}const fill=w*ratio(value,max);if(fill>0){this.cutPath(x,y,fill,h,3);const g=c.createLinearGradient(x,y,x+w,y);g.addColorStop(0,color);g.addColorStop(1,color==='#b92d2d'?'#f25b42':'#37a4ec');c.fillStyle=g;c.fill();}if(shield>0){c.save();this.cutPath(x,y,w,h,3);c.clip();c.fillStyle='rgba(225,240,255,.94)';c.fillRect(x+fill,y,w*ratio(shield,max),h);c.restore();}this.cutPath(x,y,w,h,3);c.strokeStyle='rgba(255,255,255,.24)';c.lineWidth=1;c.stroke();this.line(x+2,y+2,x+Math.max(2,fill-2),y+2,'rgba(255,255,255,.28)',1);}
        actionButton(x,y,w,h,opts){
            const c=this.ctx,o=opts||{},kind=o.kind||'skill',disabled=!!o.disabled;
            this.cutPath(x,y,w,h,kind==='attack'?12:7);const g=c.createLinearGradient(x,y,x,y+h);
            if(kind==='rage'){g.addColorStop(0,'#cb511e');g.addColorStop(1,'#682017');}
            else if(kind==='attack'){g.addColorStop(0,disabled?'#3d3233':'#dd5a4e');g.addColorStop(.55,disabled?'#282327':'#9e241e');g.addColorStop(1,'#42100d');}
            else if(kind==='gold'){g.addColorStop(0,disabled?'#34312c':'#f0c56e');g.addColorStop(1,disabled?'#1b1b1d':'#a85f12');}
            else{g.addColorStop(0,disabled?'#272b32':'#252b36');g.addColorStop(1,disabled?'#15171c':'#11151d');}
            c.fillStyle=g;c.fill();c.strokeStyle=disabled?'rgba(100,105,115,.48)':kind==='attack'?'rgba(255,170,155,.85)':kind==='gold'?'rgba(255,225,154,.9)':'rgba(232,176,75,.58)';c.lineWidth=1;c.stroke();
            if(!disabled)this.line(x+8,y+1,x+w*.55,y+1,kind==='attack'?'rgba(255,210,190,.72)':'rgba(232,176,75,.75)',2);
            if(o.key)this.text(o.key,x+7,y+9,8,800,'left',disabled?'#656a74':'#b9ad92');
            // 다른 카드에서 빌려 온 스킬(천상 두 가지 정체성)은 그 카드 이름을 오른쪽 위에 작게 붙인다.
            if(o.tag)this.text(o.tag,x+w-6,y+9,8,800,'right',disabled?'#6f6880':'#c9a8ff',w-22);
            const labelX=x+w*(Number(o.labelRatio)||.5),labelY=y+h*(Number(o.labelYRatio)||(o.sub?.42:.51)),labelSize=kind==='gold'?19:kind==='attack'?18:Math.min(13,Math.max(10,w*.16)),labelColor=disabled?'#747982':kind==='gold'?'#261704':'#f4f1e8';
            // 광폭 버튼: 글자 대신 원형 충전 계기를 그리고, 스킬 이름은 그 아래에 작게 둔다.
            // 이름이 한 줄에 안 들어가면 두 줄로 쓰고, 그만큼 계기를 줄여 위로 올린다.
            const rageLines=o.rage&&effectCatalog&&effectCatalog.rageLabelLines?effectCatalog.rageLabelLines(c,o.label,w-8):[o.label],twoLines=rageLines.length>1,dialY=y+h*(twoLines?.37:.44);
            const dialR=Math.min(w*.34,h*(twoLines?.27:.33)),dial=o.rage&&effectCatalog&&effectCatalog.drawRageDial?effectCatalog.drawRageDial(c,x+w/2,dialY,dialR,o.rage,o.now,{wait:o.wait,dim:disabled&&!(o.rage.activeUntil>o.now)}):null;
            if(dial){this.gameText(effectCatalog.rageDialText(dial),x+w/2,dialY+1,dial.ready?dialR*.6:dialR*.74,'center',dial.active?'#fff3c4':dial.ready?'#ffe9a8':'#f4f1e8',dialR*1.5);rageLines.forEach((line,i)=>this.text(line,x+w/2,y+h-(twoLines?16-i*9:8),twoLines?8:9,800,'center',disabled&&!dial.active?'#8f949e':'#f4f1e8',w-8));}
            else if(kind==='gold'||kind==='attack')this.gameText(o.label,labelX,labelY,labelSize,'center',labelColor,w-12);else this.text(o.label,labelX,labelY,labelSize,900,'center',labelColor,w-12);
            if(o.sub&&!dial)this.text(o.sub,labelX,y+h*.72,9,700,'center',disabled?'#626771':kind==='gold'?'#3e290c':'#9da5b3',w-10);
            if(o.cooldown>0){this.cutPath(x,y,w,h,kind==='attack'?12:7);c.fillStyle='rgba(0,0,0,.64)';c.fill();this.gameText(o.cooldown<10?o.cooldown.toFixed(1):Math.ceil(o.cooldown),x+w/2,y+h/2,16,'center','#ffe28a');}
            if(!disabled)this.region(x,y,w,h,o.action,o.label);
        }
        topControls(w){const p=w<650?12:22,bw=42,bh=34;this.panel(p,p,bw,bh,'rgba(170,180,194,.45)');this.line(p+25,p+9,p+15,p+17,'#e4e8ed',2);this.line(p+15,p+17,p+25,p+25,'#e4e8ed',2);this.region(p,p,bw,bh,()=>backOrLeave());}
        bossHud(w){
            if(!state||!state.inField)return;
            const narrow=w<650,bw=Math.min(narrow?w-120:720,w*.72),x=(w-bw)/2,y=embedded?(state.paradiseRelics&&w>=700?120:78):narrow?13:16;
            if(regularMode&&state.phase==='normal'){
                const field=state.activeField||state.currentField||{},kills=Number(state.killCount||0),progress=Math.min(100,kills);
                this.text(field.name||state.fieldName||'일반 필드',w/2,y+9,narrow?16:20,900,'center','#f7f2e8');
                this.text(dailyMode?number(kills)+' / '+number(state.daily.target)+'마리 · 일일 던전':'누적 처치 '+number(kills)+'마리'+(kills>=100?' · 엘리트 조우 가능':''),w/2,y+27,9,800,'center',kills>=100?'#ffb36b':'#e8b04b');
                this.bar(x,y+38,bw,narrow?12:15,dailyMode?kills:progress,dailyMode?state.daily.target:100,'#b87924');
                return;
            }
            const real=state.target||{},key=state.phase+':'+real.maxHp,held=this.targetHold&&performance.now()<this.targetHold.until&&this.bossKey===key;
            // 연출이 닿기 전에는 맞기 전의 체력을 보인다.
            const target=held?Object.assign({},real,{hp:Math.max(Number(real.hp||0),this.targetHold.hp)}):real;
            if(this.bossKey!==key){this.bossKey=key;this.bossLagHp=Number(target.hp||0);}
            this.bossLagHp+=(Number(target.hp||0)-this.bossLagHp)*.055;
            const meta=embedded?[({normal:'',elite:'엘리트',boss:'보스',judge:'심판자',mirror:'거울',moonDuel:'월야섬',rift:'균열',final:'수문장'}[target.kind]||''),target.wave?target.wave.index+' / '+target.wave.total:''].filter(Boolean).join('  '):trainingMode?({normal:'일반',elite:'엘리트',boss:'보스'}[target.kind]+' · 방어력 '+number(target.def)):state.phase==='pillar'?'결계 기둥 '+(target.pillars||[]).filter(Boolean).length+' / 2':regularMode?'엘리트 몬스터':'';
            // 천상의 다음 적: 이전 이름이 밀려 올라가며 새 이름으로 바뀌고, 체력 막대가 차오른다.
            const swapAge=embedded&&this.waveSwap?(performance.now()-this.waveSwap.at)/WAVE_ENTER:1,swap=swapAge<1?1-Math.pow(1-clamp(swapAge,0,1),3):1;
            if(swap<1){const c=this.ctx;c.save();c.globalAlpha=clamp(1-swapAge*2.6,0,1);this.text(this.waveSwap.name,w/2,y+9-swap*12,narrow?16:20,900,'center','#f7f2e8');c.globalAlpha=clamp(swapAge*2.2-.35,0,1);this.text(target.name||'엘리트',w/2,y+9+(1-swap)*12,narrow?16:20,900,'center','#f7f2e8');if(meta)this.text(meta,w/2,y+27,9,800,'center','#ffe3a0');c.restore();this.bossLagHp=Number(target.hp||0)*swap;}
            else{
            this.text(target.name||'엘리트',w/2,y+9,narrow?16:20,900,'center','#f7f2e8');
            if(meta)this.text(meta,w/2,y+27,9,800,'center',regularMode?'#ff8b78':'#e8b04b');
            }
            const by=y+(meta?38:28),bh=narrow?15:19;this.bossRect={x,y:by,w:bw,h:bh};
            const guard=effectCatalog.shieldAmount(target,Date.now()+clockOffset);
            this.bar(x,by,bw,bh,target.hp*swap,target.maxHp,'#b92d2d',this.bossLagHp,guard);
            this.text(number(swap<1?Math.round(target.hp*swap):target.hp)+(guard>0?' +'+number(guard):'')+' / '+number(target.maxHp),w/2,by+bh/2,narrow?9:11,800,'center','#fff');
        }
        playerHud(w,h){if(!state||!state.inField)return;const mobile=w<650||h<520,landscape=h<520&&w>=650,pw=mobile?Math.min(238,w*.61):304,orderHeight=state.player.attackOrder?28:0,ph=(mobile?84:94)+orderHeight,x=landscape?w-pw-12:mobile?12:24,y=mobile?(embedded?156:72):h-178-orderHeight-(embedded?50:0);this.playerRect={x,y,w:pw,h:ph};this.panel(x,y,pw,ph,'rgba(232,176,75,.58)');const portrait=this.image(state.player.cardImageUrl),ps=mobile?50:58,px=x+8,py=y+8,infoX=px+ps+9,infoRight=x+pw-9,infoW=infoRight-infoX;this.ctx.save();this.cutPath(px,py,ps,ps,6);this.ctx.clip();if(portrait)this.ctx.drawImage(portrait,px,py,ps,ps);else{this.ctx.fillStyle='#11141b';this.ctx.fillRect(px,py,ps,ps);}this.ctx.restore();this.cutPath(px,py,ps,ps,6);this.ctx.strokeStyle='rgba(232,176,75,.72)';this.ctx.stroke();this.text(state.player.name,infoX,y+16,mobile?13:15,900,'left','#fff5df',infoW-40,state.player.name);this.text('Lv.'+number(state.player.level),infoRight,y+16,8,800,'right','#e8c784');const cardLabel=state.player.cardFormatted||[state.player.cardSkin,state.player.cardName].filter(Boolean).join(' ');this.text(cardLabel,infoX,y+34,mobile?8:10,700,'left','#aeb4bf',infoW);const hpTextY=y+(mobile?48:52),hpBarY=y+(mobile?54:59),mpTextY=y+(mobile?65:71),mpBarY=y+(mobile?71:78);const guard=window.CombatEffects.shieldAmount(state.player,Date.now()+clockOffset);this.text('HP',infoX,hpTextY,8,800,'left','#bbb1a0');this.text(number(state.player.hp)+(guard>0?' +'+number(guard):''),infoRight,hpTextY,8,800,'right','#e9e5dc');this.bar(infoX,hpBarY,infoW,6,state.player.hp,state.player.maxHp,'#b92d2d',null,guard);if(state.player.ehyu){this.text('HP로 스킬 사용',infoX,mpTextY+4,9,800,'left','#ffa9b4');this.text(Math.floor(state.player.hp*100/state.player.maxHp)+'%',infoRight,mpTextY+4,10,800,'right','#ffe2e7');}else{this.text(state.player.resourceLabel||'MP',infoX,mpTextY,8,800,'left','#bbb1a0');this.text(number(state.player.resource??state.player.mp),infoRight,mpTextY,8,800,'right','#e9e5dc');this.bar(infoX,mpBarY,infoW,6,state.player.resource??state.player.mp,state.player.maxResource??state.player.maxMp,state.player.resourceLabel?'#8b5cf6':'#147fc4');}if(effectCatalog&&state.player.attackOrder)effectCatalog.drawAttackOrder(this,state.player.attackOrder,x+8,y+ph-25,pw-16);if(state.player.mode||state.player.incapacitated||state.player.berserk)this.text(state.player.mode?state.player.mode+' 모드':state.player.incapacitated?'전투불능 · 정신력 30 회복 대기':'폭주',x+8,y+ph+14,10,800,'left','#d8b4fe',pw-16);if(effectCatalog&&state.player.ilionDeck)effectCatalog.drawCardDeck(this,state.player.ilionDeck,state.player.ilionDeckLimit||2,x,mobile?y+ph+8:y-(29+Math.max(1,state.player.ilionDeck.length)*19)-8,pw,Date.now()+clockOffset);}
        combatLog(w,h){if(!state||!state.inField||!logs.length)return;const narrow=w<650,lines=logs.slice(-4),x=narrow?12:26,base=h-(narrow?201:196)-(embedded?50:0)-(w>=650&&h>=520&&state.player.attackOrder?28:0)-(w>=650&&h>=520&&state.player.ilionDeck?37+Math.max(1,state.player.ilionDeck.length)*19:0),lineH=narrow?14:16;lines.forEach((entry,index)=>{const alpha=.42+(index+1)/lines.length*.58,col=entry.tone==='bad'?'224,101,92':entry.tone==='good'?'240,197,110':'220,224,230';this.text(entry.text,x,base-(lines.length-1-index)*lineH,narrow?9:10,entry.tone==='good'?800:650,'left','rgba('+col+','+alpha+')',Math.min(narrow?w-24:460,w*.48));});}
        actions(w,h){
            if(!state||!state.inField)return;
            const narrow=w<650,now=Date.now()+clockOffset,actionLeft=Math.max(0,Number(state.nextActionAt||0)-now)/1000;
            const all=state.skills||[],limit=narrow?4:7,pages=Math.max(1,Math.ceil(all.length/limit));
            this.skillPage=clamp(this.skillPage||0,0,pages-1);
            const skills=all.slice(this.skillPage*limit,(this.skillPage+1)*limit),gap=narrow?5:7,maxW=Math.min(narrow?w-24:780,w-40),y=h-(narrow?82:76)-(embedded?50:0),ah=narrow?68:62,attackW=narrow?86:122,sw=skills.length?Math.min(narrow?62:94,(maxW-attackW-gap*skills.length)/skills.length):0,usedW=skills.length*sw+gap*skills.length+attackW,x=(w-usedW)/2;
            if(pages>1)this.actionButton(w/2-65,y-33,130,27,{label:'스킬 '+(this.skillPage+1)+' / '+pages+'  ›',sub:'',key:'',disabled:busy,action:()=>{this.skillPage=(this.skillPage+1)%pages;}});
            skills.forEach((skill,index)=>{
                const left=Math.max(actionLeft,(Number(skill.cooldownEnd||0)-now)/1000),mpLow=skill.resourceLabel==='HP'?state.player.hp<=(skill.hpCost??skill.mpCost):Number(state.player.resource??state.player.mp)<Number(skill.mpCost||0),disabled=busy||left>0||mpLow||state.player.incapacitated||!!skill.disabledReason||skill.rage?.readyAt>now;
                const sub=skill.rage?'':skill.disabledReason?(skill.disabledReason.includes('봉인')?'봉인':skill.disabledReason):mpLow&&skill.resourceLabel==='HP'?'HP 부족':skill.hpCost!=null?'HP '+number(skill.hpCost):Number(skill.mpCost||0)+' '+(skill.resourceLabel||state.player.resourceLabel||'MP');
                this.actionButton(x+index*(sw+gap),y,sw,ah,{label:skill.rage?skill.name:skill.name.slice(0,6),sub,kind:skill.rage&&(skill.rage.activeUntil>now||skill.rage.readyAt<=now&&!(Number(skill.cooldownEnd||0)>now))?'rage':'skill',key:String(index+1),tag:skill.sourceCard||'',disabled,cooldown:skill.rage?0:Math.max(0,left),rage:skill.rage,now,wait:(Number(skill.cooldownEnd||0)-now)/1000,action:()=>useSkill(skill.name)});
            });
            const ax=x+usedW-attackW;
            this.actionButton(ax,y,attackW,ah,{label:'공격',sub:narrow?'J':'SPACE / J',key:'J',kind:'attack',disabled:busy||actionLeft>0||state.player.incapacitated||now<Number(state.player.basicUntil||0),cooldown:Math.max(actionLeft,(Number(state.player.basicUntil||0)-now)/1000),action:()=>attack()});
        }
        consumableLauncher(w,h){if(!state||!state.inField)return;const c=this.ctx,mobile=w<650||h<520,bw=mobile?60:70,bh=34,x=mobile?12:24,y=mobile?h-126:h-66,list=state.consumables||[],disabled=list.length===0;this.cutPath(x,y,bw,bh,6);const g=c.createLinearGradient(x,y,x,y+bh);g.addColorStop(0,disabled?'#24282e':'#253b35');g.addColorStop(1,disabled?'#111318':'#0b211b');c.fillStyle=g;c.fill();c.strokeStyle=disabled?'rgba(100,105,115,.45)':'rgba(98,225,157,.72)';c.lineWidth=1;c.stroke();if(!disabled)this.line(x+7,y+1,x+bw*.64,y+1,'rgba(146,255,197,.78)',2);this.text('물약',x+bw/2,y+bh/2,12,900,'center',disabled?'#686d75':'#dffbea');if(!disabled&&!busy)this.region(x,y,bw,bh,()=>this.toggleConsumables());}
        toggleConsumables(){if(!state||!state.inField||this.inEntryTransition()||rewards||dialog)return;this.consumableMenu=!this.consumableMenu;if(this.consumableMenu)this.consumablePage=0;}
        closeConsumables(){this.consumableMenu=false;}
        inConsumableMenu(){return !!this.consumableMenu;}
        consumablePageSize(w,h){return w<650?6:10;}
        changeConsumablePage(delta,w,h){const list=state&&state.consumables||[],pages=Math.max(1,Math.ceil(list.length/this.consumablePageSize(w,h)));this.consumablePage=(this.consumablePage+delta+pages)%pages;}
        useConsumableAt(index,w,h){const list=state&&state.consumables||[],item=list[this.consumablePage*this.consumablePageSize(w,h)+index];if(item)useConsumable(item.id);}
        consumableLayer(w,h){if(!this.consumableMenu)return;this.regions=[];const c=this.ctx,narrow=w<650,compact=h<520,cols=narrow?(compact?3:2):5,perPage=this.consumablePageSize(w,h),list=state&&state.consumables||[],pages=Math.max(1,Math.ceil(list.length/perPage));this.consumablePage=clamp(this.consumablePage,0,pages-1);const bh=Math.min(h-20,narrow?(compact?310:460):330),bw=Math.min(w-20,narrow?560:760),x=(w-bw)/2,y=(h-bh)/2,gap=8,gridTop=y+62,rows=Math.ceil(perPage/cols),cellW=(bw-32-gap*(cols-1))/cols,cellH=(bh-122-gap*(rows-1))/rows;c.fillStyle='rgba(1,4,7,.84)';c.fillRect(0,0,w,h);this.panel(x,y,bw,bh,'rgba(98,225,157,.68)',true);this.gameText('물약',w/2,y+29,narrow?20:24,'center','#ecfff4');this.text('P',x+12,y+15,8,900,'left','#91cbaa');if(pages>1)this.text((this.consumablePage+1)+' / '+pages,w/2,y+49,9,800,'center','#9da5b3');const pageItems=list.slice(this.consumablePage*perPage,(this.consumablePage+1)*perPage);if(!pageItems.length)this.text('보유 중인 물약이 없습니다.',w/2,y+bh*.48,narrow?11:13,700,'center','#a9afb8');pageItems.forEach((item,index)=>{const col=index%cols,row=Math.floor(index/cols),cx=x+16+col*(cellW+gap),cy=gridTop+row*(cellH+gap),disabled=busy||Number(item.count||0)<1;this.panel(cx,cy,cellW,cellH,disabled?'rgba(95,101,110,.4)':'rgba(98,225,157,.48)',true);const art=Math.min(narrow?42:48,cellH-30),ax=cx+8,ay=cy+(cellH-art)/2,frame=this.image(item.frameUrl),icon=this.image(item.iconUrl);if(frame)c.drawImage(frame,ax,ay,art,art);if(icon)c.drawImage(icon,ax,ay,art,art);const tx=ax+art+8,tw=cellW-art-24,key=index===9?'0':String(index+1);this.text(key,cx+6,cy+8,7,900,'left',disabled?'#676c74':'#a5d8bb');this.text(item.name,tx,cy+cellH*.31,narrow?9:10,900,'left',disabled?'#737983':'#f0f5f1',tw);this.text(item.effect,tx,cy+cellH*.56,narrow?8:9,700,'left',disabled?'#636971':'#87d9aa',tw);this.text('x'+number(item.count),tx,cy+cellH*.78,8,800,'left',disabled?'#62676e':'#d6c28b',tw);if(!disabled)this.region(cx,cy,cellW,cellH,()=>useConsumable(item.id));});const footerY=y+bh-45,buttonW=narrow?68:82;if(pages>1){this.actionButton(x+16,footerY,buttonW,32,{label:'이전',disabled:busy,action:()=>this.changeConsumablePage(-1,w,h)});this.actionButton(x+bw-16-buttonW,footerY,buttonW,32,{label:'다음',disabled:busy,action:()=>this.changeConsumablePage(1,w,h)});}this.actionButton(w/2-42,footerY,84,32,{label:'닫기',disabled:busy,action:()=>this.closeConsumables()});}
        selectField(field){
            if(!field)return;
            selectedFieldName=field.name;
            if(renderer)renderer.previewField(field);
        }
        drawFieldCard(field,x,y,w,h,selected){
            const c=this.ctx,image=this.image(field.backgroundUrl||field.background),enabled=field.canEnter!==false&&!field.locked;
            c.save();this.cutPath(x,y,w,h,9);c.clip();
            if(image){const source=image.naturalWidth/image.naturalHeight,target=w/h;let sx=0,sy=0,sw=image.naturalWidth,sh=image.naturalHeight;if(source>target){sw=sh*target;sx=(image.naturalWidth-sw)/2;}else{sh=sw/target;sy=(image.naturalHeight-sh)/2;}c.drawImage(image,sx,sy,sw,sh,x,y,w,h);}else{c.fillStyle='#10151d';c.fillRect(x,y,w,h);}
            const gradient=c.createLinearGradient(0,y,0,y+h);gradient.addColorStop(0,selected?'rgba(10,10,14,.08)':'rgba(4,6,10,.22)');gradient.addColorStop(.55,'rgba(3,5,9,.16)');gradient.addColorStop(1,enabled?'rgba(2,4,8,.91)':'rgba(3,4,6,.95)');c.fillStyle=gradient;c.fillRect(x,y,w,h);
            if(!enabled){c.fillStyle='rgba(0,0,0,.42)';c.fillRect(x,y,w,h);}
            c.restore();this.cutPath(x,y,w,h,9);c.strokeStyle=selected?'#f0b84d':enabled?'rgba(190,199,214,.5)':'rgba(92,98,108,.45)';c.lineWidth=selected?2:1;c.stroke();
            this.gameText(field.name,x+14,y+h-38,Math.min(22,Math.max(15,w*.055)),'left',enabled?'#fff8e8':'#8b9099',w-28);
            const level=field.levelText||('Lv. '+number(field.requireLevel||1));
            this.text(level,x+14,y+h-16,10,800,'left',enabled?'#e8b04b':'#717680',w-80);
            if(field.recommendedPower)this.text('권장 '+number(field.recommendedPower),x+w-12,y+h-16,9,700,'right','#bdc3cd',w*.45);
            if(!enabled)this.text(field.lockReason||'잠김',x+w-13,y+18,10,900,'right','#d98d87',w-24);
            this.region(x,y,w,h,()=>this.selectField(field));
        }
        fieldLobby(w,h){
            const fields=state&&state.fields||[];if(!fields.length){this.text('입장 가능한 필드가 없습니다.',w/2,h/2,15,800,'center','#c4c8ce');return;}
            if(!fields.some(field=>field.name===selectedFieldName)){const preferred=[...fields].reverse().find(field=>field.canEnter!==false&&!field.locked)||fields[0];this.selectField(preferred);}
            const selected=fields.find(field=>field.name===selectedFieldName)||fields[0],narrow=w<650,compact=h<610,cols=narrow?1:!regularMode||w<980?2:3,rows=!regularMode?(narrow?2:1):compact?2:3,perPage=cols*rows,pages=Math.max(1,Math.ceil(fields.length/perPage));
            this.fieldPage=clamp(this.fieldPage,0,pages-1);const selectedIndex=fields.indexOf(selected);if(Math.floor(selectedIndex/perPage)!==this.fieldPage&&selectedIndex>=0)this.fieldPage=Math.floor(selectedIndex/perPage);
            const c=this.ctx,top=c.createLinearGradient(0,0,0,h);top.addColorStop(0,'rgba(0,0,0,.7)');top.addColorStop(.35,'rgba(0,0,0,.14)');top.addColorStop(1,'rgba(0,0,0,.86)');c.fillStyle=top;c.fillRect(0,0,w,h);
            this.gameText(dailyMode?'일일 던전':regularMode?'일반 필드':'헬 필드 [H]',w/2,narrow?36:42,narrow?26:34,'center','#fff7e8');this.text(dailyMode?'하루 1회 · 5,000마리 처치 · 중도 퇴장 시 재입장 불가':'필드를 선택해 입장하세요',w/2,narrow?61:70,10,750,'center','#c7c9cd');
            const gridTop=narrow?82:91,gridBottom=h-(narrow?112:106),gap=narrow?8:11,gridW=Math.min(w-(narrow?24:44),regularMode?1120:740),gridX=(w-gridW)/2,cellW=(gridW-gap*(cols-1))/cols,cellHeight=(gridBottom-gridTop-gap*(rows-1))/rows,cellH=regularMode?Math.max(82,cellHeight):clamp(cellHeight,72,220);
            const pageFields=fields.slice(this.fieldPage*perPage,(this.fieldPage+1)*perPage),visibleBackgrounds=new Set(pageFields.map(field=>field.backgroundUrl||field.background).filter(Boolean));
            fields.forEach(field=>{const url=field.backgroundUrl||field.background;if(url&&!visibleBackgrounds.has(url))this.images.delete(url);});
            pageFields.forEach((field,index)=>{const col=index%cols,row=Math.floor(index/cols);this.drawFieldCard(field,gridX+col*(cellW+gap),gridTop+row*(cellH+gap),cellW,cellH,field.name===selectedFieldName);});
            if (!regularMode) {
                this.hellEntryControls(selected,w,h,narrow);
                return;
            }
            const canEnter=selected&&selected.canEnter!==false&&!selected.locked&&!state.entryError,buttonW=narrow?176:210,buttonY=h-(narrow?69:66);
            if(pages>1){const navW=narrow?70:84;this.actionButton(gridX,buttonY,navW,42,{label:'이전',disabled:this.fieldPage<=0,action:()=>{this.fieldPage--;const field=fields[this.fieldPage*perPage];if(field)this.selectField(field);}});this.actionButton(gridX+gridW-navW,buttonY,navW,42,{label:'다음',disabled:this.fieldPage>=pages-1,action:()=>{this.fieldPage++;const field=fields[this.fieldPage*perPage];if(field)this.selectField(field);}});this.text((this.fieldPage+1)+' / '+pages,w/2,buttonY-14,9,800,'center','#9da5b3');}
            this.actionButton(w/2-buttonW/2,buttonY,buttonW,48,{label:canEnter?'입장':'입장 불가',sub:selected?selected.name:'',kind:'gold',disabled:busy||!canEnter,action:()=>enter(false)});
            if(state.entryError)this.text(state.entryError,w/2,h-10,9,750,'center','#f0a39b',w-30);
        }
        dailyEffects(w,h) {
            if (!dailyMode || !state || !state.inField) return;
            const effects=state.daily.effects||[],now=Date.now()+clockOffset,narrow=w<650,bw=narrow?140:190,x=w-bw-12;
            const names={fever:'피버타임',punch:'펀치타임',hit:'히트타임'},colors={fever:'#ff8645',punch:'#73dfff',hit:'#ffd272'};
            ['fever','punch','hit'].forEach((type,index)=>{
                const active=effects.filter(effect=>effect.type===type&&effect.expiresAt>now);if(!active.length)return;
                const left=Math.max(0,(Math.min(...active.map(effect=>effect.expiresAt))-now)/1000),y=(narrow?172:88)+index*37;
                this.panel(x,y,bw,31,colors[type]);this.text(names[type]+' ×'+active.length,x+9,y+15,narrow?10:12,900,'left',colors[type]);this.text(left.toFixed(1)+'s',x+bw-8,y+15,10,800,'right','#f8f0df');
                this.bar(x+5,y+27,bw-10,3,left,10,colors[type]);
            });
        }
        trainingControls(w,h) {
            if (!trainingMode || !state || !state.training) return;
            const narrow=w<650,m=state.training.metrics,pw=narrow?Math.min(218,w*.58):260,x=narrow?12:24,y=narrow?172:95;
            this.panel(x,y,pw,128,'rgba(232,176,75,.7)');
            this.text('DPS · 초당 피해',x+12,y+18,10,800,'left','#cdbf9e');
            this.gameText(CombatAmounts.compact(m.dps),x+12,y+44,narrow?25:32,'left','#ffe5a7',pw-24);
            this.text('누적 '+CombatAmounts.compact(m.damage),x+12,y+74,11,800,'left','#f1eee5',pw-24);
            this.text('최근 '+CombatAmounts.compact(m.lastDamage)+' · 최고 '+CombatAmounts.compact(m.maxDamage),x+12,y+94,9,700,'left','#c6c6c6',pw-24);
            this.text(number(m.hits)+'회 타격 · 치명타 '+number(m.criticals)+' · '+Number(m.elapsed).toFixed(1)+'초',x+12,y+113,9,700,'left','#b7b5ad',pw-24);
            const by=h-(narrow?137:130),gap=6,bw=narrow?90:112,start=(w-(bw*3+gap*2))/2;
            this.actionButton(start,by,bw,35,{label:'스탯 설정',kind:'gold',disabled:busy,action:openTrainingEditor});
            this.actionButton(start+bw+gap,by,bw,35,{label:trainingAuto?'자동 공격 중':'자동 공격',disabled:busy,action:()=>{trainingAuto=!trainingAuto;autoAttackAt=0;}});
            this.actionButton(start+(bw+gap)*2,by,bw,35,{label:'측정 초기화',disabled:busy,action:()=>configureTraining({})});
        }
        trainingSettingsLayer(w,h) {
            if (!trainingEditor || !state || !state.training) return;
            this.regions=[];
            const e=trainingEditor,c=this.ctx,narrow=w<650,bw=Math.min(w-20,720),bh=Math.min(h-20,590),x=(w-bw)/2,y=(h-bh)/2;
            c.fillStyle='rgba(0,0,0,.74)';c.fillRect(0,0,w,h);this.panel(x,y,bw,bh,'#dcae59',true);
            this.gameText('훈련장 설정',w/2,y+28,25,'center','#fff1ca');
            this.text('설정 적용 시 측정과 스킬 쿨타임이 초기화됩니다.',w/2,y+54,10,700,'center','#bfb9ae',bw-24);
            this.actionButton(x+14,y+72,(bw-34)/2,34,{label:'내 스탯',kind:e.tab==='player'?'gold':'',action:()=>{e.tab='player';e.page=0;}});
            this.actionButton(x+20+(bw-34)/2,y+72,(bw-34)/2,34,{label:'허수아비',kind:e.tab==='target'?'gold':'',action:()=>{e.tab='target';e.page=0;}});
            let top=y+120;
            if(e.tab==='target') {
                const kw=(bw-44)/3;
                ['normal','elite','boss'].forEach((kind,index)=>this.actionButton(x+14+index*(kw+8),top,kw,30,{label:{normal:'일반',elite:'엘리트',boss:'보스'}[kind],kind:e.target.kind===kind?'gold':'',action:()=>e.target.kind=kind}));
                top+=39;this.actionButton(x+14,top,bw-28,27,{label:e.target.counterAttack?'반격 ON · 받는 피해 측정':'반격 OFF',action:()=>e.target.counterAttack=!e.target.counterAttack});top+=39;
            }
            const schema=e.tab==='player'?state.training.playerStats:state.training.targetStats,rowH=narrow?34:36,perPage=Math.max(1,Math.floor((y+bh-103-top)/rowH)),pages=Math.ceil(schema.length/perPage);
            e.page=clamp(e.page,0,pages-1);
            schema.slice(e.page*perPage,(e.page+1)*perPage).forEach((entry,index)=>{
                const ry=top+index*rowH,value=trainingValue(e.tab,entry),shown=entry.percent?Math.round(value*10000)/100+'%':number(value),vx=x+bw-133;
                this.line(x+14,ry+rowH-3,x+bw-14,ry+rowH-3,'rgba(199,181,141,.15)');
                this.text(entry.label,x+17,ry+15,narrow?11:13,700,'left','#e5dfd1',bw-200);
                this.panel(vx-40,ry,100,rowH-6,'rgba(211,173,93,.55)');this.text(shown,vx+10,ry+14,11,800,'center','#ffe7aa',94);
                this.region(vx-40,ry,100,rowH-6,()=>{e.edit={entry,tab:e.tab,text:String(entry.percent?Math.round(value*10000)/100:value),fresh:true};});
                this.actionButton(x+bw-66,ry,23,rowH-6,{label:'−',action:()=>adjustTrainingStat(entry,-1)});
                this.actionButton(x+bw-39,ry,23,rowH-6,{label:'+',action:()=>adjustTrainingStat(entry,1)});
            });
            const nav=y+bh-86;
            this.actionButton(x+14,nav,56,28,{label:'이전',disabled:e.page===0,action:()=>e.page--});
            this.text((e.page+1)+' / '+pages,w/2,nav+14,10,800,'center','#c8c3b7');
            this.actionButton(x+bw-70,nav,56,28,{label:'다음',disabled:e.page>=pages-1,action:()=>e.page++});
            const footer=y+bh-45,fw=(bw-44)/3;
            this.actionButton(x+14,footer,fw,32,{label:'실제 스탯 불러오기',disabled:busy,action:()=>configureTraining({restorePlayer:true,target:e.target})});
            this.actionButton(x+22+fw,footer,fw,32,{label:'취소',action:()=>trainingEditor=null});
            this.actionButton(x+30+fw*2,footer,fw,32,{label:'설정 적용',kind:'gold',disabled:busy,action:()=>configureTraining({player:e.player,target:e.target})});
            if(e.edit)this.trainingNumberPad(w,h);
        }
        trainingNumberPad(w,h) {
            this.regions=[];const e=trainingEditor.edit,c=this.ctx,bw=Math.min(w-32,340),bh=Math.min(h-24,382),x=(w-bw)/2,y=(h-bh)/2,gap=7,kw=(bw-36)/3,kh=(bh-154)/4;
            c.fillStyle='rgba(0,0,0,.85)';c.fillRect(0,0,w,h);this.panel(x,y,bw,bh,'#dcae59',true);
            this.text(e.entry.label,w/2,y+24,14,900,'center','#f4e7ca');this.gameText(e.text+(e.entry.percent?' %':''),w/2,y+57,25,'center','#ffdc8e',bw-22);
            ['1','2','3','4','5','6','7','8','9','−','0','.'].forEach((key,i)=>this.actionButton(x+11+(i%3)*(kw+gap),y+84+Math.floor(i/3)*(kh+gap),kw,kh,{label:key,action:()=>trainingNumberKey(key==='−'?'-':key)}));
            const fy=y+bh-38;
            this.actionButton(x+11,fy,kw,28,{label:'지우기',action:()=>trainingNumberKey('Backspace')});
            this.actionButton(x+11+kw+gap,fy,kw,28,{label:'취소',action:()=>trainingEditor.edit=null});
            this.actionButton(x+11+(kw+gap)*2,fy,kw,28,{label:'확인',kind:'gold',action:()=>trainingNumberKey('Enter')});
            if(e.error)this.text(e.error,w/2,y+76,9,700,'center','#ff9a80',bw-14);
        }
        dailyRewardLayer(w,h) {
            this.regions=[];const c=this.ctx,narrow=w<650,elapsed=performance.now()-this.rewardStarted,lucky=rewardMeta&&rewardMeta.lucky,cx=w/2;
            c.fillStyle='rgba(2,5,8,.92)';c.fillRect(0,0,w,h);
            const glow=c.createRadialGradient(cx,h*.37,0,cx,h*.4,Math.min(w,h)*.7);glow.addColorStop(0,lucky?'rgba(24,104,55,.68)':'rgba(105,65,15,.6)');glow.addColorStop(1,'rgba(0,0,0,0)');c.fillStyle=glow;c.fillRect(0,0,w,h);
            this.gameText(lucky?'LUCKY TIME ×2':'DUNGEON CLEAR',cx,h*.13,narrow?29:46,'center',lucky?'#a9ffc4':'#ffe8b0',w-24);
            this.text(lucky?'럭키 타임! 아래 보상은 2배가 적용된 수량입니다.':'일일 던전 클리어 · 모든 보상을 획득했습니다.',cx,h*.2,narrow?10:13,800,'center','#e4e4d5',w-24);
            const cols=narrow?3:Math.min(6,Math.max(1,rewards.length)),rows=Math.ceil(rewards.length/cols),size=Math.min(narrow?92:112,(w-32-(cols-1)*8)/cols,h*.53/Math.max(1,rows)/1.25),rowH=size*1.35;
            rewards.forEach((reward,index)=>{const row=Math.floor(index/cols),rowCount=Math.min(cols,rewards.length-row*cols),start=cx-(rowCount*size+(rowCount-1)*8)/2+size/2;this.rewardCard(reward,start+(index%cols)*(size+8),h*.32+row*rowH+size*.55,size,clamp((elapsed-260-index*95)/350,0,1),false);});
            this.actionButton(cx-100,h*.86,200,42,{label:elapsed>1200?'보상 확인':'보상 획득 중',kind:'gold',disabled:elapsed<=1200,action:closeRewards});
        }
        lobby(w,h){
            if(!state||state.inField)return;
            this.fieldLobby(w,h);
        }
        hellEntryControls(field,w,h,narrow){
            const cx=w/2,bw=narrow?168:184,bh=60,by=h-78,bx=cx-bw/2;
            this.actionButton(bx,by,bw,bh,{label:field.canEnter?'입장':'입장 불가',labelYRatio:.35,key:'E',kind:'gold',disabled:busy||!field.canEnter,action:()=>enter(false)});
            const iconSize=narrow?28:30,countText=number(state.ticket.count)+'/'+number(field.ticketCost),rowY=by+bh*.72;
            const c=this.ctx,icon=this.image(state.ticket.iconUrl);
            c.font='900 11px Pretendard, sans-serif';
            const rowW=iconSize+6+c.measureText(countText).width,ix=cx-rowW/2;
            if(icon)c.drawImage(icon,ix,rowY-iconSize/2,iconSize,iconSize);
            this.text(countText,ix+iconSize+6,rowY,11,900,'left',field.canEnter?'#2b1b05':'#6f6b62');
            this.actionButton(bx+bw+6,by+10,Math.min(80,w/2-bw/2-12),40,{label:'보상 정보',action:()=>{
                const odds=table=>Object.entries(table).map(([name,weight])=>name+' '+weight/10+'%').join(' / ');
                showDialog(field.name+' 보상',[
                    '헬 초대장 1~3장 (75%), 헬 도전장 1~2장 (75%), 초월 조각 1개 (3%)',
                    '확정 장비 (100%)', odds(field.guaranteed),
                    '추가 장비 (기본 20% · 드랍 보너스 적용 ' + number(field.extraEquipmentChance * 100) + '%)', odds(field.extra),
                    ...(field.guaranteed.레전더리 || field.extra.레전더리 ? ['레전더리 보상에서 레이드 장비는 제외됩니다.'] : []),
                    ...(field.rareElite ? [field.rareElite.name + ' 등장 (' + field.rareElite.chance * 100 + '%)',
                        '기둥 파괴 시 기존 장비 보상을 아래 장비 1개로 대체합니다.', odds(field.rareElite.equipment)] : [])
                ].join('\n'),'확인');
            }});
        }
        bannerLayer(w,h){if(!this.banner||this.bannerUntil<=performance.now())return;const remain=this.bannerUntil-performance.now(),age=1-clamp(remain/1250,0,1),alpha=clamp(Math.min(age*5,remain/220),0,1),narrow=w<650,c=this.ctx,cx=w/2,y=h*(narrow?.3:.33),bw=Math.min(w-40,narrow?310:460);c.save();c.globalAlpha=alpha;const glow=c.createRadialGradient(cx,y,0,cx,y,bw*.58);glow.addColorStop(0,'rgba(232,176,75,.2)');glow.addColorStop(1,'rgba(0,0,0,0)');c.fillStyle=glow;c.fillRect(cx-bw*.7,y-70,bw*1.4,140);this.line(cx-bw/2,y-22,cx-72,y-22,'rgba(232,176,75,.8)',1);this.line(cx+72,y-22,cx+bw/2,y-22,'rgba(232,176,75,.8)',1);this.text(this.banner,cx,y,narrow?25:36,900,'center','#fff8e8');if(this.bannerSub)this.text(this.bannerSub,cx,y+29,narrow?10:12,800,'center','#e8b04b');c.restore();}
        // 타격이 닿을 때까지 대상의 체력 표시를 이전 값으로 붙들어 둔다.
        holdTarget(ms,hp){this.targetHold=ms>0&&hp!=null?{until:performance.now()+ms,hp:Number(hp)||0}:null;}
        // times: 타수마다 수치를 띄울 시각(지금부터 ms). 없으면 95ms 간격이다.
        addDamage(event,previous,times,receivedAfter){
            const now=performance.now()+(embedded&&event.skillName==='돌 던지기'&&!reducedMotion?280:0),narrow=innerWidth<700,phase=previous&&previous.phase;
            const pillarIndex=event.pillarDestroyed===1?1:0;
            const target = embedded ? renderer.targetEffectPoint(previous, event, false) : null;
            const x=target?.x??(phase==='pillar'?(narrow?(pillarIndex?.78:.61):(pillarIndex?.81:.65)):regularMode&&phase==='normal'?.72:(narrow?.75:.74));
            const y=target?.y??(phase==='pillar'?(narrow?.58:.46):regularMode&&phase==='normal'?(narrow?.62:.42):(narrow?.56:.42));
            const hits=Array.isArray(event.hits)?event.hits.filter(hit=>Number(hit&&hit.damage||0)>0):[],receivedHits=Array.isArray(event.receivedHits)?event.receivedHits.filter(hit=>Number(hit&&hit.damage||0)>0):[],at=index=>times&&times[index]!=null?times[index]:index*95,receivedAt=now+(receivedAfter!=null?receivedAfter:Math.max(80,at(Math.max(0,hits.length-1))+175));
            // 타가 나뉜 사건(검무)은 수치가 한자리에 겹치지 않도록 타마다 한 줄씩 아래로 엇갈려 쌓고, 딸린 추가 타격(번개 등)은 같은 줄의 양옆으로 뺀다.
            const spread=narrow?2.4:1,fan=embedded&&Array.isArray(event.strikes)?(hit,index)=>{const k=(Number(hit.strike)||1)-1;const row=y-.075+k*.03;return hit.label?{x:x+(index%2?.14:-.14)*(narrow?1.5:1),y:row}:{x:x+(k%2?.045:-.045)*spread,y:row};}:null;
            // 수치의 모양과 움직임은 공용 DamageNumbers가 정한다. 여기서는 자리와 시각, 뜻만 넘긴다. ratio: 대상 최대 HP에 견준 크기, chain: 3타 이상일 때 합계를 세는 묶음.
            const targetMax=Number(previous&&previous.target&&previous.target.maxHp||0),playerMax=Number(previous&&previous.player&&previous.player.maxHp||0),ratio=(damage,max)=>max>0?Number(damage)/max:null;
            const summed=hits.filter(hit=>{const style=effectCatalog.damageStyle(event,hit);return !style.shield&&!style.dot;}).length,chain=summed>=3?{size:summed,x,y:fan?y-.075:y}:null;
            if(hits.length)hits.forEach((hit,index)=>this.pops.add({...effectCatalog.damageStyle(event,hit),amount:Number(hit.damage),critical:!!hit.critical,destiny:!!hit.destiny,label:hit.label||(index===0?event.skillName||'':''),start:now+at(index),x,y,...(fan?fan(hit,index):null),ratio:ratio(hit.damage,targetMax),chain}));
            else if(Number(event.damage||0)>0)this.pops.add({...effectCatalog.damageStyle(event,{}),amount:Number(event.damage),critical:Number(event.criticalCount||0)>0,label:event.skillName||'',start:now,x,y,ratio:ratio(event.damage,targetMax)});
            if(regularMode&&Number(event.killedCount||0)>0)this.pops.add({kind:'kill',amount:Number(event.killedCount),start:now+Math.max(120,hits.length*95),x:regularMode&&phase==='normal'?.72:x,y:narrow?.68:.54});
            const receivedX=narrow?.24:.25,receivedY=embedded?renderer.playerEffectPoint('target').y:narrow?.68:.55;
            if(receivedHits.length)receivedHits.forEach((hit,index)=>this.pops.add({...effectCatalog.damageStyle(event,hit),amount:Number(hit.damage),critical:!!hit.critical,destiny:!!hit.destiny,label:hit.label||(event.actor==='enemy'&&index===0?event.skillName||'':''),start:receivedAt+index*95,x:receivedX,y:receivedY,received:true,ratio:ratio(hit.damage,playerMax)}));
            else if(Number(event.received||0)>0)this.pops.add({...effectCatalog.damageStyle(event,{}),amount:Number(event.received),start:receivedAt,x:receivedX,y:receivedY,received:true,ratio:ratio(event.received,playerMax)});
        }
        addRecovery(event){const now=performance.now(),narrow=innerWidth<700,hp=Number(event&&event.recoveredHp||0),mp=Number(event&&event.recoveredMp||0),x=narrow?.24:.25;if(hp>0)this.pops.add({kind:'heal',amount:hp,start:now,x,y:narrow?.68:.56});if(mp>0)this.pops.add({kind:'mana',amount:mp,start:now+(hp>0?120:0),x,y:narrow?.72:.61});}
        damageLayer(w,h){this.pops.draw(this.ctx,w,h);}
        dialogLayer(w,h){if(!dialog)return;this.regions=[];const c=this.ctx;c.fillStyle='rgba(0,0,0,.78)';c.fillRect(0,0,w,h);const narrow=w<650,bw=Math.min(w-28,narrow?350:440),bh=narrow?224:246,x=(w-bw)/2,y=(h-bh)/2;this.panel(x,y,bw,bh,'rgba(232,176,75,.65)',true);this.text(dialog.title,w/2,y+42,narrow?21:25,900,'center','#fff7e8');this.line(x+38,y+67,x+bw-38,y+67,'rgba(232,176,75,.34)',1);const lines=cleanText(dialog.message).split('\n').map(cleanText).filter(line=>line&&!line.startsWith('/RPGenius')).slice(0,5);lines.forEach((line,index)=>this.text(line,w/2,y+94+index*18,narrow?10:12,650,'center','#c9c8c5',bw-34));const gap=8,buttonW=(bw-52-gap)/2,by=y+bh-60;this.actionButton(x+26,by,buttonW,40,{label:'취소',disabled:false,action:dialog.cancel});this.actionButton(x+26+buttonW+gap,by,buttonW,40,{label:dialog.okLabel,kind:'attack',disabled:false,action:dialog.ok});}
        fragmentLayer(w,h){
            if(!regularMode||!state||!state.pendingFragment)return;
            this.regions=[];const c=this.ctx,narrow=w<650,bw=Math.min(w-28,narrow?360:470),bh=narrow?250:280,x=(w-bw)/2,y=(h-bh)/2,fragment=state.pendingFragment;
            c.fillStyle='rgba(0,0,0,.86)';c.fillRect(0,0,w,h);const glow=c.createRadialGradient(w/2,h*.42,0,w/2,h*.42,Math.min(w,h)*.46);glow.addColorStop(0,'rgba(89,47,152,.58)');glow.addColorStop(1,'rgba(0,0,0,0)');c.fillStyle=glow;c.fillRect(0,0,w,h);
            this.panel(x,y,bw,bh,'rgba(179,124,255,.78)',true);this.gameText('편린 발견',w/2,y+48,narrow?29:36,'center','#efe1ff');
            this.text(typeof fragment==='string'?fragment:(fragment.name||fragment.tier||'신비한 편린'),w/2,y+91,narrow?14:17,900,'center','#cfa8ff');
            this.text('편린을 확인하기 전에는 다른 행동을 할 수 없습니다.',w/2,y+126,narrow?10:12,700,'center','#cbc6d1',bw-34);
            this.actionButton(w/2-(narrow?86:102),y+bh-72,narrow?172:204,50,{label:'편린 확인',kind:'gold',disabled:busy,action:()=>claimFragment()});
        }
        rewardCard(reward,cx,cy,size,reveal,featured){const c=this.ctx,s=clamp(reveal,0,1),cardH=featured?size:size*1.22,x=cx-size/2,y=cy-cardH/2;c.save();c.translate(cx,cy);c.scale(s,s);c.translate(-cx,-cy);const accent=String(reward.rarity||'').startsWith('신화')?'rgba(117,207,255,.95)':String(reward.rarity||'').startsWith('초월')?'rgba(255,103,87,.95)':'rgba(232,176,75,.68)';this.panel(x,y,size,cardH,accent,true);const art=featured?size*.78:size*.68,ax=cx-art/2,ay=y+(featured?size*.09:size*.08),frame=this.image(reward.frameUrl),icon=this.image(reward.iconUrl);if(frame)c.drawImage(frame,ax,ay,art,art);if(icon)c.drawImage(icon,ax,ay,art,art);if(!icon&&!frame)this.gameText(reward.kind==='exp'?'XP':reward.kind==='currency'?'G':reward.name.slice(0,2),cx,ay+art/2,Math.max(16,size*.3),'center','#ffe6a0');if(!featured){this.text(String(reward.name||'').slice(0,10),cx,y+cardH-21,Math.max(8,size*.1),800,'center','#f2eee5',size-8);this.text('x'+number(reward.count||1),cx,y+cardH-9,Math.max(8,size*.09),800,'center','#e8b04b');}const sweep=(performance.now()-this.rewardStarted)%1300/1300;if(sweep<.48){c.save();this.cutPath(x,y,size,cardH,8);c.clip();const sx=x-size*.2+sweep/0.48*size*1.4,g=c.createLinearGradient(sx-24,0,sx+24,0);g.addColorStop(0,'rgba(255,255,255,0)');g.addColorStop(.5,'rgba(255,255,255,.23)');g.addColorStop(1,'rgba(255,255,255,0)');c.fillStyle=g;c.fillRect(sx-24,y,48,cardH);c.restore();}c.restore();}
        rewardLayer(w,h){if(!rewards)return;if(dailyMode){this.dailyRewardLayer(w,h);return;}this.regions=[];const c=this.ctx,tier=rewardTier(rewards),now=performance.now(),elapsed=now-(this.rewardStarted||now),narrow=w<650,cx=w/2,high=tier!=='normal',tint=tier==='mythic'?'25,38,90':tier==='transcend'?'105,15,8':'50,35,12';c.fillStyle='rgba(2,3,6,.95)';c.fillRect(0,0,w,h);const glow=c.createRadialGradient(cx,h*.43,0,cx,h*.43,Math.min(w,h)*.65);glow.addColorStop(0,'rgba('+tint+',.72)');glow.addColorStop(1,'rgba(0,0,0,0)');c.fillStyle=glow;c.fillRect(0,0,w,h);for(let i=0;i<(narrow?24:42);i++){const a=i*2.399+now/2600,r=(i%7+1)/7*Math.min(w,h)*.5,px=cx+Math.cos(a)*r,py=h*.45+Math.sin(a)*r;c.fillStyle=tier==='mythic'?'rgba(144,190,255,.38)':'rgba(255,184,82,.35)';c.fillRect(px,py,i%3===0?3:1,i%3===0?3:1);}if(high){const sigil=this.image(tier==='mythic'?ASSETS.mythicSigil:ASSETS.transcendSigil),reveal=clamp(elapsed/700,0,1),sigilSize=Math.min(narrow?w*.9:520,h*.62);if(sigil){c.save();c.translate(cx,h*.43);c.rotate((tier==='mythic'?1:-1)*now/18000);c.globalAlpha=.22+.25*Math.sin(now/500);c.drawImage(sigil,-sigilSize/2,-sigilSize/2,sigilSize,sigilSize);c.restore();}const title=tier==='mythic'?'신화':'초월',color=tier==='mythic'?'#baddff':'#ffb080';this.text(title,cx,h*(narrow?.12:.13),narrow?34:50,900,'center',color);this.text('장비 획득',cx,h*(narrow?.17:.19),narrow?11:14,800,'center','#f3eadc');const featured=rewards.find(r=>String(r.rarity||'').startsWith(tier==='mythic'?'신화':'초월'))||rewards[0],fy=h*(narrow?.41:.43),fs=narrow?118:154;this.rewardCard(featured,cx,fy,fs,Math.min(1,reveal*1.14),true);this.text(featured.name,cx,fy+fs*.62,narrow?17:23,900,'center','#fff8ec',w-30);this.text(featured.rarity||'',cx,fy+fs*.82,narrow?10:12,800,'center',color);const rest=rewards.filter(r=>r!==featured).slice(0,narrow?4:6),rs=narrow?55:68,rg=8,start=cx-(rest.length*rs+Math.max(0,rest.length-1)*rg)/2+rs/2;rest.forEach((reward,index)=>this.rewardCard(reward,start+index*(rs+rg),h*.7,rs,clamp((elapsed-650-index*120)/340,0,1),false));}else{this.text('전리품 획득',cx,h*(narrow?.16:.18),narrow?27:38,900,'center','#ffe4a8');this.line(cx-Math.min(180,w*.34),h*(narrow?.2:.225),cx-45,h*(narrow?.2:.225),'rgba(232,176,75,.7)',1);this.line(cx+45,h*(narrow?.2:.225),cx+Math.min(180,w*.34),h*(narrow?.2:.225),'rgba(232,176,75,.7)',1);const list=rewards.slice(0,narrow?4:7),size=narrow?74:96,gap=narrow?7:10,start=cx-(list.length*size+Math.max(0,list.length-1)*gap)/2+size/2;list.forEach((reward,index)=>this.rewardCard(reward,start+index*(size+gap),h*.43,size,clamp((elapsed-250-index*110)/320,0,1),false));}const bw=narrow?190:220,by=h*(narrow?.84:.83);this.actionButton(cx-bw/2,by,bw,48,{label:elapsed>950?'확인':'보상 확인 중',kind:'gold',disabled:elapsed<=950,action:closeRewards});}
        startEntryTransition(ticket){
            if(regularMode){this.entryTransition={start:performance.now(),duration:1650,field:ticket||{}};audio.stopBgm();audio.play('count',.52);return;}
            const cards=Array.from({length:ticket.cost},(_,index)=>{const edge=index%4;return{targetX:(index%6+.5)/6+(Math.random()-.5)*.045,targetY:(Math.floor(index/6)+.5)/Math.ceil(ticket.cost/6)+(Math.random()-.5)*.055,fromX:edge===0?-.16:edge===1?1.16:Math.random(),fromY:edge===2?-.2:edge===3?1.15:Math.random()*.72,delay:Math.random()*220,rotation:(Math.random()-.5)*1.2,spin:(Math.random()-.5)*5.4,sway:(Math.random()-.5)*.12};});
            this.entryTransition={start:performance.now(),duration:1900,ticket:ticket||{},cards};
            audio.stopBgm();
            audio.play('count',.52);
        }
        inEntryTransition(){return !!this.entryTransition;}
        entryTransitionLayer(w,h){
            const transition=this.entryTransition;if(!transition)return;
            this.regions=[];
            const c=this.ctx,elapsed=performance.now()-transition.start;
            if(elapsed>=transition.duration){this.entryTransition=null;audio.playBgm();audio.play('start',.76);this.showBanner(regularMode?'사냥 시작':'전투 시작',regularMode?'몰려드는 몬스터를 처치하세요':(state.activeField?.monster.eliteName || '엘리트')+' 처치');this.impact(true);return;}
            if(regularMode){
                const cover=clamp(Math.min(elapsed/220,(transition.duration-elapsed)/300),0,1),cx=w/2,cy=h*.46,field=transition.field||{};
                c.fillStyle='rgba(1,3,7,'+(.34+cover*.64)+')';c.fillRect(0,0,w,h);
                const sweep=clamp((elapsed-170)/690,0,1),lineW=Math.min(w*.74,680)*sweep;
                this.line(cx-lineW/2,cy-48,cx+lineW/2,cy-48,'rgba(232,176,75,'+cover+')',2);
                this.line(cx-lineW/2,cy+48,cx+lineW/2,cy+48,'rgba(232,176,75,'+cover+')',2);
                c.save();c.globalAlpha=clamp((elapsed-260)/330,0,1)*clamp((transition.duration-elapsed)/220,0,1);this.gameText(field.name||selectedFieldName||'일반 필드',cx,cy-6,w<650?31:46,'center','#fff7e8',w-36);this.text('FIELD HUNT',cx,cy+29,w<650?10:13,900,'center','#e8b04b');c.restore();
                return;
            }
            const cover=clamp(elapsed/240,0,1)*clamp((transition.duration-elapsed)/380,0,1);
            c.fillStyle='rgba(2,3,7,'+(.18+cover*.72)+')';c.fillRect(0,0,w,h);
            const size=Math.min(300,Math.max(64,Math.max(w/6.15,h/5.15))),icon=this.image(transition.ticket.iconUrl);
            transition.cards.forEach(card=>{
                const flight=clamp((elapsed-card.delay)/520,0,1),ease=1-Math.pow(1-flight,3),fall=clamp((elapsed-760-card.delay*.16)/900,0,1),fallEase=fall*fall;
                const startX=card.fromX*w,startY=card.fromY*h,targetX=card.targetX*w,targetY=card.targetY*h;
                const x=startX+(targetX-startX)*ease+Math.sin(fall*Math.PI*3+card.delay)*w*card.sway*fall;
                const y=startY+(targetY-startY)*ease+fallEase*(h*1.18+size-targetY);
                const alpha=clamp(flight*3,0,1)*clamp((1-fall)*3.5,0,1),rotation=card.rotation*(1-ease)+(reducedMotion?0:card.spin*fall);
                c.save();c.globalAlpha=alpha;c.translate(x,y);c.rotate(rotation);c.shadowColor='rgba(240,184,75,.6)';c.shadowBlur=size*.09;c.shadowOffsetY=size*.04;
                if(icon)c.drawImage(icon,-size/2,-size/2,size,size);
                if(!icon){this.cutPath(-size/2,-size/2,size,size,size*.08);c.fillStyle='#bd781d';c.fill();this.gameText('H',0,0,size*.35,'center','#2d1704');}
                c.restore();
            });
        }
        loading(w,h){if(state)return;this.ctx.fillStyle='rgba(0,0,0,.68)';this.ctx.fillRect(0,0,w,h);const a=performance.now()/450;this.ctx.beginPath();this.ctx.arc(w/2,h/2,26,a,a+Math.PI*1.35);this.ctx.strokeStyle='#e8b04b';this.ctx.lineWidth=3;this.ctx.stroke();}
        draw() {
            const {w,h}=this.resize(),c=this.ctx;
            c.clearRect(0,0,w,h);this.regions=[];
            const shake=this.shakeUntil>performance.now()&&!reducedMotion?(Math.random()-.5)*8:0;
            c.save();c.translate(shake,0);
            if(state){
                this.bossHud(w);this.playerHud(w,h);this.combatLog(w,h);this.actions(w,h);
                if(!embedded && state.inField && state.player.cocktailUntil > Date.now()+clockOffset){
                    this.text('취함 '+Math.ceil((state.player.cocktailUntil-Date.now()-clockOffset)/1000)+'초',w/2,100,12,850,'center','#f3beeb');
                }
                if(!embedded){if(!trainingMode)this.consumableLauncher(w,h);this.trainingControls(w,h);this.dailyEffects(w,h);this.lobby(w,h);}
            }
            if(!embedded)this.topControls(w);
            if(embedded&&combatFx&&combatFx.augmentHud&&state&&state.inField&&renderer)combatFx.augmentHud(renderer.fx,c,w,h,performance.now());
            this.damageLayer(w,h);this.bannerLayer(w,h);
            if(!embedded){this.consumableLayer(w,h);this.dialogLayer(w,h);this.rewardLayer(w,h);this.fragmentLayer(w,h);this.trainingSettingsLayer(w,h);this.loading(w,h);this.entryTransitionLayer(w,h);}
            if(this.flashUntil>performance.now()){const left=this.flashUntil-performance.now();c.fillStyle='rgba(255,255,255,'+clamp(left/this.flashDuration,0,.34)+')';c.fillRect(0,0,w,h);}
            c.restore();if(!embedded)this.frame=requestAnimationFrame(()=>this.draw());
        }
        impact(strong){this.flashDuration=strong?260:130;this.flashUntil=performance.now()+this.flashDuration;if(strong)this.shakeUntil=performance.now()+380;}
        showBanner(text,sub){this.banner=text;this.bannerSub=sub||'';this.bannerUntil=performance.now()+1250;}
        startRewards(){this.rewardStarted=performance.now();}
    }

    const audio = embedded ? {
        // 연출 엔진의 효과음도 낙원과 같은 전체 효과음 설정을 따른다.
        get muted() { return !!window.ParadiseAudio?.muted; },
        play(name, volume) { if (SOUNDS[name]) window.ParadiseAudio.playUrl(SOUNDS[name], volume); },
        hit() { this.play('hit' + Math.floor(Math.random() * 3), .48); }
    } : new FieldAudio();
    let renderer;
    try { renderer = new FieldRenderer(sceneCanvas); } catch (error) { console.error(error); }
    const hud = new Hud(hudCanvas);
    // 낙원은 필드 전투의 같은 렌더러/HUD를 사용하고 탐험 전이는 부모 화면이 관리한다.
    if (embedded) {
        const seen = new Set();
        let runId = null, enemyId = null, initialized = false, waveFrom = null, strikeTimes = null;
        window.ParadiseBattle = {
            onAction: null,
            // 마지막으로 그린 내 정보 카드와 적 체력 막대의 자리(화면 좌표). 낙원 화면이 증강 상태를 그 곁에 놓는다.
            hudRects() { return { player: hud.playerRect || null, target: hud.bossRect || null }; },
            prepare(card) { if (['전직', '각성', '광폭'].includes(card?.type)) ultimateCutscene?.prepare(card.classInfo?.skills, card.name); },
            update(next, events, id, quiet = false) {
                const previous = state;
                if (runId !== id) { seen.clear(); initialized = false; runId = id; hud.skillPage = 0; ultimateCutscene?.reset(); }
                if (enemyId !== next?.target?.id) {
                    // 2마리 전투의 첫 적을 쓰러뜨린 뒤라면 막타의 수치와 연출을 지우지 않고, 다음 적을 등장 연출로 맞는다.
                    const soft = initialized && waveFrom != null && waveFrom === enemyId && !!next?.target;
                    renderer.releaseHold(); renderer.waveShift(soft);
                    if (soft) hud.waveSwap = { at: performance.now(), name: previous?.target?.name || '' };
                    else { renderer.particles=[]; renderer.effectSprites=[]; hud.pops.clear(); hud.waveSwap=null; }
                    waveFrom = null; strikeTimes = null;
                    renderer.enemyAttackAt=-10000;
                    hud.bossKey=''; logs=[]; enemyId=next?.target?.id;
                }
                if (!quiet) clockOffset=Number(next?.serverNow||Date.now())-Date.now();
                // 죽음을 초월하는 자의 마지막 기회 동안에는 HP를 0으로 보인다.
                if (next?.player && combatFx?.augments?.lastStand(next.augmentAuras, Date.now()+clockOffset)) next={...next,player:{...next.player,hp:0}};
                state=next;
                renderer.setState(next);
                let duration=0,landed=0;
                for(const event of events||[]) {
                    if(seen.has(event.id))continue;
                    seen.add(event.id);
                    if(!initialized||quiet||document.hidden||Date.now()+clockOffset-event.at>5000||event.enemyId!==next?.target?.id)continue;
                    const before=previous||next;
                    // 공격이 없는 순간의 증강 신호: 장면만 낸다.
                    if(event.action==='augment'){renderer.augmentCue(event,before);if(event.defeated){hud.showBanner('전투 종료');audio.play('fail');duration=Math.max(duration,1200);}continue;}
                    // 맞공격(결투 신청, 원펀치 룰)은 같은 응답에 함께 온다. 플레이어의 타격이 닿은 뒤에 보인다.
                    // 검무 사이사이의 맞공격: 받은 타격마다 자기 타(strike)의 바로 뒤에 보인다. 맞공격의 증강 장면은 첫 타격에 한 번만 낸다.
                    if(event.actor==='enemy'&&event.counter&&strikeTimes&&(event.receivedHits||[]).some(hit=>hit&&hit.strike)){
                        const times=strikeTimes,foe=renderer.targetEffectPoint(before,event,false),me=renderer.playerEffectPoint('target');let end=0;
                        (event.receivedHits||[]).filter(hit=>Number(hit&&hit.damage||0)>0).forEach((hit,index)=>{
                            const k=Math.max(1,Number(hit.strike)||1),at=(times[Math.min(k,times.length)-1]||0)+60;end=Math.max(end,at);
                            hud.pops.add({...effectCatalog.damageStyle(event,hit),amount:Number(hit.damage),critical:!!hit.critical,destiny:!!hit.destiny,label:index?'':hit.label||event.skillName||'',start:performance.now()+at,x:foe.x-(innerWidth<700?.3:.2)+(k%2?-.03:.03),y:me.y-.075+(k-1)*.03,received:true});
                            renderer.later(()=>{renderer.playerHitFrom=performance.now();renderer.playerHitUntil=renderer.playerHitFrom+(hit.critical?240:170);audio.hit();},at);
                        });
                        renderer.later(()=>renderer.augmentRest(me.x,me.y,event,'target'),Math.max(0,(times[0]||0)-60));
                        duration=Math.max(duration,end+500);landed=0;strikeTimes=null;continue;
                    }
                    if(event.actor==='enemy'&&event.counter&&landed>0){
                        const wait=landed;
                        renderer.later(()=>{const staged=renderer.animateEnemy(event,before),lead=staged?staged.delay||0:0;renderer.later(()=>{hud.addDamage(event,before);if(event.received>0)audio.hit();},Math.max(0,lead-80));},wait);
                        duration=Math.max(duration,wait+900);landed=0;continue;
                    }
                    let staged=null,tickLead=0;
                    if(event.actor==='enemy')staged=renderer.animateEnemy(event,before);else if(event.action==='tick')tickLead=renderer.tickHit(before,event)||0;else staged=renderer.animate(event,before);
                    // 수치는 연출이 닿는 순간에 띄우고, 그때까지 대상의 체력 표시를 붙들어 둔다.
                    const lead=staged?staged.delay||0:tickLead,enemy=event.actor==='enemy';
                    if(!enemy&&event.action!=='tick')strikeTimes=staged&&staged.strikeTimes||null;
                    if(lead>0&&!enemy){hud.holdTarget(lead,before?.target?.hp);renderer.later(()=>hud.addDamage(event,before,staged&&staged.times?staged.times.map(time=>time-lead):null,staged&&staged.receivedAt!=null?staged.receivedAt-lead:null),lead);}
                    else if(lead>80&&enemy)renderer.later(()=>hud.addDamage(event,before),lead-80);
                    else hud.addDamage(event,before);
                    // 타가 나뉜 사건은 대상의 체력 표시도 타마다 내려간다.
                    if(!enemy&&strikeTimes&&staged&&staged.strikeTimes&&before?.target){const times=staged.strikeTimes;let hp=Number(before.target.hp||0);times.forEach((at,index)=>{hp-=(event.hits||[]).reduce((sum,hit)=>sum+((Number(hit&&hit.strike)||1)===index+1?Number(hit.damage||0):0),0);const value=hp;if(index<times.length-1)renderer.later(()=>hud.holdTarget(times[index+1]-at+40,value),at+1);});}
                    if(!enemy&&event.action!=='tick')landed=Math.max(lead,staged&&staged.times&&staged.times.length?staged.times[staged.times.length-1]:0)+150;
                    // 가시 갑옷이 되돌려 준 고정 피해는 적의 몸 위에 뜬다.
                    if(enemy&&Array.isArray(event.reflectedHits)){const point=renderer.targetEffectPoint(before,event,false);event.reflectedHits.filter(hit=>Number(hit&&hit.damage||0)>0).forEach((hit,index)=>hud.pops.add({fixed:true,amount:Number(hit.damage),label:hit.label||'',start:performance.now()+lead+140+index*95,x:point.x,y:point.y}));if(event.reflectedHits.length){renderer.targetHitFrom=performance.now()+lead+140;renderer.targetHitUntil=renderer.targetHitFrom+260;}}
                    if(staged&&staged.cast)duration=Math.max(duration,staged.cast+150);
                    if(event.action==='skill')audio.play('skill',.68);else if(event.damage>0)audio.hit();
                    if(event.criticalCount){audio.play('crit',.82);hud.impact(true);}else if(event.damage>0)hud.impact(false);
                    if(event.received>0)renderer.later(()=>audio.hit(),90);
                    const wave=event.cleared&&event.nextWave;
                    if(event.cleared||event.defeated){
                        const announce=()=>{hud.showBanner(wave?'적 처치':event.cleared?'전투 승리':'전투 종료',wave?'다음 적 '+event.nextWave+' / '+event.waveTotal:'');audio.play(event.cleared?'clear':'fail');};
                        // 2마리 전투의 첫 적: 막타가 닿은 뒤에 쓰러지고 그때 배너가 뜬다. 화면은 쓰러지는 동안만 붙들고, 다음 적의 등장은 입력을 막지 않는다.
                        if(wave){const fall=(enemy?lead:event.action==='tick'?tickLead:Math.max(0,landed-150))+110;waveFrom=enemyId;renderer.fallAt=performance.now()+fall;renderer.fallKind=0;renderer.fallBurst=false;renderer.later(announce,fall);duration=Math.max(duration,fall+WAVE_FALL+130);}
                        // 전투의 마지막 적: 막타가 닿고 한 박자 뒤에 빛으로 부서지고, 부서지는 순간 승리 배너가 뜬다. 다 사라진 뒤에야 화면이 넘어가도록 그만큼 붙든다(쓰러진 적은 장면이 바뀔 때까지 보이지 않는다).
                        else if(event.cleared){const kind=GRAND_KINDS.includes(before?.target?.kind)?2:1,fall=(enemy?lead:event.action==='tick'?tickLead:Math.max(0,landed-150))+(reducedMotion?110:200),broke=fall+FALL_MS[kind]*FALL_BEAT[kind];renderer.fallAt=performance.now()+fall;renderer.fallKind=kind;renderer.fallBurst=false;renderer.fallBroke=false;renderer.later(announce,broke);if(kind>1)renderer.later(()=>hud.impact(true),broke);duration=Math.max(duration,fall+FALL_MS[kind]+520);}
                        else announce();
                    }
                    if(!wave)duration=Math.max(duration,Math.min(2200,850+((event.hits||[]).length+(event.receivedHits||[]).length)*95));
                    duration=Math.max(duration,(window.UltimateCutscene?.find(event,before.player?.cardName)?.duration||0)+150);
                }
                if(seen.size>100){const keep=[...seen].slice(-24);seen.clear();keep.forEach(id=>seen.add(id));}
                logs=(next?.combatLog||[]).slice(0,4).reverse().map(text=>({text:cleanText(text)}));
                initialized=true;
                return duration;
            },
            draw(time, locked) { busy=locked; renderer.render(time); hud.draw(); return hud.regions; },
            stopCutscene() { ultimateCutscene?.reset(); },
            reset() { ultimateCutscene?.reset(); renderer.releaseHold(); renderer.waveShift(false); hud.waveSwap=null; waveFrom=null; strikeTimes=null; renderer.particles=[];renderer.effectSprites=[];hud.pops.clear();renderer.attackAt=-10000;renderer.setState(null);state=null;initialized=false; },
            key(event) {
                if(busy||!state?.inField||event.repeat)return;
                if(event.code==='Space'||event.code==='KeyJ'){event.preventDefault();attack();}
                else if(event.code==='KeyQ'){event.preventDefault();const pages=Math.max(1,Math.ceil(state.skills.length/(innerWidth<650?4:7)));hud.skillPage=((hud.skillPage||0)+1)%pages;}
                else if(/^[1-9]$/.test(event.key)){const skill=state.skills[(hud.skillPage||0)*(innerWidth<650?4:7)+Number(event.key)-1];if(skill)useSkill(skill.name);}
            }
        };
        return;
    }
    const potionShortcuts = window.createCombatShortcuts({ account: window.HFIELD_ME, getState: () => ({ active: !trainingMode && !!state?.inField, items: state?.consumables || [], busy: busy || hud.inEntryTransition() || !!rewards || !!dialog || hud.inConsumableMenu() || !!state?.pendingFragment }), use: useConsumable });

    function addLog(message, tone) {
        String(message || '').split('\n').map(cleanText).filter(line => line && !line.startsWith('/RPGenius')).forEach(line => logs.push({text:line,tone:tone||(line.includes('피해를 입었습니다')||line.includes('실패')?'bad':line.includes('보상')||line.includes('처치')?'good':'')}));
        logs=logs.slice(-12);
    }
    function selectedField(){return state&&(state.fields||[]).find(field=>field&&field.name===selectedFieldName)||null;}
    function openTrainingEditor() {
        if (!trainingMode || !state || !state.training || busy) return;
        trainingAuto=false;
        trainingEditor={tab:'player',page:0,player:Object.assign({},state.training.overrides),target:Object.assign({},state.training.target),edit:null};
    }
    function trainingValue(tab,entry) {
        const values=trainingEditor[tab],fallback=tab==='player'?state.training.stats:state.training.target;
        return Number(Object.hasOwn(values,entry.key)?values[entry.key]:fallback[entry.key]||0);
    }
    function adjustTrainingStat(entry,direction) {
        const e=trainingEditor,value=trainingValue(e.tab,entry),step=entry.percent?entry.step/100:entry.step;
        e[e.tab][entry.key]=Math.round(clamp(value+direction*step,entry.min,entry.max)*1e6)/1e6;
    }
    function trainingNumberKey(key) {
        const edit=trainingEditor&&trainingEditor.edit;if(!edit)return;
        if(key==='Escape'){trainingEditor.edit=null;return;}
        if(key==='Enter') {
            const value=Number(edit.text)/(edit.entry.percent?100:1);
            if(!edit.text.trim()||!Number.isFinite(value)||value<edit.entry.min||value>edit.entry.max||edit.entry.key==='maxCmb'&&!Number.isInteger(value)){edit.error='허용 범위 '+edit.entry.min+' ~ '+edit.entry.max;return;}
            trainingEditor[edit.tab][edit.entry.key]=value;trainingEditor.edit=null;return;
        }
        if(key==='Backspace')edit.text=edit.fresh?'':edit.text.slice(0,-1);
        else if(/^[0-9.\-]$/.test(key)&&edit.text.length<16)edit.text=(edit.fresh?'':edit.text)+key;
        edit.fresh=false;edit.error=null;
    }
    async function configureTraining(body) {
        if(busy)return;trainingAuto=false;setBusy(true);
        try {const result=await request(apiBase+'/configure',body);applyState(result.state);addLog(result.message,result.ok?'good':'bad');if(result.ok){trainingEditor=null;hud.showBanner('훈련 준비 완료','새로운 설정으로 측정을 시작합니다');audio.play('start',.65);}else hud.showBanner('설정 확인',result.message);}
        catch(error){addLog(error.message,'bad');}
        finally{setBusy(false);}
    }
    function showDailyTimes(event) {
        const labels={fever:['피버타임!','최종 피해 +300%'],punch:['펀치타임!','행동 쿨타임 1초'],hit:['히트타임!','추가 피해 +200%']};
        (event.activatedEffects||[]).forEach(effect=>{const text=labels[effect.type];if(!text)return;if(renderer)renderer.timeBurst(effect.type);hud.showBanner(text[0],text[1]+' · 10초');hud.impact(true);audio.play(effect.type==='punch'?'crit':'start',.75);});
    }
    function applyState(next,options) { if(!next)return;state=next;clockOffset=Number(next.serverNow||Date.now())-Date.now();if(!selectedFieldName){const fields=next.fields||[],preferred=[...fields].reverse().find(field=>field.canEnter!==false&&!field.locked)||fields[0];if(preferred)selectedFieldName=preferred.name;}if(renderer){renderer.setState(next);if(!next.inField){const preview=(next.fields||[]).find(field=>field.name===selectedFieldName);if(preview)renderer.previewField(preview);}}potionShortcuts.refresh();if(!next.inField)hud.closeConsumables();if(next.inField&&!(options&&options.deferBgm))audio.playBgm();else audio.stopBgm(); }
    function setBusy(value){busy=value;potionShortcuts.refresh();if(value)requestVersion++;}
    function showDialog(title,message,okLabel) { return new Promise(resolve=>{dialog={title,message,okLabel,cancel:()=>{dialog=null;resolve(false);},ok:()=>{dialog=null;resolve(true);}};}); }
    function rewardTier(list){if((list||[]).some(r=>String(r.rarity||'').startsWith('신화')))return'mythic';if((list||[]).some(r=>String(r.rarity||'').startsWith('초월')))return'transcend';return'normal';}
    function showRewards(list,event){rewards=list||[];rewardMeta=event||{};const tier=rewardTier(rewards);hud.startRewards();hud.impact(true);if(renderer){renderer.rewardBurst(tier);if(rewardMeta.lucky)renderer.timeBurst('lucky');}audio.play('clear',.82);audio.fanfare(rewardMeta.lucky?'mythic':tier);}
    function closeRewards(){rewards=null;rewardMeta=null;if(renderer)renderer.releaseHold();}
    function recoverDailyClear(next) {
        const daily=next&&next.daily;if(!dailyMode||!daily||daily.outcome!=='cleared'||!daily.clearReward)return;
        const key=daily.date+':'+daily.finishedAt;if(lastDailyClearKey===key)return;
        lastDailyClearKey=key;showRewards(next.clearRewards||[],{lucky:daily.clearReward.lucky});
    }
    async function enter(confirmed){
        const field=selectedField();
        if(busy||dialog||!state||state.inField||!field||(!confirmed&&(field.canEnter===false||field.locked)))return;
        audio.unlock();
        const body={confirmed:confirmed===true,fieldName:field.name};
        const ticket=regularMode?null:{...state.ticket,cost:field.ticketCost};
        setBusy(true);
        try{
            const result=await request(apiBase+'/enter',body);
            applyState(result.state,{deferBgm:result.ok});
            addLog(result.message,result.ok?'good':'bad');
            if(result.ok)hud.startEntryTransition(ticket||result.state.activeField||field);
            else if(result.needsConfirmation){
                setBusy(false);
                const accepted=await showDialog('입장 경고',result.message,'입장');
                if(accepted)return enter(true);
                await request(apiBase+'/cancel-entry',{fieldName:field.name});
                addLog('필드 입장을 취소했습니다.');
            }else audio.play('fail',.42);
        }catch(error){addLog(error.message,'bad');audio.play('fail',.42);}
        finally{setBusy(false);}
    }
    async function action(path,body){if(embedded){if(!busy)window.ParadiseBattle.onAction?.(path.slice(1),body);return;}if(busy||hud.inEntryTransition()||hud.inConsumableMenu()||!state||!state.inField||state.pendingFragment)return;audio.unlock();const previous=state;let casting=0;setBusy(true);try{const result=await request(apiBase+path,body||{});applyState(result.state);addLog(result.message,result.ok?'':'bad');if(result.ok){const event=result.event||{};const staged=renderer&&renderer.animate(event,previous)||{delay:0,sound:false,cut:false};if(staged.cut&&event.action==='skill')audio.play('skill',.68);if(staged.delay>0&&previous.target)hud.holdTarget(staged.delay,previous.target.hp);casting=event.berserkCutscene?0:staged.cast||0;const land=()=>{hud.addDamage(event,previous,staged.times?staged.times.map(time=>time-staged.delay):null,staged.receivedAt!=null?staged.receivedAt-staged.delay:null);if(event.action==='skill'){if(!staged.sound&&!staged.cut)audio.play('skill',.68);}else if(event.damage>0||event.killedCount>0)audio.hit();if(event.criticalCount){audio.play('crit',.82);hud.impact(true);}else if(event.damage>0||event.killedCount>0)hud.impact(false);if(event.received>0)setTimeout(()=>audio.hit(),Math.max(90,(staged.receivedAt||0)-staged.delay));};if(staged.delay>0)setTimeout(land,staged.delay);else land();if(regularMode&&event.eliteEncountered){setTimeout(()=>hud.showBanner('엘리트 조우',event.eliteName||'잡몹들을 밀어내며 등장합니다'),350);audio.play('start',.82);hud.impact(true);}if(regularMode&&event.eliteDefeated){hud.showBanner('엘리트 처치','잡몹들이 다시 몰려듭니다');audio.play('clear',.82);hud.impact(true);if((event.rewards||[]).length)setTimeout(()=>showRewards(event.rewards),1450);}if(!regularMode&&event.phaseChanged){hud.showBanner('결계 발동','기둥 두 개를 파괴하세요');audio.play('start',.68);hud.impact(true);}if(!regularMode&&event.pillarDestroyed!=null){const last=event.pillarDestroyed===1;hud.showBanner(last?'결계 붕괴':'기둥 파괴',last?'보상 봉인이 해제됩니다':'남은 기둥 1 / 2');audio.play(last?'clear':'crit',last?.72:.62);hud.impact(true);}if(dailyMode&&!event.cleared)showDailyTimes(event);if(event.cleared){if(dailyMode){lastDailyClearKey=state.daily.date+':'+state.daily.finishedAt;}showRewards(event.rewards||[],event);}if(event.defeated){hud.showBanner('전투 패배');audio.play('fail',.72);hud.impact(true);}}else audio.play('fail',.32);}catch(error){addLog(error.message,'bad');audio.play('fail',.42);}finally{if(casting>0)setTimeout(()=>setBusy(false),casting);else setBusy(false);}}
    async function useConsumable(itemId){if(busy||hud.inEntryTransition()||!state||!state.inField||state.pendingFragment)return;audio.unlock();setBusy(true);try{const result=await request(apiBase+'/use-consumable',{itemId:Number(itemId)});applyState(result.state);addLog(result.message,result.ok?'good':'bad');if(result.ok){const event=result.event||{};if(renderer)renderer.recoveryBurst(event);hud.addRecovery(event);audio.play('potion',.68);}else audio.play('fail',.32);}catch(error){addLog(error.message,'bad');audio.play('fail',.42);}finally{setBusy(false);}}
    function attack(){const now=Date.now()+clockOffset;if(hud.inEntryTransition()||hud.inConsumableMenu()||!state||state.pendingFragment||now<Number(state.nextActionAt||0))return;action('/attack',{});}
    function useSkill(name){const skill=state&&(state.skills||[]).find(s=>s.name===name),now=Date.now()+clockOffset;if(hud.inEntryTransition()||hud.inConsumableMenu()||state&&state.pendingFragment||!skill||now<Number(skill.cooldownEnd||0)||now<Number(state.nextActionAt||0))return;action('/skill',{skillName:name});}
    async function claimFragment(){if(!regularMode||busy||!state||!state.pendingFragment)return;setBusy(true);try{const result=await request(apiBase+'/fragment',{});applyState(result.state);addLog(result.message,result.ok?'good':'bad');if(result.ok){const fragmentEvent=result.event||{},fragmentRewards=Array.isArray(fragmentEvent.rewards)?fragmentEvent.rewards:[];audio.play('clear',.78);hud.showBanner('편린 보상 획득');if(fragmentRewards.length)showRewards(fragmentRewards);}}catch(error){addLog(error.message,'bad');audio.play('fail',.42);}finally{setBusy(false);}}
    async function leave(){if(!state||!state.inField||state.pendingFragment)return;const accepted=await showDialog('필드 퇴장',dailyMode?'중도 퇴장하면 보상을 받을 수 없으며 오늘은 다시 입장할 수 없습니다.':regularMode?'현재 사냥을 끝내고 필드 선택으로 돌아갑니다.':'보상을 받지 못하며 사용한 초대장은 반환되지 않습니다.','퇴장');if(!accepted)return;setBusy(true);try{const result=await request(apiBase+'/leave',{});applyState(result.state);addLog(result.message,result.ok?'':'bad');if(result.ok)audio.stopBgm();}catch(error){addLog(error.message,'bad');}finally{setBusy(false);}}
    function backOrLeave(){if(trainingMode){if(trainingEditor){trainingEditor=null;return;}trainingAuto=false;location.href='/';return;}if(hud.inEntryTransition()||regularMode&&state&&state.pendingFragment)return;if(hud.inConsumableMenu()){hud.closeConsumables();return;}if(dialog){dialog.cancel();return;}if(rewards){closeRewards();return;}if(state&&state.inField)leave();else location.href='/';}
    // 소환수(익테봇/수나타)·지속 피해(유서새김/장비 효과) 틱은 서버에서 백그라운드로 처리되므로 폴링 응답의 events로 데미지 팝업·로그를 그린다
    function showTickEvents(events,previous){(events||[]).forEach((event,index)=>{const damage=Number(event.damage||0),kills=Number(event.killedCount||0);if(!(damage>0||kills>0||event.phaseChanged||event.cleared||event.defeated||event.source==='무한홀덤덱'))return;setTimeout(()=>{if(event.source==='무한홀덤덱'&&renderer)renderer.animate(event,previous);const lead=(damage>0||kills>0)&&renderer&&event.source!=='무한홀덤덱'&&typeof renderer.tickHit==='function'?renderer.tickHit(previous,event)||0:0,land=()=>{hud.addDamage(Object.assign({},event,{skillName:event.skillName||event.source||'',damage,killedCount:kills}),previous);if(damage>0||kills>0){hud.impact(!!event.criticalCount);audio.hit();if(event.criticalCount)audio.play('crit',.82);}};if(lead>0)setTimeout(land,lead);else land();if(regularMode&&event.eliteEncountered){if(renderer)renderer.startEliteIntro(kills);hud.showBanner('엘리트 조우',event.eliteName||'잡몹들을 밀어내며 등장합니다');audio.play('start',.82);hud.impact(true);}else if(regularMode&&event.eliteDefeated){if(renderer)renderer.startMobReturn();hud.showBanner('엘리트 처치','잡몹들이 다시 몰려듭니다');audio.play('clear',.82);hud.impact(true);if((event.rewards||[]).length)setTimeout(()=>showRewards(event.rewards),1450);}else if(!regularMode&&event.phaseChanged){hud.showBanner('결계 발동','기둥 두 개를 파괴하세요');audio.play('start',.68);hud.impact(true);}if(event.cleared&&(!dailyMode||lastDailyClearKey!==state.daily.date+':'+state.daily.finishedAt)){if(dailyMode)lastDailyClearKey=state.daily.date+':'+state.daily.finishedAt;showRewards(event.rewards||[],event);}if(event.defeated){hud.showBanner('전투 패배');audio.play('fail',.72);}},index*140);addLog(event.source==='무한홀덤덱'?event.message:(event.source||'소환수')+' → '+(damage>0?CombatAmounts.compact(damage)+(event.criticalCount?' 치명타 피해':' 피해'):'')+(kills>0?' · '+number(kills)+'마리 처치':''));});}
    async function sync(quiet){if(busy||syncing)return;syncing=true;const version=requestVersion;try{const previous=state,next=await request(apiBase);if(busy||version!==requestVersion)return;applyState(next,{deferBgm:hud.inEntryTransition()});if(previous&&previous.inField&&!hud.inEntryTransition()){showTickEvents(next.events,previous);if(regularMode&&next.inField&&previous.phase!==next.phase&&!(next.events||[]).some(event=>event&&(event.eliteEncountered||event.eliteDefeated))){const event={action:'tick',eliteEncountered:previous.phase==='normal'&&next.phase==='elite',eliteDefeated:previous.phase==='elite'&&next.phase==='normal'};if(renderer)renderer.animate(event,previous);hud.showBanner(event.eliteEncountered?'엘리트 조우':'엘리트 처치',event.eliteEncountered?'잡몹들을 밀어내며 등장합니다':'잡몹들이 다시 몰려듭니다');}}recoverDailyClear(next);if(quiet&&previous&&previous.inField&&!next.inField){addLog('전투가 종료되었습니다.');audio.stopBgm();}}catch(error){if(!quiet)addLog(error.message,'bad');}finally{syncing=false;}}

    document.addEventListener('keydown',event=>{if(trainingEditor){event.preventDefault();if(trainingEditor.edit)trainingNumberKey(event.key);else if(event.key==='Escape')trainingEditor=null;return;}if(event.repeat)return;audio.unlock();const key=event.key.toLowerCase();if(hud.inConsumableMenu()){event.preventDefault();if(key==='escape'||event.code==='KeyP'){hud.closeConsumables();return;}if(key==='arrowleft'){hud.changeConsumablePage(-1,innerWidth,innerHeight);return;}if(key==='arrowright'){hud.changeConsumablePage(1,innerWidth,innerHeight);return;}if(/^[0-9]$/.test(key)){hud.useConsumableAt(key==='0'?9:Number(key)-1,innerWidth,innerHeight);}return;}if(event.code==='KeyP'&&state&&state.inField&&!trainingMode){event.preventDefault();hud.toggleConsumables();return;}if(trainingMode&&key==='s'){event.preventDefault();openTrainingEditor();return;}if(key===' '||key==='j'){event.preventDefault();attack();return;}if(key==='e'&&state&&!state.inField){enter(false);return;}if(key==='escape'){event.preventDefault();backOrLeave();return;}if(/^[1-9]$/.test(key)&&state&&state.inField){const skill=state.skills[(hud.skillPage||0)*(innerWidth<650?4:7)+Number(key)-1];if(skill)useSkill(skill.name);}});
    document.addEventListener('visibilitychange',()=>{if(document.hidden)audio.stopBgm();else{sync(true);if(!hud.inEntryTransition())audio.playBgm();}});
    window.addEventListener('beforeunload',()=>audio.stopBgm());

    addLog('전투 준비 완료');
    sync(false);
    pollTimer=setInterval(()=>{if(state&&state.inField&&!trainingEditor&&!document.hidden)sync(true);},1000);
    setInterval(()=>{if(trainingMode&&trainingAuto&&!trainingEditor&&!document.hidden&&!busy&&state&&Date.now()+clockOffset>=Number(state.nextActionAt||0)&&performance.now()>autoAttackAt){autoAttackAt=performance.now()+300;attack();}},100);
})();
