(function () {
    'use strict';

    const sceneCanvas = document.getElementById('pvpCanvas');
    const hudCanvas = document.getElementById('pvpHud');
    if (!sceneCanvas || !hudCanvas) return;

    const uiAsset = file => '/rpg-ui?file=' + encodeURIComponent(file);
    const effectCatalog = window.CombatEffects || null;
    const ultimateCutscene = window.UltimateCutscene?.create({ now: () => Date.now() + clockOffset, fold: .64 });
    const combatFx = window.CombatFX || null;
    // 연출이 대상에 닿기까지 걸리는 시간(ms). 그만큼 수치와 타격음을 늦춘다.
    const leadOf = played => typeof played === 'number' ? played : played ? played.delay : 0;
    const ASSETS = {
        background: uiAsset('필드/뉴비즈.png'),
        impact: uiAsset('필드/hfield-impact-v2.png')
    };
    const SOUNDS = {
        bgm: uiAsset('boss fight.mp3'), start: uiAsset('sfx/start.mp3'),
        hit0: uiAsset('sfx/hit_0.mp3'), hit1: uiAsset('sfx/hit_1.mp3'), hit2: uiAsset('sfx/hit_2.mp3'),
        crit: uiAsset('sfx/crit.mp3'), skill: uiAsset('sfx/skill.mp3'), clear: uiAsset('sfx/clear.mp3'),
        fail: uiAsset('sfx/fail.mp3'), count: uiAsset('sfx/count.mp3')
    };
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const CARD_AURA_COLORS = { 9: [.5,1,.18,1], 10: [.2,.76,1,1], 11: [1,.12,.1,1] };
    const REASON_LABELS = { ko: 'KO', timeout: '시간 종료', forfeit: '전투 포기' };
    const DASHBOARD_URL = '/?tab=pvp';
    const OPPONENT = String(window.PVP_OPPONENT || '');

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
    // 내 캐릭터는 왼쪽, 상대는 오른쪽(좌우 반전)
    const sideX = (key, narrow) => key === 'opp' ? (narrow ? .76 : .75) : (narrow ? .24 : .25);
    const combatAnchor = (key, role) => {
        const narrow = innerWidth < 700;
        return { x: sideX(key, narrow), y: role === 'actor' ? (narrow ? .64 : .61) : (narrow ? .58 : .51) };
    };
    const combatPopY = () => innerWidth < 700 ? .6 : .44;
    const recoveryPopY = () => innerWidth < 700 ? .66 : .5;

    let stage = 'loading';      // loading | lobby | battle | result
    let view = null;            // BattleView
    let lobby = null;           // { me, opponent } (GET /api/pvp)
    let lobbyError = '';
    let busy = false;
    let polling = false;
    let clockOffset = 0;
    let lastSeq = 0;
    let logs = [];
    let dialog = null;

    const now = () => Date.now() + clockOffset;

    async function request(url, body) {
        const options = body === undefined ? {} : {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {})
        };
        const response = await fetch(url, options);
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error || '요청을 처리하지 못했습니다.');
        return payload;
    }

    // GET /api/pvp/battle는 BattleView를 그대로, POST들은 {ok,message,battle}로 돌려준다
    function extractView(payload) {
        if (!payload || typeof payload !== 'object') return null;
        const candidate = payload.battle && typeof payload.battle === 'object' ? payload.battle : payload;
        if (!candidate || candidate.active === false || !candidate.phase) return null;
        return candidate;
    }

    class PvpAudio {
        constructor() {
            this.context = null;
            this.bgm = new Audio(SOUNDS.bgm);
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
        playBgm() { if (!window.SoundSettings?.muted('bgm') && stage === 'battle') this.bgm.play().catch(() => {}); }
        stopBgm() { this.bgm.pause(); }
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
            this.spriteUrls = { me: '', opp: '' };
            this.sides = { me: null, opp: null };
            this.anim = { me: this.newAnim(), opp: this.newAnim() };
            this.frame = 0;
            this.last = performance.now();
            this.ambientAt = 0;
            this.impactKey = 'opp';
            this.impactUntil = 0;
            this.impactStarted = 0;
            this.impactCritical = false;
            this.impactSkill = false;
            this.initGl();
            // 이펙트 그림을 장면 단위로 움직이는 연출 엔진. 만들 수 없으면 기존의 정적 그림 표시로 남는다.
            this.fx = combatFx && effectCatalog ? combatFx.create({ scene: canvas, muted: () => audio.muted }) : null;
            Object.entries(ASSETS).forEach(([name, url]) => this.loadTexture(name, url));
            this.frame = requestAnimationFrame(time => this.render(time));
        }
        newAnim() { return { attackAt: -9999, kind: 'attack', hitUntil: 0, defendAt: -9999 }; }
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
                precision mediump float; uniform sampler2D uTexture; uniform vec4 uColor; uniform float uMode; uniform float uFlash; varying vec2 vUv;
                void main(){vec4 p;if(uMode<0.5){p=texture2D(uTexture,vUv);p.rgb*=uColor.rgb;p.a*=uColor.a;}else if(uMode<1.5){float d=length((vUv-.5)*2.0);p=vec4(uColor.rgb,(1.0-smoothstep(0.0,1.0,d))*uColor.a);}else if(uMode<2.5){float l=1.0-smoothstep(.025,.22,abs(vUv.y-.5));float e=smoothstep(0.0,.2,vUv.x)*smoothstep(0.0,.2,1.0-vUv.x);p=vec4(uColor.rgb,l*e*uColor.a);}else if(uMode<3.5){p=uColor;}else if(uMode<4.5){float d=length((vUv-.5)*2.0);float ring=1.0-smoothstep(.04,.16,abs(d-.7));float glow=(1.0-smoothstep(.55,1.0,d))*.22;p=vec4(uColor.rgb,max(ring,glow)*uColor.a);}else if(uMode<5.5){float taper=1.0-abs(vUv.y*2.0-1.0);float width=.018+.12*taper*taper;float bend=(vUv.y-.5)*.12;float blade=1.0-smoothstep(width,width+.035,abs(vUv.x-.5+bend));float edge=smoothstep(0.0,.14,vUv.y)*smoothstep(0.0,.14,1.0-vUv.y);p=vec4(uColor.rgb,blade*edge*uColor.a);}else if(uMode<6.5){vec4 t=texture2D(uTexture,vUv);float b=0.0;b+=texture2D(uTexture,vUv+vec2(.006,0.0)).a*3.0;b+=texture2D(uTexture,vUv-vec2(.006,0.0)).a*3.0;b+=texture2D(uTexture,vUv+vec2(0.0,.004)).a*3.0;b+=texture2D(uTexture,vUv-vec2(0.0,.004)).a*3.0;b+=texture2D(uTexture,vUv+vec2(.012,.008)).a*2.0;b+=texture2D(uTexture,vUv+vec2(-.012,.008)).a*2.0;b+=texture2D(uTexture,vUv+vec2(.012,-.008)).a*2.0;b+=texture2D(uTexture,vUv-vec2(.012,.008)).a*2.0;b+=texture2D(uTexture,vUv+vec2(.022,0.0)).a;b+=texture2D(uTexture,vUv-vec2(.022,0.0)).a;b+=texture2D(uTexture,vUv+vec2(0.0,.015)).a;b+=texture2D(uTexture,vUv-vec2(0.0,.015)).a;b+=texture2D(uTexture,vUv+vec2(.026,.018)).a*.7;b+=texture2D(uTexture,vUv+vec2(-.026,.018)).a*.7;b+=texture2D(uTexture,vUv+vec2(.026,-.018)).a*.7;b+=texture2D(uTexture,vUv-vec2(.026,.018)).a*.7;b/=24.8;float glow=pow(clamp(b,0.0,1.0),1.35)*(1.0-t.a*.72);p=vec4(uColor.rgb,glow*uColor.a);}else{vec4 t=texture2D(uTexture,vUv);float b=0.0;b+=texture2D(uTexture,vUv+vec2(.018,0.0)).a*2.0;b+=texture2D(uTexture,vUv-vec2(.018,0.0)).a*2.0;b+=texture2D(uTexture,vUv+vec2(0.0,.012)).a*2.0;b+=texture2D(uTexture,vUv-vec2(0.0,.012)).a*2.0;b+=texture2D(uTexture,vUv+vec2(.035,.024)).a;b+=texture2D(uTexture,vUv+vec2(-.035,.024)).a;b+=texture2D(uTexture,vUv+vec2(.035,-.024)).a;b+=texture2D(uTexture,vUv-vec2(.035,.024)).a;b+=texture2D(uTexture,vUv+vec2(.052,.036)).a*.6;b+=texture2D(uTexture,vUv+vec2(-.052,.036)).a*.6;b+=texture2D(uTexture,vUv+vec2(.052,-.036)).a*.6;b+=texture2D(uTexture,vUv-vec2(.052,.036)).a*.6;b/=14.4;float glow=pow(clamp(b,0.0,1.0),1.18)*(1.0-t.a*.88);p=vec4(uColor.rgb,glow*uColor.a);}p.rgb=mix(p.rgb,vec3(1.0),uFlash);if(p.a<.01)discard;gl_FragColor=p;}`);
            const program = gl.createProgram();
            gl.attachShader(program, vertex); gl.attachShader(program, fragment); gl.linkProgram(program);
            if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
            this.program = program;
            this.loc = {
                position: gl.getAttribLocation(program, 'aPosition'), rect: gl.getUniformLocation(program, 'uRect'),
                rotation: gl.getUniformLocation(program, 'uRotation'), texture: gl.getUniformLocation(program, 'uTexture'),
                color: gl.getUniformLocation(program, 'uColor'), mode: gl.getUniformLocation(program, 'uMode'), flash: gl.getUniformLocation(program, 'uFlash')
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
        setSides(me, opp) {
            this.sides.me = me || null; this.sides.opp = opp || null;
            [['me', me], ['opp', opp]].forEach(([key, side]) => {
                const url = side && side.spriteUrl || '';
                if (url && this.spriteUrls[key] !== url) { this.spriteUrls[key] = url; this.loadTexture(key, url); }
            });
            // 소환이 유지되는 동안 소환수를 주인 곁에 띄워 둔다.
            if (this.fx) ['me', 'opp'].forEach(key => {
                const summon = this.sides[key] && this.sides[key].summon;
                combatFx.companions(this.fx, key, summon && summon.name ? [{ name: summon.name }] : [], { src: combatAnchor(key, 'actor'), dst: combatAnchor(key === 'me' ? 'opp' : 'me', 'target'), srcHalf: .22, dstHalf: .32 });
            });
        }
        // 정적 그림 대신 연출 엔진으로 재생한다. key는 연출이 붙는 쪽: actor 역할이면 시전자, target 역할이면 맞는 쪽이다.
        playFx(key, effectIds, options) {
            const opts = options || {}, role = opts.role === 'actor' ? 'actor' : 'target', other = key === 'me' ? 'opp' : 'me';
            const from = role === 'actor' ? key : opts.from && opts.from !== key ? opts.from : other, to = role === 'actor' ? other : key;
            // after: 궁극기 컷씬이 접힌 뒤에 장면을 시작한다. tags: 장면이 시전자와 대상에게 시키는 몸짓을 어느 쪽 캐릭터가 받는지.
            const played = this.fx.play(effectIds, { role, src: combatAnchor(from, 'actor'), dst: combatAnchor(to, 'target'), srcHalf: .22, dstHalf: .32, event: opts.event, hit: opts.hit, after: this.fxAfter || 0, tags: { a: from, t: to } });
            this.lastPlayed = played;
            return played;
        }
        resize() {
            const dpr = Math.min(2, devicePixelRatio || 1), w = Math.max(1, Math.round(innerWidth * dpr)), h = Math.max(1, Math.round(innerHeight * dpr));
            if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; this.gl.viewport(0, 0, w, h); }
        }
        draw(entry, x, y, w, h, options) {
            const gl = this.gl, opts = options || {}, color = opts.color || [1,1,1,1];
            gl.useProgram(this.program); gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer); gl.enableVertexAttribArray(this.loc.position);
            gl.vertexAttribPointer(this.loc.position, 2, gl.FLOAT, false, 0, 0); gl.uniform4f(this.loc.rect, x, y, w, h);
            gl.uniform1f(this.loc.rotation, opts.rotation || 0); gl.uniform4f(this.loc.color, color[0], color[1], color[2], color[3] == null ? 1 : color[3]);
            gl.uniform1f(this.loc.mode, opts.mode || 0); gl.uniform1f(this.loc.flash, opts.flash || 0); gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, entry && entry.texture || this.white); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }
        fit(name, height, maxWidth) {
            const aspect = this.canvas.width / Math.max(1, this.canvas.height);
            let width = height * Number(this.textures[name] && this.textures[name].aspect || .7) / Math.max(.35, aspect);
            if (width > maxWidth) { height *= maxWidth / width; width = maxWidth; }
            return { width, height };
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
        playEffectAssets(key, effectIds, options) {
            if (!effectCatalog) return;
            if (this.fx) return this.playFx(key, effectIds, options);
            const opts = options || {}, role = opts.role === 'actor' ? 'actor' : 'target';
            const point = combatAnchor(key, role), now = performance.now(), x = point.x, y = Number.isFinite(opts.y) ? opts.y : point.y;
            if (this.recentEffects.size > 128) this.recentEffects.forEach((at, token) => { if (now - at > 5000) this.recentEffects.delete(token); });
            const candidates = effectCatalog.unique(effectIds || []).filter(effectId => now - Number(this.recentEffects.get(key + ':' + role + ':' + effectId) || 0) >= 760);
            const visible = effectCatalog.presentationEffectIds ? effectCatalog.presentationEffectIds(candidates, opts.limit || 2) : candidates.slice(0, opts.limit || 2);
            visible.forEach((effectId, index) => {
                const textureKey = this.effectTexture(effectId);
                if (!textureKey) return;
                const profile = effectCatalog.motionProfile(effectId);
                this.recentEffects.set(key + ':' + role + ':' + effectId, now);
                this.effectSprites.push({ effectId, textureKey, x, y, role, start: now + index * 80, duration: reducedMotion ? Math.max(320, profile.duration * .7) : profile.duration, profile });
            });
            this.effectSprites = this.effectSprites.slice(-8);
        }
        drawEffectAssets(time) {
            this.effectSprites = this.effectSprites.filter(sprite => {
                if (time < sprite.start) return true;
                const progress = (time - sprite.start) / Math.max(1, sprite.duration);
                if (progress >= 1) return false;
                const entry = this.textures[sprite.textureKey];
                if (!entry || entry.failed) return false;
                if (!entry.ready) return true;
                const pulse = Math.sin(Math.min(1, progress) * Math.PI), profile = sprite.profile;
                const scale = (.72 + pulse * .3) * (profile.aura ? .92 + progress * .08 : 1);
                const alpha = clamp(Math.min(progress * 6, (1 - progress) * 2.8), 0, 1) * Number(profile.alpha || .5);
                const fit = this.fit(sprite.textureKey, profile.size * scale, sprite.role === 'actor' ? .32 : .36);
                this.draw(entry, sprite.x, sprite.y - (profile.aura ? progress * .018 : 0), fit.width, fit.height, {
                    color: [1,1,1,alpha], rotation: profile.rotation * (1 - progress) + (profile.aura ? 0 : progress * .025)
                });
                return true;
            });
        }
        combatEffect(key, event, hit, actorKey) {
            const effectIds = effectCatalog && effectCatalog.effectIdsFor
                ? effectCatalog.effectIdsFor(event, 'target', hit)
                : hit && hit.effectIds && hit.effectIds.length ? hit.effectIds : event && event.effectIds;
            if (this.fx) return this.playFx(key, effectIds, { role: 'target', from: actorKey, event, hit });
            this.playEffectAssets(key, effectIds, { role: 'target' });
            const point=combatAnchor(key,'target'),x=point.x,y=point.y,effect=combatEffectProfile(event,hit),color=ELEMENT_EFFECT_COLORS[effect.element]||[.35,.72,1,1];
            const count=reducedMotion?4:10,ring=(ringColor,size,delay)=>this.particle({x,y,life:.48,maxLife:.48,width:size,height:size,color:ringColor,mode:4,grow:.72,gravity:0,delay:delay||0});
            if(effect.kind==='hit'){this.burst(x,y,[1,.2,.12,.68],14);return;}
            if(effect.kind==='burn'){
                ring([1,.14,.02,.62],.1,0);
                for(let i=0;i<count;i++)this.particle({x:x+(Math.random()-.5)*.08,y:y+.055+Math.random()*.035,vx:(Math.random()-.5)*.025,vy:-.09-Math.random()*.13,life:.45+Math.random()*.35,maxLife:.8,width:.012+Math.random()*.016,height:.028+Math.random()*.035,color:i%3?[1,.16,.02,.66]:[1,.72,.08,.62],mode:i%4===0?5:1,gravity:-.025});
                return;
            }
            if(effect.kind==='summon'){
                const origin=combatAnchor(actorKey||key,'actor'),fromX=origin.x,fromY=origin.y,dx=x-fromX,dy=y-fromY,distance=Math.sqrt(dx*dx+dy*dy);
                if(distance>.04)this.particle({x:(fromX+x)/2,y:(fromY+y)/2,life:.34,maxLife:.34,width:distance,height:.011,rotation:Math.atan2(dy,dx),color:[.25,1,.72,.55],mode:2,grow:.08,gravity:0});
                ring([.18,1,.68,.62],.11,0);ring([.4,.65,1,.48],.075,.08);this.burst(x,y,[.24,1,.72,.62],14);return;
            }
            if(effect.kind==='equipment'){
                ring([1,.72,.12,.62],.095,0);ring([.82,.22,1,.5],.13,.07);
                for(let i=0;i<count;i++){const a=i/count*Math.PI*2;this.particle({x:x+Math.cos(a)*.08,y:y+Math.sin(a)*.08,vx:-Math.cos(a)*.09,vy:-Math.sin(a)*.09,life:.45,maxLife:.45,width:i%3===0?.05:.009,height:i%3===0?.003:.009,rotation:a,color:i%2?[1,.72,.12,.64]:[.8,.25,1,.58],mode:i%3===0?2:1,gravity:0});}return;
            }
            if(effect.kind==='skill'){
                ring([color[0],color[1],color[2],.62],.115,0);
                for(let i=0;i<(reducedMotion?2:4);i++){const a=i*Math.PI/(reducedMotion?2:4)+.3;this.particle({x,y,life:.42,maxLife:.42,width:.16+Math.random()*.1,height:.005,rotation:a,color:i%2?[.65,.85,1,.55]:[color[0],color[1],color[2],.58],mode:2,grow:.18,gravity:0});}this.burst(x,y,[color[0],color[1],color[2],.6],12);return;
            }
            if(effect.element==='명'){
                ring([1,.88,.28,.62],.11,0);for(let i=0;i<(reducedMotion?3:7);i++)this.particle({x:x+(Math.random()-.5)*.11,y:y-.1+Math.random()*.05,life:.4,maxLife:.4,width:.13+Math.random()*.1,height:.005,rotation:Math.PI/2,color:[1,.9,.38,.6],mode:2,gravity:0,delay:i*.015});
            }else if(effect.element==='암'){
                ring([.55,.12,1,.62],.13,0);for(let i=0;i<count;i++){const a=Math.random()*Math.PI*2,r=.07+Math.random()*.08;this.particle({x:x+Math.cos(a)*r,y:y+Math.sin(a)*r,vx:-Math.cos(a)*.1,vy:-Math.sin(a)*.1,life:.5,maxLife:.5,width:.009,height:.009,color:[.62,.15,1,.6],mode:1,gravity:0});}
            }else if(effect.element==='수'){
                ring([.05,.7,1,.6],.1,0);for(let i=0;i<count;i++)this.particle({x:x+(Math.random()-.5)*.1,y:y-.05+Math.random()*.08,vx:(Math.random()-.5)*.08,vy:-.03-Math.random()*.08,life:.5,maxLife:.5,width:.007,height:.024,color:i%3?[.04,.68,1,.58]:[.55,.95,1,.6],mode:i%4===0?2:1,gravity:.18});
            }else{ring([1,.2,.03,.62],.105,0);this.burst(x,y,[1,.26,.04,.62],14);}
        }
        castEffect(key,event,role){
            const side=role==='target'?'target':'actor',point=combatAnchor(key,side),y=point.y;
            const effectIds=effectCatalog&&effectCatalog.effectIdsFor?effectCatalog.effectIdsFor(event,side):event&&event.effectIds;
            if(!effectIds||!effectIds.length)return;
            if(this.fx)return this.playFx(key,effectIds,{role:side,event});
            this.playEffectAssets(key,effectIds,{role:side,y});
            const x=point.x,profile=combatEffectProfile(event,null),color=profile.kind==='summon'?[.2,1,.68,1]:ELEMENT_EFFECT_COLORS[profile.element]||[.38,.72,1,1];
            this.particle({x,y:y+.012,life:.48,maxLife:.48,width:.095,height:.095,color:[color[0],color[1],color[2],.42],mode:4,grow:.5,gravity:0});
            this.burst(x,y+.012,[color[0],color[1],color[2],.46],reducedMotion?4:7);
        }
        drawAura(info, key, x, y, w, h, time) {
            const star = Number(info && info.cardStar), tier = star >= 11 ? 11 : star >= 10 ? 10 : star >= 9 ? 9 : 0;
            const texture = this.textures[key];
            if (!tier || !texture || !texture.ready) return;
            const color = CARD_AURA_COLORS[tier], job = info.cardType === '전직',
                pulse = reducedMotion ? .5 : (Math.sin(time / (job ? 300 : 520)) + 1) * .5,
                shimmer = reducedMotion ? .5 : (Math.sin(time / (job ? 155 : 260) + 1.2) + 1) * .5,
                bright = [Math.min(1, color[0]*.72+.28), Math.min(1, color[1]*.72+.28), Math.min(1, color[2]*.72+.28), 1],
                rgba = (source, alpha) => [source[0], source[1], source[2], alpha];
            this.draw(texture, x, y, w, h, { mode: 7, color: rgba(color, (job?.34:.25) + pulse*(job?.2:.14)) });
            this.draw(texture, x, y, w, h, { mode: 6, color: rgba(bright, (job?.62:.46) + shimmer*(job?.2:.14)) });
        }
        // 공격 모션(대상 쪽으로 돌진)
        lunge(key, kind) { const anim = this.anim[key]; anim.attackAt = performance.now(); anim.kind = kind || 'attack'; }
        // 피격 연출: 대상 플래시 + 임팩트 스프라이트 + 파티클
        strike(key, event, hit, actorKey) {
            const now = performance.now(), critical = Number(event && event.criticalCount || 0) > 0, skill = event && event.action === 'skill';
            const lead = leadOf(this.combatEffect(key,event,hit,actorKey)), at = now + lead;
            this.anim[key].hitFrom = at; this.anim[key].hitUntil = at + (critical ? 520 : 360);
            this.impactKey = key; this.impactStarted = at; this.impactUntil = at + (skill ? 520 : 390);
            this.impactCritical = critical; this.impactSkill = skill;
            if(critical&&!this.fx){const point=combatAnchor(key,'target');this.burst(point.x,point.y,[1,.68,.12,.68],16);}
            return lead;
        }
        // 소환수/지속 피해 틱: 공격 모션 없이 대상 피격 연출만
        tickHit(key, event, hit, actorKey) {
            const now = performance.now(), lead = leadOf(this.combatEffect(key,event,hit,actorKey)), at = now + lead;
            this.anim[key].hitFrom = at; this.anim[key].hitUntil = at + 360;
            this.impactKey = key; this.impactStarted = at; this.impactUntil = at + 390; this.impactCritical = false; this.impactSkill = false;
            return lead;
        }
        defendPulse(key) {
            this.anim[key].defendAt = performance.now();
            const point=combatAnchor(key,'actor');
            this.burst(point.x,point.y,[.55,.82,1,1],18);
        }
        drawSide(key, narrow, idle, time) {
            const texture = this.textures[key];
            if (!texture || !texture.ready) return;
            const info = this.sides[key], anim = this.anim[key], mirror = key === 'opp';
            const fit = this.fit(key, narrow ? .62 : .78, narrow ? .46 : .36);
            const progress = clamp((time - anim.attackAt) / (anim.kind === 'skill' ? 620 : 430), 0, 1);
            const lunge = anim.kind === 'buff' ? 0 : progress < 1 ? Math.sin(progress * Math.PI) * .12 * (mirror ? -1 : 1) : 0;
            // 장면이 시키는 몸짓(돌진, 넉백, 번쩍임). 장면이 캐릭터를 직접 움직이는 동안에는 기본 돌진을 쉰다.
            const pose = this.fx ? this.fx.pose(key) : null, px = pose ? pose.nx : 0, py = pose ? pose.ny : 0, psx = pose ? pose.sx : 1, psy = pose ? pose.sy : 1, prot = pose ? pose.rot : 0, palpha = pose ? pose.alpha : 1, pflash = pose ? pose.flash : 0;
            const x = sideX(key, narrow) + (pose || time < (anim.castUntil || 0) ? 0 : lunge) + px, y = (narrow ? .68 : .66) - idle + py;
            const width = (mirror ? -fit.width : fit.width) * psx;
            this.drawAura(info, key, x, y, width, fit.height, time);
            this.draw(null, x, .83, narrow ? .4 : .27, .11, { mode: 1, color: mirror ? [1,.14,.2,.24] : [.08,.45,1,.25] });
            this.draw(texture, x, y + fit.height * (1 - psy) / 2, width, fit.height * psy, { rotation: prot, color: [1, 1, 1, palpha], flash: Math.max(pflash * .85, time >= (anim.hitFrom || 0) && time < anim.hitUntil ? .75 : 0) });
            const pulse = time - anim.defendAt < 620 ? 1 - (time - anim.defendAt) / 620 : 0;
            if (info && Number(info.defendUntil || 0) > now()) {
                const wave = reducedMotion ? .5 : (Math.sin(time / 380) + 1) * .5;
                this.draw(null, x, y + .02, Math.abs(fit.width) * 1.5, fit.height * 1.16, { mode: 4, color: [.45,.78,1, .3 + wave * .24 + pulse * .4] });
            } else if (pulse > 0) {
                this.draw(null, x, y + .02, Math.abs(fit.width) * 1.5, fit.height * 1.16, { mode: 4, color: [.45,.78,1, pulse * .5] });
            }
        }
        render(time) {
            this.resize();
            const gl = this.gl, dt = Math.min(.04, Math.max(0, (time - this.last) / 1000));
            this.last = time;
            gl.clearColor(.005,.01,.025,1); gl.clear(gl.COLOR_BUFFER_BIT);
            const bg = this.cover('background');
            this.draw(this.textures.background, .5, .5, bg.width, bg.height);
            this.draw(null, .5, .5, 1, 1, { mode: 3, color: [.01,.02,.05,.2] });
            const narrow = innerWidth < 700, idle = reducedMotion ? 0 : Math.sin(time / 520) * .005;
            this.drawSide('me', narrow, idle, time);
            this.drawSide('opp', narrow, idle, time);
            if (!this.fx && time < this.impactUntil) {
                const p = clamp((time - this.impactStarted) / Math.max(1, this.impactUntil - this.impactStarted), 0, 1), pulse = Math.sin(p * Math.PI),
                    fit = this.fit('impact', (this.impactSkill ? .36 : .3) * (.76 + pulse * .28), this.impactSkill ? .32 : .26),
                    alpha = Math.pow(1 - p, .5) * .68, impact = combatAnchor(this.impactKey,'target');
                this.draw(this.textures.impact, impact.x, impact.y, fit.width, fit.height, { color: [1,1,1,alpha], rotation: (this.impactSkill ? -.06 : .06) + p * .035 });
                if (this.impactCritical) this.draw(this.textures.impact, impact.x - .008, impact.y + .008, fit.width * .66, fit.height * .66, { color: [1,.86,.52,alpha*.55], rotation: -.75 });
            }
            this.drawEffectAssets(time);
            if (time > this.ambientAt) {
                this.ambientAt = time + (reducedMotion ? 500 : 170);
                this.particle({x:Math.random()<.5?.04:.96,y:.55+Math.random()*.4,vx:(Math.random()-.5)*.01,vy:-.025,life:3,maxLife:3,width:.005+Math.random()*.008,height:.005+Math.random()*.008,color:Math.random()<.5?[.4,.2,1,.55]:[1,.15,.25,.5]});
            }
            this.particles = this.particles.filter(p => {
                if(p.delay>0){p.delay-=dt;return true;}
                p.life -= dt; if (p.life <= 0) return false;
                p.x += p.vx*dt; p.y += p.vy*dt; p.vy += p.gravity*dt; p.rotation += p.spin*dt;
                const progress=1-p.life/p.maxLife,scale=1+p.grow*progress,c = p.color.slice(); c[3] *= clamp(p.life/p.maxLife*2.4, 0, 1);
                this.draw(null, p.x, p.y, p.width*scale, p.height*scale, { mode: p.mode, color: c, rotation: p.rotation });
                return true;
            });
            this.frame = requestAnimationFrame(next => this.render(next));
        }
    }

    class Hud {
        constructor(canvas) {
            this.canvas=canvas;this.ctx=canvas.getContext('2d');this.regions=[];this.images=new Map();this.flashUntil=0;this.flashDuration=1;this.shakeUntil=0;this.banner=null;this.bannerSub='';this.bannerUntil=0;this.pops=DamageNumbers.create({reducedMotion});this.countTick=0;this.resultStarted=0;this.frame=requestAnimationFrame(()=>this.draw());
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
        region(x,y,w,h,action){this.regions.push({x,y,w,h,action});}
        // 보호막은 party.js와 동일하게 HP 바 위 흰색 구간으로 표시
        bar(x,y,w,h,value,max,color,shield){const c=this.ctx;this.cutPath(x,y,w,h,3);c.fillStyle='rgba(0,0,0,.8)';c.fill();const guard=Math.max(0,Number(shield||0)),total=Math.max(Number(max||1),Number(value||0)+guard),fill=w*ratio(value,total);if(fill>0){this.cutPath(x,y,fill,h,3);const g=c.createLinearGradient(x,y,x+w,y);g.addColorStop(0,color);g.addColorStop(1,color==='#b92d2d'?'#f25b42':'#37a4ec');c.fillStyle=g;c.fill();}if(guard>0){c.save();this.cutPath(x,y,w,h,3);c.clip();c.fillStyle='rgba(238,244,255,.88)';c.fillRect(x+fill,y,Math.max(2,w*ratio(guard,total)),h);c.restore();}this.cutPath(x,y,w,h,3);c.strokeStyle='rgba(255,255,255,.24)';c.lineWidth=1;c.stroke();this.line(x+2,y+2,x+Math.max(2,fill-2),y+2,'rgba(255,255,255,.28)',1);}
        badge(right,y,label,color){const c=this.ctx;c.font='800 9px Pretendard, sans-serif';const bw=c.measureText(label).width+12,x=right-bw;this.cutPath(x,y,bw,14,3);c.fillStyle='rgba(10,14,22,.82)';c.fill();c.strokeStyle=color;c.lineWidth=1;c.stroke();this.text(label,x+bw/2,y+7,9,800,'center',color);}
        actionButton(x,y,w,h,opts){
            const c=this.ctx,o=opts||{},kind=o.kind||'skill',disabled=!!o.disabled;
            this.cutPath(x,y,w,h,kind==='attack'?12:7);const g=c.createLinearGradient(x,y,x,y+h);
            if(kind==='rage'){g.addColorStop(0,'#cb511e');g.addColorStop(1,'#682017');}
            else if(kind==='attack'){g.addColorStop(0,disabled?'#3d3233':'#dd5a4e');g.addColorStop(.55,disabled?'#282327':'#9e241e');g.addColorStop(1,'#42100d');}
            else if(kind==='gold'){g.addColorStop(0,disabled?'#34312c':'#f0c56e');g.addColorStop(1,disabled?'#1b1b1d':'#a85f12');}
            else if(kind==='defend'){g.addColorStop(0,disabled?'#252a32':'#23303f');g.addColorStop(1,disabled?'#15171c':'#0d1622');}
            else{g.addColorStop(0,disabled?'#272b32':'#252b36');g.addColorStop(1,disabled?'#15171c':'#11151d');}
            c.fillStyle=g;c.fill();c.strokeStyle=disabled?'rgba(100,105,115,.48)':kind==='attack'?'rgba(255,170,155,.85)':kind==='gold'?'rgba(255,225,154,.9)':kind==='defend'?'rgba(126,196,255,.9)':'rgba(232,176,75,.58)';c.lineWidth=1;c.stroke();
            if(!disabled)this.line(x+8,y+1,x+w*.55,y+1,kind==='attack'?'rgba(255,210,190,.72)':kind==='defend'?'rgba(126,196,255,.8)':'rgba(232,176,75,.75)',2);
            if(o.key)this.text(o.key,x+7,y+9,8,800,'left',disabled?'#656a74':'#b9ad92');
            const labelX=x+w*.5,labelY=y+h*(Number(o.labelYRatio)||(o.sub?.42:.51)),labelSize=kind==='gold'?19:kind==='attack'?18:Math.min(13,Math.max(9,w*.16)),labelColor=disabled?'#747982':kind==='gold'?'#261704':kind==='defend'?'#dcecff':'#f4f1e8';
            // 광폭 버튼: 글자 대신 원형 충전 계기를 그리고, 스킬 이름은 그 아래에 작게 둔다.
            // 이름이 한 줄에 안 들어가면 두 줄로 쓰고, 그만큼 계기를 줄여 위로 올린다.
            const rageLines=o.rage&&effectCatalog&&effectCatalog.rageLabelLines?effectCatalog.rageLabelLines(c,o.label,w-8):[o.label],twoLines=rageLines.length>1,dialY=y+h*(twoLines?.37:.44);
            const dialR=Math.min(w*.34,h*(twoLines?.27:.33)),dial=o.rage&&effectCatalog&&effectCatalog.drawRageDial?effectCatalog.drawRageDial(c,x+w/2,dialY,dialR,o.rage,o.now,{wait:o.wait,dim:disabled&&!(o.rage.activeUntil>o.now)}):null;
            if(dial){this.gameText(effectCatalog.rageDialText(dial),x+w/2,dialY+1,dial.ready?dialR*.6:dialR*.74,'center',dial.active?'#fff3c4':dial.ready?'#ffe9a8':'#f4f1e8',dialR*1.5);rageLines.forEach((line,i)=>this.text(line,x+w/2,y+h-(twoLines?16-i*9:8),twoLines?8:9,800,'center',disabled&&!dial.active?'#8f949e':'#f4f1e8',w-8));}
            else if(kind==='gold'||kind==='attack')this.gameText(o.label,labelX,labelY,labelSize,'center',labelColor,w-12);else this.text(o.label,labelX,labelY,labelSize,900,'center',labelColor,w-12);
            if(o.sub&&!dial)this.text(o.sub,labelX,y+h*.72,9,700,'center',disabled?'#626771':kind==='gold'?'#3e290c':'#9da5b3',w-10);
            if(o.cooldown>0){this.cutPath(x,y,w,h,kind==='attack'?12:7);c.fillStyle='rgba(0,0,0,.64)';c.fill();this.gameText(o.cooldown<10?o.cooldown.toFixed(1):Math.ceil(o.cooldown),x+w/2,y+h/2,16,'center','#ffe28a');}
            if(!disabled)this.region(x,y,w,h,o.action);
        }
        topControls(w){const p=w<700?12:22,bw=42,bh=34;this.panel(p,p,bw,bh,'rgba(170,180,194,.45)');this.line(p+25,p+9,p+15,p+17,'#e4e8ed',2);this.line(p+15,p+17,p+25,p+25,'#e4e8ed',2);this.region(p,p,bw,bh,()=>backOrForfeit());}
        timerHud(w){
            if(stage!=='battle'||!view)return;
            const narrow=w<700,remain=Math.max(0,Number(view.endsAt||0)-now()),danger=remain<10000&&view.phase==='fight';
            const label=Math.floor(remain/60000)+':'+String(Math.floor(remain%60000/1000)).padStart(2,'0');
            const bw=narrow?86:108,bh=narrow?30:34,x=(w-bw)/2,y=narrow?12:22;
            this.panel(x,y,bw,bh,danger?'rgba(224,101,92,.85)':'rgba(232,176,75,.5)');
            this.gameText(label,w/2,y+bh/2,narrow?17:20,'center',danger?'#ff9a90':'#f7f2e8');
        }
        oppPlate(w){
            if(stage!=='battle'||!view||!view.opp)return;
            const side=view.opp,narrow=w<700,pw=narrow?Math.min(226,w*.6):300,ph=(narrow?86:94)+(side.attackOrder?28:0),p=narrow?12:22,x=w-pw-p,y=p+(narrow?40:44),c=this.ctx;
            this.panel(x,y,pw,ph,'rgba(224,101,92,.6)');
            const ps=narrow?46:54,px=x+8,py=y+8,infoX=px+ps+9,infoRight=x+pw-9,infoW=infoRight-infoX,portrait=this.image(side.cardIconUrl || side.cardImageUrl);
            c.save();this.cutPath(px,py,ps,ps,6);c.clip();if(portrait)c.drawImage(portrait,px,py,ps,ps);else{c.fillStyle='#11141b';c.fillRect(px,py,ps,ps);}c.restore();
            this.cutPath(px,py,ps,ps,6);c.strokeStyle='rgba(224,101,92,.7)';c.stroke();
            this.text(side.name,infoX,y+15,narrow?12:14,900,'left','#ffeae5',infoW-52,side?.name);
            this.text('Lv. '+number(side.level),infoRight,y+15,9,800,'right','#c9c8c5');
            this.text('레이팅 '+number(side.rating),infoX,y+32,9,700,'left','#e8b04b',infoW-52);
            if(Number(side.defendUntil||0)>now())this.badge(infoRight,y+25,'방어 중','#7ec4ff');
            const hpY=y+(narrow?46:52),mpY=y+(narrow?66:72);
            this.bar(infoX,hpY,infoW,6,shownHp(side),side.maxHp,'#b92d2d',side.shield);
            this.text(number(shownHp(side))+' / '+number(side.maxHp),infoRight,hpY-8,8,800,'right','#e9e5dc');
            if(side.ehyu){
                this.text('HP로 스킬 사용',infoRight,mpY-5,9,800,'right','#ffa9b4');
            }else{
                this.bar(infoX,mpY,infoW,6,side.resource??side.mp,side.maxResource??side.maxMp,'#147fc4');
                this.text((side.resourceLabel||'MP')+' '+number(side.resource??side.mp),infoRight,mpY-8,8,800,'right','#a9b6c4');
            }
            if(effectCatalog&&side.attackOrder)effectCatalog.drawAttackOrder(this,side.attackOrder,x+8,y+ph-25,pw-16);
        }
        myPlate(w,h){
            if(stage!=='battle'||!view||!view.me)return;
            const side=view.me,narrow=w<700,c=this.ctx,pw=narrow?Math.min(238,w*.62):304,orderHeight=side.attackOrder?28:0,ph=(narrow?84:94)+orderHeight,x=narrow?12:24,y=h-(narrow?172:178)-orderHeight;
            this.panel(x,y,pw,ph,'rgba(232,176,75,.58)');
            const ps=narrow?50:58,px=x+8,py=y+8,infoX=px+ps+9,infoRight=x+pw-9,infoW=infoRight-infoX,portrait=this.image(side.cardIconUrl || side.cardImageUrl);
            c.save();this.cutPath(px,py,ps,ps,6);c.clip();if(portrait)c.drawImage(portrait,px,py,ps,ps);else{c.fillStyle='#11141b';c.fillRect(px,py,ps,ps);}c.restore();
            this.cutPath(px,py,ps,ps,6);c.strokeStyle='rgba(232,176,75,.72)';c.stroke();
            this.text(side.name,infoX,y+16,narrow?13:15,900,'left','#fff5df',infoW-52,side?.name);
            this.text('Lv. '+number(side.level),infoRight,y+16,9,800,'right','#c9c8c5');
            if(Number(side.defendUntil||0)>now())this.badge(px+ps,y+68,'방어 중','#7ec4ff');
            this.text(side.cardFormatted||[side.cardSkin,side.cardName].filter(Boolean).join(' '),infoX,y+34,narrow?8:10,700,'left','#aeb4bf',infoW);
            const hpTextY=y+(narrow?48:52),hpBarY=y+(narrow?54:59),mpTextY=y+(narrow?65:71),mpBarY=y+(narrow?71:78);
            this.text('HP',infoX,hpTextY,8,800,'left','#bbb1a0');
            this.text(number(shownHp(side))+(Number(side.shield||0)>0?' +'+number(side.shield):''),infoRight,hpTextY,8,800,'right','#e9e5dc');
            this.bar(infoX,hpBarY,infoW,6,shownHp(side),side.maxHp,'#b92d2d',side.shield);
            if(side.ehyu){
                this.text('HP로 스킬 사용',infoX,mpTextY+3,9,800,'left','#ffa9b4');
            }else{
                this.text('MP',infoX,mpTextY,8,800,'left','#bbb1a0');
                this.text(number(side.mp),infoRight,mpTextY,8,800,'right','#e9e5dc');
                this.bar(infoX,mpBarY,infoW,6,side.resource??side.mp,side.maxResource??side.maxMp,'#147fc4');
            }
            if(effectCatalog&&side.attackOrder)effectCatalog.drawAttackOrder(this,side.attackOrder,x+8,y+ph-25,pw-16);
        }
        // 소환수·표식·버프 배지를 각 캐릭터 머리 위에 표시
        sideBadges(w,h){
            if(stage!=='battle'||!view)return;
            ['me','opp'].forEach(key=>{
                const side=view[key];if(!side)return;
                const list=[];
                if(side.summon&&side.summon.name)list.push('소환 '+side.summon.name);
                if(side.mark)list.push('표식');
                (side.buffs||[]).forEach(buff=>{if(buff&&buff.name)list.push(buff.name);});
                list.forEach((label,index)=>{
                    const cx=w*sideX(key,w<700);
                    this.ctx.font='800 9px Pretendard, sans-serif';
                    this.badge(cx+(this.ctx.measureText(label).width+12)/2,h*.3+index*17,label,key==='opp'?'#f0a39b':'#9fd7a8');
                });
            });
        }
        combatLog(w,h){
            if(stage!=='battle'||!logs.length)return;
            const narrow=w<700,lines=logs.slice(-4),x=narrow?12:26,base=h-(narrow?182:196)-(view?.me?.attackOrder?28:0),lineH=narrow?14:16;
            lines.forEach((entry,index)=>{
                const alpha=.42+(index+1)/lines.length*.58,col=entry.tone==='bad'?'224,101,92':entry.tone==='good'?'240,197,110':'220,224,230';
                this.text(entry.text,x,base-(lines.length-1-index)*lineH,narrow?9:10,entry.tone==='good'?800:650,'left','rgba('+col+','+alpha+')',Math.min(narrow?w-24:460,w*.48));
            });
        }
        actions(w,h){
            if(stage!=='battle'||!view||!view.me)return;
            const narrow=w<700,locked=view.phase!=='fight',current=now(),actionLeft=Math.max(0,Number(view.me.nextActionAt||0)-current)/1000;
            const all=view.me.skills||[],limit=narrow?4:7,pages=Math.max(1,Math.ceil(all.length/limit));
            this.skillPage=Math.min(this.skillPage||0,pages-1);
            const skills=all.slice(this.skillPage*limit,(this.skillPage+1)*limit),gap=narrow?5:7,maxW=Math.min(narrow?w-24:820,w-40);
            const attackW=narrow?72:118,defendW=narrow?52:82,y=h-(narrow?82:76),ah=narrow?68:62;
            const sw=skills.length?Math.max(40,Math.min(narrow?58:92,(maxW-attackW-defendW-gap*(skills.length+1))/skills.length)):0;
            const usedW=skills.length*(sw+gap)+defendW+gap+attackW,x=(w-usedW)/2;
            if(pages>1)this.actionButton(w/2-65,y-33,130,27,{label:'스킬 '+(this.skillPage+1)+' / '+pages+'  ›',sub:'',key:'',disabled:busy,action:()=>{this.skillPage=(this.skillPage+1)%pages;}});
            skills.forEach((skill,index)=>{
                const left=Math.max(actionLeft,(Number(skill.cooldownEnd||0)-current)/1000),mpLow=skill.resourceLabel==='HP'?view.me.hp<=skill.mpCost:Number((view.me.resource??view.me.mp))<Number(skill.mpCost||0);
                this.actionButton(x+index*(sw+gap),y,sw,ah,{label:skill.rage?String(skill.name||''):String(skill.name||'').slice(0,6),kind:skill.rage&&(skill.rage.activeUntil>current||skill.rage.readyAt<=current&&!(Number(skill.cooldownEnd||0)>current))?'rage':'skill',rage:skill.rage,now:current,wait:(Number(skill.cooldownEnd||0)-current)/1000,sub:skill.rage?'':mpLow&&skill.resourceLabel==='HP'?'HP 부족':number(skill.mpCost)+' '+(skill.resourceLabel||'MP'),key:String(index+1),disabled:busy||locked||left>0||mpLow||view.me.incapacitated||skill.rage?.readyAt>current,cooldown:skill.rage?0:Math.max(0,left),action:()=>useSkill(skill.name)});
            });
            const dx=x+skills.length*(sw+gap);
            const defendLeft=Math.max(actionLeft,(Number(view.me.defendCooldownEnd||0)-current)/1000);
            const basicLeft=Math.max(actionLeft,(Number(view.me.basicUntil||0)-current)/1000);
            this.actionButton(dx,y,defendW,ah,{label:'방어',sub:'D',kind:'defend',disabled:busy||locked||defendLeft>0||view.me.incapacitated,cooldown:Math.max(0,defendLeft),action:()=>defend()});
            this.actionButton(dx+defendW+gap,y,attackW,ah,{label:view.me.incapacitated?'회복 중':'공격',sub:narrow?'J':'SPACE / J',key:'J',kind:'attack',disabled:busy||locked||basicLeft>0||view.me.incapacitated,cooldown:Math.max(0,basicLeft),action:()=>attack()});
        }
        vsCard(side,x,y,cw,ch,accent,narrow){
            const c=this.ctx;this.panel(x,y,cw,ch,accent,true);
            const art=Math.min(cw-26,ch*.52),ax=x+(cw-art)/2,ay=y+16,portrait=this.image(side&&(side.cardIconUrl || side.cardImageUrl));
            c.save();this.cutPath(ax,ay,art,art,8);c.clip();if(portrait)c.drawImage(portrait,ax,ay,art,art);else{c.fillStyle='#11141b';c.fillRect(ax,ay,art,art);}c.restore();
            this.cutPath(ax,ay,art,art,8);c.strokeStyle=accent;c.lineWidth=1;c.stroke();
            this.text(side&&side.name||'-',x+cw/2,ay+art+20,narrow?13:16,900,'center','#f7f2e8',cw-16,side?.name);
            this.text('Lv. '+number(side&&side.level),x+cw/2,ay+art+40,narrow?9:11,700,'center','#aeb4bf',cw-16);
            this.text('레이팅 '+number(side&&side.rating),x+cw/2,ay+art+58,narrow?10:12,900,'center','#e8b04b',cw-16);
            const card=side&&(side.cardFormatted||side.cardName);
            if(card)this.text(card,x+cw/2,ay+art+76,narrow?8:9,700,'center','#8d94a0',cw-16);
        }
        lobbyLayer(w,h){
            if(stage!=='lobby')return;
            const c=this.ctx,narrow=w<700,cx=w/2,top=c.createLinearGradient(0,0,0,h);
            top.addColorStop(0,'rgba(0,0,0,.42)');top.addColorStop(.55,'rgba(0,0,0,.2)');top.addColorStop(1,'rgba(0,0,0,.78)');
            c.fillStyle=top;c.fillRect(0,0,w,h);
            this.gameText('PVP 대전',cx,h*(narrow?.13:.14),narrow?30:42,'center','#fff7e8');
            if(!OPPONENT){
                const pw=Math.min(w-40,narrow?300:420),ph=narrow?152:166,px=cx-pw/2,py=h*.38,bw=narrow?168:196;
                this.panel(px,py,pw,ph,'rgba(232,176,75,.55)',true);
                this.text('대시보드에서 상대를 선택하세요',cx,py+(narrow?46:52),narrow?12:14,800,'center','#f0e6d2',pw-28);
                this.actionButton(cx-bw/2,py+ph-(narrow?66:72),bw,52,{label:'돌아가기',disabled:busy,action:()=>{location.href=DASHBOARD_URL;}});
                return;
            }
            const me=lobby&&lobby.me||null,opponent=lobby&&lobby.opponent||null;
            const cw=narrow?Math.min(150,(w-52)/2):230,ch=narrow?232:270,cy=h*(narrow?.24:.25),gap=narrow?26:78;
            this.vsCard(me,cx-gap/2-cw,cy,cw,ch,'rgba(232,176,75,.62)',narrow);
            this.vsCard(opponent,cx+gap/2,cy,cw,ch,'rgba(224,101,92,.62)',narrow);
            this.gameText('VS',cx,cy+ch*.42,narrow?26:40,'center','#f0a39b');
            if(lobbyError)this.text(lobbyError,cx,cy+ch+22,narrow?9:11,750,'center','#f0a39b',w-30);
            const bw=narrow?168:200,bh=narrow?60:66,by=cy+ch+(narrow?36:44),bx=cx-bw-8;
            this.actionButton(bx,by,bw,bh,{label:'전투 시작',labelYRatio:.42,sub:'E',kind:'gold',disabled:busy||!opponent,action:()=>startBattle()});
            this.actionButton(cx+8,by,bw,bh,{label:'돌아가기',disabled:busy,action:()=>{location.href=DASHBOARD_URL;}});
        }
        countdownLayer(w,h){
            if(stage!=='battle'||!view||view.phase!=='countdown')return;
            const remain=Number(view.startedAt||0)-now();
            if(remain<=0)return;
            const count=Math.max(1,Math.ceil(remain/1000)),frac=(remain%1000)/1000,c=this.ctx,narrow=w<700;
            if(this.countTick!==count){this.countTick=count;audio.play('count',.5);}
            c.save();c.globalAlpha=clamp(frac*1.8,.2,1);c.translate(w/2,h*.42);
            const scale=reducedMotion?1:.72+(1-frac)*.46;c.scale(scale,scale);
            this.gameText(String(count),0,0,narrow?78:112,'center','#fff7e8');
            c.restore();
            this.text('전투 준비',w/2,h*.42+(narrow?62:84),narrow?11:13,800,'center','#e8b04b');
        }
        // 수치의 모양과 움직임은 공용 DamageNumbers가 정한다. 여기서는 어느 쪽 머리 위인지만 정한다.
        addPop(pop){this.pops.add(Object.assign({x:sideX(pop.side||'opp',innerWidth<700),y:combatPopY()},pop));}
        damageLayer(w,h){this.pops.draw(this.ctx,w,h);}
        bannerLayer(w,h){
            if(!this.banner||this.bannerUntil<=performance.now())return;
            const remain=this.bannerUntil-performance.now(),age=1-clamp(remain/1250,0,1),alpha=clamp(Math.min(age*5,remain/220),0,1),narrow=w<700,c=this.ctx,cx=w/2,y=h*(narrow?.3:.33),bw=Math.max(60,Math.min(w-40,narrow?310:460));
            c.save();c.globalAlpha=alpha;
            const glow=c.createRadialGradient(cx,y,0,cx,y,bw*.58);glow.addColorStop(0,'rgba(232,176,75,.2)');glow.addColorStop(1,'rgba(0,0,0,0)');c.fillStyle=glow;c.fillRect(cx-bw*.7,y-70,bw*1.4,140);
            this.line(cx-bw/2,y-22,cx-72,y-22,'rgba(232,176,75,.8)',1);this.line(cx+72,y-22,cx+bw/2,y-22,'rgba(232,176,75,.8)',1);
            this.text(this.banner,cx,y,narrow?25:36,900,'center','#fff8e8');
            if(this.bannerSub)this.text(this.bannerSub,cx,y+29,narrow?10:12,800,'center','#e8b04b');
            c.restore();
        }
        resultLayer(w,h){
            if(stage!=='result'||!view||!view.result)return;
            this.regions=[];
            const c=this.ctx,result=view.result,narrow=w<700,win=result.outcome==='win',cx=w/2,delta=Number(result.ratingDelta||0);
            c.fillStyle='rgba(2,3,6,.88)';c.fillRect(0,0,w,h);
            const glow=c.createRadialGradient(cx,h*.3,0,cx,h*.3,Math.min(w,h)*.6);
            glow.addColorStop(0,win?'rgba(232,176,75,.28)':'rgba(120,26,22,.34)');glow.addColorStop(1,'rgba(0,0,0,0)');
            c.fillStyle=glow;c.fillRect(0,0,w,h);
            this.gameText(win?'승리':'패배',cx,h*.28,narrow?52:76,'center',win?'#ffe4a8':'#e0655c');
            this.text(REASON_LABELS[result.reason]||'',cx,h*.28+(narrow?44:60),narrow?12:14,800,'center','#c9c8c5');
            this.line(cx-Math.min(180,w*.34),h*.46,cx-40,h*.46,'rgba(232,176,75,.6)',1);
            this.line(cx+40,h*.46,cx+Math.min(180,w*.34),h*.46,'rgba(232,176,75,.6)',1);
            this.text('레이팅',cx,h*.52,narrow?10:12,800,'center','#9da5b3');
            this.text(number(result.ratingBefore)+'  →  '+number(result.ratingAfter),cx,h*.52+26,narrow?20:26,900,'center','#f7f2e8');
            this.text('('+(delta>0?'+':'')+number(delta)+')',cx,h*.52+52,narrow?12:14,900,'center',delta>=0?'#7fe0a4':'#e0655c');
            // 방어측(상대) 레이팅 변화
            const oppDelta=Number(result.oppRatingDelta||0),oppName=view.opp&&view.opp.name||'상대';
            if(result.oppRatingBefore!=null)this.text(oppName+'  '+number(result.oppRatingBefore)+' → '+number(result.oppRatingAfter)+'  ('+(oppDelta>0?'+':'')+number(oppDelta)+')',cx,h*.52+72,narrow?10:12,700,'center','#9da5b3',w-40);
            // 플레이 보상 (승패 무관)
            [result.reward,result.bonusReward].filter(reward=>reward&&reward.name).forEach((reward,index)=>{
                const size=narrow?28:34,ry=h*.52+(narrow?100:112)+index*(narrow?34:40),label='보상  '+reward.name+' x'+number(reward.count||1);
                c.font='800 '+(narrow?12:14)+'px Pretendard, sans-serif';
                const tw=c.measureText(label).width,total=size+10+tw,ax=cx-total/2,ay=ry-size/2,frame=this.image(reward.frameUrl),icon=this.image(reward.iconUrl);
                if(frame)c.drawImage(frame,ax,ay,size,size);
                if(icon)c.drawImage(icon,ax,ay,size,size);
                if(!frame&&!icon){this.cutPath(ax,ay,size,size,5);c.fillStyle='rgba(38,32,20,.9)';c.fill();}
                this.text(label,ax+size+10,ry,narrow?12:14,800,'left','#ffe4a8');
            });
            const bw=narrow?190:220;
            const rewardBottom=h*.52+(narrow?100:112)+(result.reward&&result.bonusReward?(narrow?34:40):0)+(narrow?14:17);
            this.actionButton(cx-bw/2,Math.max(h*.78,rewardBottom+18),bw,48,{label:'확인',kind:'gold',disabled:busy,action:()=>closeBattle()});
        }
        dialogLayer(w,h){
            if(!dialog)return;
            this.regions=[];
            const c=this.ctx;c.fillStyle='rgba(0,0,0,.78)';c.fillRect(0,0,w,h);
            const narrow=w<700,bw=Math.min(w-28,narrow?340:420),bh=narrow?196:212,x=(w-bw)/2,y=(h-bh)/2;
            this.panel(x,y,bw,bh,'rgba(232,176,75,.65)',true);
            this.text(dialog.title,w/2,y+42,narrow?21:25,900,'center','#fff7e8');
            this.line(x+38,y+67,x+bw-38,y+67,'rgba(232,176,75,.34)',1);
            cleanText(dialog.message).split('\n').map(cleanText).filter(Boolean).slice(0,4).forEach((line,index)=>this.text(line,w/2,y+96+index*18,narrow?10:12,650,'center','#c9c8c5',bw-34));
            const gap=8,buttonW=(bw-52-gap)/2,by=y+bh-60;
            this.actionButton(x+26,by,buttonW,40,{label:'취소',action:dialog.cancel});
            this.actionButton(x+26+buttonW+gap,by,buttonW,40,{label:dialog.okLabel,kind:'attack',action:dialog.ok});
        }
        loading(w,h){if(stage!=='loading')return;this.ctx.fillStyle='rgba(0,0,0,.68)';this.ctx.fillRect(0,0,w,h);const a=performance.now()/450;this.ctx.beginPath();this.ctx.arc(w/2,h/2,26,a,a+Math.PI*1.35);this.ctx.strokeStyle='#e8b04b';this.ctx.lineWidth=3;this.ctx.stroke();}
        draw(){
            const{w,h}=this.resize(),c=this.ctx;c.clearRect(0,0,w,h);this.regions=[];
            const shake=this.shakeUntil>performance.now()&&!reducedMotion?(Math.random()-.5)*8:0;
            c.save();c.translate(shake,0);
            this.timerHud(w);this.oppPlate(w);this.myPlate(w,h);this.sideBadges(w,h);this.combatLog(w,h);this.actions(w,h);
            this.lobbyLayer(w,h);this.topControls(w);
            this.damageLayer(w,h);this.countdownLayer(w,h);this.bannerLayer(w,h);
            this.resultLayer(w,h);this.dialogLayer(w,h);this.loading(w,h);
            if(this.flashUntil>performance.now()){const left=this.flashUntil-performance.now();c.fillStyle='rgba(255,255,255,'+clamp(left/this.flashDuration,0,.34)+')';c.fillRect(0,0,w,h);}
            c.restore();
            this.frame=requestAnimationFrame(()=>this.draw());
        }
        impact(strong){this.flashDuration=strong?260:130;this.flashUntil=performance.now()+this.flashDuration;if(strong)this.shakeUntil=performance.now()+380;}
        showBanner(text,sub){this.banner=text;this.bannerSub=sub||'';this.bannerUntil=performance.now()+1250;}
    }

    const audio = new PvpAudio();
    let renderer;
    try { renderer = new FieldRenderer(sceneCanvas); } catch (error) { console.error(error); }
    const hud = new Hud(hudCanvas);

    function addLog(message, tone) {
        String(message || '').split('\n').map(cleanText).filter(Boolean).forEach(line => logs.push({ text: line, tone: tone || '' }));
        logs = logs.slice(-12);
    }
    function setBusy(value) { busy = value; }
    function showDialog(title, message, okLabel) {
        return new Promise(resolve => { dialog = { title, message, okLabel, cancel: () => { dialog = null; resolve(false); }, ok: () => { dialog = null; resolve(true); } }; });
    }

    // 사건은 한 번에 하나씩 보인다. 스킬을 시전하는 동안에는 뒤따르는 사건(상대의 반격, 소환수, 지속 피해)을 기다리게 해 전투가 잠시 멈춘다.
    // 서버의 전투는 계속 흐르므로, 멈추는 것은 보여 주는 순서다. 밀린 사건이 많으면 기다림을 줄여 따라잡는다.
    const eventQueue = [], hpHold = { me: null, opp: null };
    let pumping = false, pendingResult = null;
    const shownHp = side => { const key = view && side === view.me ? 'me' : view && side === view.opp ? 'opp' : null; return key && hpHold[key] != null ? Math.max(Number(side.hp || 0), hpHold[key]) : side.hp; };
    function pump() {
        if (pumping) return;
        const event = eventQueue.shift();
        if (!event) {
            hpHold.me = hpHold.opp = null;
            if (pendingResult) { const result = pendingResult; pendingResult = null; stage = 'result'; audio.stopBgm(); showResult(result, false); }
            return;
        }
        pumping = true;
        let wait = 140;
        try { wait = playEvent(event) || 140; } catch (error) { console.warn('[pvp] event', error); }
        if (eventQueue.length > 6) wait = Math.min(wait, 200);
        setTimeout(() => { pumping = false; pump(); }, Math.min(event.berserkCutscene ? 6000 : 4200, wait));
    }

    function applyView(next, options) {
        if (!next) return;
        if (view?.id !== next.id) ultimateCutscene?.reset();
        const silent = !!(options && options.silent);
        clockOffset = Number(next.serverNow || Date.now()) - Date.now();
        const events = (next.events || []).filter(event => Number(event.seq || 0) > lastSeq).sort((a, b) => Number(a.seq || 0) - Number(b.seq || 0));
        lastSeq = events.reduce((max, event) => Math.max(max, Number(event.seq || 0)), Math.max(lastSeq, Number(next.seq || 0)));
        const hadResult = !!(view && view.result);
        // 결과 화면은 남은 사건(마지막 일격의 연출)을 다 보인 뒤에 띄운다.
        const deferResult = !!next.result && !hadResult && !silent && (events.length > 0 || pumping || eventQueue.length > 0);
        if (!silent && view && events.length) ['me', 'opp'].forEach(key => {
            const foe = key === 'me' ? 'opp' : 'me';
            if (hpHold[key] == null && view[key] && events.some(event => (event.actor === 'opp' ? 'opp' : 'me') === foe && Number(event.damage || 0) > 0)) hpHold[key] = Number(view[key].hp || 0);
        });
        view = next;
        stage = next.result && !deferResult && !pendingResult ? 'result' : 'battle';
        if (renderer) renderer.setSides(next.me, next.opp);
        ultimateCutscene?.prepare(next.me?.skills, next.me?.cardName);
        ultimateCutscene?.prepare(next.opp?.skills, next.opp?.cardName);
        if (silent) events.forEach(event => addLog(event.text));
        else { events.forEach(event => eventQueue.push(event)); pump(); }
        if (stage === 'battle') audio.playBgm(); else audio.stopBgm();
        if (next.result && !hadResult) { if (deferResult) pendingResult = next.result; else showResult(next.result, silent); }
    }

    function showResult(result, silent) {
        audio.stopBgm();
        if (silent) return;
        setTimeout(() => {
            hud.impact(true);
            audio.play(result.outcome === 'win' ? 'clear' : 'fail', .8);
        }, 260);
    }

    function playEvent(event) {
        try { return presentEvent(event); }
        finally { if (renderer) renderer.fxAfter = 0; }
    }
    function presentEvent(event) {
        if (!event) return;
        const actor = event.actor === 'opp' ? 'opp' : 'me', target = actor === 'me' ? 'opp' : 'me', action = event.action || 'attack';
        if (!event.effectElement && view && view[actor]) {
            const skill = (view[actor].skills || []).find(entry => entry.name === event.skillName);
            if (skill && skill.element) event.effectElement = skill.element;
        }
        if (effectCatalog) effectCatalog.annotateEvent(event);
        // 궁극기는 컷씬이 먼저 나오고, 컷씬이 접힌 뒤에 이 사건의 장면을 시작한다.
        const cut = ultimateCutscene?.play(event, view?.[actor]?.cardName) || 0;
        // 광폭: 컷인이 도는 동안 시전자에게 점화 장면을 먼저 낸다. 스킬 장면은 그 뒤(fxAfter)에 시작한다.
        if (renderer && renderer.fx && cut > 0 && event.berserkCutscene) renderer.playFx(actor, ['berserk:ignite'], { role: 'actor', event: Object.assign({}, event, { cutMs: cut }) });
        if (renderer) renderer.fxAfter = renderer.fx && cut > 0 ? Math.max(0, cut - 70) : 0;
        // cast: 이 사건의 장면이 끝나는 시각(ms). hitTimes: 타수마다 수치를 낼 시각.
        let cast = 0, hitTimes = null, landAt = 0;
        const note = played => { if (played && typeof played === 'object') { cast = Math.max(cast, played.cast || 0); landAt = Math.max(landAt, played.delay || 0); if (played.hits) hitTimes = played.hits; } return played; };
        const spacing = Math.max(140, (Array.isArray(event.hits) ? event.hits.filter(hit => Number(hit && hit.damage || 0) > 0).length : 0) * 95 + 45);
        const skillAudience = action === 'skill' && effectCatalog && effectCatalog.skillTarget ? effectCatalog.skillTarget(event) : action === 'skill' ? 'target' : null;
        const hasTargetImpact = Number(event.damage || 0) > 0 || (Array.isArray(event.hits) && event.hits.some(hit => Number(hit && hit.damage || 0) > 0));
        addLog(event.text, actor === 'opp' && Number(event.damage || 0) > 0 ? 'bad' : action === 'start' ? 'good' : '');
        if (action === 'start') { hud.showBanner('전투 시작', view && view.opp ? view.opp.name : ''); audio.play('start', .76); hud.impact(true); return; }
        if (action === 'ko' || action === 'timeout' || action === 'forfeit') return;
        if (action === 'skill' && renderer) {
            if (skillAudience === 'actor' || skillAudience === 'both') note(renderer.castEffect(actor,event,'actor'));
            if ((skillAudience === 'target' || skillAudience === 'both') && !hasTargetImpact) note(renderer.castEffect(target,event,'target'));
        }
        if (action === 'defend') { if (renderer) { renderer.defendPulse(actor); renderer.playEffectAssets(actor,event.effectIds,{role:'actor'}); } audio.play('count', .3); return; }
        if (action === 'shield') {
            const amount = Number(event.shield || event.heal || 0);
            if (renderer) renderer.playEffectAssets(actor,event.effectIds,{role:'actor'});
            if (amount > 0) hud.addPop({ side: actor, kind: 'guard', amount, y: recoveryPopY() });
            return;
        }
        if (action === 'heal') {
            if (renderer) renderer.playEffectAssets(actor,event.effectIds,{role:'actor'});
            if (Number(event.heal || 0) > 0) hud.addPop({ side: actor, kind: 'heal', amount: event.heal, y: recoveryPopY() });
            return;
        }
        // 빗나간 스킬도 장면이 닿는 순간에 회피를 띄우고, 장면이 끝날 때까지 다음 사건을 기다리게 한다.
        if (event.dodged) { const miss = () => { if(renderer)renderer.playEffectAssets(target,[effectCatalog&&effectCatalog.id('combat','회피')],{role:'target'});hud.addPop({ side: target, kind: 'miss' }); }; if (landAt > 0) setTimeout(miss, landAt); else miss(); return cast || undefined; }
        const damage = Number(event.damage || 0), critical = Number(event.criticalCount || 0) > 0;
        if (action === 'summon' || action === 'dot' || action === 'tick') {
            const tickHits = Array.isArray(event.hits) && event.hits.length ? event.hits.filter(hit => Number(hit && hit.damage || 0) > 0) : (damage > 0 ? [{ damage, critical }] : []);
            let tickLead = 0;
            tickHits.forEach((hit, index) => {
                const present = () => {
                const shieldAbsorb = hit.type === 'absorbed';
                const summonAbsorb = hit.type === 'summonAbsorbed';
                const lead = renderer ? leadOf(shieldAbsorb || summonAbsorb ? renderer.combatEffect(target,event,hit,actor) : renderer.tickHit(target,event,hit,actor)) : 0;
                const land = () => {
                if (index === 0) hpHold[target] = null;
                hud.addPop({
                    side: target, kind: summonAbsorb ? 'proxy' : 'damage', amount: Number(hit.damage),
                    dot: action === 'dot', minor: true, critical: !!hit.critical, destiny: !!hit.destiny, shield: shieldAbsorb, fixed: effectCatalog.damageStyle(event,hit).fixed, received: target === 'me',
                    label: hit.label || (index === 0 ? event.skillName || (action === 'dot' ? '지속 피해' : '소환수') : '')
                });
                if (!shieldAbsorb && !summonAbsorb) { hud.impact(false); audio.hit(); }
                };
                if (lead > 0) setTimeout(land, lead); else land();
                return lead;
                };
                if (index === 0) tickLead = present(); else setTimeout(present, tickLead + index * 95);
            });
            if (Number(event.targetHeal || 0) > 0) { if(renderer)renderer.playEffectAssets(target,[effectCatalog&&effectCatalog.id('combat','HP 회복')],{role:'actor'});hud.addPop({ side: target, kind: 'heal', amount: event.targetHeal, y: recoveryPopY(), delay: tickHits.length * 95 }); }
            return spacing;
        }
        if (renderer && !(action === 'skill' && skillAudience === 'actor')) renderer.lunge(actor, action);
        const hits = Array.isArray(event.hits) ? event.hits.filter(hit => Number(hit && hit.damage || 0) > 0) : [];
        let hitLead = 0;
        // 타수마다 수치를 낼 시각: 여러 번 때리는 장면은 장면이 정한 시각을 따르고, 그 밖의 줄은 타격 뒤에 잇따른다.
        const hitAt = index => !index || !hitTimes ? hitLead + index * 95 : index < hitTimes.length ? hitTimes[index] : hitTimes[hitTimes.length - 1] + (index - hitTimes.length + 1) * 95;
        if (damage > 0 || hits.length > 0) {
            const displayedHits = hits.length ? hits : [{ damage, critical }];
            // 3타 이상이면 합계를 함께 센다(막힌 타격은 빼고 센다).
            const summed = displayedHits.filter(hit => hit.type !== 'absorbed' && hit.type !== 'summonAbsorbed').length, chain = summed >= 3 ? { size: summed } : null;
            const targetMax = Number(view && view[target] && view[target].maxHp || 0);
            displayedHits.forEach((hit, index) => {
                const present = () => {
                const hitCritical = !!hit.critical;
                const shieldAbsorb = hit.type === 'absorbed';
                const summonAbsorb = hit.type === 'summonAbsorbed';
                const presentationHit = Object.assign({}, hit, { presentationIndex: index });
                const lead = renderer ? leadOf(shieldAbsorb || summonAbsorb ? renderer.combatEffect(target,event,presentationHit,actor) : renderer.strike(target, Object.assign({}, event, { criticalCount: hitCritical ? 1 : 0 }),presentationHit,actor)) : 0;
                if (index === 0 && renderer) note(renderer.lastPlayed);
                const land = () => {
                if (index === 0) hpHold[target] = null;
                hud.addPop({
                    side: target, kind: summonAbsorb ? 'proxy' : 'damage', amount: Number(hit.damage),
                    shield: shieldAbsorb, fixed: effectCatalog.damageStyle(event,hit).fixed, received: target === 'me', critical: hitCritical, destiny: !!hit.destiny,
                    label: hit.label || (index === 0 ? event.skillName || '' : ''), ratio: targetMax > 0 ? Number(hit.damage) / targetMax : null, chain
                });
                if (!shieldAbsorb && !summonAbsorb) {
                    audio.hit();
                    if (hitCritical) { audio.play('crit', .82); hud.impact(true); } else hud.impact(false);
                }
                };
                if (lead > 0) setTimeout(land, lead); else land();
                return lead;
                };
                if (index === 0) hitLead = present(); else setTimeout(present, hitAt(index));
            });
            if (action === 'skill' && (cut || !(renderer && renderer.fx))) audio.play('skill', .68);
        } else if (action === 'skill' && (cut || !(renderer && renderer.fx))) audio.play('skill', .68);
        const after = hits.length ? hitAt(hits.length - 1) : hitLead;
        const reflectedHits = Array.isArray(event.reflectedHits) ? event.reflectedHits.filter(hit => Number(hit && hit.damage || 0) > 0) : [];
        reflectedHits.forEach((hit, index) => setTimeout(() => { if(renderer)renderer.combatEffect(actor,{action:'dot',skillName:'가시 반사',effectElement:'암',effectIds:hit.effectIds},hit,target);hud.addPop({ side: actor, kind: 'reflect', amount: hit.damage, label: hit.label || '가시 반사' }); }, after + (index + 1) * 95));
        if (reflectedHits.length === 0 && Number(event.selfDamage || 0) > 0) { if(renderer)renderer.playEffectAssets(actor,[effectCatalog&&effectCatalog.id('combat','자해')],{role:'target'});hud.addPop({ side: actor, received: true, minor: true, amount: event.selfDamage, delay: 120 + after }); }
        if (Number(event.heal || 0) > 0) { if(renderer)renderer.playEffectAssets(actor,[effectCatalog&&effectCatalog.id('combat','HP 회복')],{role:'actor'});hud.addPop({ side: actor, kind: 'heal', amount: event.heal, y: recoveryPopY(), delay: 120 + after }); }
        if (Number(event.mpRecovery || 0) > 0) { if(renderer)renderer.playEffectAssets(actor,[effectCatalog&&effectCatalog.id('combat','MP 회복')],{role:'actor'});hud.addPop({ side: actor, kind: 'mana', amount: event.mpRecovery, y: recoveryPopY()+.04, delay: 150 + after }); }
        if (Number(event.targetHeal || 0) > 0) { if(renderer)renderer.playEffectAssets(target,[effectCatalog&&effectCatalog.id('combat','HP 회복')],{role:'actor'});hud.addPop({ side: target, kind: 'heal', amount: event.targetHeal, y: recoveryPopY(), delay: 120 + after }); }
        // 장면이 시전자를 직접 움직이는 스킬은 기본 돌진을 쉬게 하고, 장면이 끝날 때까지 다음 사건을 기다리게 한다.
        if (action === 'skill' && renderer && renderer.fx) renderer.anim[actor].castUntil = performance.now() + cast;
        return Math.max(spacing, action === 'skill' ? cast : 0);
    }

    async function loadLobby() {
        ultimateCutscene?.reset();
        stage = 'lobby';
        try {
            const payload = await request('/api/pvp');
            const opponents = payload.daily && payload.daily.opponents || [];
            lobby = { me: lobbyMe(payload.me), opponent: opponents.find(entry => entry.name === OPPONENT) || null };
            if (OPPONENT && !lobby.opponent) lobbyError = '오늘의 상대 목록에서 찾을 수 없는 상대입니다.';
            if (renderer) renderer.setSides(lobby.me, lobby.opponent);
        } catch (error) {
            lobbyError = error.message;
        }
    }
    // GET /api/pvp의 me.mainCard를 상대 슬롯과 같은 필드 이름으로 정규화
    function lobbyMe(me) {
        if (!me) return null;
        const card = me.mainCard || {};
        return {
            name: me.name, level: me.level, rating: me.rating, spriteUrl: card.spriteUrl || '',
            cardName: card.name, cardFormatted: card.formatted, cardImageUrl: card.imageUrl, cardIconUrl: card.iconUrl, cardStar: card.star, cardType: card.type
        };
    }

    async function poll() {
        if (busy || polling) return;
        polling = true;
        try {
            const next = extractView(await request('/api/pvp/battle?since=' + lastSeq));
            if (next) applyView(next);
            else if (view && !view.result) { view = null; lastSeq = 0; audio.stopBgm(); loadLobby(); }
        } catch (_) { /* 폴링 실패는 무시하고 다음 주기에 재시도 */ }
        finally { polling = false; }
    }

    async function startBattle() {
        if (busy || stage !== 'lobby' || !OPPONENT) return;
        audio.unlock(); setBusy(true);
        try {
            const payload = await request('/api/pvp/battle/start', { opponent: OPPONENT });
            const next = extractView(payload);
            if (next) applyView(next);
            else { addLog(payload.message || '전투를 시작하지 못했습니다.', 'bad'); audio.play('fail', .42); }
        } catch (error) { addLog(error.message, 'bad'); audio.play('fail', .42); }
        finally { setBusy(false); }
        if (stage === 'battle') poll();
    }

    async function act(path, body) {
        if (busy || dialog || stage !== 'battle' || !view || view.phase !== 'fight') return;
        audio.unlock(); setBusy(true);
        try {
            const payload = await request(path, body || {});
            if (payload && payload.ok === false) { addLog(payload.message, 'bad'); audio.play('fail', .38); }
            const next = extractView(payload);
            if (next) applyView(next);
        } catch (error) { addLog(error.message, 'bad'); audio.play('fail', .42); }
        finally { setBusy(false); }
    }
    function ready() { return view && view.me && !view.me.incapacitated && now() >= Number(view.me.nextActionAt || 0); }
    function attack() { if (ready() && now() >= Number(view.me.basicUntil || 0)) act('/api/pvp/battle/attack', {}); }
    function defend() { if (ready() && now() >= Number(view.me.defendCooldownEnd || 0)) act('/api/pvp/battle/defend', {}); }
    function useSkill(name) {
        const skill = view && view.me && (view.me.skills || []).find(entry => entry.name === name);
        if (!skill || !ready() || now() < Number(skill.cooldownEnd || 0) || now() < skill.rage?.readyAt) return;
        act('/api/pvp/battle/skill', { skillName: name });
    }

    async function forfeit() {
        if (busy || !view || view.result) return;
        const accepted = await showDialog('전투 포기', '패배로 기록됩니다.', '포기');
        if (!accepted) return;
        setBusy(true);
        try {
            const next = extractView(await request('/api/pvp/battle/forfeit', {}));
            if (next) applyView(next);
        } catch (error) { addLog(error.message, 'bad'); }
        finally { setBusy(false); }
    }

    async function closeBattle() {
        if (busy) return;
        setBusy(true);
        try { await request('/api/pvp/battle/close', {}); } catch (_) { /* 결과 화면은 닫고 대시보드로 */ }
        location.href = DASHBOARD_URL;
    }

    function backOrForfeit() {
        if (dialog) { dialog.cancel(); return; }
        if (stage === 'result') { closeBattle(); return; }
        if (stage === 'battle' && view && !view.result) { forfeit(); return; }
        location.href = DASHBOARD_URL;
    }

    document.addEventListener('keydown', event => {
        if (event.repeat) return;
        audio.unlock();
        const key = event.key.toLowerCase();
        if (key === 'escape') { event.preventDefault(); backOrForfeit(); return; }
        if (dialog) { if (key === 'enter') dialog.ok(); return; }
        if (stage === 'result') { if (key === 'enter' || key === ' ') { event.preventDefault(); closeBattle(); } return; }
        if (stage === 'lobby') { if (key === 'e') startBattle(); return; }
        if (stage !== 'battle') return;
        if (key === ' ' || key === 'j') { event.preventDefault(); attack(); return; }
        if (key === 'd') { event.preventDefault(); defend(); return; }
        if (/^[1-9]$/.test(key)) {
            const skill = view && view.me && (view.me.skills || [])[(hud.skillPage || 0) * (innerWidth < 700 ? 4 : 7) + Number(key) - 1];
            if (skill) useSkill(skill.name);
        }
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) audio.stopBgm(); else { audio.playBgm(); poll(); } });
    window.addEventListener('beforeunload', () => audio.stopBgm());

    (async function boot() {
        try {
            const next = extractView(await request('/api/pvp/battle?since=0'));
            if (next) applyView(next, { silent: true });
            else await loadLobby();
        } catch (error) {
            lobbyError = error.message;
            stage = 'lobby';
        }
        if (stage === 'battle') addLog('전투를 이어서 진행합니다.');
        setInterval(() => { if (view && (view.phase === 'countdown' || view.phase === 'fight')) poll(); }, 1000);
    })();
})();
