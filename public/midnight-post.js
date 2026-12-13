const path = '/api/midnight-post';

export async function openPostOffice(root, { el, api, postApi, openChoicePouch, showAlert }) {
    const box = (cls, ...kids) => el('div', { class: 'post-' + cls }, ...kids);
    const label = text => el('span', null, text);
    const details = (first, second) => el('small', { class: 'post-details' }, label(first), second && label(second));
    const image = (src, cls = '') => src && el('img', { class: cls, src, alt: '', draggable: false });
    const icon = (src, compact = false) => box(compact ? 'icon compact' : 'icon', image(src));
    const button = (text, cls, onclick, disabled, name) => el('button', {
        class: 'post-btn ' + cls, type: 'button', disabled, onclick, 'aria-label': name ? name + ' ' + text : text
    }, text);
    let busy = false;
    function popup(title, content, confirm, run) {
        const dialog = el('dialog', { class: 'post-dialog', 'aria-label': title, onclose: () => dialog.remove() });
        const close = () => dialog.close();
        dialog.append(el('h2', null, title), content,
            box('actions', run && button('취소', 'cancel', close),
                button(confirm, 'claim', () => { close(); run?.(); })));
        root.appendChild(dialog);
        dialog.showModal();
    }
    async function claim(state, action, choice = {}) {
        if (busy) return;
        busy = true;
        root.setAttribute('aria-busy', 'true');
        try {
            const updated = await postApi(path + '/' + action, { date: state.date, revision: state.revision, ...choice });
            render(updated);
            const reward = updated.result;
            const ticket = reward.ticketId !== undefined;
            popup(action === 'exchange' ? '교환 완료' : '선물이 도착했어요', box('receipt',
                reward.cardImage ? image(reward.cardImage, 'post-card') : box('prize', icon(reward.iconUrl), action === 'daily' && icon(updated.postageIcon)),
                el('strong', null, reward.name, reward.count && ' ×' + reward.count),
                ticket ? label('원하는 캐릭터의 아바타를 선택하세요. 인벤토리에서도 사용할 수 있어요.')
                    : details('모은 도장 ' + updated.stamps + '개', '남은 우표 ' + updated.postage + '장')),
                ticket ? '아바타 선택' : '확인', ticket ? () => openChoicePouch(reward.ticketId).catch(e => showAlert(e.message)) : null);
        } catch (error) {
            try { render(await api(path)); } catch { root.replaceChildren(box('notice', error.message)); }
            showAlert(error.message);
        } finally {
            busy = false;
            root.removeAttribute('aria-busy');
        }
    }
    function render(s) {
        const d = s.daily;
        const balance = (src, name, value) => box('balance', icon(src), label(name), el('b', null, value));
        const hero = box('hero', box('title', el('h1', null, '자정의 선물 우체국'),
            el('p', null, s.start.replaceAll('-', '.') + '  ~  ' + s.end.replaceAll('-', '.'))),
            box('wallet', balance(s.stampIcon, '우편 도장', s.stamps), balance(s.postageIcon, '눈꽃 우표', s.postage)));
        const quest = box('quest', box('mission', box('line', el('h2', null, '오늘의 퀘스트'),
            el('span', { class: 'post-bonus' + (s.weekend ? ' today' : '') }, '주말 보상 ×2')),
            el('strong', null, d.target + '마리 처치 또는 일일 던전 1회 클리어')),
            box('progress', box('line', label(d.cleared ? '일일 던전' : '처치 수'), el('b', null, d.cleared ? '클리어' : d.kills + ' / ' + d.target)),
                el('progress', { max: d.target, value: d.ready ? d.target : d.kills, 'aria-label': '오늘의 퀘스트 진행도' })),
            box('daily', box('line', icon(s.stampIcon), '도장 ' + d.stamps + '개'), box('line', icon(s.postageIcon), '우표 ' + d.postage + '장')),
            button(d.claimed ? '수령 완료' : '보상 수령', 'daily' + (d.claimed ? ' done' : ''), () => claim(s, 'daily'), d.claimed || !d.ready, '오늘의 퀘스트'));
        const heading = (name, note, summary) => box('heading', el('h2', null, name), el('small', null, note), el('b', null, summary));
        const milestones = box('section', heading('도장 누적 보상', '퀘스트로 모은 도장은 보상을 받아도 줄지 않아요.', '모은 도장 ' + s.stamps + '개'),
            box('stages', s.milestones.map(r => {
                const special = r.ticketId !== undefined;
                const name = special ? r.name.replace('(거래불가)', '') : r.name;
                const remaining = r.stamps - s.stamps;
                const status = r.claimed ? '수령 완료' : remaining > 0 ? '도장 ' + remaining + '개 더 필요' : '보상 수령';
                return box('stage' + (special ? ' featured' : '') + (r.claimed ? ' received' : ''),
                    box('level', icon(s.stampIcon), label('도장 ' + r.stamps + '개'), special && el('small', null, '한정')),
                    el('progress', { max: r.stamps, value: Math.min(s.stamps, r.stamps), 'aria-label': name + ' 도장 수집' }),
                    box('gift', icon(r.iconUrl), box('name', el('strong', null, name), details('×' + r.count, special && '거래불가'))),
                    button(status, r.claimed ? 'done' : 'claim',
                        () => claim(s, 'milestone', { stamps: r.stamps }), r.claimed || remaining > 0, name));
            })));
        const shop = box('section', heading('우표 교환소', '계정별 교환 횟수', '보유 ' + s.postage + '장'),
            box('shop', s.shop.map(r => {
                const soldOut = r.used >= r.max;
                const exchange = () => popup('선물 교환', box('receipt', icon(r.iconUrl), el('strong', null, r.name + ' ×' + r.count),
                    label('눈꽃 우표 ' + r.price + '장 사용 → ' + (s.postage - r.price) + '장 남음')), '교환하기',
                    () => claim(s, 'exchange', { id: r.id, price: r.price }));
                return box('product', icon(r.iconUrl, ['choice', 'cardTransfer', 'gearTransfer'].includes(r.id)), box('name', el('strong', null, r.name), details('×' + r.count, '교환 ' + r.used + '/' + r.max + '회')),
                    box('cost', icon(s.postageIcon), r.price + '장'),
                    button(soldOut ? '완료' : '교환', soldOut ? 'done' : 'exchange', exchange, soldOut || s.postage < r.price, r.name));
            })));
        root.replaceChildren(box('scene', hero, quest, milestones, shop, box('foot', '퀘스트 보상은 계정당 하루 한 번, 한국 시간 자정에 초기화됩니다.')));
    }
    render(await api(path));
}
