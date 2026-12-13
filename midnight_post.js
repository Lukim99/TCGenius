'use strict';

const { randomCardPreview } = require('./shop_catalog');
const stampName = '우편 도장', postageName = '눈꽃 우표';
const ticketName = '2026X-MAS 아바타 선택권';
const eventTicketName = ticketName + '(거래불가)';

function isOpen(config, date) {
    return config?.active === true && date >= config.start && date <= config.end;
}

function recordProgress(user, config, date, kills, cleared = false) {
    if (!isOpen(config, date)) return;
    const event = user.midnightPost ||= {};
    if (event.daily?.date !== date) event.daily = { date, kills: 0 };
    if (event.daily.claimed) return;
    event.daily.kills = Math.min(config.target, event.daily.kills + kills);
    if (cleared) event.daily.cleared = true;
}

function registerMidnightPost(server, { rpg, requireUser, serializeItemUse, getItemIconUrl, getItemImageUrl, getCardImageUrl }) {
    function fail(message) { throw Object.assign(Error(message), { status: 409 }); }
    function positive(n) { return Number.isSafeInteger(n) && n > 0; }

    async function handle(req, res, action) {
        res.setHeader('Cache-Control', 'no-store');
        try {
            const user = await rpg.getUserByPrimaryId(req.session.characterId);
            if (!user?.accountId || user.accountId !== req.session.accountId) return res.status(403).json({ error: '계정의 캐릭터로 접속해주세요.' });
            const config = rpg.getDataCache('MidnightPost');
            const date = rpg.getKoreanDateKey(new Date());
            if (!isOpen(config, date)) return res.status(410).json({ error: '자정의 선물 우체국 운영 기간이 아닙니다.' });
            const items = rpg.getDataCache('Item', []);
            const itemId = name => {
                const id = items.findIndex(it => it?.name === name);
                if (id < 0) throw Error('미등록 아이템 ' + name);
                return id;
            };
            const stampId = itemId(stampName), postageId = itemId(postageName);
            const weekend = [0, 6].includes(new Date(date).getUTCDay());
            const stamps = config.stamps * (weekend ? 2 : 1), postage = config.postage * (weekend ? 2 : 1);
            if (![stamps, postage, config.target].every(positive)) throw Error('일일 보상 설정 오류');
            const event = user.midnightPost || {};
            const daily = event.daily?.date === date ? event.daily : { date, kills: 0 };
            // 신규 배포 전에 오늘 던전을 이미 끝낸 캐릭터도 참여할 수 있다.
            const cleared = !!daily.cleared || rpg.getCharacterStore().members(user).some(member =>
                member.dailyDungeonDaily?.date === date && member.dailyDungeonDaily.outcome === 'cleared');
            const ready = cleared || daily.kills >= config.target;
            function display(reward) {
                if (!positive(reward.count)) throw Error('지급 수량 오류');
                if (reward.card_type) {
                    const preview = randomCardPreview(reward.display_star + '성', reward.card_type, reward.count, getItemImageUrl);
                    return { name: reward.display_star + '성 ' + reward.card_type + ' 카드', iconUrl: preview.iconUrl, count: reward.count };
                }
                const item = items[itemId(reward.name)];
                return { name: item.name, iconUrl: getItemIconUrl(item), count: reward.count, ...(item.name === eventTicketName ? { ticketId: itemId(item.name) } : {}) };
            }
            function view() {
                return {
                    date, start: config.start, end: config.end, weekend, revision: event.revision || 0,
                    stamps: rpg.getInventoryItemCount(user, stampId), postage: rpg.getInventoryItemCount(user, postageId),
                    stampIcon: getItemIconUrl(items[stampId]), postageIcon: getItemIconUrl(items[postageId]),
                    daily: { kills: daily.kills, target: config.target, cleared, ready, claimed: !!daily.claimed, stamps, postage },
                    milestones: config.milestones.map(r => ({ ...display(r), stamps: r.stamps, claimed: !!event.claimed?.includes(r.stamps) })),
                    shop: config.shop.map(r => ({ ...display(r), id: r.id, price: r.price, max: r.max, used: event.purchases?.[r.id] || 0 }))
                };
            }
            const state = view();
            if (!action) return res.json(state);
            const body = req.body || {};
            if (body.date !== date || body.revision !== state.revision) fail('진행 정보가 바뀌었습니다. 다시 확인해주세요.');
            let result;
            if (action === 'daily') {
                if (!ready || daily.claimed) fail('오늘은 받을 수 있는 퀘스트 보상이 없습니다.');
                rpg.addInventoryItem(user, stampId, stamps);
                rpg.addInventoryItem(user, postageId, postage);
                daily.claimed = true;
                daily.cleared = cleared;
                event.daily = daily;
                result = { name: '우편 도장 ' + stamps + '개 · 눈꽃 우표 ' + postage + '장', iconUrl: state.stampIcon };
            } else {
                const exchange = action === 'exchange';
                const reward = exchange ? config.shop.find(r => r.id === body.id) : config.milestones.find(r => r.stamps === body.stamps);
                if (!reward) fail('선택한 보상을 찾을 수 없습니다.');
                const used = event.purchases?.[reward.id] || 0;
                if (exchange) {
                    if (!positive(reward.max) || used >= reward.max) fail('계정 교환 한도에 도달했습니다.');
                    if (!positive(reward.price) || body.price !== reward.price || state.postage < reward.price) fail('눈꽃 우표 수량과 교환 가격을 확인해주세요.');
                } else if (!positive(reward.stamps) || state.stamps < reward.stamps || event.claimed?.includes(reward.stamps)) {
                    fail('아직 받을 수 없거나 이미 받은 보상입니다.');
                }
                result = display(reward);
                if (reward.card_type) {
                    if (rpg.getRemainingCardInventorySpace(user) < reward.count) fail('캐릭터 카드 인벤토리 공간이 부족합니다.');
                    const cards = Array.from({ length: reward.count }, () => rpg.buildCharacterCardReward(reward));
                    if (cards.some(card => !card)) throw Error('캐릭터 카드 설정 오류');
                    user.inventory.card.push(...cards);
                    result.cardImage = getCardImageUrl(cards[0], user);
                } else {
                    const granted = rpg.grantItemReward(user, itemId(reward.name), reward.count, undefined, { requireCardSpace: true });
                    if (granted.error) fail(granted.error);
                }
                if (exchange) {
                    if (!rpg.removeInventoryItem(user, postageId, reward.price)) throw Error('우표 차감 실패');
                    (event.purchases ||= {})[reward.id] = used + 1;
                } else (event.claimed ||= []).push(reward.stamps);
            }
            event.revision = state.revision + 1;
            user.midnightPost = event;
            await rpg.commitProtectedUserChange(user, ['midnightPost', 'inventory']);
            res.json({ ...view(), result });
        } catch (error) {
            if (!error.status) console.error('[midnight-post]', error.message);
            res.status(error.status || 503).json({ error: error.status ? error.message : '우체국 처리 결과를 확인하지 못했습니다. 다시 불러와주세요.' });
        }
    }
    server.get('/api/midnight-post', requireUser, (req, res) => handle(req, res));
    for (const action of ['daily', 'milestone', 'exchange']) {
        server.post('/api/midnight-post/' + action, requireUser, serializeItemUse((req, res) => handle(req, res, action)));
    }
}
module.exports = { stampName, postageName, ticketName, eventTicketName, isOpen, recordProgress, registerMidnightPost };
