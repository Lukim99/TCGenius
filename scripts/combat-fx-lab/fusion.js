// 모의 조합 (/lab/fusion?mode=combine|job|awaken|berserk): 실제 public/fusion-stage.js를 가짜 조합 API로 돌린다.
// 카드 그림은 게임과 같은 합성기(card_composite.js)로 만든다. ?win=1|0 으로 카드조합의 성패를 정하고, ?slow=밀리초 로 서버 답을 늦춘다.
const fs = require('fs');
const path = require('path');

module.exports = function fusionLab({ ROOT, json, readBody, debugHook }) {
    const composite = require(path.join(ROOT, 'card_composite.js'));
    const ITEM_IMAGE = path.join(ROOT, 'DB', 'RPGenius', 'itemImage'), COMBINE_UI = path.join(ROOT, 'DB', 'RPGenius', 'ui', '조합');
    const NAMES = ['이익태', '켄시', '일리온', '제우스', '키노', '워뇨띠', '오버라이드', '빵귤'];
    const GEMS = ['권능의 보석', '용기의 보석', '인내의 보석', '지혜의 보석', '투지의 보석', '희생의 보석'];
    const starText = star => star === 9 ? '𝛧' : star === 10 ? '𝛴' : star === 11 ? '𝛀' : star + 1 + '성';   // rpgenius.js formatStar와 같다
    const starArg = star => star === 9 ? '제타' : star === 10 ? '시그마' : star === 11 ? '오메가' : star + 1 + '성';
    const TABLE = {};
    for (let star = 0; star <= 11; star++) TABLE[star] = { rate: star === 11 ? 1 : Math.max(.05, .7 - star * .06), gold: (star + 1) * 12000, guarantee: star >= 6 && star < 11 ? 10 : 0, count: star === 6 ? 7 : 0 };
    const state = { win: null, slow: 350, gold: 0, cards: [], gems: [], crystal: 0, fragment: 0, lucky: [], protect: {}, awaken: 0, berserk: 0, version: 1 };
    function seed() {
        const card = (id, star, type, n, extra) => Array.from({ length: n || 1 }, () => Object.assign({ id, star, type: type || '일반' }, extra));
        state.cards = [].concat(
            card(0, 4, '일반', 4), card(0, 4, '전직', 3), card(0, 4, '각성', 1), card(1, 4, '일반', 3), card(1, 5, '전직', 3), card(2, 6, '일반', 3, { locked: true }),
            card(6, 6, '일반', 1), card(6, 6, '전직', 1), card(6, 6, '각성', 1), card(3, 7, '일반', 3), card(4, 8, '일반', 3), card(5, 11, '일반', 3), card(7, 2, '일반', 2), card(7, 5, '일반', 5));
        state.gems = GEMS.map(() => 2); state.crystal = 4; state.fragment = 250; state.gold = 900000;
        state.lucky = [{ rate: .3, name: '럭키 카드 30%' }, { rate: 1, name: '럭키 카드 100%' }]; state.protect = { 4: true, 5: true, 6: true };
    }
    seed();
    const formatted = card => '[' + starText(card.star) + '] ' + (card.type === '일반' ? '' : card.type + ' ') + NAMES[card.id];
    const imageUrl = card => '/card-image?name=' + encodeURIComponent(NAMES[card.id]) + '&star=' + card.star + '&type=' + encodeURIComponent(card.type);
    const view = (card, index) => ({ number: index + 1, id: card.id, star: card.star, type: card.type, starText: starText(card.star), name: NAMES[card.id], formatted: formatted(card), imageUrl: imageUrl(card),
        locked: !!card.locked, special: false, version: state.version, combinable: !!TABLE[card.star], cost: TABLE[card.star].gold * 2 });
    const list = keep => state.cards.map(view).filter(card => keep(card)).sort((a, b) => b.star - a.star || a.id - b.id);
    const item = (dir, name) => '/item-image?dir=' + encodeURIComponent(dir) + '&file=' + encodeURIComponent(name + '.png');
    const meta = () => ({ table: TABLE, protect: state.protect, lucky: state.lucky, assists: [], petBonus: .02, gold: state.gold, bulkRevision: 0 });
    const combineView = () => ({ cards: list(() => true), meta: meta() });
    const jobView = () => ({ cards: list(card => card.type === '일반' && card.star >= 4), gold: state.gold });
    const awakenView = () => ({ cards: list(card => card.type === '전직' && card.star >= 4), materials: GEMS.map((name, i) => ({ name, itemId: i, count: state.gems[i], required: 1, iconUrl: item('재료', name) })), revision: state.awaken });
    const berserkView = () => ({ cards: list(card => card.type !== '광폭' && card.star >= 4),
        crystal: { name: '광폭의 결정', count: state.crystal, iconUrl: '/static/assets/berserk/items/' + encodeURIComponent('광폭의 결정.png'), required: 6 },
        fragment: { name: '광폭의 결정 조각', count: state.fragment, iconUrl: '/static/assets/berserk/items/' + encodeURIComponent('광폭의 결정 조각.png'), perCrystal: 100, craftable: Math.floor(state.fragment / 100), recipe: '광폭의 결정' },
        revision: state.berserk });
    // 재료를 꺼낸다. 번호가 어긋나지 않게 큰 번호부터 뺀다.
    function take(numbers, check) {
        const picked = (numbers || []).map(number => state.cards[number - 1]);
        if (picked.length !== 3 || picked.some(card => !card) || new Set(numbers).size !== 3) return { error: '재료 카드 3장을 선택해주세요.' };
        const error = check(picked);
        if (error) return { error };
        [...numbers].sort((a, b) => b - a).forEach(number => state.cards.splice(number - 1, 1));
        state.version++;
        return { picked };
    }
    const give = card => { state.cards.push(card); return Object.assign(view(card, state.cards.length - 1), { formatted: formatted(card) }); };
    const routes = {
        'GET /api/combine/cards': () => combineView(),
        'POST /api/combine/auto-select': body => {
            const pool = state.cards.map(view).filter(card => starArg(card.star) === body.star && card.type === '일반');
            return pool.length < 3 ? { error: '조합할 카드가 부족합니다.' } : { cards: list(() => true), numbers: pool.slice(0, 3).map(card => card.number) };
        },
        'POST /api/combine': body => {
            let star = 0, type = '일반';
            const taken = take(body.numbers, picked => { star = picked[0].star; type = picked[0].type; return picked.some(card => card.star !== star || card.type !== type) ? '같은 등급과 종류의 카드만 조합할 수 있습니다.' : state.gold < TABLE[star].gold ? '골드가 부족합니다.' : null; });
            if (taken.error) return taken;
            state.gold -= TABLE[star].gold;
            const omega = star === 11, rate = Math.min(1, TABLE[star].rate * (1 + Number(body.luckyRate || 0)) + .02);
            const success = omega || (state.win == null ? Math.random() < rate : state.win);
            const kept = !success && body.protectIndex != null;
            if (kept) state.cards.push(taken.picked[body.protectIndex]);
            const resultCard = give({ id: Math.floor(Math.random() * NAMES.length), star: omega ? 11 : success ? star + 1 : star, type });
            const message = omega ? '🌟 오메가 카드 3장을 조합했습니다!' : success ? '🌟 조합 성공!' : '❌ 등급 상승에 실패했습니다.' + (kept ? '\n- 보호 카드로 재료 카드 1장을 보존했습니다.' : '');
            return Object.assign({ ok: true, message, success, resultCard }, combineView(), { profile: null });
        },
        'GET /api/jobcombine/cards': () => jobView(),
        'POST /api/jobcombine': body => {
            let first;
            const taken = take(body.numbers, picked => { first = picked[0]; return picked.some(card => card.id !== first.id || card.star !== first.star || card.type !== '일반') ? '같은 캐릭터와 등급의 일반 카드 3장이 필요합니다.' : null; });
            if (taken.error) return taken;
            state.gold -= TABLE[first.star].gold * 2;
            return Object.assign({ ok: true, message: '전직조합 성공', resultCard: give({ id: first.id, star: first.star, type: '전직' }) }, jobView(), { profile: null });
        },
        'GET /api/awakeningcombine/cards': () => awakenView(),
        'POST /api/awakeningcombine': body => {
            let first;
            if (state.gems.some(count => count < 1)) return { error: '보석이 부족합니다.' };
            const taken = take(body.numbers, picked => { first = picked[0]; return picked.some(card => card.id !== first.id || card.star !== first.star || card.type !== '전직') ? '같은 캐릭터와 등급의 전직 카드 3장이 필요합니다.' : null; });
            if (taken.error) return taken;
            state.gems = state.gems.map(count => count - 1); state.awaken++;
            return Object.assign({ ok: true, message: '각성조합 성공', resultCard: give({ id: first.id, star: first.star, type: '각성' }) }, awakenView(), { profile: null });
        },
        'GET /api/berserkcombine/cards': () => berserkView(),
        'POST /api/berserkcombine': body => {
            let first;
            if (state.crystal < 6) return { error: '광폭의 결정이 부족합니다.' };
            const taken = take(body.numbers, picked => { first = picked[0]; return picked.some(card => card.id !== first.id || card.star !== first.star) || ['일반', '전직', '각성'].some(type => !picked.some(card => card.type === type)) ? '같은 캐릭터와 등급의 일반, 전직, 각성 카드가 1장씩 필요합니다.' : null; });
            if (taken.error) return taken;
            state.crystal -= 6; state.berserk++;
            return Object.assign({ ok: true, message: '광폭조합 성공', resultCard: give({ id: first.id, star: first.star, type: '광폭' }) }, berserkView(), { profile: null });
        },
        'POST /api/inventory/craft': body => {
            if (body.name !== '광폭의 결정' || state.fragment < 100) return { error: '재료가 부족합니다.' };
            state.fragment -= 100; state.crystal++;
            return { ok: true, action: 'craft', changes: [] };
        }
    };
    const page = () => `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><title>모의 조합</title>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<link rel="stylesheet" href="/static/game-font.css"><link rel="stylesheet" href="/static/fusion-stage.css">
<style>html,body{margin:0;height:100%;background:#000}</style></head><body>
<script src="/static/sound-settings.js"></script>
<script src="/static/combat-fx.js"></script>
<script src="/static/combat-fx-kit.js"></script>
<script src="/static/fusion-fx.js"></script>
${debugHook}
<script src="/static/fusion-stage.js"></script>
<script>
const call = async (url, options) => { const response = await fetch(url, options), data = await response.json().catch(() => ({})); if (!response.ok) throw new Error(data.error || 'HTTP ' + response.status); return data; };
const api = url => call(url), postApi = (url, body) => call(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
const PAGES = { combine: 'combine', jobcombine: 'job', awakeningcombine: 'awaken', berserkcombine: 'berserk' };
window.__log = [];
function openStage(mode) {
    FusionStageUI.mount({ mode, api, postApi, alert: message => { window.__log.push('alert: ' + message); }, onProfile() {}, onClose() { window.__log.push('close'); },
        onMode: page => openStage(PAGES[page]), bulk() { window.__log.push('bulk'); } });
}
openStage(new URLSearchParams(location.search).get('mode') || 'combine');
</script></body></html>`;
    const cardCache = new Map();
    return function handle(req, res, url) {
        const route = url.pathname;
        if (route === '/lab/fusion') {
            const q = url.searchParams;
            state.win = q.has('win') ? q.get('win') === '1' : null; state.slow = q.has('slow') ? Number(q.get('slow')) : 350;
            if (q.has('reset')) seed();
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(page());
            return true;
        }
        if (route === '/card-image') {
            const q = url.searchParams, id = q.toString();
            if (!cardCache.has(id)) cardCache.set(id, composite.composeCardImage({ name: q.get('name'), star: Number(q.get('star') || 0), type: q.get('type') || '일반' }));
            const buffer = cardCache.get(id);
            res.writeHead(buffer ? 200 : 404, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=600' }); res.end(buffer || '');
            return true;
        }
        if (route === '/item-image' || route === '/combine-ui') {
            const base = route === '/item-image' ? ITEM_IMAGE : COMBINE_UI, file = path.resolve(base, url.searchParams.get('dir') || '', url.searchParams.get('file') || '');
            if (!file.startsWith(path.resolve(base) + path.sep) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return true; }
            res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=600' }); fs.createReadStream(file).pipe(res);
            return true;
        }
        const run = routes[req.method + ' ' + route];
        if (!run) return false;
        // 늦추는 것은 조합 요청뿐이다(연출이 서버 답을 기다리는 모습을 보려는 것).
        const wait = req.method === 'POST' && /combine$/.test(route) ? state.slow : 120;
        const reply = body => setTimeout(() => { const out = run(body || {}); if (out.error) { res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(out)); } else json(res, out); }, wait);
        if (req.method === 'POST') readBody(req, reply); else reply();
        return true;
    };
};
