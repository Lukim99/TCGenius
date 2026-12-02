export function mountWinterExpress(root, { el, api, postApi, showConfirm, setHeaderPoint }) {
    const STYLE = '/static/winter-express.css';
    const ASSET = '/static/assets/winter-express/';
    const alreadyLinked = [...document.head.querySelectorAll('link[rel="stylesheet"]')].some(link => link.getAttribute('href') === STYLE);
    if (!alreadyLinked) document.head.append(el('link', { rel: 'stylesheet', href: STYLE }));
    root.classList.add('wx');

    let state, busy = false, revision = 0, selectedId, muted = false;
    let message = '', failed = false, collected = '', pending = '', receipt = [];
    let frame = null, sceneCount = 0;
    try { muted = localStorage.getItem('winter-express-muted') === '1'; } catch {}

    // Recorded effects only: select, purchase, claim, complete.
    const sounds = {};
    function play(name) {
        if (muted) return;
        try {
            const audio = sounds[name] ||= new Audio(ASSET + name + '.ogg');
            audio.volume = 0.4;
            audio.currentTime = 0;
            const started = audio.play();
            if (started && started.catch) started.catch(() => {});
        } catch {}
    }

    const amount = value => (typeof value === 'number' ? value.toLocaleString() : String(value)) + 'P';
    const canModal = typeof HTMLDialogElement === 'function' && typeof HTMLDialogElement.prototype.showModal === 'function';

    async function refresh() {
        if (busy) return;
        const request = ++revision;
        const next = await api('/api/winter-express');
        if (request !== revision || busy) return;
        state = next; message = ''; failed = false; collected = ''; receipt = [];
        render();
    }

    function rewardStrip(rewards) {
        if (!rewards.length) return el('span', { class: 'wx-no-reward', 'aria-hidden': 'true' });
        return el('ul', { class: 'wx-loot' }, ...rewards.map(reward => el('li', null,
            el('span', { class: 'wx-icon' }, !!reward.iconUrl && el('img', { src: reward.iconUrl, alt: '', loading: 'lazy' })),
            el('span', { class: 'wx-name' }, String(reward.name)),
            reward.count > 1 && el('b', null, '×' + reward.count.toLocaleString()))));
    }

    // Shared modal scene: purchase confirmation and completion use the same crafted frame.
    function scene({ tone, title, rows = [], warning, rewards = [], confirmLabel, cancelLabel }) {
        return new Promise(resolve => {
            let settled = false, dialog;
            const settle = result => {
                if (settled) return;
                settled = true;
                try { dialog.close(); } catch {}
                dialog.remove();
                resolve(result);
            };
            const heading = el('h2', { class: 'wx-scene-title' }, title);
            heading.id = 'wx-scene-title-' + (++sceneCount);
            const confirm = el('button', { type: 'button', class: 'wx-scene-confirm', 'data-wx-action': 'confirm', onclick: () => settle(true) }, confirmLabel);
            const cancel = cancelLabel ? el('button', { type: 'button', class: 'wx-scene-cancel', 'data-wx-action': 'cancel', onclick: () => settle(false) }, cancelLabel) : null;
            dialog = el('dialog', { class: 'wx-dialog wx-dialog-' + tone },
                el('div', { class: 'wx-scene' },
                    el('div', { class: 'wx-scene-art', 'aria-hidden': 'true' }),
                    el('img', { class: 'wx-scene-seal', src: ASSET + 'seal.webp', alt: '' }),
                    el('div', { class: 'wx-scene-body' },
                        heading,
                        rows.length > 0 && el('dl', { class: 'wx-scene-rows' }, ...rows.map(([term, value]) =>
                            el('div', null, el('dt', null, term), el('dd', null, value)))),
                        rewards.length > 0 && rewardStrip(rewards),
                        !!warning && el('p', { class: 'wx-scene-warning' }, warning),
                        el('div', { class: 'wx-scene-actions' }, !!cancel && cancel, confirm))));
            dialog.setAttribute('aria-labelledby', heading.id);
            dialog.addEventListener('cancel', event => { event.preventDefault(); settle(false); });
            dialog.addEventListener('close', () => settle(false));
            dialog.addEventListener('click', event => { if (event.target === dialog) settle(false); });
            document.body.append(dialog);
            try {
                dialog.showModal();
                // The irreversible choice never has the confirming button focused by default.
                (cancel || confirm).focus();
            } catch {
                settled = true;
                dialog.remove();
                resolve(undefined);
            }
        });
    }

    async function confirmPurchase(offer) {
        if (canModal) {
            play('select');
            const answer = await scene({
                tone: offer.tone, title: offer.title, rows: offer.rows, warning: offer.warning,
                confirmLabel: '구매하기', cancelLabel: '취소',
            });
            if (answer !== undefined) return answer;
        }
        return showConfirm(offer.question + (offer.warning ? ' ' + offer.warning : ''), '구매하기');
    }

    async function act(path, payload, offer, success) {
        if (busy) return;
        busy = true; ++revision;
        const finish = path === 'claim' && payload.track === 'complete';
        const key = path === 'claim' ? (finish ? 'complete' : payload.track + '-' + payload.level) : payload.track;
        const focused = document.activeElement?.dataset?.wxAction;
        let celebrate = false;
        message = ''; failed = false; collected = ''; receipt = [];
        render();
        try {
            if (offer && !await confirmPurchase(offer)) return;
            pending = key;
            render();
            state = await postApi('/api/winter-express/' + path, payload);
            setHeaderPoint(state.point);
            if (path === 'claim') {
                // Only celebrate what the server actually recorded.
                if (state.claimed.includes(key)) {
                    collected = key;
                    message = success;
                    receipt = finish ? state.complete : (state.stages.find(stage => stage.level === payload.level)?.[payload.track] || []);
                    celebrate = finish;
                    play(finish ? 'complete' : 'claim');
                }
            } else {
                message = success;
                play('purchase');
            }
        } catch (error) {
            message = (error && error.message) || '요청을 처리하지 못했습니다.';
            failed = true;
            try { state = await api('/api/winter-express'); setHeaderPoint(state.point); } catch {}
        } finally {
            busy = false; pending = '';
            render();
            restoreFocus(focused);
        }
        if (celebrate && canModal) {
            await scene({ tone: 'complete', title: '컴플리트 보상 수령', rewards: state.complete, confirmLabel: '확인' });
            frame?.note.focus({ preventScroll: true });
        }
    }

    function restoreFocus(action) {
        if (!action || !frame) return;
        const target = [...root.querySelectorAll('[data-wx-action]')].find(node => node.dataset.wxAction === action);
        if (target && !target.disabled) target.focus({ preventScroll: true });
        else frame.note.focus({ preventScroll: true });
    }

    // The frame is built once so the live region, hero art and sound toggle survive every update.
    function build() {
        const soundLabel = el('span', null, muted ? '소리 꺼짐' : '소리 켜짐');
        const sound = el('button', { type: 'button', class: 'wx-sound', 'aria-pressed': String(!muted), onclick: () => {
            muted = !muted;
            try { localStorage.setItem('winter-express-muted', muted ? '1' : '0'); } catch {}
            if (muted) Object.values(sounds).forEach(audio => audio.pause()); else play('select');
            soundLabel.textContent = muted ? '소리 꺼짐' : '소리 켜짐';
            sound.setAttribute('aria-pressed', String(!muted));
        } }, el('span', { class: 'wx-bars', 'aria-hidden': 'true' }), soundLabel);
        const hero = el('div', { class: 'wx-hero' },
            el('div', { class: 'wx-hero-art', 'aria-hidden': 'true' }),
            el('div', { class: 'wx-heading' }, el('h1', null, '알피짓 익스프레스'), el('span', { class: 'wx-rule', 'aria-hidden': 'true' })),
            sound);
        const consoleBox = el('section', { class: 'wx-console', 'aria-label': '참여 정보' });
        const note = el('div', { class: 'wx-message', role: 'status' });
        note.tabIndex = -1;
        const stages = el('div', { class: 'wx-stages' });
        root.replaceChildren(hero, consoleBox, note, stages);
        return { consoleBox, note, stages };
    }

    function render() {
        if (!state) return;
        if (!frame || !root.contains(frame.note)) frame = build();
        const members = state.members;
        const assigned = members.find(member => member.id === state.characterId);
        const active = !!assigned && assigned.id === state.currentId;
        const count = state.stages.filter(s => s.express.length).length;
        const received = state.stages.filter(s => s.express.length && state.claimed.includes('express-' + s.level)).length;

        const controls = el('div', { class: 'wx-controls' }, el('img', { class: 'wx-seal', src: ASSET + 'seal.webp', alt: '' }));
        if (!assigned) {
            const select = el('select', { disabled: busy, 'aria-label': '참여 캐릭터', onchange: e => { selectedId = e.target.value; play('select'); } },
                ...members.map(member => el('option', { value: member.id }, member.name + '  ' + member.level + '레벨')));
            const wanted = String(selectedId ?? state.currentId ?? '');
            if (members.some(member => String(member.id) === wanted)) select.value = wanted;
            controls.append(
                el('div', { class: 'wx-register' },
                    el('label', { class: 'wx-character' }, el('small', null, '참여 캐릭터 지정'), select),
                    el('p', { class: 'wx-rulenote' }, '계정당 한 번만 지정할 수 있으며 구매 후 변경할 수 없습니다.')),
                el('div', { class: 'wx-offer' },
                    el('button', { type: 'button', class: 'wx-buy' + (pending === 'express' ? ' wx-pending' : ''), disabled: busy || !members.length, 'data-wx-action': 'express', onclick: () => {
                        const member = members.find(c => String(c.id) === select.value);
                        if (!member) return;
                        act('purchase', { track: 'express', characterId: member.id }, {
                            tone: 'express',
                            title: '익스프레스 구매',
                            question: member.name + ' 캐릭터를 지정하고 ' + state.prices.express + 'P로 익스프레스를 구매할까요?',
                            warning: '계정당 한 번만 지정할 수 있으며 구매 후 변경할 수 없습니다.',
                            rows: [['지정 캐릭터', member.name + '  ' + member.level + '레벨'], ['가격', amount(state.prices.express)], ['보유', amount(state.point)]],
                        }, '익스프레스에 참가했습니다.');
                    } }, el('span', null, '익스프레스 구매'), el('b', null, state.prices.express + 'P')),
                    el('small', null, '하이퍼 추가 구매 ' + state.prices.hyper + 'P')));
        } else {
            controls.append(el('div', { class: 'wx-character' }, el('small', null, '지정 캐릭터'), el('strong', null, assigned.name), el('span', null, assigned.level + '레벨')));
            if (!state.hyper) controls.append(el('div', { class: 'wx-offer' },
                el('button', { type: 'button', class: 'wx-buy' + (pending === 'hyper' ? ' wx-pending' : ''), disabled: busy, 'data-wx-action': 'hyper', onclick: () =>
                    act('purchase', { track: 'hyper', characterId: assigned.id }, {
                        tone: 'hyper',
                        title: '하이퍼 익스프레스 구매',
                        question: assigned.name + ' 캐릭터의 하이퍼 익스프레스를 추가 ' + state.prices.hyper + 'P에 구매할까요?',
                        rows: [['지정 캐릭터', assigned.name + '  ' + assigned.level + '레벨'], ['가격', amount(state.prices.hyper)], ['보유', amount(state.point)]],
                    }, '하이퍼 보상이 열렸습니다.')
                }, el('span', null, '하이퍼 추가 구매'), el('b', null, state.prices.hyper + 'P'))));
            else controls.append(el('strong', { class: 'wx-premium' }, '하이퍼 익스프레스 참가 중'));
        }

        const gauge = el('div', { class: 'wx-gauge' + (count > 1 && count <= 40 ? ' wx-ruled' : '') },
            el('progress', { max: Math.max(count, 1), value: received, 'aria-label': '익스프레스 보상 수령 진행도' }));
        gauge.style.setProperty('--wx-n', String(Math.max(count, 1)));
        const status = el('div', { class: 'wx-status' },
            el('div', { class: 'wx-count' }, el('span', null, '익스프레스 수령'), el('b', null, received + ' / ' + count)),
            gauge,
            el('div', { class: 'wx-point' }, el('span', null, '보유'), el('b', null, amount(state.point))));

        function lane(track, level, rewards) {
            const finish = track === 'complete';
            const key = finish ? track : track + '-' + level;
            const taken = state.claimed.includes(key);
            const barred = track === 'hyper' && !state.hyper;
            let label = '보상받기';
            if (!rewards.length) label = '보상 없음';
            else if (taken) label = '수령 완료';
            else if (!assigned) label = '참가 전';
            else if (barred) label = '하이퍼 전용';
            else if (!active) label = '캐릭터 전환 필요';
            else if (finish && received < count) label = '단계 수령 필요';
            else if (assigned.level < level) label = '레벨 미달';
            const ready = label === '보상받기';
            const name = finish ? '컴플리트' : track === 'hyper' ? '하이퍼' : '익스프레스';
            return el('div', { class: 'wx-lane wx-' + track + (taken ? ' wx-taken' : '') + (barred && !taken ? ' wx-locked' : '') + (collected === key ? ' wx-collected' : '') },
                el('div', { class: 'wx-rewards' }, el('small', null, name), rewardStrip(rewards)),
                el('button', { type: 'button', class: 'wx-claim' + (taken ? ' wx-done' : ready ? ' wx-ready' : '') + (pending === key ? ' wx-pending' : ''),
                    disabled: busy || !ready, 'data-wx-action': key,
                    'aria-label': (finish ? '컴플리트' : level + '레벨 ' + name) + ' ' + label,
                    onclick: () => act('claim', { track, level }, null, (finish ? '컴플리트' : level + '레벨') + ' 보상을 받았습니다.') },
                    taken && el('span', { class: 'wx-check', 'aria-hidden': 'true' }), label));
        }

        const rows = state.stages.map(stage => {
            const reached = !!assigned && assigned.level >= stage.level;
            const flash = collected === 'express-' + stage.level || collected === 'hyper-' + stage.level;
            return el('article', { class: 'wx-stage' + (reached ? ' wx-reached' : '') + (flash ? ' wx-stage-collected' : '') },
                el('h2', { class: 'wx-medal' }, el('span', { class: 'wx-medal-rule', 'aria-hidden': 'true' }),
                    el('small', null, '레벨'), el('strong', null, String(stage.level))),
                el('div', { class: 'wx-lanes' }, lane('express', stage.level, stage.express), lane('hyper', stage.level, stage.hyper)));
        });
        const finished = state.claimed.includes('complete');
        const finale = el('article', { class: 'wx-stage wx-finale' + (finished ? ' wx-reached' : '') + (collected === 'complete' ? ' wx-stage-collected' : '') },
            el('h2', { class: 'wx-medal' }, el('span', { class: 'wx-medal-rule', 'aria-hidden': 'true' }),
                el('img', { src: ASSET + 'seal.webp', alt: '' }), el('span', { class: 'wx-sr' }, '컴플리트 보상')),
            el('div', { class: 'wx-lanes' }, lane('complete', 0, state.complete),
                el('p', null, '익스프레스 161레벨까지 모든 기본 보상을 받으면 획득할 수 있습니다.')));

        const text = message || (assigned && !active ? assigned.name + ' 캐릭터로 전환하면 보상을 받을 수 있습니다.' : '');
        frame.note.className = 'wx-message' + (text ? ' wx-message-on' : '') + (failed && message ? ' wx-message-error' : '');
        const noteParts = [];
        if (text) noteParts.push(el('span', null, text));
        if (message && !failed && receipt.length) noteParts.push(el('ul', { class: 'wx-receipt', 'aria-hidden': 'true' },
            ...receipt.filter(reward => reward.iconUrl).map(reward => el('li', null, el('img', { src: reward.iconUrl, alt: '' })))));
        frame.note.replaceChildren(...noteParts);
        frame.consoleBox.replaceChildren(controls, status);
        frame.stages.replaceChildren(...rows, finale);
    }

    return { refresh };
}
