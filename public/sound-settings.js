/* 소리 설정. 효과음과 배경음의 크기를 한곳(localStorage 'sound-settings')에서 정하고, 페이지의 모든 소리에 적용한다.
   화면마다 따로 있던 소리 켜고 끄기 단추를 대신한다. 모든 페이지에서 다른 스크립트보다 먼저 싣는다.

   적용 방식: 소리를 내는 코드를 하나하나 고치지 않고 출구 두 곳을 붙잡는다.
   - Web Audio: 컨텍스트의 destination을 컨텍스트마다 하나 둔 볼륨 노드로 바꿔 준다(효과음으로 센다).
   - <audio>, <video>: volume과 muted를 감싸, 코드가 정한 값에 설정값을 곱해 실제 값으로 넣는다.
     되풀이(loop)하는 요소는 배경음, 나머지는 효과음으로 센다. 재생 중인 요소는 설정이 바뀌면 바로 따라간다.
   iOS는 요소의 volume을 바꿀 수 없어서, 0일 때는 muted로 끈다(중간 크기는 그 기기에서 원래 크기로 난다).

   화면에 놓는 슬라이더는 계정 메뉴(account-gameplay.js)의 '전체 효과음', '전체 배경음' 두 줄뿐이다. 화면마다 따로 단추를 두지 않는다.
   코드에서 쓸 때: SoundSettings.get('sfx'), SoundSettings.gain('sfx'), SoundSettings.muted('bgm'), SoundSettings.set('sfx', 0.5), SoundSettings.onChange(fn). */
(function (root) {
  'use strict';
  if (!root || root.SoundSettings) return;
  const KEY = 'sound-settings', CHANNELS = ['sfx', 'bgm'];
  const clamp = value => Math.max(0, Math.min(1, Number(value) || 0));
  const state = { sfx: 1, bgm: 1 }, listeners = new Set();

  function read() {
    try {
      const saved = JSON.parse(root.localStorage.getItem(KEY) || 'null');
      if (saved) CHANNELS.forEach(channel => { if (saved[channel] != null) state[channel] = clamp(saved[channel]); });
    } catch (_) { /* 저장소를 못 쓰면 기본 크기로 둔다 */ }
  }
  read();
  // 슬라이더 값(0~1)을 실제 배율로. 제곱으로 줄여야 가운데가 절반쯤으로 들린다.
  const gain = channel => { const value = state[channel === 'bgm' ? 'bgm' : 'sfx']; return value * value; };
  const muted = channel => state[channel === 'bgm' ? 'bgm' : 'sfx'] <= 0;

  // ---- Web Audio ----
  const buses = new WeakMap(), contexts = [];
  const Context = root.AudioContext || root.webkitAudioContext;
  function owner(proto, name) {
    for (let p = proto; p; p = Object.getPrototypeOf(p)) { const d = Object.getOwnPropertyDescriptor(p, name); if (d) return { proto: p, desc: d }; }
    return null;
  }
  if (Context) {
    const found = owner(Context.prototype, 'destination');
    if (found && found.desc.get && found.desc.configurable) {
      const Offline = root.OfflineAudioContext || root.webkitOfflineAudioContext;
      Object.defineProperty(found.proto, 'destination', {
        configurable: true, enumerable: found.desc.enumerable,
        get() {
          const real = found.desc.get.call(this);
          if (Offline && this instanceof Offline) return real;
          let bus = buses.get(this);
          if (!bus) {
            try { bus = this.createGain(); bus.gain.value = gain('sfx'); bus.connect(real); } catch (_) { return real; }
            buses.set(this, bus);
            contexts.push(root.WeakRef ? new root.WeakRef(this) : { deref: () => this });
          }
          return bus;
        }
      });
    }
  }
  function applyContexts() {
    for (let i = contexts.length - 1; i >= 0; i--) {
      const context = contexts[i].deref(), bus = context && buses.get(context);
      if (!bus || context.state === 'closed') { contexts.splice(i, 1); continue; }
      try { bus.gain.setTargetAtTime(gain('sfx'), context.currentTime, .03); } catch (_) { bus.gain.value = gain('sfx'); }
    }
  }

  // ---- <audio>, <video> ----
  const Media = root.HTMLMediaElement;
  const wanted = new WeakMap(), wantedMute = new WeakMap(), watched = new WeakSet(), playing = new Set();
  let applyMedia = () => {};
  if (Media) {
    const volume = owner(Media.prototype, 'volume'), mute = owner(Media.prototype, 'muted'), play = Media.prototype.play;
    if (volume && volume.desc.set && volume.desc.configurable && mute && mute.desc.set && mute.desc.configurable) {
      const channelOf = element => element.loop ? 'bgm' : 'sfx';
      applyMedia = element => {
        const channel = channelOf(element);
        if (!wanted.has(element)) wanted.set(element, volume.desc.get.call(element));
        if (!wantedMute.has(element)) wantedMute.set(element, mute.desc.get.call(element));
        try { volume.desc.set.call(element, clamp(wanted.get(element) * gain(channel))); } catch (_) { /* 바꿀 수 없는 기기 */ }
        mute.desc.set.call(element, wantedMute.get(element) || muted(channel));
      };
      Object.defineProperty(volume.proto, 'volume', {
        configurable: true, enumerable: volume.desc.enumerable,
        get() { return wanted.has(this) ? wanted.get(this) : volume.desc.get.call(this); },
        set(value) {
          const next = Number(value);
          if (!(next >= 0 && next <= 1)) { volume.desc.set.call(this, value); return; } // 잘못된 값은 브라우저가 던지게 둔다
          wanted.set(this, next); applyMedia(this);
        }
      });
      Object.defineProperty(mute.proto, 'muted', {
        configurable: true, enumerable: mute.desc.enumerable,
        get() { return wantedMute.has(this) ? wantedMute.get(this) : mute.desc.get.call(this); },
        set(value) { wantedMute.set(this, !!value); applyMedia(this); }
      });
      Media.prototype.play = function () {
        applyMedia(this);
        playing.add(this);
        if (!watched.has(this)) {
          watched.add(this);
          const drop = () => playing.delete(this);
          this.addEventListener('pause', drop); this.addEventListener('ended', drop); this.addEventListener('emptied', drop);
        }
        return play.apply(this, arguments);
      };
    }
  }

  function apply() {
    applyContexts();
    playing.forEach(element => applyMedia(element));
    listeners.forEach(fn => { try { fn(Object.assign({}, state)); } catch (error) { root.console && root.console.warn('[sound-settings]', error); } });
  }
  function set(channel, value, keep) {
    if (!CHANNELS.includes(channel)) return;
    const next = Math.round(clamp(value) * 100) / 100;
    if (next === state[channel]) return;
    state[channel] = next;
    if (!keep) { try { root.localStorage.setItem(KEY, JSON.stringify(state)); } catch (_) { /* 무시 */ } }
    apply();
  }
  // 다른 탭에서 바꾼 값도 따라간다.
  root.addEventListener('storage', event => {
    if (event.key !== KEY) return;
    const before = Object.assign({}, state);
    read();
    if (CHANNELS.some(channel => before[channel] !== state[channel])) apply();
  });

  root.SoundSettings = {
    get: channel => state[channel === 'bgm' ? 'bgm' : 'sfx'],
    gain, muted, set,
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  };
})(typeof window != 'undefined' ? window : null);
