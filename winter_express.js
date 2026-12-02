'use strict';

const pointUsage = require('./point_usage');
const prices = { express: 500, hyper: 900 };
const labels = { express: '익스프레스', hyper: '하이퍼 익스프레스' };

function registerWinterExpress(server, { rpg, requireUser, getItemIconUrl, getEquipmentIconUrl }) {
    function resolveReward(entry) {
        const count = entry.count ?? 1;
        if (!Number.isSafeInteger(count) || count < 1) throw Error('익스프레스 보상 수량을 확인해주세요.');
        const items = rpg.getDataCache('Item', []);
        if (entry.type === '아이템') {
            const item = items[entry.item_id];
            if (item) {
                const exp = item.use_func?.find(f => f.type === '경험치획득');
                let name = item.name;
                if (exp) name = (exp.amount / 10000) + '만 경험치 비약';
                if (item.use === '101레벨점핑' && item.no_trade) name += ' (거래불가)';
                return { name, iconUrl: getItemIconUrl(item), count };
            }
        } else if (entry.type === '장비') {
            const data = rpg.getEquipmentData(entry.slot, entry.id);
            if (data && Number.isSafeInteger(entry.level) && entry.level >= 0) {
                return { name: '+' + entry.level + '강 ' + data.name, iconUrl: getEquipmentIconUrl(data), count };
            }
        } else if (entry.type === '캐릭터카드' && ['일반', '전직'].includes(entry.card_type) && entry.display_star === 9) {
            const pack = items.find(it => it?.name === (entry.card_type === '일반' ? '9성 카드팩' : '9성 전직 카드팩'));
            return { name: '9성 ' + entry.card_type + ' 카드', iconUrl: getItemIconUrl(pack), count };
        } else if (entry.type === '칭호') {
            const title = rpg.getTitleById(entry.title_id);
            if (title) return { name: title.name + ' 칭호', iconUrl: rpg.getTitleImageUrl(title.name), count };
        }
        throw Error('익스프레스 보상 정의를 확인해주세요.');
    }

    function readConfig() {
        const config = rpg.getDataCache('WinterExpress');
        if (!config?.stages?.length || !Array.isArray(config.complete)) throw Error('익스프레스 상품을 준비 중입니다.');
        return config;
    }

    function view(user, config) {
        const members = rpg.getCharacterStore().members(user).map(c => ({ id: c.id, name: c.name, level: c.level || 1 }));
        const event = user.winterExpress;
        return {
            prices, point: user.point || 0, currentId: user.id, members, characterId: event?.characterId || null,
            hyper: !!event?.hyper, claimed: event?.claimed || [],
            stages: config.stages.map(s => ({ level: s.level, express: s.express.map(resolveReward), hyper: s.hyper.map(resolveReward) })),
            complete: config.complete.map(resolveReward)
        };
    }

    const fail = msg => { throw Object.assign(Error(msg), { status: 409 }); };
    function purchase(user, body, state) {
        const { track, characterId } = body;
        const event = user.winterExpress;
        if (track === 'express') {
            if (event) fail('이미 익스프레스를 구매한 계정입니다.');
            if (!state.members.some(member => member.id === characterId)) fail('같은 계정의 캐릭터를 지정해주세요.');
        } else if (track === 'hyper') {
            if (!event || characterId !== event.characterId) fail('익스프레스 지정 캐릭터를 확인해주세요.');
            if (event.hyper) fail('이미 하이퍼 익스프레스를 구매했습니다.');
        } else fail('구매할 상품을 선택해주세요.');
        const amount = prices[track];
        if (state.point < amount) fail('포인트가 부족합니다. 필요한 포인트는 ' + amount + 'P입니다.');
        user.point -= amount;
        rpg.addPointSpendMileage(user, amount);
        pointUsage.record(user, { category: 'winter_express', action: 'purchase', productId: track,
            productName: labels[track], amount, details: { designatedCharacterId: characterId } });
        if (track === 'hyper') event.hyper = true;
        else user.winterExpress = { characterId, hyper: false, claimed: [] };
    }

    function claim(user, body, config) {
        const event = user.winterExpress;
        if (event?.characterId !== user.id) fail('지정 캐릭터로 접속해 보상을 받아주세요.');
        const { track, level } = body;
        let rewards, key;
        if (track === 'complete') {
            if (!config.stages.filter(s => s.express.length).every(s => event.claimed.includes('express-' + s.level))) fail('161레벨까지 익스프레스 보상을 모두 받아주세요.');
            key = 'complete'; rewards = config.complete;
        } else {
            if (track !== 'express' && track !== 'hyper') fail('보상 종류를 확인해주세요.');
            if (track === 'hyper' && !event.hyper) fail('하이퍼 익스프레스 구매 후 받을 수 있습니다.');
            const stage = config.stages.find(s => s.level === level);
            if (!stage || user.level < level || !stage[track].length) fail('아직 받을 수 없는 레벨 보상입니다.');
            key = track + '-' + level; rewards = stage[track];
        }
        if (event.claimed.includes(key)) fail('이미 받은 보상입니다.');
        if (!rewards.length) fail('등록된 보상이 없습니다.');
        const cards = rewards.filter(r => r.type === '캐릭터카드').reduce((n, r) => n + (r.count || 1), 0);
        if (cards > rpg.getRemainingCardInventorySpace(user)) fail('캐릭터 카드 인벤토리 공간이 부족합니다.');
        for (const reward of rewards) {
            if (reward.type === '장비') {
                for (let i = 0; i < (reward.count || 1); i++) rpg.addEquipmentInventory(user, reward.slot, reward.id).level = reward.level;
            } else {
                rpg.grantPackReward(user, reward, {});
            }
        }
        event.claimed.push(key);
    }

    async function handle(req, res, action) {
        try {
            const user = await rpg.getUserByPrimaryId(req.session.characterId);
            if (!user?.accountId || user.accountId !== req.session.accountId) return res.status(403).json({ error: '계정의 캐릭터로 접속해주세요.' });
            const config = readConfig();
            const state = view(user, config);
            if (!action) return res.json(state);
            if (action === 'purchase') purchase(user, req.body || {}, state);
            else claim(user, req.body || {}, config);
            await rpg.commitProtectedUserChange(user, ['winterExpress', 'point', 'mileage', 'inventory', 'titles']);
            res.json(view(user, config));
        } catch (error) {
            res.status(error.status || 503).json({ error: error.status ? error.message : '익스프레스 정보를 확인하지 못했습니다. 잠시 후 다시 불러와주세요.' });
            if (!error.status) console.error('[winter-express]', error.message);
        }
    }
    server.get('/api/winter-express', requireUser, (req, res) => handle(req, res));
    for (const action of ['purchase', 'claim']) server.post('/api/winter-express/' + action, requireUser, (req, res) => handle(req, res, action));
}
module.exports = { registerWinterExpress };
