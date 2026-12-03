// node scripts/berserk-lab.js → http://127.0.0.1:4177/berserk
const express = require('express');
const sandbox = require('./paradise-lab/sandbox');
const training = require('../training');
const cards = require('../DB/RPGenius/CharacterCards.json');
const { rpg } = sandbox;
const port = Number(process.argv[2] || 4177);
const defaultCard = cards.findIndex(card => card.name === '켄시');

function launcher() {
    const options = cards.map((card, id) => {
        const skill = rpg.berserk.definition({ id, star: 8, type: '광폭' });
        return skill ? `<option value="${id}"${id === defaultCard ? ' selected' : ''}>${card.name} · ${skill.name}</option>` : '';
    }).join('');
    return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RPGENIUS 광폭 테스트</title>
<style>:root{color-scheme:dark;font-family:system-ui,sans-serif;background:#131619;color:#eee}main{max-width:32rem;margin:10vh auto;padding:1.5rem}h1{font-size:1.6rem}p{color:#bdc5ca;line-height:1.6}label,select{display:block}select,button{font:inherit;border:1px solid #667178;border-radius:.35rem;padding:.65rem;margin:.45rem 0}select{width:100%}button{cursor:pointer}button:first-of-type{background:#8b3c20;color:white}button+button{margin-left:.3rem}hr{margin:1.5rem 0;border:0;border-top:1px solid #41474b}</style></head>
<body><main><h1>RPGENIUS 광폭 테스트</h1><p>시작할 때마다 로컬 실험자 계정을 초기화합니다.</p>
<form method="post" action="/berserk/start"><label for="card">9성 광폭 캐릭터</label><select id="card" name="card">${options}</select>
<button name="mode" value="ready">완충 상태로 훈련</button><button name="mode" value="empty">0%부터 훈련</button>
<hr><button name="mode" value="fragment">부타게임에서 최상급 편린 열기</button></form></main></body></html>`;
}

async function setup(id, mode) {
    const user = await sandbox.reset();
    user.main_card = { id, star: 8, type: '광폭' };
    if (mode === 'fragment') {
        const dungeon = rpg.getRegularFieldDungeons().find(entry => entry.requireLevel === 141);
        user.level = dungeon.requireLevel;
        const message = await rpg.enterField(user, dungeon.name, { confirmed: true });
        if (!user.field) throw new Error(message);
        user.pendingFragment = 'supreme';
    } else {
        const fighter = training.configure(user, { player: { atk: 1000, hp: 10000, mp: 5000 }, target: { hp: 1000000, def: 0, counterAttack: false } });
        const now = Date.now();
        rpg.berserk.gauge(rpg.calculateUserStats(fighter), fighter.field, now, now, mode === 'ready' ? 100 : 0);
    }
    await user.save();
}

async function start() {
    const target = await sandbox.start();
    await sandbox.queue(() => setup(defaultCard, 'ready'));
    const app = express();
    app.get('/berserk', (req, res) => res.type('html').send(launcher()));
    app.post('/berserk/start', express.urlencoded({ extended: false }), async (req, res) => {
        const { card, mode } = req.body || {}, id = Number(card);
        if (!/^\d+$/.test(card) || !rpg.berserk.definition({ id, star: 8, type: '광폭' }) || !['ready', 'empty', 'fragment'].includes(mode)) {
            return res.status(400).send('캐릭터와 테스트 방식을 선택해주세요.');
        }
        await sandbox.queue(() => setup(id, mode));
        res.redirect(303, mode === 'fragment' ? '/field' : '/training');
    });
    app.use((req, res) => {
        req.headers.cookie = sandbox.cookie();
        sandbox.proxy(req, res, target);
    });
    app.listen(port, '127.0.0.1', () => console.log(`광폭 테스트 http://127.0.0.1:${port}/berserk`));
}

start().catch(error => { console.error(error.message); process.exit(1); });
