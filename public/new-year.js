const $ = selector => document.querySelector(selector);
const schedule = document.body.dataset;
// 모바일 절전 중에도 지난 시간을 반영하고 접속 중에는 서버 시각으로 다시 맞춘다.
let offset = Number(schedule.now) - Date.now();
const now = () => offset + Date.now();

if ($('#locked')) {
    const open = Number(schedule.open);
    let timer;
    const unlock = () => {
        clearTimeout(timer);
        const wait = open - now();
        if (wait > 0) timer = setTimeout(unlock, Math.min(wait + 20, 3600000));
        else location.reload();
    };
    unlock();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) unlock(); });
    addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
} else {
    const { createStage } = await import('./new-year-stage.js');
    enter(createStage);
}

function enter(createStage) {
    const midnight = Number(schedule.midnight), end = Number(schedule.end);
    const pray = $('#pray'), sit = $('#sit'), input = $('#chat input'), log = $('#messages'), reward = $('#reward');
    const shore = new Audio('/static/assets/new-year/shore.mp3');
    const music = new Audio('/static/assets/new-year/first-light.mp3');
    const wish = new Audio('/static/assets/new-year/wish.mp3');
    const ambience = [shore, music];
    for (const track of ambience) track.loop = true;
    shore.volume = .49;
    music.volume = .45;
    wish.volume = .59;
    function listen() {
        if (document.hidden) return;
        for (const track of ambience) if (track.paused) track.play().catch(() => {});
    }
    function pauseAudio() {
        for (const track of ambience) track.pause();
        wish.pause();
    }
    listen();
    document.addEventListener('click', listen);
    document.addEventListener('keydown', listen);

    let noticeTimer, chatTimer, claimed = schedule.claimed === 'true', connected = false;
    // 탭마다 다른 조작 번호를 붙여 이전 방향과 지연된 응답을 구분한다.
    const control = crypto.randomUUID();
    let sequence = 0;
    const stage = createStage(now, midnight, action);
    function notice(message) {
        $('#notice').textContent = message;
        clearTimeout(noticeTimer);
        noticeTimer = setTimeout(() => { $('#notice').textContent = ''; }, 2800);
    }
    async function post(path, body) {
        const res = await fetch('/api/new-year/' + path, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
        });
        if (res.status === 410 || res.status === 401) location.replace('/');
        const data = await res.json();
        if (data.claimed) claimed = true;
        if (!res.ok) throw Object.assign(Error(data.error || '다시 시도해주세요.'), { move: data.move });
        return data;
    }
    async function action(body) {
        if (!connected) return;
        if (body.action === 'chat') return post('action', body).catch(e => notice(e.message));
        const seq = ++sequence;
        stage.predict(body);
        try {
            await post('action', { ...body, control, seq });
        } catch (error) {
            if (sequence !== seq) return;
            if (error.move) {
                stage.update({ move: error.move });
                if (error.move.seat == null && error.move.until > now()) action({ action: 'stop' });
            } else stage.cancelPrediction();
            notice(error.message);
        }
    }

    const panel = $('#chat'), [latest, fold] = panel.querySelectorAll('header button');
    const small = matchMedia('(max-width: 660px), (max-height: 520px)');
    let me, pinned = true, composing = false;
    function toLatest() {
        pinned = latest.hidden = true;
        log.scrollTop = log.scrollHeight;
    }
    function expand(open) {
        panel.classList.toggle('open', open);
        fold.setAttribute('aria-expanded', open);
        fold.setAttribute('aria-label', open ? '채팅 접기' : '채팅 펼치기');
        if (open || !small.matches) return;
        input.blur();
        toLatest();
    }
    function message(chat) {
        const player = stage.talk(chat);
        if (!player) return;
        const line = document.createElement('p'), name = document.createElement('b');
        name.textContent = player.name;
        name.dataset.nickname = player.name;
        if (chat.id === me) line.className = 'own';
        line.append(name, ' : ' + chat.text);
        log.append(line);
        if (log.children.length > 60) log.firstChild.remove();
        if (pinned) toLatest();
        panel.classList.add('recent');
        clearTimeout(chatTimer);
        chatTimer = setTimeout(() => panel.classList.remove('recent'), 6500);
    }
    log.onscroll = () => {
        pinned = latest.hidden = log.scrollHeight - log.clientHeight - log.scrollTop < 12;
    };
    new ResizeObserver(() => { if (pinned) toLatest(); }).observe(log);
    latest.onclick = toLatest;
    fold.onclick = () => expand(!panel.classList.contains('open'));
    // 태블릿 키보드로 화면이 낮아져도 입력을 이어 간다.
    function chatLayout() {
        input.placeholder = small.matches ? '대화 입력' : 'Enter로 대화';
        expand(small.matches && document.activeElement === input);
    }
    small.onchange = chatLayout;
    chatLayout();
    // 버튼을 눌러도 입력 중인 키보드를 유지한다.
    panel.onmousedown = e => { if (e.target.closest('button')) e.preventDefault(); };
    document.addEventListener('pointerdown', e => {
        if (!small.matches || !panel.classList.contains('open') || panel.contains(e.target)) return;
        // 무대는 취소된 누르기를 이동이나 앉기로 처리하지 않는다.
        e.preventDefault();
        expand(false);
    }, true);
    if (window.visualViewport) visualViewport.onresize = visualViewport.onscroll = () => {
        const { height, offsetTop } = visualViewport, typing = document.activeElement === input;
        panel.style.setProperty('--pan', (typing ? offsetTop : 0) + 'px');
        panel.style.setProperty('--keyboard',
            (typing ? Math.max(0, document.documentElement.clientHeight - height - offsetTop) : 0) + 'px');
    };
    input.addEventListener('compositionstart', () => { composing = true; });
    input.addEventListener('compositionend', () => { composing = false; });
    $('#chat form').onsubmit = async e => {
        e.preventDefault();
        // 조합 중인 마지막 글자가 전송 뒤 입력창에 남지 않게 한다.
        if (composing) { input.blur(); input.focus(); }
        const text = input.value;
        if (!text.trim()) return input.blur();
        if (await action({ action: 'chat', text }) && input.value === text) input.value = '';
    };
    input.onfocus = () => { stop(); toLatest(); };
    sit.onclick = () => stage.sit();

    const id = $('script[data-character-id]').dataset.characterId;
    const stream = new EventSource('/api/new-year/stream?characterId=' + encodeURIComponent(id));
    stream.onmessage = e => {
        const data = JSON.parse(e.data);
        if (data.exit) return location.replace('/');
        if (data.now) offset = data.now - Date.now();
        if (data.claimed != null) claimed = data.claimed;
        if (data.players) {
            connected = true;
            me = data.me;
            notice('');
        }
        if (data.chat) message(data.chat);
        else {
            const ownInput = data.move?.id === me && data.control === control;
            if (!ownInput || data.seq === sequence) stage.update(data, ownInput);
        }
        tick();
    };
    stream.onerror = () => {
        connected = false;
        sequence++;
        stop();
        sit.disabled = true;
        $('#online').textContent = '–';
        if (stream.readyState === EventSource.CLOSED) location.replace('/');
        else notice('다시 연결 중…');
    };

    function tick() {
        const t = now(), elapsed = t - midnight;
        if (t >= end) return location.replace('/');
        const remaining = Number(schedule.window) - elapsed % 3600000;
        const clock = new Date(t + 9 * 3600000).toISOString().slice(11, 19);
        if ($('#clock').textContent !== clock) $('#clock').textContent = clock;
        pray.hidden = claimed || elapsed < 0 || remaining <= 0;
        const seconds = Math.ceil(remaining / 1000) + '초';
        if (!pray.hidden && pray.lastElementChild.textContent !== seconds) pray.lastElementChild.textContent = seconds;
    }
    const interval = setInterval(tick, 100);
    tick();

    pray.onclick = async () => {
        if (pray.disabled || pray.hidden) return;
        pray.disabled = true;
        stop();
        try {
            const { rewards } = await post('pray', {});
            claimed = true;
            tick();
            $('#gifts').replaceChildren(...rewards.map((gift, i) => {
                const slot = document.createElement('figure'), label = document.createElement('figcaption');
                slot.style.setProperty('--i', i);
                if (gift.icon) {
                    const image = new Image();
                    image.alt = '';
                    image.src = gift.icon;
                    slot.append(image);
                }
                label.textContent = gift.name;
                if (gift.character || gift.count > 1) {
                    const detail = document.createElement('b');
                    detail.textContent = gift.character || gift.count + '장';
                    label.append(detail);
                }
                if (gift.character) slot.className = 'card';
                slot.append(label);
                return slot;
            }));
            stop();
            reward.showModal();
            wish.play().catch(() => {});
            stage.celebrate(reward);
        } catch (e) { notice(e.message); }
        finally { pray.disabled = false; }
    };

    const directions = { ArrowLeft: [-1,0], KeyA: [-1,0], ArrowRight: [1,0], KeyD: [1,0],
        ArrowUp: [0,-1], KeyW: [0,-1], ArrowDown: [0,1], KeyS: [0,1] };
    const keys = new Set();
    function steer(pressed) {
        let x = 0, y = 0;
        // 반대 방향을 함께 누르면 나중에 누른 쪽을 따른다.
        for (const key of keys) {
            const [dx, dy] = directions[key];
            if (dx) x = dx;
            if (dy) y = dy;
        }
        stage.steer(x, y, pressed);
    }
    function stop() {
        keys.clear();
        return stage.release();
    }
    addEventListener('keydown', e => {
        // macOS는 Command를 누른 동안 다른 키의 keyup을 보내지 않는다.
        if (e.key === 'Meta') stop();
        if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey || reward.open) return;
        if (e.target === input) {
            if (e.key === 'Escape') { input.blur(); if (small.matches) expand(false); }
            return;
        }
        if (e.code in directions) {
            e.preventDefault();
            if (!e.repeat) { keys.add(e.code); steer(true); }
        } else if (e.key === 'Enter' && !e.target.closest('button,a')) {
            e.preventDefault();
            if (small.matches) expand(true);
            input.focus();
        } else if (e.code === 'KeyE' && !e.repeat) sit.click();
        else if (e.key === 'Escape' && !e.repeat) {
            if (small.matches && panel.classList.contains('open')) expand(false);
            else if (!stop()) location.assign('/');
        }
    });
    addEventListener('keyup', e => { if (keys.delete(e.code)) steer(false); });
    addEventListener('blur', stop);
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) { stop(); pauseAudio(); }
        else { listen(); tick(); }
    });
    addEventListener('pagehide', () => {
        stream.close(); clearInterval(interval); stage.close(); pauseAudio();
    });
    addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
}
