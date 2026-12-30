const express = require('express');
const compression = require('compression');
const crypto = require('crypto');
const webPassword = require('./web_password');
const path = require('path');
const rpgenius = require('./rpgenius.js');
const { registerParadiseRoutes } = require('./paradise_web');
const { httpTiming } = require('./paradise_timing');
const shopCatalog = require('./shop_catalog');
const { isAccountItem } = require('./character_accounts');
const pointUsage = require('./point_usage');
const { createBlackMarket, lotTitle } = require('./black_market');
const combatEffects = require('./public/combat-effects.js');
const ilionCards = require('./ilion_cards');
const randoCharacters = require('./rando_characters');
const ehyu = require('./ehyu');
const partyquest = require('./partyquest.js');
const training = require('./training');
const pvp = require('./pvp.js');
const cardComposite = require('./card_composite.js');
const assetStore = require('./asset_store.js');
const { registerYutRoutes } = require('./yut_event.js');
const { registerMidnightPost, eventTicketName, ticketName } = require('./midnight_post');
const newYear = require('./new_year');
const { registerPersonalDrawRoutes } = require('./personal_draw_event.js');
const { registerChuseokRoutes } = require('./chuseok_event.js');
partyquest.setCardImageResolver((card, user, square) => getCardImageUrl(card, user, square));
const { createWebChat } = require('./webchat.js');
const { inventoryVersion, registerGameActionRoutes, createGamePresentation } = require('./web_game_actions');
const { DynamoDBClient, DescribeTableCommand, DescribeContinuousBackupsCommand, RestoreTableToPointInTimeCommand, DeleteTableCommand } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, ScanCommand, BatchWriteCommand } = require('@aws-sdk/lib-dynamodb');
const AWS = require('aws-sdk');
const { createClient } = require('@supabase/supabase-js');

const supabaseP = (process.env.SUPABASE_URL_P && process.env.SUPABASE_KEY_P)
    ? createClient(process.env.SUPABASE_URL_P, process.env.SUPABASE_KEY_P)
    : null;

const SESSION_SECRET = process.env.ADMIN_SESSION_SECRET || 'rpgenius-default-secret-change-me';
const SESSION_COOKIE = 'rpg_admin';
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

const fs = require('fs');

const server = express();
server.use(httpTiming);
server.get('/healthz', async (req, res) => {
    const ready = await rpgenius.isRuntimeReady() && assetStore.syncState.status === 'done';
    res.set('Cache-Control', 'no-store').status(ready ? 200 : 503).json({ ready, revision: process.env.DEPLOY_REVISION || null });
});
const webchat = createWebChat({ onChat: rpgenius.onChat, getUserByName: rpgenius.getRPGUserByName });
server.use(compression()); // SSE(/api/chat/:roomId/stream)는 Cache-Control: no-transform으로 자동 제외됨
server.use('/balance', require('./balance/routes.cjs').createLab({
    express, rpg: rpgenius, webPassword, verifyTotp, getPatchnoteList, gameRoot: __dirname
}));
server.use(express.json({ limit: '5mb' }));
server.use((req, res, next) => pointUsage.withSource('web', next));
server.use('/static', express.static(path.join(__dirname, 'public'), {
    setHeaders: (res, filePath) => {
        // assets(이미지·스프라이트)는 1일 캐시, JS/CSS는 ETag 재검증(배포 즉시 반영)
        if (/[\\/]assets[\\/]/.test(filePath)) res.setHeader('Cache-Control', 'public, max-age=86400');
        else res.setHeader('Cache-Control', 'no-cache');
    }
}));
const bannerUploadBody = express.raw({ type: () => true, limit: 10 * 1024 * 1024 });

const AUCTION_NOTIFY_CHANNEL_ID = '18470462260425659';
const SEND_KAKAO_API_KEY = 'delutive-kakao-1mdk2kfe';
let kakaoClient = null;
const PITR_TABLES = {
    rpgenius_user: { key: 'id', label: '유저 데이터' },
    rpgenius_data: { key: 'key', label: '게임 데이터' }
};
const pitrJobs = {};
const dynamoClient = new DynamoDBClient({
    region: 'ap-northeast-2',
    credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID,
        secretAccessKey: process.env.AWS_SECRET_KEY_ID,
        sessionToken: process.env.AWS_SESSION_TOKEN
    }
});
const dynamoDocClient = DynamoDBDocumentClient.from(dynamoClient);
const BANNER_BUCKET = process.env.S3_BANNER_BUCKET || 'eefl-image';
const BANNER_PREFIX = 'tcgenius/banners/';
const BANNER_MAX_BYTES = 10 * 1024 * 1024;
const BANNER_TYPES = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif'
};
const BANNER_TARGET_TABS = [
    { value: '', label: '이동하지 않음' },
    { value: 'custom-url', label: '커스텀 URL' },
    { value: 'chat', label: '채팅' },
    { value: 'info', label: '캐릭터 · 정보' },
    { value: 'inventory', label: '캐릭터 · 인벤토리' },
    { value: 'mail', label: '캐릭터 · 메일함' },
    { value: '퀘스트', label: '콘텐츠 · 게시판' },
    { value: '사냥', label: '콘텐츠 · 사냥' },
    { value: '[H]필드', label: '콘텐츠 · 헬 필드' },
    { value: 'pvp', label: '콘텐츠 · PVP' },
    { value: 'combine', label: '콘텐츠 · 카드조합' },
    { value: 'jobcombine', label: '콘텐츠 · 전직조합' },
    { value: 'awakeningcombine', label: '콘텐츠 · 각성조합' },
    { value: 'berserkcombine', label: '콘텐츠 · 광폭조합' },
    { value: 'orb-fusion', label: '콘텐츠 / 보주합성' },
    { value: 'equipment-synthesis', label: '콘텐츠 · 장비합성' },
    { value: 'dex', label: '콘텐츠 · 도감' },
    { value: '레벨보상', label: '콘텐츠 · 레벨보상' },
    { value: '익스프레스', label: '이벤트 / 알피짓 익스프레스' },
    { value: '자정의 선물 우체국', label: '이벤트 · 자정의 선물 우체국' },
    { value: '패키지', label: '상점 · 패키지' },
    { value: '퍼스널뽑기', label: '이벤트 / 퍼스널뽑기' },
    { value: '자물쇠', label: '이벤트 · 자물쇠' },
    { value: 'shop', label: '거래 · 상점' },
    { value: 'auction', label: '거래 · 팝니다' },
    { value: 'buyorder', label: '거래 · 삽니다' },
    { value: 'ranking', label: '커뮤니티 · 랭킹' },
    { value: 'patchnotes', label: '커뮤니티 · 패치노트' },
    { value: 'party', label: '콘텐츠 · 레이드' }
];
const BANNER_TARGET_VALUES = new Set(BANNER_TARGET_TABS.map(item => item.value));
const bannerS3 = new AWS.S3({
    region: process.env.AWS_REGION || 'ap-northeast-2',
    credentials: new AWS.Credentials({
        accessKeyId: process.env.AWS_ACCESS_KEY_ID,
        secretAccessKey: process.env.AWS_SECRET_KEY_ID,
        sessionToken: process.env.AWS_SESSION_TOKEN
    })
});

// 배너 이미지 메모리 캐시 — S3 키는 업로드마다 고유(내용 불변)라 무효화 없이 캐시해도 안전하다.
// 요청마다 S3 getObject를 하던 구조가 S3 전송량 과금(월 100GB 무료 초과분)의 원인이었음. 삭제 시에만 정리.
const bannerImageCache = new Map(); // key -> { body: Buffer, contentType }
const bannerImageLoads = new Map();
const BANNER_CACHE_MAX_BYTES = 64 * 1024 * 1024;
let bannerImageCacheBytes = 0;

function cacheBannerImage(key, value) {
    bannerImageCacheBytes -= bannerImageCache.get(key)?.body.length || 0;
    bannerImageCache.set(key, value);
    bannerImageCacheBytes += value.body.length;
    while (bannerImageCacheBytes > BANNER_CACHE_MAX_BYTES && bannerImageCache.size > 1) {
        const oldestKey = bannerImageCache.keys().next().value;
        bannerImageCacheBytes -= bannerImageCache.get(oldestKey).body.length;
        bannerImageCache.delete(oldestKey);
    }
}

function evictBannerImage(key) {
    bannerImageLoads.delete(key);
    const cached = bannerImageCache.get(key);
    if (!cached) return;
    bannerImageCacheBytes -= cached.body.length;
    bannerImageCache.delete(key);
}

function setKakaoClient(client) {
    kakaoClient = client || null;
}

function sendAuctionKakaoNotice(message) {
    try {
        if (!kakaoClient || !kakaoClient.channelList) return;
        const channel = kakaoClient.channelList.get(AUCTION_NOTIFY_CHANNEL_ID);
        if (channel && typeof channel.sendChat == 'function') channel.sendChat(message);
    } catch (e) {
        console.error('auction kakao notice error:', e);
    }
}

function sendKakaoNotice(channelId, message) {
    try {
        if (!kakaoClient || !kakaoClient.channelList) return;
        const channel = kakaoClient.channelList.get(channelId);
        if (channel && typeof channel.sendChat == 'function') channel.sendChat(message);
    } catch (e) {
        console.error('kakao notice error:', e);
    }
}

const ADMIN_HTML_PATH = path.join(__dirname, 'public', 'admin.html');
const ADMIN_JS_PATH = path.join(__dirname, 'public', 'admin.js');
const APP_JS_PATH = path.join(__dirname, 'public', 'app.js');
const PARTY_JS_PATH = path.join(__dirname, 'public', 'party.js');
const CHARACTER_CARDS_PATH = path.join(__dirname, 'DB', 'RPGenius', 'CharacterCards.json');
const CARD_IMAGE_PATH = path.join(__dirname, 'DB', 'RPGenius', 'cardImage');
const ITEM_IMAGE_PATH = path.join(__dirname, 'DB', 'RPGenius', 'itemImage');

const LEVEL_REWARDS = [
    { level: 10,  items: [['황금 주머니', 5], ['5성 카드팩', 3], ['레어 장비 상자', 3]] },
    { level: 20,  items: [['황금 주머니', 5], ['6성 카드팩', 1], ['하급 고유의 보석', 1], ['유니크 장비 상자', 1]] },
    { level: 30,  items: [['황금 주머니', 5], ['6성 카드팩', 2], ['6성 보호 카드', 1], ['유니크 장비 상자', 1]] },
    { level: 40,  items: [['황금 주머니', 5], ['7성 카드팩', 1], ['유니크 장비 상자', 1]] },
    { level: 50,  items: [['황금 주머니', 5], ['7성 카드팩', 1], ['장비 보호권', 1], ['유니크 장비 상자', 1]] },
    { level: 60,  items: [['황금 주머니', 5], ['7성 카드팩', 1], ['7성 보호 카드', 1], ['유니크 장비 상자', 1]] },
    { level: 70,  items: [['황금 주머니', 5], ['8성 카드팩', 1], ['패션 적용권', 1], ['유니크 장비 상자', 1]] },
    { level: 80,  items: [['황금 주머니', 5], ['8성 카드팩', 1], ['지니어스의 열쇠', 30], ['유니크 장비 상자', 1]] },
    { level: 90,  items: [['황금 주머니', 5], ['8성 카드팩', 1], ['8성 보호 카드', 1], ['유니크 장비 상자', 1]] },
    { level: 100, items: [['황금 주머니', 10], ['9성 카드팩', 1], ['캐릭터 변환석', 5], ['유니크 장비 상자', 1]] },
    { level: 110, items: [['황금 주머니', 10], ['고유의 보석', 1], ['장비 보호권', 1], ['유니크 장비 상자', 1]] },
    { level: 120, items: [['황금 주머니', 10], ['딜러 지렁이', 200], ['아바타 상자', 1], ['유니크 장비 상자', 1]] },
    { level: 130, items: [['황금 주머니', 10], ['익명 지렁이', 200], ['지니어스의 열쇠', 30], ['유니크 장비 상자', 1]] },
    { level: 140, items: [['황금 주머니', 10], ['6성 카드팩', 5], ['쥬얼', 20], ['헬 초대장', 300]] },
    { level: 150, items: [['황금 주머니', 15], ['9성 카드팩', 1], ['9성 보호 카드', 1]] },
    { level: 160, items: [['황금 주머니', 15], ['7성 카드팩', 3], ['장비 보호권', 1]] },
    { level: 170, items: [['황금 주머니', 15], ['7성 카드팩', 5], ['전직 캐릭터 변환석', 3]] },
    { level: 180, items: [['황금 주머니', 15], ['8성 카드팩', 1], ['고급 장비 보호권', 1]] },
    { level: 190, items: [['황금 주머니', 15], ['8성 카드팩', 3], ['화이트 쥬얼', 20]] },
    { level: 200, items: [['황금 주머니', 20], ['제타 카드팩', 1], ['제타 캐릭터 변환석', 3], ['유니크 장비 상자', 1]] },
    { level: 210, items: [['황금 주머니', 20], ['장비 보호권', 1]], garnet: 1000 },
    { level: 220, items: [['황금 주머니', 20], ['장비 보호권', 1]], garnet: 1000 },
    { level: 230, items: [['황금 주머니', 20], ['장비 보호권', 1]], garnet: 1000 },
    { level: 240, items: [['황금 주머니', 20], ['장비 보호권', 1]], garnet: 1000 },
    { level: 250, items: [['황금 주머니', 25], ['시그마 카드팩', 1], ['시그마 캐릭터 변환석', 3]] },
    { level: 260, items: [['황금 주머니', 25], ['고급 장비 보호권', 1]], garnet: 2000 },
    { level: 270, items: [['황금 주머니', 25], ['고급 장비 보호권', 1]], garnet: 2000 },
    { level: 280, items: [['황금 주머니', 25], ['고급 장비 보호권', 1]], garnet: 2000 },
    { level: 290, items: [['황금 주머니', 25], ['고급 장비 보호권', 1]], garnet: 2000 },
    { level: 300, items: [['황금 주머니', 30], ['오메가 카드팩', 1], ['오메가 캐릭터 변환석', 3], ['축복받은 장비 보호권', 1]] },
];
server.get('/static/admin.js', (req, res) => {
    const sess = getSession(req);
    if (!sess || !sess.admin) return res.status(401).end();
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.send(fs.readFileSync(ADMIN_JS_PATH, 'utf8'));
});
server.get('/static/app.js', (req, res) => {
    if (!getSession(req)) return res.status(401).end();
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.send(fs.readFileSync(APP_JS_PATH, 'utf8'));
});
server.get('/static/party.js', requirePartyQuest, (req, res) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.send(fs.readFileSync(PARTY_JS_PATH, 'utf8'));
});

function sign(payload) {
    const json = JSON.stringify(payload);
    const body = Buffer.from(json, 'utf8').toString('base64url');
    const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
    return body + '.' + sig;
}

function verify(token) {
    if (!token || typeof token != 'string') return null;
    const [body, sig] = token.split('.');
    if (!body || !sig) return null;
    const expected = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
    const a = Buffer.from(sig), b = Buffer.from(expected);
    if (a.length != b.length || !crypto.timingSafeEqual(a, b)) return null;
    try {
        const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
        if (Number(payload.exp || 0) < Date.now()) return null;
        return payload;
    } catch (e) {
        return null;
    }
}

function parseCookies(req) {
    const header = req.headers.cookie || '';
    const out = {};
    header.split(';').forEach(part => {
        const idx = part.indexOf('=');
        if (idx > 0) out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    });
    return out;
}

function getSession(req) {
    if (req.characterSession) return req.characterSession;
    const cookies = parseCookies(req);
    return verify(cookies[SESSION_COOKIE]);
}

function setSession(res, payload) {
    const token = sign(payload);
    res.setHeader('Set-Cookie', SESSION_COOKIE + '=' + encodeURIComponent(token) + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + Math.floor(SESSION_TTL_MS / 1000));
}

function clearSession(res) {
    res.setHeader('Set-Cookie', SESSION_COOKIE + '=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
}

function setCharacterSession(res, user) {
    const account = rpgenius.getCharacterStore().accountFor(user);
    setSession(res, { name: user.name, accountId: account.id, characterId: user.id, selectionRevision: account.selectionRevision,
        admin: !!user.isAdmin, canPartyQuest: partyquest.canOpenPartyQuest(user), exp: Date.now() + SESSION_TTL_MS });
}

async function sessionCharacter(sess) {
    if (!sess?.name) return null;
    const user = sess.characterId ? await rpgenius.getUserByPrimaryId(sess.characterId) : await rpgenius.getRPGUserByName(sess.name);
    if (!user || sess.accountId && user.accountId !== sess.accountId) return null;
    return user;
}

function characterSessionError(req, sess, user) {
    const account = rpgenius.getCharacterStore().accountFor(user);
    if (!account) return null;
    const clientId = req.get('X-Character-Id') || req.query.characterId;
    if (account.activeCharacterId !== user.id || Number(sess.selectionRevision || 0) !== account.selectionRevision
        || clientId && clientId !== user.id) return '다른 캐릭터로 전환되었습니다. 캐릭터를 다시 선택해주세요.';
    return null;
}

async function assertCurrentCharacter(req) {
    const user = await sessionCharacter(req.session);
    const changed = !user || characterSessionError(req, req.session, user);
    if (changed) throw Object.assign(new Error(changed || '캐릭터를 다시 선택해주세요.'), { status: 409, code: 'CHARACTER_CHANGED' });
    if (dispatchBlocksRequest(req, user)) throw Object.assign(new Error('파견 중인 캐릭터입니다. 다른 캐릭터로 전환해주세요.'), { status: 409 });
}

function dispatchBlocksRequest(req, user) {
    return user.dispatch?.status === 'active' && !['GET', 'HEAD'].includes(req.method)
        && !/^\/api\/(dispatch(?:\/|$)|characters(?:\/|$)|admin\/|otp\/|chat\/|point\/charge$|logout$)/.test(req.path);
}

async function requireAccount(req, res, next) {
    try {
        const user = await sessionCharacter(getSession(req));
        if (!user) return res.status(401).json({ error: '로그인이 필요합니다.' });
        const migrated = user.accountId ? user : await rpgenius.ensureCharacterAccount(user);
        req.accountUser = await rpgenius.getUserByPrimaryId(migrated.accountId);
        next();
    } catch (error) { next(error); }
}

// ===== 2단계 인증 (구글 OTP / TOTP, RFC 6238) — 외부 의존성 없이 crypto만 사용 =====
const B32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32Encode(buf) {
    let bits = 0, value = 0, out = '';
    for (const b of buf) {
        value = (value << 8) | b; bits += 8;
        while (bits >= 5) { out += B32_ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
    }
    if (bits > 0) out += B32_ALPHABET[(value << (5 - bits)) & 31];
    return out;
}
function base32Decode(str) {
    let bits = 0, value = 0; const out = [];
    for (const c of String(str).toUpperCase()) {
        const idx = B32_ALPHABET.indexOf(c);
        if (idx < 0) continue;
        value = (value << 5) | idx; bits += 5;
        if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
    }
    return Buffer.from(out);
}
function totpAt(secret, counter) {
    const msg = Buffer.alloc(8);
    msg.writeBigUInt64BE(BigInt(counter));
    const h = crypto.createHmac('sha1', base32Decode(secret)).update(msg).digest();
    const off = h[h.length - 1] & 15;
    return String((h.readUInt32BE(off) & 0x7fffffff) % 1000000).padStart(6, '0');
}
function verifyTotp(secret, token) {
    token = String(token || '').trim();
    if (!/^\d{6}$/.test(token)) return false;
    const counter = Math.floor(Date.now() / 30000);
    // ponytail: ±1스텝(30초) 허용 — 시계 오차 대응, 재사용 방지 카운터는 생략
    return [counter - 1, counter, counter + 1].some(c => totpAt(secret, c) === token);
}

function requireAdmin(req, res, next) {
    const sess = getSession(req);
    if (!sess || !sess.admin) return res.status(401).json({ error: '로그인이 필요합니다.' });
    req.session = sess;
    next();
}

function requireUser(req, res, next) {
    const sess = getSession(req);
    if (!sess || !sess.name) return res.status(401).json({ error: '로그인이 필요합니다.' });
    req.session = sess;
    // 암시장 보관금과 다른 웹 구매/소비가 같은 계정의 오래된 잔액을 덮어쓰지 않게 한다.
    // 암시장은 전체 정산 큐 → 계정 큐 순서를 유지해야 하므로 자체 큐에서 처리한다.
    if (['GET', 'HEAD'].includes(req.method) || req.path.startsWith('/api/black-market') || ['/api/auction/buy', '/api/buyorder/fulfill'].includes(req.path)) return next();
    if (shopPurchaseLocks.has(sess.name)) return res.status(409).json({ error: '아이템 또는 구매를 처리 중입니다. 잠시 후 다시 시도해주세요.' });
    rpgenius.getRPGUserByName(sess.name).then(user => {
        if (!user) return next();
        return rpgenius.enqueueFieldAction(user, async () => {
            user = await rpgenius.getRPGUserByName(sess.name);
            return new Promise(resolve => {
                if (res.destroyed) { resolve(); return; }
                const changed = characterSessionError(req, sess, user);
                if (changed) { res.status(409).json({ error: changed, code: 'CHARACTER_CHANGED' }); resolve(); return; }
                if (dispatchBlocksRequest(req, user)) { res.status(409).json({ error: '파견 중인 캐릭터입니다. 다른 캐릭터로 전환해주세요.', code: 'CHARACTER_DISPATCHED' }); resolve(); return; }
                const end = res.end;
                res.end = function(...args) {
                    try { return end.apply(this, args); }
                    finally { res.end = end; resolve(); }
                };
                next();
            });
        });
    }).catch(next);
}

// Resolve identity once per request. Old tabs keep their original character ID even when cookies change.
server.use(async (req, res, next) => {
    if (req.path === '/characters' || req.path.startsWith('/api/characters') || ['/api/login', '/api/register', '/api/logout'].includes(req.path)) return next();
    const sess = getSession(req);
    if (!sess?.name) return next();
    // Existing signed administrator sessions also support the standalone admin console.
    if (sess.admin && !sess.characterId && (req.path === '/admin' || req.path.startsWith('/api/admin/'))) return next();
    try {
        let user = await sessionCharacter(sess);
        if (!user) return req.path.startsWith('/api/') ? res.status(401).json({ error: '로그인이 필요합니다.' }) : res.redirect('/characters');
        if (!user.accountId) { user = await rpgenius.ensureCharacterAccount(user); setCharacterSession(res, user); }
        const changed = characterSessionError(req, sess, user);
        if (changed) return req.path.startsWith('/api/') ? res.status(409).json({ error: changed, code: 'CHARACTER_CHANGED' }) : res.redirect('/characters');
        if (dispatchBlocksRequest(req, user)) return res.status(409).json({ error: '파견 중인 캐릭터입니다. 다른 캐릭터로 전환해주세요.', code: 'CHARACTER_DISPATCHED' });
        req.characterSession = { ...sess, name: user.name, characterId: user.id, accountId: user.accountId, admin: !!user.isAdmin };
        req.dispatching = user.dispatch?.status === 'active';
        const send = res.send;
        res.send = function(body) {
            if (typeof body === 'string' && body.includes('</head>')) {
                const nicknameAssets = body.includes('/static/nickname-colors.js') ? '' : '<link rel="stylesheet" href="/static/nickname-colors.css"><script src="/static/nickname-colors.js"></script>';
                // 소리 설정은 소리를 내는 다른 스크립트보다 먼저 실려야 해서 모든 게임 페이지의 head에 넣는다.
                body = body.replace('</head>', '<script src="/static/sound-settings.js"></script><script src="/static/character-session.js" data-character-id="' + escapeHtml(user.id) + '"></script>' + nicknameAssets + '</head>');
            }
            return send.call(this, body);
        };
        next();
    } catch (error) { next(error); }
});

require('./character_routes').registerCharacterRoutes(server, { rpg: rpgenius, partyquest, requireAccount, setCharacterSession,
    cards: () => readJson(CHARACTER_CARDS_PATH, []), sprite: getHFieldCharacterSprite, cardImage: getCardImageUrl,
    skills: () => readJson(path.join(__dirname, 'DB', 'RPGenius', 'Skills.json'), []),
    cardIcon: getCardIconUrl, cardCover: getCharacterCoverImageUrl, itemIcon: getItemIconUrl,
    inventoryEquipment: buildInventoryEquipment });

server.get('/characters', requireAccount, (req, res) => {
    res.type('html').send(require('./account_screens').renderCharacterSelection());
});

require('./dispatch').registerDispatchRoutes(server, { requireUser, itemIcon: getItemIconUrl, rewardView: mapDispatchReward });

function parseBannerUpload(req, res, next) {
    bannerUploadBody(req, res, error => {
        if (!error) return next();
        if (error.type == 'entity.too.large') return res.status(413).json({ error: '배너 이미지는 10MB 이하여야 합니다.' });
        return res.status(400).json({ error: '이미지 업로드 요청을 읽을 수 없습니다.' });
    });
}

function isValidBannerImage(buffer, contentType) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 4) return false;
    if (contentType == 'image/jpeg') return buffer[0] == 0xff && buffer[1] == 0xd8 && buffer[2] == 0xff;
    if (contentType == 'image/png') return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    if (contentType == 'image/gif') return buffer.subarray(0, 6).toString('ascii') == 'GIF87a' || buffer.subarray(0, 6).toString('ascii') == 'GIF89a';
    if (contentType == 'image/webp') return buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') == 'RIFF' && buffer.subarray(8, 12).toString('ascii') == 'WEBP';
    return false;
}

function normalizeBannerList(data) {
    if (!Array.isArray(data)) return [];
    return data
        .filter(entry => entry && typeof entry.id == 'string' && typeof entry.key == 'string' && entry.key.startsWith(BANNER_PREFIX))
        .map(entry => {
            const targetUrl = normalizeBannerTargetUrl(entry.targetUrl);
            let targetTab = ['캡슐', '윷놀이', '포인트 광산'].includes(entry.targetTab) ? '자정의 선물 우체국' : (BANNER_TARGET_VALUES.has(entry.targetTab) ? entry.targetTab : '');
            if (targetTab == 'custom-url' && !targetUrl) targetTab = '';
            return Object.assign({}, entry, { targetTab, targetUrl });
        });
}

function normalizeBannerTargetUrl(value) {
    const url = String(value || '').trim();
    if (!url || url.length > 1000 || /[\x00-\x1f\x7f]/.test(url)) return '';
    if (/^\/(?![\\/])/.test(url)) return url;
    try {
        const parsed = new URL(url);
        if ((parsed.protocol == 'http:' || parsed.protocol == 'https:') && !parsed.username && !parsed.password) return parsed.href;
    } catch (_) {}
    return '';
}

let bannerListLoadedAt = 0, bannerListLoad = null, bannerListFound = false;
async function loadBannerList(fresh = false) {
    if (fresh && bannerListLoad) await bannerListLoad;
    if (fresh || Date.now() - bannerListLoadedAt >= 30000) {
        if (!bannerListLoad) {
            bannerListLoad = rpgenius.loadRpgeniusDataEntry('Banner').then(found => {
                bannerListFound = found;
                bannerListLoadedAt = Date.now();
            }).finally(() => { bannerListLoad = null; });
        }
        await bannerListLoad;
    }
    if (!bannerListFound) return [];
    return normalizeBannerList(rpgenius.getDataCache('Banner', []));
}

async function loadBannerImage(entry) {
    const cached = bannerImageCache.get(entry.key);
    if (cached) return cached;
    if (bannerImageLoads.has(entry.key)) return bannerImageLoads.get(entry.key);
    const pending = bannerS3.getObject({ Bucket: BANNER_BUCKET, Key: entry.key }).promise().then(object => {
        const value = { body: object.Body, contentType: BANNER_TYPES[entry.contentType] ? entry.contentType : (BANNER_TYPES[object.ContentType] ? object.ContentType : 'application/octet-stream') };
        if (bannerImageLoads.get(entry.key) === pending) cacheBannerImage(entry.key, value);
        return value;
    }).finally(() => { if (bannerImageLoads.get(entry.key) === pending) bannerImageLoads.delete(entry.key); });
    bannerImageLoads.set(entry.key, pending);
    return pending;
}

function serializeBanner(entry, admin) {
    const result = {
        id: entry.id,
        imageUrl: '/api/banners/' + encodeURIComponent(entry.id) + '/image',
        targetTab: BANNER_TARGET_VALUES.has(entry.targetTab) ? entry.targetTab : ''
    };
    if (result.targetTab == 'custom-url') result.targetUrl = normalizeBannerTargetUrl(entry.targetUrl);
    if (admin) {
        result.originalName = entry.originalName || '';
        result.contentType = entry.contentType || '';
        result.size = Number(entry.size || 0);
        result.createdAt = Number(entry.createdAt || 0);
    }
    return result;
}

async function requirePartyQuest(req, res, next) {
    const sess = getSession(req);
    if (!sess || !sess.name) {
        if (req.path === '/party') return res.redirect('/');
        return res.status(401).json({ error: '로그인이 필요합니다.' });
    }
    try {
        const user = await rpgenius.getRPGUserByName(sess.name);
        if (!partyquest.canOpenPartyQuest(user)) {
            if (req.path === '/party') return res.redirect('/');
            return res.status(403).json({ error: '파티 퀘스트가 활성화되지 않았습니다.' });
        }
        req.session = Object.assign({}, sess, { canPartyQuest: true });
        next();
    } catch (e) {
        console.error('party auth error:', e);
        if (req.path === '/party') return res.redirect('/');
        return res.status(500).json({ error: '서버 오류' });
    }
}

server.get('/sealed-lock', (req, res) => {
    res.redirect('/?tab=' + encodeURIComponent('자물쇠'));
});

// 외부 API: 카카오톡 채널로 메시지 발송. API Key 인증(헤더 x-api-key 또는 body.apiKey).
server.post('/send-kakao', async (req, res) => {
    const key = req.get('x-api-key') || (req.body && req.body.apiKey) || '';
    if (key !== SEND_KAKAO_API_KEY) return res.status(401).json({ error: '인증 실패: 올바르지 않은 API Key입니다.' });
    const body = req.body || {};
    const channelId = String(body.channelId || body.channelID || body.channel || '').trim();
    const message = body.content != null ? body.content : (body.message != null ? body.message : body.text);
    if (!channelId) return res.status(400).json({ error: 'channelId(채널ID)가 필요합니다.' });
    if (typeof message !== 'string' || message.trim() === '') return res.status(400).json({ error: 'content(내용)가 필요합니다.' });
    if (!kakaoClient || !kakaoClient.channelList) return res.status(503).json({ error: '카카오 봇이 아직 준비되지 않았습니다.' });
    let channel;
    try { channel = kakaoClient.channelList.get(channelId); } catch (e) { channel = null; }
    if (!channel || typeof channel.sendChat !== 'function') return res.status(404).json({ error: '채널을 찾을 수 없습니다: ' + channelId });
    try {
        await channel.sendChat(message);
        res.json({ ok: true, channelId });
    } catch (e) {
        console.error('[send-kakao] 전송 실패:', e);
        res.status(500).json({ error: '메시지 전송 실패: ' + ((e && e.message) || String(e)) });
    }
});

server.get('/', async (req, res) => {
    const sess = getSession(req);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (sess && sess.name) {
        try {
            const user = await rpgenius.getRPGUserByName(sess.name);
            return res.send(renderUserDashboard(Object.assign({}, sess, {
                admin: user ? !!user.isAdmin : !!sess.admin,
                canPartyQuest: partyquest.canOpenPartyQuest(user)
            })));
        } catch (_) {
            return res.send(renderUserDashboard(sess));
        }
    }
    return res.send(require('./account_screens').renderLogin());
});

server.get('/mail', async (req, res) => {
    const sess = getSession(req);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (!sess || !sess.name) return res.redirect('/');
    try {
        const user = await rpgenius.getRPGUserByName(sess.name);
        return res.send(renderUserDashboard(Object.assign({}, sess, {
            admin: user ? !!user.isAdmin : !!sess.admin,
            canPartyQuest: partyquest.canOpenPartyQuest(user)
        }), { initialPage: 'mail' }));
    } catch (_) {
        return res.send(renderUserDashboard(sess, { initialPage: 'mail' }));
    }
});

server.get('/hfield', async (req, res) => {
    const sess = getSession(req);
    if (!sess || !sess.name) return res.redirect('/');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(renderHFieldApp(sess));
});

server.get('/field', async (req, res) => {
    const sess = getSession(req);
    if (!sess || !sess.name) return res.redirect('/');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(renderGeneralFieldApp(sess));
});

for (const [route, mode] of [['/daily-dungeon', 'daily'], ['/training', 'training']]) {
    server.get(route, (req, res) => {
        const sess = getSession(req);
        if (!sess || !sess.name) return res.redirect('/');
        res.type('html').send(renderGeneralFieldApp(sess, mode));
    });
}

server.get('/worldboss', async (req, res) => {
    const sess = getSession(req);
    if (!sess || !sess.name) return res.redirect('/');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(renderWorldBossApp(sess));
});

server.get('/pvp', async (req, res) => {
    const sess = getSession(req);
    if (!sess || !sess.name) return res.redirect('/');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(renderPvpApp(sess, String(req.query && req.query.opponent || '').slice(0, 40)));
});

server.get('/admin', (req, res) => {
    const sess = getSession(req);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (!sess || !sess.admin) return res.redirect('/');
    return res.send(renderAdminDashboard(sess));
});

server.get('/party', requirePartyQuest, (req, res) => {
    const sess = req.session;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(renderPartyApp(sess));
});

server.post('/api/login', async (req, res) => {
    const name = String((req.body && req.body.name) || '').trim();
    const code = String((req.body && req.body.code) || '').trim();
    const otp = String((req.body && req.body.otp) || '').trim();
    const ua = String(req.headers['user-agent'] || '').trim();
    if (!name) return res.status(400).json({ error: '닉네임을 입력해주세요.' });
    try {
        const user = await rpgenius.getAccountUserByLogin(name);
        if (!user) return res.status(401).json({ error: '존재하지 않는 닉네임입니다.' });
        const account = rpgenius.getCharacterStore().accountFor(user) || user;
        const password = req.body?.password;
        const knownAgent = !account.webPasswordHash && ua && Array.isArray(user.logged_in_agent) && user.logged_in_agent.includes(ua);
        if (!code && !otp && password === undefined) {
            if (knownAgent) {
                setCharacterSession(res, await rpgenius.ensureCharacterAccount(user));
                return res.json({ ok: true, name: user.name });
            }
            return res.json({ needCode: true, canOtp: !!user.otpSecret, canPassword: !!account.webPasswordHash });
        }
        if (password !== undefined) {
            if (!webPassword.takeAttempt(account.id)) return res.status(429).json({ error: '시도가 너무 많습니다. 10분 후 다시 시도해주세요.' });
            if (!await webPassword.verify(password, account.webPasswordHash)) return res.status(401).json({ error: '아이디 또는 비밀번호가 올바르지 않습니다.' });
            webPassword.clearAttempts(account.id);
        } else if (code) {
            if (user.code !== code) return res.status(401).json({ error: '코드가 올바르지 않습니다.' });
            if (typeof user.changeCode == 'function') await user.changeCode();
        } else {
            // 로그인 코드 대신 OTP로 새 기기 인증
            if (!user.otpSecret || !verifyTotp(user.otpSecret, otp)) return res.status(401).json({ error: 'OTP 코드가 올바르지 않습니다.' });
        }
        const latest = await rpgenius.getAccountUserByLogin(name);
        if (latest && ua && !latest.logged_in_agent.includes(ua)) {
            latest.logged_in_agent.push(ua);
            await latest.save();
        }
        setCharacterSession(res, await rpgenius.ensureCharacterAccount(latest || user));
        res.json({ ok: true, name: user.name });
    } catch (e) {
        console.error('login error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/register', async (req, res) => {
    const name = String((req.body && req.body.name) || '').trim();
    const ua = String(req.headers['user-agent'] || '').trim();
    if (!name) return res.status(400).json({ error: '닉네임을 입력해주세요.' });
    try {
        const password = req.body?.password;
        if (password !== undefined && !webPassword.valid(password)) return res.status(400).json({ error: '비밀번호는 8~128자로 입력해주세요.' });
        const result = await rpgenius.webRegisterRPGUser(name, ua, password);
        if (result.error) return res.status(400).json({ error: result.error });
        setCharacterSession(res, await rpgenius.ensureCharacterAccount(result.user));
        res.json({ ok: true, name: result.user.name });
    } catch (e) {
        console.error('register error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/account/password', requireAccount, async (req, res, next) => {
    try {
        const store = rpgenius.getCharacterStore(), account = store.accountFor(req.accountUser);
        const { password, proof } = req.body || {};
        if (!webPassword.valid(password)) return res.status(400).json({ error: '비밀번호는 8~128자로 입력해주세요.' });
        if (typeof proof !== 'string' || !proof || proof.length > 128) return res.status(400).json({ error: '본인 확인 정보를 입력해주세요.' });
        if (!webPassword.takeAttempt(account.id)) return res.status(429).json({ error: '시도가 너무 많습니다. 10분 후 다시 시도해주세요.' });
        const before = { webPasswordHash: account.webPasswordHash }, changes = {};
        if (account.code && proof === account.code) {
            before.code = account.code;
            changes.code = crypto.randomBytes(5).toString('hex').toUpperCase();
        } else if (!(account.otpSecret && verifyTotp(account.otpSecret, proof)) && !await webPassword.verify(proof, before.webPasswordHash)) {
            return res.status(401).json({ error: '본인 확인 정보가 올바르지 않습니다.' });
        }
        changes.webPasswordHash = await webPassword.hash(password);
        await store.setWebPassword(account.id, before, changes);
        webPassword.clearAttempts(account.id);
        res.json({ ok: true });
    } catch (error) { next(error); }
});

server.post('/api/logout', (req, res) => {
    clearSession(res);
    res.json({ ok: true });
});

server.get('/api/me', requireUser, (req, res) => {
    res.json({ name: req.session.name, admin: !!req.session.admin, dispatching: !!req.dispatching });
});

server.get('/api/otp/status', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        res.json({ enabled: !!user.otpSecret });
    } catch (e) {
        console.error('otp status error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/otp/setup', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        if (user.otpSecret) return res.status(400).json({ error: '이미 2단계 인증이 켜져 있습니다.' });
        const secret = base32Encode(crypto.randomBytes(20));
        user.otpPending = secret;
        await user.save();
        res.json({ secret, uri: 'otpauth://totp/RPGenius:' + encodeURIComponent(user.name) + '?secret=' + secret + '&issuer=RPGenius' });
    } catch (e) {
        console.error('otp setup error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/otp/enable', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        if (!user.otpPending) return res.status(400).json({ error: '먼저 OTP 설정을 시작해주세요.' });
        if (!verifyTotp(user.otpPending, req.body && req.body.otp)) return res.status(400).json({ error: 'OTP 코드가 올바르지 않습니다.' });
        user.otpSecret = user.otpPending;
        delete user.otpPending;
        await user.save();
        res.json({ ok: true });
    } catch (e) {
        console.error('otp enable error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/otp/disable', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        if (!user.otpSecret) return res.status(400).json({ error: '2단계 인증이 꺼져 있습니다.' });
        if (!verifyTotp(user.otpSecret, req.body && req.body.otp)) return res.status(400).json({ error: 'OTP 코드가 올바르지 않습니다.' });
        delete user.otpSecret;
        await user.save();
        res.json({ ok: true });
    } catch (e) {
        console.error('otp disable error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

async function getWebChatUser(req) {
    const user = await rpgenius.getRPGUserByName(req.session.name);
    if (!user) throw Object.assign(new Error('웹 계정을 찾을 수 없습니다.'), { status: 401 });
    return { id: user.id, name: user.name };
}

function sendWebChatError(res, error) {
    const status = Number(error && error.status) || 500;
    if (status == 500) console.error('web chat error:', error);
    res.status(status).json({ error: status == 500 ? '채팅 서버 오류' : error.message });
}

server.get('/api/chat/:roomId/history', requireUser, async (req, res) => {
    try {
        const user = await getWebChatUser(req);
        res.json(webchat.history(req.params.roomId, user, { before: req.query.before, limit: req.query.limit }));
    } catch (e) {
        sendWebChatError(res, e);
    }
});

server.post('/api/chat/:roomId/message', requireUser, async (req, res) => {
    try {
        const user = await getWebChatUser(req);
        const message = webchat.sendMessage(req.params.roomId, user, req.body && req.body.text);
        res.status(202).json({ ok: true, message });
    } catch (e) {
        sendWebChatError(res, e);
    }
});

server.get('/api/chat/:roomId/stream', requireUser, async (req, res) => {
    let closed = false;
    let unsubscribe = null;
    let heartbeat = null;
    const cleanup = () => {
        if (closed) return;
        closed = true;
        if (heartbeat) clearInterval(heartbeat);
        heartbeat = null;
        if (unsubscribe) unsubscribe();
        unsubscribe = null;
    };
    req.on('close', cleanup);
    res.on('close', cleanup);
    try {
        const user = await getWebChatUser(req);
        webchat.resolveRoom(req.params.roomId, user);
        if (closed || req.destroyed || res.destroyed || res.writableEnded) return cleanup();
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        if (typeof res.flushHeaders == 'function') res.flushHeaders();
        unsubscribe = webchat.subscribe(req.params.roomId, user, message => {
            if (closed || res.destroyed || res.writableEnded) return;
            try {
                res.write('id: ' + message.id + '\ndata: ' + JSON.stringify(message) + '\n\n');
            } catch (_) {
                cleanup();
            }
        });
        if (closed || res.destroyed || res.writableEnded) return cleanup();
        res.write('event: ready\ndata: {}\n\n');
        heartbeat = setInterval(() => {
            if (closed || res.destroyed || res.writableEnded) return cleanup();
            try { res.write(': heartbeat\n\n'); } catch (_) { cleanup(); }
        }, 25000);
    } catch (e) {
        if (closed || req.destroyed || res.destroyed || res.writableEnded) return cleanup();
        if (!res.headersSent) sendWebChatError(res, e);
        else res.end();
        cleanup();
    }
});

server.get('/api/banners', requireUser, async (req, res) => {
    try {
        const banners = await loadBannerList();
        res.json({ items: banners.map(entry => serializeBanner(entry, false)) });
    } catch (e) {
        console.error('banner list error:', e);
        res.status(500).json({ error: '배너를 불러오지 못했습니다.' });
    }
});

server.get('/api/banners/:id/image', requireUser, async (req, res) => {
    try {
        const banners = await loadBannerList();
        const entry = banners.find(item => item.id == String(req.params.id));
        if (!entry) return res.status(404).end();
        // 배너 id당 이미지 내용이 불변이므로 id 기반 ETag + 긴 브라우저 캐시가 안전하다
        const etag = '"bn-' + entry.id + '"';
        res.setHeader('Cache-Control', 'private, max-age=86400, immutable');
        res.setHeader('ETag', etag);
        if (req.headers['if-none-match'] == etag) return res.status(304).end();
        const cached = await loadBannerImage(entry);
        res.setHeader('Content-Type', cached.contentType);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Length', String(cached.body.length));
        res.end(cached.body);
    } catch (e) {
        console.error('banner image error:', e);
        if (!res.headersSent) res.status(e && e.name == 'NoSuchKey' ? 404 : 500).end();
    }
});

server.get('/api/admin/banners', requireAdmin, async (req, res) => {
    try {
        const banners = await loadBannerList(true);
        res.json({
            items: banners.map(entry => serializeBanner(entry, true)),
            targetTabs: BANNER_TARGET_TABS
        });
    } catch (e) {
        console.error('admin banner list error:', e);
        res.status(500).json({ error: '배너를 불러오지 못했습니다.' });
    }
});

server.put('/api/admin/banners', requireAdmin, async (req, res) => {
    try {
        const items = req.body && req.body.items;
        if (!Array.isArray(items)) return res.status(400).json({ error: '저장할 배너 목록이 필요합니다.' });

        const banners = await loadBannerList(true);
        const byId = new Map(banners.map(entry => [entry.id, entry]));
        const requestedIds = items.map(item => item && String(item.id || ''));
        const uniqueIds = new Set(requestedIds);
        if (items.length !== banners.length || uniqueIds.size !== items.length || requestedIds.some(id => !byId.has(id))) {
            return res.status(409).json({ error: '배너 목록이 변경되었습니다. 다시 불러온 뒤 저장해 주세요.' });
        }
        const invalidTarget = items.find(item => !item || typeof item.targetTab !== 'string' || !BANNER_TARGET_VALUES.has(item.targetTab));
        if (invalidTarget) return res.status(400).json({ error: '선택할 수 없는 이동 탭이 포함되어 있습니다.' });
        const invalidUrl = items.find(item => item.targetTab == 'custom-url' && !normalizeBannerTargetUrl(item.targetUrl));
        if (invalidUrl) return res.status(400).json({ error: '커스텀 URL은 http://, https:// 또는 /로 시작하는 내부 경로를 입력해 주세요.' });

        const next = items.map(item => Object.assign({}, byId.get(String(item.id)), {
            targetTab: item.targetTab,
            targetUrl: item.targetTab == 'custom-url' ? normalizeBannerTargetUrl(item.targetUrl) : ''
        }));
        await rpgenius.saveRpgeniusDataEntry('Banner', next);
        res.json({ ok: true, items: next.map(entry => serializeBanner(entry, true)) });
    } catch (e) {
        console.error('admin banner save error:', e);
        res.status(500).json({ error: '배너 설정 저장에 실패했습니다.' });
    }
});

server.post('/api/admin/banners', requireAdmin, parseBannerUpload, async (req, res) => {
    const contentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const extension = BANNER_TYPES[contentType];
    if (!extension) return res.status(400).json({ error: 'JPG, PNG, WEBP, GIF 이미지만 업로드할 수 있습니다.' });
    if (!Buffer.isBuffer(req.body) || req.body.length < 1) return res.status(400).json({ error: '이미지 파일이 비어있습니다.' });
    if (req.body.length > BANNER_MAX_BYTES) return res.status(413).json({ error: '배너 이미지는 10MB 이하여야 합니다.' });
    if (!isValidBannerImage(req.body, contentType)) return res.status(400).json({ error: '파일 내용과 이미지 형식이 일치하지 않습니다.' });

    const id = Date.now().toString(36) + '_' + crypto.randomBytes(5).toString('hex');
    const key = BANNER_PREFIX + id + '.' + extension;
    let originalName = 'banner.' + extension;
    try { originalName = decodeURIComponent(String(req.headers['x-file-name'] || originalName)); } catch (_) {}
    originalName = path.basename(originalName).replace(/[\x00-\x1f\x7f]/g, '').slice(0, 160) || ('banner.' + extension);
    const entry = { id, key, originalName, contentType, size: req.body.length, createdAt: Date.now(), targetTab: '', targetUrl: '' };

    try {
        await bannerS3.putObject({
            Bucket: BANNER_BUCKET,
            Key: key,
            Body: req.body,
            ContentType: contentType,
            CacheControl: 'private, max-age=300',
            ServerSideEncryption: 'AES256'
        }).promise();
        const banners = await loadBannerList(true);
        banners.push(entry);
        try {
            await rpgenius.saveRpgeniusDataEntry('Banner', banners);
            bannerListFound = true;
        } catch (e) {
            await bannerS3.deleteObject({ Bucket: BANNER_BUCKET, Key: key }).promise().catch(() => {});
            throw e;
        }
        res.json({ ok: true, item: serializeBanner(entry, true) });
    } catch (e) {
        console.error('banner upload error:', e);
        res.status(500).json({ error: '배너 업로드에 실패했습니다.' });
    }
});

server.delete('/api/admin/banners/:id', requireAdmin, async (req, res) => {
    try {
        const banners = await loadBannerList(true);
        const index = banners.findIndex(entry => entry.id == String(req.params.id));
        if (index < 0) return res.status(404).json({ error: '배너를 찾을 수 없습니다.' });
        const entry = banners[index];
        const next = banners.slice();
        next.splice(index, 1);
        await rpgenius.saveRpgeniusDataEntry('Banner', next);
        await bannerS3.deleteObject({ Bucket: BANNER_BUCKET, Key: entry.key }).promise().catch(error => console.error('banner object delete error:', error));
        evictBannerImage(entry.key);
        res.json({ ok: true });
    } catch (e) {
        console.error('banner delete error:', e);
        res.status(500).json({ error: '배너 삭제에 실패했습니다.' });
    }
});

server.get('/api/profile', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        res.json(buildUserProfile(user));
    } catch (e) {
        console.error('profile error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.get('/api/profile/:name', requireUser, async (req, res) => {
    try {
        const name = String(req.params.name || '').trim();
        if (!name) return res.status(400).json({ error: '닉네임이 비어있습니다.' });
        const user = await rpgenius.getRPGUserByName(name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const profile = buildUserProfile(user);
        profile.viewerName = req.session.name;
        profile.isOwn = (user.name == req.session.name);
        res.json(profile);
    } catch (e) {
        console.error('profile-by-name error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

const blessingPurchaseLocks = new Set();
server.post('/api/blessings/buy', requireUser, async (req, res) => {
    const userName = req.session.name;
    if (blessingPurchaseLocks.has(userName)) return res.status(409).json({ error: '이전 축복 구매를 처리하고 있습니다.' });
    blessingPurchaseLocks.add(userName);
    try {
        const seed = await rpgenius.getRPGUserByName(userName);
        if (!seed) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const payload = await rpgenius.enqueueFieldAction(seed, async () => {
            const user = await rpgenius.getRPGUserByName(userName);
            if (!user) return { error: '유저를 찾을 수 없습니다.', notFound: true };
            const purchase = rpgenius.purchaseBlessing(user, req.body && req.body.key);
            if (purchase.error) return purchase;
            const saved = await user.save();
            if (!saved.success) throw saved.result[0];
            return { ok: true, purchase, profile: buildUserProfile(user) };
        });
        if (payload.error) return res.status(payload.notFound ? 404 : 400).json({ error: payload.error });
        res.json(payload);
    } catch (e) {
        console.error('blessing buy error:', e);
        res.status(500).json({ error: '축복 구매에 실패했습니다.' });
    } finally {
        blessingPurchaseLocks.delete(userName);
    }
});

server.post('/api/stat-points/buy', requireUser, async (req, res) => {
    try {
        const count = Number(req.body && req.body.count);
        if (!Number.isInteger(count) || count < 1) return res.status(400).json({ error: '구매 수량은 1 이상의 정수여야 합니다.' });
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const result = rpgenius.buyStatPoint(user, count);
        if (String(result).startsWith('❌')) return res.status(400).json({ error: String(result).replace(/^❌\s*/, '') });
        await user.save();
        res.json({ ok: true, message: result, profile: buildUserProfile(user) });
    } catch (e) {
        console.error('stat point buy error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/stat-points/invest', requireUser, async (req, res) => {
    try {
        const stat = String((req.body && req.body.stat) || '').trim();
        const count = Number(req.body && req.body.count);
        if (!stat) return res.status(400).json({ error: '투자할 능력치를 선택해주세요.' });
        if (!Number.isInteger(count) || count < 1) return res.status(400).json({ error: '투자 수량은 1 이상의 정수여야 합니다.' });
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const result = rpgenius.investStatPoint(user, stat, count);
        if (String(result).startsWith('❌')) return res.status(400).json({ error: String(result).replace(/^❌\s*/, '') });
        await user.save();
        res.json({ ok: true, message: result, profile: buildUserProfile(user) });
    } catch (e) {
        console.error('stat point invest error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/stat-points/reset', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const info = rpgenius.getStatPointInfo(user);
        if (!info.stats.some(stat => Number(stat.invested || 0) > 0)) return res.status(400).json({ error: '초기화할 투자 스탯이 없습니다.' });
        const result = await rpgenius.useItem(user, '순백의 결정', 1);
        if (String(result).startsWith('❌')) return res.status(400).json({ error: String(result).replace(/^❌\s*/, '') });
        res.json({ ok: true, message: result, profile: buildUserProfile(user) });
    } catch (e) {
        console.error('stat point reset error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

// ===== 메일함 =====
// 선물 표시객체에 아이콘 URL을 채운다(rpgenius 모듈엔 이미지 헬퍼가 없어 서버에서 후처리)
function attachMailGiftIcons(g, context) {
    if (!g || !g.type) return g;
    const payload = g.payload; delete g.payload;
    if (g.type === 'gold') g.iconUrl = getItemImageUrl('화폐', '골드.png');
    else if (g.type === 'garnet') g.iconUrl = getItemImageUrl('화폐', '가넷.png');
    else if (g.type === 'point') g.iconUrl = getItemImageUrl('화폐', '포인트.png');
    else if (g.type === 'item') {
        const items = rpgenius.getDataCache('Item', []);
        const a = getItemDisplayAssets(items[g.id]);
        g.iconUrl = a.iconUrl; g.frameUrl = a.frameUrl; g.itemType = items[g.id] ? items[g.id].type : null;
    } else if (g.type === 'equipment') {
        const eq = rpgenius.getDataCache('Equipment', {});
        const data = eq[g.equipType] && eq[g.equipType][g.equipId];
        if (data) { g.iconUrl = getEquipmentIconUrl(data); g.frameUrl = getAuctionFrameUrl('equipment', data.rarity); }
        else g.frameUrl = getAuctionFrameUrl('equipment', g.rarity);
        if (data && payload) g.detail = serializeAuctionEntry({ kind: 'equipment', payload }, null, context).display.equipmentDetail;
    } else if (g.type === 'pet') {
        const pets = rpgenius.getDataCache('Pet', []);
        const data = pets[g.petId];
        if (data) { g.iconUrl = getPetIconUrl(data); g.frameUrl = getAuctionFrameUrl('equipment', data.rarity); g.rarity = data.rarity; if (payload) g.statLines = buildPetTradeDisplay(data, payload); }
    } else if (g.type === 'card') {
        g.iconUrl = getCardIconUrl({ id: g.cardId, star: g.star, type: g.cardType }, { prestige: false, jobPrestige: false });
    } else if (g.type === 'title') {
        g.iconUrl = rpgenius.getTitleImageUrl(g.name);
    }
    return g;
}

server.get('/api/mail', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const box = await rpgenius.getMailbox(user, req.query.page);
        let context = null;
        const equipmentContext = () => context ||= { user, entries: buildInventoryEquipment(user), setCache: {} };
        (box.mails || []).forEach(m => { (m.gifts || []).forEach(g => attachMailGiftIcons(g, g.type === 'equipment' ? equipmentContext() : null)); });
        res.json(box);
    } catch (e) { console.error('mail list error:', e); res.status(500).json({ error: '서버 오류' }); }
});

server.get('/api/mail/giftable', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const equipment = buildInventoryEquipment(user)
            .filter(e => !e.equipped && !e.noTrade);
        const equipmentContext = { user, entries: equipment, setCache: {} };
        equipment.forEach(e => { e.detail = serializeAuctionEntry({ kind: 'equipment', payload: user.inventory.equipment[e.index] }, user.name, equipmentContext).display.equipmentDetail; });
        const pets = buildInventoryPets(user)
            .filter(p => p.source === 'inventory' && p.tradeCount > 0 && !p.expired)
            .map(p => ({ index: p.index, name: p.name, rarity: p.rarity, level: p.level, iconUrl: p.iconUrl, frameUrl: p.frameUrl, statLines: buildPetTradeDisplay(rpgenius.getPetData(user.inventory.pet[p.index].id), user.inventory.pet[p.index]) }));
        const items = buildInventoryItems(user)
            .filter(i => !i.noTrade)
            .map(i => ({ id: i.id, name: i.name, count: i.count, type: i.type, desc: i.desc, iconUrl: i.iconUrl, frameUrl: i.frameUrl }));
        const avatars = rpgenius.getUserAvatars(user)
            .filter(entry => entry && !rpgenius.getAvatarTradeBlockReason(user, rpgenius.avatarKey(entry), entry.id))
            .map(entry => Object.assign({ ...entry, name: rpgenius.avatarKey(entry) }, getAvatarDisplayAssets(rpgenius.avatarKey(entry))));
        const cardVersion = inventoryVersion(user, 'cards');
        const cards = (user.inventory.card || []).map((card, index) => ({ ...card, index, version: cardVersion, name: rpgenius.formatUserCard(card),
            iconUrl: getCardIconUrl(card, user), ticketCost: rpgenius.getCardTicketCost(card) })).filter(card => !card.locked);
        res.json({
            gold: Number(user.gold || 0), garnet: Number(user.garnet || 0), point: Number(user.point || 0),
            goldIconUrl: getItemImageUrl('화폐', '골드.png'), garnetIconUrl: getItemImageUrl('화폐', '가넷.png'), pointIconUrl: getItemImageUrl('화폐', '포인트.png'),
            feeRate: rpgenius.MAIL_GOLD_FEE_RATE, feeMin: rpgenius.MAIL_GOLD_FEE_MIN, maxGifts: rpgenius.MAIL_GIFT_MAX, equipment, pets, items, avatars, cards
        });
    } catch (e) { console.error('mail giftable error:', e); res.status(500).json({ error: '서버 오류' }); }
});

server.get('/api/mail/recipient-fee', requireUser, async (req, res) => {
    try {
        const name = String(req.query.to || '').trim();
        if (!name) return res.status(400).json({ error: '받는 사람을 입력해주세요.' });
        const recipient = await rpgenius.getRPGUserByName(name);
        if (!recipient) return res.status(404).json({ error: '존재하지 않는 닉네임입니다.' });
        res.json({ feeRate: rpgenius.getMailFeeRate(recipient), feeMin: rpgenius.MAIL_GOLD_FEE_MIN });
    } catch (e) {
        console.error('mail recipient fee error:', e);
        res.status(500).json({ error: '수수료 정보를 불러오지 못했습니다.' });
    }
});

server.post('/api/mail/read', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        if (rpgenius.markMailRead(user, String((req.body && req.body.id) || ''))) await user.save();
        res.json({ ok: true, unread: rpgenius.countUnreadMail(user) });
    } catch (e) { console.error('mail read error:', e); res.status(500).json({ error: '서버 오류' }); }
});

server.post('/api/mail/claim', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const id = String((req.body && req.body.id) || '');
        const result = await rpgenius.claimMailGifts(user, id);
        if (result.error) return res.status(400).json({ error: result.error });
        res.json({ ok: true, lines: result.lines || [] });
    } catch (e) { console.error('mail claim error:', e); res.status(500).json({ error: '서버 오류' }); }
});

server.post('/api/mail/send', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const b = req.body || {};
        if (Array.isArray(b.gifts) && b.gifts.some(gift => gift?.type === 'card' && gift.version !== inventoryVersion(user, 'cards'))) {
            return res.status(409).json({ error: '카드 목록이 변경되었습니다. 편지 쓰기를 다시 열어 카드를 선택해주세요.' });
        }
        const result = await rpgenius.sendMail(user, b.to, b.subject, b.body, Array.isArray(b.gifts) ? b.gifts : []);
        if (result.error) return res.status(400).json({ error: result.error });
        res.json({ ok: true, fee: result.fee || 0 });
    } catch (e) { console.error('mail send error:', e); res.status(500).json({ error: '서버 오류' }); }
});

server.post('/api/mail/return', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const result = await rpgenius.returnMailGifts(user, String(req.body?.id || ''));
        res.status(result.error ? 400 : 200).json(result);
    } catch (error) { res.status(409).json({ error: '우편 상태가 변경되었거나 반송을 저장하지 못했습니다. 다시 확인해주세요.' }); }
});

// 관리자 전체 발송 (선물 합성·무소모·무수수료·GM 태그)
server.post('/api/admin/mail/broadcast', requireAdmin, async (req, res) => {
    try {
        const b = req.body || {};
        const result = await rpgenius.sendBroadcastMail({ subject: b.subject, body: b.body, gmName: b.gmName, gifts: Array.isArray(b.gifts) ? b.gifts : [] });
        if (result.error) return res.status(400).json({ error: result.error });
        res.json({ ok: true, recipients: result.recipients });
    } catch (e) { console.error('mail broadcast error:', e); res.status(500).json({ error: '서버 오류' }); }
});

// 관리자 개인 발송 (전체 발송과 동일한 선물 스펙, 특정 유저 1명)
server.post('/api/admin/mail/send-user', requireAdmin, async (req, res) => {
    try {
        const b = req.body || {};
        const to = String(b.to || '').trim();
        if (!to) return res.status(400).json({ error: '받는 사람을 입력해주세요.' });
        const result = await rpgenius.sendGmMailToUser(to, { subject: b.subject, body: b.body, gmName: b.gmName, gifts: Array.isArray(b.gifts) ? b.gifts : [] });
        if (result.error) return res.status(400).json({ error: result.error });
        res.json({ ok: true });
    } catch (e) { console.error('mail send-user error:', e); res.status(500).json({ error: '서버 오류' }); }
});

// 랭킹 산출(전 유저 전투력 계산)은 무겁고 요청자와 무관하므로 60초 캐시한다. `me` 부분만 요청마다 조회.
let rankingCache = { at: 0, payload: null };
let rankingLoading = null;
const RANKING_CACHE_TTL_MS = 60 * 1000;

async function buildRankingPayload() {
    if (rankingCache.payload && Date.now() - rankingCache.at < RANKING_CACHE_TTL_MS) return rankingCache.payload;
    if (rankingLoading) return rankingLoading;
    rankingLoading = calculateRankingPayload();
    try { return await rankingLoading; } finally { rankingLoading = null; }
}

async function calculateRankingPayload() {
    const users = await rpgenius.getAllRPGUsers();
    const rows = users.map(u => {
        const level = Number(u.level || 1);
        const exp = Number(u.exp || 0);
        let totalExp = exp;
        for (let lv = 1; lv < level; lv++) totalExp += Number(rpgenius.getMaxExpForLevel(lv) || 0);
        return {
            name: u.name,
            level,
            cp: rpgenius.calculateTownCombatPower(u).total,
            totalExp,
            title: buildTitleDisplay(u)
        };
    });
    const cp = rows.slice().sort((a, b) => b.cp - a.cp || b.level - a.level || a.name.localeCompare(b.name, 'ko-KR'))
        .map((r, i) => ({ rank: i + 1, name: r.name, level: r.level, value: r.cp, title: r.title }));
    const exp = rows.slice().sort((a, b) => b.totalExp - a.totalExp || a.name.localeCompare(b.name, 'ko-KR'))
        .map((r, i) => ({ rank: i + 1, name: r.name, level: r.level, value: r.totalExp, title: r.title }));
    const worldBossBase = rpgenius.getWorldBossContributionRanking();
    const infoByName = {};
    rows.forEach(r => { infoByName[r.name] = { level: r.level, title: r.title }; });
    const worldBoss = worldBossBase.map(r => ({ rank: r.rank, name: r.name, level: Number(infoByName[r.name] && infoByName[r.name].level || 1), value: r.value, title: infoByName[r.name] && infoByName[r.name].title || null }));
    rankingCache = { at: Date.now(), payload: { rows, cp, exp, worldBoss } };
    return rankingCache.payload;
}

server.get('/api/ranking', requireUser, async (req, res) => {
    try {
        const { rows, cp, exp, worldBoss } = await buildRankingPayload();
        const me = req.session.name;
        const myCp = cp.find(r => r.name == me) || null;
        const myExp = exp.find(r => r.name == me) || null;
        const myWorldBoss = worldBoss.find(r => r.name == me) || null;
        res.json({ cp, exp, worldBoss, total: rows.length, me: { name: me, cp: myCp, exp: myExp, worldBoss: myWorldBoss } });
    } catch (e) {
        console.error('ranking error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.get('/api/dex/equipment', requireUser, (req, res) => {
    try {
        res.json(buildEquipmentDex());
    } catch (e) {
        console.error('dex error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.get('/api/dex/potential', requireUser, (req, res) => {
    try {
        res.json(rpgenius.buildPotentialDex());
    } catch (e) {
        console.error('dex potential error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.get('/api/dex/augments', requireUser, (req, res) => {
    const { AUGMENTS, RELICS } = require('./paradise_content');
    const { SKILLS } = require('./paradise_prism');
    // text는 {종류|말} 강조 표기가 든 문장, lines와 desc는 표기를 뺀 같은 문장이다. skill은 증강이 주는 스킬의 쿨타임(ms)과 MP.
    res.json({ augments: AUGMENTS.map(({ id, name, desc, floors, rarity, category, equipment, character, characterName, dangerous, stoneBranch, stoneRequires, stoneRequiresAny, stoneExcludes, isStoneEntry, text, note, lines, iconUrl, skill }) => {
        const granted = skill ? SKILLS.find(entry => entry.id === id) || SKILLS.find(entry => entry.name === skill) : null;
        return {
            id, name, desc, floors, rarity, category, equipment, character, characterName, dangerous: !!dangerous,
            stoneBranch, stoneRequires, stoneRequiresAny, stoneExcludes, isStoneEntry, text, note, lines, iconUrl,
            skill: skill ? { name: skill, cooldown: granted?.cooldown || 0, mp: granted?.mp || 0 } : undefined
        };
    }), relics: RELICS.map(({ id, name, desc, rarity, rarityLabel, iconUrl }) => ({ id, name, desc, rarity, rarityLabel, iconUrl })),
    traits: require('./paradise_progression').TRAITS, stoneBranches: require('./paradise_augments_stones').BRANCHES });
});

server.get('/api/titles', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const newly = rpgenius.checkAndUnlockTitles(user); // 진행도 동기화 + 자가 해금
        if (newly.length) await user.save();
        const unlocked = rpgenius.getUnlockedTitles(user);
        const equipped = user.equippedTitle || null;
        const statsTitle = rpgenius.getTitleStatsDef(user)?.id || null;
        const prog = rpgenius.getTitleProgress(user);
        const titles = rpgenius.getTitleDefs().map(t => {
            const c = t.condition || {};
            const target = Number(c.count || 0);
            const isUnlocked = unlocked.includes(t.id);
            const current = isUnlocked ? target : Math.min(target, Number(prog[c.progressKey] || 0));
            return {
                id: t.id,
                name: t.name,
                description: t.description || '',
                statLines: dexStatLines(rpgenius.formatTitleStatLines(t)),
                imageUrl: rpgenius.getTitleImageUrl(t.name),
                unlocked: isUnlocked,
                equipped: equipped === t.id,
                statsApplied: statsTitle === t.id,
                progress: { current, target }
            };
        });
        res.json({ titles, equipped, statsTitle, statTitle: user.statTitle || null });
    } catch (e) {
        console.error('titles error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/titles/equip', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const id = req.body && req.body.id ? String(req.body.id) : null;
        if (req.body.statsOnly !== undefined && typeof req.body.statsOnly !== 'boolean') return res.status(400).json({ error: '적용 방식이 올바르지 않습니다.' });
        const error = rpgenius.equipTitle(user, id, req.body.statsOnly === true);
        if (error) return res.status(400).json({ error });
        const saved = await user.save();
        if (saved?.success === false) return res.status(503).json({ error: '칭호 저장에 실패했습니다. 다시 시도해주세요.' });
        res.json({ ok: true, equipped: user.equippedTitle || null, statTitle: user.statTitle || null, statsTitle: rpgenius.getTitleStatsDef(user)?.id || null, title: buildTitleDisplay(user) });
    } catch (e) {
        console.error('title equip error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.get('/api/patchnotes', requireUser, async (req, res) => {
    try {
        const notes = await getPatchnoteList();
        const users = await rpgenius.getAllRPGUsers();
        res.json({ items: serializePatchnotes(notes, users), admin: !!req.session.admin });
    } catch (e) {
        console.error('patchnote list error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/patchnotes', requireAdmin, async (req, res) => {
    try {
        const title = String((req.body && req.body.title) || '').trim();
        const textbody = String((req.body && req.body.textbody) || '').trim();
        const inputDate = String((req.body && req.body.date) || '').trim();
        if (!title) return res.status(400).json({ error: '제목을 입력해주세요.' });
        if (!textbody) return res.status(400).json({ error: '본문을 입력해주세요.' });
        const notes = await getPatchnoteList();
        const now = new Date().toISOString();
        notes.unshift({
            id: createPatchnoteId(),
            title,
            date: inputDate || now,
            textbody,
            replies: [],
            createdAt: now,
            updatedAt: now
        });
        await savePatchnoteList(notes);
        const users = await rpgenius.getAllRPGUsers();
        res.json({ ok: true, items: serializePatchnotes(notes, users) });
    } catch (e) {
        console.error('patchnote create error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/patchnotes/:id/replies', requireUser, async (req, res) => {
    try {
        const noteId = String(req.params.id || '').trim();
        const parentId = String((req.body && req.body.parentId) || '').trim();
        const textbody = String((req.body && req.body.textbody) || '').trim();
        if (!textbody) return res.status(400).json({ error: '댓글 내용을 입력해주세요.' });
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const notes = await getPatchnoteList();
        const note = notes.find(item => item && item.id == noteId);
        if (!note) return res.status(404).json({ error: '패치노트를 찾을 수 없습니다.' });
        if (!Array.isArray(note.replies)) note.replies = [];
        const reply = {
            id: createPatchnoteId(),
            userId: String(user.id),
            textbody,
            date: new Date().toISOString(),
            replies: []
        };
        if (parentId) {
            const parent = findPatchnoteReply(note.replies, parentId);
            if (!parent) return res.status(404).json({ error: '상위 댓글을 찾을 수 없습니다.' });
            if (!Array.isArray(parent.replies)) parent.replies = [];
            parent.replies.push(reply);
        } else {
            note.replies.push(reply);
        }
        note.updatedAt = new Date().toISOString();
        await savePatchnoteList(notes);
        const users = await rpgenius.getAllRPGUsers();
        res.json({ ok: true, items: serializePatchnotes(notes, users) });
    } catch (e) {
        console.error('patchnote reply error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.get('/api/inventory/:kind', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const kind = String(req.params.kind || '');
        if (kind == 'items') return res.json({ items: buildInventoryItems(user) });
        if (kind == 'cards') return res.json({ cards: buildInventoryCards(user), capacity: rpgenius.getCardInventoryState(user) });
        if (kind == 'equipment') return res.json({ equipment: buildInventoryEquipment(user) });
        if (kind == 'pet') return res.json({ pet: buildInventoryPets(user) });
        return res.status(400).json({ error: '알 수 없는 인벤토리 종류입니다.' });
    } catch (e) {
        console.error('inventory error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.get('/api/inventory/items/:id/detail', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const itemId = Number(req.params.id);
        const items = rpgenius.getDataCache('Item', []);
        if (!Number.isInteger(itemId) || itemId < 0 || !items[itemId]) {
            return res.status(404).json({ error: '아이템 정보를 찾을 수 없습니다.' });
        }
        res.json({ detail: buildInventoryItemDetail(itemId, items[itemId], user) });
    } catch (error) {
        console.error('inventory item detail error:', error);
        res.status(500).json({ error: '아이템 정보를 불러오는 중 오류가 발생했습니다.' });
    }
});

const gameInventories = { items: buildInventoryItems, cards: buildInventoryCards, equipment: buildInventoryEquipment, pet: buildInventoryPets };
const gamePresentation = createGamePresentation({ inventories: gameInventories, card: serializeCard, itemAssets: getItemDisplayAssets, rpg: rpgenius });
registerGameActionRoutes(server, {
    inventories: gameInventories, presentation: gamePresentation,
    rpg: rpgenius, requireUser, serializeItemUse, canUsePartyQuest: partyquest.canOpenPartyQuest,
    getPartyBlock: user => {
        const room = partyquest.getMyRoomSnapshot(user.name);
        return room && room.state === 'inProgress' ? '레이드를 마친 뒤 이용해주세요.' : null;
    },
    buildProfile: buildUserProfile, buildCards: buildCombineCards, buildFishingCards, itemAssets: getItemDisplayAssets,
    getStarterCards: user => readJson(CHARACTER_CARDS_PATH, []).map((card, id) => card ? serializeCard({ id, star: 0, type: '일반' }, user) : null).filter(Boolean)
});

const inventoryCraftLocks = new Set();
server.post('/api/inventory/craft', requireUser, async (req, res) => {
    const lockKey = String(req.session.name || '');
    if (inventoryCraftLocks.has(lockKey)) return res.status(409).json({ error: '이전 제작 요청을 처리하고 있습니다.' });
    inventoryCraftLocks.add(lockKey);
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const name = String(req.body && req.body.name || '').trim();
        const times = Number(req.body && req.body.times);
        if (!name) return res.status(400).json({ error: '제작 레시피를 확인해주세요.' });
        if (!Number.isSafeInteger(times) || times < 1) return res.status(400).json({ error: '제작 횟수는 1 이상의 정수로 입력해주세요.' });
        const status = rpgenius.getCraftRecipeStatus(user, name, 1);
        if (!status) return res.status(404).json({ error: '존재하지 않는 제작 레시피입니다.' });
        if (times > status.maxCraftable) return res.status(400).json({ error: '재료가 부족합니다. 현재 최대 ' + comma(status.maxCraftable) + '회 제작할 수 있습니다.' });
        const before = gamePresentation.snapshot(user);
        const message = rpgenius.craftRecipeByName(user, name, times);
        if (String(message).startsWith('❌')) return res.status(400).json({ error: String(message).replace(/^❌\s*/, '') });
        await user.save();
        res.json({ ok: true, action: 'craft', changes: gamePresentation.changes(before, user) });
    } catch (error) {
        console.error('inventory craft error:', error);
        res.status(500).json({ error: '제작 중 오류가 발생했습니다.' });
    } finally {
        inventoryCraftLocks.delete(lockKey);
    }
});

function serializeItemUse(handler) {
    return async (req, res) => {
        const key = req.session.name;
        if (shopPurchaseLocks.has(key)) return res.status(409).json({ error: '아이템 또는 구매를 처리 중입니다. 잠시 후 다시 시도해주세요.' });
        shopPurchaseLocks.add(key);
        try { await handler(req, res); }
        finally { shopPurchaseLocks.delete(key); }
    };
}

server.post('/api/inventory/items/:id/choose', requireUser, serializeItemUse(async (req, res) => {
    try {
        const itemId = Number(req.params.id), choiceId = req.body?.itemId, version = req.body?.version;
        const item = rpgenius.getDataCache('Item', [])[itemId];
        if (!Number.isInteger(itemId) || !buildItemChoiceOptions(item)) return res.status(400).json({ error: '선택해서 개봉할 수 없는 아이템입니다.' });
        if (!Number.isSafeInteger(version) || version < 0 || !Number.isInteger(choiceId)) return res.status(400).json({ error: '선택 정보를 확인해주세요.' });
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const avatar = item.use === '아바타선택', cardChoice = item.use === '카드선택';
        const stateKey = cardChoice ? 'cardChoiceState' : avatar ? 'avatarChoiceState' : 'itemChoiceState';
        const previous = user[stateKey]?.[itemId] || { version: 0 };
        const replay = version === previous.version - 1 && choiceId === previous.reward?.itemId;
        if (version !== previous.version && !replay) return res.status(409).json({ error: '이미 다른 선택이 처리되었습니다. 남은 주머니를 다시 확인해주세요.' });
        let reward = previous.reward;
        if (!replay) {
            reward = buildItemChoiceOptions(item).find(option => option.itemId === choiceId);
            if (!reward || (!avatar && !cardChoice && choiceId === itemId) || !Number.isSafeInteger(reward.count) || reward.count < 1) return res.status(400).json({ error: '선택할 수 없는 아이템입니다.' });
            if (rpgenius.getInventoryItemCount(user, itemId) < 1) return res.status(400).json({ error: '남은 아이템이 없습니다.' });
            if (cardChoice) {
                if (rpgenius.getRemainingCardInventorySpace(user) < 1) return res.status(400).json({ error: '캐릭터 카드 인벤토리 공간이 부족합니다.' });
                rpgenius.grantPackReward(user, item.choices[choiceId], {});
            } else if (avatar) {
                if (!rpgenius.unlockAvatar(user, reward.fashion, 0)) return res.status(409).json({ error: '아바타를 확인해주세요.' });
            } else {
                const granted = rpgenius.grantItemReward(user, choiceId, reward.count, undefined, { requireCardSpace: true });
                if (granted.error) return res.status(400).json({ error: granted.error });
                reward = { ...reward, ...granted };
            }
            rpgenius.removeInventoryItem(user, itemId, 1);
            (user[stateKey] ||= {})[itemId] = { version: previous.version + 1, reward };
        }
        // 소모·보상·개봉 번호를 함께 저장한다. 응답 유실 후 같은 번호로 재시도해도 중복 소모하지 않는다.
        if (avatar || cardChoice) {
            if (!replay) await rpgenius.commitProtectedUserChange(user, cardChoice ? ['inventory', stateKey] : ['inventory', 'avatars', stateKey]);
            return res.json({ ok: true, reward, version: user[stateKey][itemId].version, remainingCount: rpgenius.getInventoryItemCount(user, itemId) });
        }
        const saved = await user.save();
        if (!saved?.success) return res.status(503).json({ error: '수령 결과 저장을 확인하지 못했습니다. 같은 선택으로 다시 시도해주세요.' });
        res.json({ ok: true, reward, version: user.itemChoiceState[itemId].version, remainingCount: rpgenius.getInventoryItemCount(user, itemId) });
    } catch (error) {
        console.error('item choice error:', error);
        res.status(500).json({ error: '수령 결과를 확인하지 못했습니다. 같은 선택으로 다시 시도해주세요.' });
    }
}));

server.post('/api/inventory/items/:id/use', requireUser, serializeItemUse(async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const itemId = Number(req.params.id);
        const items = rpgenius.getDataCache('Item', []);
        const item = items[itemId];
        if (!Number.isInteger(itemId) || !item) return res.status(404).json({ error: '아이템 정보를 찾을 수 없습니다.' });
        if (!isUsableInventoryItem(item)) return res.status(400).json({ error: '사용할 수 없는 아이템입니다.' });
        if (item.name === '봉인된 자물쇠') return res.status(400).json({ error: '봉인된 자물쇠는 전용 개봉 화면을 이용해주세요.' });
        if (user.pendingAction) {
            const pending = user.pendingAction.webItemUse ? decorateWebItemUsePending(rpgenius.getWebItemUsePending(user), user) : null;
            return res.status(409).json({ error: '먼저 진행 중인 작업을 완료하거나 취소해주세요.', pending });
        }
        const count = Number(req.body && req.body.count || 1);
        if (!Number.isInteger(count) || count < 1) return res.status(400).json({ error: '사용 수량을 확인해주세요.' });
        const before = gamePresentation.snapshot(user);
        const resultKind = getItemUseResultKind(item);
        const effectsBefore = resultKind === 'effect' || resultKind === 'bait' ? captureItemUseEffects(user) : null;
        const message = await rpgenius.useItem(user, item.name, count, { webItemUse: true });
        if (String(message).startsWith('❌')) return res.status(400).json({ error: String(message).replace(/^❌\s*/, '') });
        // 대상이 없어 아이템이 반환된 경우: 성공 화면 대신 사유를 알린다.
        const refunded = String(message).split('\n').find(line => line.startsWith('❌') && line.includes('반환'));
        if (refunded) return res.status(400).json({ error: refunded.replace(/^❌\s*/, '') });
        if (user.pendingAction && item.use !== '아티팩트옵션변경') {
            user.pendingAction.webItemUse = true;
            await user.save();
        }
        const pending = decorateWebItemUsePending(rpgenius.getWebItemUsePending(user), user);
        const result = !pending && effectsBefore ? { effects: buildItemUseEffectResult(effectsBefore, user) } : null;
        res.json({ ok: true, changes: gamePresentation.changes(before, user), result, pending, remainingCount: rpgenius.getInventoryItemCount(user, itemId) });
    } catch (error) {
        console.error('inventory item use error:', error);
        res.status(500).json({ error: '아이템 사용 중 오류가 발생했습니다.' });
    }
}));

server.post('/api/inventory/item-use/resolve', requireUser, serializeItemUse(async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        if (!user.pendingAction || user.pendingAction.webItemUse !== true) return res.status(400).json({ error: '진행 중인 아이템 사용이 없습니다.' });
        const before = gamePresentation.snapshot(user);
        const captured = captureItemUseTarget(user, req.body && req.body.choice);
        const artifactKey = user.pendingAction.type === '아티팩트옵션변경';
        const artifactKeyId = artifactKey ? user.pendingAction.itemId : null;
        const message = await rpgenius.resolveWebItemUsePending(user, req.body && req.body.choice, req.body && req.body.confirm === true);
        if (!artifactKey) {
            if (user.pendingAction) user.pendingAction.webItemUse = true;
            await user.save();
        }
        const pending = decorateWebItemUsePending(rpgenius.getWebItemUsePending(user), user);
        // 강화 실패(하락)는 오류가 아니라 사용 결과다.
        const upgradeFailed = captured && captured.action === '장비강화' && String(message).startsWith('❌ 강화 실패');
        if (String(message).startsWith('❌') && !upgradeFailed) return res.status(400).json({ error: String(message).replace(/^❌\s*/, ''), pending });
        const target = pending ? null : buildItemUseTargetResult(captured, user, upgradeFailed);
        res.json({ ok: true, changes: gamePresentation.changes(before, user), result: target ? { target } : null, pending,
            remainingCount: artifactKey ? rpgenius.getInventoryItemCount(user, artifactKeyId) : undefined });
    } catch (error) {
        console.error('inventory item resolve error:', error);
        res.status(500).json({ error: '아이템 적용 중 오류가 발생했습니다.' });
    }
}));

server.post('/api/inventory/item-use/cancel', requireUser, serializeItemUse(async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        if (!user.pendingAction || user.pendingAction.webItemUse !== true) return res.json({ ok: true, message: '취소할 아이템 사용이 없습니다.' });
        const artifactKey = user.pendingAction.type === '아티팩트옵션변경';
        const message = await rpgenius.cancelWebItemUsePending(user);
        if (!artifactKey) await user.save();
        if (String(message).startsWith('❌')) return res.status(400).json({ error: String(message).replace(/^❌\s*/, '') });
        res.json({ ok: true, message });
    } catch (error) {
        console.error('inventory item cancel error:', error);
        res.status(500).json({ error: '아이템 사용 취소 중 오류가 발생했습니다.' });
    }
}));

server.get('/api/inventory/:kind/:name', requireUser, async (req, res) => {
    try {
        const name = String(req.params.name || '').trim();
        if (!name) return res.status(400).json({ error: '닉네임이 비어있습니다.' });
        const user = await rpgenius.getRPGUserByName(name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const kind = String(req.params.kind || '');
        if (kind == 'items') return res.json({ items: buildInventoryItems(user) });
        if (kind == 'cards') return res.json({ cards: buildInventoryCards(user), capacity: rpgenius.getCardInventoryState(user) });
        if (kind == 'equipment') return res.json({ equipment: buildInventoryEquipment(user) });
        if (kind == 'pet') return res.json({ pet: buildInventoryPets(user) });
        return res.status(400).json({ error: '알 수 없는 인벤토리 종류입니다.' });
    } catch (e) {
        console.error('inventory-by-name error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

const EVENT_DICE_ITEM_NAME = '유생의 주사위';
registerYutRoutes(server, { rpgenius, requireUser, getItemDisplayAssets });
require('./winter_express').registerWinterExpress(server, { rpg: rpgenius, requireUser, getItemIconUrl, getEquipmentIconUrl });
newYear.register(server, { rpg: rpgenius, requireUser, serializeItemUse, getItemIconUrl, getCardImageUrl,
    sprite: getHFieldCharacterSprite, cards: () => readJson(CHARACTER_CARDS_PATH, []), assetsReady: assetStore.ready });
server.use('/api/point-mine', requireUser, (req, res) => res.status(410).json({ error: '포인트 광산 이벤트가 종료되었습니다.' }));
registerMidnightPost(server, { rpg: rpgenius, requireUser, serializeItemUse, getItemIconUrl, getItemImageUrl, getCardImageUrl });
registerPersonalDrawRoutes(server, { rpgenius, requireUser, getItemDisplayAssets, getPetIconUrl, serializeItemUse });
server.get('/api/pet/auto-potion', requireUser, async (req, res) => {
    const user = await rpgenius.getRPGUserByName(req.session.name);
    if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
    res.setHeader('Cache-Control', 'no-store');
    res.json(rpgenius.getAutoPotionState(user));
});
server.post('/api/pet/auto-potion', requireUser, serializeItemUse(async (req, res) => {
    const seed = await rpgenius.getRPGUserByName(req.session.name);
    if (!seed) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
    await rpgenius.enqueueFieldAction(seed, async () => {
        const user = await rpgenius.getRPGUserByName(seed.name);
        if (partyquest.getRoomOf(user.name)?.state === 'inProgress') return res.status(409).json({ error: '레이드가 끝난 뒤 설정해주세요.' });
        const error = rpgenius.setAutoPotionSettings(user, req.body);
        if (error) return res.status(400).json({ error });
        const saved = await user.save();
        if (!saved?.success) return res.status(503).json({ error: '설정을 저장하지 못했습니다. 다시 시도해주세요.' });
        res.json(rpgenius.getAutoPotionState(user));
    });
}));
// 배포 전에 열려 있던 낙원 화면의 이미지·음원 요청도 S3 동기화 경로로 연결한다.
server.get(/^\/static\/assets\/paradise\/(.+)$/, requireUser, (req, res) => {
    const file = req.params[0];
    if (!require('./scripts/paradise_assets.json').some(asset => asset.file === file)) return res.status(404).end();
    res.redirect(307, getGeneralFieldAssetUrl('낙원/' + file));
});
registerParadiseRoutes(server, { rpgenius, requireUser, getSession, serializeCard, getItemIconUrl, getEquipmentIconUrl, getCharacterSprite: getHFieldCharacterSprite,
    getCombatView: (user, view, stats) => ({ player: buildFieldPlayer(user, stats, view.player.card, view.player.combatPower), skills: getHFieldSkills(user, view.player.card, user.field?.name) }),
    getMonsterSprite: enemy => {
        if (enemy.portrait === 'gambler') return '/rpg-ui?file=%EB%82%99%EC%9B%90%2Fgambler.webp';
        if (enemy.kind === 'judge') return '/rpg-ui?file=%EB%82%99%EC%9B%90%2Fjudge-boss.webp';
        if (enemy.kind === 'rift') return '/rpg-ui?file=%EB%82%99%EC%9B%90%2Frift-boss.webp';
        if (enemy.kind === 'final') return '/rpg-ui?file=%EB%82%99%EC%9B%90%2Ffinal-warden.webp';
        const atlas = enemy.sourceField === '인트리그미션' ? { atlasUrl: getGeneralFieldAssetUrl('필드/몬스터/인트리그미션.png'), row: 0, rows: 1 } : getGeneralFieldAtlas(enemy.sourceIndex);
        return atlas ? { ...atlas, column: enemy.kind === 'normal' ? 0 : 1 } : null;
    }
});
registerChuseokRoutes(server, { rpgenius, requireUser });

// 유생의 주사위 이벤트 종료 시각(KST 2026-07-10 23:59). 이후 서버 차원에서 굴리기 차단.
const EVENT_DICE_END_TS = new Date('2026-07-10T23:59:00+09:00').getTime();
const EVENT_DICE_ENDED_MSG = '유생의 주사위 이벤트가 종료되었습니다.';
function isEventDiceEnded() { return Date.now() >= EVENT_DICE_END_TS; }
const EVENT_DICE_REWARDS = {
    3:  { name: '축복받은 장비 보호권', count: 1,  mult: 170 },
    4:  { name: '고급 장비 보호권',     count: 1,  mult: 60 },
    5:  { name: '고급 패션 적용권',     count: 1,  mult: 30 },
    6:  { name: '장비 보호권',          count: 1,  mult: 16 },
    7:  { name: '패션 적용권',          count: 1,  mult: 11 },
    8:  { name: '지니어스의 열쇠',      count: 10, mult: 8 },
    9:  { name: '딜러 지렁이',          count: 20, mult: 6 },
    10: { name: '화이트 쥬얼',          count: 1,  mult: 5 },
    11: { name: '화이트 쥬얼',          count: 1,  mult: 5 },
    12: { name: '익명 지렁이',          count: 20, mult: 6 },
    13: { name: '캐릭터 변환석',        count: 2,  mult: 8 },
    14: { name: '7성 카드팩',           count: 1,  mult: 11 },
    15: { name: '8성 보호 카드',        displayName: '8성 보호 카드', count: 1, mult: 16 },
    16: { name: '8성 카드팩',           count: 1,  mult: 30 },
    17: { name: '9성 카드팩',           count: 1,  mult: 60 },
    18: { name: '제타 카드팩',          count: 1,  mult: 170 }
};
const EVENT_DICE_COMBO_COUNTS = { 3: 1, 4: 3, 5: 6, 6: 10, 7: 15, 8: 21, 9: 25, 10: 27, 11: 27, 12: 25, 13: 21, 14: 15, 15: 10, 16: 6, 17: 3, 18: 1 };
const EVENT_DICE_LOG_LIMIT = 800; // 단일 항목 저장 — 5000건이면 400KB 한도를 초과하므로 축소
const EVENT_DICE_EDGE_SUMS = [3, 18];
const EVENT_DICE_EDGE_FLOOR = 0.000463;

function getEventDiceCeilLimit(sum) {
    const reward = EVENT_DICE_REWARDS[sum];
    const baseMult = Number(EVENT_DICE_REWARDS[3].mult || 1);
    return Math.max(1, Math.round(600 * Number(reward && reward.mult || 1) / baseMult));
}

function findItemIdByName(name) {
    const items = rpgenius.getDataCache('Item', []);
    const cachedId = items.findIndex(item => item && item.name == name);
    if (cachedId >= 0) return cachedId;
    const localItems = readJson(path.join(__dirname, 'DB', 'RPGenius', 'Item.json'), []);
    return localItems.findIndex(item => item && item.name == name);
}

function buildEventDiceRewardDisplay(sum) {
    const reward = EVENT_DICE_REWARDS[sum];
    if (!reward) return null;
    const items = rpgenius.getDataCache('Item', []);
    const itemId = findItemIdByName(reward.name);
    const data = itemId >= 0 ? items[itemId] : null;
    const assets = getItemDisplayAssets(data || { name: reward.name, type: '이벤트' });
    return {
        sum: Number(sum),
        name: reward.displayName || reward.name,
        grantName: reward.name,
        count: Number(reward.count || 1),
        mult: Number(reward.mult || 1),
        iconUrl: assets.iconUrl,
        frameUrl: assets.frameUrl
    };
}

function buildEventDiceRewardsDisplay() {
    const out = {};
    Object.keys(EVENT_DICE_REWARDS).forEach(sum => { out[sum] = buildEventDiceRewardDisplay(sum); });
    return out;
}

function weightedEventDiceSum(prediction) {
    const picked = Number(prediction);
    const sums = Object.keys(EVENT_DICE_COMBO_COUNTS).map(Number);
    const base = {};
    sums.forEach(sum => { base[sum] = EVENT_DICE_COMBO_COUNTS[sum] / 216; });
    const adjusted = Object.assign({}, base);
    const redistribute = (amount, excluded) => {
        if (amount <= 0) return;
        const targets = sums.filter(sum => !excluded.includes(sum));
        const restTotal = targets.reduce((acc, sum) => acc + base[sum], 0);
        targets.forEach(sum => { adjusted[sum] += amount * (base[sum] / restTotal); });
    };
    EVENT_DICE_EDGE_SUMS.forEach(sum => {
        const removed = Math.max(0, adjusted[sum] - EVENT_DICE_EDGE_FLOOR);
        adjusted[sum] = EVENT_DICE_EDGE_FLOOR;
        redistribute(removed, EVENT_DICE_EDGE_SUMS);
    });
    if (Number.isInteger(picked) && adjusted[picked] != null) {
        const floor = EVENT_DICE_EDGE_SUMS.includes(picked) ? EVENT_DICE_EDGE_FLOOR : 0;
        const removed = Math.min(0.01, Math.max(0, adjusted[picked] - floor));
        adjusted[picked] = Math.max(0, adjusted[picked] - removed);
        redistribute(removed, EVENT_DICE_EDGE_SUMS.concat([picked]));
    }
    const roll = Math.random();
    let acc = 0;
    for (const sum of sums) {
        acc += adjusted[sum];
        if (roll <= acc) return sum;
    }
    return 18;
}

async function getEventDiceCeilData() {
    let data = rpgenius.getDataCache('Ceil', null);
    if (!data) {
        await rpgenius.loadRpgeniusDataEntry('Ceil').catch(() => null);
        data = rpgenius.getDataCache('Ceil', null);
    }
    if (!data || typeof data != 'object') data = {};
    if (!data.EventDice || typeof data.EventDice != 'object') data.EventDice = {};
    Object.keys(EVENT_DICE_REWARDS).forEach(sum => {
        const key = String(sum);
        const value = Number(data.EventDice[key] || 0);
        data.EventDice[key] = Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
    });
    return data;
}

function randomDiceForSum(sum) {
    const combos = [];
    for (let a = 1; a <= 6; a++) {
        for (let b = 1; b <= 6; b++) {
            for (let c = 1; c <= 6; c++) {
                if (a + b + c == sum) combos.push([a, b, c]);
            }
        }
    }
    return combos[Math.floor(Math.random() * combos.length)] || [1, 1, 1];
}

function randomEventDiceLightningSum() {
    return 3 + Math.floor(Math.random() * 16);
}

async function appendEventDiceLog(record) {
    try {
        let data = rpgenius.getDataCache('Logs', null);
        if (!data) {
            await rpgenius.loadRpgeniusDataEntry('Logs');
            data = rpgenius.getDataCache('Logs', null);
        }
        if (!data || typeof data != 'object') data = {};
        if (!Array.isArray(data.eventDice)) data.eventDice = [];
        data.eventDice.unshift(Object.assign({
            id: 'dice_' + Date.now().toString(36) + '_' + crypto.randomBytes(4).toString('hex')
        }, record));
        if (data.eventDice.length > EVENT_DICE_LOG_LIMIT) data.eventDice.length = EVENT_DICE_LOG_LIMIT;
        await rpgenius.saveRpgeniusDataEntry('Logs', data);
    } catch (e) {
        console.error('[event-dice-log] 기록 실패:', e);
    }
}

server.get('/api/event/dice', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const diceItemId = findItemIdByName(EVENT_DICE_ITEM_NAME);
        const diceItemCount = diceItemId >= 0 ? rpgenius.getInventoryItemCount(user, diceItemId) : 0;
        res.json({ ok: true, ended: isEventDiceEnded(), diceItemName: EVENT_DICE_ITEM_NAME, diceItemCount, rewards: buildEventDiceRewardsDisplay() });
    } catch (e) {
        console.error('event dice status error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/event/dice/roll', requireUser, async (req, res) => {
    try {
        if (isEventDiceEnded()) return res.status(400).json({ error: EVENT_DICE_ENDED_MSG });
        const prediction = Number(req.body && req.body.prediction);
        if (!Number.isInteger(prediction) || prediction < 3 || prediction > 18) return res.status(400).json({ error: '합 예측을 선택해주세요.' });
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });

        const diceItemId = findItemIdByName(EVENT_DICE_ITEM_NAME);
        if (diceItemId < 0) return res.status(500).json({ error: EVENT_DICE_ITEM_NAME + ' 아이템 데이터가 없습니다.' });
        if (rpgenius.getInventoryItemCount(user, diceItemId) < 1) return res.status(400).json({ error: EVENT_DICE_ITEM_NAME + '를 보유하고 있지 않습니다.' });

        const ceilData = await getEventDiceCeilData();
        const ceilKey = String(prediction);
        const ceilLimit = getEventDiceCeilLimit(prediction);
        let sum;
        if (Number(ceilData.EventDice[ceilKey] || 0) >= ceilLimit) {
            ceilData.EventDice[ceilKey] = 0;
            sum = prediction;
        } else {
            sum = weightedEventDiceSum(prediction);
        }
        const dice = randomDiceForSum(sum);
        const lightningSum = randomEventDiceLightningSum();
        const rewardDef = EVENT_DICE_REWARDS[sum];
        const rewardItemId = findItemIdByName(rewardDef.name);
        if (rewardItemId < 0) return res.status(500).json({ error: '보상 아이템 데이터가 없습니다: ' + rewardDef.name });
        const lightning = lightningSum == sum;
        const hit = prediction == sum;
        const rewardCount = Number(rewardDef.count || 1) * (lightning ? 2 : 1);
        if (!hit) {
            ceilData.EventDice[ceilKey] = Number(ceilData.EventDice[ceilKey] || 0) + 1;
        }

        rpgenius.removeInventoryItem(user, diceItemId, 1);
        if (hit) rpgenius.grantItemReward(user, rewardItemId, rewardCount);
        rpgenius.cleanupInventoryItems(user);
        await user.save();
        await rpgenius.saveRpgeniusDataEntry('Ceil', ceilData);
        const reward = buildEventDiceRewardDisplay(sum);
        reward.count = rewardCount;
        await appendEventDiceLog({
            nickname: user.name,
            userId: user.id,
            time: Date.now(),
            timeIso: new Date().toISOString(),
            diceConsumed: true,
            hit,
            prediction,
            sum,
            dice,
            receivedReward: hit ? {
                name: reward.name,
                grantName: reward.grantName,
                count: rewardCount,
                lightning
            } : null,
            lightningSum
        });

        res.json({
            ok: true,
            prediction,
            dice,
            sum,
            hit,
            lightningSum,
            lightning,
            reward,
            diceItemCount: rpgenius.getInventoryItemCount(user, diceItemId)
        });
    } catch (e) {
        console.error('event dice roll error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

// 아이템 이름+수량 → 표시용(아이콘 포함) 객체.
function buildRewardDisplay(name, count) {
    const items = rpgenius.getDataCache('Item', []);
    const id = findItemIdByName(name);
    const item = id >= 0 ? items[id] : null;
    return { name, count, iconUrl: item ? getItemIconUrl(item) : null, frameUrl: getAuctionFrameUrl('item') };
}

// 종료된 캡슐 화면을 열어 둔 사용자도 더 이상 코인을 소비할 수 없다.
server.get('/api/capsule100', requireUser, (req, res) => {
    res.status(410).json({ error: '100일 캡슐 이벤트가 종료되었습니다.' });
});
server.post('/api/capsule100/draw', requireUser, (req, res) => {
    res.status(410).json({ error: '100일 캡슐 이벤트가 종료되었습니다.' });
});

server.get('/api/combine/cards', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        res.json({ cards: buildCombineCards(user), meta: buildCombineMeta(user) });
    } catch (e) {
        console.error('combine cards error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

function buildAwakeningCombineView(user) {
    const cards = (user.inventory && user.inventory.card || []).flatMap((card, index) => {
        if (card.type !== '전직' || Number(card.star) < 4 || Number(card.star) > 11 || !rpgenius.hasJobClass(card.id)) return [];
        const serialized = serializeCard(card, user);
        return serialized ? [{ ...serialized, number: index + 1 }] : [];
    });
    const items = rpgenius.getDataCache('Item', []);
    return {
        cards,
        materials: rpgenius.getAwakeningMaterials(user).map(material => ({ ...material, iconUrl: material.itemId >= 0 ? getItemIconUrl(items[material.itemId]) : null })),
        revision: Number(user.awakeningCombineReceipt && user.awakeningCombineReceipt.revision || 0)
    };
}

server.get('/api/awakeningcombine/cards', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        res.json(buildAwakeningCombineView(user));
    } catch (e) {
        console.error('awakeningcombine cards error:', e);
        res.status(500).json({ error: '카드와 재료를 불러오지 못했습니다.' });
    }
});

server.post('/api/awakeningcombine', requireUser, async (req, res) => {
    try {
        const requestId = String(req.body && req.body.requestId || '');
        const revision = Number(req.body && req.body.revision);
        if (!/^[a-zA-Z0-9-]{16,80}$/.test(requestId) || !Number.isSafeInteger(revision) || revision < 0) return res.status(400).json({ error: '각성조합 화면을 다시 열어주세요.' });
        const seed = await rpgenius.getRPGUserByName(req.session.name);
        if (!seed) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const payload = await rpgenius.enqueueFieldAction(seed, async () => {
            const user = await rpgenius.getRPGUserByName(req.session.name);
            let receipt = user.awakeningCombineReceipt;
            if (!receipt || receipt.requestId !== requestId) {
                if (revision !== Number(receipt && receipt.revision || 0)) return { error: '이미 조합이 처리되었습니다. 화면을 새로고침해주세요.' };
                const result = rpgenius.runAwakeningCombine(user, req.body.numbers);
                if (result.error) return { error: result.error.replace(/^❌\s*/, '') };
                receipt = user.awakeningCombineReceipt = { ...result, requestId, revision: revision + 1 };
            }
            const saved = await user.save();
            if (!saved || !saved.success) return { error: '결과 저장을 확인하지 못했습니다. 다시 누르면 추가 소모 없이 저장을 재시도합니다.' };
            return { ok: true, message: receipt.message, resultCard: serializeCard(receipt.resultCard, user), ...buildAwakeningCombineView(user), profile: buildUserProfile(user) };
        });
        res.status(payload.error ? 400 : 200).json(payload);
    } catch (e) {
        console.error('awakeningcombine error:', e);
        res.status(500).json({ error: '조합 결과를 확인하지 못했습니다. 같은 선택으로 다시 시도해주세요.' });
    }
});

// 광폭조합: 같은 캐릭터, 같은 등급의 일반, 전직, 각성 카드 1장씩과 광폭의 결정 1개. 결정은 조각으로 제작한다(/api/inventory/craft).
function buildBerserkCombineView(user) {
    const context = { stats: rpgenius.calculateUserStats(user), slotEffects: rpgenius.calculateCardSlotEffects(user),
        characterCards: readJson(CHARACTER_CARDS_PATH, []), skills: readJson(path.join(__dirname, 'DB', 'RPGenius', 'Skills.json'), []) };
    const cards = (user.inventory && user.inventory.card || []).flatMap((card, index) => {
        const type = card.type || '일반', star = Number(card.star || 0);
        if (!['일반', '전직', '각성'].includes(type) || star > 11 || !rpgenius.berserk.definition({ id: card.id, star, type: '광폭' })) return [];
        const s = serializeCard(card, user, context);
        return s ? [{ number: index + 1, id: s.id, star, type, starText: s.starText, name: s.name, formatted: s.formatted, imageUrl: s.imageUrl }] : [];
    });
    const items = rpgenius.getDataCache('Item', []);
    const materials = rpgenius.getBerserkMaterials(user);
    const view = material => ({ name: material.name, count: material.count, iconUrl: getItemIconUrl(items[material.itemId] || { name: material.name, type: '재료' }) });
    const recipe = rpgenius.getCraftRecipeStatus(user, rpgenius.BERSERK_CRYSTAL_NAME, 1);
    const cost = recipe && recipe.materials.find(material => material.type === '아이템' && material.item_id === materials.fragment.itemId);
    return {
        cards,
        crystal: { ...view(materials.crystal), required: materials.crystal.required },
        fragment: { ...view(materials.fragment), perCrystal: cost ? Number(cost.need) : 100, craftable: recipe ? recipe.maxCraftable : 0, recipe: recipe ? recipe.name : null },
        revision: Number(user.berserkCombineReceipt && user.berserkCombineReceipt.revision || 0)
    };
}

server.get('/api/berserkcombine/cards', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        res.json(buildBerserkCombineView(user));
    } catch (e) {
        console.error('berserkcombine cards error:', e);
        res.status(500).json({ error: '카드와 재료를 불러오지 못했습니다.' });
    }
});

server.post('/api/berserkcombine', requireUser, async (req, res) => {
    try {
        const requestId = String(req.body && req.body.requestId || '');
        const revision = Number(req.body && req.body.revision);
        if (!/^[a-zA-Z0-9-]{16,80}$/.test(requestId) || !Number.isSafeInteger(revision) || revision < 0) return res.status(400).json({ error: '광폭조합 화면을 다시 열어주세요.' });
        const seed = await rpgenius.getRPGUserByName(req.session.name);
        if (!seed) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const payload = await rpgenius.enqueueFieldAction(seed, async () => {
            const user = await rpgenius.getRPGUserByName(req.session.name);
            let receipt = user.berserkCombineReceipt;
            if (!receipt || receipt.requestId !== requestId) {
                if (revision !== Number(receipt && receipt.revision || 0)) return { error: '이미 조합이 처리되었습니다. 화면을 새로고침해주세요.' };
                const result = rpgenius.runBerserkCombine(user, req.body.numbers);
                if (result.error) return { error: result.error.replace(/^❌\s*/, '') };
                receipt = user.berserkCombineReceipt = { ...result, requestId, revision: revision + 1 };
            }
            const saved = await user.save();
            if (!saved || !saved.success) return { error: '결과 저장을 확인하지 못했습니다. 다시 누르면 추가 소모 없이 저장을 재시도합니다.' };
            return { ok: true, message: receipt.message, resultCard: serializeCard(receipt.resultCard, user), ...buildBerserkCombineView(user), profile: buildUserProfile(user) };
        });
        res.status(payload.error ? 400 : 200).json(payload);
    } catch (e) {
        console.error('berserkcombine error:', e);
        res.status(500).json({ error: '조합 결과를 확인하지 못했습니다. 같은 선택으로 다시 시도해주세요.' });
    }
});

function buildOrbFusionItem(id, summaryOnly = false) {
    const item = rpgenius.getDataCache('Item', [])[id];
    const orb = rpgenius.getOrbData().find(entry => entry.name === item.name);
    const partLabels = { weapon: '무기', hat: '모자', armor: '갑옷', pants: '하의', shoes: '신발', accessory: '장신구', support: '보조 장비', artifact: '아티팩트' };
    const summary = orb ? ['부여 가능 부위: ' + (orb.parts || []).map(part => partLabels[part] || part).join(', '), ...rpgenius.formatOrbLines(orb).slice(1)].join('\n') : '';
    return { id, name: item.name, description: summaryOnly ? summary : item.desc || '', imageUrl: getItemIconUrl(item),
        series: orb?.series || ORB_DEX_CATEGORIES.find(group => group.orbs.includes(item.name))?.name || '' };
}

function buildOrbFusionView(user) {
    const items = rpgenius.getDataCache('Item', []);
    return { revision: Number(user.orbFusionReceipt?.revision || 0), poolSize: items.filter(item => item?.use === '보주').length,
        orbs: (user.inventory?.item || []).filter(entry => entry.count > 0 && items[entry.id]?.use === '보주')
            .map(entry => ({ ...buildOrbFusionItem(entry.id), count: entry.count, boundCount: rpgenius.getBoundItemCount(user, entry.id) })) };
}

server.get('/api/orb-fusion', requireUser, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        res.json(buildOrbFusionView(user));
    } catch (error) { console.error('orb fusion view:', error); res.status(500).json({ error: '보주를 불러오지 못했습니다.' }); }
});

server.post('/api/orb-fusion', requireUser, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const blocked = getEquipmentActionBlockedReason(user, '합성', '보주를');
        if (blocked && user.orbFusionReceipt?.requestId !== req.body?.requestId) return res.status(409).json({ error: blocked });
        const receipt = await rpgenius.fuseOrbs(user, req.body);
        res.json({ ok: true, result: buildOrbFusionItem(receipt.resultId, true), ...buildOrbFusionView(user) });
    } catch (error) {
        if (!error.status) console.error('orb fusion:', error);
        res.status(error.status || 500).json({ error: error.status ? error.message : '합성 결과를 확인하지 못했습니다. 같은 선택으로 다시 시도해주세요.' });
    }
});

server.get('/api/jobcombine/cards', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        res.json({ cards: buildJobCombineCards(user), gold: Number(user.gold || 0) });
    } catch (e) {
        console.error('jobcombine cards error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/jobcombine', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const numbers = Array.isArray(req.body && req.body.numbers) ? req.body.numbers.map(n => Number(n)) : [];
        const selection = rpgenius.getJobCombineSelection(user, numbers);
        if (selection.error) return res.status(400).json({ error: selection.error.replace(/^❌\s*/, '') });
        user.pendingAction = { type: '전직조합', numbers: selection.numbers };
        const message = rpgenius.runJobCombine(user);
        if (typeof message == 'string' && message.startsWith('❌')) {
            user.pendingAction = null;
            return res.status(400).json({ error: message.replace(/^❌\s*/, '') });
        }
        const cardsArr = user.inventory.card;
        const resultCard = serializeCard(cardsArr[cardsArr.length - 1], user);
        await user.save();
        res.json({ ok: true, message, resultCard, cards: buildJobCombineCards(user), gold: Number(user.gold || 0), profile: buildUserProfile(user) });
    } catch (e) {
        console.error('jobcombine error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

function buildLevelRewardStatus(user) {
    const claimed = new Set(user.claimedLevelRewards || []);
    return { characterId: user.id, available: LEVEL_REWARDS.filter(r => r.level <= user.level && !claimed.has(r.level)).map(r => r.level) };
}

function buildLevelRewardReceipt(receipt) {
    if (!receipt) return null;
    return { level: receipt.level, rewards: buildRewardSummaryDisplay(receipt.summary).filter(r => r.type !== 'discardedCard'),
        discardedCards: Number(receipt.summary.discardedCard?.count || 0) };
}

server.get('/api/levelrewards', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const items = rpgenius.getDataCache('Item', []);
        const userLevel = Number(user.level || 1);
        const claimed = new Set(Array.isArray(user.claimedLevelRewards) ? user.claimedLevelRewards : []);
        const garnetIconUrl = getItemImageUrl('화폐', '가넷.png');
        const list = LEVEL_REWARDS.map(r => ({
            level: r.level,
            claimed: claimed.has(r.level),
            unlocked: userLevel >= r.level,
            garnet: r.garnet || 0,
            garnetIconUrl,
            items: r.items.map(([name, count]) => {
                const itemData = items.find(it => it && it.name === name);
                const assets = itemData ? getItemDisplayAssets(itemData) : { iconUrl: null, frameUrl: null };
                return { name, count, iconUrl: assets.iconUrl, frameUrl: assets.frameUrl };
            }),
        }));
        res.json({ list, userLevel, status: buildLevelRewardStatus(user), receipt: buildLevelRewardReceipt(user.levelRewardReceipt) });
    } catch (e) {
        console.error('levelrewards error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/levelreward', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const level = Number(req.body && req.body.level);
        const reward = LEVEL_REWARDS.find(r => r.level === level);
        if (!reward) return res.status(400).json({ error: '존재하지 않는 보상입니다.' });
        const userLevel = Number(user.level || 1);
        if (userLevel < level) return res.status(400).json({ error: '레벨이 부족합니다.' });
        if (!Array.isArray(user.claimedLevelRewards)) user.claimedLevelRewards = [];
        if (user.claimedLevelRewards.includes(level)) {
            if (user.levelRewardReceipt?.level !== level) return res.status(400).json({ error: '이미 수령한 보상입니다.' });
            // A lost response can be retried without granting anything twice. Flush a pending save before acknowledging it.
            const saved = await user.save();
            if (!saved.success) throw new Error('레벨 보상 저장 실패');
            return res.json({ ok: true, profile: buildUserProfile(user), ...buildLevelRewardReceipt(user.levelRewardReceipt) });
        }
        const allItems = rpgenius.getDataCache('Item', []);
        const entries = reward.items.map(([name, count]) => ({ itemId: allItems.findIndex(it => it && it.name === name), count }));
        if (entries.some(entry => entry.itemId < 0)) return res.status(503).json({ error: '보상 정보를 확인할 수 없습니다. 잠시 후 다시 시도해주세요.' });
        const summary = {};
        for (const { itemId, count } of entries) {
            rpgenius.grantItemReward(user, itemId, count, summary);
        }
        if (reward.garnet) {
            user.garnet = Number(user.garnet || 0) + reward.garnet;
            summary.garnet = { label: '가넷', count: reward.garnet };
        }
        user.claimedLevelRewards.push(level);
        // Keep only the latest receipt, atomically with the inventory and claimed level.
        user.levelRewardReceipt = { level, summary };
        const saved = await user.save();
        if (!saved.success) throw new Error('레벨 보상 저장 실패');
        res.json({ ok: true, profile: buildUserProfile(user), ...buildLevelRewardReceipt(user.levelRewardReceipt) });
    } catch (e) {
        console.error('levelreward claim error:', e);
        res.status(500).json({ error: '보상 저장을 확인하지 못했습니다. 같은 보상을 다시 시도해주세요.' });
    }
});

// ===== 퀘스트 게시판 =====
function decorateQuestBoard(user) {
    const items = rpgenius.getDataCache('Item', []);
    const iconOf = itemId => {
        const data = Number.isInteger(itemId) && itemId >= 0 ? items[itemId] : null;
        return data ? getItemDisplayAssets(data).iconUrl : null;
    };
    // 이미지 라우트가 S3 복원을 기다리므로 게시판에서는 재화 경로를 바로 제공한다.
    const currencyIcons = Object.fromEntries(['골드', '가넷', '포인트'].map(name => [name,
        '/item-image?dir=' + encodeURIComponent('화폐') + '&file=' + encodeURIComponent(name + '.png')]));
    return rpgenius.buildQuestBoard(user).map(quest => Object.assign({}, quest, {
        objectives: quest.objectives.map(objective => Object.assign({}, objective, objective.itemId != null ? { iconUrl: iconOf(objective.itemId) } : {})),
        rewards: quest.rewards.map(reward => Object.assign({}, reward,
            reward.itemId != null ? { iconUrl: iconOf(reward.itemId) }
                : reward.card ? { iconUrl: getCardIconUrl(reward.card) }
                : currencyIcons[reward.type] ? { iconUrl: currencyIcons[reward.type] } : {}))
    }));
}

server.get('/api/quests', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        res.json({ list: decorateQuestBoard(user), userLevel: Number(user.level || 1) });
    } catch (e) {
        console.error('quests error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/quests/claim', requireUser, async (req, res) => {
    try {
        const seed = await rpgenius.getRPGUserByName(req.session.name);
        if (!seed) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const body = req.body || {};
        const payload = await rpgenius.enqueueFieldAction(seed, async () => {
            const user = await rpgenius.getRPGUserByName(req.session.name);
            const result = rpgenius.claimQuestReward(user, Number(body.id), { skip: !!body.skip, period: body.period, replay: true });
            if (result.error) return { status: 400, error: result.error };
            const saved = await user.save();
            if (!saved || !saved.success) return { status: 503, error: '보상 저장을 확인하지 못했습니다. 보상 받기를 다시 누르면 중복 지급 없이 저장을 재시도합니다.' };
            return Object.assign({}, result, {
                ...(result.rewardSummary ? { rewards: buildRewardSummaryDisplay(result.rewardSummary) } : {}),
                list: decorateQuestBoard(user)
            });
        });
        res.status(payload.status || 200).json(payload);
    } catch (e) {
        console.error('quest claim error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/quests/puzzle/answer', requireUser, async (req, res) => {
    try {
        const seed = await rpgenius.getRPGUserByName(req.session.name);
        if (!seed) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const body = req.body || {};
        const payload = await rpgenius.enqueueFieldAction(seed, async () => {
            const user = await rpgenius.getRPGUserByName(req.session.name);
            const result = rpgenius.submitWisdomAnswer(user, Number(body.id), body);
            if (result.error) return { status: 400, error: result.error };
            const saved = await user.save();
            if (!saved || !saved.success) return { status: 503, error: '답안 저장을 확인하지 못했습니다. 같은 답안으로 다시 제출해주세요.' };
            return Object.assign({}, result, { list: decorateQuestBoard(user) });
        });
        res.status(payload.status || 200).json(payload);
    } catch (e) {
        console.error('quest puzzle answer error:', e);
        res.status(500).json({ error: '답안을 처리하지 못했습니다. 다시 시도해주세요.' });
    }
});

// ===== [H]필드 =====
const hellFields = require('./hell_fields');
const H_FIELD_NAME = '부타게임[H]';
const H_FIELD_RECOVERY_TYPES = new Set(['체력회복', '마나회복', '체력회복%', '마나회복%']);
const FIELD_POTION_TYPES = new Set([...H_FIELD_RECOVERY_TYPES, '최종공격력비약']);

function getHFieldTicketInfo(user, cost) {
    const items = rpgenius.getDataCache('Item', []);
    const id = items.findIndex(item => item && item.name == '헬 초대장');
    const data = id >= 0 ? items[id] : null;
    const assets = data ? getItemDisplayAssets(data) : { iconUrl: null, frameUrl: null };
    return {
        name: '헬 초대장',
        count: id >= 0 ? rpgenius.getInventoryItemCount(user, id) : 0,
        cost,
        iconUrl: assets.iconUrl,
        frameUrl: assets.frameUrl
    };
}

function getHFieldRecoveryItems(user) {
    const items = rpgenius.getDataCache('Item', []);
    return buildInventoryItems(user).filter(entry => {
        const data = items[Number(entry.id)];
        return data && data.type == '소모품' && (data.use_func || []).some(func => func && FIELD_POTION_TYPES.has(func.type));
    }).map(entry => {
        const data = items[Number(entry.id)];
        const effects = (data.use_func || []).filter(func => func && FIELD_POTION_TYPES.has(func.type)).map(func => {
            if (func.type === '최종공격력비약') return '공격력 +' + Math.round(Number(func.amount || 0) * 100) + '% · ' + Number(func.duration || 0) + '초';
            const resource = String(func.type).startsWith('체력') ? 'HP' : 'MP';
            const amount = String(func.type).endsWith('%') ? Math.round(Number(func.amount || 0) * 100) + '%' : Number(func.amount || 0).toLocaleString('ko-KR');
            return resource + ' +' + amount;
        });
        return {
            id: Number(entry.id), name: entry.name, count: Number(entry.count || 0),
            effect: effects.join(' / '), iconUrl: entry.iconUrl, frameUrl: entry.frameUrl
        };
    });
}

function getHFieldSkills(user, mainCard, fieldName) {
    const classSkills = mainCard && ['전직', '각성', '광폭'].includes(mainCard.type) && mainCard.classInfo ? mainCard.classInfo.skills : [];
    const specterSkills = mainCard && mainCard.specter && mainCard.specter.skill ? [mainCard.specter.skill] : [];
    const entries = [].concat(mainCard && mainCard.skills || [], classSkills || [], specterSkills);
    for (const { skill } of rpgenius.getField181Skills(user)) entries.push({ name: skill.name, element: skill.element,
        mpCost: skill.mp_cost, resourceLabel: Number(user.main_card?.id) === ehyu.CARD_ID ? 'HP' : 'MP',
        cooltimeText: rpgenius.formatCooltime(skill.cooltime), descLines: [rpgenius.formatCurrentSkillDesc(skill, user.main_card?.star)],
        ...rpgenius.getParadiseBorrowedSkillView(user, rpgenius.calculateUserStats(user), skill.name) });
    const rage = rpgenius.berserk.definition(user.main_card);
    if (rage) {
        const bar = user.field && rpgenius.berserk.gauge(rpgenius.calculateUserStats(user), user.field, user.field.enteredAt, Date.now());
        entries.splice(Math.min(2, entries.length), 0, { name: rage.name, rage: bar, cooltimeText: rpgenius.formatCooltime(rage.cooltime), descLines: rage.desc.split('\n') });
    }
    const activeFieldName = fieldName || H_FIELD_NAME;
    const cooldowns = user.field && user.field.name == activeFieldName && user.field.skillCooldowns || {};
    const seen = new Set();
    return entries.filter(skill => {
        if (!skill || !skill.name || seen.has(skill.name)) return false;
        seen.add(skill.name);
        return true;
    }).map(skill => ({
        name: skill.name,
        element: skill.element || null,
        mpCost: skill.resourceLabel === 'HP' ? 0 : Number(skill.mpCost || 0),
        hpCost: skill.hpCost ?? (skill.resourceLabel === 'HP' ? skill.mpCost : undefined),
        resourceLabel: skill.resourceLabel || 'MP',
        cooltimeText: skill.cooltimeText || '',
        descLines: Array.isArray(skill.descLines) ? skill.descLines : [],
        ...(skill.rage ? { rage: skill.rage } : {}),
        cooldownEnd: Number(cooldowns[skill.name] || 0)
    }));
}

function getWebFieldActionEffects(user, action, skillName, skills) {
    const effects = rpgenius.drainFieldActionEffects(user.name);
    if (effects.effectElement === undefined) {
        const skill = action === 'skill' && skills?.find(entry => entry?.name === skillName);
        effects.effectElement = rpgenius.getAttackElement(user, skill);
    }
    return effects;
}

function getHFieldSpritePart(value) {
    return String(value || '').trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
}

// 전투 화면이 플레이어 곁에 띄워 둘 소환수. 유지 시간이 남은 것만 내려보낸다.
function getFieldSummonViews(user) {
    const field = user && user.field || {}, now = Date.now(), list = [];
    if (field.iktaeBot && Number(field.iktaeBot.hp || 0) > 0 && Number(field.iktaeBot.expired_at || 0) > now) list.push({ name: '익테봇', until: Number(field.iktaeBot.expired_at) });
    if (field.sunata && Number(field.sunata.expired_at || 0) > now) list.push({ name: '수나타', until: Number(field.sunata.expired_at) });
    return list;
}

function getHFieldCharacterSprite(mainCard) {
    const fallback = '필드/hfield-hunter.png';
    if (!mainCard || !mainCard.name) return '/rpg-ui?file=' + encodeURIComponent(fallback);
    const name = getHFieldSpritePart(mainCard.name);
    if (mainCard.skin === '[1차]유니크 ' + mainCard.name) return '/rpg-ui?file=' + encodeURIComponent('유니크아바타/전신/' + name + '.png');
    const cardType = mainCard.type == '전직' ? '전직' : '일반';
    const skin = getHFieldSpritePart(mainCard.skinKey || mainCard.skin);
    const candidates = [];
    if (mainCard.type === '각성') {
        if (skin) candidates.push([name, '각성', skin].join('__') + '.png');
        if (!skin) candidates.push(name + '__각성.png');
    }
    if (skin) {
        // 기존 파일명의 타입은 카드 타입과 무관하게 일반 → 전직 순서로 조회한다.
        candidates.push([name, '일반', skin].join('__') + '.png');
        candidates.push([name, '전직', skin].join('__') + '.png');
    }
    if (cardType == '전직') candidates.push(name + '__전직.png');
    if (mainCard.type !== '광폭') candidates.push(name + '.png');
    const spriteRoot = path.join(RPG_UI_PATH, '필드', '캐릭터');
    const sprite = candidates.find(file => fs.existsSync(path.join(spriteRoot, file)));
    if (!sprite && mainCard.type === '광폭') return '/static/assets/berserk/field/' + encodeURIComponent(name) + '.png';
    const selected = sprite ? path.join('필드', '캐릭터', sprite) : fallback;
    return '/rpg-ui?file=' + encodeURIComponent(selected.replace(/\\/g, '/'));
}

function buildFieldPlayer(user, stats, mainCard, combatPower) {
    const resources = require('./paradise').getResources(user), level = Number(user.level || 1);
    const maxHp = Number(stats.hp || 0), maxMp = Number(stats.mp || 0);
    const hp = typeof resources.hp == 'undefined' ? maxHp : Number(resources.hp || 0);
    return {
        name: user.name,
        level,
        hp,
        maxHp,
        mp: typeof resources.mp == 'undefined' ? maxMp : Number(resources.mp || 0),
        maxMp,
        atk: Number(stats.atk || 0),
        def: Number(stats.def || 0),
        combatPower: Number(combatPower ?? rpgenius.calculateCombatPower(user, stats).total),
        cardName: mainCard && mainCard.name || '',
        cardFormatted: mainCard && mainCard.formatted || '',
        cardStar: mainCard ? Number(mainCard.star || 0) : null,
        cardImageUrl: mainCard && mainCard.iconUrl || null,
        cardType: mainCard && mainCard.type || '일반',
        cardSkin: mainCard && mainCard.skin || '',
        spriteUrl: getHFieldCharacterSprite(mainCard),
        cocktailUntil: stats.cocktailUntil,
        ...randoCharacters.view(stats, user.field),
        ...rpgenius.getFieldShieldView(user, stats),
        basicUntil: Number(user.field?.basicUntil || 0),
        attackOrder: rpgenius.getEquipmentAttackOrderPreview(user),
        summons: getFieldSummonViews(user),
        ilionDeck: Number(user.main_card?.id) === ilionCards.CARD_ID ? ilionCards.views(user.field, Date.now()) : null,
        ilionDeckLimit: user.equipments?.weapon && rpgenius.getEquipmentData('weapon', user.equipments.weapon.id)?.name === '무한홀덤덱' ? 3 : 2
    };
}

function buildHFieldState(user) {
    const resources = require('./paradise').getResources(user);
    const fieldName = user.field?.name || null;
    const inField = Object.hasOwn(hellFields, fieldName);
    const dungeon = rpgenius.getEncounterDungeon(rpgenius.getHellDungeon(inField ? fieldName : H_FIELD_NAME), user.field);
    const stats = rpgenius.calculateUserStats(user);
    const maxHp = Number(stats.hp || 0);
    const slotEffects = rpgenius.calculateCardSlotEffects(user);
    const mainCard = serializeCard(user.main_card, user, { stats, slotEffects });
    const extraEquipmentChance = rpgenius.getHellExtraEquipmentChance(stats, slotEffects);
    const ticket = getHFieldTicketInfo(user, dungeon.ticketCost);
    const phase = inField ? (user.field.phase == 'pillar' ? 'pillar' : 'elite') : 'lobby';
    const bossMaxHp = Number(dungeon.elite && dungeon.elite.hp || 1);
    const targetMaxHp = phase == 'pillar' ? Number(rpgenius.HELL_PILLAR_MAX_HP) : bossMaxHp;
    const targetHp = phase == 'pillar'
        ? Number(user.field.pillarHp || targetMaxHp)
        : inField ? Number(user.field.elite && user.field.elite.hp || bossMaxHp) : bossMaxHp;
    const level = Number(user.level || 1);
    const hp = typeof resources.hp == 'undefined' ? maxHp : Number(resources.hp || 0);
    const fields = Object.entries(hellFields).map(([name, config]) => {
        const field = name === dungeon.name ? dungeon : rpgenius.getHellDungeon(name);
        const levelText = rpgenius.formatDungeonLevelRange(field);
        let lockReason = rpgenius.getDungeonConfigurationError(field);
        if (!lockReason) {
            if (fieldName && !inField) lockReason = fieldName + ' 필드에서 먼저 퇴장해주세요.';
            else if (level < field.requireLevel) lockReason = 'Lv.' + field.requireLevel + ' 이상부터 입장할 수 있습니다.';
            else if (level > field.maxLevel) lockReason = 'Lv.' + field.maxLevel + ' 이하만 입장할 수 있습니다.';
            else if (hp <= 1) lockReason = '체력이 1 이하일 때는 입장할 수 없습니다.';
            else if (ticket.count < config.cost) lockReason = '헬 초대장 ' + config.cost + '장이 필요합니다.';
        }
        return {
            name, requireLevel: field.requireLevel, maxLevel: field.maxLevel, levelText,
            ticketCost: config.cost, locked: !!lockReason, lockReason, canEnter: !fieldName && !lockReason,
            backgroundUrl: getGeneralFieldAssetUrl('필드/' + config.background),
            bgmUrl: config.bgm ? getGeneralFieldAssetUrl('sfx/' + config.bgm) : null,
            pillarUrl: config.pillarImage ? getGeneralFieldAssetUrl('필드/' + config.pillarImage) : null,
            ...getFieldEncounterMediaUrls(field),
            monster: { eliteName: field.elite.name, eliteUrl: getGeneralFieldAssetUrl('필드/' + field.eliteImage) },
            guaranteed: config.guaranteed, extra: config.extra, extraEquipmentChance, rareElite: config.rareElite
        };
    });
    const selected = fields.find(field => field.name === dungeon.name);
    return {
        serverNow: Date.now(),
        inField,
        fieldName,
        blockedField: fieldName && !inField ? fieldName : null,
        phase,
        canEnter: selected.canEnter,
        entryError: selected.lockReason,
        fields,
        activeField: inField ? selected : null,
        requirements: { minLevel: dungeon.requireLevel, maxLevel: dungeon.maxLevel ?? null },
        ticket,
        player: buildFieldPlayer(user, stats, mainCard),
        target: {
            name: phase == 'pillar' ? dungeon.elite.name + '의 기둥' : dungeon.elite.name,
            element: phase == 'pillar' ? null : dungeon.elite && dungeon.elite.element || null,
            hp: Math.max(0, targetHp),
            maxHp: targetMaxHp,
            atk: phase == 'pillar' ? 0 : Number(dungeon.elite && dungeon.elite.atk || 0),
            def: phase == 'pillar' ? 0 : Number(dungeon.elite && dungeon.elite.def || 0),
            pillars: phase == 'pillar' ? [targetHp >= 2, targetHp >= 1] : []
        },
        nextActionAt: inField ? Number(user.field.nextActionAt || 0) : 0,
        charge: inField ? Number(user.field.sivalonCharge || 0) : 0,
        skills: getHFieldSkills(user, mainCard, fieldName),
        consumables: inField ? getHFieldRecoveryItems(user) : []
    };
}

function captureHFieldAction(user) {
    const inField = Object.hasOwn(hellFields, user.field?.name);
    const phase = inField && user.field.phase == 'pillar' ? 'pillar' : 'elite';
    const itemCounts = new Map((user.inventory && Array.isArray(user.inventory.item) ? user.inventory.item : []).map(item => [Number(item.id), Number(item.count || 0)]));
    return {
        inField,
        phase,
        playerHp: Number(user.hp || 0),
        targetHp: !inField ? 0 : phase == 'pillar'
            ? Number(user.field.pillarHp || 0)
            : Number(user.field.elite && user.field.elite.hp || 0),
        itemCounts,
        cardCount: (user.inventory && user.inventory.card || []).length,
        equipmentCount: user.inventory && Array.isArray(user.inventory.equipment) ? user.inventory.equipment.length : 0
    };
}

function getHFieldRewards(user, before) {
    const rewards = [];
    buildInventoryItems(user).forEach(item => {
        const gained = Number(item.count || 0) - Number(before.itemCounts.get(Number(item.id)) || 0);
        if (gained > 0) rewards.push({ kind: 'item', name: item.name, count: gained, iconUrl: item.iconUrl, frameUrl: item.frameUrl, rarity: null });
    });
    buildInventoryEquipment(user)
        .filter(item => item.source == 'inventory' && Number(item.index) >= Number(before.equipmentCount || 0))
        .forEach(item => rewards.push({
            kind: 'equipment', name: item.name, count: 1, rarity: item.rarity,
            iconUrl: item.iconUrl, frameUrl: item.frameUrl, typeLabel: item.typeLabel
        }));
    (user.inventory && user.inventory.card || []).slice(before.cardCount || 0).forEach(card => {
        rewards.push({ kind: 'card', card: { ...card }, name: rpgenius.formatUserCard(card), count: 1, iconUrl: getCardIconUrl(card), frameUrl: null });
    });
    return rewards;
}

const combatAmounts = require('./public/combat-amounts');
function parseFieldOutgoingHits(message) { return combatAmounts.hits(message); }
function parseFieldIncomingHits(message) { return combatAmounts.hits(message, true); }

function mapFieldTickReward(reward) {
    const mapped = Object.assign({}, reward || {});
    if (mapped.kind == 'card') return Object.assign(mapped, { iconUrl: getCardIconUrl(mapped.card), frameUrl: null });
    if (mapped.kind == 'equipment') {
        const data = mapped.equipment && rpgenius.getEquipmentData(mapped.equipment.type, mapped.equipment.id);
        return data ? Object.assign(mapped, { iconUrl: getEquipmentIconUrl(data), frameUrl: getAuctionFrameUrl('equipment', data.rarity) }) : mapped;
    }
    if (mapped.kind != 'item') return mapped;
    const items = rpgenius.getDataCache('Item', []);
    const item = Number.isInteger(Number(mapped.itemId)) ? items[Number(mapped.itemId)] : items.find(entry => entry && entry.name == mapped.name);
    if (!item) return mapped;
    const assets = getItemDisplayAssets(item);
    mapped.name = item.name;
    mapped.iconUrl = assets.iconUrl;
    mapped.frameUrl = assets.frameUrl;
    return mapped;
}

function mapDispatchReward(reward) {
    // 기존 귀환 기록은 텍스트만 저장되어 있으므로 읽을 때 현재 아이콘을 연결한다.
    if (typeof reward === 'string') {
        const equipment = reward.match(/^<(.+)> (.+)$/), item = reward.match(/^(.+) [x×]([\d,]+)$/);
        if (equipment) {
            const rarity = equipment[1].replace(/ \d+단계$/, '');
            for (const [type, entries] of Object.entries(rpgenius.getDataCache('Equipment', {}))) {
                if (!Array.isArray(entries)) continue;
                const id = entries.findIndex(data => data?.name === equipment[2] && data.rarity === rarity);
                if (id >= 0) return mapFieldTickReward({ kind: 'equipment', equipment: { type, id }, name: equipment[2], rarity: equipment[1], count: 1 });
            }
        }
        reward = item ? { kind: 'item', name: item[1], count: Number(item[2].replace(/,/g, '')) } : { kind: 'text', name: reward };
    }
    if (reward.kind === 'currency') return { ...reward, iconUrl: getItemImageUrl('화폐', reward.name + '.png') };
    return mapFieldTickReward(reward);
}

function mapFieldTickEvent(event) {
    const damage = Math.max(0, Number(event && event.damage || 0));
    const killedCount = Math.max(0, Number(event && event.killedCount || 0));
    const source = String(event && event.source || '지속 피해');
    const fireEffect = /화상|겁화|장송곡/.test(source);
    const ilionDraw = source == '무한홀덤덱';
    const hits = event?.hits?.map(hit => ({ ...hit, label: hit.label || source })) ?? (damage > 0 ? [{ damage, critical: false, destiny: false, label: source }] : []);
    return combatEffects.annotateEvent(Object.assign({}, event, {
        action: ilionDraw ? 'skill' : 'tick',
        dot: /화상|겁화|유서새김|카스 살포|지속 피해/.test(source) && !/폭발/.test(source),
        skillName: ilionDraw ? '헤즈업' : undefined,
        triggeredEffectIds: ilionDraw ? ['equipment:무한홀덤덱'] : undefined,
        effectTarget: ilionDraw ? (damage > 0 ? 'both' : 'actor') : undefined,
        effectKind: fireEffect ? 'burn' : /익테봇|수나타/.test(source) ? 'summon' : /그림자|심판|천공/.test(source) ? 'equipment' : 'skill',
        effectElement: event?.effectElement ?? (fireEffect ? '화' : /그림자/.test(source) ? '암' : /심판|천공/.test(source) ? '명' : null),
        damage,
        killedCount,
        hits, criticalCount: hits.filter(hit => hit.critical).length,
        rewards: Array.isArray(event && event.rewards) ? event.rewards.map(mapFieldTickReward) : []
    }));
}

function drainWebFieldTickEvents(userName, state, includeKills, dailyMode = false) {
    if (state && !state.inField && state.blockedField) return [];
    const buffered = rpgenius.drainFieldTickEvents(userName);
    if (!state || !state.inField && !dailyMode) return [];
    return buffered
        .filter(event => event && event.fieldName == (state.fieldName || state.daily && state.daily.dungeonName) && (Number(event.damage || 0) > 0 || (includeKills && Number(event.killedCount || 0) > 0) || event.phaseChanged || event.cleared || event.defeated || event.source == '무한홀덤덱'))
        .map(mapFieldTickEvent);
}

function buildHFieldActionResult(user, before, message, action, skillName) {
    const state = buildHFieldState(user);
    const rewards = getHFieldRewards(user, before);
    const sameTarget = state.inField && state.phase == before.phase;
    const targetAfter = sameTarget ? Number(state.target.hp || 0) : 0;
    const hits = parseFieldOutgoingHits(message);
    const receivedHits = parseFieldIncomingHits(message);
    const criticalCount = hits.filter(hit => hit.critical).length;
    return {
        ok: !String(message).startsWith('❌'),
        message: String(message),
        state,
        event: combatEffects.annotateEvent({
            action,
            skillName: skillName || null,
            berserkCutscene: action === 'skill' && !String(message).startsWith('❌') ? rpgenius.berserk.scene(user.main_card, skillName, user.field) : null,
            uniqueCutscene: action === 'skill' && !String(message).startsWith('❌') ? rpgenius.getUniqueAvatarCutscene(user, skillName) : null,
            ...getWebFieldActionEffects(user, action, skillName, state.skills),
            receivedEffectElement: state.target && state.target.element || null,
            hits,
            receivedHits,
            damage: Math.max(0, Number(before.targetHp || 0) - targetAfter),
            received: Math.max(0, Number(before.playerHp || 0) - Number(state.player.hp || 0)),
            criticalCount,
            phaseChanged: before.inField && state.inField && before.phase != state.phase,
            pillarDestroyed: before.phase == 'pillar' && Number(before.targetHp || 0) > targetAfter
                ? Math.max(0, 2 - Number(before.targetHp || 0)) : null,
            cleared: before.inField && !state.inField && /자동으로 퇴장했습니다/.test(String(message)) && rewards.length > 0,
            defeated: before.inField && !state.inField && /보상을 획득하지 못하고.*퇴장했습니다/.test(String(message)),
            rewards
        })
    };
}

async function runHFieldMutation(req, res, mutate) {
    try {
        const seed = await rpgenius.getRPGUserByName(req.session.name);
        if (!seed) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const payload = await rpgenius.enqueueFieldAction(seed, async () => {
            const user = await rpgenius.getRPGUserByName(req.session.name);
            if (!user) throw new Error('유저를 찾을 수 없습니다.');
            return mutate(user);
        });
        res.json(payload);
    } catch (e) {
        console.error('h-field action error:', e);
        res.status(500).json({ error: e && e.message == '유저를 찾을 수 없습니다.' ? e.message : '서버 오류' });
    }
}

server.get('/api/hfield', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const state = buildHFieldState(user);
        // 소환수(익테봇/수나타)·지속 피해(유서새김/장비 효과) 틱은 채널 없이 백그라운드로 실행되므로, 폴링 시 최근 틱을 함께 내려 데미지 표시/로그에 쓴다
        state.events = drainWebFieldTickEvents(user.name, state, false);
        res.json(state);
    } catch (e) {
        console.error('h-field status error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.get('/api/equipment-synthesis', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        res.json({ equipment: buildEquipmentSynthesisItems(user) });
    } catch (e) {
        console.error('equipment synthesis list error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/equipment-synthesis', requireUser, async (req, res) => {
    try {
        const numbers = Array.isArray(req.body && req.body.numbers) ? req.body.numbers.map(Number) : [];
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const blockedReason = getEquipmentActionBlockedReason(user, '합성');
        if (blockedReason) return res.status(400).json({ error: blockedReason });
        if (user.pendingAction) return res.status(409).json({ error: '먼저 진행 중인 작업을 완료하거나 취소해주세요.' });
        const selection = rpgenius.getEquipmentSynthesisSelection(user, numbers);
        if (selection.error) return res.status(400).json({ error: selection.error.replace(/^❌\s*/, '') });
        user.pendingAction = { type: '장비합성', numbers: selection.numbers };
        const message = rpgenius.runEquipmentSynthesis(user);
        if (String(message || '').startsWith('❌')) return res.status(400).json({ error: String(message).replace(/^❌\s*/, '') });
        await user.save();
        const equipment = buildEquipmentSynthesisItems(user);
        res.json({
            ok: true,
            message,
            resultEquipment: equipment[equipment.length - 1] || null,
            equipment,
            profile: buildUserProfile(user)
        });
    } catch (e) {
        console.error('equipment synthesis error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/hfield/enter', requireUser, (req, res) => runHFieldMutation(req, res, async user => {
    const name = req.body?.fieldName ?? H_FIELD_NAME;
    if (typeof name !== 'string' || !Object.hasOwn(hellFields, name)) return { ok: false, message: '존재하지 않는 헬 필드입니다.', state: buildHFieldState(user) };
    const message = await rpgenius.enterField(user, name, { confirmed: req.body && req.body.confirmed === true });
    await user.save();
    const state = buildHFieldState(user);
    return {
        ok: state.inField && state.fieldName === name && !message.startsWith('❌'),
        needsConfirmation: !state.inField && !!(user.pendingAction && user.pendingAction.type == '필드입장확인' && user.pendingAction.name == name),
        message,
        state
    };
}));

server.post('/api/hfield/cancel-entry', requireUser, (req, res) => runHFieldMutation(req, res, async user => {
    const name = req.body?.fieldName ?? H_FIELD_NAME;
    if (typeof name === 'string' && Object.hasOwn(hellFields, name) && user.pendingAction?.type === '필드입장확인' && user.pendingAction.name === name) user.pendingAction = null;
    await user.save();
    return { ok: true, state: buildHFieldState(user) };
}));

server.post('/api/hfield/attack', requireUser, (req, res) => runHFieldMutation(req, res, async user => {
    if (!Object.hasOwn(hellFields, user.field?.name)) return { ok: false, message: '❌ 헬 필드에 입장한 상태가 아닙니다.', state: buildHFieldState(user) };
    const before = captureHFieldAction(user);
    const message = await rpgenius.useBasicAttackInField(user);
    await user.save({ defer: true });
    return buildHFieldActionResult(user, before, message, 'attack');
}));

server.post('/api/hfield/skill', requireUser, (req, res) => runHFieldMutation(req, res, async user => {
    if (!Object.hasOwn(hellFields, user.field?.name)) return { ok: false, message: '❌ 헬 필드에 입장한 상태가 아닙니다.', state: buildHFieldState(user) };
    const skillName = String(req.body && req.body.skillName || '').trim().slice(0, 80);
    if (!skillName) return { ok: false, message: '❌ 사용할 스킬을 선택해주세요.', state: buildHFieldState(user) };
    const before = captureHFieldAction(user);
    const message = await rpgenius.useSkillInField(user, skillName);
    await user.save({ defer: true });
    return buildHFieldActionResult(user, before, message, 'skill', skillName);
}));

server.post('/api/hfield/use-consumable', requireUser, (req, res) => runHFieldMutation(req, res, async user => {
    if (!Object.hasOwn(hellFields, user.field?.name)) return { ok: false, message: '헬 필드에 입장한 상태가 아닙니다.', state: buildHFieldState(user) };
    const itemId = Number(req.body && req.body.itemId);
    const items = rpgenius.getDataCache('Item', []);
    const item = Number.isInteger(itemId) ? items[itemId] : null;
    const recoveryFuncs = item && item.type == '소모품'
        ? (item.use_func || []).filter(func => func && FIELD_POTION_TYPES.has(func.type)) : [];
    if (!item || recoveryFuncs.length == 0) return { ok: false, message: '사용할 수 있는 물약이 아닙니다.', state: buildHFieldState(user) };
    if (rpgenius.getInventoryItemCount(user, itemId) < 1) return { ok: false, message: '아이템이 부족합니다.', state: buildHFieldState(user) };
    const stats = rpgenius.calculateUserStats(user);
    const maxHp = Number(stats.hp || 0), maxMp = Number(stats.mp || 0);
    const beforeHp = typeof user.hp == 'undefined' ? maxHp : Number(user.hp || 0);
    const beforeMp = typeof user.mp == 'undefined' ? maxMp : Number(user.mp || 0);
    const restoresHp = recoveryFuncs.some(func => String(func.type).startsWith('체력'));
    const restoresMp = recoveryFuncs.some(func => String(func.type).startsWith('마나'));
    if (!recoveryFuncs.some(func => func.type === '최종공격력비약') && (!restoresHp || beforeHp >= maxHp) && (!restoresMp || beforeMp >= maxMp)) {
        return { ok: false, message: '회복할 HP나 MP가 없습니다.', state: buildHFieldState(user) };
    }
    const message = await rpgenius.useItem(user, item.name, 1);
    const state = buildHFieldState(user);
    return {
        ok: !String(message).startsWith('❌'), message, state,
        event: combatEffects.annotateEvent({
            action: 'consumable', itemId, itemName: item.name,
            recoveredHp: Math.max(0, Number(state.player.hp || 0) - beforeHp),
            recoveredMp: Math.max(0, Number(state.player.mp || 0) - beforeMp)
        })
    };
}));

server.post('/api/hfield/leave', requireUser, (req, res) => runHFieldMutation(req, res, async user => {
    if (!Object.hasOwn(hellFields, user.field?.name)) return { ok: false, message: '❌ 헬 필드에 입장한 상태가 아닙니다.', state: buildHFieldState(user) };
    const message = rpgenius.leaveField(user);
    await user.save();
    return { ok: !String(message).startsWith('❌'), message, state: buildHFieldState(user) };
}));

// ===== 일반 필드 =====
const GENERAL_FIELD_ATLASES = [
    { from: 0, to: 3, file: 'field-atlas-1-clean.png', rows: 4 },
    { from: 4, to: 7, file: 'field-atlas-2-clean.png', rows: 4 },
    { from: 8, to: 11, file: 'field-atlas-3-clean.png', rows: 4 },
    { from: 12, to: 13, file: 'field-atlas-4a-clean.png', rows: 2 },
    { from: 14, to: 15, file: 'field-atlas-4b-clean.png', rows: 2 },
    { from: 16, to: 19, file: 'field-atlas-5-clean.png', rows: 4 },
    { from: 20, to: 23, file: 'field-atlas-6-clean.png', rows: 4 },
    { from: 24, to: 27, file: 'field-atlas-7-clean.png', rows: 4 }
];

function getGeneralFieldAssetUrl(file) {
    return '/rpg-ui?file=' + encodeURIComponent(String(file || '').replace(/\\/g, '/'));
}

function getFieldEncounterMediaUrls(dungeon) {
    if (!dungeon.encounterMedia) return {};
    return {
        encounterBackgroundUrl: getGeneralFieldAssetUrl('필드/' + dungeon.encounterMedia.background),
        bgmUrl: getGeneralFieldAssetUrl('sfx/' + dungeon.encounterMedia.bgm)
    };
}

function getGeneralFieldAtlas(index) {
    const source = getGeneralFieldDungeons()[index]?.monsterAtlas;
    if (source) return { atlasUrl: getGeneralFieldAssetUrl(path.join('필드', '몬스터', source.file)), row: source.row, rows: source.rows };
    const atlas = GENERAL_FIELD_ATLASES.find(entry => index >= entry.from && index <= entry.to);
    if (!atlas) return null;
    return {
        atlasUrl: getGeneralFieldAssetUrl(path.join('필드', '몬스터', atlas.file)),
        row: index - atlas.from,
        rows: atlas.rows
    };
}

function getGeneralFieldDungeons() {
    return rpgenius.getRegularFieldDungeons();
}

function getGeneralFieldDescriptor(dungeon, index, user, entryBlocked, combatPower) {
    const level = Number(user.level || 1);
    const minLevel = Number(dungeon.requireLevel || 1);
    const maxLevel = dungeon.webDaily || typeof dungeon.maxLevel == 'undefined' ? null : Number(dungeon.maxLevel);
    const configurationError = rpgenius.getDungeonConfigurationError(dungeon, dungeon.webDaily === true);
    const levelAvailable = !configurationError && level >= minLevel && (dungeon.webDaily || maxLevel == null || level <= maxLevel);
    const recommendedCP = configurationError ? 0 : Number(rpgenius.getDungeonRecommendedCP(dungeon) || 0);
    const atlas = ['인트리그미션', '란도랜드1'].includes(dungeon.name) ? { atlasUrl: getGeneralFieldAssetUrl(path.join('필드', '몬스터', dungeon.name + '.png')), row: 0, rows: 1 } : getGeneralFieldAtlas(index);
    const spriteBase = atlas || { atlasUrl: null, row: 0, rows: 1 };
    const eliteUrl = dungeon.eliteImage && getGeneralFieldAssetUrl('필드/몬스터/' + dungeon.eliteImage);
    const normalName = dungeon.name + ' 몬스터';
    const eliteName = dungeon.elite && dungeon.elite.name || '엘리트 몬스터';
    return {
        index,
        name: dungeon.name,
        requireLevel: minLevel,
        maxLevel,
        levelText: configurationError && !Number.isFinite(dungeon.requireLevel) ? '설정 대기' : rpgenius.formatDungeonLevelRange(dungeon),
        levelAvailable,
        recommendedCP,
        recommendedPower: recommendedCP,
        cpStatus: rpgenius.getDungeonCPStatus(combatPower, recommendedCP),
        locked: !levelAvailable,
        canEnter: levelAvailable && !entryBlocked,
        lockReason: configurationError,
        backgroundUrl: getGeneralFieldAssetUrl(path.join('필드', dungeon.name + '.png')),
        ...getFieldEncounterMediaUrls(dungeon),
        monster: {
            atlasUrl: spriteBase.atlasUrl,
            row: spriteBase.row,
            rows: spriteBase.rows,
            normalName,
            eliteName,
            commonColumn: 0,
            eliteColumn: 1,
            normalSprite: Object.assign({}, spriteBase, { column: 0 }),
            eliteUrl,
            eliteSprite: eliteUrl || Object.assign({}, spriteBase, { column: 1 })
        }
    };
}

function getGeneralFieldRuntime(user, dailyMode = false) {
    const dungeons = dailyMode ? rpgenius.getDailyDungeons().map(dungeon => Object.assign(rpgenius.getDailyDungeonCombatData(dungeon), { webDaily: true })) : getGeneralFieldDungeons();
    const fieldName = user.field && user.field.name || null;
    const index = dungeons.findIndex(dungeon => dungeon.name == fieldName);
    const inField = index >= 0 && !!user.field && !user.field.hell && !user.field.worldBoss && !!user.field.dailyDungeon === dailyMode;
    if (inField && !dailyMode) dungeons[index] = rpgenius.getEncounterDungeon(dungeons[index], user.field);
    return { dungeons, fieldName, index, inField, dungeon: inField ? dungeons[index] : null };
}

function buildGeneralFieldState(user, dailyMode = false) {
    const runtime = getGeneralFieldRuntime(user, dailyMode);
    const stats = rpgenius.calculateUserStats(user);
    const maxHp = Number(stats.hp || 0);
    const maxMp = Number(stats.mp || 0);
    const hp = typeof user.hp == 'undefined' ? maxHp : Number(user.hp || 0);
    const mainCard = serializeCard(user.main_card, user);
    const combatPower = Number(rpgenius.calculateCombatPower(user).total || 0);
    const daily = dailyMode ? rpgenius.getDailyDungeonDailyState(user) : null;
    const entryError = runtime.fieldName && !runtime.inField
        ? '현재 ' + runtime.fieldName + ' 필드에 입장 중입니다. 먼저 해당 필드에서 퇴장해주세요.'
        : hp <= 1 ? '체력이 1 이하일 때는 입장할 수 없습니다.' : daily && daily.used && !runtime.inField ? '오늘의 일일 던전 입장 횟수를 사용했습니다.' : null;
    const fields = runtime.dungeons.map((dungeon, index) => getGeneralFieldDescriptor(dungeon, dailyMode ? getGeneralFieldDungeons().findIndex(field => field.name === dungeon.name) : index, user, !!runtime.fieldName || hp <= 1 || !!(daily && daily.used), combatPower));
    const activeField = runtime.inField ? fields[runtime.index] : null;
    const phase = runtime.inField && user.field.elite ? 'elite' : runtime.inField ? 'normal' : 'lobby';
    const target = !runtime.inField ? null : phase == 'elite'
        ? {
            name: activeField.monster.eliteName,
            element: runtime.dungeon.elite && runtime.dungeon.elite.element || null,
            hp: Math.max(0, Number(user.field.elite && user.field.elite.hp || 0)),
            maxHp: Number(runtime.dungeon.elite && runtime.dungeon.elite.hp || 1),
            atk: Number(runtime.dungeon.elite && runtime.dungeon.elite.atk || 0),
            def: Number(runtime.dungeon.elite && runtime.dungeon.elite.def || 0),
            sprite: activeField.monster.eliteSprite
        }
        : {
            name: activeField.monster.normalName,
            element: runtime.dungeon.element || null,
            hp: null,
            maxHp: null,
            atk: Number(runtime.dungeon.atk || 0),
            def: Number(runtime.dungeon.def || 0),
            sprite: activeField.monster.normalSprite
        };
    return {
        serverNow: Date.now(),
        fields,
        inField: runtime.inField,
        fieldName: runtime.fieldName,
        blockedField: runtime.fieldName && !runtime.inField ? runtime.fieldName : null,
        activeField,
        phase,
        canEnter: !runtime.fieldName && hp > 1 && !(daily && daily.used),
        entryError,
        target,
        killCount: runtime.inField ? Number(user.field.killCount || 0) : 0,
        daily: daily ? Object.assign({}, daily, { target: rpgenius.DAILY_DUNGEON_KILL_TARGET, effects: rpgenius.getActiveDailyDungeonEffects(user).map(effect => Object.assign({}, effect)) }) : null,
        clearRewards: daily && daily.clearReward ? [
            { kind: 'exp', name: '경험치', count: daily.clearReward.exp },
            { kind: 'currency', name: '골드', count: daily.clearReward.gold },
            ...(daily.clearReward.items || []).flatMap(reward => {
                if (!Array.isArray(reward.cards)) {
                    const items = rpgenius.getDataCache('Item', []);
                    return [{ ...reward, kind: 'item', ...getItemDisplayAssets(items[reward.itemId] || items.find(item => item?.name === reward.name)) }];
                }
                const received = reward.cards.map(card => mapFieldTickReward({ kind: 'card', card, name: rpgenius.formatUserCard(card), count: 1 }));
                if (reward.discarded) received.push({ kind: 'text', name: '공간 부족으로 버린 카드', count: reward.discarded });
                return received;
            })
        ] : [],
        nextActionAt: runtime.inField ? Number(user.field.nextActionAt || 0) : 0,
        charge: runtime.inField ? Number(user.field.sivalonCharge || 0) : 0,
        pendingFragment: rpgenius.getPendingFragmentInfo(user),
        player: {
            name: user.name,
            level: Number(user.level || 1),
            hp,
            maxHp,
            mp: typeof user.mp == 'undefined' ? maxMp : Number(user.mp || 0),
            maxMp,
            atk: Number(stats.atk || 0),
            def: Number(stats.def || 0),
            combatPower,
            cardName: mainCard && mainCard.name || '',
            cardFormatted: mainCard && mainCard.formatted || '',
            cardStar: mainCard ? Number(mainCard.star || 0) : null,
            cardImageUrl: mainCard && mainCard.iconUrl || null,
            cardType: mainCard && mainCard.type || '일반',
            cardSkin: mainCard && mainCard.skin || '',
            spriteUrl: getHFieldCharacterSprite(mainCard),
            cocktailUntil: stats.cocktailUntil,
            ...randoCharacters.view(stats, user.field),
            ...rpgenius.getFieldShieldView(user),
            basicUntil: Number(user.field?.basicUntil || 0),
            attackOrder: rpgenius.getEquipmentAttackOrderPreview(user),
            summons: getFieldSummonViews(user),
            ilionDeck: Number(user.main_card?.id) === ilionCards.CARD_ID ? ilionCards.views(user.field, Date.now()) : null,
            ilionDeckLimit: user.equipments?.weapon && rpgenius.getEquipmentData('weapon', user.equipments.weapon.id)?.name === '무한홀덤덱' ? 3 : 2
        },
        skills: getHFieldSkills(user, mainCard, runtime.inField ? runtime.fieldName : null),
        consumables: runtime.inField ? getHFieldRecoveryItems(user) : []
    };
}

function captureGeneralFieldAction(user, dailyMode = false) {
    const runtime = getGeneralFieldRuntime(user, dailyMode);
    const phase = runtime.inField && user.field.elite ? 'elite' : runtime.inField ? 'normal' : 'lobby';
    const itemCounts = new Map((user.inventory && Array.isArray(user.inventory.item) ? user.inventory.item : []).map(item => [Number(item.id), Number(item.count || 0)]));
    return {
        inField: runtime.inField,
        fieldName: runtime.inField ? runtime.fieldName : null,
        phase,
        playerHp: Number(user.hp || 0),
        targetHp: phase == 'elite' ? Number(user.field.elite && user.field.elite.hp || 0) : null,
        killCount: runtime.inField ? Number(user.field.killCount || 0) : 0,
        level: Number(user.level || 1),
        dailyEffects: dailyMode ? rpgenius.getActiveDailyDungeonEffects(user).map(effect => Object.assign({}, effect)) : [],
        exp: Number(user.exp || 0),
        gold: Number(user.gold || 0),
        itemCounts,
        cardCount: (user.inventory && user.inventory.card || []).length,
        equipmentCount: user.inventory && Array.isArray(user.inventory.equipment) ? user.inventory.equipment.length : 0
    };
}

function parseGeneralFieldDamage(message) {
    return parseFieldOutgoingHits(message).reduce((total, hit) => total + Number(hit.damage || 0), 0);
}

function parseGeneralFieldKilledCount(message) {
    const match = String(message || '').match(/총\s+([\d,]+)마리\s+처치/);
    return match ? Number(match[1].replace(/,/g, '')) : 0;
}

function parseGeneralFieldExpReward(message) {
    let total = 0;
    const pattern = /- XP\s+\+?([\d,]+)/g;
    let match;
    while ((match = pattern.exec(String(message || '')))) total += Number(match[1].replace(/,/g, ''));
    return total;
}

function getGeneralFieldRewards(user, before, message) {
    const rewards = getHFieldRewards(user, before);
    const gold = Math.max(0, Number(user.gold || 0) - Number(before.gold || 0));
    const exp = parseGeneralFieldExpReward(message);
    if (gold > 0) rewards.unshift({ kind: 'currency', name: '골드', count: gold });
    if (exp > 0) rewards.unshift({ kind: 'exp', name: '경험치', count: exp });
    return rewards;
}

function buildGeneralFieldActionResult(user, before, message, action, skillName, dailyMode = false) {
    const state = buildGeneralFieldState(user, dailyMode);
    const messageText = String(message || '');
    const parsedDamage = parseGeneralFieldDamage(messageText);
    const hits = parseFieldOutgoingHits(messageText);
    const receivedHits = parseFieldIncomingHits(messageText);
    const hpDamage = before.phase == 'elite'
        ? Math.max(0, Number(before.targetHp || 0) - (state.inField && state.phase == 'elite' ? Number(state.target.hp || 0) : 0)) : 0;
    const killedCount = parseGeneralFieldKilledCount(messageText) || (before.phase == 'normal' && state.inField && state.fieldName == before.fieldName
        ? Math.max(0, Number(state.killCount || 0) - Number(before.killCount || 0)) : 0);
    const rewards = getGeneralFieldRewards(user, before, messageText);
    return {
        ok: !messageText.startsWith('❌'),
        message: messageText,
        state,
        event: combatEffects.annotateEvent({
            action,
            skillName: skillName || null,
            berserkCutscene: action === 'skill' && !String(message).startsWith('❌') ? rpgenius.berserk.scene(user.main_card, skillName, user.field) : null,
            uniqueCutscene: action === 'skill' && !String(message).startsWith('❌') ? rpgenius.getUniqueAvatarCutscene(user, skillName) : null,
            ...getWebFieldActionEffects(user, action, skillName, state.skills),
            receivedEffectElement: state.target && state.target.element || null,
            hits,
            receivedHits,
            killedCount,
            damage: parsedDamage || hpDamage,
            received: Math.max(0, Number(before.playerHp || 0) - Number(state.player.hp || 0)),
            criticalCount: hits.filter(hit => hit.critical).length,
            eliteEncountered: before.inField && before.phase == 'normal' && state.inField && state.phase == 'elite',
            eliteDefeated: before.inField && before.phase == 'elite' && state.inField && state.phase == 'normal',
            eliteName: state.activeField && state.activeField.monster && state.activeField.monster.eliteName || null,
            cleared: dailyMode && before.inField && !state.inField && /일일 던전 클리어/.test(messageText),
            lucky: dailyMode && /럭키 타임!/.test(messageText),
            activatedEffects: dailyMode ? ((state.daily && state.daily.effects) || []).filter(effect => !before.dailyEffects || !before.dailyEffects.some(previous => previous.type === effect.type && previous.expiresAt === effect.expiresAt)) : [],
            defeated: before.inField && !state.inField && /보상을 획득하지 못하고.*퇴장했습니다/.test(messageText),
            levelUps: Math.max(0, Number(state.player.level || 1) - Number(before.level || 1)),
            rewards
        })
    };
}

function getGeneralFieldFragmentBlock(user, dailyMode = false) {
    const message = rpgenius.getPendingFragmentBlockMessage(user);
    return message ? { ok: false, message, pendingFragmentRequired: true, state: buildGeneralFieldState(user, dailyMode) } : null;
}

async function runGeneralFieldMutation(req, res, mutate) {
    try {
        const seed = await rpgenius.getRPGUserByName(req.session.name);
        if (!seed) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const payload = await rpgenius.enqueueFieldAction(seed, async () => {
            const user = await rpgenius.getRPGUserByName(req.session.name);
            if (!user) throw new Error('유저를 찾을 수 없습니다.');
            return mutate(user);
        });
        res.json(payload);
    } catch (e) {
        console.error('general field action error:', e);
        res.status(500).json({ error: e && e.message == '유저를 찾을 수 없습니다.' ? e.message : '서버 오류' });
    }
}

function registerGeneralFieldRoutes(apiBase, dailyMode = false) {
server.get(apiBase, requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const state = buildGeneralFieldState(user, dailyMode);
        state.events = drainWebFieldTickEvents(user.name, state, true, dailyMode);
        res.json(state);
    } catch (e) {
        console.error('general field status error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post(apiBase + '/enter', requireUser, (req, res) => runGeneralFieldMutation(req, res, async user => {
    const blocked = getGeneralFieldFragmentBlock(user, dailyMode);
    if (blocked) return blocked;
    const fieldName = String(req.body && (req.body.fieldName || req.body.name) || '').trim().slice(0, 80);
    const dungeon = (dailyMode ? rpgenius.getDailyDungeons() : getGeneralFieldDungeons()).find(entry => entry.name == fieldName);
    if (!dungeon) return { ok: false, message: '❌ 존재하지 않는 일반 필드입니다.', state: buildGeneralFieldState(user, dailyMode) };
    const message = dailyMode ? await rpgenius.enterDailyDungeon(user, dungeon.name) : await rpgenius.enterField(user, dungeon.name, { confirmed: req.body && req.body.confirmed === true });
    await user.save();
    const state = buildGeneralFieldState(user, dailyMode);
    return {
        ok: state.inField && state.fieldName == dungeon.name,
        needsConfirmation: !state.inField && !!(user.pendingAction && user.pendingAction.type == '필드입장확인' && user.pendingAction.name == dungeon.name),
        message,
        state
    };
}));

server.post(apiBase + '/cancel-entry', requireUser, (req, res) => runGeneralFieldMutation(req, res, async user => {
    const blocked = getGeneralFieldFragmentBlock(user, dailyMode);
    if (blocked) return blocked;
    const requestedName = String(req.body && (req.body.fieldName || req.body.name) || '').trim().slice(0, 80);
    const pending = user.pendingAction;
    const regularNames = new Set(getGeneralFieldDungeons().map(dungeon => dungeon.name));
    if (pending && pending.type == '필드입장확인' && regularNames.has(pending.name) && (!requestedName || requestedName == pending.name)) user.pendingAction = null;
    await user.save();
    return { ok: true, state: buildGeneralFieldState(user, dailyMode) };
}));

server.post(apiBase + '/attack', requireUser, (req, res) => runGeneralFieldMutation(req, res, async user => {
    const blocked = getGeneralFieldFragmentBlock(user, dailyMode);
    if (blocked) return blocked;
    if (!getGeneralFieldRuntime(user, dailyMode).inField) return { ok: false, message: '❌ 일반 필드에 입장한 상태가 아닙니다.', state: buildGeneralFieldState(user, dailyMode) };
    const before = captureGeneralFieldAction(user, dailyMode);
    const message = await rpgenius.useBasicAttackInField(user);
    await user.save({ defer: true });
    return buildGeneralFieldActionResult(user, before, message, 'attack', null, dailyMode);
}));

server.post(apiBase + '/skill', requireUser, (req, res) => runGeneralFieldMutation(req, res, async user => {
    const blocked = getGeneralFieldFragmentBlock(user, dailyMode);
    if (blocked) return blocked;
    if (!getGeneralFieldRuntime(user, dailyMode).inField) return { ok: false, message: '❌ 일반 필드에 입장한 상태가 아닙니다.', state: buildGeneralFieldState(user, dailyMode) };
    const skillName = String(req.body && req.body.skillName || '').trim().slice(0, 80);
    if (!skillName) return { ok: false, message: '❌ 사용할 스킬을 선택해주세요.', state: buildGeneralFieldState(user, dailyMode) };
    const before = captureGeneralFieldAction(user, dailyMode);
    const message = await rpgenius.useSkillInField(user, skillName);
    await user.save({ defer: true });
    return buildGeneralFieldActionResult(user, before, message, 'skill', skillName, dailyMode);
}));

server.post(apiBase + '/use-consumable', requireUser, (req, res) => runGeneralFieldMutation(req, res, async user => {
    const blocked = getGeneralFieldFragmentBlock(user, dailyMode);
    if (blocked) return blocked;
    if (!getGeneralFieldRuntime(user, dailyMode).inField) return { ok: false, message: '❌ 일반 필드에 입장한 상태가 아닙니다.', state: buildGeneralFieldState(user, dailyMode) };
    const itemId = Number(req.body && req.body.itemId);
    const items = rpgenius.getDataCache('Item', []);
    const item = Number.isInteger(itemId) ? items[itemId] : null;
    const recoveryFuncs = item && item.type == '소모품'
        ? (item.use_func || []).filter(func => func && FIELD_POTION_TYPES.has(func.type)) : [];
    if (!item || recoveryFuncs.length == 0) return { ok: false, message: '사용할 수 있는 물약이 아닙니다.', state: buildGeneralFieldState(user, dailyMode) };
    if (rpgenius.getInventoryItemCount(user, itemId) < 1) return { ok: false, message: '아이템이 부족합니다.', state: buildGeneralFieldState(user, dailyMode) };
    const stats = rpgenius.calculateUserStats(user);
    const maxHp = Number(stats.hp || 0), maxMp = Number(stats.mp || 0);
    const beforeHp = typeof user.hp == 'undefined' ? maxHp : Number(user.hp || 0);
    const beforeMp = typeof user.mp == 'undefined' ? maxMp : Number(user.mp || 0);
    const restoresHp = recoveryFuncs.some(func => String(func.type).startsWith('체력'));
    const restoresMp = recoveryFuncs.some(func => String(func.type).startsWith('마나'));
    if (!recoveryFuncs.some(func => func.type === '최종공격력비약') && (!restoresHp || beforeHp >= maxHp) && (!restoresMp || beforeMp >= maxMp)) {
        return { ok: false, message: '회복할 HP나 MP가 없습니다.', state: buildGeneralFieldState(user, dailyMode) };
    }
    const message = await rpgenius.useItem(user, item.name, 1);
    await user.save();
    const state = buildGeneralFieldState(user, dailyMode);
    return {
        ok: !String(message).startsWith('❌'), message, state,
        event: combatEffects.annotateEvent({
            action: 'consumable', itemId, itemName: item.name,
            recoveredHp: Math.max(0, Number(state.player.hp || 0) - beforeHp),
            recoveredMp: Math.max(0, Number(state.player.mp || 0) - beforeMp)
        })
    };
}));

server.post(apiBase + '/leave', requireUser, (req, res) => runGeneralFieldMutation(req, res, async user => {
    const blocked = getGeneralFieldFragmentBlock(user, dailyMode);
    if (blocked) return blocked;
    if (!getGeneralFieldRuntime(user, dailyMode).inField) return { ok: false, message: '❌ 일반 필드에 입장한 상태가 아닙니다.', state: buildGeneralFieldState(user, dailyMode) };
    const message = rpgenius.leaveField(user);
    await user.save();
    return { ok: !String(message).startsWith('❌'), message, state: buildGeneralFieldState(user, dailyMode) };
}));

server.post(apiBase + '/fragment', requireUser, (req, res) => runGeneralFieldMutation(req, res, async user => {
    const before = captureGeneralFieldAction(user, dailyMode);
    const message = rpgenius.consumeFragment(user);
    await user.save();
    return buildGeneralFieldActionResult(user, before, message, 'fragment', null, dailyMode);
}));

}
registerGeneralFieldRoutes('/api/field');
registerGeneralFieldRoutes('/api/daily-dungeon', true);

function buildTrainingState(user) {
    const state = buildGeneralFieldState(user), data = training.describe(user);
    state.inField = true;
    state.phase = 'training';
    state.fieldName = '훈련장';
    state.blockedField = null;
    state.entryError = null;
    state.fields = [];
    state.activeField = { name: '훈련장', backgroundUrl: getGeneralFieldAssetUrl(path.join('필드', '훈련장.png')), monster: { spriteUrl: getGeneralFieldAssetUrl(path.join('필드', '몬스터', '훈련장-허수아비.png')) } };
    state.target = Object.assign({}, data.target, { hp: user.field.training.targetHp, maxHp: data.target.hp });
    state.player.name = user.name.slice('training:'.length);
    state.skills = getHFieldSkills(user, serializeCard(user.main_card, user), '훈련장');
    state.consumables = [];
    state.pendingFragment = null;
    state.nextActionAt = Number(user.field.nextActionAt || 0);
    state.training = data;
    return state;
}

server.get('/api/training', requireUser, (req, res) => runGeneralFieldMutation(req, res, async realUser => {
    const user = training.get(realUser);
    await rpgenius.tickTrainingCombat(user);
    const state = buildTrainingState(user);
    state.events = drainWebFieldTickEvents(user.name, state, false);
    return state;
}));

server.post('/api/training/configure', requireUser, (req, res) => runGeneralFieldMutation(req, res, async realUser => {
    try {
        const user = training.configure(realUser, req.body);
        return { ok: true, message: '훈련장 설정을 적용하고 측정을 초기화했습니다.', state: buildTrainingState(user) };
    } catch (error) {
        return { ok: false, message: error.message, state: buildTrainingState(training.get(realUser)) };
    }
}));

for (const action of ['attack', 'skill']) {
    server.post('/api/training/' + action, requireUser, (req, res) => runGeneralFieldMutation(req, res, async realUser => {
        const user = training.get(realUser);
        await rpgenius.tickTrainingCombat(user);
        const hpBefore = user.hp;
        const skillName = String(req.body && req.body.skillName || '').slice(0, 80);
        const message = action === 'skill' ? await rpgenius.useSkillInField(user, skillName) : await rpgenius.useBasicAttackInField(user);
        const state = buildTrainingState(user);
        const hits = parseFieldOutgoingHits(message);
        const event = combatEffects.annotateEvent({ action, skillName: action === 'skill' ? skillName : null, hits,
            berserkCutscene: action === 'skill' && !String(message).startsWith('❌') ? rpgenius.berserk.scene(user.main_card, skillName, user.field) : null,
            uniqueCutscene: action === 'skill' && !String(message).startsWith('❌') ? rpgenius.getUniqueAvatarCutscene(user, skillName) : null,
            receivedHits: parseFieldIncomingHits(message), damage: hits.reduce((sum, hit) => sum + hit.damage, 0),
            received: Math.max(0, hpBefore - user.hp), criticalCount: hits.filter(hit => hit.critical).length,
            ...getWebFieldActionEffects(user, action, skillName, state.skills) });
        return { ok: !String(message).startsWith('❌'), message, state, event };
    }));
}

// ===== 월드보스 =====
const WORLD_BOSS_EXTRA_SKILLS = JSON.parse(fs.readFileSync(path.join(__dirname, 'DB', 'RPGenius', 'ExtraSkills.json'), 'utf8'));

function worldBossAsset(file) {
    return getGeneralFieldAssetUrl(path.join('월드보스', file));
}

function getWorldBossAssets(bossName) {
    const base = path.join(bossName);
    const sheet = (file, frames, fps, loop, hitFrame) => ({ url: worldBossAsset(path.join(base, file)), frameWidth: 270, frameHeight: 480, columns: 5, frames, fps, loop: !!loop, hitFrame });
    return {
        artUrl: worldBossAsset(bossName + '.png'),
        backgroundUrl: worldBossAsset(path.join(base, 'background.png')),
        animations: {
            idle: sheet('idle.png', 24, 8, true),
            darkPulse: sheet('dark-pulse.png', 25, 30, false, 9),
            icham: sheet('icham.png', 25, 30, false, 10),
            curse: sheet('curse.png', 25, 30, false, 15),
            defeat: sheet('defeat.png', 25, 8, false)
        },
        effects: {
            darkPulse: worldBossAsset(path.join(base, 'effects', 'dark-pulse.png')),
            icham: worldBossAsset(path.join(base, 'effects', 'icham.png')),
            curse: worldBossAsset(path.join(base, 'effects', 'curse.png'))
        }
    };
}

function describeWorldBossReward(entry) {
    if (!entry) return null;
    const count = Number(entry.count && entry.count.min || 0);
    if (entry.type == '골드' || entry.type == '가넷') return { kind: 'currency', name: entry.type, count };
    if (entry.type != '아이템') return { kind: entry.type, name: entry.type, count };
    const items = rpgenius.getDataCache('Item', []);
    const item = typeof entry.item_name == 'string'
        ? items.find(data => data && data.name == entry.item_name)
        : items[Number(entry.item_id)];
    const assets = item ? getItemDisplayAssets(item) : { iconUrl: null, frameUrl: null };
    return { kind: 'item', name: item && item.name || entry.item_name || '알 수 없는 아이템', count, iconUrl: assets.iconUrl, frameUrl: assets.frameUrl };
}

function serializeWorldBossExtraSkill(id, cooldowns, user) {
    const skill = WORLD_BOSS_EXTRA_SKILLS[Number(id)];
    if (!skill) return null;
    const stats = rpgenius.calculateUserStats(user);
    return {
        id: Number(id),
        name: skill.name,
        element: skill.element || null,
        hpCost: ehyu.cost(stats, skill, user.hp),
        mpCost: stats.ehyu ? Number(skill.mp_cost || 0) : stats.kino ? randoCharacters.mentalCost(stats, skill) : Math.round(Number(skill.mp_cost || 0) * ilionCards.mpMultiplier({ ilion: Number(user?.main_card?.id) === ilionCards.CARD_ID }, user?.field, skill.name, Date.now())),
        resourceLabel: stats.ehyu ? 'HP' : stats.kino ? '정신력' : 'MP',
        cooldownMs: Number(skill.cooltime || 0),
        cooldownEnd: Number(cooldowns && cooldowns[skill.name] || 0),
        desc: rpgenius.formatCurrentSkillDesc(skill, 0),
        chosen: true
    };
}

function getWorldBossRankings(boss, state) {
    return Object.entries(state.contributions || {})
        .map(([name, damage]) => ({ name, damage: Math.round(Number(damage || 0)) }))
        .filter(entry => entry.damage > 0)
        .sort((a, b) => b.damage - a.damage || a.name.localeCompare(b.name, 'ko-KR'))
        .slice(0, 10)
        .map((entry, index) => Object.assign(entry, { rank: index + 1 }));
}

function buildWorldBossState(user) {
    const bosses = rpgenius.getWorldBossList();
    const daily = rpgenius.getWorldBossDailyState(user);
    const items = rpgenius.getDataCache('Item', []);
    const valorId = items.findIndex(item => item && item.name == '용맹의 증표');
    const fieldName = user.field && user.field.name || null;
    const activeBoss = user.field && user.field.worldBoss ? bosses.find(boss => boss && boss.name == fieldName) : null;
    const selecting = !!(activeBoss && user.field.skillSelecting && user.pendingAction && user.pendingAction.type == '월드보스스킬선택');
    const inField = !!(activeBoss && !selecting);
    const stats = rpgenius.calculateUserStats(user);
    const maxHp = Number(stats.hp || 0), maxMp = Number(stats.mp || 0);
    const mainCard = serializeCard(user.main_card, user);
    const selectedSkill = inField ? serializeWorldBossExtraSkill(user.field.chosenSkillId, user.field.skillCooldowns, user) : null;
    const fieldSkills = inField ? getHFieldSkills(user, mainCard, fieldName) : [];
    const skills = selectedSkill ? [selectedSkill].concat(fieldSkills.filter(skill => skill.name != selectedSkill.name)) : fieldSkills;
    const bossCards = bosses.map(boss => {
        const state = rpgenius.getWorldBossState(boss.name);
        const respawnAt = Number(state.hp || 0) <= 0 ? rpgenius.getWorldBossRespawnTimestamp(state) : 0;
        const alive = Number(state.hp || 0) > 0 || (respawnAt > 0 && Date.now() >= respawnAt);
        const rankings = getWorldBossRankings(boss, state);
        return {
            name: boss.name,
            hp: alive && Number(state.hp || 0) <= 0 ? Number(boss.hp || 0) : Math.max(0, Number(state.hp || 0)),
            maxHp: Number(boss.hp || 0),
            element: boss.element || null,
            alive,
            respawnAt: alive ? 0 : respawnAt,
            contribution: Number(state.contributions && state.contributions[user.name] || 0),
            claimedThreshold: Number(state.claimedRewards && state.claimedRewards[user.name] || 0),
            rankings,
            myRank: (rankings.find(entry => entry.name == user.name) || {}).rank || null,
            rewards: (boss.rewards || []).map(reward => ({ threshold: Number(reward.threshold || 0), items: (reward.items || []).map(describeWorldBossReward).filter(Boolean) })),
            rankRewards: (boss.rankRewards || []).map(reward => ({ rank: reward.rank, minRank: reward.minRank, maxRank: reward.maxRank, items: (reward.items || []).map(describeWorldBossReward).filter(Boolean) })),
            assets: getWorldBossAssets(boss.name),
            pattern: boss.pattern || null
        };
    });
    const current = activeBoss ? bossCards.find(boss => boss.name == activeBoss.name) : null;
    const pending = selecting ? user.pendingAction : null;
    let entryError = null;
    if (fieldName && !activeBoss) entryError = '현재 ' + fieldName + ' 필드에 입장 중입니다. 먼저 해당 필드에서 퇴장해주세요.';
    return {
        serverNow: Date.now(),
        bosses: bossCards,
        inField,
        selecting,
        fieldName,
        current,
        canEnter: !fieldName && !entryError,
        entryError,
        daily: {
            count: Number(daily.count || 0), limit: 2,
            tokenCount: Number(daily.tokenCount || 0), tokenLimit: 3,
            valorCount: valorId >= 0 ? rpgenius.getInventoryItemCount(user, valorId) : 0,
            valorIconUrl: valorId >= 0 ? getItemDisplayAssets(items[valorId]).iconUrl : null
        },
        candidates: pending ? (pending.candidates || []).map(id => serializeWorldBossExtraSkill(id, {}, user)).filter(Boolean) : [],
        player: {
            name: user.name, level: Number(user.level || 1),
            hp: typeof user.hp == 'undefined' ? maxHp : Number(user.hp || 0), maxHp,
            mp: typeof user.mp == 'undefined' ? maxMp : Number(user.mp || 0), maxMp,
            atk: Number(stats.atk || 0), def: Number(stats.def || 0),
            combatPower: Number(rpgenius.calculateCombatPower(user).total || 0),
            cardName: mainCard && mainCard.name || '', cardFormatted: mainCard && mainCard.formatted || '',
            cardImageUrl: mainCard && mainCard.iconUrl || null,
            spriteUrl: getHFieldCharacterSprite(mainCard),
            ...randoCharacters.view(stats, user.field),
            ...rpgenius.getFieldShieldView(user),
            basicUntil: Number(user.field?.basicUntil || 0),
            attackOrder: rpgenius.getEquipmentAttackOrderPreview(user),
            summons: getFieldSummonViews(user),
            ilionDeck: Number(user.main_card?.id) === ilionCards.CARD_ID ? ilionCards.views(user.field, Date.now()) : null,
            ilionDeckLimit: user.equipments?.weapon && rpgenius.getEquipmentData('weapon', user.equipments.weapon.id)?.name === '무한홀덤덱' ? 3 : 2
        },
        target: current ? { name: current.name, element: current.element, hp: current.hp, maxHp: current.maxHp } : null,
        nextActionAt: inField ? Number(user.field.nextActionAt || 0) : 0,
        curseApplied: !!(inField && rpgenius.isBlackCurtainHealingBlocked(user)),
        elapsedMs: inField ? Math.max(0, Date.now() - Number(user.field.enteredAt || Date.now())) : 0,
        skills,
        consumables: inField ? getHFieldRecoveryItems(user).map(item => ({ ...item, disabled: rpgenius.isBlackCurtainHealingBlocked(user) && (rpgenius.getDataCache('Item', [])[item.id].use_func || []).some(func => H_FIELD_RECOVERY_TYPES.has(func.type)) })) : []
    };
}

function captureWorldBossAction(user) {
    const boss = user.field && user.field.worldBoss ? rpgenius.findWorldBossByName(user.field.name) : null;
    const state = boss ? rpgenius.getWorldBossState(boss.name) : null;
    return {
        inField: !!boss,
        fieldName: boss && boss.name || null,
        bossHp: state ? Number(state.hp || 0) : 0,
        playerHp: Number(user.hp || 0),
        playerMp: Number(user.mp || 0),
        gold: Number(user.gold || 0), garnet: Number(user.garnet || 0),
        cardCount: (user.inventory && user.inventory.card || []).length,
        itemCounts: new Map((user.inventory && Array.isArray(user.inventory.item) ? user.inventory.item : []).map(item => [Number(item.id), Number(item.count || 0)]))
    };
}

function getWorldBossActionRewards(user, before) {
    const rewards = [];
    const items = rpgenius.getDataCache('Item', []);
    const gold = Math.max(0, Number(user.gold || 0) - Number(before.gold || 0));
    const garnet = Math.max(0, Number(user.garnet || 0) - Number(before.garnet || 0));
    if (gold) rewards.push({ kind: 'currency', name: '골드', count: gold });
    if (garnet) rewards.push({ kind: 'currency', name: '가넷', count: garnet });
    (user.inventory && user.inventory.item || []).forEach(entry => {
        const id = Number(entry.id), gained = Number(entry.count || 0) - Number(before.itemCounts.get(id) || 0);
        if (gained <= 0 || !items[id]) return;
        const assets = getItemDisplayAssets(items[id]);
        rewards.push({ kind: 'item', name: items[id].name, count: gained, iconUrl: assets.iconUrl, frameUrl: assets.frameUrl });
    });
    (user.inventory && user.inventory.card || []).slice(before.cardCount || 0).forEach(card => {
        rewards.push({ kind: 'card', card: { ...card }, name: rpgenius.formatUserCard(card), count: 1, iconUrl: getCardIconUrl(card), frameUrl: null });
    });
    return rewards;
}

function drainWorldBossEvents(userName, bossName) {
    return rpgenius.drainFieldTickEvents(userName)
        .filter(event => event && (bossName ? event.fieldName == bossName : rpgenius.findWorldBossByName(event.fieldName)))
        .map(event => {
            if (event.action == 'boss') return combatEffects.annotateEvent(Object.assign({ receivedEffectElement: '암' }, event));
            const tick = mapFieldTickEvent(event);
            tick.receivedHits = parseFieldIncomingHits(event.message);
            tick.received = tick.receivedHits.filter(hit => hit.type !== 'absorbed').reduce((sum, hit) => sum + hit.damage, 0);
            tick.bossRetaliation = tick.received > 0;
            tick.receivedEffectElement = '암';
            return combatEffects.annotateEvent(tick);
        });
}

function buildWorldBossActionResult(user, before, message, action, skillName) {
    const state = buildWorldBossState(user);
    const endedBoss = (state.bosses || []).find(boss => boss.name == before.fieldName);
    const hits = parseFieldOutgoingHits(message);
    const receivedHits = parseFieldIncomingHits(message);
    const damage = hits.reduce((sum, hit) => sum + Number(hit.damage || 0), 0)
        || Math.max(0, Number(before.bossHp || 0) - Number(endedBoss ? endedBoss.hp : before.bossHp));
    const received = receivedHits.filter(hit => hit.type !== 'absorbed').reduce((sum, hit) => sum + Number(hit.damage || 0), 0);
    return {
        ok: !String(message).startsWith('❌'), message: String(message), state,
        event: combatEffects.annotateEvent({
            action, skillName: skillName || null,
            berserkCutscene: action === 'skill' && !String(message).startsWith('❌') ? rpgenius.berserk.scene(user.main_card, skillName, user.field) : null,
            uniqueCutscene: action === 'skill' && !String(message).startsWith('❌') ? rpgenius.getUniqueAvatarCutscene(user, skillName) : null,
            ...getWebFieldActionEffects(user, action, skillName, state.skills),
            receivedEffectElement: '암', hits, receivedHits, damage, received,
            criticalCount: hits.filter(hit => hit.critical).length,
            bossRetaliation: received > 0,
            defeated: before.inField && !state.inField && Number(state.player.hp || 0) <= 1,
            bossDefeated: before.inField && !state.inField && !!endedBoss && Number(endedBoss.hp || 0) <= 0,
            rewards: getWorldBossActionRewards(user, before)
        })
    };
}

async function runWorldBossMutation(req, res, mutate) {
    try {
        const seed = await rpgenius.getRPGUserByName(req.session.name);
        if (!seed) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const payload = await rpgenius.enqueueFieldAction(seed, async () => {
            const user = await rpgenius.getRPGUserByName(req.session.name);
            if (!user) throw new Error('유저를 찾을 수 없습니다.');
            const bossName = user.field && user.field.worldBoss ? user.field.name : null;
            const active = bossName && !user.field.skillSelecting ? rpgenius.findWorldBossByName(bossName) : null;
            const dueEvents = active ? await rpgenius.processBlackCurtainDueAttacks(user, active, Date.now()) : [];
            if (dueEvents.length > 0) await user.save({ defer: true });
            const result = await mutate(user);
            (result.state || result).events = user.field && !user.field.worldBoss ? [] : drainWorldBossEvents(user.name, bossName);
            return result;
        });
        res.json(payload);
    } catch (e) {
        console.error('world boss action error:', e);
        res.status(500).json({ error: e && e.message == '유저를 찾을 수 없습니다.' ? e.message : '서버 오류' });
    }
}

server.get('/api/worldboss', requireUser, (req, res) => runWorldBossMutation(req, res, async user => {
    rpgenius.getWorldBossList().forEach(boss => rpgenius.ensureWorldBossRevived(boss));
    const active = user.field && user.field.worldBoss && !user.field.skillSelecting ? rpgenius.findWorldBossByName(user.field.name) : null;
    if (active) {
        if (user.field) rpgenius.ensureWorldBossSkillTimer(user);
    }
    const state = buildWorldBossState(user);
    return state;
}));

server.post('/api/worldboss/enter', requireUser, (req, res) => runWorldBossMutation(req, res, async user => {
    const bossName = String(req.body && req.body.bossName || '').trim().slice(0, 80);
    const boss = rpgenius.findWorldBossByName(bossName);
    if (!boss) return { ok: false, message: '❌ 존재하지 않는 월드보스입니다.', state: buildWorldBossState(user) };
    const message = await rpgenius.enterField(user, boss.name, {});
    await user.save();
    const state = buildWorldBossState(user);
    return { ok: state.selecting, message, state };
}));

server.post('/api/worldboss/select', requireUser, (req, res) => runWorldBossMutation(req, res, async user => {
    const message = rpgenius.confirmWorldBossSkill(user, Number(req.body && req.body.index));
    if (!String(message).startsWith('❌') && user.field) rpgenius.ensureWorldBossSkillTimer(user);
    await user.save();
    return { ok: !String(message).startsWith('❌'), message, state: buildWorldBossState(user) };
}));

server.post('/api/worldboss/cancel', requireUser, (req, res) => runWorldBossMutation(req, res, async user => {
    if (!user.field || !user.field.worldBoss || !user.field.skillSelecting) return { ok: false, message: '❌ 취소할 스킬 선택이 없습니다.', state: buildWorldBossState(user) };
    rpgenius.forceLeaveWorldBoss(user);
    user.pendingAction = null;
    await user.save();
    return { ok: true, message: '월드보스 스킬 선택을 취소했습니다. 사용한 도전 기회는 반환되지 않습니다.', state: buildWorldBossState(user) };
}));

server.post('/api/worldboss/attack', requireUser, (req, res) => runWorldBossMutation(req, res, async user => {
    if (!user.field || !user.field.worldBoss || user.field.skillSelecting) return { ok: false, message: '❌ 월드보스 전투 중이 아닙니다.', state: buildWorldBossState(user) };
    const before = captureWorldBossAction(user);
    const message = await rpgenius.useBasicAttackInField(user);
    await user.save({ defer: true });
    return buildWorldBossActionResult(user, before, message, 'attack');
}));

server.post('/api/worldboss/skill', requireUser, (req, res) => runWorldBossMutation(req, res, async user => {
    if (!user.field || !user.field.worldBoss || user.field.skillSelecting) return { ok: false, message: '❌ 월드보스 전투 중이 아닙니다.', state: buildWorldBossState(user) };
    const skillName = String(req.body && req.body.skillName || '').trim().slice(0, 80);
    if (!skillName) return { ok: false, message: '❌ 사용할 스킬을 선택해주세요.', state: buildWorldBossState(user) };
    const before = captureWorldBossAction(user);
    const message = await rpgenius.useSkillInField(user, skillName);
    await user.save({ defer: true });
    return buildWorldBossActionResult(user, before, message, 'skill', skillName);
}));

server.post('/api/worldboss/use-consumable', requireUser, (req, res) => runWorldBossMutation(req, res, async user => {
    if (!user.field || !user.field.worldBoss || user.field.skillSelecting) return { ok: false, message: '월드보스 전투 중이 아닙니다.', state: buildWorldBossState(user) };
    const itemId = Number(req.body && req.body.itemId);
    const items = rpgenius.getDataCache('Item', []), item = Number.isInteger(itemId) ? items[itemId] : null;
    const recoveryFuncs = item && item.type == '소모품' ? (item.use_func || []).filter(func => func && FIELD_POTION_TYPES.has(func.type)) : [];
    if (!item || recoveryFuncs.length == 0 || rpgenius.getInventoryItemCount(user, itemId) < 1) return { ok: false, message: '사용할 수 있는 물약이 없거나 부족합니다.', state: buildWorldBossState(user) };
    const before = captureWorldBossAction(user);
    const message = await rpgenius.useItem(user, item.name, 1);
    const state = buildWorldBossState(user);
    return {
        ok: !String(message).startsWith('❌'), message, state,
        event: combatEffects.annotateEvent({ action: 'consumable', itemId, itemName: item.name, recoveredHp: Math.max(0, Number(state.player.hp || 0) - before.playerHp), recoveredMp: Math.max(0, Number(state.player.mp || 0) - before.playerMp) })
    };
}));

server.post('/api/worldboss/claim', requireUser, (req, res) => runWorldBossMutation(req, res, async user => {
    const before = captureWorldBossAction(user);
    const message = await rpgenius.claimWorldBossRewards(user);
    await user.save();
    return { ok: !String(message).startsWith('❌'), message, rewards: getWorldBossActionRewards(user, before), state: buildWorldBossState(user) };
}));

// ===== PVP =====
pvp.configure({ serializeCard, getCharacterSprite: getHFieldCharacterSprite, getItemAssets: getItemDisplayAssets });

async function runPvpMutation(req, res, mutate) {
    try {
        const seed = await rpgenius.getRPGUserByName(req.session.name);
        if (!seed) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const payload = await rpgenius.enqueueFieldAction(seed, async () => {
            const user = await rpgenius.getRPGUserByName(req.session.name);
            if (!user) throw new Error('유저를 찾을 수 없습니다.');
            return mutate(user);
        });
        res.json(payload);
    } catch (e) {
        console.error('pvp action error:', e);
        res.status(500).json({ error: e && e.message == '유저를 찾을 수 없습니다.' ? e.message : '서버 오류' });
    }
}

server.get('/api/pvp', requireUser, (req, res) => runPvpMutation(req, res, async user => {
    const changed = await pvp.ensureDaily(user);
    // 방치된 전투는 대시보드 조회 시점에 시간 초과로 정리한다
    const current = pvp.ensurePvpState(user).battle;
    const before = current ? current.phase + ':' + current.seq : '';
    const battle = pvp.advanceBattle(user);
    const payload = await pvp.buildPvpOverview(user);
    if (changed || (battle && battle.phase + ':' + battle.seq != before)) await user.save();
    return payload;
}));

server.post('/api/pvp/refresh', requireUser, (req, res) => runPvpMutation(req, res, async user => {
    const result = await pvp.refreshOpponents(user);
    if (result.ok) await user.save();
    return result;
}));

server.post('/api/pvp/extra', requireUser, (req, res) => runPvpMutation(req, res, async user => {
    const result = await pvp.buyExtraPlay(user);
    if (result.ok) await user.save();
    return result;
}));

server.post('/api/pvp/defense', requireUser, (req, res) => runPvpMutation(req, res, async user => {
    const result = pvp.saveDefense(user, req.body || {});
    if (result.ok) await user.save();
    return result;
}));

server.post('/api/pvp/battle/start', requireUser, (req, res) => runPvpMutation(req, res, async user => {
    const result = await pvp.startBattle(user, String(req.body && req.body.opponent || '').trim().slice(0, 40));
    if (result.ok) await user.save();
    return result;
}));

// 전투 조회는 항상 AI 행동을 먼저 따라잡는다. 상태가 실제로 진행된 경우에만 저장한다.
server.get('/api/pvp/battle', requireUser, (req, res) => runPvpMutation(req, res, async user => {
    const current = pvp.ensurePvpState(user).battle;
    const before = current ? current.phase + ':' + current.seq : '';
    const battle = pvp.advanceBattle(user);
    if (battle && battle.phase + ':' + battle.seq != before) await user.save();
    return pvp.buildBattleView(user, req.query && req.query.since);
}));

server.post('/api/pvp/battle/attack', requireUser, (req, res) => runPvpMutation(req, res, async user => {
    const result = pvp.playerAttack(user);
    await user.save();
    return result;
}));

server.post('/api/pvp/battle/skill', requireUser, (req, res) => runPvpMutation(req, res, async user => {
    const result = pvp.playerSkill(user, String(req.body && req.body.skillName || '').trim().slice(0, 80));
    await user.save();
    return result;
}));

server.post('/api/pvp/battle/defend', requireUser, (req, res) => runPvpMutation(req, res, async user => {
    const result = pvp.playerDefend(user);
    await user.save();
    return result;
}));

server.post('/api/pvp/battle/forfeit', requireUser, (req, res) => runPvpMutation(req, res, async user => {
    const result = pvp.forfeit(user);
    await user.save();
    return result;
}));

server.post('/api/pvp/battle/close', requireUser, (req, res) => runPvpMutation(req, res, async user => {
    const result = pvp.closeBattle(user);
    await user.save();
    return result;
}));

// ===== 포인트 충전 =====
const POINT_CHARGE_MIN = 50;
const POINT_CHARGE_NOTICE_CHANNEL_ID = '18436121437302863';

async function addSupabaseUserBalance(nickname, delta) {
    const { data, error } = await supabaseP.from('users').select('balance').eq('nickname', nickname).maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("'" + nickname + "' 계정을 찾을 수 없습니다.");
    const next = Number(data.balance || 0) + delta;
    const { error: updErr } = await supabaseP.from('users').update({ balance: next }).eq('nickname', nickname);
    if (updErr) throw updErr;
    return next;
}

async function addSupabaseCompanyBalance(name, delta) {
    const { data, error } = await supabaseP.from('companies').select('balance').eq('name', name).maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("'" + name + "' 회사를 찾을 수 없습니다.");
    const { error: updErr } = await supabaseP.from('companies').update({ balance: Number(data.balance || 0) + delta }).eq('name', name);
    if (updErr) throw updErr;
}

async function appendPointLog(entry) {
    await rpgenius.loadRpgeniusDataEntry('PointLogs').catch(() => {});
    const cached = rpgenius.getDataCache('PointLogs', []);
    const logs = Array.isArray(cached) ? cached.slice() : [];
    logs.push(entry);
    while (logs.length > 100) logs.shift();
    await rpgenius.saveRpgeniusDataEntry('PointLogs', logs);
}

// rpgenius_user name → supabase users nickname 치환 (NameMatch 데이터에 키가 있을 때만)
async function resolveStoreNickname(name) {
    await rpgenius.loadRpgeniusDataEntry('NameMatch').catch(() => {});
    const map = rpgenius.getDataCache('NameMatch', {}) || {};
    return (typeof map[name] === 'string' && map[name]) ? map[name] : name;
}

server.post('/api/point/charge', requireUser, async (req, res) => {
    if (!supabaseP) return res.status(503).json({ error: '충전 기능이 설정되지 않았습니다.' });
    const amount = Math.floor(Number(req.body && req.body.amount));
    if (!Number.isFinite(amount) || amount < POINT_CHARGE_MIN) {
        return res.status(400).json({ error: '최소 ' + POINT_CHARGE_MIN + 'P부터 충전할 수 있습니다.' });
    }
    const nickname = req.session.name;
    // 중간 실패 시 역순으로 실행되는 보상(rollback) 스택
    const rollback = [];
    try {
        const accountUser = await rpgenius.getRPGUserByName(nickname);
        if (!accountUser) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const accountName = accountUser.accountName || accountUser.name;
        const storeNickname = await resolveStoreNickname(accountName);
        const { data: acc, error: accErr } = await supabaseP.from('users').select('balance').eq('nickname', storeNickname).maybeSingle();
        if (accErr) throw accErr;
        if (!acc) return res.status(404).json({ error: '연동된 계정을 찾을 수 없습니다.' });
        const balance = Number(acc.balance || 0);
        if (balance < amount) return res.status(400).json({ error: '잔액이 부족합니다. (보유 ' + balance.toLocaleString('ko-KR') + ')' });

        const lotto = Math.max(1, Math.floor(amount * 0.01));
        const company = Math.max(1, Math.floor(amount * 0.01));
        const remainder = amount - lotto - company;
        const kinder = Math.floor(remainder / 2);   // 유치원생
        const lukim = remainder - kinder;           // Lukim9 (잉여 포인트 포함)
        const storeBalance = balance - amount;

        // 1) 충전 계정 잔액 차감
        const { error: deductErr } = await supabaseP.from('users').update({ balance: storeBalance }).eq('nickname', storeNickname);
        if (deductErr) throw deductErr;
        rollback.push(() => supabaseP.from('users').update({ balance }).eq('nickname', storeNickname));

        // 2) 포인트 지급 (DynamoDB rpgenius_user)
        const user = await rpgenius.getRPGUserByName(nickname);
        if (!user) throw new Error('유저를 찾을 수 없습니다.');
        const prevPoint = Number(user.point || 0);
        const prevTotalPoint = Number(user.total_point || 0);
        user.point = prevPoint + amount;
        user.total_point = prevTotalPoint + amount;
        await user.save();
        const newPoint = Number(user.point || 0);
        rollback.push(async () => {
            user.point = prevPoint; user.total_point = prevTotalPoint;
            pointUsage.record(user, { amount, kind: 'adjustment', category: 'charge_cancel', action: 'charge_rollback', productName: '충전 실패 회수' });
            await user.save();
        });

        // 3) 차감액 분배 이체 (1% 로또기금 / 1% 익테봇 / 49% Lukim9 / 49% 유치원생)
        await addSupabaseUserBalance('로또기금', lotto);
        rollback.push(() => addSupabaseUserBalance('로또기금', -lotto));
        await addSupabaseCompanyBalance('익테봇', company);
        rollback.push(() => addSupabaseCompanyBalance('익테봇', -company));
        await addSupabaseUserBalance('Lukim9', lukim);
        rollback.push(() => addSupabaseUserBalance('Lukim9', -lukim));
        await addSupabaseUserBalance('유치원생', kinder);
        rollback.push(() => addSupabaseUserBalance('유치원생', -kinder));

        // 4) 충전 로그 기록 (최대 100건)
        await appendPointLog({ id: crypto.randomUUID(), nickname: accountName, characterName: nickname, amount, point: newPoint, lotto, company, lukim, kinder, at: new Date().toISOString() });

        // 5) 카카오 알림 (성공 후 best-effort, 실패해도 충전은 롤백하지 않음)
        sendKakaoNotice(POINT_CHARGE_NOTICE_CHANNEL_ID,
            '[ RPGenius 충전 ]\n' +
            '✅ ' + nickname + ' ' + amount.toLocaleString('ko-KR') + ' P 충전 완료\n' +
            '💰 포인트 상점 잔액: ' + storeBalance.toLocaleString('ko-KR') + ' P\n' +
            '💰 RPGenius 잔액: ' + newPoint.toLocaleString('ko-KR') + ' P\n' +
            '\n[ 포인트 분배 ]\n' +
            '- 로또기금: ' + lotto.toLocaleString('ko-KR') + ' P\n' +
            '- 익테봇: ' + company.toLocaleString('ko-KR') + ' P\n' +
            '- 유치원생: ' + kinder.toLocaleString('ko-KR') + ' P\n' +
            '- Lukim9: ' + lukim.toLocaleString('ko-KR') + ' P');

        res.json({ ok: true, point: newPoint, charged: amount });
    } catch (e) {
        console.error('point charge error:', e);
        for (const undo of rollback.reverse()) {
            try { await undo(); } catch (re) { console.error('point charge rollback failed:', re); }
        }
        res.status(500).json({ error: '충전에 실패하여 원래 상태로 복구했습니다.' });
    }
});

server.post('/api/combine', requireUser, serializeItemUse(async (req, res) => {
    try {
        const seed = await rpgenius.getRPGUserByName(req.session.name);
        if (!seed) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        await rpgenius.enqueueFieldAction(seed, async () => {
            const user = await rpgenius.getRPGUserByName(req.session.name);
            if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
            const block = rpgenius.getWebGameActionBlock(user) || getEquipmentActionBlockedReason(user);
            if (block) return res.status(409).json({ error: block });
            const numbers = Array.isArray(req.body && req.body.numbers) ? req.body.numbers.map(n => Number(n)) : [];
            if (req.body.version !== inventoryVersion(user, 'cards')) return res.status(409).json({ error: '카드 목록이 변경되었습니다. 조합 화면을 다시 열어주세요.' });
            const protectIndex = req.body && req.body.protectIndex != null ? Number(req.body.protectIndex) : null;
            const luckyRate = req.body && req.body.luckyRate != null ? Number(req.body.luckyRate) : null;
            const selection = rpgenius.getCardCombineSelection(user, numbers);
            if (selection.error) return res.status(400).json({ error: selection.error.replace(/^❌\s*/, '') });
            const pending = { type: '카드조합', numbers: selection.numbers };
            if (Number.isInteger(protectIndex) && protectIndex >= 0 && protectIndex < 3) {
                if (rpgenius.getProtectItemIdForCardStar(user, selection.star) == -1) return res.status(400).json({ error: '사용할 수 있는 보호 카드가 없습니다.' });
                pending.protectIndex = protectIndex;
            } else if (luckyRate != null && luckyRate > 0) {
                if (rpgenius.getLuckyItemIdForRate(user, luckyRate) == -1) return res.status(400).json({ error: '사용할 수 있는 럭키 카드가 없습니다.' });
                pending.luckyRate = luckyRate;
            }
            await rpgenius.stopFishingForCommand(user);
            user.pendingAction = pending;
            const message = rpgenius.runCardCombine(user);
            if (typeof message == 'string' && message.startsWith('❌')) {
                user.pendingAction = null;
                return res.status(400).json({ error: message.replace(/^❌\s*/, '') });
            }
            const cardsArr = user.inventory.card;
            const resultCard = serializeCard(cardsArr[cardsArr.length - 1], user);
            const success = !!(resultCard && Number(resultCard.star) > Number(selection.star));
            await user.save();
            res.json({ ok: true, message, success, resultCard, cards: buildCombineCards(user), meta: buildCombineMeta(user), profile: buildUserProfile(user) });
        });
    } catch (e) {
        console.error('combine error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
}));

function getEquipmentActionBlockedReason(user, action, noun) {
    const verb = action || '변경';
    const target = noun || '장비를';
    if (user && user.field && user.field.name) {
        return user.field.worldBoss ? '월드보스 전투 중에는 ' + target + ' ' + verb + '할 수 없습니다.' : '사냥 중에는 ' + target + ' ' + verb + '할 수 없습니다.';
    }
    const room = partyquest.getMyRoomSnapshot(user && user.name);
    if (room && room.state == 'inProgress') return '파티퀘스트 진행 중에는 ' + target + ' ' + verb + '할 수 없습니다.';
    return null;
}

server.post('/api/inventory/equipment/equip', requireUser, async (req, res) => {
    try {
        const number = Number(req.body && req.body.number);
        if (!Number.isInteger(number) || number < 1) return res.status(400).json({ error: '장비 번호가 올바르지 않습니다.' });
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const blockedReason = getEquipmentActionBlockedReason(user);
        if (blockedReason) return res.status(400).json({ error: blockedReason });
        const result = rpgenius.equipItemByNumber(user, number);
        if (String(result || '').startsWith('❌')) return res.status(400).json({ error: result.replace(/^❌\s*/, '') });
        await user.save();
        res.json({ ok: true, message: result, equipment: buildInventoryEquipment(user), profile: buildUserProfile(user) });
    } catch (e) {
        console.error('equipment equip error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/inventory/equipment/unequip', requireUser, async (req, res) => {
    try {
        const number = Number(req.body && req.body.number);
        if (!Number.isInteger(number) || number < 1) return res.status(400).json({ error: '장비 번호가 올바르지 않습니다.' });
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const blockedReason = getEquipmentActionBlockedReason(user);
        if (blockedReason) return res.status(400).json({ error: blockedReason });
        const result = rpgenius.unequipEquipmentByNumber(user, number);
        if (String(result || '').startsWith('❌')) return res.status(400).json({ error: result.replace(/^❌\s*/, '') });
        await user.save();
        res.json({ ok: true, message: result, equipment: buildInventoryEquipment(user), profile: buildUserProfile(user) });
    } catch (e) {
        console.error('equipment unequip error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/cards/equip-main', requireUser, async (req, res) => {
    try {
        const number = Number(req.body && req.body.number);
        if (!Number.isInteger(number) || number < 1) return res.status(400).json({ error: '카드 번호가 올바르지 않습니다.' });
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const blockedReason = getEquipmentActionBlockedReason(user, '장착', '카드를');
        if (blockedReason) return res.status(400).json({ error: blockedReason });
        const result = rpgenius.equipMainCharacterCard(user, number);
        if (String(result || '').startsWith('❌')) return res.status(400).json({ error: result.replace(/^❌\s*/, '') });
        await user.save();
        res.json({ ok: true, message: result, profile: buildUserProfile(user) });
    } catch (e) {
        console.error('card equip-main error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/cards/slot/equip', requireUser, async (req, res) => {
    try {
        const number = Number(req.body && req.body.number);
        if (!Number.isInteger(number) || number < 1) return res.status(400).json({ error: '카드 번호가 올바르지 않습니다.' });
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const blockedReason = getEquipmentActionBlockedReason(user, '장착', '카드를');
        if (blockedReason) return res.status(400).json({ error: blockedReason });
        const result = rpgenius.equipCharacterCardSlot(user, number);
        if (String(result || '').startsWith('❌')) return res.status(400).json({ error: result.replace(/^❌\s*/, '') });
        await user.save();
        res.json({ ok: true, message: result, profile: buildUserProfile(user) });
    } catch (e) {
        console.error('card slot equip error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/cards/slot/remove', requireUser, async (req, res) => {
    try {
        const slot = Number(req.body && req.body.slot);
        if (!Number.isInteger(slot) || slot < 1) return res.status(400).json({ error: '슬롯 번호가 올바르지 않습니다.' });
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const blockedReason = getEquipmentActionBlockedReason(user, '해제', '카드를');
        if (blockedReason) return res.status(400).json({ error: blockedReason });
        const result = rpgenius.removeCharacterCardSlot(user, slot);
        if (String(result || '').startsWith('❌')) return res.status(400).json({ error: result.replace(/^❌\s*/, '') });
        await user.save();
        res.json({ ok: true, message: result, profile: buildUserProfile(user) });
    } catch (e) {
        console.error('card slot remove error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

// ===== 아바타 (카드 클릭 → 해금 아바타 장착/해제) =====

// source: 'main' | 'slot'(number=슬롯 1-base) | 'inv'(number=인벤토리 1-base)
function resolveUserCardRef(user, source, number) {
    if (source == 'main') {
        return user.main_card && typeof user.main_card.id != 'undefined' ? user.main_card : null;
    }
    const idx = Number(number);
    if (!Number.isInteger(idx) || idx < 1) return null;
    let card = null;
    if (source == 'slot') card = Array.isArray(user.card_slot) ? user.card_slot[idx - 1] : null;
    else if (source == 'inv') card = user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card[idx - 1] : null;
    return card && typeof card.id != 'undefined' ? card : null;
}

function buildAvatarStatLines(fashion) {
    const lines = [];
    const option = fashion && fashion.option || {};
    Object.keys(option.stat || {}).forEach(key => {
        lines.push((PROFILE_STAT_LABELS[key] || key) + ' +' + comma(Number(option.stat[key] || 0)));
    });
    Object.keys(option.plusStat || {}).forEach(key => {
        lines.push((PROFILE_STAT_LABELS[key] || key) + ' +' + (Math.round(Number(option.plusStat[key] || 0) * 1000) / 10) + '%');
    });
    return lines;
}

// 아바타의 상점 판매 정보: 전 카테고리에서 type '아바타' 항목을 찾아 실시간 가격·품절 여부를 반환.
// '아바타' 카테고리를 우선 탐색하고, 여러 곳에서 팔리면 구매 가능한 항목을 우선한다.
function findAvatarShopListing(user, avatarName, now) {
    const shops = rpgenius.getDataCache('Shop', {}) || {};
    const types = Object.keys(shops).sort((a, b) => (a === '아바타' ? -1 : 0) - (b === '아바타' ? -1 : 0));
    const matches = [];
    for (const shopType of types) {
        const list = Array.isArray(shops[shopType]) ? shops[shopType] : [];
        list.forEach((entry, index) => {
            if (!entry || entry.type != '아바타' || String(entry.fashion || '').trim() != avatarName) return;
            const { limits, remaining } = rpgenius.getShopRemainingLimits(user, shopType, index, entry, now);
            const soldOut = (typeof limits.global == 'number' && remaining.global <= 0)
                || (typeof limits.max == 'number' && remaining.max <= 0)
                || (typeof limits.daily == 'number' && remaining.daily <= 0)
                || (typeof limits.weekly == 'number' && remaining.weekly <= 0)
                || (typeof limits.monthly == 'number' && remaining.monthly <= 0);
            const price = buildShopPriceDisplay(entry.price || { goods: 'point', amount: 0 });
            price.iconUrl = price.iconUrl || price.imgUrl || null;
            matches.push({ shopType, index, shopId: entry.shopId, soldOut, price });
        });
    }
    return matches.find(m => !m.soldOut) || matches[0] || null;
}

function getAvatarMediaUrls(card, option) {
    const character = readJson(CHARACTER_CARDS_PATH, [])[card.id];
    if (!character) return { portraitUrl: null, cutsceneUrl: null };
    const name = getHFieldSpritePart(character.name), skin = getHFieldSpritePart(option.key);
    // 전투에서 쓰는 해당 스킨의 전신만 전시한다. 카드용 인물 레이어나 기본 외형으로 대체하지 않는다.
    const types = card.type === '각성' ? ['각성', '일반', '전직'] : ['일반', '전직'];
    const candidates = types.flatMap(type => [name + '__' + type + '__' + skin + '.png', path.join(name, type + '__' + skin + '.png')]);
    const sprite = candidates.find(file => fs.existsSync(path.join(RPG_UI_PATH, '필드', '캐릭터', file)));
    const portraitUrl = avatarRoutes.portrait(option.name) || (sprite ? getGeneralFieldAssetUrl(path.join('필드', '캐릭터', sprite)) : null);
    const cutscene = '유니크아바타/컷씬/' + character.name + '.webp';
    return { portraitUrl, cutsceneUrl: option.grade === '유니크' && fs.existsSync(path.join(RPG_UI_PATH, cutscene)) ? getGeneralFieldAssetUrl(cutscene) : null };
}

server.get('/api/cards/avatars', requireUser, async (req, res) => {
    try {
        const source = String(req.query.source || '');
        await rpgenius.loadRpgeniusDataEntry('ShopState'); // 선착순(global) 잔여 수량 실시간 반영
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const card = resolveUserCardRef(user, source, req.query.number);
        if (!card) return res.status(400).json({ error: '카드를 찾을 수 없습니다.' });
        const now = new Date();
        const avatars = rpgenius.getAvatarOptionsForCard(user, card).map(option => ({
            name: option.name,
            grade: option.grade,
            unlocked: option.unlocked,
            equipped: option.equipped,
            requireStar: option.requireStar,
            requireStarText: (option.requireStar + 1) + '성',
            starOk: option.starOk,
            statApplied: option.statApplied,
            ownedCount: option.ownedCount,
            instances: option.instances,
            ...getAvatarMediaUrls(card, option),
            uniqueOptions: option.grade === '유니크' ? require('./unique_avatar').OPTIONS.map(({ id, label }) => ({ id, label })) : [],
            selectedAvatarId: option.statApplied ? card.statAvatarId : card.avatarId,
            statLines: buildAvatarStatLines(option.fashion),
            imageUrl: getCardImageUrl({ id: Number(card.id), star: Number(card.star || 0), type: card.type || '일반', skin: option.name, specter: card.specter, awakeningSpecter: card.awakeningSpecter, berserkSpecter: card.berserkSpecter }, user),
            shop: findAvatarShopListing(user, option.key, now)
        }));
        res.json({ avatars, current: avatars.find(a => a.equipped)?.name || '' });
    } catch (e) {
        console.error('card avatars error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/cards/avatar', requireUser, async (req, res) => {
    try {
        const source = String((req.body && req.body.source) || '');
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        return await rpgenius.enqueueFieldAction(user, async () => {
        const card = resolveUserCardRef(user, source, req.body && req.body.number);
        if (!card) return res.status(400).json({ error: '카드를 찾을 수 없습니다.' });
        const blockedReason = getEquipmentActionBlockedReason(user, '변경', '아바타를') || (user.pvp?.battle && user.pvp.battle.phase !== 'ended' ? '대전 중에는 아바타를 변경할 수 없습니다.' : null);
        if (blockedReason) return res.status(400).json({ error: blockedReason });
        const statsOnly = !!(req.body && req.body.statsOnly);
        const error = statsOnly
            ? rpgenius.applyAvatarStatsOnCard(user, card, (req.body && req.body.name) || '', req.body.avatarId)
            : rpgenius.equipAvatarOnCard(user, card, (req.body && req.body.name) || '', req.body.avatarId);
        if (error) return res.status(400).json({ error });
        await user.save();
        res.json({ ok: true, profile: buildUserProfile(user) });
        });
    } catch (e) {
        console.error('card avatar equip error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

const avatarRoutes = require('./avatar_routes').registerAvatarRoutes(server, {
    rpg: rpgenius, requireUser, characters: readJson(CHARACTER_CARDS_PATH, []), assets: getAvatarDisplayAssets,
    cardImage: getCardImageUrl, itemImage: getItemIconUrl, uiImage: getGeneralFieldAssetUrl, profile: buildUserProfile,
    blocked: user => rpgenius.getWebGameActionBlock(user) || getEquipmentActionBlockedReason(user, '합성하거나 옵션을 변경', '아바타를') || (user.pvp?.battle && user.pvp.battle.phase !== 'ended' ? '대전 중에는 이용할 수 없습니다.' : null)
});

// ===== 장착 프리셋 =====
// 기존 2~5번 슬롯의 가격 수치는 유지하고 재화만 가넷으로 통일한다.
// 추가 슬롯은 기존 최고 가격인 500가넷에서 더 높아지지 않는다.
const PRESET_UNLOCK_COSTS = Array.from({ length: rpgenius.PRESET_SLOT_COUNT }, (_, i) => i ? { currency: 'garnet', amount: [0, 100, 100, 300, 500][i] ?? 500 } : null);
const PRESET_TYPE_LABELS = { weapon: '무기', hat: '모자', armor: '갑옷', pants: '하의', shoes: '신발', accessory: '장신구', support: '보조', artifact: '아티팩트' };

function getUnlockedPresetSlots(user) {
    return Math.max(1, Math.min(rpgenius.PRESET_SLOT_COUNT, Number(user.presetSlotsUnlocked || 1)));
}

function buildPresetPayload(user) {
    const presets = rpgenius.getUserPresets(user);
    const linkedCards = (mainCard, links) => rpgenius.getCharacterSlots({ ...user, main_card: mainCard }, links).flatMap(slot => slot.member ? [{
        ...serializeCard(slot.member.main_card, rpgenius.getCharacterStore().hydrate(slot.member)),
        slotCharacterId: slot.member.id, slotCharacterName: slot.member.name, slotCharacterLevel: slot.member.level
    }] : []);
    // 장비는 인벤토리 탭과 동일한 리치 직렬화(스탯/잠재/패시브 포함)를 uid로 매칭해 재사용
    const rich = buildInventoryEquipment(user);
    const richByUid = new Map(rich.filter(e => e.uid).map(e => [e.uid, e]));
    const views = presets.map(preset => {
        const view = rpgenius.resolvePresetForView(user, preset);
        if (!view) return null;
        const mainCard = view.mainCard ? serializeCard(view.mainCard, user) : null;
        const slotCards = user.accountId ? linkedCards(view.mainCard || user.main_card, preset.slotCharacterLinks || []) : view.slotCards.map(card => serializeCard(card, user)).filter(Boolean);
        // 장신구는 저장할 때의 칸 순서(slotKey)대로 보여 준다.
        const equipment = view.equipment.map(entry => {
            const found = entry.equip && richByUid.get(entry.equip.uid);
            return found ? Object.assign({}, found, { slotKey: entry.slotKey != null ? String(entry.slotKey) : null }) : null;
        }).filter(Boolean);
        return {
            name: (preset && preset.name) || null,
            savedAt: view.savedAt,
            mainCard,
            slotCards,
            equipment,
            // 저장한 뒤 분해, 거래 등으로 없어진 품목 수
            missing: Math.max(0, (preset.equipment || []).length - equipment.length) + (preset.mainCard && !mainCard ? 1 : 0) + Math.max(0, (user.accountId ? preset.slotCharacterLinks || [] : preset.slotCards || []).filter(Boolean).length - slotCards.length)
        };
    });
    // 지금 장착한 상태. 화면이 프리셋과 비교해 바뀔 칸을 표시한다.
    const current = {
        mainCard: user.main_card && typeof user.main_card.id != 'undefined' ? serializeCard(user.main_card, user) : null,
        slotCards: user.accountId ? linkedCards(user.main_card, user.slotCharacterLinks) : rpgenius.getCharacterSlotCards(user).map(card => serializeCard(card, user)).filter(Boolean),
        equipment: rich.filter(e => e.equipped)
    };
    return {
        ok: true,
        slotCount: rpgenius.PRESET_SLOT_COUNT,
        unlocked: getUnlockedPresetSlots(user),
        costs: PRESET_UNLOCK_COSTS.map(c => c && {
            currency: c.currency,
            amount: c.amount,
            label: c.currency == 'garnet' ? comma(c.amount) + ' 가넷' : comma(c.amount) + 'P',
            iconUrl: getItemImageUrl('화폐', c.currency == 'garnet' ? '가넷.png' : '포인트.png')
        }),
        garnet: Number(user.garnet || 0),
        point: Number(user.point || 0),
        accessorySlots: Number(user.maxAccessory || 3),
        cardSlots: user.accountId ? 5 : Number(user.maxCardSlot || 5),
        current,
        presets: views
    };
}

server.get('/api/presets', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        res.json(buildPresetPayload(user));
    } catch (e) {
        console.error('presets status error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/presets/save', requireUser, async (req, res) => {
    try {
        const slot = Number(req.body && req.body.slot);
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        if (!Number.isInteger(slot) || slot < 0 || slot >= getUnlockedPresetSlots(user)) return res.status(400).json({ error: '사용할 수 없는 프리셋 슬롯입니다.' });
        rpgenius.saveUserPreset(user, slot);
        await user.save();
        res.json(buildPresetPayload(user));
    } catch (e) {
        console.error('presets save error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/presets/apply', requireUser, async (req, res) => {
    try {
        const slot = Number(req.body && req.body.slot);
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        if (!Number.isInteger(slot) || slot < 0 || slot >= getUnlockedPresetSlots(user)) return res.status(400).json({ error: '사용할 수 없는 프리셋 슬롯입니다.' });
        const blockedReason = getEquipmentActionBlockedReason(user, '변경', '장비를');
        if (blockedReason) return res.status(400).json({ error: blockedReason });
        const result = rpgenius.applyUserPreset(user, slot);
        if (result.error) return res.status(400).json({ error: result.error });
        await user.save();
        res.json(Object.assign(buildPresetPayload(user), { warnings: result.warnings || [], profile: buildUserProfile(user) }));
    } catch (e) {
        console.error('presets apply error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/presets/rename', requireUser, async (req, res) => {
    try {
        const slot = Number(req.body && req.body.slot);
        const name = String((req.body && req.body.name) || '').trim();
        if (name.length > 12) return res.status(400).json({ error: '이름은 12자 이하로 입력해주세요.' });
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        if (!Number.isInteger(slot) || slot < 0 || slot >= getUnlockedPresetSlots(user)) return res.status(400).json({ error: '사용할 수 없는 프리셋 슬롯입니다.' });
        const presets = rpgenius.getUserPresets(user);
        if (!presets[slot]) return res.status(400).json({ error: '저장된 프리셋이 없습니다.' });
        presets[slot].name = name || null;
        await user.save();
        res.json(buildPresetPayload(user));
    } catch (e) {
        console.error('presets rename error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/presets/unlock', requireUser, serializeItemUse(async (req, res) => {
    try {
        const slot = Number(req.body && req.body.slot);
        const seed = await rpgenius.getRPGUserByName(req.session.name);
        if (!seed) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        await rpgenius.enqueueFieldAction(seed, async () => {
            const user = await rpgenius.getRPGUserByName(req.session.name);
            const unlocked = getUnlockedPresetSlots(user);
            if (!Number.isInteger(slot) || slot < 1 || slot >= rpgenius.PRESET_SLOT_COUNT || slot > unlocked) return res.status(400).json({ error: '슬롯은 순서대로 해금할 수 있습니다.' });
            // 슬롯 번호 자체를 재시도 키로 사용한다. 저장 재시도 시 중복 차감하지 않는다.
            if (slot === unlocked) {
                const cost = PRESET_UNLOCK_COSTS[slot];
                if (Number(user.garnet || 0) < cost.amount) return res.status(400).json({ error: '가넷이 부족합니다. (' + comma(cost.amount) + ' 가넷 필요)' });
                user.garnet = Number(user.garnet || 0) - cost.amount;
                user.presetSlotsUnlocked = slot + 1;
            }
            const saved = await user.save();
            if (!saved?.success) return res.status(503).json({ error: '저장을 확인하지 못했습니다. 다시 누르면 추가 소모 없이 저장을 재시도합니다.' });
            res.json(buildPresetPayload(user));
        });
    } catch (e) {
        console.error('presets unlock error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
}));

// ===== 봉인된 자물쇠 =====
const LOCKBOX_ITEM_NAME = '봉인된 자물쇠';

function buildLockboxKeys(user) {
    const items = rpgenius.getDataCache('Item', []);
    const id = items.findIndex(item => item && item.name === '지니어스의 열쇠');
    return { keyCount: id < 0 ? 0 : rpgenius.getInventoryItemCount(user, id), keyIconUrl: id < 0 ? null : getItemIconUrl(items[id]) };
}

server.get('/api/lockbox', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        res.json(buildLockboxKeys(user));
    } catch (e) {
        console.error('lockbox keys error:', e);
        res.status(500).json({ error: '열쇠 수량을 불러오지 못했습니다.' });
    }
});

server.post('/api/inventory/lockbox-check', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const count = Number(req.body && req.body.count) || 1;
        if (![1, 10].includes(count)) return res.status(400).json({ error: '잘못된 요청입니다.' });
        const err = rpgenius.getLockboxOpenError(user, count);
        return res.json(err ? { ok: false, error: err } : { ok: true });
    } catch (e) {
        console.error('lockbox check error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/inventory/use-lockbox', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const count = Number(req.body && req.body.count) || 1;
        if (![1, 10].includes(count)) return res.status(400).json({ error: '잘못된 요청입니다.' });
        const out = rpgenius.openSealedLockbox(user, count);
        if (out.error) return res.status(400).json({ error: out.error });
        await user.save();
        const enrich = r => buildRewardSummaryDisplay({ [r.key]: { label: r.name, count: r.count } })[0];
        const opens = out.opens.map(o => ({ main: o.main.map(enrich), bonus: o.bonus.map(enrich) }));
        res.json({ ok: true, opens, ...buildLockboxKeys(user) });
    } catch (e) {
        console.error('lockbox error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

// ===== 잠재능력 =====

server.post('/api/potential/awaken', requireUser, async (req, res) => {
    try {
        const number = Number(req.body && req.body.number);
        if (!Number.isInteger(number) || number < 1) return res.status(400).json({ error: '장비 번호가 올바르지 않습니다.' });
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const blocked = getEquipmentActionBlockedReason(user, '변경');
        if (blocked) return res.status(400).json({ error: blocked });
        const out = rpgenius.webAwakenPotential(user, number);
        if (out.error) return res.status(400).json({ error: out.error });
        await user.save();
        res.json({ ok: true, equipment: buildInventoryEquipment(user), profile: buildUserProfile(user) });
    } catch (e) {
        console.error('potential awaken error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.get('/api/artifact/:uid', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const entry = rpgenius.getAllUserEquipments(user).find(entry => entry.equip.type === 'artifact' && entry.equip.uid === req.params.uid);
        if (!entry) return res.status(404).json({ error: '소유한 아티팩트를 찾을 수 없습니다.' });
        res.json({ artifact: rpgenius.getArtifactView(user, entry.equip) });
    } catch (error) { res.status(500).json({ error: '아티팩트 정보를 불러오지 못했습니다.' }); }
});
server.post('/api/artifact/reroll', requireUser, async (req, res) => {
    try {
        const out = await rpgenius.rerollArtifactForUser(req.session.name, req.body.uid, req.body.locks);
        if (out.error) return res.status(400).json({ error: out.error });
        res.json({ ok: true, cost: out.cost, artifact: out.artifact, equipment: buildInventoryEquipment(out.user), profile: buildUserProfile(out.user) });
    } catch (error) { console.error('[artifact]', error); res.status(500).json({ error: '아티팩트 재설정에 실패했습니다.' }); }
});
function buildPotentialRerollInfo(user, number) {
    const auto = rpgenius.getPotentialAutoView(user);
    const pending = user.pendingAction?.type === '잠재능력재설정확인' ? user.pendingAction : null;
    // 다른 화면에서 장비가 이동·제거되어도 보관된 결과를 확인하고 이전 유지를 선택할 수 있다.
    if (auto && !auto.number) {
        number = Number.isInteger(number) && number > 0 ? number : 1;
        return { ok: true, number, auto, gold: auto.gold, current: auto.current,
            targetOptions: auto.targetOptions, equipment: { number, name: '대상 장비를 찾을 수 없음' } };
    }
    if (auto?.number) number = auto.number;
    else if (pending) number = pending.targetUid ? rpgenius.getAllUserEquipments(user).findIndex(entry => entry.equip.uid === pending.targetUid) + 1 : pending.number;
    const target = rpgenius.getAllUserEquipments(user)[number - 1];
    const original = target?.equip.potential;
    let out;
    try {
        if (auto && target && user.potentialAuto.candidate) target.equip.potential = user.potentialAuto.candidate;
        out = rpgenius.getPotentialRerollInfo(user, number);
    } finally { if (target) target.equip.potential = original; }
    if (out.error && !auto) return out;
    if (out.error) out = { ok: true, gold: auto.gold, current: auto.current };
    if (auto) out.targetOptions = auto.targetOptions;
    const items = rpgenius.getDataCache('Item', []) || [];
    const iconByName = name => { const d = items.find(it => it && it.name === name); return d ? getItemIconUrl(d) : null; };
    out.jewelIcons = { jewel: iconByName('쥬얼'), white: iconByName('화이트 쥬얼') };
    out.goldIcon = SHOP_CURR_IMG.gold;
    out.number = number;
    out.equipment = buildInventoryEquipment(user).find(entry => entry.number === number);
    out.auto = auto;
    out.pendingResult = pending ? rpgenius.getPotentialRerollResult(user, pending) : null;
    return out;
}

server.get('/api/potential/reroll-info/:number', requireUser, async (req, res) => {
    try {
        const number = Number(req.params.number);
        if (!Number.isInteger(number) || number < 1) return res.status(400).json({ error: '장비 번호가 올바르지 않습니다.' });
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const out = buildPotentialRerollInfo(user, number);
        if (out.error) return res.status(400).json({ error: out.error });
        res.json(out);
    } catch (e) {
        console.error('potential reroll-info error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/potential/reroll', requireUser, async (req, res) => {
    try {
        const number = Number(req.body && req.body.number);
        if (!Number.isInteger(number) || number < 1) return res.status(400).json({ error: '장비 번호가 올바르지 않습니다.' });
        const jewel = ['none', 'jewel', 'white'].includes(req.body && req.body.jewel) ? req.body.jewel : 'none';
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const blocked = getEquipmentActionBlockedReason(user, '변경');
        if (blocked) return res.status(400).json({ error: blocked });
        const out = rpgenius.webRerollPotential(user, number, jewel);
        if (out.error) return res.status(400).json({ error: out.error });
        await rpgenius.commitProtectedUserChange(user, ['gold', 'inventory', 'equipments', 'pendingAction']);
        res.json(out);
    } catch (e) {
        console.error('potential reroll error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/potential/reroll/confirm', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const blocked = getEquipmentActionBlockedReason(user, '변경');
        if (blocked) return res.status(400).json({ error: blocked });
        const result = rpgenius.confirmPotentialReroll(user);
        if (String(result || '').startsWith('❌')) return res.status(400).json({ error: result.replace(/^❌\s*/, '') });
        await rpgenius.commitProtectedUserChange(user, ['inventory', 'equipments', 'pendingAction']);
        res.json({ ok: true, equipment: buildInventoryEquipment(user), profile: buildUserProfile(user) });
    } catch (e) {
        console.error('potential reroll confirm error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/potential/reroll/cancel', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        // 웹은 비교 화면에서 명시적으로 '이전 유지'를 선택하므로 강제 취소
        const result = rpgenius.cancelPotentialReroll(user, true);
        if (String(result || '').startsWith('❌')) return res.status(400).json({ error: result.replace(/^❌\s*/, '') });
        await rpgenius.commitProtectedUserChange(user, ['pendingAction']);
        res.json({ ok: true, equipment: buildInventoryEquipment(user), profile: buildUserProfile(user) });
    } catch (e) {
        console.error('potential reroll cancel error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

for (const action of ['start', 'step', 'stop', 'finish']) server.post('/api/potential/auto/' + action, requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const input = req.body || {};
        const blocked = getEquipmentActionBlockedReason(user, '변경');
        if (blocked && (action === 'start' || action === 'finish' && input.choice === 'apply')) return res.status(400).json({ error: blocked });
        const number = user.potentialAuto ? rpgenius.getAllUserEquipments(user).findIndex(entry => entry.equip.uid === user.potentialAuto.targetUid) + 1 : Number(input.number);
        let out;
        if (action === 'start') out = rpgenius.startPotentialAuto(user, input);
        if (action === 'step') out = blocked ? rpgenius.stopPotentialAuto(user, input.id, 'error') : rpgenius.stepPotentialAuto(user, input.id, input.expectedRolls, input.batchSize);
        if (action === 'stop') out = rpgenius.stopPotentialAuto(user, input.id);
        if (action === 'finish') out = rpgenius.finishPotentialAuto(user, input.id, input.choice);
        if (out.error) return res.status(400).json(out);
        await rpgenius.commitProtectedUserChange(user, ['gold', 'inventory', 'equipments', 'potentialAuto']);
        if (action === 'finish') return res.json({ ok: true, equipment: buildInventoryEquipment(user), profile: buildUserProfile(user) });
        // 진행 중에는 바뀐 재화만 전달한다. 장비 목록과 목표 목록을 매 회차 다시 만들지 않는다.
        res.json({ ...out, info: action === 'step' ? { gold: out.gold, jewels: out.jewels } : buildPotentialRerollInfo(user, number) });
    } catch (error) {
        console.error('[potential auto]', error.name);
        res.status(409).json({ error: '재설정 결과를 저장하지 못했거나 보유 정보가 변경되었습니다. 다시 불러와주세요.' });
    }
});

// ===== 장비 강화 =====

server.get('/api/equipment/upgrade/preview/:number', requireUser, async (req, res) => {
    try {
        const number = Number(req.params.number);
        if (!Number.isInteger(number) || number < 1) return res.status(400).json({ error: '장비 번호가 올바르지 않습니다.' });
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const blockedReason = getEquipmentActionBlockedReason(user, '강화');
        if (blockedReason) return res.status(400).json({ error: blockedReason });
        res.json(buildEquipmentUpgradePreview(user, number));
    } catch (e) {
        console.error('upgrade preview error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/equipment/upgrade/run', requireUser, async (req, res) => {
    try {
        const number = Number(req.body && req.body.number);
        if (!Number.isInteger(number) || number < 1) return res.status(400).json({ error: '장비 번호가 올바르지 않습니다.' });
        const rawProtectLevel = req.body && req.body.protectLevel;
        const protectLevel = ['none', 'basic', 'advanced', 'blessed'].includes(rawProtectLevel) ? rawProtectLevel : undefined;
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const blockedReason = getEquipmentActionBlockedReason(user, '강화');
        if (blockedReason) return res.status(400).json({ error: blockedReason });
        // set pendingAction then run
        const preview = buildEquipmentUpgradePreview(user, number);
        if (preview.error) return res.status(400).json({ error: preview.error });
        if (!preview.canUpgrade) return res.status(400).json({ error: preview.blockReason || '강화할 수 없습니다.' });
        // manually set pendingAction
        const selected = rpgenius.getEquipmentByNumber(user, number);
        const type = selected.equip.type || selected.type;
        // capture pre-upgrade state to compute the actual applied stat changes
        const beforeEquip = rpgenius.getEquipmentData(type, selected.equip.id);
        const beforeLevel = Number(selected.equip.level || 0);
        const beforeStats = rpgenius.getEquipmentStatsAtLevel(beforeEquip, beforeLevel);
        const beforePlus = rpgenius.getEquipmentPlusStatsAtLevel(beforeEquip, beforeLevel);
        const beforeId = selected.equip.id;
        user.pendingAction = { type: '장비강화', number, equipmentType: type, free: false, protectLevel };
        const result = rpgenius.runEquipmentUpgrade(user);
        await user.save();
        const resultKind = getUpgradeResultKind(result);
        // compute actual stat changes that were applied (skip when item was destroyed/lost)
        let appliedDiffs = [];
        let levelAfter = null;
        if (resultKind !== 'destroy') {
            const afterSel = rpgenius.getEquipmentByNumber(user, number);
            if (afterSel && afterSel.equip.id === beforeId) {
                const afterLevel = Number(afterSel.equip.level || 0);
                levelAfter = afterLevel;
                const afterStats = rpgenius.getEquipmentStatsAtLevel(beforeEquip, afterLevel);
                const afterPlus = rpgenius.getEquipmentPlusStatsAtLevel(beforeEquip, afterLevel);
                appliedDiffs = buildStatDiffs(beforeStats, afterStats, beforePlus, afterPlus);
            }
        }
        res.json({
            ok: true,
            message: result,
            resultKind,
            levelBefore: beforeLevel,
            levelAfter,
            appliedDiffs,
            equipment: buildInventoryEquipment(user),
            profile: buildUserProfile(user),
            preview: buildEquipmentUpgradePreview(user, number)
        });
    } catch (e) {
        console.error('upgrade run error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

function getUpgradeResultKind(msg) {
    if (!msg) return 'unknown';
    if (msg.includes('막았습니다') || msg.includes('보호권으로')) return 'protected';
    if (msg.includes('대성공')) return 'great';
    if (msg.includes('성공')) return 'success';
    if (msg.includes('파괴')) return 'destroy';
    if (msg.includes('실패') || msg.includes('하락')) return 'down';
    return 'fail';
}

function buildEquipmentUpgradePreview(user, number) {
    const selected = rpgenius.getEquipmentByNumber(user, number);
    if (!selected) return { error: '존재하지 않는 장비 번호입니다.' };
    if (selected.equip.locked) return { error: '잠긴 장비는 강화할 수 없습니다.' };
    const type = selected.equip.type || selected.type;
    const equipment = rpgenius.getEquipmentData(type, selected.equip.id);
    if (!equipment) return { error: '잘못된 장비 데이터입니다.' };
    if (!Array.isArray(equipment.upgrade) || equipment.upgrade.length === 0) return { error: '강화할 수 없는 장비입니다.' };
    const level = Number(selected.equip.level || 0);
    const maxLevel = rpgenius.getEquipmentMaxLevel(equipment);
    if (level >= maxLevel) return { error: '이미 최대 강화 단계입니다.' };
    const nextLevel = level + 1;
    const currentStats = rpgenius.getEquipmentStatsAtLevel(equipment, level);
    const nextStats = rpgenius.getEquipmentStatsAtLevel(equipment, nextLevel);
    const currentPlus = rpgenius.getEquipmentPlusStatsAtLevel(equipment, level);
    const nextPlus = rpgenius.getEquipmentPlusStatsAtLevel(equipment, nextLevel);
    const rates = rpgenius.getEquipmentUpgradeRates(type, level);
    const cost = rpgenius.applyBlessingEnhancementDiscount(user, rpgenius.getEquipmentUpgradeCost(equipment, type, level));
    const stoneItemId = Number.isInteger(cost.stoneItemId) && cost.stoneItemId >= 0 ? cost.stoneItemId : rpgenius.EQUIPMENT_STONE_ITEM_ID;
    const stoneCount = rpgenius.getInventoryItemCount(user, stoneItemId);
    const gold = Number(user.gold || 0);
    const hasStone = stoneCount >= cost.stone;
    const hasGold = gold >= cost.gold;
    const statDiffs = buildStatDiffs(currentStats, nextStats, currentPlus, nextPlus);
    const protectOptions = buildProtectOptions(user);
    return {
        number,
        name: rpgenius.getEquipmentDisplayName(equipment, selected.equip),
        rarity: equipment.rarity,
        type,
        level,
        nextLevel,
        maxLevel,
        iconUrl: getEquipmentIconUrl(equipment),
        frameUrl: getAuctionFrameUrl('equipment', equipment.rarity),
        rates: { great: rates.great, success: rates.success, down: rates.down, reset: rates.reset },
        cost,
        stoneCount,
        stoneIconUrl: getItemIconUrl(rpgenius.getDataCache('Item', [])[stoneItemId]),
        gold,
        hasStone,
        hasGold,
        canUpgrade: hasStone && hasGold,
        statDiffs,
        protectOptions
    };
}

function buildStatDiffs(currentStats, nextStats, currentPlus, nextPlus) {
    const STAT_LABELS = {
        atk: '공격력', def: '방어력', hp: '체력', mp: 'MP', pnt: '방어 관통력',
        plusGold: '처치 당 골드', crit: '치명타 확률', critMul: '치명타 피해량',
        critDef: '치명타 피해 감소율', cmb: '연격 확률', maxCmb: '추가 공격 횟수',
        skillCooldown: '스킬 쿨타임', skillTrueDmg: '스킬 추가 고정 피해',
        cardStarAtk: '카드 1성당 공격력', level9Atk: '레벨 9당 공격력',
        atkPerMillionGold: '골드 100만 당 공격력'
    };
    const PLUS_LABELS = {
        atk: '최종 공격력', def: '최종 방어력', hp: '최종 체력', mp: '최종 MP',
        pnt: '방어력 관통', gold: '골드 획득량', potion: '물약 효율',
        afterBasic: '일반 공격 피해', avd: '회피 확률', afterSkill: '스킬 공격 피해',
        '000': '추가 피해 확률', exp: '경험치 획득량', eliteDmg: '엘리트 추가 피해',
        mpReduce: 'MP 소모량', itemDropChance: '아이템 획득 확률',
        recoveryEfficiency: '회복 효율', crit: '치명타 확률', critMul: '치명타 피해량',
        critDef: '치명타 피해 감소율', cmb: '연격 확률', maxCmb: '추가 공격 횟수',
        skillCooldown: '스킬 쿨타임', skillTrueDmg: '스킬 추가 고정 피해',
        takenDamage: '받는 피해 증가', damageBonus: '주는 피해 증가',
        finalAtk: '최종 공격력', finalDamage: '최종 피해', extraDamage: '추가 피해', bossDmg: '보스 추가 피해',
        butagamePartyQuestDmg: "'부타게임' 파티 퀘스트 내 추가 피해"
    };
    // 값이 낮을수록(감소할수록) 이득인 스탯
    const LOWER_IS_BETTER = new Set(['skillCooldown', 'mpReduce', 'takenDamage']);
    const isImproved = (k, before, after) => LOWER_IS_BETTER.has(k) ? after < before : after > before;
    const diffs = [];
    Object.keys(STAT_LABELS).forEach(k => {
        const before = Number(currentStats[k] || 0);
        const after = Number(nextStats[k] || 0);
        if (before !== after) diffs.push({ key: k, label: STAT_LABELS[k], before: rpgenius.formatStatValue(k, before), after: rpgenius.formatStatValue(k, after), delta: rpgenius.formatStatValue(k, after - before), improved: isImproved(k, before, after) });
    });
    Object.keys(PLUS_LABELS).forEach(k => {
        const before = Number(currentPlus[k] || 0);
        const after = Number(nextPlus[k] || 0);
        if (before !== after) {
            const fmt = v => rpgenius.formatStatValue(k + '%', v);
            diffs.push({ key: k, label: PLUS_LABELS[k], before: fmt(before), after: fmt(after), delta: fmt(after - before), improved: isImproved(k, before, after) });
        }
    });
    return diffs;
}

function buildProtectOptions(user) {
    const items = rpgenius.getDataCache('Item', []);
    const iconFor = id => { const d = items[id]; return d ? getItemIconUrl(d) : null; };
    const opts = [];
    const check = (id, label, detail, level) => {
        const count = rpgenius.getInventoryItemCount(user, id);
        if (count > 0) opts.push({ level, label, detail, iconUrl: iconFor(id), count });
    };
    check(rpgenius.EQUIPMENT_BLESSED_PROTECT_ITEM_ID, '축복받은 장비 보호권', '파괴/하락 시 유지', 'blessed');
    check(rpgenius.EQUIPMENT_ADVANCED_PROTECT_ITEM_ID, '고급 장비 보호권', '파괴 시 유지', 'advanced');
    check(rpgenius.EQUIPMENT_PROTECT_ITEM_ID, '장비 보호권', '파괴 시 0강 초기화', 'basic');
    return opts;
}

// ===== 암시장 =====
const blackMarket = createBlackMarket({
    read: rpgenius.readBlackMarket,
    commit: rpgenius.commitBlackMarket,
    getItems: () => rpgenius.getDataCache('Item', []),
    getUser: (name, id) => id == null ? rpgenius.getRPGUserByName(name) : rpgenius.getUserByPrimaryId(id),
    withUser: async (name, task, id) => {
        const user = id == null ? await rpgenius.getRPGUserByName(name) : await rpgenius.getUserByPrimaryId(id);
        if (!user) throw Object.assign(new Error('유저를 찾을 수 없습니다.'), { status: 404 });
        return rpgenius.enqueueFieldAction(user, task);
    },
    display: lot => lot.kind === 'card'
        ? { baseName: lot.name || lot.display?.baseName || lot.display?.name, name: lotTitle(lot), imageUrl: getCardImageUrl(lot.payload) }
        : { ...getItemDisplayAssets(rpgenius.getDataCache('Item', [])[lot.payload.id]), baseName: lot.name || lot.display?.baseName || lot.display?.name, name: lotTitle(lot) }
});

function blackMarketRoute(method, route, auth, handle) {
    server[method](route, auth, async (req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        try {
            await rpgenius.initRpgeniusData();
            res.json(await handle(req));
        } catch (error) {
            if (!error.status) console.error('[암시장]', error);
            res.status(error.status || 500).json({ error: error.status ? error.message : '암시장 처리에 실패했습니다. 새로고침 후 다시 시도해주세요.', ...(error.code ? { code: error.code } : {}) });
        }
    });
}
blackMarketRoute('get', '/api/black-market', requireUser, req => blackMarket.get(req.session.name));
blackMarketRoute('post', '/api/black-market/bid', requireUser, req => blackMarket.bid(req.session.name, req.body || {}, () => assertCurrentCharacter(req)));
blackMarketRoute('get', '/api/admin/black-market', requireAdmin, async req => {
    await rpgenius.loadRpgeniusDataEntry('Item', { consistentRead: true });
    return blackMarket.admin(req.query.date, req.query.round);
});
blackMarketRoute('post', '/api/admin/black-market', requireAdmin, req => blackMarket.override(req.body || {}));

// ===== 핫딜샵 =====

const HOTDEAL_ENABLED = false;
const HOTDEAL_PAUSED_MESSAGE = '핫딜샵은 잠시 이용할 수 없습니다.';

const HOTDEAL_SECTORS = [
    { name: '강화 섹터', items: [
        { id: 3,   count: 1,     goods: 'gold',   amount: 1200000,  weight: 1.5 },
        { id: 3,   count: 1,     goods: 'gold',   amount: 2000000,  weight: 2   },
        { id: 3,   count: 1,     goods: 'garnet', amounts: [280,320,380], weight: 30  },
        { id: 4,   count: 1,     goods: 'gold',   amount: 9500000,  weight: 0.5 },
        { id: 4,   count: 1,     goods: 'gold',   amount: 12000000, weight: 1.5 },
        { id: 4,   count: 1,     goods: 'garnet', amounts: [850,1000,1150], weight: 10 },
        { id: 5,   count: 1,     goods: 'gold',   amount: 100000000,weight: 0.5 },
        { id: 5,   count: 1,     goods: 'garnet', amount: 3500,     weight: 2   },
        { id: 0,   count: 5000,  goods: 'gold',   amount: 300000,   weight: 2   },
        { id: 0,   count: 5000,  goods: 'garnet', amount: 40,       weight: 19  },
        { id: 0,   count: 10000, goods: 'gold',   amount: 600000,   weight: 2   },
        { id: 0,   count: 10000, goods: 'garnet', amount: 60,       weight: 19  },
        { itemName: '상급 강화석', count: 10, goods: 'gold',   amount: 600000, weight: 1 },
        { itemName: '상급 강화석', count: 10, goods: 'garnet', amount: 60,     weight: 9 },
    ]},
    { name: '쥬얼/헬 섹터', items: [
        { id: 124, count: 5,  goods: 'garnet', amount: 10,  weight: 18  },
        { id: 124, count: 10, goods: 'garnet', amount: 20,  weight: 12  },
        { id: 124, count: 20, goods: 'garnet', amount: 35,  weight: 5   },
        { id: 124, count: 30, goods: 'garnet', amount: 50,  weight: 3   },
        { id: 124, count: 50, goods: 'garnet', amount: 80,  weight: 1   },
        { id: 133, count: 3,  goods: 'gold',   amount: 200000, weight: 1.5 },
        { id: 133, count: 5,  goods: 'garnet', amount: 25,  weight: 16  },
        { id: 133, count: 10, goods: 'garnet', amount: 50,  weight: 6   },
        { id: 133, count: 20, goods: 'garnet', amount: 90,  weight: 3   },
        { id: 133, count: 30, goods: 'garnet', amount: 125, weight: 1.5 },
        { itemName: '헬 초대장', count: 10,  goods: 'gold',   amount: 500000,  weight: 6 },
        { itemName: '헬 초대장', count: 50,  goods: 'gold',   amount: 2300000, weight: 3 },
        { itemName: '헬 초대장', count: 100, goods: 'gold',   amount: 4500000, weight: 1 },
        { itemName: '헬 초대장', count: 10,  goods: 'garnet', amount: 25,      weight: 12 },
        { itemName: '헬 초대장', count: 50,  goods: 'garnet', amount: 120,     weight: 7 },
        { itemName: '헬 초대장', count: 100, goods: 'garnet', amount: 230,     weight: 4 },
    ]},
    { name: '보호 카드 섹터', items: [
        { id: 107, count: 1, goods: 'gold',   amount: 100000,  weight: 0.3    },
        { id: 107, count: 1, goods: 'gold',   amount: 300000,  weight: 3      },
        { id: 107, count: 1, goods: 'garnet', amount: 30,      weight: 15     },
        { id: 107, count: 1, goods: 'garnet', amount: 60,      weight: 30     },
        { id: 108, count: 1, goods: 'gold',   amount: 250000,  weight: 0.1    },
        { id: 108, count: 1, goods: 'gold',   amount: 450000,  weight: 2      },
        { id: 108, count: 1, goods: 'garnet', amount: 65,      weight: 10     },
        { id: 108, count: 1, goods: 'garnet', amount: 100,     weight: 20     },
        { id: 109, count: 1, goods: 'gold',   amount: 1000000, weight: 0.076  },
        { id: 109, count: 1, goods: 'gold',   amount: 1500000, weight: 0.5    },
        { id: 109, count: 1, goods: 'garnet', amount: 250,     weight: 2      },
        { id: 109, count: 1, goods: 'garnet', amount: 320,     weight: 12     },
        { id: 110, count: 1, goods: 'gold',   amount: 10000000,weight: 0.001  },
        { id: 110, count: 1, goods: 'gold',   amount: 20000000,weight: 0.02   },
        { id: 110, count: 1, goods: 'garnet', amount: 640,     weight: 0.8    },
        { id: 110, count: 1, goods: 'garnet', amount: 820,     weight: 3      },
        { id: 111, count: 1, goods: 'gold',   amount: 55000000,weight: 0.0005 },
        { id: 111, count: 1, goods: 'gold',   amount: 75000000,weight: 0.0025 },
        { id: 111, count: 1, goods: 'garnet', amount: 1650,    weight: 0.2    },
        { id: 111, count: 1, goods: 'garnet', amount: 1950,    weight: 1      },
    ]},
    { name: '카드팩 섹터', items: [
        { id: 21, count: 1, goods: 'gold',   amount: 200000,  weight: 6    },
        { id: 21, count: 1, goods: 'garnet', amount: 50,      weight: 10   },
        { id: 21, count: 1, goods: 'garnet', amount: 80,      weight: 30   },
        { id: 22, count: 1, goods: 'gold',   amount: 500000,  weight: 2    },
        { id: 22, count: 1, goods: 'garnet', amount: 80,      weight: 10   },
        { id: 22, count: 1, goods: 'garnet', amount: 120,     weight: 30   },
        { id: 23, count: 1, goods: 'gold',   amount: 2200000, weight: 1    },
        { id: 23, count: 1, goods: 'garnet', amount: 280,     weight: 2    },
        { id: 23, count: 1, goods: 'garnet', amount: 320,     weight: 8    },
        { id: 24, count: 1, goods: 'gold',   amount: 6000000, weight: 0.05 },
        { id: 24, count: 1, goods: 'garnet', amount: 650,     weight: 0.35 },
        { id: 24, count: 1, goods: 'garnet', amount: 880,     weight: 0.5  },
        { id: 25, count: 1, goods: 'gold',   amount: 30000000,weight: 0.02 },
        { id: 25, count: 1, goods: 'garnet', amount: 2400,    weight: 0.08 },
    ]},
    { name: '캐시템 섹터', items: [
        { id: 144, count: 10, weight: 29, variants: [
            { goods: 'gold', amount: 100000 }, { goods: 'garnet', amount: 10 },
        ]},
        { id: 144, count: 50, weight: 10, variants: [
            { goods: 'gold', amount: 450000 }, { goods: 'garnet', amount: 45 },
        ]},
        { id: 84, count: 10, weight: 29, variants: [
            { goods: 'gold', amount: 100000 }, { goods: 'garnet', amount: 10 },
        ]},
        { id: 84, count: 50, weight: 10, variants: [
            { goods: 'gold', amount: 450000 }, { goods: 'garnet', amount: 45 },
        ]},
        { id: 17,  count: 10, goods: 'gold',   amount: 1500000, weight: 1.4  },
        { id: 17,  count: 10, goods: 'garnet', amount: 90,      weight: 10   },
        { id: 17,  count: 50, goods: 'gold',   amount: 7000000, weight: 0.25 },
        { id: 17,  count: 50, goods: 'garnet', amount: 540,     weight: 3    },
        { id: 112, count: 10, goods: 'gold',   amount: 5500000, weight: 0.125 },
        { id: 112, count: 10, goods: 'garnet', amount: 300,     weight: 3    },
        { id: 36,  count: 5,  goods: 'gold',   amount: 2500000, weight: 0.125 },
        { id: 36,  count: 5,  goods: 'garnet', amount: 250,     weight: 2    },
        { id: 177, count: 3,  goods: 'gold',   amount: 3500000, weight: 0.1  },
        { id: 177, count: 3,  goods: 'garnet', amount: 280,     weight: 2    },
    ]},
];

function getHotDealPeriodKey(date) {
    const d = date || new Date();
    const kstMs = d.getTime() + 9 * 3600000;
    const kst = new Date(kstMs);
    const y = kst.getUTCFullYear();
    const m = String(kst.getUTCMonth() + 1).padStart(2, '0');
    const day = String(kst.getUTCDate()).padStart(2, '0');
    const seg = Math.floor(kst.getUTCHours() / 6);
    return y + '-' + m + '-' + day + '-' + seg;
}

function getNextHotDealRefreshMs(date) {
    const d = date || new Date();
    const kstMs = d.getTime() + 9 * 3600000;
    const kst = new Date(kstMs);
    const seg = Math.floor(kst.getUTCHours() / 6);
    const nextHour = (seg + 1) * 6;
    const next = new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate(), nextHour, 0, 0));
    return next.getTime() - 9 * 3600000;
}

function hotdealPeriodSeed(key) {
    let h = 0x811C9DC5;
    for (let i = 0; i < key.length; i++) { h = Math.imul(h ^ key.charCodeAt(i), 0x01000193) | 0; }
    return h >>> 0;
}

function hotdealRng(seed) {
    let s = seed >>> 0;
    return function() {
        s = Math.imul(s + 0x6D2B79F5, s ^ (s >>> 16)) | 0;
        let t = Math.imul(s ^ s >>> 15, 1 | s);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}

function hotdealWeightedPick(pool, rng) {
    const total = pool.reduce((s, e) => s + e.weight, 0);
    let r = rng() * total;
    for (const e of pool) { r -= e.weight; if (r <= 0) return e; }
    return pool[pool.length - 1];
}

function hotdealPeriodIndex(periodKey) {
    // periodKey: "YYYY-MM-DD-N"
    const [y, m, d, seg] = periodKey.split('-').map(Number);
    const epoch = Date.UTC(y, m - 1, d) / 86400000;
    return epoch * 4 + seg;
}

function getHotDealSectorIndex(periodKey) {
    return hotdealPeriodIndex(periodKey) % HOTDEAL_SECTORS.length;
}

function hotdealItemId(item) {
    if (Number.isInteger(item.id) && item.id >= 0) return item.id;
    const itemName = String(item.itemName || '');
    const items = rpgenius.getDataCache('Item', []);
    const id = items.findIndex(data => data && data.name === itemName);
    if (id < 0) throw new Error('핫딜 아이템 데이터를 찾을 수 없습니다: ' + itemName);
    return id;
}

// 병합된 확률 셀은 그룹을 먼저 뽑고, 아래 가격 변형 중 하나를 균등 선택한다.
function hotdealItemVariants(item) {
    let variants;
    if (Array.isArray(item.variants)) variants = item.variants;
    else if (Array.isArray(item.amounts)) variants = item.amounts.map(amount => ({ goods: item.goods, amount }));
    else variants = [{ goods: item.goods, amount: item.amount }];
    const id = hotdealItemId(item);
    return variants.map(variant => ({
        id,
        count: item.count,
        goods: variant.goods,
        amount: variant.amount,
    }));
}

// 섹터의 선택 가능한 모든 가격 변형을 펼쳐서 반환 (편집 드롭다운용)
function hotdealSectorOptions(sectorIdx) {
    const sector = HOTDEAL_SECTORS[sectorIdx];
    if (!sector) return [];
    return sector.items.flatMap(hotdealItemVariants);
}

function getHotDealOverride(periodKey) {
    const all = rpgenius.getDataCache('HotDealOverride', {}) || {};
    return all[periodKey] || null;
}

function generateHotDeal(periodKey) {
    const sectorIdx = getHotDealSectorIndex(periodKey);
    const sector = HOTDEAL_SECTORS[sectorIdx];
    const override = getHotDealOverride(periodKey);
    if (override && Array.isArray(override.picks) && override.picks.length === 2) {
        const options = hotdealSectorOptions(sectorIdx);
        const picks = override.picks.map(p => options.find(option =>
            option.id === Number(p.id)
            && option.count === Number(p.count)
            && option.goods === String(p.goods)
            && option.amount === Number(p.amount)
        ));
        if (picks.every(Boolean)) return { sectorName: sector.name, picks: picks.map(p => ({ ...p })), edited: true };
    }
    const rng = hotdealRng(hotdealPeriodSeed(periodKey));
    const firstIdx = sector.items.indexOf(hotdealWeightedPick(sector.items, rng));
    const pool2 = sector.items.filter((_, i) => i !== firstIdx);
    const second = hotdealWeightedPick(pool2, rng);
    const picks = [sector.items[firstIdx], second].map(item => {
        const variants = hotdealItemVariants(item);
        return variants[Math.floor(rng() * variants.length)];
    });
    return { sectorName: sector.name, picks, edited: false };
}

function buildHotDealData(user) {
    const now = new Date();
    const periodKey = getHotDealPeriodKey(now);
    const deal = generateHotDeal(periodKey);
    const items = rpgenius.getDataCache('Item', []);
    const purchases = ((user.hotDealPurchases || {})[periodKey]) || [];
    return {
        periodKey,
        sectorName: deal.sectorName,
        nextRefreshAt: getNextHotDealRefreshMs(now),
        currencies: { gold: Number(user.gold || 0), garnet: Number(user.garnet || 0) },
        items: deal.picks.map((pick, slot) => {
            const itemData = items[pick.id];
            const assets = itemData ? getItemDisplayAssets(itemData) : { iconUrl: null, frameUrl: null };
            return {
                slot,
                name: itemData ? (itemData.name + (pick.count > 1 ? ' x' + pick.count : '')) : '알 수 없음',
                count: pick.count,
                itemId: pick.id,
                iconUrl: assets.iconUrl,
                frameUrl: assets.frameUrl,
                price: { goods: pick.goods, amount: pick.amount, imgUrl: SHOP_CURR_IMG[pick.goods] || null },
                purchased: purchases.includes(slot),
            };
        }),
    };
}

server.get('/api/hotdeal', requireUser, async (req, res) => {
    if (!HOTDEAL_ENABLED) return res.status(503).json({ error: HOTDEAL_PAUSED_MESSAGE });
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        res.json(buildHotDealData(user));
    } catch (e) {
        console.error('hotdeal error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/hotdeal/buy', requireUser, async (req, res) => {
    if (!HOTDEAL_ENABLED) return res.status(503).json({ error: HOTDEAL_PAUSED_MESSAGE });
    try {
        const slot = Number(req.body && req.body.slot);
        if (slot !== 0 && slot !== 1) return res.status(400).json({ error: '슬롯이 올바르지 않습니다.' });
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        ensureInventoryShape(user);
        const now = new Date();
        const periodKey = getHotDealPeriodKey(now);
        const deal = generateHotDeal(periodKey);
        const pick = deal.picks[slot];
        if (!user.hotDealPurchases) user.hotDealPurchases = {};
        if (!user.hotDealPurchases[periodKey]) user.hotDealPurchases[periodKey] = [];
        if (user.hotDealPurchases[periodKey].includes(slot)) return res.status(400).json({ error: '이미 구매한 항목입니다.' });
        if (pick.goods === 'gold') {
            if (Number(user.gold || 0) < pick.amount) return res.status(400).json({ error: '골드가 부족합니다.' });
            user.gold = Number(user.gold || 0) - pick.amount;
        } else if (pick.goods === 'garnet') {
            if (Number(user.garnet || 0) < pick.amount) return res.status(400).json({ error: '가넷이 부족합니다.' });
            user.garnet = Number(user.garnet || 0) - pick.amount;
        }
        rpgenius.grantItemReward(user, pick.id, pick.count);
        user.hotDealPurchases[periodKey].push(slot);
        // 이전 섹터 기록 정리
        Object.keys(user.hotDealPurchases).forEach(k => { if (k !== periodKey) delete user.hotDealPurchases[k]; });
        await user.save();
        res.json({ ok: true, hotdeal: buildHotDealData(user) });
    } catch (e) {
        console.error('hotdeal buy error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

// ===== 경매장 =====

// 채팅 거래와 같은 세션을 사용한다. 상대방 잔액/인벤토리는 이 응답에 포함하지 않는다.
function directTradeOfferView(offer, viewer) {
    const items = rpgenius.getDataCache('Item', []);
    const context = { user: viewer, entries: buildInventoryEquipment(viewer), setCache: {} };
    const fees = { gold: Math.round(Number(offer.gold || 0) * rpgenius.TRADE_FEE_RATE), garnet: Math.round(Number(offer.garnet || 0) * rpgenius.TRADE_FEE_RATE) };
    return {
        gold: Number(offer.gold || 0), garnet: Number(offer.garnet || 0),
        fees, net: { gold: Number(offer.gold || 0) - fees.gold, garnet: Number(offer.garnet || 0) - fees.garnet },
        ticketCost: (offer.cards || []).reduce((sum, card) => sum + rpgenius.getCardTicketCost(card), 0),
        cards: (offer.cards || []).map(card => serializeCard(card, viewer)).filter(Boolean),
        equipment: (offer.equipments || []).map(payload => serializeAuctionEntry({ kind: 'equipment', payload }, viewer.name, context).display.equipmentDetail).filter(Boolean),
        items: Object.entries(offer.items || {}).filter(([, count]) => count > 0).map(([id, count]) => ({ id: Number(id), count, name: items[id]?.name || '아이템', type: items[id]?.type || null, ...getItemDisplayAssets(items[id]) }))
    };
}

async function buildDirectTradeState(user) {
    const state = rpgenius.getDirectTradeState(user.name);
    const partnerName = state.session?.partnerName || state.request?.partnerName;
    const partner = partnerName ? await rpgenius.getRPGUserByName(partnerName) : null;
    const ticketId = rpgenius.getDataCache('Item', []).findIndex(item => item && item.name === '거래권');
    const player = entry => entry ? { name: entry.name, level: entry.level, mainCard: serializeCard(entry.main_card, entry) } : null;
    if (state.session) {
        state.session.offer = directTradeOfferView(state.session.offer, user);
        state.session.partnerOffer = directTradeOfferView(state.session.partnerOffer, user);
    }
    if (state.result?.receivedOffer) state.result.receivedOffer = directTradeOfferView(state.result.receivedOffer, user);
    return { ...state, me: player(user), partner: player(partner), serverNow: Date.now(), feeRate: rpgenius.TRADE_FEE_RATE,
        ticketIconUrl: ticketId < 0 ? null : getItemIconUrl(rpgenius.getDataCache('Item', [])[ticketId]),
        cardSpace: rpgenius.getRemainingCardInventorySpace(user),
        balances: { gold: Number(user.gold || 0), garnet: Number(user.garnet || 0), tickets: ticketId < 0 ? 0 : rpgenius.getInventoryItemCount(user, ticketId) } };
}

function directTradeRoute(method, path, handle) {
    server[method](path, requireUser, async (req, res) => {
        try {
            const seed = await rpgenius.getRPGUserByName(req.session.name);
            if (!seed) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
            const payload = await rpgenius.enqueueFieldAction(seed, async () => {
                const user = await rpgenius.getRPGUserByName(req.session.name);
                if (method === 'post') {
                    if (!['/api/trade/cancel', '/api/trade/request-cancel', '/api/trade/unconfirm'].includes(path)) {
                        if (user.need_character_card_select) tradeFail('먼저 시작 캐릭터를 선택해주세요.', 409);
                        if (user.pendingFragment) tradeFail('먼저 편린 보상을 받아주세요.', 409);
                        if (user.pendingAction) tradeFail('먼저 진행 중인 작업을 완료하거나 취소해주세요.', 409);
                    }
                    await rpgenius.stopFishingForCommand(user);
                }
                const extra = await handle(user, req.body || {});
                const current = await rpgenius.getRPGUserByName(req.session.name);
                return { ...extra, state: await buildDirectTradeState(current), ...(method === 'post' ? { profile: buildUserProfile(current) } : {}) };
            });
            res.json(payload);
        } catch (error) {
            if (!error.status) console.error('direct trade error:', error);
            res.status(error.status || 500).json({ error: error.status ? error.message : '거래 저장에 실패했습니다. 현재 내역을 확인하고 다시 시도해주세요.' });
        }
    });
}

const tradeFail = (message, status = 400) => { throw Object.assign(new Error(String(message).replace(/^❌\s*/, '')), { status }); };
const checkTradeMessage = message => { if (String(message || '').startsWith('❌')) tradeFail(message, 409); };
const expectedTrade = body => {
    if (typeof body.sessionId !== 'string' || !body.sessionId || !Number.isSafeInteger(body.revision) || body.revision < 0) tradeFail('현재 거래 내역을 다시 확인해주세요.', 409);
    return { sessionId: body.sessionId, revision: body.revision };
};

directTradeRoute('get', '/api/trade', () => ({}));
directTradeRoute('get', '/api/trade/inventory', user => {
    if (rpgenius.getDirectTradeState(user.name).status !== 'active') tradeFail('진행 중인 거래가 없습니다.', 409);
    const versions = { cards: inventoryVersion(user, 'cards'), equipment: inventoryVersion(user, 'equipment'), items: inventoryVersion(user, 'items') };
    return {
        cards: buildInventoryCards(user).map(entry => ({ ...entry, version: versions.cards })),
        equipment: buildInventoryEquipment(user).filter(entry => entry.source === 'inventory' && !rpgenius.getEquipmentTradeBlockReason(user.inventory.equipment[entry.index], user.name)).map(entry => ({ ...entry, version: versions.equipment })),
        items: buildInventoryItems(user).filter(item => !item.noTrade).map(item => ({ ...item, version: versions.items, count: rpgenius.getTradableItemCount(user, item.id) })).filter(item => item.count > 0)
    };
});
directTradeRoute('post', '/api/trade/request', async (user, body) => {
    const name = String(body.name || '').trim();
    if (!name || name.length > 100) tradeFail('상대방 닉네임을 입력해주세요.');
    if (!await rpgenius.getRPGUserByName(name)) tradeFail('해당 닉네임의 유저를 찾을 수 없습니다.', 404);
    checkTradeMessage(rpgenius.createTradeRequest(user, name));
    return { ok: true };
});
directTradeRoute('post', '/api/trade/request-cancel', (user, body) => {
    if (typeof body.requestId !== 'string' || !body.requestId) tradeFail('거래 신청을 다시 확인해주세요.', 409);
    checkTradeMessage(rpgenius.cancelTradeRequest(user, body.requestId)); return { ok: true };
});
directTradeRoute('post', '/api/trade/accept', async (user, body) => {
    if (typeof body.requestId !== 'string' || !body.requestId) tradeFail('거래 신청을 다시 확인해주세요.', 409);
    checkTradeMessage(await rpgenius.acceptTradeRequest(user, body.requestId)); return { ok: true };
});
directTradeRoute('post', '/api/trade/register', async (user, body) => {
    const expected = expectedTrade(body);
    const kinds = { card: 'cards', equipment: 'equipment', item: 'items' };
    let args;
    if (body.kind === 'gold' || body.kind === 'garnet') {
        if (!Number.isSafeInteger(body.amount) || body.amount < 1) tradeFail('등록할 수량을 입력해주세요.');
        args = ['거래등록', body.kind === 'gold' ? '골드' : '가넷', String(body.amount)];
    } else if (Object.hasOwn(kinds, body.kind)) {
        if (body.version !== inventoryVersion(user, kinds[body.kind])) tradeFail('보유 목록이 변경되었습니다. 다시 선택해주세요.', 409);
        if (body.kind === 'item') {
            const item = rpgenius.getDataCache('Item', [])[body.itemId];
            if (!Number.isSafeInteger(body.itemId) || !item || !Number.isSafeInteger(body.count) || body.count < 1) tradeFail('등록할 아이템과 수량을 확인해주세요.');
            args = ['거래등록', '아이템', item.name, String(body.count)];
        } else {
            if (!Number.isSafeInteger(body.number) || body.number < 1) tradeFail('등록할 대상을 선택해주세요.');
            args = ['거래등록', body.kind === 'card' ? '카드' : '장비', String(body.number)];
        }
    } else tradeFail('등록할 품목을 선택해주세요.');
    checkTradeMessage(await rpgenius.registerTradeOffer(user, args, expected));
    return { ok: true };
});
directTradeRoute('post', '/api/trade/confirm', async (user, body) => {
    checkTradeMessage(await rpgenius.confirmTrade(user, null, expectedTrade(body))); return { ok: true };
});
directTradeRoute('post', '/api/trade/unconfirm', (user, body) => {
    checkTradeMessage(rpgenius.unconfirmTrade(user, expectedTrade(body))); return { ok: true };
});
directTradeRoute('post', '/api/trade/cancel', async (user, body) => {
    checkTradeMessage(await rpgenius.cancelTradeByUser(user, null, expectedTrade(body))); return { ok: true };
});

server.get('/api/auction', requireUser, async (req, res) => {
    try {
        const list = await getAuctionList();
        const me = req.session.name;
        const user = await rpgenius.getRPGUserByName(me);
        const equipmentContext = { user, entries: user ? buildInventoryEquipment(user) : [], setCache: {} };
        res.json({ items: list.map(entry => serializeAuctionEntry(entry, me, equipmentContext)) });
    } catch (e) {
        console.error('auction list error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.get('/api/auction/sellable', requireUser, async (req, res) => {
    try {
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        res.json(buildSellableAssets(user));
    } catch (e) {
        console.error('sellable error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/auction/register', requireUser, async (req, res) => {
    try {
        const out = await registerAuction(req.session.name, req.body || {});
        if (out.error) return res.status(400).json({ error: out.error });
        if (out.notice) sendAuctionKakaoNotice(out.notice);
        res.json({ ok: true, id: out.id });
    } catch (e) {
        console.error('auction register error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

// 두 계정이 바뀌는 거래는 항상 같은 ID 순서로 잠근다. 판매 대금과 입찰 보관금도 서로 덮어쓰지 않는다.
async function withMarketAccounts(names, task) {
    const found = (await Promise.all([...new Set(names.filter(Boolean))].map(name => rpgenius.getRPGUserByName(name)))).filter(Boolean);
    const users = [...new Map(found.map(user => [user.accountId || user.id, user])).values()];
    users.sort((a, b) => String(a.accountId || a.id).localeCompare(String(b.accountId || b.id)));
    const run = index => index === users.length ? task() : rpgenius.enqueueFieldAction(users[index], () => run(index + 1));
    return run(0);
}

server.post('/api/auction/buy', requireUser, async (req, res) => {
    try {
        const id = String((req.body && req.body.id) || '');
        const entry = (await getAuctionList()).find(item => item.id === id);
        const out = await withMarketAccounts([req.session.name, entry?.sellerName], async () => { await assertCurrentCharacter(req); return buyAuction(req.session.name, id, req.body && req.body.count); });
        if (out.error) return res.status(400).json({ error: out.error });
        if (out.notice) sendAuctionKakaoNotice(out.notice);
        res.json({ ok: true });
    } catch (e) {
        console.error('auction buy error:', e);
        res.status(e.status || 500).json({ error: e.status ? e.message : '서버 오류', ...(e.code ? { code: e.code } : {}) });
    }
});

server.post('/api/auction/cancel', requireUser, async (req, res) => {
    try {
        const out = await cancelAuction(req.session.name, String((req.body && req.body.id) || ''));
        if (out.error) return res.status(400).json({ error: out.error });
        res.json({ ok: true });
    } catch (e) {
        console.error('auction cancel error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

// ===== 상점 =====

server.get('/api/shop', requireUser, async (req, res) => {
    try {
        await Promise.all(['Shop', 'ShopState', 'Item', 'Bundle'].map(key => rpgenius.loadRpgeniusDataEntry(key, { consistentRead: true })));
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        res.json(buildShopData(user));
    } catch (e) {
        console.error('shop error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

const shopPurchaseLocks = new Set();
server.post('/api/shop/buy', requireUser, async (req, res) => {
    const userName = req.session.name;
    if (shopPurchaseLocks.has(userName)) return res.status(409).json({ error: '구매를 처리 중입니다. 잠시 후 다시 시도해주세요.' });
    shopPurchaseLocks.add(userName);
    try {
        const out = await buyShopItem(req.session.name, req.body || {});
        if (out.error) return res.status(400).json(out);
        res.json(out);
    } catch (e) {
        console.error('shop buy error:', e);
        res.status(500).json({ error: '서버 오류' });
    } finally {
        shopPurchaseLocks.delete(userName);
    }
});

// ===== 삽니다 (구매 등록) =====

server.get('/api/buyorder', requireUser, async (req, res) => {
    try {
        const list = await getBuyOrderList();
        const me = req.session.name;
        res.json({ items: list.map(entry => serializeBuyOrderEntry(entry, me)) });
    } catch (e) {
        console.error('buyorder list error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.get('/api/buyorder/lookups', requireUser, (req, res) => {
    try {
        res.json(buildBuyOrderLookups());
    } catch (e) {
        console.error('buyorder lookups error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.get('/api/buyorder/fulfillable', requireUser, async (req, res) => {
    try {
        const orderId = String(req.query.id || '');
        if (!orderId) return res.status(400).json({ error: '구매 등록 ID가 비어있습니다.' });
        const list = await getBuyOrderList();
        const entry = list.find(item => item.id == orderId);
        if (!entry) return res.status(404).json({ error: '존재하지 않는 구매 등록입니다.' });
        const user = await rpgenius.getRPGUserByName(req.session.name);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        res.json(buildFulfillableAssets(user, entry));
    } catch (e) {
        console.error('buyorder fulfillable error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/buyorder/register', requireUser, async (req, res) => {
    try {
        const out = await registerBuyOrder(req.session.name, req.body || {});
        if (out.error) return res.status(400).json({ error: out.error });
        if (out.notice) sendAuctionKakaoNotice(out.notice);
        res.json({ ok: true, id: out.id });
    } catch (e) {
        console.error('buyorder register error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/buyorder/fulfill', requireUser, async (req, res) => {
    try {
        const id = String((req.body && req.body.id) || '');
        const entry = (await getBuyOrderList()).find(item => item.id === id);
        const out = await withMarketAccounts([req.session.name, entry?.buyerName], async () => { await assertCurrentCharacter(req); return fulfillBuyOrder(req.session.name, id, req.body || {}); });
        if (out.error) return res.status(400).json({ error: out.error });
        if (out.notice) sendAuctionKakaoNotice(out.notice);
        res.json({ ok: true });
    } catch (e) {
        console.error('buyorder fulfill error:', e);
        res.status(e.status || 500).json({ error: e.status ? e.message : '서버 오류', ...(e.code ? { code: e.code } : {}) });
    }
});

server.post('/api/buyorder/cancel', requireUser, async (req, res) => {
    try {
        const out = await cancelBuyOrder(req.session.name, String((req.body && req.body.id) || ''));
        if (out.error) return res.status(400).json({ error: out.error });
        res.json({ ok: true });
    } catch (e) {
        console.error('buyorder cancel error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

// 시세: 한 품목의 최근 체결가와 지금 걸린 팝니다, 삽니다 가격. 거래 상대 이름은 내보내지 않는다.
server.get('/api/market/history', requireUser, async (req, res) => {
    try {
        const key = String(req.query.key || '');
        if (!/^(c:\d+:\d+|e:[a-z]+:\d+|i:\d+|p:\d+|a:.{1,60})$/.test(key)) return res.status(400).json({ error: '품목을 확인해주세요.' });
        await getTradeLogList();
        const [auctions, orders] = await Promise.all([getAuctionList(), getBuyOrderList()]);
        const me = req.session.name;
        const listing = (entry, isOrder) => ({
            price: Number(entry.price || 0), count: Number(entry.count || 1), currency: entry.currency,
            variant: marketVariant(entry.kind, entry.payload, isOrder), mine: (isOrder ? entry.buyerName : entry.sellerName) == me
        });
        res.json({
            trades: (marketPrices()[key] || []).map(([time, price, count, currency, variant]) => ({ time, price, count, currency, variant })),
            asks: auctions.filter(entry => marketKey(entry.kind, entry.payload) == key).map(entry => listing(entry, false)),
            bids: orders.filter(entry => marketKey(entry.kind, entry.payload) == key).map(entry => listing(entry, true))
        });
    } catch (e) {
        console.error('market history error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

// ===== 파티 퀘스트 =====

server.get('/api/party/quests', requirePartyQuest, async (req, res) => {
    await rpgenius.initRpgeniusData();
    const user = await rpgenius.getRPGUserByName(req.session.name);
    res.json({ quests: partyquest.listQuestSummaries(user) });
});

server.get('/api/party/rooms', requirePartyQuest, (req, res) => {
    res.json({ rooms: partyquest.publicRoomList(), my: partyquest.getMyViewSnapshot(req.session.name) });
});

server.get('/api/party/me', requirePartyQuest, (req, res) => {
    res.json({ room: partyquest.getMyViewSnapshot(req.session.name) });
});

server.post('/api/party/rooms/:id/spectate', requirePartyQuest, (req, res) => {
    const out = partyquest.spectateRoom(String(req.params.id || ''), req.session.name, String(req.body?.password || ''));
    if (out.error) return res.status(400).json({ error: out.error });
    res.json(out);
});

server.post('/api/party/spectate/leave', requirePartyQuest, (req, res) => {
    res.json(partyquest.stopSpectating(req.session.name));
});

server.get('/api/party/spectate/stream', requirePartyQuest, (req, res) => {
    partyquest.attachSpectatorStream(req.session.name, res);
});

server.post('/api/party/rooms', requirePartyQuest, async (req, res) => {
    const questId = String((req.body && req.body.questId) || '').trim();
    const password = String((req.body && req.body.password) || '');
    const out = await partyquest.createRoom(req.session.name, questId, password);
    if (out.error) return res.status(400).json({ error: out.error });
    res.json(out);
});

server.post('/api/party/rooms/:id/join', requirePartyQuest, async (req, res) => {
    const out = await partyquest.joinRoom(String(req.params.id || ''), req.session.name, String((req.body && req.body.password) || ''));
    if (out.error) return res.status(400).json({ error: out.error });
    res.json(out);
});

server.post('/api/party/leave', requirePartyQuest, (req, res) => {
    res.json(partyquest.leaveRoom(req.session.name));
});

server.post('/api/party/position', requirePartyQuest, (req, res) => {
    const position = String((req.body && req.body.position) || '').trim();
    const out = partyquest.setPosition(req.session.name, position || null);
    if (out.error) return res.status(400).json({ error: out.error });
    res.json(out);
});

server.post('/api/party/ready', requirePartyQuest, (req, res) => {
    const ready = !!(req.body && req.body.ready);
    const out = partyquest.setReady(req.session.name, ready);
    if (out.error) return res.status(400).json({ error: out.error });
    res.json(out);
});

server.post('/api/party/potions', requirePartyQuest, async (req, res) => {
    try {
        const items = (req.body && req.body.items) || [];
        const out = await partyquest.setPotions(req.session.name, items);
        if (out.error) return res.status(400).json({ error: out.error });
        res.json(out);
    } catch (e) {
        console.error('party potions error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.get('/api/party/potions/available', requirePartyQuest, async (req, res) => {
    try {
        const list = await partyquest.getAvailablePotions(req.session.name);
        res.json({ potions: list });
    } catch (e) {
        console.error('party potions available error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/party/use-potion', requirePartyQuest, async (req, res) => {
    try {
        const name = String((req.body && req.body.name) || '').trim();
        const out = await partyquest.usePotion(req.session.name, name);
        res.status(out.error ? 400 : 200).json({ ...out, cooldowns: partyquest.getMyCooldownState(req.session.name) });
    } catch (e) {
        console.error('party use-potion error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/party/start', requirePartyQuest, async (req, res) => {
    try {
        const out = await partyquest.start(req.session.name);
        if (out.error) return res.status(400).json({ error: out.error });
        res.json(out);
    } catch (e) {
        console.error('party start error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/party/restart', requirePartyQuest, (req, res) => {
    const out = partyquest.restartQuest(req.session.name);
    if (out.error) return res.status(400).json({ error: out.error });
    res.json(out);
});

server.post('/api/party/attack', requirePartyQuest, (req, res) => {
    const out = partyquest.attackMobPhase(req.session.name);
    res.status(out.error ? 400 : 200).json({ ...out, cooldowns: partyquest.getMyCooldownState(req.session.name) });
});

server.post('/api/party/skill', requirePartyQuest, (req, res) => {
    const skill = String((req.body && req.body.skill) || '').trim();
    const target = req.body && req.body.target ? String(req.body.target) : null;
    const out = partyquest.useSkill(req.session.name, skill, target);
    res.status(out.error ? 400 : 200).json({ ...out, cooldowns: partyquest.getMyCooldownState(req.session.name) });
});

server.post('/api/party/pick-skill', requirePartyQuest, (req, res) => {
    const skill = String((req.body && req.body.skill) || '').trim();
    const out = partyquest.pickRandomSkill(req.session.name, skill);
    if (out.error) return res.status(400).json({ error: out.error });
    res.json(out);
});

server.post('/api/party/vote', requirePartyQuest, (req, res) => {
    const target = String((req.body && req.body.target) || '').trim();
    const out = partyquest.castVote(req.session.name, target);
    if (out.error) return res.status(400).json({ error: out.error });
    res.json(out);
});

server.post('/api/party/support-skill', requirePartyQuest, (req, res) => {
    const skill = String((req.body && req.body.skill) || '').trim();
    const out = partyquest.useSupportSkill(req.session.name, skill);
    if (out.error) return res.status(400).json({ error: out.error });
    res.json(out);
});

server.post('/api/party/mansion-action', requirePartyQuest, (req, res) => {
    const out = partyquest.mansionAction(req.session.name, req.body || {});
    if (out.error) return res.status(400).json(out);
    res.json(out);
});
server.post('/api/party/chat', requirePartyQuest, (req, res) => {
    const text = String((req.body && req.body.text) || '');
    const out = partyquest.chat(req.session.name, text);
    if (out.error) return res.status(400).json({ error: out.error });
    res.json(out);
});

server.get('/api/party/stream', requirePartyQuest, (req, res) => {
    partyquest.attachStream(req.session.name, res);
});

server.get('/card-image', requireUser, async (req, res) => {
    await assetStore.ready; // 부팅 동기화 완료 전 404 방지
    const name = String(req.query.name || '');
    if (!name || name.includes('..') || path.basename(name) != name) return res.status(400).end();
    if (req.query.portrait === '1') {
        const layers = cardComposite.resolveCardLayers({ name, star: Number(req.query.star || 0), type: String(req.query.type || '일반'), skin: String(req.query.skin || ''), prestige: req.query.prestige === '1', square: req.query.square === '1' });
        if (!layers) return res.status(404).end();
        return res.sendFile(layers.character);
    }
    if (typeof req.query.cover != 'undefined') {
        const coverPath = cardComposite.getCoverPath(name, String(req.query.cover));
        if (!coverPath) return res.status(404).end();
        // Generated cover URLs change with the file, so this version can stay in the browser cache.
        if (req.query.v === String(fs.statSync(coverPath).mtimeMs)) res.set('Cache-Control', 'private, max-age=86400, immutable');
        return res.sendFile(coverPath);
    }
    if (typeof req.query.star != 'undefined') {
        const card = {
            name,
            star: Number(req.query.star),
            type: String(req.query.type || '일반'),
            skin: String(req.query.skin || ''),
            prestige: req.query.prestige == '1',
            square: req.query.square === '1',
            specter: req.query.specter === '1',
            awakeningSpecter: req.query.awakeningSpecter === '1',
            berserkSpecter: req.query.berserkSpecter === '1'
        };
        const etag = cardComposite.getCardImageEtag(card);
        if (!etag) return res.status(404).end();
        res.set('ETag', etag);
        // 이미 보유한 그림은 합성 대기열에 넣지 않는다. '*'는 실제 합성 가능 여부까지 확인한다.
        if (String(req.get('If-None-Match') || '').trim() !== '*' && req.fresh) {
            return res.set('Cache-Control', 'private, max-age=86400').status(304).end();
        }
        res.removeHeader('ETag');
        const buffer = await cardComposite.composeCardImageAsync(card);
        if (!buffer) return res.status(404).end();
        res.set('Content-Type', 'image/png');
        res.set('Cache-Control', 'private, max-age=86400');
        // 대기 중 자산이 바뀌면 이 응답은 Express의 실제 PNG 바이트 ETag를 사용한다.
        if (cardComposite.getCardImageEtag(card) === etag) res.set('ETag', etag);
        return res.send(buffer);
    }
    // 구형 URL 호환 (PVP 스냅샷 등에 저장된 name+file 링크)
    const file = String(req.query.file || '');
    if (!file || file.includes('..') || path.basename(file) != file) return res.status(400).end();
    const filePath = path.join(CARD_IMAGE_PATH, name, file);
    if (!filePath.startsWith(path.join(CARD_IMAGE_PATH, name)) || !fs.existsSync(filePath)) return res.status(404).end();
    res.sendFile(filePath);
});

server.get('/item-image', requireUser, async (req, res) => {
    await assetStore.ready;
    const dir = String(req.query.dir || '');
    const file = String(req.query.file || '');
    if (!dir || !file || dir.includes('..') || file.includes('..') || path.basename(dir) != dir || path.basename(file) != file) return res.status(400).end();
    const dirPath = path.join(ITEM_IMAGE_PATH, dir);
    const filePath = path.join(dirPath, file);
    if (!filePath.startsWith(dirPath) || !fs.existsSync(filePath)) return res.status(404).end();
    res.sendFile(filePath);
});

const RPG_UI_PATH = path.join(__dirname, 'DB', 'RPGenius', 'ui');

// 하위 폴더(예: '부타게임/타부자고.png')도 허용. 경로 이탈은 '..' 차단 + 해석 경로 검사로 막는다.
server.get('/rpg-ui', requireUser, async (req, res) => {
    await assetStore.ready;
    const file = String(req.query.file || '');
    if (!file || file.includes('..')) return res.status(400).end();
    const filePath = path.resolve(RPG_UI_PATH, file);
    if (!filePath.startsWith(RPG_UI_PATH + path.sep) || !fs.existsSync(filePath)) return res.status(404).end();
    res.sendFile(filePath);
});

const COMBINE_UI_PATH = path.join(__dirname, 'DB', 'RPGenius', 'ui', '조합');

server.get('/combine-ui', requireUser, async (req, res) => {
    await assetStore.ready;
    const file = String(req.query.file || '');
    if (!file || file.includes('..') || path.basename(file) != file) return res.status(400).end();
    const filePath = path.join(COMBINE_UI_PATH, file);
    if (!filePath.startsWith(COMBINE_UI_PATH) || !fs.existsSync(filePath)) return res.status(404).end();
    res.sendFile(filePath);
});

const LOCKBOX_UI_PATH = path.join(__dirname, 'DB', 'RPGenius', 'ui', '봉인된 자물쇠');

server.get('/lockbox-ui', requireUser, async (req, res) => {
    await assetStore.ready;
    const file = String(req.query.file || '');
    if (!file || file.includes('..') || path.basename(file) != file) return res.status(400).end();
    const filePath = path.join(LOCKBOX_UI_PATH, file);
    if (!filePath.startsWith(LOCKBOX_UI_PATH) || !fs.existsSync(filePath)) return res.status(404).end();
    res.sendFile(filePath);
});

server.get('/rpg-ui-title', requireUser, async (req, res) => {
    await assetStore.ready;
    const file = String(req.query.file || '');
    if (!file || file.includes('..') || path.basename(file) != file) return res.status(400).end();
    const filePath = path.join(rpgenius.TITLE_IMAGE_PATH, file);
    if (!filePath.startsWith(rpgenius.TITLE_IMAGE_PATH) || !fs.existsSync(filePath)) return res.status(404).end();
    res.sendFile(filePath);
});

// ===== 이미지 자산 관리 (관리자) — S3가 원본, 로컬은 작업 사본. 업로드·삭제 즉시 반영 =====

function parseAssetUpload(req, res, next) {
    bannerUploadBody(req, res, error => {
        if (!error) return next();
        if (error.type == 'entity.too.large') return res.status(413).json({ error: '파일은 10MB 이하여야 합니다.' });
        return res.status(400).json({ error: '업로드 요청을 읽을 수 없습니다.' });
    });
}

server.get('/api/admin/assets/status', requireAdmin, (req, res) => {
    res.json({ state: assetStore.syncState, categories: assetStore.CATEGORY_NAMES });
});

server.get('/api/admin/assets/tree', requireAdmin, async (req, res) => {
    await assetStore.ready;
    const result = assetStore.listDir(String(req.query.category || ''), String(req.query.dir || ''));
    if (result.error) return res.status(400).json({ error: result.error });
    res.json(result);
});

server.get('/api/admin/assets/file', requireAdmin, async (req, res) => {
    await assetStore.ready;
    const filePath = assetStore.getLocalFilePath(String(req.query.category || ''), String(req.query.path || ''));
    if (!filePath) return res.status(404).end();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(filePath);
});

server.post('/api/admin/assets/mkdir', requireAdmin, (req, res) => {
    try {
        const result = assetStore.makeDir(String((req.body && req.body.category) || ''), String((req.body && req.body.dir) || ''));
        if (result.error) return res.status(400).json({ error: result.error });
        res.json({ ok: true });
    } catch (e) {
        console.error('asset mkdir error:', e);
        res.status(500).json({ error: '폴더 생성에 실패했습니다.' });
    }
});

server.post('/api/admin/assets/upload', requireAdmin, parseAssetUpload, async (req, res) => {
    try {
        await assetStore.ready;
        const category = String(req.query.category || '');
        let relPath = '';
        try { relPath = decodeURIComponent(String(req.headers['x-asset-path'] || '')); } catch (_) { }
        if (!Buffer.isBuffer(req.body) || req.body.length < 1) return res.status(400).json({ error: '파일이 비어있습니다.' });
        const result = await assetStore.saveAsset(category, relPath, req.body);
        if (result.error) return res.status(400).json({ error: result.error });
        res.json({ ok: true, path: relPath });
    } catch (e) {
        console.error('asset upload error:', e);
        res.status(500).json({ error: '업로드에 실패했습니다.' });
    }
});

server.delete('/api/admin/assets', requireAdmin, async (req, res) => {
    try {
        await assetStore.ready;
        const result = await assetStore.deleteAsset(String(req.query.category || ''), String(req.query.path || ''));
        if (result.error) return res.status(400).json({ error: result.error });
        res.json({ ok: true });
    } catch (e) {
        console.error('asset delete error:', e);
        res.status(500).json({ error: '삭제에 실패했습니다.' });
    }
});

// ===== 유저 검색 / 재화 지급 =====

server.get('/api/users/search', requireAdmin, async (req, res) => {
    const name = String(req.query.name || '').trim();
    if (!name) return res.status(400).json({ error: '닉네임을 입력해주세요.' });
    try {
        const user = await rpgenius.getRPGUserByName(name);
        if (!user) return res.status(404).json({ error: '존재하지 않는 유저입니다.' });
        res.json({
            name: user.name,
            level: user.level,
            gold: user.gold,
            garnet: user.garnet,
            point: user.point,
            mileage: user.mileage,
            isAdmin: !!user.isAdmin
        });
    } catch (e) {
        console.error('search error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

const GOODS_KEYS = ['gold', 'garnet', 'point', 'mileage'];

server.post('/api/users/grant', requireAdmin, async (req, res) => {
    const name = String((req.body && req.body.name) || '').trim();
    const kind = String((req.body && req.body.kind) || '').trim();
    const amount = Number((req.body && req.body.amount) || 0);
    if (!name) return res.status(400).json({ error: '닉네임을 입력해주세요.' });
    if (kind != 'equipment' && kind != 'avatar' && (!Number.isInteger(amount) || amount == 0)) return res.status(400).json({ error: '수량은 0이 아닌 정수여야 합니다.' });

    try {
        const user = await rpgenius.getRPGUserByName(name);
        if (!user) return res.status(404).json({ error: '존재하지 않는 유저입니다.' });

        if (kind == 'equipment') {
            const equipType = String((req.body && req.body.equipType) || '');
            const equipId = Number(req.body && req.body.equipId);
            const level = Math.max(0, Math.floor(Number((req.body && req.body.level) || 0)));
            const equipments = rpgenius.getDataCache('Equipment', {});
            const data = equipments[equipType] && equipments[equipType][equipId];
            if (!data) return res.status(404).json({ error: '존재하지 않는 장비입니다.' });
            if (!user.inventory) user.inventory = { card: [], item: [], equipment: [], pet: [] };
            if (!Array.isArray(user.inventory.equipment)) user.inventory.equipment = [];
            user.inventory.equipment.push({ type: equipType, id: equipId, level });
            await user.save();
            return res.json({ ok: true, name: user.name, kind: 'equipment', equipName: data.name, level });
        }

        if (kind == 'avatar') {
            const avatarName = String((req.body && req.body.avatarName) || '').trim();
            const grade = rpgenius.getAvatarGradeByName(avatarName);
            if (!grade) return res.status(404).json({ error: '존재하지 않는 아바타입니다.' });
            if (!rpgenius.unlockAvatar(user, avatarName, 0)) return res.status(400).json({ error: '이미 보유한 아바타입니다.' });
            await user.save();
            return res.json({ ok: true, name: user.name, kind: 'avatar', avatarName, grade });
        }

        if (GOODS_KEYS.includes(kind)) {
            const before = Number(user[kind] || 0);
            const after = before + amount;
            if (after < 0) return res.status(400).json({ error: '결과가 0보다 작을 수 없습니다. (현재 ' + before + ')' });
            user[kind] = after;
            if (kind === 'point' && amount < 0) pointUsage.record(user, { amount: -amount, kind: 'adjustment', category: 'admin', action: 'deduct', productName: '관리자 포인트 회수', details: { admin: req.session.name } });
            const saved = await user.save();
            if (!saved.success) throw saved.result[0];
            return res.json({ ok: true, name: user.name, kind, before, after, delta: amount });
        }

        if (kind == 'item') {
            const itemName = String((req.body && req.body.itemName) || '').trim();
            if (!itemName) return res.status(400).json({ error: '아이템명을 입력해주세요.' });
            const items = rpgenius.getDataCache('Item', []);
            const itemId = items.findIndex(item => item && item.name == itemName);
            if (itemId == -1) return res.status(404).json({ error: '존재하지 않는 아이템입니다.' });
            if (amount > 0) {
                rpgenius.grantItemReward(user, itemId, amount);
            } else {
                const have = rpgenius.getInventoryItemCount(user, itemId);
                if (have < -amount) return res.status(400).json({ error: '대상 보유 수량이 부족합니다. (보유 ' + have + ')' });
                rpgenius.removeInventoryItem(user, itemId, -amount);
                rpgenius.cleanupInventoryItems(user);
            }
            await user.save();
            return res.json({ ok: true, name: user.name, kind: 'item', itemId, itemName, delta: amount });
        }

        return res.status(400).json({ error: '알 수 없는 종류입니다.' });
    } catch (e) {
        console.error('grant error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

// ===== Lookup (드롭다운 / 픽커 데이터) =====

server.get('/api/lookup/items', requireAdmin, (req, res) => {
    const items = rpgenius.getDataCache('Item', []);
    res.json(items.map((it, id) => it ? { id, name: it.name, type: it.type, desc: it.desc, ...getItemDisplayAssets(it) } : null).filter(Boolean));
});

server.get('/api/lookup/equipment', requireAdmin, (req, res) => {
    const eq = rpgenius.getDataCache('Equipment', {});
    const pack = list => (list || []).map((e, id) => e ? { id, name: e.name, rarity: e.rarity, iconUrl: getEquipmentIconUrl(e) } : null).filter(Boolean);
    res.json({ weapon: pack(eq.weapon), hat: pack(eq.hat), armor: pack(eq.armor), pants: pack(eq.pants), shoes: pack(eq.shoes), accessory: pack(eq.accessory), support: pack(eq.support), artifact: pack(eq.artifact) });
});

server.get('/api/lookup/equipment-passives', requireAdmin, (req, res) => {
    const passives = rpgenius.getEquipmentPassives();
    res.json(passives.map((p, i) => ({ id: i, name: p ? p.name : '?' })));
});

server.get('/api/lookup/titles', requireAdmin, (req, res) => {
    res.json(rpgenius.getTitleDefs().map(t => ({ id: t.id, name: t.name })));
});

server.get('/api/lookup/cards', requireAdmin, (req, res) => {
    const cards = readJson(CHARACTER_CARDS_PATH, []);
    res.json(cards.map((card, id) => card ? { id, name: card.name } : null).filter(Boolean));
});

server.get('/api/lookup/pet', requireAdmin, (req, res) => {
    const pets = rpgenius.getDataCache('Pet', []);
    res.json((Array.isArray(pets) ? pets : []).map((p, id) => p ? { id, name: p.name, rarity: p.rarity } : null).filter(Boolean));
});

server.get('/api/lookup/fashion', requireAdmin, (req, res) => {
    const fashion = rpgenius.getDataCache('Fashion', []);
    res.json((fashion || []).map(skin => skin ? {
        name: rpgenius.avatarKey(skin),
        primary_card: Array.isArray(skin.primary_card) ? skin.primary_card : [],
        requireStar: Number(skin.requireStar || 0),
        ...getAvatarDisplayAssets(rpgenius.avatarKey(skin)),
        previewUrl: getCardImageUrl({ id: (skin.primary_card || [])[0], star: Number(skin.requireStar || 0), type: skin.type || '일반', skin: skin.name }, { prestige: false, jobPrestige: false })
    } : null).filter(Boolean));
});

// 퀘스트 목표/필터 대상 목록 (관리자 퀘스트 에디터 드롭다운용)
server.get('/api/lookup/quest-targets', requireAdmin, (req, res) => {
    const readNames = (file, pick) => {
        try {
            return pick(JSON.parse(fs.readFileSync(path.join(__dirname, 'DB', 'RPGenius', file), 'utf8')));
        } catch (e) {
            return [];
        }
    };
    res.json({
        fields: readNames('Dungeon.json', data => (Array.isArray(data) ? data : []).map(d => d && d.name).filter(Boolean)),
        bosses: readNames('WorldBoss.json', data => (Array.isArray(data) ? data : []).map(b => b && b.name).filter(Boolean)),
        partyQuests: readNames('PartyQuest.json', data => (data && Array.isArray(data.quests) ? data.quests : []).map(q => q && q.name).filter(Boolean)),
        partyQuestClearGroups: rpgenius.PARTY_QUEST_CLEAR_GROUPS.map(group => group.name),
        raids: readNames('PartyQuest.json', data => (data && Array.isArray(data.quests) ? data.quests : []).map(q => ({ id: q.id, name: q.name }))),
        recipes: (rpgenius.getDataCache('Recipe', []) || []).map(r => r && r.name).filter(Boolean)
    });
});

// ===== rpgenius_data 관리 =====

server.get('/api/data', requireAdmin, (req, res) => {
    res.json({ keys: rpgenius.RPGENIUS_DATA_KEYS });
});

server.get('/api/data/:key', requireAdmin, async (req, res) => {
    const key = String(req.params.key);
    if (!rpgenius.RPGENIUS_DATA_KEYS.includes(key)) return res.status(400).json({ error: '허용되지 않은 키입니다.' });
    try {
        await rpgenius.loadRpgeniusDataEntry(key);
        const data = rpgenius.getDataCache(key, null);
        const withRevision = ['Shop', 'Item'].includes(key) && data;
        const display = key === 'Item' && Array.isArray(data) ? data.map(item => item && ({ ...item, accountScope: isAccountItem(item) ? 'account' : 'character' })) : data;
        res.json({ key, data: display, ...(withRevision ? { revision: shopCatalog.shopCatalogRevision(data) } : {}) });
    } catch (e) {
        console.error('data get error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.put('/api/data/:key', requireAdmin, async (req, res) => {
    const key = String(req.params.key);
    if (!rpgenius.RPGENIUS_DATA_KEYS.includes(key)) return res.status(400).json({ error: '허용되지 않은 키입니다.' });
    if (!req.body || typeof req.body.data == 'undefined') return res.status(400).json({ error: 'data 필드가 비어있습니다.' });
    if (key === 'Paradise') {
        const error = require('./paradise').validateConfig(req.body.data);
        if (error) return res.status(400).json({ error });
    }
    if (key == 'Equipment') {
        const requiredSlots = ['weapon', 'hat', 'armor', 'pants', 'shoes', 'accessory', 'support', 'artifact'];
        const missingSlots = requiredSlots.filter(slot => !Array.isArray(req.body.data && req.body.data[slot]));
        if (missingSlots.length > 0) return res.status(400).json({ error: 'Equipment 필수 부위가 누락되었습니다: ' + missingSlots.join(', ') });
    }
    try {
        await rpgenius.saveRpgeniusDataEntry(key, req.body.data, { revision: req.body.revision });
        res.json({ ok: true, key, ...(['Shop', 'Item'].includes(key) ? { revision: shopCatalog.shopCatalogRevision(req.body.data) } : {}) });
    } catch (e) {
        console.error('data put error:', e);
        res.status(e.status || 500).json({ error: e.message || '서버 오류' });
    }
});

server.get('/api/admin/hotdeal/preview', requireAdmin, (req, res) => {
    try {
        const { date, seg } = req.query;
        // Build a range: if date given, return that day's 4 segments; if date+seg, return just that one
        const items = rpgenius.getDataCache('Item', []);
        const itemName = id => (items[id] && items[id].name) ? items[id].name : (id === 0 ? '강화석' : `아이템#${id}`);
        const itemIcon = id => { const d = items[id]; return d ? getItemIconUrl(d) : null; };
        const formatHotdealResult = (periodKey) => {
            const d = generateHotDeal(periodKey);
            const sectorIdx = getHotDealSectorIndex(periodKey);
            return {
                periodKey,
                sectorName: d.sectorName,
                sectorIdx,
                edited: !!d.edited,
                slots: d.picks.map(p => ({
                    itemId: p.id,
                    name: itemName(p.id),
                    iconUrl: itemIcon(p.id),
                    count: p.count,
                    goods: p.goods,
                    amount: p.amount,
                })),
                options: hotdealSectorOptions(sectorIdx).map(o => ({
                    id: o.id, count: o.count, goods: o.goods, amount: o.amount,
                    name: itemName(o.id), iconUrl: itemIcon(o.id),
                    label: itemName(o.id) + (o.count > 1 ? ' ×' + o.count : '') + ' / ' + (o.goods === 'gold' ? '골드' : '가넷') + ' ' + Number(o.amount).toLocaleString(),
                })),
            };
        };
        if (date && seg != null) {
            const segN = Number(seg);
            if (!date.match(/^\d{4}-\d{2}-\d{2}$/) || segN < 0 || segN > 3) return res.status(400).json({ error: '잘못된 파라미터' });
            return res.json(formatHotdealResult(`${date}-${segN}`));
        }
        if (date) {
            if (!date.match(/^\d{4}-\d{2}-\d{2}$/)) return res.status(400).json({ error: '잘못된 날짜' });
            return res.json([0, 1, 2, 3].map(s => formatHotdealResult(`${date}-${s}`)));
        }
        // default: return today (KST) all 4 segments
        const now = new Date();
        const kstMs = now.getTime() + 9 * 3600000;
        const kst = new Date(kstMs);
        const y = kst.getUTCFullYear();
        const m = String(kst.getUTCMonth() + 1).padStart(2, '0');
        const day = String(kst.getUTCDate()).padStart(2, '0');
        const today = `${y}-${m}-${day}`;
        return res.json([0, 1, 2, 3].map(s => formatHotdealResult(`${today}-${s}`)));
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

server.post('/api/admin/hotdeal/override', requireAdmin, async (req, res) => {
    try {
        const periodKey = String((req.body && req.body.periodKey) || '');
        const picks = req.body && req.body.picks;
        if (!periodKey.match(/^\d{4}-\d{2}-\d{2}-[0-3]$/)) return res.status(400).json({ error: '잘못된 기간 키' });
        if (!Array.isArray(picks) || picks.length !== 2) return res.status(400).json({ error: '슬롯 2개를 지정해야 합니다.' });
        // 섹터는 변경 불가 — 제출된 각 항목이 해당 섹터의 유효 옵션인지 검증
        const sectorIdx = getHotDealSectorIndex(periodKey);
        const options = hotdealSectorOptions(sectorIdx);
        const normalized = [];
        for (const p of picks) {
            const match = options.find(o => o.id === Number(p.id) && o.count === Number(p.count) && o.goods === String(p.goods) && o.amount === Number(p.amount));
            if (!match) return res.status(400).json({ error: '해당 섹터에 존재하지 않는 항목입니다.' });
            normalized.push({ id: match.id, count: match.count, goods: match.goods, amount: match.amount });
        }
        const all = Object.assign({}, rpgenius.getDataCache('HotDealOverride', {}) || {});
        all[periodKey] = { picks: normalized };
        await rpgenius.saveRpgeniusDataEntry('HotDealOverride', all);
        res.json({ ok: true });
    } catch (e) {
        console.error('hotdeal override error:', e);
        res.status(500).json({ error: e.message });
    }
});

server.post('/api/admin/hotdeal/override/reset', requireAdmin, async (req, res) => {
    try {
        const periodKey = String((req.body && req.body.periodKey) || '');
        if (!periodKey.match(/^\d{4}-\d{2}-\d{2}-[0-3]$/)) return res.status(400).json({ error: '잘못된 기간 키' });
        const all = Object.assign({}, rpgenius.getDataCache('HotDealOverride', {}) || {});
        if (all[periodKey]) {
            delete all[periodKey];
            await rpgenius.saveRpgeniusDataEntry('HotDealOverride', all);
        }
        res.json({ ok: true });
    } catch (e) {
        console.error('hotdeal override reset error:', e);
        res.status(500).json({ error: e.message });
    }
});

// 패키지 등록: 번들 생성 -> 개봉 아이템 생성(번들 연결) -> 상점 등록을 한 번에 처리
server.post('/api/admin/package/create', requireAdmin, async (req, res) => {
    try {
        const b = req.body || {};
        const name = String(b.name || '').trim();
        const desc = String(b.desc || '');
        const rewards = Array.isArray(b.rewards) ? b.rewards : [];
        const shopType = String(b.shopType || '').trim();
        const price = b.price || {};
        const goods = String(price.goods || 'garnet');
        const amount = Math.floor(Number(price.amount));
        if (!name) return res.status(400).json({ error: '패키지 이름을 입력하세요.' });
        if (rewards.length < 1 || rewards.length > 10) return res.status(400).json({ error: '구성 보상은 1~10개여야 합니다.' });
        if (!['gold', 'garnet', 'point', 'mileage'].includes(goods)) return res.status(400).json({ error: '잘못된 결제 수단입니다.' });
        if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: '가격을 입력하세요.' });

        await rpgenius.loadRpgeniusDataEntry('Bundle');
        await rpgenius.loadRpgeniusDataEntry('Item');
        await rpgenius.loadRpgeniusDataEntry('Shop');
        const items = structuredClone(rpgenius.getDataCache('Item', []) || []);
        const shop = rpgenius.getDataCache('Shop', {}) || {};
        if (!Array.isArray(shop[shopType])) return res.status(400).json({ error: '존재하지 않는 상점 종류: ' + shopType });
        if (items.some(item => item && item.name === name)) return res.status(409).json({ error: '같은 이름의 아이템이 있습니다. 다른 패키지 이름을 입력하세요.' });
        if (b.withImage) {
            if (/[\\/\0]/.test(name) || name === '.' || name === '..' || name.length > 150) return res.status(400).json({ error: '이미지를 등록할 패키지 이름에 경로 문자를 사용할 수 없습니다.' });
            await assetStore.ready;
            if (assetStore.getLocalFilePath('itemImage', '번들/' + name + '.png')) return res.status(409).json({ error: '같은 이름의 패키지 이미지가 있습니다. 다른 패키지 이름을 입력하세요.' });
        }

        const REWARD_KINDS = ['아이템', '캐릭터카드', '아바타', '무기', '갑옷', '장신구', '보조', '아티팩트', '펫', '칭호', '골드', '가넷', '포인트', '마일리지', '경험치'];
        const equipmentTypes = { '무기': ['weapon', 'weapon_id'], '갑옷': ['armor', 'armor_id'], '장신구': ['accessory', 'accessory_id'], '보조': ['support', 'support_id'], '아티팩트': ['artifact', 'artifact_id'] };
        const referenceKeys = new Set(rewards.flatMap(r => equipmentTypes[r?.type] ? ['Equipment'] : r?.type === '펫' ? ['Pet'] : ['아바타', '캐릭터카드'].includes(r?.type) ? ['Fashion'] : []));
        await Promise.all([...referenceKeys].map(key => rpgenius.loadRpgeniusDataEntry(key)));
        const equipment = rpgenius.getDataCache('Equipment', {});
        const fashion = rpgenius.getDataCache('Fashion', []);
        const characterCards = readJson(CHARACTER_CARDS_PATH, []);
        const bundleEntries = [];
        for (const r of rewards) {
            if (!r || typeof r !== 'object') return res.status(400).json({ error: '보상 정보를 확인하세요.' });
            const type = String(r.type || '');
            const min = r.count && typeof r.count === 'object' ? r.count.min : r.count;
            const max = r.count && typeof r.count === 'object' ? r.count.max : r.count;
            if (!REWARD_KINDS.includes(type)) return res.status(400).json({ error: '지원하지 않는 보상 타입: ' + type });
            if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min <= 0 || max < min) return res.status(400).json({ error: '보상 수량 범위가 잘못되었습니다.' });
            if ([...Object.keys(equipmentTypes), '펫', '칭호', '아바타'].includes(type) && (min !== 1 || max !== 1)) return res.status(400).json({ error: type + ' 보상은 한 항목당 1개씩 지급합니다.' });
            const entry = { type, count: { min, max } };
            if (type === '아이템') {
                const itemId = r.item_id;
                if (!Number.isInteger(itemId) || itemId < 0 || !items[itemId]) return res.status(400).json({ error: '존재하지 않는 아이템: #' + r.item_id });
                entry.item_id = itemId;
            } else if (equipmentTypes[type]) {
                const [slot, key] = equipmentTypes[type];
                if (!Number.isInteger(r[key]) || r[key] < 0 || !equipment[slot]?.[r[key]]) return res.status(400).json({ error: type + ' 보상을 선택하세요.' });
                entry[key] = r[key];
            } else if (type === '펫') {
                if (!Number.isInteger(r.pet_id) || r.pet_id < 0 || !rpgenius.getPetData(r.pet_id)) return res.status(400).json({ error: '펫 보상을 선택하세요.' });
                entry.pet_id = r.pet_id;
            } else if (type === '칭호') {
                if (!rpgenius.getTitleById(r.title_id)) return res.status(400).json({ error: '칭호 보상을 선택하세요.' });
                entry.title_id = r.title_id;
            } else if (type === '아바타') {
                if (!fashion.some(skin => skin && skin.name === r.fashion)) return res.status(400).json({ error: '아바타 보상을 선택하세요.' });
                entry.fashion = r.fashion;
            } else if (type === '캐릭터카드') {
                const star = r.display_star != null ? r.display_star : Number(r.star || 0) + 1;
                if (!Number.isInteger(r.card_id) || r.card_id < 0 || !characterCards[r.card_id]) return res.status(400).json({ error: '캐릭터 카드를 선택하세요.' });
                if (!Number.isInteger(star) || star < 1 || star > 12) return res.status(400).json({ error: '캐릭터 카드 성급은 1~12여야 합니다.' });
                const cardType = r.card_type || '일반';
                if (!['일반', '전직', '각성', '광폭'].includes(cardType)) return res.status(400).json({ error: '캐릭터 카드 타입을 확인하세요.' });
                if (cardType === '광폭' && !rpgenius.berserk.definition({ id: r.card_id, star: star - 1, type: cardType })) return res.status(400).json({ error: '광폭 카드는 광폭 스킬이 있는 캐릭터의 5성 이상 카드여야 합니다.' });
                Object.assign(entry, { card_id: r.card_id, display_star: star, card_type: cardType });
                if (r.skin) {
                    if (!fashion.some(skin => skin && rpgenius.avatarKey(skin) === r.skin && (skin.primary_card || []).map(Number).includes(r.card_id) && star - 1 >= Number(skin.requireStar || 0))) return res.status(400).json({ error: '해당 캐릭터 카드에 적용할 수 없는 아바타입니다.' });
                    entry.skin = r.skin;
                }
            }
            bundleEntries.push(entry);
        }

        const bundles = structuredClone(rpgenius.getDataCache('Bundle', []) || []);
        bundles.push(bundleEntries);
        const bundleIndex = bundles.length - 1;

        const newItem = { name, type: '번들', desc, pack: bundleIndex };
        if (b.noTrade) newItem.no_trade = true;
        items.push(newItem);
        const itemIndex = items.length - 1;

        if (b.purchaseScope !== undefined && !['account', 'character'].includes(b.purchaseScope)) return res.status(400).json({ error: '구매 제한 단위를 확인해주세요.' });
        const shopEntry = { shopId: shopCatalog.newShopItemId(), ...(b.purchaseScope ? { purchaseScope: b.purchaseScope } : {}), type: '아이템', item_id: itemIndex, count: 1, price: { goods, amount } };
        const limits = {};
        ['max', 'daily', 'weekly', 'monthly', 'global'].forEach(k => {
            const v = Math.floor(Number(b.limits && b.limits[k]));
            if (Number.isFinite(v) && v > 0) limits[k] = v;
        });
        if (Object.keys(limits).length) shopEntry.limits = limits;
        shop[shopType].push(shopEntry);
        await rpgenius.saveShopPackage(shop, items, bundles);

        res.json({ ok: true, bundleIndex, itemIndex, shopType, shopId: shopEntry.shopId, shopIndex: shop[shopType].length - 1 });
    } catch (e) {
        console.error('package create error:', e);
        res.status(e.status || 500).json({ error: e.message || '서버 오류' });
    }
});

server.post('/api/admin/shop-limits/reset', requireAdmin, async (req, res) => {
    const scope = String((req.body && req.body.scope) || '').trim();
    const shopType = String((req.body && req.body.shopType) || '').trim();
    const shopId = String((req.body && req.body.shopId) || '');
    const selectedIds = req.body && req.body.shopIds;
    if (!['all', 'shop', 'item', 'items'].includes(scope)) return res.status(400).json({ error: '초기화 범위가 올바르지 않습니다.' });
    if (scope != 'all' && !shopType) return res.status(400).json({ error: '상점 종류를 선택해주세요.' });
    if (scope == 'item' && !shopId) return res.status(400).json({ error: '상품 ID가 없습니다. 상점을 다시 불러와주세요.' });
    if (scope == 'items' && (!Array.isArray(selectedIds) || !selectedIds.length || selectedIds.some(id => typeof id !== 'string' || !id))) return res.status(400).json({ error: '초기화할 상품을 선택해주세요.' });
    try {
        await rpgenius.loadRpgeniusDataEntry('Shop');
        const shops = rpgenius.getDataCache('Shop', {});
        if (scope != 'all' && !Array.isArray(shops[shopType])) return res.status(400).json({ error: '존재하지 않는 상점입니다.' });
        const requestedIds = scope == 'items' ? [...new Set(selectedIds)] : [shopId];
        const shopIds = scope == 'all' ? [] : shops[shopType].map(item => item.shopId).filter(id => scope == 'shop' || requestedIds.includes(id));
        if ((scope == 'item' || scope == 'items') && shopIds.length != requestedIds.length) return res.status(409).json({ error: '선택한 상품이 변경되었거나 저장되지 않았습니다. 상점을 저장하거나 다시 불러와주세요.' });
        const users = await rpgenius.getAllRPGUsers();
        let userUpdated = 0;
        const processedAccounts = new Set();
        for (const snapshot of users) {
            await rpgenius.enqueueFieldAction(snapshot, async () => {
                const user = await rpgenius.getUserByPrimaryId(snapshot.id), ownerId = user.accountId || user.id;
                const fields = ['characterShopPurchases', ...(!processedAccounts.has(ownerId) ? ['shopPurchases'] : [])];
                processedAccounts.add(ownerId);
                let changed = false;
                for (const field of fields) {
                    if (!user[field] || typeof user[field] !== 'object') continue;
                    if (scope === 'all') {
                        if (Object.keys(user[field]).length) { delete user[field]; changed = true; }
                    } else if (shopCatalog.resetShopRecords(user[field], shopIds) > 0) changed = true;
                }
                if (changed) { await user.save(); userUpdated++; }
            });
        }
        await rpgenius.loadRpgeniusDataEntry('ShopState');
        const state = rpgenius.getDataCache('ShopState', {}) || {};
        let globalUpdated = 0;
        if (scope == 'all') {
            globalUpdated = Object.keys(state).length;
            await rpgenius.saveRpgeniusDataEntry('ShopState', {});
        } else {
            globalUpdated = shopCatalog.resetShopRecords(state, shopIds);
            if (globalUpdated) await rpgenius.saveRpgeniusDataEntry('ShopState', state);
        }
        res.json({ ok: true, scope, shopType, shopId, shopIds, userUpdated, globalUpdated });
    } catch (e) {
        console.error('shop limit reset error:', e);
        res.status(500).json({ error: e.message || '서버 오류' });
    }
});

// ===== 거래 로그 (관리자) =====

server.get('/api/admin/tradelog', requireAdmin, async (req, res) => {
    try {
        const list = await getTradeLogList();
        const limit = Math.min(2000, Math.max(1, Number(req.query.limit || 500)));
        res.json({ items: list.slice(0, limit), total: list.length });
    } catch (e) {
        console.error('tradelog list error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.get('/api/admin/event-dice-logs', requireAdmin, async (req, res) => {
    try {
        let data = rpgenius.getDataCache('Logs', null);
        if (!data) {
            await rpgenius.loadRpgeniusDataEntry('Logs');
            data = rpgenius.getDataCache('Logs', null);
        }
        const list = data && Array.isArray(data.eventDice) ? data.eventDice : [];
        const limit = Math.min(5000, Math.max(1, Number(req.query.limit || 1000)));
        res.json({ items: list.slice(0, limit), total: list.length });
    } catch (e) {
        console.error('event dice logs list error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.get('/api/admin/point-usage', requireAdmin, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    let params;
    try { params = pointUsage.filters(req.query); }
    catch (error) { return res.status(400).json({ error: error.message }); }
    try {
        params.p_admin_ids = [...new Set((await rpgenius.getAllRPGUsers()).filter(user => user.isAdmin).map(user => String(user.accountId ? user.accountId.slice('account:'.length) : user.id)))];
        const data = await pointUsage.report(params);
        res.json({ ...data, delivery: rpgenius.getPointUsageDeliveryStatus(), timezone: 'Asia/Seoul' });
    } catch (error) { res.status(503).json({ error: error.message }); }
});

server.get('/api/admin/point-logs', requireAdmin, async (req, res) => {
    try {
        let data = rpgenius.getDataCache('PointLogs', null);
        if (!data) {
            await rpgenius.loadRpgeniusDataEntry('PointLogs');
            data = rpgenius.getDataCache('PointLogs', null);
        }
        const list = Array.isArray(data) ? data : [];
        res.json({ items: list.slice().reverse(), total: list.length });
    } catch (e) {
        console.error('point logs list error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

server.post('/api/admin/point-logs/cancel', requireAdmin, async (req, res) => {
    if (!supabaseP) return res.status(503).json({ error: '충전 기능이 설정되지 않았습니다.' });
    const id = String((req.body && req.body.id) || '');
    if (!id) return res.status(400).json({ error: '취소할 로그 ID가 없습니다.' });
    // 중간 실패 시 역순으로 실행되는 보상(rollback) 스택
    const rollback = [];
    try {
        await rpgenius.loadRpgeniusDataEntry('PointLogs').catch(() => {});
        const cached = rpgenius.getDataCache('PointLogs', []);
        const logs = Array.isArray(cached) ? cached.slice() : [];
        const entry = logs.find(l => l && l.id === id);
        if (!entry) return res.status(404).json({ error: '해당 충전 기록을 찾을 수 없습니다. (이미 취소되었을 수 있습니다)' });

        const amount = Number(entry.amount || 0);
        const lotto = Number(entry.lotto || 0);
        const company = Number(entry.company || 0);
        const lukim = Number(entry.lukim || 0);
        const kinder = Number(entry.kinder || 0);

        // 보유 rpgenius 포인트 확인
        const user = await rpgenius.getRPGUserByName(entry.nickname);
        if (!user) return res.status(404).json({ error: '유저를 찾을 수 없습니다.' });
        const curPoint = Number(user.point || 0);
        if (curPoint < amount) {
            return res.status(400).json({ error: '보유 포인트(' + curPoint.toLocaleString('ko-KR') + ')가 취소 포인트(' + amount.toLocaleString('ko-KR') + ')보다 적어 취소할 수 없습니다.' });
        }

        // 충전의 역연산 (각 단계마다 보상 등록)
        // 1) 포인트 회수
        const newPoint = curPoint - amount;
        const curTotalPoint = Number(user.total_point || 0);
        user.point = newPoint;
        user.total_point = Math.max(0, curTotalPoint - amount);
        const usageId = pointUsage.record(user, { amount, kind: 'adjustment', category: 'charge_cancel', action: 'refund', productName: '충전 취소 회수', details: { chargeLogId: id, admin: req.session.name } });
        const saved = await user.save();
        if (!saved.success) throw saved.result[0];
        rollback.push(async () => {
            user.point = curPoint; user.total_point = curTotalPoint;
            pointUsage.record(user, { amount: -amount, kind: 'reversal', category: 'charge_cancel', action: 'rollback', productName: '충전 취소 실패 복구', details: { reversesId: usageId, chargeLogId: id } });
            await user.save();
        });

        // 2) 충전 계정 잔액 환불 (NameMatch 치환 적용)
        const storeNickname = await resolveStoreNickname(entry.nickname);
        const refundedBalance = await addSupabaseUserBalance(storeNickname, amount);
        rollback.push(() => addSupabaseUserBalance(storeNickname, -amount));

        // 3) 분배 회수
        await addSupabaseUserBalance('로또기금', -lotto);
        rollback.push(() => addSupabaseUserBalance('로또기금', lotto));
        await addSupabaseCompanyBalance('익테봇', -company);
        rollback.push(() => addSupabaseCompanyBalance('익테봇', company));
        await addSupabaseUserBalance('Lukim9', -lukim);
        rollback.push(() => addSupabaseUserBalance('Lukim9', lukim));
        await addSupabaseUserBalance('유치원생', -kinder);
        rollback.push(() => addSupabaseUserBalance('유치원생', kinder));

        // 4) 로그에서 제거
        await rpgenius.saveRpgeniusDataEntry('PointLogs', logs.filter(l => l !== entry));

        // 5) 카카오 알림 (성공 후 best-effort)
        sendKakaoNotice(POINT_CHARGE_NOTICE_CHANNEL_ID,
            '[ RPGenius 환불 ]\n' +
            '✅ ' + entry.nickname + ' ' + amount.toLocaleString('ko-KR') + ' P 환불 완료\n' +
            '💰 포인트 상점 잔액: ' + refundedBalance.toLocaleString('ko-KR') + ' P\n' +
            '💰 RPGenius 잔액: ' + newPoint.toLocaleString('ko-KR') + ' P\n' +
            '\n' +
            '- 로또기금: -' + lotto.toLocaleString('ko-KR') + ' P\n' +
            '- 익테봇: -' + company.toLocaleString('ko-KR') + ' P\n' +
            '- 유치원생: -' + kinder.toLocaleString('ko-KR') + ' P\n' +
            '- Lukim9: -' + lukim.toLocaleString('ko-KR') + ' P');

        res.json({ ok: true });
    } catch (e) {
        console.error('point log cancel error:', e);
        for (const undo of rollback.reverse()) {
            try { await undo(); } catch (re) { console.error('point log cancel rollback failed:', re); }
        }
        res.status(500).json({ error: '취소 처리에 실패하여 원래 상태로 복구했습니다.' });
    }
});

server.delete('/api/admin/tradelog', requireAdmin, async (req, res) => {
    try {
        await saveTradeLogList([]);
        res.json({ ok: true });
    } catch (e) {
        console.error('tradelog clear error:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

// ===== PITR 복원 / 마이그레이션 (관리자) =====

function getPitrTableInfo(table) {
    const name = String(table || '').trim();
    if (!PITR_TABLES[name]) throw new Error('허용되지 않은 테이블입니다.');
    return { name, ...PITR_TABLES[name] };
}

function serializeTableDescription(desc) {
    if (!desc) return null;
    return {
        name: desc.TableName,
        status: desc.TableStatus,
        itemCount: desc.ItemCount || 0,
        sizeBytes: desc.TableSizeBytes || 0,
        createdAt: desc.CreationDateTime
    };
}

async function describeDynamoTable(tableName) {
    try {
        const out = await dynamoClient.send(new DescribeTableCommand({ TableName: tableName }));
        return serializeTableDescription(out.Table);
    } catch (e) {
        if (e && e.name == 'ResourceNotFoundException') return null;
        throw e;
    }
}

async function scanTableSample(tableName, limit) {
    const out = await dynamoDocClient.send(new ScanCommand({ TableName: tableName, Limit: Math.min(25, Math.max(1, Number(limit || 10))) }));
    return out.Items || [];
}

async function batchWriteAll(tableName, items) {
    let written = 0;
    for (let i = 0; i < items.length; i += 25) {
        let requestItems = {
            [tableName]: items.slice(i, i + 25).map(item => ({ PutRequest: { Item: item } }))
        };
        while (requestItems[tableName] && requestItems[tableName].length > 0) {
            const out = await dynamoDocClient.send(new BatchWriteCommand({ RequestItems: requestItems }));
            requestItems = out.UnprocessedItems || {};
            if (requestItems[tableName] && requestItems[tableName].length > 0) await new Promise(resolve => setTimeout(resolve, 500));
        }
        written += items.slice(i, i + 25).length;
    }
    return written;
}

async function copyTableItems(sourceTable, targetTable) {
    let ExclusiveStartKey = null;
    let total = 0;
    do {
        const out = await dynamoDocClient.send(new ScanCommand({ TableName: sourceTable, ExclusiveStartKey }));
        const items = out.Items || [];
        if (items.length > 0) total += await batchWriteAll(targetTable, items);
        ExclusiveStartKey = out.LastEvaluatedKey;
    } while (ExclusiveStartKey);
    return total;
}

server.get('/api/admin/pitr/status', requireAdmin, async (req, res) => {
    try {
        const table = getPitrTableInfo(req.query.table || 'rpgenius_user');
        const backups = await dynamoClient.send(new DescribeContinuousBackupsCommand({ TableName: table.name }));
        const pitr = backups.ContinuousBackupsDescription && backups.ContinuousBackupsDescription.PointInTimeRecoveryDescription || {};
        const live = await describeDynamoTable(table.name);
        res.json({
            table: table.name,
            label: table.label,
            live,
            pitr: {
                status: pitr.PointInTimeRecoveryStatus || 'UNKNOWN',
                earliest: pitr.EarliestRestorableDateTime || null,
                latest: pitr.LatestRestorableDateTime || null
            }
        });
    } catch (e) {
        console.error('pitr status error:', e);
        res.status(500).json({ error: e.message || '서버 오류' });
    }
});

server.get('/api/admin/pitr/live', requireAdmin, async (req, res) => {
    try {
        const table = getPitrTableInfo(req.query.table || 'rpgenius_user');
        res.json({ table: table.name, info: await describeDynamoTable(table.name), sample: await scanTableSample(table.name, req.query.limit || 10) });
    } catch (e) {
        console.error('pitr live preview error:', e);
        res.status(500).json({ error: e.message || '서버 오류' });
    }
});

server.post('/api/admin/pitr/restore', requireAdmin, async (req, res) => {
    try {
        const table = getPitrTableInfo(req.body && req.body.table || 'rpgenius_user');
        const useLatest = !!(req.body && req.body.useLatest);
        const restoreTimeRaw = String(req.body && req.body.restoreTime || '').trim();
        if (!useLatest && !restoreTimeRaw) return res.status(400).json({ error: '복원 시점을 입력해주세요.' });
        const restoreDate = useLatest ? null : new Date(restoreTimeRaw);
        if (!useLatest && Number.isNaN(restoreDate.getTime())) return res.status(400).json({ error: '복원 시점 형식이 올바르지 않습니다.' });

        const backups = await dynamoClient.send(new DescribeContinuousBackupsCommand({ TableName: table.name }));
        const pitr = backups.ContinuousBackupsDescription && backups.ContinuousBackupsDescription.PointInTimeRecoveryDescription || {};
        if (pitr.PointInTimeRecoveryStatus != 'ENABLED') return res.status(400).json({ error: table.name + ' PITR이 활성화되어 있지 않습니다.' });
        if (!useLatest) {
            const earliest = new Date(pitr.EarliestRestorableDateTime);
            const latest = new Date(pitr.LatestRestorableDateTime);
            if (restoreDate < earliest || restoreDate > latest) return res.status(400).json({ error: '복원 가능 범위를 벗어난 시점입니다.' });
        }

        const jobId = crypto.randomBytes(8).toString('hex');
        const targetTable = table.name + '_restore_' + Date.now();
        const params = {
            SourceTableName: table.name,
            TargetTableName: targetTable,
            UseLatestRestorableTime: useLatest
        };
        if (!useLatest) params.RestoreDateTime = restoreDate;
        await dynamoClient.send(new RestoreTableToPointInTimeCommand(params));
        pitrJobs[jobId] = {
            id: jobId,
            sourceTable: table.name,
            targetTable,
            restoreTime: useLatest ? 'latest' : restoreDate.toISOString(),
            createdAt: new Date().toISOString(),
            migratedAt: null,
            migratedCount: 0
        };
        res.json({ ok: true, job: pitrJobs[jobId] });
    } catch (e) {
        console.error('pitr restore error:', e);
        res.status(500).json({ error: e.message || '서버 오류' });
    }
});

server.get('/api/admin/pitr/jobs/:id', requireAdmin, async (req, res) => {
    try {
        const job = pitrJobs[String(req.params.id || '')];
        if (!job) return res.status(404).json({ error: '복원 작업을 찾을 수 없습니다.' });
        const info = await describeDynamoTable(job.targetTable);
        const sample = info && info.status == 'ACTIVE' ? await scanTableSample(job.targetTable, req.query.limit || 10) : [];
        res.json({ job, info, sample });
    } catch (e) {
        console.error('pitr job status error:', e);
        res.status(500).json({ error: e.message || '서버 오류' });
    }
});

server.post('/api/admin/pitr/jobs/:id/migrate', requireAdmin, async (req, res) => {
    try {
        const job = pitrJobs[String(req.params.id || '')];
        if (!job) return res.status(404).json({ error: '복원 작업을 찾을 수 없습니다.' });
        if (String(req.body && req.body.confirm || '').trim() != '마이그레이션') return res.status(400).json({ error: '확인 문구가 올바르지 않습니다.' });
        const info = await describeDynamoTable(job.targetTable);
        if (!info || info.status != 'ACTIVE') return res.status(400).json({ error: '복원 테이블이 아직 ACTIVE 상태가 아닙니다.' });
        const count = await copyTableItems(job.targetTable, job.sourceTable);
        job.migratedAt = new Date().toISOString();
        job.migratedCount = count;
        if (job.sourceTable == 'rpgenius_data') {
            for (const key of rpgenius.RPGENIUS_DATA_KEYS) await rpgenius.loadRpgeniusDataEntry(key).catch(() => null);
        }
        if (job.sourceTable == 'rpgenius_user') {
            // 복원된 DB가 정답 — 메모리 캐시의 미반영 변경을 폐기하고 강제 리로드 (안 하면 flush가 복원본을 되돌린다)
            await rpgenius.reloadAllUsersFromDb(true).catch(e => console.error('user cache reload after migrate error:', e));
        }
        res.json({ ok: true, job });
    } catch (e) {
        console.error('pitr migrate error:', e);
        res.status(500).json({ error: e.message || '서버 오류' });
    }
});

// 외부에서 rpgenius_user를 직접 수정한 뒤(콘솔 보정, 별도 프로세스의 테스트 등) 메모리 캐시를 DB와 다시 맞춘다.
// force=true면 미반영 로컬 변경도 폐기하고 DB를 그대로 미러링한다.
server.post('/api/admin/users/reload-cache', requireAdmin, async (req, res) => {
    try {
        const force = !!(req.body && req.body.force);
        if (!force) await rpgenius.flushAllDirtyUsers();
        const count = await rpgenius.reloadAllUsersFromDb(force);
        res.json({ ok: true, count, force });
    } catch (e) {
        console.error('user cache reload error:', e);
        res.status(500).json({ error: e.message || '서버 오류' });
    }
});

server.delete('/api/admin/pitr/jobs/:id/table', requireAdmin, async (req, res) => {
    try {
        const job = pitrJobs[String(req.params.id || '')];
        if (!job) return res.status(404).json({ error: '복원 작업을 찾을 수 없습니다.' });
        await dynamoClient.send(new DeleteTableCommand({ TableName: job.targetTable }));
        job.deletedAt = new Date().toISOString();
        res.json({ ok: true, job });
    } catch (e) {
        console.error('pitr delete table error:', e);
        res.status(500).json({ error: e.message || '서버 오류' });
    }
});

// ===== HTML =====

function readJson(filePath, fallback) {
    try {
        return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch (e) {
        return fallback;
    }
}

function comma(n) {
    return Number(n || 0).toLocaleString('ko-KR');
}

function formatStar(star) {
    const displayStar = Number(star || 0) + 1;
    if (displayStar == 10) return '𝛧';
    if (displayStar == 11) return '𝛴';
    if (displayStar == 12) return '𝛀';
    return displayStar + '성';
}

function getMaxExpForLevel(level) {
    const table = readJson(path.join(__dirname, 'DB', 'RPGenius', 'ExpTable.json'), []);
    const value = table[Math.max(1, Number(level || 1)) - 1];
    return typeof value == 'number' ? value : 0;
}

function getCardImageUrl(card, user, square = false, characterData) {
    const data = characterData || (card && readJson(CHARACTER_CARDS_PATH, [])[card.id]);
    if (!data) return null;
    const type = ['전직', '각성', '광폭'].includes(card.type) ? card.type : '일반';
    const prestige = type === '일반' && user && user.prestige === true;
    const spec = {
        name: data.name,
        star: Number(card.star || 0),
        type,
        skin: typeof card.skin == 'string' ? card.skin.trim() : '',
        prestige,
        square
    };
    if (!cardComposite.canCompose(spec)) return null;
    const params = ['name=' + encodeURIComponent(spec.name), 'star=' + spec.star, 'type=' + encodeURIComponent(spec.type)];
    if (square) params.push('square=1');
    else if (type === '광폭') params.push('frame=2');
    if (spec.skin) params.push('skin=' + encodeURIComponent(spec.skin), 'skinArt=2');
    if (spec.prestige) params.push('prestige=1');
    if (card.berserkSpecter) params.push('berserkSpecter=1');
    if (card.specter) params.push('specter=1');
    if (rpgenius.getCardAwakeningSpecter(card)) params.push('awakeningSpecter=1');
    return '/card-image?' + params.join('&');
}

function getCardIconUrl(card, user, characterData) {
    return getCardImageUrl(card, user, true, characterData);
}

function getCharacterCoverImageUrl(data, type = '일반') {
    const file = data?.name && cardComposite.getCoverPath(data.name, type);
    if (!file) return null;
    return '/card-image?name=' + encodeURIComponent(data.name) + '&cover=' + encodeURIComponent(type) + '&v=' + fs.statSync(file).mtimeMs;
}

function getJobCoverImageUrl(data) {
    return getCharacterCoverImageUrl(data, '전직');
}

function getItemImageUrl(dir, file) {
    const filePath = path.join(ITEM_IMAGE_PATH, dir, file);
    if (!fs.existsSync(filePath)) return null;
    return '/item-image?dir=' + encodeURIComponent(dir) + '&file=' + encodeURIComponent(file);
}

function getAuctionFrameUrl(kind, rarity) {
    if (kind == 'item') return getItemImageUrl('프레임', '아이템.png');
    if (kind == 'equipment') return getItemImageUrl('프레임', '[장비]' + String(rarity || '') + '.png');
    return null;
}

function getItemIconUrl(item) {
    if (!item || !item.type || !item.name) return null;
    if (item.name === eventTicketName) return getItemImageUrl('사용', ticketName + '.png');
    if (item.name === '아바타 상자') return getItemImageUrl(String(item.type), '아바타 상자.png') || getItemImageUrl(String(item.type), '패션 상자.png');
    if (item.use === '전직프레스티지') return getItemImageUrl(String(item.type), '전직 프레스티지 증표.png');
    if (['제타 각성 캐릭터 변환석', '시그마 각성 캐릭터 변환석', '오메가 각성 캐릭터 변환석'].includes(item.name)) return getItemImageUrl('사용', '각성 캐릭터 변환석.png');
    if (['제타 광폭 캐릭터 변환석', '시그마 광폭 캐릭터 변환석', '오메가 광폭 캐릭터 변환석'].includes(item.name)) return getItemImageUrl('사용', '광폭 캐릭터 변환석.png');
    const paradiseRewardIcons = { '천상의 회랑 입장권': 'ticket', '천상의 증표': 'heaven-token', '지옥 열쇠': 'hell-key', '화려한 지옥 열쇠': 'hell-key-ornate', '찬란한 지옥 열쇠': 'hell-key-radiant' };
    if (paradiseRewardIcons[item.name]) {
        // 관리자 아이템 이미지를 우선하고, 아직 등록되지 않은 아이템만 기존 낙원 에셋을 사용한다.
        const file = item.name + '.png', itemUrl = getItemImageUrl(String(item.type), file);
        const fallback = '낙원/' + paradiseRewardIcons[item.name] + '.webp';
        const imagePath = itemUrl ? path.join(ITEM_IMAGE_PATH, String(item.type), file) : path.join(RPG_UI_PATH, fallback);
        const url = itemUrl || '/rpg-ui?file=' + encodeURIComponent(fallback);
        const version = fs.existsSync(imagePath) ? fs.statSync(imagePath).mtimeMs : 0;
        return url + '&v=' + version;
    }
    if (item.name === '곡괭이 상자 열쇠') return '/static/assets/point-mine/key.png';
    if (item.name === '윷') return '/item-image?dir=%EC%9D%B4%EB%B2%A4%ED%8A%B8&file=%EC%9C%B7.png';
    if (item.name === '송편') return getItemImageUrl('이벤트', '송편.png');
    if (item.use == '축복사용권') {
        const blessing = rpgenius.BLESSING_DEFINITIONS[item.blessing];
        return blessing ? getItemImageUrl('사용', blessing.name + ' 사용권.png') : null;
    }
    // 보주/스펙터는 type이 '사용'(use 디스패치용)이지만 이미지는 itemImage/보주/·itemImage/스펙터/에 있다
    if (item.use === '스펙터') {
        const sharedImage = rpgenius.findSpecterByName(item.name)?.image;
        if (sharedImage) return getItemImageUrl('스펙터', sharedImage);
    }
    const dir = item.use == '보주' ? '보주' : (item.use == '스펙터' ? '스펙터' : String(item.type));
    // 광폭의 결정과 조각은 관리자 이미지가 없으면 함께 배포한 그림을 쓴다.
    return getItemImageUrl(dir, String(item.name) + '.png')
        || (['광폭의 결정', '광폭의 결정 조각'].includes(item.name) ? '/static/assets/berserk/items/' + encodeURIComponent(item.name + '.png') : null);
}

function getEquipmentIconUrl(data) {
    if (!data || !data.name || !data.rarity) return null;
    return getItemImageUrl('장비', String(data.rarity) + ' ' + String(data.name) + '.png');
}

function getPetIconUrl(data) {
    if (!data || !data.name || !data.rarity) return null;
    return getItemImageUrl('펫', String(data.rarity) + ' ' + String(data.name) + '.png');
}

function formatPetRemainText(pet) {
    if (!pet || !pet.expireAt) return '';
    const diff = Number(pet.expireAt) - Date.now();
    if (diff <= 0) return '만료됨';
    const days = Math.floor(diff / 86400000);
    const hours = Math.floor((diff % 86400000) / 3600000);
    if (days > 0) return days + '일 ' + hours + '시간 남음';
    if (hours > 0) return hours + '시간 남음';
    const mins = Math.floor((diff % 3600000) / 60000);
    return (mins > 0 ? mins + '분' : '1시간 미만') + ' 남음';
}

function buildPetSetEffectForUser(data, activeSets) {
    if (!data || !data.set) return null;
    const found = (activeSets || []).find(s => s.name === String(data.set));
    if (!found) return null;
    return {
        name: found.name,
        count: found.count,
        total: found.total,
        tiers: found.applied.map(a => ({ tier: a.tier, lines: rpgenius.formatPetSetEffectLines(a.effect).map(l => l.replace(/^-\s*/, '')) }))
    };
}

function buildInventoryPets(user) {
    const activeSets = rpgenius.getActivePetSetEffects(user);
    const version = inventoryVersion(user, 'pet');
    const result = [];
    let number = 1;
    const add = (pet, equipped, meta) => {
        const data = rpgenius.getPetData(pet.id);
        const itemNumber = number++;
        if (!data) return;
        const level = Number(pet.level || 0);
        result.push({
            type: 'pet',
            typeLabel: '펫',
            version,
            extractable: !equipped && !!rpgenius.PET_EXTRACT_YIELD[data.rarity],
            id: Number(pet.id),
            number: itemNumber,
            source: meta && meta.source || (equipped ? 'equipped' : 'inventory'),
            index: meta && typeof meta.index != 'undefined' ? Number(meta.index) : null,
            name: data.name,
            rarity: data.rarity,
            level,
            equipped: !!equipped,
            expired: rpgenius.isPetExpired(pet),
            expiryText: formatPetRemainText(pet),
            tradeCount: Number(pet.tradeCount || 0),
            statLines: dexStatLines(rpgenius.formatEquipmentBaseStatLines(data, level)),
            autoPotion: rpgenius.collectPetSpecialObjects(data, level).some(sp => sp.autoPotion),
            specialLines: rpgenius.collectPetSpecialObjects(data, level).flatMap(sp => rpgenius.formatPetSpecialLines(sp) || []).map(l => l.replace(/^-\s*/, '')),
            setEffect: buildPetSetEffectForUser(data, activeSets),
            iconUrl: getPetIconUrl(data),
            frameUrl: getAuctionFrameUrl('equipment', data.rarity)
        });
    };
    (user.inventory && Array.isArray(user.inventory.pet) ? user.inventory.pet : []).forEach((pet, index) => add(pet, false, { source: 'inventory', index }));
    rpgenius.getEquippedPets(user).forEach(pet => add(pet, true, { source: 'equipped' }));
    return result;
}

function getItemDisplayAssets(item) {
    if (!item || !item.name) return { frameUrl: getAuctionFrameUrl('item'), iconUrl: null };
    const m = String(item.name).match(/^(.+)\s장비\s상자$/);
    if (m) {
        return {
            frameUrl: getAuctionFrameUrl('equipment', m[1]),
            iconUrl: getItemImageUrl('가챠', '개봉 후 장비 상자.png')
        };
    }
    let frameUrl;
    if (item.type == '미끼') frameUrl = getItemImageUrl('프레임', '미끼.png');
    else frameUrl = getAuctionFrameUrl('item');
    let iconUrl;
    if (/^\d+프로\s\+9\s장비\s강화권$/.test(String(item.name))) {
        iconUrl = getItemImageUrl(String(item.type || '사용'), '9강 장비강화권.png');
    } else {
        iconUrl = getItemIconUrl(item);
    }
    return { frameUrl, iconUrl };
}

function buildSlotEffectInfo(card, data) {
    if (!data || !data.slot_effect) return null;
    const star = Number(card && card.star || 0);
    const eff = data.slot_effect;
    const requireStar = 4;
    const hasValues = Array.isArray(eff.values) && eff.values.length > 0;
    const baseValue = hasValues ? Number(eff.values[0] || 0) : Number(eff.base || 0);
    const perLevel = hasValues ? 0 : Number(eff.per_level || 0);
    const currentValue = rpgenius.getSlotEffectValueAtStar(eff, star);
    const fmt = v => eff.type === 'seconds' ? String(v) + '초' : eff.type == 'flat' ? String(v) : (Math.round(Number(v || 0) * 1000) / 10) + '%';
    return {
        name: eff.name,
        type: eff.type || 'percent',
        baseText: fmt(baseValue),
        perLevelText: hasValues ? '' : fmt(perLevel),
        valuesText: hasValues ? rpgenius.formatSlotEffectProgression(eff) : '',
        currentText: fmt(currentValue),
        active: star >= requireStar,
        requireStarText: (requireStar + 1) + '성',
        currentStarText: (star + 1) + '성'
    };
}

function buildSkillInfo(card, user, context) {
    const characterCards = context?.characterCards || readJson(CHARACTER_CARDS_PATH, []);
    const skills = context?.skills || readJson(path.join(__dirname, 'DB', 'RPGenius', 'Skills.json'), []);
    const data = card && characterCards[card.id];
    if (!data || !Array.isArray(data.skills)) return [];
    const stats = context?.stats || rpgenius.calculateUserStats(user);
    const slotEffects = context?.slotEffects || rpgenius.calculateCardSlotEffects(user);
    const star = Number(card && card.star || 0);
    return data.skills.map(skillIndex => {
        const skill = skills[skillIndex];
        if (!skill) return null;
        const mpCost = skill.hp_rate ? (stats.ehyu ? ehyu.cost(stats, skill, require('./paradise').getResources(user).hp) : skill.hp_rate * 100) : Number(card.id) === randoCharacters.KINO_ID ? randoCharacters.mentalCost(stats, skill) : Math.max(0, Math.round(Number(skill.mp_cost || 0) * (1 - Math.min(1, Number(slotEffects.mpCostReduction || 0))) * (1 + Number(stats.mpReduce || 0)) * ilionCards.mpMultiplier({ ilion: Number(card.id) === ilionCards.CARD_ID, ilionStar: star }, Number(card.id) === Number(user?.main_card?.id) ? user?.field : null, skill.name, Date.now())));
        const cooltime = Math.max(0, Number(skill.cooltime || 0) + Number(stats.skillCooldown || 0));
        return {
            name: skill.name,
            mpCost,
            resourceLabel: skill.hp_rate ? (stats.ehyu ? 'HP' : '현재 HP') : Number(card.id) === randoCharacters.KINO_ID ? '정신력' : 'MP',
            baseMpCost: Number(skill.mental_cost ?? skill.mp_cost ?? 0),
            cooltimeText: rpgenius.formatCooltime(cooltime),
            descLines: rpgenius.cardAwakening.formatSkillDescription(card, skill, rpgenius.formatCurrentSkillDesc(skill, star)).split('\n').filter(Boolean)
        };
    }).filter(Boolean);
}

function serializeCard(card, user, context) {
    const characterCards = context?.characterCards || readJson(CHARACTER_CARDS_PATH, []);
    const data = card && characterCards[card.id];
    if (!data) return null;
    let classInfo = null;
    if (data.class) {
        const skills = context?.skills || readJson(path.join(__dirname, 'DB', 'RPGenius', 'Skills.json'), []);
        const stats = context?.stats || (user ? rpgenius.calculateUserStats(user) : {});
        const slotEffects = context?.slotEffects || (user ? rpgenius.calculateCardSlotEffects(user) : {});
        const star = Number(card && card.star || 0);
        classInfo = {
            name: data.class.name || '',
            slotEffects: rpgenius.getCardSlotEffectDefinitions({ ...card, type: '전직' }).map(effect => buildSlotEffectInfo(card, { slot_effect: effect })),
            skills: Array.isArray(data.class.skills) ? data.class.skills.map(skillId => {
                const skill = skills[Number(skillId)];
                if (!skill) return null;
                const mpCost = skill.hp_rate ? (stats.ehyu ? ehyu.cost(stats, skill, require('./paradise').getResources(user).hp) : skill.hp_rate * 100) : Number(card.id) === randoCharacters.KINO_ID ? randoCharacters.mentalCost(stats, skill) : Math.max(0, Math.round(Number(skill.mp_cost || 0) * (1 - Math.min(1, Number(slotEffects.mpCostReduction || 0))) * (1 + Number(stats.mpReduce || 0)) * ilionCards.mpMultiplier({ ilion: Number(card.id) === ilionCards.CARD_ID, ilionStar: star }, Number(card.id) === Number(user?.main_card?.id) ? user?.field : null, skill.name, Date.now())));
                const cooltime = Math.max(0, Number(skill.cooltime || 0) + Number(stats.skillCooldown || 0));
                return {
                    name: skill.name,
                    mpCost,
                    resourceLabel: skill.hp_rate ? (stats.ehyu ? 'HP' : '현재 HP') : Number(card.id) === randoCharacters.KINO_ID ? '정신력' : 'MP',
                    cooltimeText: rpgenius.formatCooltime(cooltime),
                    descLines: rpgenius.cardAwakening.formatSkillDescription(card, skill, rpgenius.formatCurrentSkillDesc(skill, star)).split('\n').filter(Boolean)
                };
            }).filter(Boolean) : []
        };
    }
    let specterInfo = null;
    if (card.specter) {
        const specterData = rpgenius.findSpecterByName(card.specter);
        const specterSkill = specterData ? rpgenius.getSpecterSkill(specterData) : null;
        if (specterSkill) {
            const stats = context?.stats || (user ? rpgenius.calculateUserStats(user) : {});
            const slotEffects = context?.slotEffects || (user ? rpgenius.calculateCardSlotEffects(user) : {});
            const star = Number(card.star || 0);
            const mpCost = Number(card.id) === ehyu.CARD_ID ? Number(specterSkill.mp_cost || 0) : Number(card.id) === randoCharacters.KINO_ID ? randoCharacters.mentalCost(stats, specterSkill) : Math.max(0, Math.round(Number(specterSkill.mp_cost || 0) * (1 - Math.min(1, Number(slotEffects.mpCostReduction || 0))) * (1 + Number(stats.mpReduce || 0)) * ilionCards.mpMultiplier({ ilion: Number(card.id) === ilionCards.CARD_ID, ilionStar: star }, Number(card.id) === Number(user?.main_card?.id) ? user?.field : null, specterSkill.name, Date.now())));
            const cooltime = Math.max(0, Number(specterSkill.cooltime || 0) + Number(stats.skillCooldown || 0));
            specterInfo = {
                name: specterData.name,
                skill: {
                    name: specterSkill.name,
                    mpCost,
                    resourceLabel: Number(card.id) === ehyu.CARD_ID ? 'HP' : Number(card.id) === randoCharacters.KINO_ID ? '정신력' : 'MP',
                    cooltimeText: rpgenius.formatCooltime(cooltime),
                    descLines: rpgenius.formatCurrentSkillDesc(specterSkill, star).split('\n').filter(Boolean)
                }
            };
        } else {
            specterInfo = { name: String(card.specter), skill: null };
        }
    }
    const fashion = rpgenius.getCardFashion(card);
    return {
        id: Number(card.id),
        star: Number(card.star || 0),
        starText: formatStar(card.star),
        type: card.type || '일반',
        skin: fashion?.name || card.skin || '',
        skinKey: fashion?.key,
        name: data.name,
        formatted: rpgenius.formatUserCard(card),
        imageUrl: getCardImageUrl(card, user, false, data),
        iconUrl: getCardIconUrl(card, user, data),
        slotEffect: buildSlotEffectInfo(card, data),
        slotEffects: rpgenius.getCardSlotEffectDefinitions(card).map(effect => buildSlotEffectInfo(card, { slot_effect: effect })),
        skills: buildSkillInfo(card, user, context),
        berserkSkill: rpgenius.berserk.definition(card),
        berserkSpecter: card.berserkSpecter ? { name: card.berserkSpecter, descLines: rpgenius.formatSpecterLines(rpgenius.findSpecterByName(card.berserkSpecter), card.star).slice(1) } : null,
        classInfo,
        awakening: rpgenius.cardAwakening.getDefinition(card) ? {
            descLines: rpgenius.cardAwakening.formatPassive(card).split('\n'),
            slotEffects: rpgenius.cardAwakening.getDefinition(card).slots.map(effect => buildSlotEffectInfo(card, { slot_effect: effect }))
        } : null,
        specter: specterInfo,
        awakeningSpecter: rpgenius.getCardAwakeningSpecter(card) ? {
            name: card.awakeningSpecter,
            descLines: rpgenius.formatSpecterLines(rpgenius.getCardAwakeningSpecter(card), card.star).slice(1)
        } : null
    };
}

const WEB_ITEM_USE_KEYS = new Set([
    '101레벨점핑', '축복사용권', '아티팩트옵션변경', '바인드큐브',
    '변환', '캐릭터변환', '만능캐릭터변환', '전직캐릭터변환', '각성캐릭터변환', '광폭캐릭터변환', '전직프레스티지',
    '스탯초기화', '장신구선택권',
    '보조장비리롤', '잠재능력부여', '장비강화권', '영혼석', '보주', '보주선택',
    '가위', '생명수', '초월업그레이드', '초월선택', '아이템선택', '아바타선택', '카드선택', '스펙터'
]);

function isUsableInventoryItem(item) {
    if (!item) return false;
    if (['소모품', '가챠', '번들', '미끼'].includes(item.type)) return true;
    if (item.type !== '사용') return false;
    return item.name === '유생의 강화기' || item.name === '프레스티지 증표' || WEB_ITEM_USE_KEYS.has(item.use);
}

// 웹 사용 결과 연출 분류: open(개봉·획득), transform(카드 변환), modify(장비·펫 변경), effect(효과 적용), bait(미끼)
const WEB_ITEM_USE_RESULT_KINDS = {
    '변환': 'transform', '캐릭터변환': 'transform', '만능캐릭터변환': 'transform', '전직캐릭터변환': 'transform', '광폭캐릭터변환': 'transform', '각성캐릭터변환': 'transform',
    '장신구선택권': 'open', '아이템선택': 'open',
    '101레벨점핑': 'effect', '축복사용권': 'effect', '스탯초기화': 'effect', '전직프레스티지': 'effect',
    '아티팩트옵션변경': 'modify', '보조장비리롤': 'modify', '잠재능력부여': 'modify', '장비강화권': 'modify', '영혼석': 'modify',
    '보주': 'modify', '보주선택': 'modify', '가위': 'modify', '생명수': 'modify',
    '초월업그레이드': 'modify', '초월선택': 'modify', '스펙터': 'modify'
};

function getItemUseResultKind(item) {
    if (!item) return 'generic';
    if (item.type === '소모품') return 'effect';
    if (item.type === '가챠' || item.type === '번들') return 'open';
    if (item.type === '미끼') return 'bait';
    if (item.name === '유생의 강화기') return 'modify';
    if (item.name === '프레스티지 증표') return 'effect';
    return WEB_ITEM_USE_RESULT_KINDS[item.use] || 'generic';
}

function isBulkUsableInventoryItem(item) {
    if (!item || !['소모품', '가챠', '번들'].includes(item.type)) return false;
    if (item.type === '소모품' && (item.use_func || []).some(func => func && (func.type === '경험치비약' || func.type === '골드비약'))) return false;
    return true;
}

function buildInventoryItems(user) {
    const items = rpgenius.getDataCache('Item', []);
    const version = inventoryVersion(user, 'items');
    return (user.inventory && Array.isArray(user.inventory.item) ? user.inventory.item : [])
        .map(inv => {
            const data = items[inv.id];
            if (!data) return null;
            const assets = getItemDisplayAssets(data);
            return {
                id: Number(inv.id), name: data.name, type: data.type, desc: data.desc || '', count: Number(inv.count || 0),
                version, sellPrice: Number(data.sellPrice || 0),
                noTrade: data.no_trade === true || data.rarity === '초월', usable: isUsableInventoryItem(data), bulkUsable: isBulkUsableInventoryItem(data),
                useKind: getItemUseResultKind(data),
                iconUrl: assets.iconUrl, frameUrl: assets.frameUrl
            };
        })
        .filter(item => item && item.count > 0);
}

function buildInventoryCards(user) {
    const cards = user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card : [];
    const version = inventoryVersion(user, 'cards');
    const context = cards.length ? { stats: rpgenius.calculateUserStats(user), slotEffects: rpgenius.calculateCardSlotEffects(user),
        characterCards: readJson(CHARACTER_CARDS_PATH, []), skills: readJson(path.join(__dirname, 'DB', 'RPGenius', 'Skills.json'), []) } : undefined;
    return cards
        .map((card, i) => {
            const serialized = serializeCard(card, user, context);
            return serialized ? Object.assign(serialized, { number: i + 1, version, salePrice: rpgenius.getCardSalePrice(card) }) : null;
        })
        .filter(Boolean);
}

function buildFishingCards(user) {
    const cards = Array.isArray(user.fishingCards) ? user.fishingCards : [];
    if (!cards.length) return [];
    const characters = readJson(CHARACTER_CARDS_PATH, []);
    return cards.filter(card => card && characters[card.id])
        .sort((a, b) => Number(b.star || 0) - Number(a.star || 0) || Number(a.id) - Number(b.id))
        .map(card => ({ name: rpgenius.formatUserCard(card), count: 1, kind: 'card', iconUrl: getCardIconUrl(card, user) }));
}

function buildCombineCards(user) {
    const cards = user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card : [];
    const version = inventoryVersion(user, 'cards');
    const context = cards.length ? { stats: rpgenius.calculateUserStats(user), slotEffects: rpgenius.calculateCardSlotEffects(user),
        characterCards: readJson(CHARACTER_CARDS_PATH, []), skills: readJson(path.join(__dirname, 'DB', 'RPGenius', 'Skills.json'), []) } : undefined;
    return cards.map((card, i) => {
        const s = serializeCard(card, user, context);
        if (!s) return null;
        const star = Number(card.star || 0);
        return {
            number: i + 1,
            id: s.id,
            star,
            type: card.type || '일반',
            starText: s.starText,
            name: s.name,
            formatted: s.formatted,
            imageUrl: s.imageUrl,
            iconUrl: s.iconUrl,
            locked: card.locked === true,
            special: !!(card.skin || card.isSpecter),
            version,
            combinable: !!rpgenius.getCardCombineInfo(star)
        };
    }).filter(Boolean).sort((a, b) => b.star - a.star || a.id - b.id);
}

function buildJobCombineCards(user) {
    const cards = user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card : [];
    return cards.map((card, i) => {
        if ((card.type || '일반') !== '일반') return null;
        const star = Number(card.star || 0);
        if (star < 4) return null;
        if (!rpgenius.hasJobClass(card.id)) return null;
        const s = serializeCard(card, user);
        if (!s) return null;
        return { number: i + 1, id: s.id, star, starText: s.starText, name: s.name, formatted: s.formatted, imageUrl: s.imageUrl, cost: rpgenius.getCardCombineInfo(star) ? rpgenius.getCardCombineInfo(star).gold * 2 : null };
    }).filter(Boolean).sort((a, b) => b.star - a.star || a.id - b.id);
}

function buildCombineMeta(user) {
    const table = {};
    const protect = {};
    for (let star = 0; star <= 11; star++) {
        const info = rpgenius.getCardCombineInfo(star);
        if (!info) continue;
        table[star] = {
            rate: info.rate,
            gold: info.gold,
            guarantee: rpgenius.getCardCombineGuaranteeCount(star) || 0,
            count: rpgenius.getCardCombineCount(user, 'card', star)
        };
        protect[star] = rpgenius.getProtectItemIdForCardStar(user, star) != -1;
    }
    const lucky = rpgenius.getLuckyCardItems(user).map(l => ({ rate: l.lucky, name: l.name }));
    const assists = rpgenius.getDataCache('Item', []).flatMap((item, id) => {
        const count = rpgenius.getInventoryItemCount(user, id);
        if (!count || !(Number(item?.lucky) > 0 || item?.protect)) return [];
        return [{ id, name: item.name, count, luckyRate: Number(item.lucky || 0), protectStar: item.protect ? Number(item.protect.star) : null, ...getItemDisplayAssets(item) }];
    });
    return { table, protect, lucky, assists, petBonus: rpgenius.getActivePetSpecials(user).cardCombineBonus, gold: Number(user.gold || 0), bulkRevision: Number(user.bulkCombineReceipt && user.bulkCombineReceipt.revision || 0) };
}

function getEquipmentData(type, id) {
    const equipments = rpgenius.getDataCache('Equipment', {});
    const list = equipments[type] || [];
    return list[id];
}

function buildEquipmentSetOverview(setName, inventoryEntries) {
    const equipments = rpgenius.getDataCache('Equipment', {});
    const labels = { weapon: '무기', hat: '모자', armor: '갑옷', pants: '하의', shoes: '신발', accessory: '장신구', support: '보조', artifact: '아티팩트' };
    const typeOrder = ['weapon', 'hat', 'armor', 'pants', 'shoes', 'accessory', 'support', 'artifact'];
    const entries = inventoryEntries || [];
    const tierMap = {};
    const components = [];
    typeOrder.forEach(type => {
        (equipments[type] || []).forEach((data, id) => {
            if (!data || String(data.set || '') !== setName) return;
            Object.assign(tierMap, data.setEffects || {});
            const matching = entries.filter(entry => entry.type === type && Number(entry.id) === Number(id));
            const status = matching.some(entry => entry.equipped) ? 'equipped' : (matching.length ? 'owned' : 'missing');
            components.push({
                type,
                typeLabel: labels[type] || type,
                id: Number(id),
                name: data.name,
                rarity: data.rarity,
                status,
                iconUrl: getEquipmentIconUrl(data),
                frameUrl: getAuctionFrameUrl('equipment', data.rarity)
            });
        });
    });
    const equippedCount = entries.filter(entry => entry.equipped && entry.setName === setName).length;
    const tierKeys = Object.keys(tierMap).sort((a, b) => Number(a) - Number(b));
    return {
        name: setName,
        equippedCount,
        total: components.length,
        requiredCount: tierKeys.length ? Math.max(...tierKeys.map(Number)) : components.length,
        components,
        tiers: tierKeys.map(tier => ({
            tier: Number(tier),
            description: String(tierMap[tier]),
            active: equippedCount >= Number(tier)
        }))
    };
}

function buildInventoryEquipment(user) {
    const result = [];
    const version = inventoryVersion(user, 'equipment');
    const labels = { weapon: '무기', hat: '모자', armor: '갑옷', pants: '하의', shoes: '신발', accessory: '장신구', support: '보조', artifact: '아티팩트' };
    let number = 1;
    const add = (equip, type, equipped, meta) => {
        const data = equip && getEquipmentData(equip.type || type, equip.id);
        const itemNumber = number++;
        if (!data) return;
        const level = Number(equip.level || 0);
        const statText = rpgenius.formatCurrentEquipmentStatLines(data, level, equip && equip.rolled, { soul: equip && equip.soul, transcendStage: equip && equip.transcendStage });
        const statLines = String(statText || '').split('\n').filter(line => line && line.trim());
        rpgenius.formatOrbLines(equip && equip.orb).forEach(line => statLines.push(line.replace(/^-\s*/, '')));
        let passive = null;
        if (typeof data.passive_id !== 'undefined') {
            const passiveData = rpgenius.getEquipmentPassives()[Number(data.passive_id)];
            if (passiveData) passive = {
                name: passiveData.name,
                desc: formatPassiveDesc(passiveData),
                cooltime: passiveData.cooltime || null
            };
        }
        const potentialLines = equip && equip.potential ? rpgenius.formatPotentialLines(equip.potential) : [];
        const potentialDisplay = equip && equip.potential ? {
            tierKey: rpgenius.getPotentialRarityKey(equip.potential.rarity),
            tierLabel: rpgenius.getPotentialRarityLabel(equip.potential.rarity),
            entries: rpgenius.formatPotentialOptionEntries(equip.potential)
        } : null;
        const soulActive = equip && equip.soul && !rpgenius.isSoulExpired(equip.soul) ? equip.soul : null;
        result.push({
            type: equip.type || type,
            typeLabel: labels[equip.type || type] || (equip.type || type),
            id: Number(equip.id),
            number: itemNumber,
            source: meta && meta.source || (equipped ? 'equipped' : 'inventory'),
            index: meta && typeof meta.index != 'undefined' ? Number(meta.index) : null,
            slotKey: meta && typeof meta.slotKey != 'undefined' ? String(meta.slotKey) : null,
            name: rpgenius.getEquipmentDisplayName(data, equip),
            baseName: data.name,
            version,
            locked: !!equip.locked,
            rarity: rpgenius.getEquipmentRarityLabel(data, equip),
            baseRarity: data.rarity,
            artifact: equip.type === 'artifact' || type === 'artifact' ? rpgenius.getArtifactView(user, equip) : null,
            transcendStage: data.rarity == '초월' ? Math.max(1, Math.min(3, Number(equip && equip.transcendStage || 1))) : null,
            setName: data.set || null,
            level,
            equipped: !!equipped,
            statLines,
            description: data.desc || '',
            passive,
            potentialLines,
            potentialDisplay,
            potential: equip && equip.potential || null,
            canPotential: rpgenius.equipmentTypeSupportsPotential(equip.type || type),
            rolled: equip && equip.rolled || null,
            soul: soulActive ? { name: soulActive.name || '', expiredAt: Number(soulActive.expired_at || 0), stat: soulActive.stat || {}, plusStat: soulActive.plusStat || {} } : null,
            requireMainCard: Array.isArray(data.requireMainCard) ? data.requireMainCard.slice() : null,
            noTrade: data.no_trade === true || data.rarity === '초월',
            bound: rpgenius.isEquipmentBindingEnabled() && !!(equip && equip.boundOwner),
            uid: (equip && equip.uid) || null,
            iconUrl: getEquipmentIconUrl(data),
            frameUrl: getAuctionFrameUrl('equipment', data.rarity)
        });
    };
    (user.inventory && Array.isArray(user.inventory.equipment) ? user.inventory.equipment : []).forEach((equip, index) => add(equip, equip.type, false, { source: 'inventory', index }));
    ['weapon', 'hat', 'armor', 'pants', 'shoes', 'artifact'].forEach(type => {
        if (user.equipments && user.equipments[type] && typeof user.equipments[type].id != 'undefined') add(user.equipments[type], type, true, { source: 'equipped' });
    });
    const accessories = user.equipments && user.equipments.accessory || {};
    Object.keys(accessories).forEach(key => {
        if (accessories[key] && typeof accessories[key].id != 'undefined') add(accessories[key], 'accessory', true, { source: 'equipped', slotKey: key });
    });
    if (user.equipments && user.equipments.support && typeof user.equipments.support.id != 'undefined') add(user.equipments.support, 'support', true, { source: 'equipped' });
    const equipments = rpgenius.getDataCache('Equipment', {});
    const setCache = {};
    const typeOrder = ['weapon', 'hat', 'armor', 'pants', 'shoes', 'accessory', 'support', 'artifact'];
    const buildSetOverview = setName => {
        if (setCache[setName]) return setCache[setName];
        const tierMap = {};
        const components = [];
        typeOrder.forEach(type => {
            (equipments[type] || []).forEach((data, id) => {
                if (!data || String(data.set || '') !== setName) return;
                Object.assign(tierMap, data.setEffects || {});
                const matching = result.filter(entry => entry.type === type && Number(entry.id) === Number(id));
                const status = matching.some(entry => entry.equipped) ? 'equipped' : (matching.length ? 'owned' : 'missing');
                components.push({
                    type,
                    typeLabel: labels[type] || type,
                    id: Number(id),
                    name: data.name,
                    rarity: data.rarity,
                    status,
                    iconUrl: getEquipmentIconUrl(data),
                    frameUrl: getAuctionFrameUrl('equipment', data.rarity)
                });
            });
        });
        const equippedCount = result.filter(entry => entry.equipped && entry.setName === setName).length;
        const tierKeys = Object.keys(tierMap).sort((a, b) => Number(a) - Number(b));
        setCache[setName] = {
            name: setName,
            equippedCount,
            total: components.length,
            requiredCount: tierKeys.length ? Math.max(...tierKeys.map(Number)) : components.length,
            components,
            tiers: tierKeys.map(tier => ({
                tier: Number(tier),
                description: String(tierMap[tier]),
                active: equippedCount >= Number(tier)
            }))
        };
        return setCache[setName];
    };
    result.forEach(entry => { if (entry.setName) entry.setInfo = buildSetOverview(String(entry.setName)); });
    return result;
}

const RARITY_ORDER = ['일반', '고급', '레어', '희귀', '에픽', '유니크', '영웅', '레전더리', '전설', '초월', '신화', '고유'];

function formatPassiveDesc(passive) {
    if (!passive) return '';
    let desc = passive.desc || '';
    (passive.format || []).forEach((fmt, i) => {
        const val = Number(fmt.base || 0);
        const text = fmt.type === 'flat' ? String(Math.round(val)) : (Math.round(val * 1000) / 10) + '%';
        desc = desc.replace('${' + (i + 1) + '}', text);
    });
    return desc;
}

function splitDexEquipmentLines(lines) {
    const stats = [];
    const conditions = [];
    let conditionalBlock = false;
    (lines || []).forEach(raw => {
        const line = String(raw || '').replace(/^[-\s]+/, '').trim();
        if (!line) return;
        if (/^\[\s*\d+성 보너스\s*\]$/.test(line)) {
            conditionalBlock = true;
            conditions.push(line);
            return;
        }
        if (/^(장착 필요 레벨|장착 가능 최대 레벨|효과 적용 조건|장착 가능 메인 카드):/.test(line)) {
            conditionalBlock = false;
            conditions.push(line);
            return;
        }
        (conditionalBlock ? conditions : stats).push(line);
    });
    return { stats, conditions };
}

function buildEquipmentDexEntry(type, typeLabel, id, data, recipeIndex) {
    if (!data) return null;
    const upgrades = Array.isArray(data.upgrade) ? data.upgrade : [];
    const baseLineData = splitDexEquipmentLines(String(rpgenius.formatEquipmentBaseStatLines(data, 0) || '').split('\n'));
    const upgradeLines = upgrades.map((_, i) => {
        const lvl = i + 1;
        const lineData = splitDexEquipmentLines(String(rpgenius.formatEquipmentBaseStatLines(data, lvl) || '').split('\n'));
        return { level: lvl, statLines: lineData.stats };
    });
    let evolution = null;
    if (typeof data.evolution != 'undefined') {
        const targetId = Number(data.evolution);
        const targetData = getEquipmentData(type, targetId);
        evolution = {
            targetType: type,
            targetTypeLabel: typeLabel,
            targetId,
            targetName: targetData ? targetData.name : '알 수 없음',
            targetRarity: targetData ? targetData.rarity : null,
            targetIconUrl: targetData ? getEquipmentIconUrl(targetData) : null,
            targetFrameUrl: targetData ? getAuctionFrameUrl('equipment', targetData.rarity) : null,
            requireLevel: 10,
            requireCount: 3
        };
    }
    const recipeKey = type + ':' + id;
    const recipe = recipeIndex[recipeKey] || null;
    let passive = null;
    if (typeof data.passive_id !== 'undefined') {
        const passives = rpgenius.getEquipmentPassives();
        const pd = passives[Number(data.passive_id)];
        if (pd) {
            passive = {
                name: pd.name,
                desc: formatPassiveDesc(pd),
                cooltime: pd.cooltime || null
            };
        }
    }
    if (['초월', '신화'].includes(data.rarity) && data.desc) {
        passive = { ...passive, name: passive?.name || data.name, desc: data.desc };
    }
    const set = data.set ? {
        name: String(data.set),
        tiers: Object.keys(data.setEffects || {}).sort((a, b) => Number(a) - Number(b)).map(tier => ({ tier: Number(tier), lines: [String(data.setEffects[tier])] }))
    } : null;
    return {
        type,
        typeLabel,
        id,
        name: data.name,
        rarity: data.rarity,
        desc: data.desc || '',
        noTrade: data.no_trade === true || data.rarity === '초월',
        iconUrl: getEquipmentIconUrl(data),
        frameUrl: getAuctionFrameUrl('equipment', data.rarity),
        baseStatLines: baseLineData.stats,
        conditionLines: baseLineData.conditions,
        upgrades: upgradeLines,
        maxUpgradeLevel: upgrades.length,
        transcend: data.transcend === true,
        mythic: data.mythic === true,
        evolution,
        recipe,
        passive,
        set
    };
}

function buildRecipeIndex() {
    const items = rpgenius.getDataCache('Item', []);
    const equipments = rpgenius.getDataCache('Equipment', {});
    const recipes = rpgenius.getDataCache('Recipe', []);
    const index = {};
    const equipmentTypeMap = {
        '무기': { slotKey: 'weapon', idKey: 'weapon_id', label: '무기' },
        '갑옷': { slotKey: 'armor', idKey: 'armor_id', label: '갑옷' },
        '장신구': { slotKey: 'accessory', idKey: 'accessory_id', label: '장신구' },
        '보조': { slotKey: 'support', idKey: 'support_id', label: '보조' },
        '아티팩트': { slotKey: 'artifact', idKey: 'artifact_id', label: '아티팩트' }
    };
    (recipes || []).forEach(recipe => {
        if (!recipe || !Array.isArray(recipe.crafted)) return;
        recipe.crafted.forEach(crafted => {
            if (!crafted || !crafted.type) return;
            const craftedType = equipmentTypeMap[crafted.type];
            const slotKey = craftedType ? craftedType.slotKey : null;
            if (!slotKey) return;
            const targetId = Number(crafted[craftedType.idKey]);
            if (!Number.isFinite(targetId)) return;
            const materials = (recipe.materials || []).map(mat => {
                if (!mat) return null;
                if (mat.type == '아이템') {
                    const itemData = items[mat.item_id];
                    return {
                        type: 'item',
                        typeLabel: '아이템',
                        name: itemData ? itemData.name : '알 수 없음',
                        count: Number(mat.count || 0),
                        iconUrl: itemData ? getItemIconUrl(itemData) : null,
                        frameUrl: itemData ? getAuctionFrameUrl('item') : null
                    };
                }
                if (mat.type == '골드') return { type: 'gold', typeLabel: '골드', name: '골드', count: Number(mat.count || 0) };
                if (mat.type == '가넷') return { type: 'garnet', typeLabel: '가넷', name: '가넷', count: Number(mat.count || 0) };
                const matType = equipmentTypeMap[mat.type];
                if (matType) {
                    const equipId = Number(mat[matType.idKey]);
                    const equipData = equipments[matType.slotKey] && equipments[matType.slotKey][equipId];
                    return {
                        type: 'equipment',
                        typeLabel: matType.label,
                        name: equipData ? equipData.name : '알 수 없음',
                        count: Number(mat.count || 0),
                        iconUrl: equipData ? getEquipmentIconUrl(equipData) : null,
                        frameUrl: equipData ? getAuctionFrameUrl('equipment', equipData.rarity) : null
                    };
                }
                return { type: 'unknown', typeLabel: String(mat.type || ''), name: String(mat.type || ''), count: Number(mat.count || 0) };
            }).filter(Boolean);
            index[slotKey + ':' + targetId] = { name: recipe.name, materials };
        });
    });
    return index;
}

function buildCharacterDex() {
    const characterCards = readJson(CHARACTER_CARDS_PATH, []);
    const skills = readJson(path.join(__dirname, 'DB', 'RPGenius', 'Skills.json'), []);
    const introductions = require('./DB/RPGenius/CharacterIntroductions.json');
    const buildSkillEntry = skillId => {
        const skill = skills[Number(skillId)];
        if (!skill) return null;
        return {
            id: Number(skillId),
            name: skill.name,
            mpCost: skill.hp_rate ? skill.hp_rate * 100 : Number(skill.mental_cost ?? skill.mp_cost ?? 0),
            resourceLabel: skill.hp_rate ? '현재 HP' : skill.mental_cost != null ? '정신력' : 'MP',
            cooltimeText: rpgenius.formatCooltime(Number(skill.cooltime || 0)),
            descLines: rpgenius.formatSkillDescWithIncrease(skill).split('\n').filter(Boolean)
        };
    };
    return characterCards.map((data, id) => {
        if (!data) return null;
        const baseCard = { id, star: 0, type: '일반' };
        const slotEffect = buildSlotEffectInfo({ id, star: 4 }, data);
        let jobClass = null;
        if (data.class) {
            jobClass = {
                slotEffects: rpgenius.getCardSlotEffectDefinitions({ id, type: '전직' }).map(effect => buildSlotEffectInfo({ star: 4 }, { slot_effect: effect })),
                skills: Array.isArray(data.class.skills) ? data.class.skills.map(buildSkillEntry).filter(Boolean) : []
            };
        }
        return {
            kind: 'character',
            type: 'character',
            typeLabel: '캐릭터 카드',
            id,
            name: data.name,
            formatted: rpgenius.formatUserCard(baseCard),
            description: introductions[data.name] || '',
            iconUrl: getCardIconUrl({ id, star: 4, type: '일반' }, null, data)?.concat('&portrait=1') || null,
            portraitUrl: cardComposite.resolveCardLayers({ name: data.name, star: 0, type: '일반' }) ? '/card-image?name=' + encodeURIComponent(data.name) + '&portrait=1' : null,
            imageUrl: getCardImageUrl(baseCard, { prestige: false }),
            coverUrl: getCharacterCoverImageUrl(data),
            jobCoverUrl: getJobCoverImageUrl(data),
            berserk: rpgenius.berserk.skills[data.name] && {
                skill: rpgenius.berserk.skills[data.name], cover: getCharacterCoverImageUrl(data, '광폭'),
                slots: rpgenius.getCardSlotEffectDefinitions({ id, type: '광폭' }).map(effect => buildSlotEffectInfo({ star: 4 }, { slot_effect: effect }))
            },
            awakeningCoverUrl: cardComposite.getCoverPath(data.name, '각성') ? '/card-image?name=' + encodeURIComponent(data.name) + '&cover=' + encodeURIComponent('각성') : null,
            awakening: rpgenius.cardAwakening.getDefinition({ id, type: '각성' }) ? {
                descLines: rpgenius.cardAwakening.formatPassiveProgression({ id, type: '각성' }).split('\n'),
                slotEffects: rpgenius.cardAwakening.getDefinition({ id, type: '각성' }).slots.map(effect => buildSlotEffectInfo({ star: 4 }, { slot_effect: effect })),
                skills: [...(data.skills || []), ...(data.class && data.class.skills || [])].map(buildSkillEntry).filter(Boolean).map(skill => ({
                    ...skill,
                    descLines: skill.descLines.map(line => data.name === '켄시' && ['SUPER EASY', 'KICK BACK'].includes(skill.name)
                        ? line.replace('치명타 확률이 절반으로 적용되는 대신', '치명타 확률이 각성 등급에 따라 48% / 45% / 43% / 41% / 39% / 37% / 35% / 33% 감소하는 대신') : line)
                }))
            } : null,
            hasJobClass: !!data.class,
            slotEffect,
            skills: Array.isArray(data.skills) ? data.skills.map(buildSkillEntry).filter(Boolean) : [],
            jobClass
        };
    }).filter(Boolean);
}

function dexStatLines(text) {
    return String(text || '').split('\n').filter(line => line && line.trim()).map(line => line.replace(/^-\s*/, ''));
}

function buildPetDexEntry(id, data) {
    if (!data) return null;
    const upgrades = Array.isArray(data.upgrade) ? data.upgrade : [];
    const upgradeLines = upgrades.map((step, i) => {
        const statLines = dexStatLines(rpgenius.formatEquipmentBaseStatLines(data, i + 1));
        (rpgenius.formatPetSpecialLines(rpgenius.normalizeSpecialObject(step && step.special)) || []).forEach(l => statLines.push(l.replace(/^-\s*/, '')));
        return { level: i + 1, statLines };
    });
    const specialLines = (rpgenius.formatPetSpecialLines(rpgenius.normalizePetSpecial(data)) || []).map(l => l.replace(/^-\s*/, ''));
    let set = null;
    if (data.set) {
        const tiers = rpgenius.getPetSetData()[data.set];
        set = {
            name: String(data.set),
            tiers: Array.isArray(tiers) ? tiers.map((eff, i) => ({ tier: i + 1, lines: rpgenius.formatPetSetEffectLines(eff).map(l => l.replace(/^-\s*/, '')) })) : []
        };
    }
    return {
        type: 'pet',
        typeLabel: '펫',
        id,
        name: data.name,
        rarity: data.rarity,
        desc: data.desc || '',
        iconUrl: getPetIconUrl(data),
        frameUrl: getAuctionFrameUrl('equipment', data.rarity),
        baseStatLines: dexStatLines(rpgenius.formatEquipmentBaseStatLines(data, 0)),
        upgrades: upgradeLines,
        maxUpgradeLevel: upgrades.length,
        specialLines,
        set
    };
}

function buildPetDex() {
    const pets = rpgenius.getDataCache('Pet', []);
    return (Array.isArray(pets) ? pets : [])
        .map((data, id) => buildPetDexEntry(id, data))
        .filter(Boolean)
        .sort((a, b) => {
            const ax = RARITY_ORDER.indexOf(a.rarity) < 0 ? 999 : RARITY_ORDER.indexOf(a.rarity);
            const bx = RARITY_ORDER.indexOf(b.rarity) < 0 ? 999 : RARITY_ORDER.indexOf(b.rarity);
            return ax != bx ? ax - bx : a.id - b.id;
        });
}

const ORB_DEX_CATEGORIES = [
    { name: '란도랜드2', parts: ['hat', 'shoes'], orbs: ['급락전문 보주', '나무 보주', '나일로머스크 보주', '대학원생 보주', '베재댜겨쇼 보주', '스테브잡션 보주', '신호등 보주', '야치요 보주', '에스코바르 보주', '연기금 보주', '워뇨띠 보주', '코트 보주', '키노 보주'] },
    { name: '대저택1', parts: ['weapon', 'armor', 'pants', 'support'], orbs: ['대탐정F 보주', '장충동왕족발보쌈 보주', '멸치볶음 보주', '조각 보주', '아리스 보주'] },
    { name: '월도랜드2', parts: ['hat', 'shoes'], orbs: ['뉴비 보주', '현식이아버지 보주', '직장인 보주'] },
    { name: '밍닝스플랜', parts: ['weapon'], orbs: ['쌩쑈메이커 보주', '첫 만남은 다시 guitar 보주', '흐음 보주'] },
    { name: '이세계대저택', parts: ['accessory'], orbs: ['눈뜬 장님 보주', '예토전생 보주', '오로라 보주', 'X39825 보주', '쿠마가와 미소기 보주', '피아스트 보주'] },
    { name: '부타게임', parts: ['support'], orbs: ['레인 보주', '우정잉여왕 보주', '물장구 보주', 'X 보주', 'SitoSoym 보주', '페비 보주', '수나타 보주', '지오 보주', '우정 보주', '블루로즈 보주'] },
    { name: '대저택 리턴즈', parts: ['hat', 'armor', 'pants', 'shoes'], orbs: ['레지에로 보주', '플로로 보주', '유스티티아 보주', 'Ori 보주', '멜론빵 보주', '엘리스 유 보주', '헬로키티 보주', '박보검 보주', '송예빈 보주', '케이티 위즈 보주'] },
    { name: '대저택2', parts: ['weapon'], orbs: ['매그내릭 보주', '필규햄 보주', '이어브피 보주', '황정민 보주', '조디악 보주', '클로브 보주', '단테 보주', 'YR 보주'] }
];

function buildOrbDex() {
    const items = rpgenius.getDataCache('Item', []);
    const partLabels = { weapon: '무기', hat: '모자', armor: '갑옷', pants: '하의', shoes: '신발', accessory: '장신구', support: '보조', artifact: '아티팩트' };
    return rpgenius.getOrbData().map((orb, id) => {
        if (!orb) return null;
        const item = items.find(it => it && it.use == '보주' && it.name == orb.name) || null;
        const category = ORB_DEX_CATEGORIES.find(group => group.orbs.includes(orb.name));
        return {
            type: 'orb',
            typeLabel: '보주',
            id,
            name: orb.name,
            rarity: null,
            iconUrl: item ? getItemIconUrl(item) : null,
            frameUrl: getAuctionFrameUrl('item'),
            category: orb.series || (category ? category.name : '기타'),
            categoryParts: (category ? category.parts : orb.parts || []).map(part => partLabels[part] || part),
            partLabels: (orb.parts || []).map(part => partLabels[part] || part),
            baseStatLines: dexStatLines(rpgenius.formatOrbLines(orb).slice(1).join('\n')),
        };
    }).filter(Boolean);
}

function buildSpecterDex() {
    const items = rpgenius.getDataCache('Item', []);
    return rpgenius.getSpecterData().map((specter, id) => {
        if (!specter) return null;
        const item = items.find(it => it && it.use == '스펙터' && it.name == specter.name) || null;
        const skill = rpgenius.getSpecterSkill(specter);
        return {
            type: 'specter',
            typeLabel: '스펙터',
            id,
            name: specter.name,
            specterType: specter.type || '전직',
            targetTypes: rpgenius.getSpecterTargetTypes(specter),
            descLines: rpgenius.formatSpecterLines(specter, 0).slice(1),
            rarity: null,
            iconUrl: item ? getItemIconUrl(item) : null,
            frameUrl: getAuctionFrameUrl('item'),
            skill: skill ? {
                name: skill.name,
                mpCost: Number(skill.mp_cost || 0),
                cooltimeText: rpgenius.formatCooltime(Number(skill.cooltime || 0)),
                descLines: String(rpgenius.formatCurrentSkillDesc(skill, 0) || '').split('\n').filter(Boolean)
            } : null
        };
    }).filter(Boolean);
}

function buildEquipmentDex() {
    const eq = rpgenius.getDataCache('Equipment', {});
    const recipeIndex = buildRecipeIndex();
    const sortByRarity = (a, b) => {
        const ai = RARITY_ORDER.indexOf(a.rarity);
        const bi = RARITY_ORDER.indexOf(b.rarity);
        const ax = ai < 0 ? 999 : ai;
        const bx = bi < 0 ? 999 : bi;
        if (ax != bx) return ax - bx;
        return a.id - b.id;
    };
    const pack = (list, type, label) => (list || []).map((data, id) => buildEquipmentDexEntry(type, label, id, data, recipeIndex)).filter(Boolean).sort(sortByRarity);
    const result = {
        weapon: pack(eq.weapon, 'weapon', '무기'),
        hat: pack(eq.hat, 'hat', '모자'),
        armor: pack(eq.armor, 'armor', '갑옷'),
        pants: pack(eq.pants, 'pants', '하의'),
        shoes: pack(eq.shoes, 'shoes', '신발'),
        accessory: pack(eq.accessory, 'accessory', '장신구'),
        support: pack(eq.support, 'support', '보조'),
        orb: buildOrbDex(),
        specter: buildSpecterDex(),
        pet: buildPetDex(),
        character: buildCharacterDex(),
        rarityOrder: RARITY_ORDER
    };
    const equipmentEntries = ['weapon', 'hat', 'armor', 'pants', 'shoes', 'accessory', 'support'].flatMap(type => result[type]);
    const setGroups = {};
    equipmentEntries.forEach(entry => {
        if (!entry.set) return;
        const name = entry.set.name;
        if (!setGroups[name]) setGroups[name] = [];
        setGroups[name].push({
            type: entry.type,
            typeLabel: entry.typeLabel,
            id: entry.id,
            name: entry.name,
            rarity: entry.rarity,
            iconUrl: entry.iconUrl,
            frameUrl: entry.frameUrl
        });
    });
    equipmentEntries.forEach(entry => {
        if (entry.set) entry.set.components = setGroups[entry.set.name] || [];
    });
    return result;
}

function buildEquipmentSynthesisItems(user) {
    const inventory = user.inventory && Array.isArray(user.inventory.equipment) ? user.inventory.equipment : [];
    return buildInventoryEquipment(user)
        .filter(entry => entry.source == 'inventory')
        .map(entry => {
            const equip = inventory[entry.index] || {};
            const data = getEquipmentData(entry.type, entry.id);
            const stage = data && data.rarity == '초월' ? Math.max(1, Number(equip.transcendStage || 1)) : null;
            let synthesisMode = null;
            let result = null;
            let unavailableReason = '';
            if (data && data.rarity == '초월') {
                synthesisMode = 'transcend';
                if (equip.locked) unavailableReason = '잠긴 장비';
                else if (stage >= 3) unavailableReason = '최종 단계';
                else result = {
                    type: entry.type,
                    id: entry.id,
                    name: entry.name,
                    rarity: '초월 ' + (stage + 1) + '단계',
                    transcendStage: stage + 1,
                    iconUrl: entry.iconUrl,
                    frameUrl: entry.frameUrl
                };
            } else if (data && typeof data.evolution != 'undefined') {
                synthesisMode = 'evolution';
                const resultId = Number(data.evolution);
                const resultData = getEquipmentData(entry.type, resultId);
                if (entry.level < 10) unavailableReason = '+10 강화 필요';
                else if (!resultData) unavailableReason = '합성 결과 정보 없음';
                else result = {
                    type: entry.type,
                    id: resultId,
                    name: resultData.name,
                    rarity: resultData.rarity,
                    transcendStage: null,
                    iconUrl: getEquipmentIconUrl(resultData),
                    frameUrl: getAuctionFrameUrl('equipment', resultData.rarity)
                };
            } else {
                unavailableReason = '합성 진화 불가';
            }
            return Object.assign({}, entry, {
                locked: !!equip.locked,
                transcendStage: stage,
                synthesisMode,
                requiredCount: synthesisMode == 'transcend' ? 2 : 3,
                result,
                selectable: !!result,
                unavailableReason
            });
        });
}

async function getPatchnoteList() {
    let data = rpgenius.getDataCache('Patchnote', null);
    if (!data) {
        await rpgenius.loadRpgeniusDataEntry('Patchnote');
        data = rpgenius.getDataCache('Patchnote', null);
    }
    if (Array.isArray(data)) return data;
    if (data && Array.isArray(data.items)) return data.items;
    if (data && typeof data == 'object' && (data.title || data.textbody)) return [Object.assign({ id: 'main', replies: [] }, data)];
    return [];
}

async function savePatchnoteList(items) {
    await rpgenius.saveRpgeniusDataEntry('Patchnote', items);
}

function createPatchnoteId() {
    return Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
}

function buildPatchnoteUserMap(users) {
    const map = {};
    (users || []).forEach(user => {
        if (!user || typeof user.id == 'undefined') return;
        map[String(user.id)] = { name: user.name || '알 수 없음', level: Number(user.level || 1), title: buildTitleDisplay(user) };
    });
    return map;
}

function serializePatchnoteReply(reply, userMap) {
    const user = userMap[String(reply && reply.userId)] || { name: '알 수 없음', level: 1, title: null };
    return {
        id: String(reply && reply.id || ''),
        userId: String(reply && reply.userId || ''),
        authorName: user.name,
        authorLevel: user.level,
        authorTitle: user.title || null,
        textbody: String(reply && reply.textbody || ''),
        date: String(reply && reply.date || ''),
        replies: (Array.isArray(reply && reply.replies) ? reply.replies : []).map(child => serializePatchnoteReply(child, userMap))
    };
}

function serializePatchnotes(notes, users) {
    const userMap = buildPatchnoteUserMap(users);
    return (Array.isArray(notes) ? notes : []).map(note => ({
        id: String(note && note.id || ''),
        title: String(note && note.title || ''),
        date: String(note && note.date || ''),
        textbody: String(note && note.textbody || ''),
        replies: (Array.isArray(note && note.replies) ? note.replies : []).map(reply => serializePatchnoteReply(reply, userMap))
    })).sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

function findPatchnoteReply(replies, id) {
    for (const reply of (Array.isArray(replies) ? replies : [])) {
        if (reply && reply.id == id) return reply;
        const found = findPatchnoteReply(reply && reply.replies, id);
        if (found) return found;
    }
    return null;
}

// ===== 상점 헬퍼 =====

const SHOP_CURR_IMG = {
    gold:   '/item-image?dir=' + encodeURIComponent('화폐') + '&file=' + encodeURIComponent('골드.png'),
    garnet: '/item-image?dir=' + encodeURIComponent('화폐') + '&file=' + encodeURIComponent('가넷.png'),
    point:  '/item-image?dir=' + encodeURIComponent('화폐') + '&file=' + encodeURIComponent('포인트.png'),
};

function cardRewardGrade(entry) {
    let starText, starForImg, exactStar = true;
    if (entry.display_star != null || entry.star_display != null) {
        const s = Number(entry.display_star != null ? entry.display_star : entry.star_display);
        starText = s + '성'; starForImg = Math.max(0, s - 1);
    } else if (entry.star && typeof entry.star === 'object') {
        const min = Number(entry.star.min || 1), max = Number(entry.star.max || entry.star.min || 1);
        starText = (min === max ? min : min + '~' + max) + '성'; starForImg = Math.max(0, min - 1); exactStar = min === max;
    } else if (entry.range && typeof entry.range === 'object') {
        const min = Number(entry.range.min || 1), max = Number(entry.range.max || entry.range.min || 1);
        starText = (min === max ? min : min + '~' + max) + '성'; starForImg = Math.max(0, min - 1); exactStar = min === max;
    } else {
        starForImg = Math.max(0, Number(entry.star || 0)); starText = (starForImg + 1) + '성';
    }
    if (exactStar && starForImg === 9) starText = '제타';
    return { starText, starForImg, exactStar };
}

function buildBundleContents(data) {
    const bundles = rpgenius.getDataCache('Bundle', []);
    const items = rpgenius.getDataCache('Item', []);
    if (typeof data.pack !== 'number') return null;
    const bundle = bundles[data.pack];
    if (!Array.isArray(bundle)) return null;
    return bundle.map(entry => {
        const min = Number((entry.count && entry.count.min) || entry.count || 1);
        const max = Number((entry.count && entry.count.max) || entry.count || 1);
        const countStr = min === max ? String(min) : min + '~' + max;
        if (entry.type === '아이템') {
            const itemData = items[entry.item_id];
            const assets = itemData ? getItemDisplayAssets(itemData) : { iconUrl: null, frameUrl: null };
            return { type: '아이템', name: itemData ? itemData.name : '알 수 없음', count: countStr, iconUrl: assets.iconUrl, frameUrl: assets.frameUrl };
        }
        if (entry.type === '골드') return { type: '골드', name: '골드', count: countStr, imgUrl: SHOP_CURR_IMG.gold };
        if (entry.type === '가넷') return { type: '가넷', name: '가넷', count: countStr, imgUrl: SHOP_CURR_IMG.garnet };
        if (entry.type === '마일리지') return { type: '마일리지', name: '마일리지', count: countStr, label: 'Ⓜ️' };
        if (entry.type === '경험치') return { type: '경험치', name: '경험치', count: countStr, label: 'XP' };
        if (entry.type === '포인트') return { type: '포인트', name: '포인트', count: countStr, imgUrl: SHOP_CURR_IMG.point };
        if (entry.type === '칭호') {
            const title = rpgenius.getTitleById(entry.title_id);
            return { type: '칭호', name: (title ? title.name : '알 수 없는') + ' 칭호', count: '1', iconUrl: title ? rpgenius.getTitleImageUrl(title.name) : null, frameUrl: null, label: title ? null : '🏅' };
        }
        if (entry.type === '아바타') {
            const avatarName = String(entry.fashion || '').trim();
            const assets = getAvatarDisplayAssets(avatarName);
            return {
                type: '아바타',
                name: avatarName + ' 아바타' + (assets.grade !== '일반' ? ' [' + assets.grade + ']' : ''),
                count: '1',
                iconUrl: assets.iconUrl || assets.imageUrl,
                frameUrl: assets.iconUrl ? assets.frameUrl : null,
                label: (assets.iconUrl || assets.imageUrl) ? null : '🧥'
            };
        }
        const eqSlotMap = { '무기': ['weapon', 'weapon_id'], '갑옷': ['armor', 'armor_id'], '장신구': ['accessory', 'accessory_id'], '보조': ['support', 'support_id'], '아티팩트': ['artifact', 'artifact_id'], '보조무기': ['support', 'support_id'] };
        if (eqSlotMap[entry.type]) {
            const [slot, idKey] = eqSlotMap[entry.type];
            const eq = rpgenius.getDataCache('Equipment', {});
            const eqData = eq[slot] && eq[slot][entry[idKey]];
            return { type: entry.type, name: eqData ? '<' + eqData.rarity + '> ' + eqData.name : '알 수 없는 ' + entry.type, count: '1', iconUrl: eqData ? getEquipmentIconUrl(eqData) : null, frameUrl: eqData ? getAuctionFrameUrl('equipment', eqData.rarity) : null };
        }
        if (entry.type === '펫') {
            if (typeof entry.pet_id !== 'undefined') {
                const petData = rpgenius.getPetData(entry.pet_id);
                return { type: '펫', name: petData ? '<' + petData.rarity + '> ' + petData.name + ' (펫)' : '알 수 없는 펫', count: countStr, iconUrl: petData ? getPetIconUrl(petData) : null, frameUrl: petData ? getAuctionFrameUrl('equipment', petData.rarity) : null };
            }
            return { type: '펫', name: '<' + (entry.rarity || '?') + '> 랜덤 펫', count: countStr, label: '🐾' };
        }
        if (entry.type === '캐릭터카드') {
            const characterCards = readJson(CHARACTER_CARDS_PATH, []);
            const cardId = entry.card_id != null ? Number(entry.card_id) : (entry.character_card_id != null ? Number(entry.character_card_id) : (entry.id != null ? Number(entry.id) : -1));
            const cardData = Number.isInteger(cardId) && cardId >= 0 ? characterCards[cardId] : null;
            const { starText, starForImg, exactStar } = cardRewardGrade(entry);
            const cardType = entry.card_type || entry.cardType || '일반';
            if (!cardData) return shopCatalog.randomCardPreview(starText, cardType, countStr, getItemImageUrl);
            const iconUrl = getCardIconUrl({ id: cardId, star: starForImg, type: cardType, skin: entry.skin ? String(entry.skin) : '' }, { prestige: false });
            const name = exactStar ? rpgenius.formatUserCard({ id: cardId, star: starForImg, type: cardType, skin: entry.skin ? String(entry.skin) : '' }) : '[' + starText + '] ' + (cardType === '일반' ? '' : cardType + ' ') + cardData.name;
            return { type: '캐릭터카드', cardType, star: starForImg, name, count: countStr, iconUrl, frameUrl: null, label: iconUrl ? null : '🃏' };
        }
        return null;
    }).filter(Boolean);
}

function formatItemDetailCount(value) {
    const min = Number(value && typeof value == 'object' ? (value.min ?? value.max ?? 1) : (value ?? 1));
    const max = Number(value && typeof value == 'object' ? (value.max ?? value.min ?? 1) : (value ?? 1));
    return min === max ? comma(min) : comma(min) + '~' + comma(max);
}

function buildDetailRewardDisplay(entry) {
    if (!entry || typeof entry != 'object') return null;
    const items = rpgenius.getDataCache('Item', []);
    const count = formatItemDetailCount(entry.count);
    if (entry.type === '아이템') {
        const data = items[entry.item_id];
        const assets = data ? getItemDisplayAssets(data) : { iconUrl: null, frameUrl: null };
        return { type: '아이템', name: data ? data.name : '알 수 없는 아이템', count, iconUrl: assets.iconUrl, frameUrl: assets.frameUrl };
    }
    if (entry.type === '골드') return { type: '골드', name: '골드', count, iconUrl: SHOP_CURR_IMG.gold };
    if (entry.type === '가넷') return { type: '가넷', name: '가넷', count, iconUrl: SHOP_CURR_IMG.garnet };
    if (entry.type === '마일리지') return { type: '마일리지', name: '마일리지', count, label: 'M' };
    if (entry.type === '포인트') return { type: '포인트', name: '포인트', count, iconUrl: SHOP_CURR_IMG.point };
    if (entry.type === '칭호') {
        const title = rpgenius.getTitleById(entry.title_id);
        return { type: '칭호', name: (title ? title.name : '알 수 없는') + ' 칭호', count: '1', iconUrl: title ? rpgenius.getTitleImageUrl(title.name) : null, label: '칭호' };
    }
    if (entry.type === '아바타') {
        const avatarName = String(entry.fashion || '').trim();
        const assets = getAvatarDisplayAssets(avatarName);
        return {
            type: '아바타',
            name: avatarName + ' 아바타' + (assets.grade !== '일반' ? ' [' + assets.grade + ']' : ''),
            count: '1',
            iconUrl: assets.iconUrl || assets.imageUrl,
            frameUrl: assets.iconUrl ? assets.frameUrl : null,
            label: '아바타'
        };
    }
    const equipmentTypes = { '무기': ['weapon', 'weapon_id'], '갑옷': ['armor', 'armor_id'], '장신구': ['accessory', 'accessory_id'], '보조': ['support', 'support_id'], '아티팩트': ['artifact', 'artifact_id'], '보조무기': ['support', 'support_id'] };
    if (equipmentTypes[entry.type]) {
        const [slot, idKey] = equipmentTypes[entry.type];
        const equipment = rpgenius.getDataCache('Equipment', {});
        const data = equipment[slot] && equipment[slot][entry[idKey]];
        return { type: entry.type, name: data ? '<' + data.rarity + '> ' + data.name : '알 수 없는 ' + entry.type, count, iconUrl: data ? getEquipmentIconUrl(data) : null, frameUrl: data ? getAuctionFrameUrl('equipment', data.rarity) : null };
    }
    if (entry.type === '펫') {
        const data = typeof entry.pet_id !== 'undefined' ? rpgenius.getPetData(entry.pet_id) : null;
        if (data) return { type: '펫', name: '<' + data.rarity + '> ' + data.name, count, iconUrl: getPetIconUrl(data), frameUrl: getAuctionFrameUrl('equipment', data.rarity), label: '펫' };
        return { type: '펫', name: '<' + (entry.rarity || '?') + '> 랜덤 펫', count, label: '펫' };
    }
    if (entry.type === '캐릭터카드') {
        const cards = readJson(CHARACTER_CARDS_PATH, []);
        const cardId = entry.card_id != null ? Number(entry.card_id) : (entry.character_card_id != null ? Number(entry.character_card_id) : Number(entry.id));
        const data = cards[cardId];
        const { starText, starForImg: star } = cardRewardGrade(entry);
        const cardType = entry.card_type || entry.cardType || '일반';
        if (cardId < 0 || Number.isNaN(cardId)) return shopCatalog.randomCardPreview(starText, cardType, count, getItemImageUrl);
        if (!data) return { type: '캐릭터카드', name: '알 수 없는 캐릭터 카드', count, label: '카드' };
        return {
            type: '캐릭터카드',
            name: (['전직', '각성', '광폭'].includes(cardType) ? '[' + cardType + '] ' : '') + data.name + ' ' + formatStar(star),
            count,
            iconUrl: getCardIconUrl({ id: cardId, star, type: cardType, skin: entry.skin ? String(entry.skin) : '' }, { prestige: false, jobPrestige: false }),
            label: '카드'
        };
    }
    return null;
}

function buildPackChanceEntries(pack) {
    let cumulative = 0;
    return pack.map((entry, index) => {
        const before = Math.max(0, Math.min(1, cumulative));
        cumulative += Math.max(0, Number(entry && entry.roll || 0));
        const chance = index === pack.length - 1
            ? Math.max(0, 1 - before)
            : Math.max(0, Math.min(1, cumulative) - before);
        const display = buildDetailRewardDisplay(entry);
        return display ? Object.assign(display, { chance }) : null;
    }).filter(Boolean);
}

function buildUniformEquipmentOutcomes(types, rarity, excludeRaid) {
    const equipment = rpgenius.getDataCache('Equipment', {});
    const candidates = [];
    types.forEach(type => {
        (equipment[type] || []).forEach((data, id) => {
            if (!data || data.rarity !== rarity) return;
            if (rarity === '초월' && data.requireLevel === 181) return;
            if (excludeRaid && ['유니크', '레전더리'].includes(rarity) && data.isRaid === true) return;
            candidates.push({ type, id, data });
        });
    });
    return formatUniformEquipmentOutcomes(candidates);
}

function formatUniformEquipmentOutcomes(candidates) {
    const typeLabels = { weapon: '무기', hat: '모자', armor: '갑옷', pants: '하의', shoes: '신발', accessory: '장신구', support: '보조', artifact: '아티팩트' };
    const chance = candidates.length ? 1 / candidates.length : 0;
    return candidates.map(entry => ({
        type: typeLabels[entry.type] || '장비',
        name: '<' + entry.data.rarity + '> ' + entry.data.name,
        count: '1',
        iconUrl: getEquipmentIconUrl(entry.data),
        frameUrl: getAuctionFrameUrl('equipment', entry.data.rarity),
        chance
    }));
}

function buildCharacterPackOutcomes(pack) {
    const cards = readJson(CHARACTER_CARDS_PATH, []);
    const isJob = pack.type === '전직 캐릭터 카드팩';
    const candidates = cards.map((data, id) => ({ data, id })).filter(entry => entry.data && (!isJob || entry.data.class));
    const minStar = Math.max(1, Number(pack.range && pack.range.min || 1));
    const maxStar = Math.max(minStar, Number(pack.range && pack.range.max || minStar));
    const outcomeCount = candidates.length * (maxStar - minStar + 1);
    const chance = outcomeCount ? 1 / outcomeCount : 0;
    const results = [];
    candidates.forEach(entry => {
        for (let displayStar = minStar; displayStar <= maxStar; displayStar++) {
            const star = displayStar - 1;
            const skin = pack.skin ? String(pack.skin) : '';
            results.push({
                type: isJob ? '전직 캐릭터카드' : '캐릭터카드',
                name: entry.data.name + ' · ' + formatStar(star),
                detail: skin ? skin + ' 패션' : '',
                count: '1',
                iconUrl: getCardIconUrl({ id: entry.id, star, type: isJob ? '전직' : '일반', skin }, { prestige: false, jobPrestige: false }),
                label: '카드',
                chance
            });
        }
    });
    return results;
}

function buildPetPackOutcomes(pack) {
    const pets = rpgenius.getDataCache('Pet', []);
    const candidates = (Array.isArray(pets) ? pets : []).map((data, id) => ({ data, id })).filter(entry => entry.data && entry.data.rarity === pack.rarity);
    const chance = candidates.length ? 1 / candidates.length : 0;
    return candidates.map(entry => ({
        type: '펫', name: '<' + entry.data.rarity + '> ' + entry.data.name, count: '1',
        iconUrl: getPetIconUrl(entry.data), frameUrl: getAuctionFrameUrl('equipment', entry.data.rarity), label: '펫', chance
    }));
}

function buildBaitDetail(item) {
    const bait = (rpgenius.getDataCache('Bait', []) || []).find(entry => entry && entry.name === item.name);
    const rewards = bait && Array.isArray(bait.rewards) ? bait.rewards : [];
    const totalRate = rewards.reduce((sum, reward) => sum + Math.max(0, Number(reward && reward.rate || 0)), 0);
    return {
        kind: 'chance',
        title: '낚시 획득 확률',
        rollCount: 1,
        note: rewards.some(r => r.card) ? '낚은 카드는 카드 인벤토리에 들어갑니다. 공간이 부족하면 살림망에 보관됩니다.' : '낚시 1회마다 아래 보상 중 하나를 획득합니다. 카드팩 당첨 시 캐릭터 카드를 즉시 지급하며, 카드 인벤토리 공간이 부족하면 버립니다.',
        entries: rewards.map(reward => {
            const display = reward.card ? (reward.card.id != null
                ? buildDetailRewardDisplay({ type: '캐릭터카드', ...reward.card, card_type: reward.card.type, count: 1 })
                : { type: '캐릭터카드', name: (reward.card.star + 1) + '성 ' + reward.card.type + ' 카드', count: '1', label: '카드' })
                : buildDetailRewardDisplay({ type: '아이템', item_id: reward.id, count: 1 });
            return display ? Object.assign(display, { chance: totalRate > 0 ? Number(reward.rate || 0) / totalRate : 0 }) : null;
        }).filter(Boolean)
    };
}

function buildGachaDetail(item) {
    let entries = [];
    let note = '';
    if (item.use === '송편') {
        const items = rpgenius.getDataCache('Item', []);
        const guaranteed = buildDetailRewardDisplay({ type: '아이템', item_id: items.findIndex(it => it && it.name === item.guaranteed?.name), count: item.guaranteed?.count });
        const choices = Array.isArray(item.choices) ? item.choices : [];
        entries = choices.map(choice => {
            const display = buildDetailRewardDisplay({ type: '아이템', item_id: items.findIndex(it => it && it.name === choice.name), count: choice.count });
            return display ? Object.assign(display, { chance: 1 / choices.length }) : null;
        }).filter(Boolean);
        note = (guaranteed ? guaranteed.name + ' ' + guaranteed.count + '개를 반드시 획득하고, ' : '') + '아래 보상 중 하나를 동일한 확률로 추가 획득합니다.';
    } else if (item.use === '초월상자') {
        entries = formatUniformEquipmentOutcomes(rpgenius.getTranscendChoiceCandidates());
        note = '181제를 제외한 초월 장비 중 하나를 동일한 확률로 획득합니다.' + (item.tradeUsed ? ' 획득 장비는 거래 가능 횟수가 소진된 상태입니다.' : '');
    } else if (item.use === '보주상자') {
        const items = rpgenius.getDataCache('Item', []);
        const candidates = items.map((data, id) => ({ data, id })).filter(entry => entry.data && entry.data.use === '보주');
        const chance = candidates.length ? 1 / candidates.length : 0;
        entries = candidates.map(entry => Object.assign(buildDetailRewardDisplay({ type: '아이템', item_id: entry.id, count: 1 }), { chance }));
        note = '등록된 모든 보주 중 하나를 동일한 확률로 획득합니다.';
    } else if (typeof item.pack === 'number') {
        const pack = (rpgenius.getDataCache('Pack', []) || [])[item.pack];
        if (Array.isArray(pack)) entries = buildPackChanceEntries(pack);
        note = '표시 확률은 1회 추첨 기준이며, 각 추첨은 서로 독립적으로 진행됩니다.';
    } else if (item.pack && (item.pack.type === '캐릭터 카드팩' || item.pack.type === '전직 캐릭터 카드팩')) {
        entries = buildCharacterPackOutcomes(item.pack);
        note = '캐릭터와 성급은 가능한 모든 조합에서 동일한 확률로 결정됩니다.';
    } else if (item.pack && item.pack.type === '장비 상자') {
        entries = buildUniformEquipmentOutcomes(['weapon', 'hat', 'armor', 'pants', 'shoes', 'accessory'], String(item.pack.rarity || ''), true);
        note = '표시된 장비 중 하나를 동일한 확률로 획득합니다. 유니크와 레전더리 등급의 레이드 장비는 대상에서 제외됩니다.';
    } else if (item.pack && item.pack.type === '보조 장비 상자') {
        entries = buildUniformEquipmentOutcomes(['support'], String(item.pack.rarity || ''), false);
        note = '표시된 보조 장비 중 하나를 동일한 확률로 획득합니다.';
    } else if (item.pack && item.pack.type === '펫') {
        entries = buildPetPackOutcomes(item.pack);
        note = '표시된 펫 중 하나를 동일한 확률로 획득합니다.';
    }
    const rollCount = Math.max(1, Number(item.num || 1));
    return { kind: 'chance', title: '획득 확률', entries, rollCount, note: (rollCount > 1 ? '아이템 1개당 ' + rollCount + '회 추첨합니다. ' : '') + note };
}

function formatUseDuration(ms) {
    const seconds = Math.max(0, Math.round(Number(ms || 0) / 1000));
    if (seconds >= 60 && seconds % 60 === 0) return comma(seconds / 60) + '분';
    return comma(seconds) + '초';
}

function buildItemUsageFacts(item) {
    const facts = [];
    const useFuncLabels = {
        '체력회복': func => '체력 ' + comma(func.amount) + ' 회복',
        '마나회복': func => '마나 ' + comma(func.amount) + ' 회복',
        '체력회복%': func => '최대 체력의 ' + Math.round(Number(func.amount || 0) * 100) + '% 회복',
        '마나회복%': func => '최대 마나의 ' + Math.round(Number(func.amount || 0) * 100) + '% 회복',
        '경험치획득': func => '경험치 ' + comma(func.amount) + ' 획득',
        '경험치비약': func => formatUseDuration(func.duration) + ' 동안 경험치 획득량 +' + Math.round(Number(func.amount || 0) * 100) + '%',
        '골드비약': func => formatUseDuration(func.duration) + ' 동안 골드 획득량 +' + Math.round(Number(func.amount || 0) * 100) + '%'
    };
    (Array.isArray(item.use_func) ? item.use_func : []).forEach(func => {
        const formatter = func && useFuncLabels[func.type];
        facts.push({ label: func && func.type || '사용 효과', value: formatter ? formatter(func) : String(func && func.type || '효과 적용') });
    });
    const useDetails = {
        '변환': ['적용 대상', '캐릭터 카드의 캐릭터를 지정 캐릭터로 변환'],
        '캐릭터변환': ['적용 대상', '조건에 맞는 캐릭터 카드를 다른 캐릭터로 무작위 변환'],
        '만능캐릭터변환': ['적용 대상', '등급과 전직 여부에 관계없이 캐릭터 카드를 무작위 변환'],
        '전직캐릭터변환': ['적용 대상', '전직 캐릭터 카드를 다른 전직 캐릭터로 무작위 변환'],
        '광폭캐릭터변환': ['적용 대상', '광폭 상태와 등급을 유지하고 다른 광폭 캐릭터로 무작위 변환'],
        '각성캐릭터변환': ['적용 대상', '각성 상태와 등급을 유지하고 다른 각성 캐릭터로 무작위 변환'],
        '전직프레스티지': ['사용 효과', '계정의 모든 캐릭터가 닉네임 색을 자유롭게 변경할 수 있습니다. 골드 획득량 +5%가 영구 적용됩니다.'],
        '스탯초기화': ['사용 효과', '투자한 스탯포인트를 모두 회수'],
        '장신구선택권': ['사용 효과', (item.rarity || '지정 등급') + ' 장신구 중 하나를 선택해 획득'],
        '보조장비리롤': ['적용 대상', '보유한 보조 장비의 스탯을 재설정'],
        '잠재능력부여': ['적용 대상', (item.tier ? item.tier + ' 티어로 ' : '') + '잠재능력을 부여할 수 있는 장비'],
        '영혼석': ['적용 대상', '무기 또는 갑옷에 영혼 효과 부여'],
        '보주': ['적용 대상', '보주가 허용된 장비 부위에 효과 부여'],
        '보주선택': ['사용 효과', '원하는 보주를 선택해 획득'],
        '가위': ['적용 대상', '귀속된 장비의 거래 귀속 해제'],
        '생명수': ['적용 대상', '보유 펫의 사용 기간 연장'],
        '초월업그레이드': ['적용 대상', '초월 장비의 초월 단계를 한 단계 상승'],
        '초월선택': ['사용 효과', '원하는 초월 1단계 장비를 선택해 획득' + (item.tradeUsed ? ' (거래 불가)' : '')],
        '아이템선택': ['사용 효과', '아래 아이템 중 1개를 선택해 교환'],
        '흑화': ['적용 대상', '흑화가 가능한 장비']
    };
    if (item.use === '축복사용권') {
        const blessing = rpgenius.BLESSING_DEFINITIONS[item.blessing];
        facts.push({ label: '사용 효과', value: (blessing ? blessing.name : '축복') + ' 이용 기간 ' + comma(item.durationDays) + '일 적용 또는 연장' });
    } else if (item.use && useDetails[item.use]) facts.push({ label: useDetails[item.use][0], value: useDetails[item.use][1] });
    if (item.use === '아이템선택') {
        const items = rpgenius.getDataCache('Item', []);
        (Array.isArray(item.choices) ? item.choices : []).forEach(c => {
            const data = items[Number(c.id)];
            if (data) facts.push({ label: '교환 가능', value: data.name + ' x' + comma(Math.max(1, Number(c.count || 1))) });
        });
    }
    if (item.use === '장비강화권' && item.ug) {
        facts.push({ label: '강화 결과', value: '성공 시 장비를 +' + Number(item.ug.level || 0) + '강으로 변경' });
        facts.push({ label: '성공 확률', value: (Math.round(Number(item.ug.roll || 0) * 10000) / 100) + '%' });
    }
    if (item.type === '미끼') facts.push({ label: '사용 효과', value: '낚시에서 사용할 미끼로 장착' });
    if (item.name === '유생의 강화기') facts.push({ label: '사용 효과', value: '선택한 장비를 강화석과 골드 소모 없이 1회 강화' });
    if (item.name === '프레스티지 증표') facts.push({ label: '사용 효과', value: '제타 이상 카드에 프레스티지 표시 및 영구 경험치 획득량 +10%' });
    if (item.no_consume === true) facts.push({ label: '소모 여부', value: '사용 후에도 아이템이 소모되지 않음' });
    return facts;
}

function buildItemApplications(itemId, item, user) {
    const applications = [];
    const items = rpgenius.getDataCache('Item', []);
    const add = application => {
        const key = [application.category, application.title, application.description].join('|');
        if (!applications.some(entry => entry._key === key)) applications.push(Object.assign({ _key: key }, application));
    };
    const systemUses = {
        '강화석': ['장비 강화', '일반 장비 강화', '초월·신화 장비를 제외한 장비 강화 시 강화 단계에 따라 소모됩니다.'],
        '상급 강화석': ['장비 강화', '초월·신화 장비 강화', '초월 또는 신화 등급 장비 강화 시 강화 단계에 따라 소모됩니다.'],
        '쥬얼': ['잠재능력', '잠재능력 재설정', '1개를 소모해 재설정 골드 비용을 30% 줄입니다. 에픽 이하에서는 승급 확률과 실패 누적이 2배로 적용됩니다.'],
        '화이트 쥬얼': ['잠재능력', '잠재능력 재설정', '1개를 소모해 재설정 골드 비용을 60% 줄입니다. 에픽 이하에서는 승급 확률과 실패 누적이 2배로 적용됩니다.'],
        '장비 보호권': ['장비 강화', '강화 파괴 보호', '강화 실패로 파괴될 때 자동 소모되어 장비를 보호하고 강화 단계를 0으로 초기화합니다.'],
        '고급 장비 보호권': ['장비 강화', '고급 강화 파괴 보호', '강화 실패로 파괴될 때 자동 소모되어 장비와 강화 단계를 유지합니다.'],
        '축복받은 장비 보호권': ['장비 강화', '강화 하락·파괴 보호', '강화 실패로 단계가 하락하거나 장비가 파괴될 때 자동 소모되어 현재 상태를 유지합니다.'],
        '헬 초대장': ['던전 입장', '헬 필드 입장', '부타게임[H]은 30장, 란도랜드2[H]는 40장을 소모합니다.']
    };
    if (systemUses[item.name]) {
        const info = systemUses[item.name];
        add({ category: info[0], title: info[1], description: info[2], iconUrl: getItemDisplayAssets(item).iconUrl, frameUrl: getItemDisplayAssets(item).frameUrl });
    }
    const recipes = rpgenius.getDataCache('Recipe', []);
    (Array.isArray(recipes) ? recipes : []).forEach(recipe => {
        const material = (Array.isArray(recipe && recipe.materials) ? recipe.materials : []).find(entry => entry && entry.type === '아이템' && Number(entry.item_id) === itemId);
        const craftedItem = (Array.isArray(recipe && recipe.crafted) ? recipe.crafted : []).find(entry => entry && entry.type === '아이템' && Number(entry.item_id) === itemId);
        if (!material && !craftedItem) return;
        const outputs = (Array.isArray(recipe.crafted) ? recipe.crafted : []).map(buildDetailRewardDisplay).filter(Boolean);
        const primary = outputs[0] || {};
        const status = user ? rpgenius.getCraftRecipeStatus(user, recipe.name, 1) : null;
        const materials = status ? status.materials.map(entry => {
            const display = buildDetailRewardDisplay(Object.assign({}, entry, { count: entry.need }));
            return display ? display.name + ' ' + comma(entry.have) + '/' + comma(entry.need) : null;
        }).filter(Boolean) : [];
        add({
            category: material ? '제작 재료' : '제작 가능',
            title: recipe.name || outputs.map(entry => entry.name).join(', ') || '아이템 제작',
            description: material
                ? '제작 1회당 ' + item.name + ' ×' + formatItemDetailCount(material.count) + ' 소모'
                : '필요한 재료를 소모해 ' + item.name + '을(를) 제작',
            resultText: outputs.length ? '제작 결과 · ' + outputs.map(entry => entry.name + ' ×' + entry.count).join(', ') : '',
            iconUrl: primary.iconUrl || primary.imgUrl || null,
            frameUrl: primary.frameUrl || null,
            label: primary.label || '제작',
            craft: status ? { name: status.name, maxCraftable: status.maxCraftable, materialsText: materials.join(' · ') } : null
        });
    });
    items.forEach((target, targetId) => {
        if (!target || targetId === itemId) return;
        const requirement = (Array.isArray(target.require) ? target.require : []).find(entry => Number(entry && entry.id) === itemId);
        if (!requirement) return;
        const assets = getItemDisplayAssets(target);
        add({ category: '사용 조건', title: target.name + ' 사용', description: '1회당 ' + item.name + ' ×' + formatItemDetailCount(requirement.count) + ' 소모', iconUrl: assets.iconUrl, frameUrl: assets.frameUrl });
    });
    const shops = rpgenius.getDataCache('Shop', {});
    Object.keys(shops && typeof shops == 'object' ? shops : {}).forEach(shopName => {
        (Array.isArray(shops[shopName]) ? shops[shopName] : []).forEach(shopEntry => {
            const price = shopEntry && shopEntry.price;
            if (!price || price.goods !== 'item' || Number(price.item_id) !== itemId) return;
            const reward = buildDetailRewardDisplay(shopEntry) || {};
            add({
                category: '교환 재료',
                title: shopName + ' 상점 · ' + (reward.name || '상품'),
                description: '구매 1회당 ' + item.name + ' ×' + formatItemDetailCount(price.amount) + ' 소모',
                resultText: reward.name ? '구매 결과 · ' + reward.name + ' ×' + reward.count : '',
                iconUrl: reward.iconUrl || reward.imgUrl || null,
                frameUrl: reward.frameUrl || null,
                label: reward.label || '상점'
            });
        });
    });
    return applications.map(({ _key, ...entry }) => entry);
}

// 웹 아이템 사용 결과 연출 데이터. 명령어 응답 문자열이 아니라 대상의 사용 전/후 실제 데이터로 구성한다.
const WEB_ITEM_USE_TARGET_KINDS = {
    '지정캐릭터변환': 'card', '캐릭터변환': 'card', '만능캐릭터변환': 'card', '전직캐릭터변환': 'card', '광폭캐릭터변환': 'card', '각성캐릭터변환': 'card', '스펙터부여': 'card',
    '아티팩트옵션변경': 'equipment', '보조장비리롤': 'equipment', '잠재능력부여': 'equipment', '장비강화권': 'equipment', '영혼부여': 'equipment', '보주부여': 'equipment',
    '귀속해제': 'equipment', '초월업그레이드': 'equipment', '장비강화': 'equipment',
    '생명수': 'pet'
};

function readItemUseTarget(user, kind, number) {
    if (kind === 'card') {
        const card = user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card[number - 1] : null;
        const s = card ? serializeCard(card, user) : null;
        return { total: 0, entry: s ? { name: s.name, starText: s.starText, type: s.type, imageUrl: s.imageUrl, specter: s.specter, awakeningSpecter: s.awakeningSpecter, berserkSpecter: s.berserkSpecter } : null };
    }
    const list = kind === 'equipment' ? buildInventoryEquipment(user) : buildInventoryPets(user);
    return { total: list.length, entry: list.find(entry => entry.number === number) || null };
}

function captureItemUseTarget(user, choice) {
    const action = user.pendingAction;
    const kind = action && WEB_ITEM_USE_TARGET_KINDS[action.type];
    let number = Number(action && (action.cardNumber || action.equipNumber || action.number) || choice);
    if (action?.type === '아티팩트옵션변경') {
        const uid = action.targetUids?.[number - 1];
        number = buildInventoryEquipment(user).find(entry => entry.artifact?.uid === uid)?.number;
    }
    if (!kind || !Number.isInteger(number) || number < 1) return null;
    return Object.assign({ kind, number, action: action.type, specterName: action.specterName }, readItemUseTarget(user, kind, number));
}

function buildItemUseTargetResult(captured, user, upgradeFailed) {
    if (!captured || !captured.entry) return null;
    const current = readItemUseTarget(user, captured.kind, captured.number);
    const destroyed = captured.kind === 'equipment' && current.total < captured.total;
    const after = destroyed ? null : current.entry;
    const result = { kind: captured.kind, action: captured.action, before: captured.entry, after, destroyed };
    if (captured.specterName) result.specterName = captured.specterName;
    if (captured.action === '장비강화' || captured.action === '장비강화권') {
        const diff = after ? Number(after.level || 0) - Number(captured.entry.level || 0) : 0;
        result.outcome = destroyed ? 'destroy' : upgradeFailed ? 'down' : diff >= 2 && captured.action === '장비강화' ? 'great' : diff > 0 ? 'success'
            : captured.action === '장비강화권' ? 'fail' : diff === 0 ? 'protected' : 'reset';
    }
    return result;
}

function captureItemUseEffects(user) {
    const stats = rpgenius.calculateUserStats(user);
    const maxHp = Number(stats.hp || 0), maxMp = Number(stats.mp || 0);
    return JSON.parse(JSON.stringify({
        hp: typeof user.hp == 'undefined' ? maxHp : Number(user.hp || 0), mp: typeof user.mp == 'undefined' ? maxMp : Number(user.mp || 0), maxHp, maxMp,
        level: Number(user.level || 1), exp: Number(user.exp || 0), statPoint: Number(user.statPoint || 0),
        expPotion: user.expPotion || null, goldPotion: user.goldPotion || null,
        blessings: rpgenius.getBlessingStates(user), prestige: user.prestige === true, jobPrestige: user.jobPrestige === true, bait: user.bait || ''
    }));
}

function buildItemUseEffectResult(before, user) {
    const after = captureItemUseEffects(user);
    const now = Date.now();
    const result = { vitals: [], buffs: [], notes: [] };
    [['hp', 'maxHp', 'HP'], ['mp', 'maxMp', 'MP']].forEach(([key, maxKey, label]) => {
        if (after[key] !== before[key]) result.vitals.push({ key, label, before: before[key], after: after[key], max: after[maxKey] });
    });
    if (after.level !== before.level) result.level = { before: before.level, after: after.level };
    else if (after.exp !== before.exp) result.exp = { gained: after.exp - before.exp, after: after.exp, max: Number(rpgenius.getMaxExpForLevel(after.level) || 0) };
    [['expPotion', '경험치 획득량'], ['goldPotion', '골드 획득량']].forEach(([key, label]) => {
        if (after[key] && JSON.stringify(after[key]) !== JSON.stringify(before[key])) {
            const extended = before[key] && Number(before[key].expired_at || 0) > now && Number(before[key].amount) === Number(after[key].amount);
            result.buffs.push({ key, label, valueText: '+' + Math.round(Number(after[key].amount || 0) * 100) + '%', expiresAt: Number(after[key].expired_at || 0), extended: !!extended });
        }
    });
    after.blessings.forEach(blessing => {
        const previous = before.blessings.find(entry => entry.key === blessing.key);
        if (previous && previous.expiresAt === blessing.expiresAt) return;
        result.buffs.push({ key: 'blessing', label: blessing.name, valueText: '축복', expiresAt: blessing.expiresAt, extended: !!(previous && previous.active) });
    });
    if (after.statPoint !== before.statPoint) result.statPoint = { before: before.statPoint, after: after.statPoint };
    if (after.prestige && !before.prestige) result.notes.push({ title: '프레스티지 적용', text: '계정에 프레스티지 효과가 적용되었습니다.' });
    if (after.jobPrestige && !before.jobPrestige) result.notes.push({ title: '닉네임 색깔 변경 권한 획득', text: '계정 메뉴에서 색상 변경 가능. 골드 획득량 +5%' });
    if (after.bait !== before.bait) result.bait = { before: before.bait, after: after.bait };
    return result;
}

function decorateWebItemUsePending(pending, user) {
    if (!pending) return null;
    const items = rpgenius.getDataCache('Item', []);
    const equipment = rpgenius.getDataCache('Equipment', {});
    const action = user.pendingAction || {};
    const target = action.equipNumber || (pending.type === '장비강화' && action.number)
        ? buildInventoryEquipment(user).find(entry => entry.number === Number(action.equipNumber || action.number))
        : action.cardNumber ? buildInventoryCards(user).find(entry => entry.number === Number(action.cardNumber)) : null;
    const upgrade = pending.type === '장비강화' ? buildEquipmentUpgradePreview(user, action.number) : null;
    return Object.assign({}, pending, { target, upgrade,
        options: (pending.options || []).map(option => {
            const decorated = Object.assign({}, option);
            if (option.kind === 'card' && option.card) {
                decorated.iconUrl = getCardIconUrl(option.card, user);
            } else if (option.kind === 'equipment') {
                const data = equipment[option.equipmentType] && equipment[option.equipmentType][option.equipmentId];
                if (data) {
                    decorated.iconUrl = getEquipmentIconUrl(data);
                    decorated.frameUrl = getAuctionFrameUrl('equipment', data.rarity);
                }
            } else if (option.kind === 'pet') {
                const data = rpgenius.getPetData(option.petId);
                if (data) {
                    decorated.iconUrl = getPetIconUrl(data);
                    decorated.frameUrl = getAuctionFrameUrl('equipment', data.rarity);
                }
            } else if (option.kind === 'item') {
                const data = items[option.itemId];
                const assets = data ? getItemDisplayAssets(data) : null;
                if (assets) {
                    decorated.iconUrl = assets.iconUrl;
                    decorated.frameUrl = assets.frameUrl;
                }
            }
            return decorated;
        })
    });
}

function buildInventoryItemDetail(itemId, item, user) {
    const assets = getItemDisplayAssets(item);
    const requirements = (Array.isArray(item.require) ? item.require : []).map(entry => buildDetailRewardDisplay({ type: '아이템', item_id: entry.id, count: entry.count })).filter(Boolean);
    let rewards = null;
    if (item.type === '가챠') rewards = buildGachaDetail(item);
    if (item.type === '미끼') rewards = buildBaitDetail(item);
    if (item.type === '번들') {
        const bundle = (rpgenius.getDataCache('Bundle', []) || [])[item.pack];
        rewards = {
            kind: 'bundle', title: '번들 구성품', rollCount: 1,
            note: '아이템 1개를 사용하면 아래 구성품을 모두 획득합니다.',
            entries: (Array.isArray(bundle) ? bundle : []).map(buildDetailRewardDisplay).filter(Boolean)
        };
    }
    return {
        id: itemId,
        name: item.name,
        type: item.type,
        desc: item.desc || '',
        noTrade: item.no_trade === true,
        usable: isUsableInventoryItem(item),
        bulkUsable: isBulkUsableInventoryItem(item),
        choiceOptions: buildItemChoiceOptions(item),
        choiceVersion: (item.use === '카드선택' ? user?.cardChoiceState : item.use === '아바타선택' ? user?.avatarChoiceState : user?.itemChoiceState)?.[itemId]?.version || 0,
        count: user ? rpgenius.getInventoryItemCount(user, itemId) : 0,
        iconUrl: assets.iconUrl,
        frameUrl: assets.frameUrl,
        requirements,
        usageFacts: buildItemUsageFacts(item),
        rewards,
        applications: buildItemApplications(itemId, item, user),
        showApplicationEmpty: item.type === '재료' || item.type === '티켓'
    };
}

// 즉시 지급된 보상 요약(grantPackReward가 만든 summary)을 아이콘 포함 표시용 배열로 변환
function buildRewardSummaryDisplay(summary) {
    const items = rpgenius.getDataCache('Item', []);
    const equipments = rpgenius.getDataCache('Equipment', {});
    return Object.keys(summary).map(key => {
        const entry = summary[key];
        const parts = key.split(':');
        const type = parts[0];
        let iconUrl = null, frameUrl = null;
        if (type === 'item') {
            const data = items[Number(parts[1])];
            const assets = data ? getItemDisplayAssets(data) : null;
            iconUrl = assets ? assets.iconUrl : null;
            frameUrl = assets ? assets.frameUrl : getAuctionFrameUrl('item');
        } else if (type === 'gold') {
            iconUrl = SHOP_CURR_IMG.gold;
        } else if (type === 'garnet') {
            iconUrl = SHOP_CURR_IMG.garnet;
        } else if (type === 'point') {
            iconUrl = SHOP_CURR_IMG.point;
        } else if (['weapon', 'hat', 'armor', 'pants', 'shoes', 'accessory', 'support', 'artifact'].includes(type)) {
            const data = equipments[type] && equipments[type][Number(parts[1])];
            iconUrl = data ? getEquipmentIconUrl(data) : null;
            frameUrl = data ? getAuctionFrameUrl('equipment', data.rarity) : null;
        } else if (type === 'pet') {
            const data = rpgenius.getPetData(Number(parts[1]));
            iconUrl = data ? getPetIconUrl(data) : null;
            frameUrl = data ? getAuctionFrameUrl('equipment', data.rarity) : null;
        } else if (type === 'card') {
            iconUrl = getCardIconUrl({ id: Number(parts[1]), star: Number(parts[2]), type: parts[3], skin: parts.slice(4).join(':') }, { prestige: false });
        } else if (type === 'title') {
            const title = rpgenius.getTitleById(parts.slice(1).join(':'));
            return { type, name: (title ? title.name : '알 수 없는') + ' 칭호', count: entry.count, iconUrl: title ? rpgenius.getTitleImageUrl(title.name) : null, frameUrl: null };
        } else if (type === 'avatar') {
            const assets = getAvatarDisplayAssets(parts.slice(1).join(':'));
            iconUrl = assets.iconUrl || assets.imageUrl;
            frameUrl = assets.iconUrl ? assets.frameUrl : null;
        }
        return { type, name: entry.label, count: entry.count, iconUrl, frameUrl };
    });
}

function buildItemChoiceOptions(item) {
    if (item?.use === '카드선택' && !item.no_consume && !item.require?.length && Array.isArray(item.choices)) {
        return item.choices.flatMap((choice, itemId) => {
            if (choice.type !== '캐릭터카드' || choice.count !== 1 || !Number.isInteger(choice.card_id) || choice.card_id < 0) return [];
            const card = rpgenius.buildCharacterCardReward(choice);
            if (!card) return [];
            const grade = card.star === 9 ? '제타' : (card.star + 1) + '성';
            return [{ itemId, card, name: rpgenius.formatUserCard(card), displayName: grade + ' ' + card.type,
                count: 1, imageUrl: getCardImageUrl(card, {}), iconUrl: getCardIconUrl(card) }];
        });
    }
    if (item?.use === '아바타선택' && !item.no_consume && !item.require?.length) {
        const cards = readJson(CHARACTER_CARDS_PATH, []);
        return rpgenius.getFashionData().filter(f => item.choices?.includes(rpgenius.avatarKey(f))).map(f => {
            const id = f.primary_card[0];
            return { itemId: id, fashion: rpgenius.avatarKey(f), name: f.name + ' 아바타', displayName: cards[id].name, count: 1,
                imageUrl: getCardImageUrl({ id, star: 8, type: '일반', skin: f.name }, {}),
                iconUrl: getAvatarDisplayAssets(rpgenius.avatarKey(f)).iconUrl };
        });
    }
    if (item?.use !== '아이템선택' || item.no_consume || (item.require || []).length) return null;
    const items = rpgenius.getDataCache('Item', []);
    const cards = readJson(CHARACTER_CARDS_PATH, []);
    return rpgenius.getItemChoiceEntries(item.choices).map(choice => {
        const reward = items[choice.id];
        const character = reward.use === '변환' ? cards[reward.charId] : null;
        const portrait = character && cardComposite.resolveCardLayers({ name: character.name, star: 0, type: '일반' });
        return { itemId: choice.id, name: reward.name, count: choice.count,
            displayName: character ? character.name : reward.name,
            imageUrl: portrait ? '/card-image?name=' + encodeURIComponent(character.name) + '&portrait=1'
                : character ? getCharacterCoverImageUrl(character) : getItemDisplayAssets(reward).iconUrl,
            iconUrl: getItemDisplayAssets(reward).iconUrl };
    });
}

function buildShopItemDisplay(shopItem) {
    const gear = shopCatalog.equipmentProduct(shopItem, rpgenius.getDataCache('Equipment', {}));
    if (gear) {
        if (!gear.data) return { name: '등록되지 않은 ' + shopItem.type, iconUrl: null, frameUrl: null };
        const { name, rarity } = gear.data;
        return { name: '[' + rarity + '] ' + name + (shopItem.count > 1 ? ' x' + shopItem.count : ''), iconUrl: getEquipmentIconUrl(gear.data), frameUrl: getAuctionFrameUrl('equipment', rarity) };
    }
    const items = rpgenius.getDataCache('Item', []);
    if (shopItem.type === '아이템') {
        const data = items[shopItem.item_id];
        if (!data) return { name: '알 수 없음', iconUrl: null, frameUrl: null };
        const assets = getItemDisplayAssets(data);
        const bundleContents = data.type === '번들' ? buildBundleContents(data) : null;
        const choiceOptions = buildItemChoiceOptions(data);
        return { name: data.name + (shopItem.count > 1 ? ' x' + shopItem.count : ''), itemType: data.type || null, iconUrl: assets.iconUrl, frameUrl: assets.frameUrl, bundleContents, choiceOptions };
    }
    if (shopItem.type === '아바타') {
        const avatarName = String(shopItem.fashion || '').trim();
        const assets = getAvatarDisplayAssets(avatarName);
        return {
            name: avatarName + ' 아바타' + (assets.grade !== '일반' ? ' [' + assets.grade + ']' : ''),
            iconUrl: assets.iconUrl || assets.imageUrl,
            frameUrl: assets.iconUrl ? assets.frameUrl : null,
            isAvatar: true
        };
    }
    if (shopItem.type === '캐릭터카드') return buildDetailRewardDisplay(shopItem);
    if (shopItem.type === '가넷') {
        return { name: '가넷 ' + shopItem.count + '개', iconUrl: SHOP_CURR_IMG.garnet, frameUrl: null, isCurrency: true };
    }
    if (shopItem.type === '골드') {
        return { name: '골드 ' + shopItem.count, iconUrl: SHOP_CURR_IMG.gold, frameUrl: null, isCurrency: true };
    }
    return { name: shopItem.type, iconUrl: null, frameUrl: null };
}

function buildShopPriceDisplay(price) {
    const items = rpgenius.getDataCache('Item', []);
    if (price.goods === 'item') {
        const data = items[price.item_id];
        const assets = data ? getItemDisplayAssets(data) : { iconUrl: null, frameUrl: null };
        return { goods: 'item', amount: price.amount, name: data ? data.name : '아이템', iconUrl: assets.iconUrl };
    }
    return { goods: price.goods, amount: price.amount, imgUrl: SHOP_CURR_IMG[price.goods] || null };
}

const SHOP_TAB_ORDER = ['일반', '가넷', '포인트', '아바타', '마일리지', '패키지', '출석', '초월'];
function buildShopData(user) {
    const shopRaw = rpgenius.getDataCache('Shop', {}) || {};
    const allKeys = Object.keys(shopRaw);
    const tabs = [
        ...SHOP_TAB_ORDER.filter(k => allKeys.includes(k)),
        ...allKeys.filter(k => !SHOP_TAB_ORDER.includes(k)),
    ];
    const shop = {};
    const now = new Date();
    for (const tab of tabs) {
        shop[tab] = (shopRaw[tab] || []).map((item, idx) => {
            if (rpgenius.isClosedEventProduct(item)) return null;
            // getShopRemainingLimits가 normalizeShopPurchaseRecord도 처리하므로 정확한 값
            const { limits, rec, globalCount, remaining } = rpgenius.getShopRemainingLimits(user, tab, idx, item, now);
            const hasLimits = Object.keys(limits).length > 0;
            const soldOut = (typeof limits.global == 'number' && remaining.global <= 0)
                || (typeof limits.max == 'number' && remaining.max <= 0)
                || (typeof limits.daily == 'number' && remaining.daily <= 0)
                || (typeof limits.weekly == 'number' && remaining.weekly <= 0)
                || (typeof limits.monthly == 'number' && remaining.monthly <= 0);
            const priceItemCount = item.price.goods === 'item'
                ? rpgenius.getInventoryItemCount(user, item.price.item_id) : null;
            const owned = item.type === '아바타' && rpgenius.hasAvatar(user, item.fashion);
            return {
                index: idx,
                shopId: item.shopId,
                materialTab: item.materialTab || null,
                type: item.type,
                fashion: item.type === '아바타' ? String(item.fashion || '').trim() : undefined,
                count: item.count,
                display: buildShopItemDisplay(item),
                price: buildShopPriceDisplay(item.price),
                priceItemCount,
                soldOut,
                owned,
                limitInfo: hasLimits ? { limits, rec, globalCount, remaining, purchaseScope: shopCatalog.purchaseScope(item, rpgenius.getDataCache('Item', [])) } : null,
            };
        }).filter(Boolean);
    }
    return {
        tabs: ['암시장', ...tabs.filter(tab => tab !== '핫딜샵' && tab !== '암시장')],
        shop,
        currencies: {
            gold: Number(user.gold || 0),
            garnet: Number(user.garnet || 0),
            point: Number(user.point || 0),
            mileage: Number(user.mileage || 0),
        },
    };
}

async function buyShopItem(userName, body) {
    const shopType = String(body.shopType || '');
    const shopId = String(body.shopId || '');
    const count = Math.max(1, Math.floor(Number(body.count || 1)));
    if (!shopType) return { error: '상점 종류가 필요합니다.' };
    if (!shopId) return { error: '상점 정보를 새로고침한 뒤 구매해주세요.' };
    try { shopCatalog.shopRecordAddress(shopId); } catch (e) { return { error: e.message }; }
    if (!Number.isInteger(count) || count < 1 || count > 999) return { error: '구매 수량이 올바르지 않습니다.' };

    await Promise.all(['Shop', 'ShopState', ...(shopType === '패키지' ? ['Item', 'Bundle', 'Pack'] : [])].map(key => rpgenius.loadRpgeniusDataEntry(key, { consistentRead: true })));
    const user = await rpgenius.getRPGUserByName(userName);
    if (!user) return { error: '유저를 찾을 수 없습니다.' };
    ensureInventoryShape(user);

    const outMeta = {};
    const result = await rpgenius.purchaseShopItem(user, shopType, shopId, count, outMeta);
    if (typeof result === 'string' && result.startsWith('❌')) {
        return { error: result.replace(/^❌\s*/, '') };
    }

    return {
        ok: true,
        currencies: {
            gold: Number(user.gold || 0),
            garnet: Number(user.garnet || 0),
            point: Number(user.point || 0),
            mileage: Number(user.mileage || 0),
        },
        bundleGranted: outMeta.bundleGranted ? buildRewardSummaryDisplay(outMeta.bundleGranted) : null,
        grantedCards: (outMeta.grantedCards || []).map(card => ({ ...card, formatted: rpgenius.formatUserCard(card), imageUrl: getCardImageUrl(card, { prestige: false }) })),
        choicePouch: outMeta.choicePouch || null,
    };
}

// ===== 경매장 헬퍼 =====

const AUCTION_FEE_RATE = 0.05;
const AUCTION_MAX_PRICE = 1_000_000_000_000;

function getAuctionFeeRate(user) {
    return Math.max(0, Math.round((AUCTION_FEE_RATE - rpgenius.getBlessingFeeDiscount(user)) * 100) / 100);
}

// ===== 거래 로그 =====
// 단일 DynamoDB 항목에 저장되므로 400KB 항목 한도를 넘지 않게 최근 기록만 유지한다 (2000건 시절 ~400KB로 한도 임박했었음)
const TRADE_LOG_LIMIT = 200;

async function getTradeLogList() {
    let data = rpgenius.getDataCache('TradeLog', null);
    if (!data) {
        await rpgenius.loadRpgeniusDataEntry('TradeLog');
        data = rpgenius.getDataCache('TradeLog', null);
    }
    if (!data || !Array.isArray(data.items)) data = { items: [] };
    return data.items;
}

async function saveTradeLogList(items) {
    await rpgenius.saveRpgeniusDataEntry('TradeLog', { items, prices: marketPrices() });
}

function buildTradeLogPayload(entry) {
    const characterCards = readJson(CHARACTER_CARDS_PATH, []);
    const equipments = rpgenius.getDataCache('Equipment', {});
    const items = rpgenius.getDataCache('Item', []);
    if (entry.kind == 'card') {
        const id = entry.payload && entry.payload.id;
        const data = characterCards[id];
        return {
            kindLabel: '캐릭터 카드',
            name: data ? data.name : '알 수 없는 카드',
            payload: Object.assign({}, entry.payload || {})
        };
    }
    if (entry.kind == 'equipment') {
        const slot = entry.payload && entry.payload.type;
        const id = entry.payload && entry.payload.id;
        const slotMap = { '무기': 'weapon', '모자': 'hat', '갑옷': 'armor', '상의': 'armor', '하의': 'pants', '신발': 'shoes', '장신구': 'accessory', '보조': 'support' };
        const slotKey = slotMap[slot] || (['weapon', 'hat', 'armor', 'pants', 'shoes', 'accessory', 'support', 'artifact'].includes(slot) ? slot : null);
        const data = slotKey ? (equipments[slotKey] || [])[id] : null;
        return {
            kindLabel: { weapon: '무기', hat: '모자', armor: '갑옷', pants: '하의', shoes: '신발', accessory: '장신구', support: '보조', artifact: '아티팩트' }[slotKey] || slot || '장비',
            name: data ? data.name : '알 수 없는 장비',
            rarity: data ? data.rarity : null,
            payload: Object.assign({}, entry.payload || {})
        };
    }
    if (entry.kind == 'item') {
        const id = entry.payload && entry.payload.id;
        const data = items[id];
        return {
            kindLabel: '아이템',
            name: data ? data.name : '알 수 없는 아이템',
            payload: Object.assign({}, entry.payload || {})
        };
    }
    if (entry.kind == 'pet') {
        const data = rpgenius.getPetData(entry.payload && entry.payload.id);
        return {
            kindLabel: '펫',
            name: data ? data.name : '알 수 없는 펫',
            rarity: data ? data.rarity : null,
            payload: Object.assign({}, entry.payload || {})
        };
    }
    if (entry.kind == 'avatar') {
        return {
            kindLabel: '아바타',
            name: (entry.payload && entry.payload.name) || '알 수 없는 아바타',
            rarity: (entry.payload && entry.payload.grade) || rpgenius.getAvatarGradeByName(entry.payload && entry.payload.name),
            payload: Object.assign({}, entry.payload || {})
        };
    }
    return { kindLabel: entry.kind || '?', name: '알 수 없음', payload: entry.payload || {} };
}

function buildAuctionRegisterNotice(type, entry) {
    const payloadMeta = buildTradeLogPayload(entry);
    const owner = type == '팝니다' ? entry.sellerName : entry.buyerName;
    const count = Number(entry.count || 1);
    const lines = [
        '[ RPGenius ' + type + ' 등록 ]',
        '- 등록자: ' + owner,
        '- 종류: ' + payloadMeta.kindLabel,
        '- 물품: ' + payloadMeta.name + (count > 1 ? ' x' + comma(count) : ''),
        '- 가격: ' + getCurrencyLabel(entry.currency) + ' ' + comma(entry.price) + (entry.kind == 'item' ? ' / 1개' : '')
    ];
    if (entry.kind == 'card') {
        const ticketCost = rpgenius.getCardTicketCost(entry.payload || {});
        if (ticketCost > 0) lines.push('- 거래권: ' + comma(ticketCost) + '장');
    }
    lines.push('\n웹버전에서 확인할 수 있습니다.\nhttps://rpgenius.kro.kr');
    return lines.join('\n');
}

function buildAuctionTradeNotice(type, entry, actorName, count) {
    const payloadMeta = buildTradeLogPayload(entry);
    const tradeCount = Number(count || 1);
    const unitPrice = Number(entry.price || 0);
    const totalPrice = unitPrice * tradeCount;
    const lines = [
        '[ RPGenius ' + type + ' 체결 ]',
        '- 구매자: ' + (type == '팝니다' ? actorName : entry.buyerName),
        '- 판매자: ' + (type == '팝니다' ? entry.sellerName : actorName),
        '- 종류: ' + payloadMeta.kindLabel,
        '- 물품: ' + payloadMeta.name + (tradeCount > 1 ? ' x' + comma(tradeCount) : ''),
        '- 가격: ' + getCurrencyLabel(entry.currency) + ' ' + comma(totalPrice) + (entry.kind == 'item' && tradeCount > 1 ? ' (개당 ' + comma(unitPrice) + ')' : ''),
    ];
    if (entry.kind == 'card') {
        const ticketCost = rpgenius.getCardTicketCost(entry.payload || {});
        if (ticketCost > 0) lines.push('- 거래권: ' + comma(ticketCost) + '장');
    }
    lines.push('\n웹버전에서 확인할 수 있습니다.\nhttps://rpgenius.kro.kr');
    return lines.join('\n');
}

// variant: 실제로 넘어간 물건의 카드 종류나 강화 수치. 삽니다 체결은 판 물건 기준으로 넘겨준다.
async function appendTradeLog(record, variant = marketVariant(record.kind, record.payload, false)) {
    try {
        const list = await getTradeLogList();
        const prices = marketPrices();
        const log = Object.assign({
            id: 'trd_' + Date.now().toString(36) + '_' + crypto.randomBytes(4).toString('hex'),
            time: Date.now()
        }, record);
        list.unshift(log);
        if (list.length > TRADE_LOG_LIMIT) list.length = TRADE_LOG_LIMIT;
        addMarketPrice(prices, log, variant);
        await saveTradeLogList(list);
    } catch (e) {
        console.error('[trade-log] 기록 실패:', e);
    }
}

// ===== 시세 =====
// 팝니다, 삽니다 체결가를 품목별로 최근 몇 건씩 모은다. 거래 로그와 같은 DynamoDB 항목(TradeLog.prices)에 둔다.
// 품목 키: 카드 c:번호:성급, 장비 e:부위:번호, 아이템 i:번호, 펫 p:번호, 아바타 a:이름. 카드 종류와 강화 수치는 기록마다 variant로 따로 둔다.
const MARKET_PRICE_PER_KEY = 30;
const MARKET_PRICE_BUDGET = 150000; // JSON 길이 상한. 거래 로그(최대 200건)와 합쳐 400KB 항목 한도 아래에 둔다.
const MARKET_EQUIP_SLOTS = { '무기': 'weapon', '모자': 'hat', '갑옷': 'armor', '상의': 'armor', '하의': 'pants', '신발': 'shoes', '장신구': 'accessory', '보조': 'support' };

function marketKey(kind, payload) {
    const p = payload || {};
    if (kind == 'card') return 'c:' + Number(p.id) + ':' + Number(p.star || 0);
    if (kind == 'equipment') {
        const slot = MARKET_EQUIP_SLOTS[p.type] || p.type;
        return /^[a-z]+$/.test(String(slot || '')) ? 'e:' + slot + ':' + Number(p.id) : null;
    }
    if (kind == 'item') return 'i:' + Number(p.id);
    if (kind == 'pet') return 'p:' + Number(p.id);
    if (kind == 'avatar') return p.name ? 'a:' + String(p.name) : null;
    return null;
}

// 등록된 물건(isOrder=false)은 실제 값, 삽니다 조건(isOrder=true)은 지정하지 않았으면 null(무관)이다.
function marketVariant(kind, payload, isOrder) {
    const p = payload || {};
    if (kind == 'card') return isOrder ? (p.type || null) : (p.type || '일반');
    if (kind == 'equipment') return isOrder ? (typeof p.level == 'number' ? p.level : null) : Number(p.level || 0);
    if (kind == 'pet') return isOrder ? null : Number(p.level || 0);
    return null;
}

function marketPrices() {
    const data = rpgenius.getDataCache('TradeLog', null);
    if (!data || typeof data != 'object') return {};
    if (!data.prices || typeof data.prices != 'object') {
        // 처음에는 남아 있는 거래 로그로 채운다. 예전 삽니다 체결은 판 물건을 모르므로 조건 값을 쓴다.
        data.prices = {};
        (Array.isArray(data.items) ? data.items : []).slice().reverse()
            .forEach(log => addMarketPrice(data.prices, log, marketVariant(log.kind, log.payload, log.tradeType == '삽니다')));
    }
    return data.prices;
}

function addMarketPrice(prices, log, variant) {
    const key = marketKey(log.kind, log.payload), price = Number(log.unitPrice);
    if (!key || !(price > 0) || !['gold', 'garnet'].includes(log.currency)) return;
    const list = prices[key] || (prices[key] = []);
    list.push([Number(log.time) || Date.now(), price, Math.max(1, Number(log.count) || 1), log.currency, variant == null ? null : variant]);
    if (list.length > MARKET_PRICE_PER_KEY) list.splice(0, list.length - MARKET_PRICE_PER_KEY);
    // 크기 상한을 넘으면 가장 오래된 체결부터 지운다.
    let size = JSON.stringify(prices).length;
    while (size > MARKET_PRICE_BUDGET) {
        let oldest = null;
        for (const k in prices) if (!oldest || prices[k][0][0] < prices[oldest][0][0]) oldest = k;
        size -= JSON.stringify(prices[oldest].shift()).length + 1;
        if (!prices[oldest].length) { delete prices[oldest]; size -= JSON.stringify(oldest).length + 3; }
    }
}

async function getAuctionList() {
    let data = rpgenius.getDataCache('Auction', null);
    if (!data) {
        await rpgenius.loadRpgeniusDataEntry('Auction');
        data = rpgenius.getDataCache('Auction', null);
    }
    if (!data || !Array.isArray(data.items)) data = { items: [] };
    return data.items;
}

async function saveAuctionList(items) {
    await rpgenius.saveRpgeniusDataEntry('Auction', { items });
}

function generateAuctionId() {
    return 'auc_' + Date.now().toString(36) + '_' + crypto.randomBytes(4).toString('hex');
}

function getCurrencyLabel(currency) {
    return currency == 'gold' ? '🪙 골드' : '💠 가넷';
}

// 아바타 미리보기: 대표 캐릭터(primary_card[0])에 스킨을 입힌 카드 이미지
function getAvatarPreviewImageUrl(name) {
    const key = String(name || '').trim();
    if (!key) return null;
    const fashions = rpgenius.getFashionData().filter(fashion => fashion && rpgenius.avatarKey(fashion) == key && Array.isArray(fashion.primary_card) && fashion.primary_card.length > 0);
    if (fashions.length == 0) return null;
    const fashion = fashions.find(entry => entry.type !== '전직') || fashions[0];
    const isJob = fashion.type === '전직';
    return getCardImageUrl({ id: Number(fashion.primary_card[0]), star: Number(fashion.requireStar || 0), type: isJob ? '전직' : '일반', skin: key }, { prestige: false, jobPrestige: false });
}

// 아바타 표시 에셋: itemImage/아바타/<이름> 아바타.png + 등급별 장비 프레임 (일반=일반, 프레스티지=레전더리, 한정=초월).
// 프레스티지('고급 X')는 원본 이름의 아이콘을 공유한다. 아이콘이 없으면 카드 합성 미리보기(imageUrl)로 폴백.
function getAvatarDisplayAssets(name) {
    const key = String(name || '').trim();
    const grade = rpgenius.getAvatarGradeByName(key) || '일반';
    const frameRarity = grade == '한정' ? '초월' : grade === '유니크' ? '유니크' : (grade == '프레스티지' ? '레전더리' : '일반');
    const frameUrl = getAuctionFrameUrl('equipment', frameRarity);
    let iconUrl = getItemImageUrl('아바타', grade === '유니크' ? '1차 유니크 아바타.png' : (key.startsWith('2026X-MAS ') ? '2026X-MAS' : key) + ' 아바타.png');
    if (!iconUrl && key.startsWith('고급 ')) iconUrl = getItemImageUrl('아바타', key.slice(3) + ' 아바타.png');
    return { iconUrl, frameUrl, imageUrl: iconUrl && grade !== '유니크' ? null : getAvatarPreviewImageUrl(key), grade };
}

function buildAvatarAuctionStatLines(payload) {
    const key = String(payload && payload.name || '').trim();
    const fashion = rpgenius.getFashionData().find(entry => entry && rpgenius.avatarKey(entry) == key);
    const lines = fashion ? buildAvatarStatLines(fashion) : [];
    if (lines.length > 0) lines.push('메인카드 장착 시 스탯 적용');
    const grade = payload && payload.grade || rpgenius.getAvatarGradeByName(key);
    if (grade == '한정') lines.push('한정판: 구매 후에는 다시 거래할 수 없습니다.');
    if (grade == '유니크') lines.push('유니크: 남은 거래 ' + Math.max(0, 3 - Number(payload.trades || 0)) + '회 · ' + require('./unique_avatar').option(payload.option).label);
    return lines;
}

function describeAuctionPayload(entry) {
    if (entry.kind == 'avatar') {
        const grade = (entry.payload && entry.payload.grade) || rpgenius.getAvatarGradeByName(entry.payload && entry.payload.name) || '일반';
        return {
            name: (entry.payload && entry.payload.name) || '알 수 없는 아바타',
            sub: '아바타 · ' + grade,
            rarity: grade
        };
    }
    if (entry.kind == 'card') {
        const characterCards = readJson(CHARACTER_CARDS_PATH, []);
        const data = characterCards[entry.payload && entry.payload.id];
        const name = data ? data.name : '알 수 없는 카드';
        return {
            name,
            sub: rpgenius.formatUserCard(entry.payload || {}),
            star: Number(entry.payload && entry.payload.star || 0)
        };
    }
    if (entry.kind == 'equipment') {
        const data = getEquipmentData(entry.payload && entry.payload.type, entry.payload && entry.payload.id);
        const level = Number(entry.payload && entry.payload.level || 0);
        return {
            name: data ? rpgenius.getEquipmentDisplayName(data, entry.payload) : '알 수 없는 장비',
            sub: data ? (data.rarity + ' · ' + ({ weapon: '무기', hat: '모자', armor: '갑옷', pants: '하의', shoes: '신발', accessory: '장신구', support: '보조', artifact: '아티팩트' }[entry.payload.type] || entry.payload.type)) : '',
            rarity: data ? data.rarity : '',
            equipType: entry.payload && entry.payload.type,
            level
        };
    }
    if (entry.kind == 'item') {
        const items = rpgenius.getDataCache('Item', []);
        const data = items[entry.payload && entry.payload.id];
        return {
            name: data ? data.name : '알 수 없는 아이템',
            sub: data ? data.type : '',
            itemType: data ? data.type : ''
        };
    }
    if (entry.kind == 'pet') {
        const data = rpgenius.getPetData(entry.payload && entry.payload.id);
        return {
            name: data ? data.name : '알 수 없는 펫',
            sub: data ? (data.rarity + ' · 펫') : '펫',
            rarity: data ? data.rarity : ''
        };
    }
    return { name: '알 수 없음', sub: '' };
}

function serializeAuctionEntry(entry, currentUserName, equipmentContext) {
    const desc = describeAuctionPayload(entry);
    let imageUrl = null;
    let frameUrl = null;
    let iconUrl = null;
    let statLines = null;
    let potentialDisplay = null;
    let soul = null;
    let equipmentDetail = null;
    let orbDetail = null;
    if (entry.kind == 'card') {
        imageUrl = getCardIconUrl(entry.payload || {}, { prestige: false });
    } else if (entry.kind == 'equipment') {
        const data = getEquipmentData(entry.payload && entry.payload.type, entry.payload && entry.payload.id);
        const type = entry.payload && entry.payload.type;
        const typeLabels = { weapon: '무기', hat: '모자', armor: '갑옷', pants: '하의', shoes: '신발', accessory: '장신구', support: '보조', artifact: '아티팩트' };
        const level = Number(entry.payload && entry.payload.level || 0);
        frameUrl = getAuctionFrameUrl('equipment', data && data.rarity);
        iconUrl = getEquipmentIconUrl(data);
        let orbLines = [];
        if (data) {
            const text = rpgenius.formatCurrentEquipmentStatLines(data, level, entry.payload && entry.payload.rolled, { soul: entry.payload && entry.payload.soul, transcendStage: entry.payload && entry.payload.transcendStage });
            statLines = String(text || '').split('\n').filter(line => line && line.trim()).map(line => line.replace(/^-\s*/, ''));
            orbLines = rpgenius.formatOrbLines(entry.payload && entry.payload.orb).map(line => line.replace(/^-\s*/, ''));
            orbLines.forEach(line => statLines.push(line));
        }
        const potential = entry.payload && entry.payload.potential;
        if (potential) {
            potentialDisplay = {
                tierKey: rpgenius.getPotentialRarityKey(potential.rarity),
                tierLabel: rpgenius.getPotentialRarityLabel(potential.rarity),
                entries: rpgenius.formatPotentialOptionEntries(potential)
            };
        }
        const soulPayload = entry.payload && entry.payload.soul;
        if (soulPayload && !rpgenius.isSoulExpired(soulPayload)) {
            soul = { name: soulPayload.name || '', expiredAt: Number(soulPayload.expired_at || 0) };
        }
        const tradeLimit = rpgenius.getEquipmentTradeLimitInfo(entry.payload || {});
        if (tradeLimit) {
            statLines = statLines || [];
            statLines.push('남은 거래 가능 횟수: ' + comma(tradeLimit.remaining) + '/' + comma(tradeLimit.max));
        }
        if (data) {
            let passive = null;
            if (typeof data.passive_id !== 'undefined') {
                const passiveData = rpgenius.getEquipmentPassives()[Number(data.passive_id)];
                if (passiveData) passive = {
                    name: passiveData.name,
                    desc: formatPassiveDesc(passiveData),
                    cooltime: passiveData.cooltime || null
                };
            }
            let setInfo = null;
            if (data.set && equipmentContext) {
                const setName = String(data.set);
                if (!equipmentContext.setCache[setName]) {
                    const owned = (equipmentContext.entries || []).find(item => item.setName === setName);
                    equipmentContext.setCache[setName] = owned && owned.setInfo || buildEquipmentSetOverview(setName, equipmentContext.entries || []);
                }
                setInfo = equipmentContext.setCache[setName];
            }
            equipmentDetail = {
                type,
                typeLabel: typeLabels[type] || type,
                id: Number(entry.payload && entry.payload.id),
                name: rpgenius.getEquipmentDisplayName(data, entry.payload || {}),
                rarity: rpgenius.getEquipmentRarityLabel(data, entry.payload || {}),
                level,
                equipped: false,
                baseRarity: data.rarity,
                artifact: type === 'artifact' && equipmentContext && equipmentContext.user ? rpgenius.getArtifactView(equipmentContext.user, entry.payload) : null,
                statLines: statLines || [],
                description: data.desc || '',
                passive,
                potentialDisplay,
                soul,
                orb: entry.payload && entry.payload.orb || null,
                orbLines,
                iconUrl,
                frameUrl,
                setInfo
            };
        }
    } else if (entry.kind == 'item') {
        const item = rpgenius.getDataCache('Item', [])[entry.payload && entry.payload.id];
        const assets = getItemDisplayAssets(item);
        frameUrl = assets.frameUrl;
        iconUrl = assets.iconUrl;
        if (item && item.use == '보주') {
            const orb = rpgenius.getOrbData().find(data => data && data.name == item.name);
            if (orb) {
                const partLabels = { weapon: '무기', hat: '모자', armor: '갑옷', pants: '하의', shoes: '신발', accessory: '장신구', support: '보조장비' };
                orbDetail = {
                    partLabels: (orb.parts || []).map(part => partLabels[part] || part),
                    effectLines: dexStatLines(rpgenius.formatOrbLines(orb).slice(1).join('\n'))
                };
            }
        }
    } else if (entry.kind == 'pet') {
        const data = rpgenius.getPetData(entry.payload && entry.payload.id);
        frameUrl = getAuctionFrameUrl('equipment', data && data.rarity);
        iconUrl = getPetIconUrl(data);
        if (data) statLines = buildPetTradeDisplay(data, entry.payload || {});
    } else if (entry.kind == 'avatar') {
        const assets = getAvatarDisplayAssets(entry.payload && entry.payload.name);
        iconUrl = assets.iconUrl;
        frameUrl = assets.frameUrl;
        imageUrl = assets.imageUrl;
        statLines = buildAvatarAuctionStatLines(entry.payload);
    }
    const count = Number(entry.count || 1);
    const unitPrice = Number(entry.price || 0);
    const ticketCost = entry.kind == 'card' ? rpgenius.getCardTicketCost(entry.payload || {}) : 0;
    return {
        id: entry.id,
        sellerName: entry.sellerName,
        kind: entry.kind,
        count,
        currency: entry.currency,
        price: unitPrice,
        unitPrice,
        totalPrice: unitPrice * count,
        ticketCost,
        createdAt: Number(entry.createdAt || 0),
        mine: entry.sellerName == currentUserName,
        display: {
            name: desc.name,
            sub: desc.sub,
            rarity: desc.rarity || null,
            equipType: desc.equipType || null,
            star: typeof desc.star == 'number' ? desc.star : null,
            level: typeof desc.level == 'number' ? desc.level : null,
            imageUrl,
            frameUrl,
            iconUrl,
            statLines,
            potentialDisplay,
            soul,
            equipmentDetail,
            orbDetail,
            ...marketEntryIdentity(entry)
        }
    };
}

function buildSellableAssets(user) {
    const cards = (user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card : [])
        .map((card, index) => {
            const serialized = serializeCard(card, user);
            return serialized ? Object.assign({ index }, serialized) : null;
        })
        .filter(Boolean);
    const equipment = (user.inventory && Array.isArray(user.inventory.equipment) ? user.inventory.equipment : [])
        .map((eq, index) => {
            const data = getEquipmentData(eq.type, eq.id);
            if (!data || data.no_trade === true) return null;
            if (rpgenius.getEquipmentTradeBlockReason(eq, user.name)) return null;
            const level = Number(eq.level || 0);
            const statText = rpgenius.formatCurrentEquipmentStatLines(data, level, eq.rolled, { soul: eq.soul, transcendStage: eq.transcendStage });
            const statLines = String(statText || '').split('\n').filter(line => line && line.trim()).map(line => line.replace(/^-\s*/, ''));
            rpgenius.formatOrbLines(eq.orb).forEach(line => statLines.push(line.replace(/^-\s*/, '')));
            const potentialDisplay = eq.potential ? {
                tierKey: rpgenius.getPotentialRarityKey(eq.potential.rarity),
                tierLabel: rpgenius.getPotentialRarityLabel(eq.potential.rarity),
                entries: rpgenius.formatPotentialOptionEntries(eq.potential)
            } : null;
            const soulActive = eq.soul && !rpgenius.isSoulExpired(eq.soul) ? eq.soul : null;
            return {
                index,
                type: eq.type,
                typeLabel: { weapon: '무기', hat: '모자', armor: '갑옷', pants: '하의', shoes: '신발', accessory: '장신구', support: '보조', artifact: '아티팩트' }[eq.type] || eq.type,
                id: Number(eq.id),
                name: rpgenius.getEquipmentDisplayName(data, eq),
                rarity: data.rarity,
                level,
                boundOwner: rpgenius.isEquipmentBindingEnabled() ? (eq.boundOwner || null) : null,
                tradeCount: Number(eq.tradeCount || 0),
                statLines,
                artifact: eq.type === 'artifact' ? rpgenius.getArtifactView(user, eq) : null,
                potentialDisplay,
                soul: soulActive ? { name: soulActive.name || '', expiredAt: Number(soulActive.expired_at || 0) } : null,
                iconUrl: getEquipmentIconUrl(data),
                frameUrl: getAuctionFrameUrl('equipment', data.rarity)
            };
        })
        .filter(Boolean);
    const equipmentContext = { user, entries: buildInventoryEquipment(user), setCache: {} };
    equipment.forEach(entry => { entry.detail = serializeAuctionEntry({ kind: 'equipment', payload: user.inventory.equipment[entry.index] }, user.name, equipmentContext).display.equipmentDetail; });
    const items = buildInventoryItems(user).filter(item => !item.noTrade);
    const pets = (user.inventory && Array.isArray(user.inventory.pet) ? user.inventory.pet : [])
        .map((pet, index) => {
            if (!rpgenius.isPetTradable(pet)) return null;
            const data = rpgenius.getPetData(pet.id);
            if (!data) return null;
            return {
                index,
                id: Number(pet.id),
                name: data.name,
                rarity: data.rarity,
                level: Number(pet.level || 0),
                tradeCount: Number(pet.tradeCount || 0),
                statLines: buildPetTradeDisplay(data, pet),
                iconUrl: getPetIconUrl(data),
                frameUrl: getAuctionFrameUrl('equipment', data.rarity)
            };
        })
        .filter(Boolean);
    const avatars = rpgenius.getUserAvatars(user)
        .filter(entry => entry && !rpgenius.getAvatarTradeBlockReason(user, rpgenius.avatarKey(entry), entry.id))
        .map(entry => Object.assign({
            id: entry.id,
            name: rpgenius.avatarKey(entry),
            trades: Number(entry.trades || 0)
        }, getAvatarDisplayAssets(rpgenius.avatarKey(entry))));
    return { cards, equipment, items, pets, avatars };
}

async function registerAuction(sellerName, body) {
    const kind = String(body.kind || '');
    const currency = String(body.currency || '');
    const price = Math.floor(Number(body.price || 0));
    if (!['card', 'equipment', 'item', 'pet', 'avatar'].includes(kind)) return { error: '알 수 없는 종류입니다.' };
    if (!['gold', 'garnet'].includes(currency)) return { error: '가격 화폐는 골드 또는 가넷이어야 합니다.' };
    if (!Number.isInteger(price) || price < 1 || price > AUCTION_MAX_PRICE) return { error: '가격은 1 이상의 정수여야 합니다.' };

    const user = await rpgenius.getRPGUserByName(sellerName);
    if (!user) return { error: '유저를 찾을 수 없습니다.' };
    ensureInventoryShape(user);
    const list = await getAuctionList();

    let payload, count = 1;
    if (kind == 'card') {
        const index = Number(body.index);
        if (!Number.isInteger(index) || index < 0) return { error: '카드를 선택해주세요.' };
        const cards = (user.inventory && user.inventory.card) || [];
        if (!cards[index]) return { error: '존재하지 않는 카드입니다.' };
        const card = cards[index];
        // 아바타(스킨)는 계정 해금 자산이라 카드에 실려 이동하지 않는다
        payload = { id: Number(card.id), star: Number(card.star || 0), type: card.type || '일반', skin: '' };
        cards.splice(index, 1);
    } else if (kind == 'equipment') {
        const index = Number(body.index);
        if (!Number.isInteger(index) || index < 0) return { error: '장비를 선택해주세요.' };
        const equips = (user.inventory && user.inventory.equipment) || [];
        if (!equips[index]) return { error: '존재하지 않는 장비입니다.' };
        const eq = equips[index];
        const data = getEquipmentData(eq.type, eq.id);
        if (data && data.no_trade === true) return { error: '거래 불가 장비는 판매 등록할 수 없습니다.' };
        const tradeBlockReason = rpgenius.getEquipmentTradeBlockReason(eq, sellerName);
        if (tradeBlockReason) return { error: tradeBlockReason };
        payload = rpgenius.cloneEquipmentInstance(eq, eq.type);
        equips.splice(index, 1);
    } else if (kind == 'item') {
        const itemId = Number(body.itemId);
        count = Math.floor(Number(body.count || 1));
        if (!Number.isInteger(itemId) || itemId < 0) return { error: '아이템을 선택해주세요.' };
        if (!Number.isInteger(count) || count < 1) return { error: '갯수는 1 이상의 정수여야 합니다.' };
        const itemData = rpgenius.getDataCache('Item', [])[itemId];
        if (itemData && itemData.no_trade === true) return { error: '거래 불가 아이템은 판매 등록할 수 없습니다.' };
        const have = rpgenius.getInventoryItemCount(user, itemId);
        if (have < count) return { error: '보유 수량이 부족합니다. (보유 ' + have + ')' };
        const tradable = rpgenius.getTradableItemCount(user, itemId);
        if (tradable < count) return { error: '귀속 아이템은 판매 등록할 수 없습니다. (거래 가능 ' + tradable + '개)' };
        if (!rpgenius.removeInventoryItem(user, itemId, count)) return { error: '아이템 차감에 실패했습니다.' };
        payload = { id: itemId };
    } else if (kind == 'pet') {
        const index = Number(body.index);
        if (!Number.isInteger(index) || index < 0) return { error: '펫을 선택해주세요.' };
        const pets = (user.inventory && user.inventory.pet) || [];
        if (!pets[index]) return { error: '존재하지 않는 펫입니다.' };
        const pet = pets[index];
        if (!rpgenius.getPetData(pet.id)) return { error: '잘못된 펫 데이터입니다.' };
        if (!rpgenius.isPetTradable(pet)) return { error: '거래 가능 횟수가 0인 펫은 판매 등록할 수 없습니다.' };
        payload = rpgenius.clonePetInstance(pet);
        delete payload.shortcuts;
        pets.splice(index, 1);
    } else if (kind == 'avatar') {
        const avatarName = String(body.name || '').trim();
        if (!avatarName) return { error: '아바타를 선택해주세요.' };
        const blockReason = rpgenius.getAvatarTradeBlockReason(user, avatarName, body.avatarId);
        if (blockReason) return { error: blockReason };
        const removed = rpgenius.removeUserAvatar(user, avatarName, body.avatarId);
        if (!removed) return { error: '보유하지 않은 아바타입니다.' };
        payload = { ...removed, name: avatarName, grade: rpgenius.getAvatarGradeByName(avatarName) };
    }

    const entry = {
        id: generateAuctionId(),
        sellerId: user.id,
        sellerName: user.name,
        kind,
        payload,
        count,
        currency,
        price,
        createdAt: Date.now()
    };
    list.push(entry);
    await saveAuctionList(list);
    await user.save();
    return { id: entry.id, notice: buildAuctionRegisterNotice('팝니다', entry) };
}

function ensureInventoryShape(user) {
    if (!user.inventory) user.inventory = { card: [], item: [], equipment: [], pet: [] };
    if (!Array.isArray(user.inventory.card)) user.inventory.card = [];
    if (!Array.isArray(user.inventory.item)) user.inventory.item = [];
    if (!Array.isArray(user.inventory.equipment)) user.inventory.equipment = [];
    if (!Array.isArray(user.inventory.pet)) user.inventory.pet = [];
}

function buildPetTradeDisplay(petData, pet) {
    const statText = rpgenius.formatEquipmentBaseStatLines(petData, Number(pet && pet.level || 0));
    const statLines = String(statText || '').split('\n').filter(line => line && line.trim()).map(line => line.replace(/^-\s*/, ''));
    (rpgenius.formatPetSpecialLines(rpgenius.normalizePetSpecial(petData)) || []).forEach(l => statLines.push(l.replace(/^-\s*/, '')));
    if (petData && petData.set) statLines.push('세트: ' + petData.set);
    if (pet && typeof pet.tradeCount != 'undefined') statLines.push('남은 거래 가능 횟수: ' + comma(Number(pet.tradeCount || 0)));
    return statLines;
}

async function buyAuction(buyerName, auctionId, buyCountArg) {
    if (!auctionId) return { error: '경매 ID가 비어있습니다.' };
    const list = await getAuctionList();
    const entry = list.find(item => item.id == auctionId);
    if (!entry) return { error: '존재하지 않거나 이미 판매된 경매입니다.' };
    if (entry.sellerName == buyerName) return { error: '본인의 경매는 구매할 수 없습니다.' };

    const buyer = await rpgenius.getRPGUserByName(buyerName);
    if (!buyer) return { error: '유저를 찾을 수 없습니다.' };
    const listingOwner = await rpgenius.getRPGUserByName(entry.sellerName);
    if (listingOwner && (listingOwner.accountId || listingOwner.id) === (buyer.accountId || buyer.id)) return { error: '같은 계정의 경매는 구매할 수 없습니다.' };

    const unitPrice = Number(entry.price || 0);
    const currency = entry.currency;
    const stock = Number(entry.count || 1);
    let buyCount = 1;
    if (entry.kind == 'item') {
        buyCount = Math.floor(Number(buyCountArg || 1));
        if (!Number.isInteger(buyCount) || buyCount < 1) return { error: '구매 갯수는 1 이상의 정수여야 합니다.' };
        if (buyCount > stock) return { error: '남은 재고보다 많이 구매할 수 없습니다. (남은 수량 ' + stock + ')' };
    }
    const totalPrice = unitPrice * buyCount;
    if (Number(buyer[currency] || 0) < totalPrice) return { error: getCurrencyLabel(currency) + '이(가) 부족합니다.' };

    ensureInventoryShape(buyer);

    let ticketId = -1;
    let ticketCost = 0;
    if (entry.kind == 'card') {
        ticketCost = rpgenius.getCardTicketCost(entry.payload || {});
        if (ticketCost > 0) {
            ticketId = rpgenius.getTradeTicketItemId();
            if (ticketId == -1) return { error: '거래권 아이템을 찾을 수 없습니다.' };
            const have = rpgenius.getInventoryItemCount(buyer, ticketId);
            if (have < ticketCost) return { error: '거래권이 부족합니다. (필요 ' + ticketCost + '장 / 보유 ' + have + '장)' };
        }
    }
    if (entry.kind == 'equipment') {
        const tradeBlockReason = rpgenius.getEquipmentTradeBlockReason(entry.payload, entry.sellerName);
        if (tradeBlockReason) return { error: tradeBlockReason };
    }

    if (entry.kind == 'card') {
        if (rpgenius.getRemainingCardInventorySpace(buyer) < 1) return { error: '카드 인벤토리에 빈 칸이 없습니다.' };
        buyer.inventory.card.push({
            id: Number(entry.payload.id),
            star: Number(entry.payload.star || 0),
            type: entry.payload.type || '일반',
            skin: ''
        });
        if (ticketCost > 0 && ticketId != -1) {
            if (!rpgenius.removeInventoryItem(buyer, ticketId, ticketCost)) return { error: '거래권 차감에 실패했습니다.' };
        }
    } else if (entry.kind == 'equipment') {
        const eqEntry = rpgenius.markEquipmentTraded(rpgenius.cloneEquipmentInstance(entry.payload, entry.payload.type));
        buyer.inventory.equipment.push(eqEntry);
    } else if (entry.kind == 'item') {
        rpgenius.grantItemReward(buyer, Number(entry.payload.id), buyCount);
    } else if (entry.kind == 'pet') {
        const petEntry = rpgenius.markPetTraded(rpgenius.clonePetInstance(entry.payload));
        buyer.inventory.pet.push(petEntry);
    } else if (entry.kind == 'avatar') {
        const avatarName = String(entry.payload && entry.payload.name || '');
        rpgenius.unlockAvatar(buyer, avatarName, Number(entry.payload.trades || 0) + 1, entry.payload);
    } else {
        return { error: '알 수 없는 종류입니다.' };
    }

    buyer[currency] = Number(buyer[currency] || 0) - totalPrice;

    const seller = await rpgenius.getRPGUserByName(entry.sellerName);
    const fee = Math.floor(totalPrice * getAuctionFeeRate(seller));
    const payout = totalPrice - fee;
    if (seller) {
        seller[currency] = Number(seller[currency] || 0) + payout;
        await seller.save();
    }

    const indexNow = list.findIndex(item => item.id == auctionId);
    if (indexNow == -1) {
        if (seller) {
            seller[currency] = Number(seller[currency] || 0) - payout;
            await seller.save();
        }
        return { error: '이미 판매되었거나 취소된 경매입니다.' };
    }
    if (entry.kind == 'item' && buyCount < stock) {
        list[indexNow].count = stock - buyCount;
    } else {
        list.splice(indexNow, 1);
    }
    await saveAuctionList(list);
    await buyer.save();

    const payloadMeta = buildTradeLogPayload(entry);
    const notice = buildAuctionTradeNotice('팝니다', entry, buyerName, buyCount);
    await appendTradeLog({
        tradeType: '경매장',
        buyer: buyerName,
        seller: entry.sellerName,
        kind: entry.kind,
        kindLabel: payloadMeta.kindLabel,
        itemName: payloadMeta.name,
        rarity: payloadMeta.rarity || null,
        payload: payloadMeta.payload,
        count: buyCount,
        unitPrice: unitPrice,
        totalPrice: totalPrice,
        fee: fee,
        currency: currency
    });
    return { notice };
}

async function cancelAuction(userName, auctionId) {
    if (!auctionId) return { error: '경매 ID가 비어있습니다.' };
    const list = await getAuctionList();
    const index = list.findIndex(item => item.id == auctionId);
    if (index == -1) return { error: '존재하지 않는 경매입니다.' };
    const entry = list[index];
    if (entry.sellerName != userName) return { error: '본인의 경매만 취소할 수 있습니다.' };

    const user = await rpgenius.getRPGUserByName(userName);
    if (!user) return { error: '유저를 찾을 수 없습니다.' };
    ensureInventoryShape(user);

    if (entry.kind == 'card') {
        if (rpgenius.getRemainingCardInventorySpace(user) < 1) return { error: '카드 인벤토리에 빈 칸이 없습니다.' };
        user.inventory.card.push({
            id: Number(entry.payload.id),
            star: Number(entry.payload.star || 0),
            type: entry.payload.type || '일반',
            skin: entry.payload.skin || ''
        });
    } else if (entry.kind == 'equipment') {
        const eqEntry = rpgenius.cloneEquipmentInstance(entry.payload, entry.payload.type);
        user.inventory.equipment.push(eqEntry);
    } else if (entry.kind == 'item') {
        rpgenius.addInventoryItem(user, Number(entry.payload.id), Number(entry.count || 1));
    } else if (entry.kind == 'pet') {
        user.inventory.pet.push(rpgenius.clonePetInstance(entry.payload));
    } else if (entry.kind == 'avatar') {
        rpgenius.unlockAvatar(user, entry.payload && entry.payload.name, Number(entry.payload && entry.payload.trades || 0), entry.payload);
    }

    list.splice(index, 1);
    await saveAuctionList(list);
    await user.save();
    return {};
}

// ===== 삽니다 (구매 등록) 헬퍼 =====


async function getBuyOrderList() {
    let data = rpgenius.getDataCache('BuyOrder', null);
    if (!data) {
        await rpgenius.loadRpgeniusDataEntry('BuyOrder');
        data = rpgenius.getDataCache('BuyOrder', null);
    }
    if (!data || !Array.isArray(data.items)) data = { items: [] };
    return data.items;
}

async function saveBuyOrderList(items) {
    await rpgenius.saveRpgeniusDataEntry('BuyOrder', { items });
}

function generateBuyOrderId() {
    return 'buy_' + Date.now().toString(36) + '_' + crypto.randomBytes(4).toString('hex');
}

function describeBuyOrderPayload(entry) {
    if (entry.kind == 'avatar') {
        const grade = (entry.payload && entry.payload.grade) || rpgenius.getAvatarGradeByName(entry.payload && entry.payload.name) || '일반';
        return { name: (entry.payload && entry.payload.name) || '알 수 없는 아바타', sub: '아바타 · ' + grade, rarity: grade };
    }
    if (entry.kind == 'card') {
        const characterCards = readJson(CHARACTER_CARDS_PATH, []);
        const data = characterCards[entry.payload && entry.payload.id];
        const name = data ? data.name : '알 수 없는 카드';
        const star = Number(entry.payload && entry.payload.star || 0);
        const type = entry.payload && entry.payload.type ? String(entry.payload.type) : '';
        const subParts = [(star + 1) + '성'];
        if (type) subParts.push('타입: ' + type);
        return { name, sub: subParts.join(' · '), star };
    }
    if (entry.kind == 'equipment') {
        const data = getEquipmentData(entry.payload && entry.payload.type, entry.payload && entry.payload.id);
        const typeLabel = { weapon: '무기', hat: '모자', armor: '갑옷', pants: '하의', shoes: '신발', accessory: '장신구', support: '보조', artifact: '아티팩트' }[entry.payload && entry.payload.type] || (entry.payload && entry.payload.type) || '';
        const subParts = [];
        if (data) subParts.push(data.rarity);
        if (typeLabel) subParts.push(typeLabel);
        const hasLevel = entry.payload && typeof entry.payload.level == 'number';
        if (hasLevel) subParts.push('강화 +' + Number(entry.payload.level));
        else subParts.push('강화 무관');
        return {
            name: data ? data.name : '알 수 없는 장비',
            sub: subParts.join(' · '),
            rarity: data ? data.rarity : '',
            equipType: entry.payload && entry.payload.type,
            level: hasLevel ? Number(entry.payload.level) : null
        };
    }
    if (entry.kind == 'item') {
        const items = rpgenius.getDataCache('Item', []);
        const data = items[entry.payload && entry.payload.id];
        return {
            name: data ? data.name : '알 수 없는 아이템',
            sub: data ? data.type : '',
            itemType: data ? data.type : ''
        };
    }
    if (entry.kind == 'pet') {
        const data = rpgenius.getPetData(entry.payload && entry.payload.id);
        return {
            name: data ? data.name : '알 수 없는 펫',
            sub: data ? (data.rarity + ' · 펫') : '펫',
            rarity: data ? data.rarity : ''
        };
    }
    return { name: '알 수 없음', sub: '' };
}

function serializeBuyOrderEntry(entry, currentUserName) {
    const desc = describeBuyOrderPayload(entry);
    let imageUrl = null;
    let frameUrl = null;
    let iconUrl = null;
    let statLines = null;
    if (entry.kind == 'card') {
        imageUrl = getCardIconUrl(entry.payload || {}, { prestige: false });
    } else if (entry.kind == 'equipment') {
        const data = getEquipmentData(entry.payload && entry.payload.type, entry.payload && entry.payload.id);
        frameUrl = getAuctionFrameUrl('equipment', data && data.rarity);
        iconUrl = getEquipmentIconUrl(data);
        if (data && entry.payload && typeof entry.payload.level == 'number') {
            const text = rpgenius.formatCurrentEquipmentStatLines(data, Number(entry.payload.level), entry.payload.rolled, { transcendStage: entry.payload.transcendStage });
            statLines = String(text || '').split('\n').filter(line => line && line.trim()).map(line => line.replace(/^-\s*/, ''));
            if (entry.payload.potential) rpgenius.formatPotentialLines(entry.payload.potential).forEach(line => statLines.push(line.replace(/^-\s*/, '')));
        }
    } else if (entry.kind == 'item') {
        const item = rpgenius.getDataCache('Item', [])[entry.payload && entry.payload.id];
        const assets = getItemDisplayAssets(item);
        frameUrl = assets.frameUrl;
        iconUrl = assets.iconUrl;
    } else if (entry.kind == 'pet') {
        const data = rpgenius.getPetData(entry.payload && entry.payload.id);
        frameUrl = getAuctionFrameUrl('equipment', data && data.rarity);
        iconUrl = getPetIconUrl(data);
    } else if (entry.kind == 'avatar') {
        const assets = getAvatarDisplayAssets(entry.payload && entry.payload.name);
        iconUrl = assets.iconUrl;
        frameUrl = assets.frameUrl;
        imageUrl = assets.imageUrl;
        statLines = buildAvatarAuctionStatLines(entry.payload);
    }
    const count = Number(entry.count || 1);
    const unitPrice = Number(entry.price || 0);
    const ticketCost = entry.kind == 'card' ? rpgenius.getCardTicketCost(entry.payload || {}) : 0;
    return {
        id: entry.id,
        buyerName: entry.buyerName,
        kind: entry.kind,
        count,
        currency: entry.currency,
        price: unitPrice,
        unitPrice,
        totalPrice: unitPrice * count,
        ticketCost,
        ticketTotal: ticketCost * count,
        createdAt: Number(entry.createdAt || 0),
        mine: entry.buyerName == currentUserName,
        payload: entry.payload,
        display: {
            name: desc.name,
            sub: desc.sub,
            rarity: desc.rarity || null,
            equipType: desc.equipType || null,
            star: typeof desc.star == 'number' ? desc.star : null,
            level: typeof desc.level == 'number' ? desc.level : null,
            imageUrl,
            frameUrl,
            iconUrl,
            statLines,
            ...marketEntryIdentity(entry)
        }
    };
}

// 팝니다, 삽니다 화면이 같은 품목을 묶고 카드를 다른 화면과 같은 표기로 보여 주는 데 쓰는 값.
function marketEntryIdentity(entry) {
    const payload = entry.payload || {};
    if (entry.kind == 'card') return { cardId: Number(payload.id), cardType: payload.type ? String(payload.type) : null, skin: payload.skin ? String(payload.skin) : null, formatted: rpgenius.formatUserCard({ ...payload, type: payload.type || '일반' }) };
    if (entry.kind == 'equipment') return { equipId: Number(payload.id) };
    if (entry.kind == 'item') { const data = rpgenius.getDataCache('Item', [])[payload.id]; return { itemId: Number(payload.id), itemType: data ? data.type : null }; }
    if (entry.kind == 'pet') return { petId: Number(payload.id) };
    return {};
}

async function registerBuyOrder(buyerName, body) {
    const kind = String(body.kind || '');
    const currency = String(body.currency || '');
    const price = Math.floor(Number(body.price || 0));
    const count = Math.floor(Number(body.count || 1));
    if (!['card', 'equipment', 'item', 'pet', 'avatar'].includes(kind)) return { error: '알 수 없는 종류입니다.' };
    if (kind == 'avatar' && count != 1) return { error: '아바타는 1개만 구매 등록할 수 있습니다.' };
    if (!['gold', 'garnet'].includes(currency)) return { error: '가격 화폐는 골드 또는 가넷이어야 합니다.' };
    if (!Number.isInteger(price) || price < 1 || price > AUCTION_MAX_PRICE) return { error: '가격은 1 이상의 정수여야 합니다.' };
    if (!Number.isInteger(count) || count < 1) return { error: '갯수는 1 이상의 정수여야 합니다.' };

    const buyer = await rpgenius.getRPGUserByName(buyerName);
    if (!buyer) return { error: '유저를 찾을 수 없습니다.' };
    const list = await getBuyOrderList();

    let payload;
    let ticketCostPer = 0;
    if (kind == 'card') {
        const characterCards = readJson(CHARACTER_CARDS_PATH, []);
        const cardId = Number(body.cardId);
        const star = Math.floor(Number(body.star));
        if (!Number.isInteger(cardId) || cardId < 0 || !characterCards[cardId]) return { error: '존재하지 않는 캐릭터 카드입니다.' };
        if (!Number.isInteger(star) || star < 0 || star > 11) return { error: '성급이 올바르지 않습니다.' };
        const type = body.type ? String(body.type).trim() : '';
        payload = { id: cardId, star };
        if (type) payload.type = type;
        ticketCostPer = rpgenius.getCardTicketCost({ star });
    } else if (kind == 'equipment') {
        const equipType = String(body.equipType || '');
        if (!['weapon', 'hat', 'armor', 'pants', 'shoes', 'accessory', 'support', 'artifact'].includes(equipType)) return { error: '장비 종류가 올바르지 않습니다.' };
        const eqId = Number(body.equipId);
        const data = getEquipmentData(equipType, eqId);
        if (!data) return { error: '존재하지 않는 장비입니다.' };
        if (data.no_trade === true || data.rarity === '초월') return { error: '거래 불가 장비는 구매 등록할 수 없습니다.' };
        payload = { type: equipType, id: eqId };
        if (body.level !== undefined && body.level !== null && body.level !== '') {
            const level = Math.floor(Number(body.level));
            if (!Number.isInteger(level) || level < 0) return { error: '강화 레벨이 올바르지 않습니다.' };
            payload.level = level;
        }
    } else if (kind == 'item') {
        const itemId = Number(body.itemId);
        if (!Number.isInteger(itemId) || itemId < 0) return { error: '아이템을 선택해주세요.' };
        const itemData = rpgenius.getDataCache('Item', [])[itemId];
        if (!itemData) return { error: '존재하지 않는 아이템입니다.' };
        if (itemData.no_trade === true) return { error: '거래 불가 아이템은 구매 등록할 수 없습니다.' };
        payload = { id: itemId };
    } else if (kind == 'pet') {
        const petId = Number(body.petId);
        if (!Number.isInteger(petId) || petId < 0 || !rpgenius.getPetData(petId)) return { error: '존재하지 않는 펫입니다.' };
        payload = { id: petId };
    } else if (kind == 'avatar') {
        const avatarName = String(body.name || '').trim();
        const grade = rpgenius.getAvatarGradeByName(avatarName);
        if (!grade) return { error: '존재하지 않는 아바타입니다.' };
        if (grade == '프레스티지') return { error: '프레스티지 아바타는 거래할 수 없습니다.' };
        payload = { name: avatarName, grade };
    }

    const totalPrice = price * count;
    if (Number(buyer[currency] || 0) < totalPrice) return { error: getCurrencyLabel(currency) + '이(가) 부족합니다. (필요 ' + comma(totalPrice) + ')' };

    let ticketId = -1;
    const totalTickets = ticketCostPer * count;
    if (totalTickets > 0) {
        ticketId = rpgenius.getTradeTicketItemId();
        if (ticketId == -1) return { error: '거래권 아이템을 찾을 수 없습니다.' };
        const have = rpgenius.getInventoryItemCount(buyer, ticketId);
        if (have < totalTickets) return { error: '거래권이 부족합니다. (필요 ' + totalTickets + '장 / 보유 ' + have + '장)' };
    }

    buyer[currency] = Number(buyer[currency] || 0) - totalPrice;
    if (totalTickets > 0 && ticketId != -1) {
        if (!rpgenius.removeInventoryItem(buyer, ticketId, totalTickets)) return { error: '거래권 차감에 실패했습니다.' };
    }

    const entry = {
        id: generateBuyOrderId(),
        buyerId: buyer.id,
        buyerName: buyer.name,
        kind,
        payload,
        count,
        currency,
        price,
        ticketCostPer,
        createdAt: Date.now()
    };
    list.push(entry);
    await saveBuyOrderList(list);
    await buyer.save();
    return { id: entry.id, notice: buildAuctionRegisterNotice('삽니다', entry) };
}

async function cancelBuyOrder(userName, orderId) {
    if (!orderId) return { error: '구매 등록 ID가 비어있습니다.' };
    const list = await getBuyOrderList();
    const index = list.findIndex(item => item.id == orderId);
    if (index == -1) return { error: '존재하지 않는 구매 등록입니다.' };
    const entry = list[index];
    if (entry.buyerName != userName) return { error: '본인의 구매 등록만 취소할 수 있습니다.' };

    const user = await rpgenius.getRPGUserByName(userName);
    if (!user) return { error: '유저를 찾을 수 없습니다.' };
    ensureInventoryShape(user);

    const remainCount = Number(entry.count || 1);
    user[entry.currency] = Number(user[entry.currency] || 0) + Number(entry.price || 0) * remainCount;
    const ticketCostPer = Number(entry.ticketCostPer || 0);
    if (ticketCostPer > 0) {
        const ticketId = rpgenius.getTradeTicketItemId();
        if (ticketId != -1) rpgenius.addInventoryItem(user, ticketId, ticketCostPer * remainCount);
    }

    list.splice(index, 1);
    await saveBuyOrderList(list);
    await user.save();
    return {};
}

function matchBuyOrderCard(entry, card) {
    if (!card || entry.kind != 'card') return false;
    if (Number(card.id) != Number(entry.payload.id)) return false;
    if (Number(card.star || 0) != Number(entry.payload.star || 0)) return false;
    if (entry.payload.type && String(card.type || '일반') != String(entry.payload.type)) return false;
    return true;
}

function matchBuyOrderEquipment(entry, eq) {
    if (!eq || entry.kind != 'equipment') return false;
    if (String(eq.type) != String(entry.payload.type)) return false;
    if (Number(eq.id) != Number(entry.payload.id)) return false;
    if (typeof entry.payload.level == 'number' && Number(eq.level || 0) != Number(entry.payload.level)) return false;
    return true;
}

function matchBuyOrderPet(entry, pet) {
    if (!pet || entry.kind != 'pet') return false;
    if (Number(pet.id) != Number(entry.payload.id)) return false;
    if (!rpgenius.isPetTradable(pet)) return false;
    return true;
}

async function fulfillBuyOrder(sellerName, orderId, body) {
    if (!orderId) return { error: '구매 등록 ID가 비어있습니다.' };
    const list = await getBuyOrderList();
    const entry = list.find(item => item.id == orderId);
    if (!entry) return { error: '존재하지 않거나 이미 종료된 구매 등록입니다.' };
    if (entry.buyerName == sellerName) return { error: '본인의 구매 등록은 이행할 수 없습니다.' };

    const seller = await rpgenius.getRPGUserByName(sellerName);
    if (!seller) return { error: '유저를 찾을 수 없습니다.' };
    ensureInventoryShape(seller);

    const buyer = await rpgenius.getRPGUserByName(entry.buyerName);
    if (!buyer) return { error: '구매자 정보를 찾을 수 없습니다.' };
    if ((buyer.accountId || buyer.id) === (seller.accountId || seller.id)) return { error: '같은 계정의 구매 등록은 이행할 수 없습니다.' };
    ensureInventoryShape(buyer);

    const stock = Number(entry.count || 1);
    const unitPrice = Number(entry.price || 0);
    let sellCount = 1;
    let soldVariant = null;
    const cards = (seller.inventory && seller.inventory.card) || [];
    const equips = (seller.inventory && seller.inventory.equipment) || [];

    if (entry.kind == 'card') {
        const index = Number(body.index);
        if (!Number.isInteger(index) || index < 0 || !cards[index]) return { error: '판매할 카드를 선택해주세요.' };
        if (!matchBuyOrderCard(entry, cards[index])) return { error: '이 카드는 구매 등록 조건에 맞지 않습니다.' };
        const transferred = cards[index];
        cards.splice(index, 1);
        if (rpgenius.getRemainingCardInventorySpace(buyer) < 1) {
            cards.push(transferred);
            return { error: '구매자의 카드 인벤토리가 가득 차 있습니다.' };
        }
        buyer.inventory.card.push({
            id: Number(transferred.id),
            star: Number(transferred.star || 0),
            type: transferred.type || '일반',
            skin: ''
        });
        soldVariant = transferred.type || '일반';
    } else if (entry.kind == 'equipment') {
        const index = Number(body.index);
        if (!Number.isInteger(index) || index < 0 || !equips[index]) return { error: '판매할 장비를 선택해주세요.' };
        const eq = equips[index];
        const eqData = getEquipmentData(eq.type, eq.id);
        if (eqData && eqData.no_trade === true) return { error: '거래 불가 장비입니다.' };
        const tradeBlockReason = rpgenius.getEquipmentTradeBlockReason(eq, sellerName);
        if (tradeBlockReason) return { error: tradeBlockReason };
        if (!matchBuyOrderEquipment(entry, eq)) return { error: '이 장비는 구매 등록 조건에 맞지 않습니다.' };
        const transferred = rpgenius.markEquipmentTraded(rpgenius.cloneEquipmentInstance(eq, eq.type));
        equips.splice(index, 1);
        buyer.inventory.equipment.push(transferred);
        soldVariant = Number(eq.level || 0);
    } else if (entry.kind == 'item') {
        sellCount = Math.floor(Number(body.count || 1));
        if (!Number.isInteger(sellCount) || sellCount < 1) return { error: '판매 갯수는 1 이상의 정수여야 합니다.' };
        if (sellCount > stock) return { error: '구매 등록에서 요구하는 수량보다 많이 팔 수 없습니다. (남은 수량 ' + stock + ')' };
        const itemId = Number(entry.payload.id);
        const itemData = rpgenius.getDataCache('Item', [])[itemId];
        if (itemData && itemData.no_trade === true) return { error: '거래 불가 아이템입니다.' };
        const have = rpgenius.getInventoryItemCount(seller, itemId);
        if (have < sellCount) return { error: '판매 수량이 부족합니다. (보유 ' + have + ')' };
        const sellerTradable = rpgenius.getTradableItemCount(seller, itemId);
        if (sellerTradable < sellCount) return { error: '귀속 아이템은 판매할 수 없습니다. (거래 가능 ' + sellerTradable + '개)' };
        if (!rpgenius.removeInventoryItem(seller, itemId, sellCount)) return { error: '아이템 차감에 실패했습니다.' };
        rpgenius.grantItemReward(buyer, itemId, sellCount);
    } else if (entry.kind == 'pet') {
        const pets = (seller.inventory && seller.inventory.pet) || [];
        const index = Number(body.index);
        if (!Number.isInteger(index) || index < 0 || !pets[index]) return { error: '판매할 펫을 선택해주세요.' };
        const pet = pets[index];
        if (!matchBuyOrderPet(entry, pet)) return { error: '이 펫은 구매 등록 조건에 맞지 않거나 거래 가능 횟수가 0입니다.' };
        const transferred = rpgenius.markPetTraded(rpgenius.clonePetInstance(pet));
        pets.splice(index, 1);
        buyer.inventory.pet.push(transferred);
        soldVariant = Number(pet.level || 0);
    } else if (entry.kind == 'avatar') {
        const avatarName = String(entry.payload && entry.payload.name || '');
        const blockReason = rpgenius.getAvatarTradeBlockReason(seller, avatarName, body.avatarId);
        if (blockReason) return { error: blockReason };
        const removed = rpgenius.removeUserAvatar(seller, avatarName, body.avatarId);
        if (!removed) return { error: '보유하지 않은 아바타입니다.' };
        rpgenius.unlockAvatar(buyer, avatarName, Number(removed.trades || 0) + 1, removed);
    } else {
        return { error: '알 수 없는 종류입니다.' };
    }

    const totalPrice = unitPrice * sellCount;
    const fee = Math.floor(totalPrice * getAuctionFeeRate(seller));
    const payout = totalPrice - fee;
    seller[entry.currency] = Number(seller[entry.currency] || 0) + payout;

    const indexNow = list.findIndex(item => item.id == orderId);
    if (indexNow == -1) return { error: '이미 종료되었거나 취소된 구매 등록입니다.' };
    if (sellCount < stock) {
        list[indexNow].count = stock - sellCount;
    } else {
        list.splice(indexNow, 1);
    }
    await saveBuyOrderList(list);
    await seller.save();
    await buyer.save();

    const payloadMeta = buildTradeLogPayload(entry);
    const notice = buildAuctionTradeNotice('삽니다', entry, sellerName, sellCount);
    await appendTradeLog({
        tradeType: '삽니다',
        buyer: entry.buyerName,
        seller: sellerName,
        kind: entry.kind,
        kindLabel: payloadMeta.kindLabel,
        itemName: payloadMeta.name,
        rarity: payloadMeta.rarity || null,
        payload: payloadMeta.payload,
        count: sellCount,
        unitPrice: unitPrice,
        totalPrice: totalPrice,
        fee: fee,
        currency: entry.currency
    }, soldVariant);
    return { notice };
}

function buildBuyOrderLookups() {
    const characterCards = readJson(CHARACTER_CARDS_PATH, []);
    const equipments = rpgenius.getDataCache('Equipment', {});
    const items = rpgenius.getDataCache('Item', []);
    const cardList = characterCards.map((data, id) => {
        if (!data) return null;
        return { id, name: data.name, imageUrl: getCardIconUrl({ id, star: 0 }, { prestige: false }) };
    }).filter(Boolean);
    const pack = (list, type) => (list || []).map((e, id) => {
        if (!e || e.no_trade === true || e.rarity === '초월') return null;
        const iconUrl = getEquipmentIconUrl(e);
        const frameUrl = getAuctionFrameUrl('equipment', e.rarity);
        return { id, name: e.name, rarity: e.rarity, iconUrl, frameUrl };
    }).filter(Boolean);
    const equipmentList = {
        weapon: pack(equipments.weapon, 'weapon'),
        hat: pack(equipments.hat, 'hat'),
        armor: pack(equipments.armor, 'armor'),
        pants: pack(equipments.pants, 'pants'),
        shoes: pack(equipments.shoes, 'shoes'),
        accessory: pack(equipments.accessory, 'accessory'),
        support: pack(equipments.support, 'support'),
        artifact: pack(equipments.artifact, 'artifact')
    };
    const itemList = items.map((it, id) => {
        if (!it || it.no_trade === true) return null;
        const assets = getItemDisplayAssets(it);
        return { id, name: it.name, type: it.type, iconUrl: assets.iconUrl, frameUrl: assets.frameUrl };
    }).filter(Boolean);
    const pets = rpgenius.getDataCache('Pet', []);
    const petList = (Array.isArray(pets) ? pets : []).map((p, id) => {
        if (!p) return null;
        return { id, name: p.name, rarity: p.rarity, iconUrl: getPetIconUrl(p), frameUrl: getAuctionFrameUrl('equipment', p.rarity) };
    }).filter(Boolean);
    // 아바타: 거래 가능 등급(일반·한정)만 구매 등록 대상
    const seenAvatar = new Set();
    const avatarList = [];
    (rpgenius.getFashionData() || []).forEach(fashion => {
        const key = fashion && rpgenius.avatarKey(fashion);
        if (!key || seenAvatar.has(key)) return;
        seenAvatar.add(key);
        const grade = rpgenius.getAvatarGradeByName(key);
        if (grade == '프레스티지') return;
        avatarList.push(Object.assign({ name: key, grade }, getAvatarDisplayAssets(key)));
    });
    return { cards: cardList, equipment: equipmentList, items: itemList, pets: petList, avatars: avatarList };
}

function buildFulfillableAssets(user, entry) {
    const result = { cards: [], equipment: [], itemCount: 0, pets: [], feeRate: getAuctionFeeRate(user) };
    if (!entry) return result;
    if (entry.kind == 'card') {
        const cards = (user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card : []);
        cards.forEach((card, index) => {
            if (!matchBuyOrderCard(entry, card)) return;
            const serialized = serializeCard(card, user);
            if (serialized) result.cards.push(Object.assign({ index }, serialized));
        });
    } else if (entry.kind == 'equipment') {
        const equips = (user.inventory && Array.isArray(user.inventory.equipment) ? user.inventory.equipment : []);
        equips.forEach((eq, index) => {
            if (!matchBuyOrderEquipment(entry, eq)) return;
            const data = getEquipmentData(eq.type, eq.id);
            if (!data || data.no_trade === true) return;
            if (rpgenius.getEquipmentTradeBlockReason(eq, user.name)) return;
            const level = Number(eq.level || 0);
            const statText = rpgenius.formatCurrentEquipmentStatLines(data, level, eq.rolled, { soul: eq.soul, transcendStage: eq.transcendStage });
            const statLines = String(statText || '').split('\n').filter(line => line && line.trim()).map(line => line.replace(/^-\s*/, ''));
            rpgenius.formatOrbLines(eq.orb).forEach(line => statLines.push(line.replace(/^-\s*/, '')));
            if (eq.potential) rpgenius.formatPotentialLines(eq.potential).forEach(line => statLines.push(line.replace(/^-\s*/, '')));
            result.equipment.push({
                index,
                type: eq.type,
                typeLabel: { weapon: '무기', hat: '모자', armor: '갑옷', pants: '하의', shoes: '신발', accessory: '장신구', support: '보조', artifact: '아티팩트' }[eq.type] || eq.type,
                id: Number(eq.id),
                name: rpgenius.getEquipmentDisplayName(data, eq),
                rarity: data.rarity,
                level,
                boundOwner: rpgenius.isEquipmentBindingEnabled() ? (eq.boundOwner || null) : null,
                tradeCount: Number(eq.tradeCount || 0),
                statLines,
                iconUrl: getEquipmentIconUrl(data),
                frameUrl: getAuctionFrameUrl('equipment', data.rarity),
                detail: serializeAuctionEntry({ kind: 'equipment', payload: eq }, user.name, { user, entries: [], setCache: {} }).display.equipmentDetail
            });
        });
    } else if (entry.kind == 'item') {
        const itemId = Number(entry.payload && entry.payload.id);
        result.itemCount = rpgenius.getInventoryItemCount(user, itemId);
    } else if (entry.kind == 'avatar') {
        const avatarName = String(entry.payload && entry.payload.name || '');
        result.avatar = Object.assign({
            name: avatarName,
            owned: rpgenius.hasAvatar(user, avatarName),
            instances: rpgenius.getUserAvatars(user).filter(avatar => rpgenius.avatarKey(avatar) === avatarName && !rpgenius.getAvatarTradeBlockReason(user, avatarName, avatar.id)),
            tradeBlockReason: rpgenius.getAvatarTradeBlockReason(user, avatarName)
        }, getAvatarDisplayAssets(avatarName));
    } else if (entry.kind == 'pet') {
        const pets = (user.inventory && Array.isArray(user.inventory.pet) ? user.inventory.pet : []);
        pets.forEach((pet, index) => {
            if (!matchBuyOrderPet(entry, pet)) return;
            const data = rpgenius.getPetData(pet.id);
            if (!data) return;
            result.pets.push({
                index,
                id: Number(pet.id),
                name: data.name,
                rarity: data.rarity,
                level: Number(pet.level || 0),
                tradeCount: Number(pet.tradeCount || 0),
                statLines: buildPetTradeDisplay(data, pet),
                iconUrl: getPetIconUrl(data),
                frameUrl: getAuctionFrameUrl('equipment', data.rarity)
            });
        });
    }
    return result;
}

function buildTitleDisplay(user) {
    const def = rpgenius.getEquippedTitleDef(user);
    if (!def) return null;
    return { id: def.id, name: def.name, imageUrl: rpgenius.getTitleImageUrl(def.name) };
}

// 게임에 존재하는 모든 스탯 (그룹 유지)
const PROFILE_STAT_GROUPS = [
    { title: '기본', keys: ['atk', 'def', 'hp', 'mp', 'pnt', 'pntPercent'] },
    { title: '치명타', keys: ['crit', 'critMul', 'critDef'] },
    { title: '연격', keys: ['cmb', 'maxCmb'] },
    { title: '피해', keys: ['afterBasic', 'afterSkill', 'damageBonus', 'eliteDmg', 'bossDmg', 'finalDamage', 'extraDamage', 'dotDamage', 'skillTrueDmg', 'nonElementDamage'] },
    { title: '속성', keys: ['fireAtk', 'waterAtk', 'lightAtk', 'darkAtk', 'fireRes', 'waterRes', 'lightRes', 'darkRes'] },
    { title: '생존 · 유틸', keys: ['avd', 'takenDamage', 'recoveryEfficiency', 'potion', 'mpReduce', 'skillCooldown', 'cooldown', 'summonDuration'] },
    { title: '획득', keys: ['gold', 'plusGold', 'exp', 'itemDropChance'] },
];
const PROFILE_STAT_LABELS = {
    atk: '공격력', def: '방어력', hp: '최대 체력', mp: '최대 MP', pnt: '방어 관통력', pntPercent: '방어력 관통',
    crit: '치명타 확률', critMul: '치명타 피해량', critDef: '치명타 피해 감소율',
    cmb: '연격 확률', maxCmb: '추가 공격 횟수',
    afterBasic: '일반 공격 피해', afterSkill: '스킬 공격 피해', damageBonus: '일반 몬스터 추가 피해',
    eliteDmg: '엘리트 추가 피해', bossDmg: '보스 추가 피해', finalDamage: '최종 피해', extraDamage: '추가 피해', dotDamage: '지속 피해',
    nonElementDamage: '[무]속성 공격 피해',
    butagamePartyQuestDmg: "'부타게임' 파티 퀘스트 내 추가 피해",
    fireAtk: '[화]속성 강화', waterAtk: '[수]속성 강화', lightAtk: '[명]속성 강화', darkAtk: '[암]속성 강화',
    fireRes: '[화]속성 저항', waterRes: '[수]속성 저항', lightRes: '[명]속성 저항', darkRes: '[암]속성 저항',
    '000': '10/100/1000 추가 피해 확률', skillTrueDmg: '스킬 추가 고정 피해',
    avd: '회피 확률', takenDamage: '받는 피해 증가', recoveryEfficiency: '회복 효율', potion: '물약 효율',
    mpReduce: 'MP 소모량', skillCooldown: '스킬 쿨타임', cooldown: '쿨타임 감소', summonDuration: '소환 지속시간',
    gold: '골드 획득량', plusGold: '처치 당 골드', exp: '경험치 획득량', itemDropChance: '아이템 획득 확률',
};
// 수치 + % 곱연산으로 합산되는 스탯 (수치/% 따로 표시)
const PROFILE_STAT_MULT = new Set(['atk', 'def', 'hp', 'mp']);
const PROFILE_STAT_NUMERIC = new Set(['atk', 'def', 'hp', 'mp', 'pnt', 'maxCmb', 'plusGold', 'skillTrueDmg', 'fireAtk', 'waterAtk', 'lightAtk', 'darkAtk', 'fireRes', 'waterRes', 'lightRes', 'darkRes']);
const PROFILE_STAT_DIRECT = new Set(['crit', 'critMul', 'critDef', 'cmb', 'pntPercent', 'skillCooldown']);
// 낮을수록(음수일수록) 이득인 스탯 — 음수일 때 긍정(초록) 표시
const PROFILE_STAT_INVERSE = new Set(['skillCooldown', 'takenDamage', 'mpReduce']);
// 캐릭터 카드 슬롯 효과 → 표시 스탯 매핑 (crit/critMul은 calculateUserStats에서 이미 합산됨)
const SLOT_EFFECT_TO_STAT = {
    expBonus: 'exp', mpCostReduction: 'mpReduce', damageBonus: 'damageBonus', goldBonus: 'gold',
    itemDropChance: 'itemDropChance', defReduction: 'pntPercent', basicDamageBonus: 'afterBasic', skillDamageBonus: 'afterSkill',
};
// 슬롯 효과 값을 스탯에 더할 때의 부호 (mpCostReduction은 소모량을 줄이므로 음수로 적용)
const SLOT_EFFECT_SIGN = { mpCostReduction: -1 };

function applySlotEffectsToStats(stats, slotEffects) {
    const out = Object.assign({}, stats);
    Object.keys(SLOT_EFFECT_TO_STAT).forEach(k => {
        const v = Number((slotEffects || {})[k] || 0) * (SLOT_EFFECT_SIGN[k] || 1);
        if (v) { const sk = SLOT_EFFECT_TO_STAT[k]; out[sk] = Number(out[sk] || 0) + v; }
    });
    return out;
}

function statTone(key, rawValue) {
    const v = Number(rawValue || 0);
    if (v === 0 || PROFILE_STAT_NUMERIC.has(key)) return 'neutral';
    const beneficial = PROFILE_STAT_INVERSE.has(key) ? v < 0 : v > 0;
    return beneficial ? 'good' : 'bad';
}

function fmtProfileStat(key, val) {
    if (PROFILE_STAT_NUMERIC.has(key)) return comma(Math.round(Number(val || 0)));
    const k = PROFILE_STAT_DIRECT.has(key) ? key : key + '%';
    return rpgenius.formatStatValue(k, val).replace(/^\+/, '');
}

function pctText(ratio) {
    const v = Math.round(Number(ratio || 0) * 1000) / 10;
    return (v >= 0 ? '+' : '') + v + '%';
}

function buildProfileStatItem(key, stats, plusStats) {
    if (PROFILE_STAT_MULT.has(key)) {
        const total = Math.round(Number(stats[key] || 0));
        const plus = Number(plusStats[key] || 0);
        const flat = key === 'atk' && stats.baseAtk != null ? Math.round(stats.baseAtk)
            : plus !== 0 ? Math.round(total / (1 + plus)) : total;
        return { label: PROFILE_STAT_LABELS[key], value: comma(total), sub: '수치 ' + comma(flat) + ' · ' + pctText(plus), owned: true, tone: 'neutral' };
    }
    const raw = Number(stats[key] || 0);
    return { label: PROFILE_STAT_LABELS[key], value: fmtProfileStat(key, stats[key]), owned: raw !== 0, tone: statTone(key, raw) };
}

function buildProfileStatGroups(stats, plusStats) {
    return PROFILE_STAT_GROUPS.map(g => ({
        title: g.title,
        items: g.keys.map(key => buildProfileStatItem(key, stats, plusStats)),
    }));
}

function buildWebStatPointInfo(user) {
    const info = rpgenius.getStatPointInfo(user);
    const items = rpgenius.getDataCache('Item', []);
    const resetItemId = findItemIdByName('순백의 결정');
    const resetItem = resetItemId >= 0 ? items[resetItemId] : null;
    const resetAssets = resetItem ? getItemDisplayAssets(resetItem) : { iconUrl: null, frameUrl: null };
    return Object.assign(info, {
        gold: Number(user.gold || 0),
        goldIconUrl: getItemImageUrl('화폐', '골드.png'),
        resetItem: {
            name: '순백의 결정',
            count: resetItemId >= 0 ? rpgenius.getInventoryItemCount(user, resetItemId) : 0,
            iconUrl: resetAssets.iconUrl,
            frameUrl: resetAssets.frameUrl
        }
    });
}

function buildUserProfile(user) {
    const level = Number(user.level || 1);
    const exp = Number(user.exp || 0);
    const maxExp = getMaxExpForLevel(level);
    const _bd = {};
    const stats = rpgenius.calculateUserStats(user, _bd);
    const plusStats = _bd.plusStats || {};
    const slotEffects = rpgenius.calculateCardSlotEffects(user);
    const dispStats = applySlotEffectsToStats(stats, slotEffects);
    dispStats.gold = Number(dispStats.gold || 0) + rpgenius.getGoldPotionBonus(user);
    const cp = rpgenius.calculateCombatPower(user);
    const maxHp = Number(stats.hp || 0);
    const maxMp = Number(stats.mp || 0);
    const characterSlots = user.accountId ? rpgenius.getCharacterSlots(user) : null;
    const cardSlots = characterSlots ? characterSlots.map(slot => slot.member?.main_card || null) : user.card_slot || [];
    const maxCardSlot = user.accountId ? 5 : Number(user.maxCardSlot || 5);
    const slots = [];
    for (let i = 0; i < maxCardSlot; i++) {
        const member = characterSlots?.[i]?.member;
        slots.push(cardSlots[i] ? { ...serializeCard(cardSlots[i], member ? rpgenius.getCharacterStore().hydrate(member) : user),
            ...(member ? { slotCharacterId: member.id, slotCharacterName: member.name, slotCharacterLevel: member.level } : {}) } : null);
    }
    return {
        user: {
            name: user.name,
            level,
            exp,
            maxExp,
            hp: typeof user.hp == 'undefined' ? maxHp : Number(user.hp || 0),
            maxHp,
            mp: typeof user.mp == 'undefined' ? maxMp : Number(user.mp || 0),
            maxMp,
            gold: Number(user.gold || 0),
            garnet: Number(user.garnet || 0),
            point: Number(user.point || 0),
            mileage: Number(user.mileage || 0),
            isAdmin: !!user.isAdmin,
            canPartyQuest: partyquest.canOpenPartyQuest(user),
            maxAccessory: Number(user.maxAccessory || 3),
            levelRewards: buildLevelRewardStatus(user),
            title: buildTitleDisplay(user)
        },
        combatPower: cp,
        stats: {
            atk: Number(stats.atk || 0),
            def: Number(stats.def || 0),
            pnt: Number(stats.pnt || 0),
            critText: rpgenius.formatStatValue('crit', stats.crit).replace(/^\+/, ''),
            critMulText: rpgenius.formatStatValue('critMul', stats.critMul).replace(/^\+/, '')
        },
        statGroups: buildProfileStatGroups(dispStats, plusStats),
        statPoint: buildWebStatPointInfo(user),
        blessings: rpgenius.getBlessingStates(user),
        currencyIcons: {
            gold: getItemImageUrl('화폐', '골드.png'),
            garnet: getItemImageUrl('화폐', '가넷.png'),
            point: getItemImageUrl('화폐', '포인트.png')
        },
        mainCard: serializeCard(user.main_card, user),
        cardSlots: slots,
        equippedEquipment: buildInventoryEquipment(user).filter(equipment => equipment.equipped),
        equippedPets: buildInventoryPets(user).filter(pet => pet.equipped),
        equipmentInfoText: rpgenius.formatEquipmentInfo(user)
    };
}

function renderUserDashboard(sess, opts) {
    const initialPage = opts && opts.initialPage ? opts.initialPage : '';
    return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><title>RPGenius</title>
<script>window.__INITIAL_PAGE=${JSON.stringify(initialPage)};</script>
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/static/style.css"><link rel="stylesheet" href="/static/account-gameplay.css"><link rel="stylesheet" href="/static/artifact-ui.css"><link rel="stylesheet" href="/static/potential-forge.css"><link rel="stylesheet" href="/static/black-market.css"><link rel="stylesheet" href="/static/shop-scene.css"><link rel="stylesheet" href="/static/market-stage.css"><link rel="stylesheet" href="/static/orb-fusion.css"></head><body>
<header><div class="top-left"><h1>RPGenius</h1><nav class="group-tabs" id="groupTabs"></nav></div><div class="bar"><div class="point-pill" id="pointPill" title="보유 포인트"><img src="${getItemImageUrl('화폐', '포인트.png')}" alt="포인트"><b id="pointAmount">0</b><button id="pointAddBtn" type="button" aria-label="포인트 충전">+</button></div><span class="who" id="who">${escapeHtml(sess.name)}</span><button id="adminLink" class="primary" style="display:none;padding:8px 12px;font-size:13px">관리자</button><button id="passwordBtn" type="button">비밀번호 설정</button><button id="otpBtn" style="padding:8px 12px;font-size:13px" title="2단계 인증 설정">OTP</button><button id="logout" style="padding:8px 12px;font-size:13px">로그아웃</button></div></header>
<div class="subnav-bar" id="subNavBar"></div>
<main id="app">
  <div class="page active" data-page="home">${newYear.homeLink()}<section id="gameHome" class="panel game-home" aria-label="플레이 메뉴"></section><div id="homeBannerList" class="home-banner-list"></div></div>
  <div class="page" data-page="chat">
    <div class="webchat-shell" id="webChatShell">
      <aside class="webchat-rooms">
        <div class="webchat-list-head"><h2>채팅</h2><p>웹 사용자 전용 채팅방입니다.</p></div>
        <div class="webchat-room-list" id="webChatRoomList"></div>
      </aside>
      <section class="webchat-conversation">
        <div class="webchat-head"><button class="webchat-back" id="webChatBack" type="button" aria-label="채팅방 목록">‹</button><div class="webchat-head-copy"><b id="webChatRoomTitle">채팅방을 선택하세요</b><span id="webChatRoomDetail">공용 채팅방 또는 개인 채팅을 선택할 수 있습니다.</span></div></div>
        <div class="webchat-message-wrap"><div class="webchat-messages" id="webChatMessages" role="log" aria-live="polite"><div class="webchat-empty">왼쪽에서 채팅방을 선택하세요.</div></div><button class="webchat-new" id="webChatNewMessage" type="button" hidden>새 메시지 ↓</button></div>
        <div class="webchat-composer"><div class="webchat-input-line"><textarea id="webChatInput" maxlength="500" rows="1" aria-label="채팅 메시지" placeholder="메시지를 입력하세요."></textarea><button class="primary webchat-send" id="webChatSend" type="button">전송</button></div><div class="webchat-error" id="webChatError"></div></div>
      </section>
    </div>
  </div>
  <div class="webchat-modal-bg" id="webChatFullModal" hidden>
    <section class="webchat-modal" role="dialog" aria-modal="true" aria-labelledby="webChatFullTitle">
      <div class="webchat-modal-head"><h3 id="webChatFullTitle">전체보기</h3><button class="webchat-modal-close" id="webChatFullClose" type="button" aria-label="전체보기 닫기">×</button></div>
      <div class="webchat-modal-content" id="webChatFullContent"></div>
    </section>
  </div>
  <div class="page" data-page="info">
    <div class="pf-sheet">
      <div class="pf-hero">
        <div class="pf-hero-bg" id="pfHeroBg"></div>
        <div class="pf-hero-inner">
          <div id="mainCard" class="pf-card"></div>
          <div class="pf-ident">
            <div id="profileTitle" class="pf-title"></div>
            <div class="pf-name-row"><span id="profileName" class="pf-name">-</span><span id="level" class="pf-level">-</span></div>
            <div class="pf-exp-wrap"><div class="pf-exp-bar"><i id="expFill"></i></div><div id="exp" class="pf-exp">-</div></div>
            <div class="pf-power"><span class="pf-power-label">전투력</span><b id="totalPower">-</b></div>
            <div id="petRow" class="pf-pets"></div>
          </div>
        </div>
      </div>
      <div class="pf-body">
        <div class="pf-tabs">
          <button class="pf-tab active" data-pftab="gear" type="button">장비</button>
          <button class="pf-tab" data-pftab="cards" type="button">슬롯 캐릭터</button>
          <button class="pf-tab" data-pftab="stats" type="button">스탯</button>
          <button class="pf-tab" data-pftab="statpoint" type="button">스탯포인트</button>
          <button class="pf-tab" data-pftab="goods" type="button">재화</button>
          <button class="pf-tab" data-pftab="blessings" type="button">축복</button>
        </div>
        <div class="pf-panel active" data-pfpanel="gear"><div id="equippedGear" class="gear-slots"></div></div>
        <div class="pf-panel" data-pfpanel="cards"><div id="slotCards" class="cards"></div></div>
        <div class="pf-panel" data-pfpanel="stats"><div class="pf-panel-head"><h2>스탯</h2><label class="stat-filter"><input type="checkbox" id="statHideZero"><span>비보유 숨기기</span></label></div><div id="stats" class="stat-body"></div></div>
        <div class="pf-panel" data-pfpanel="statpoint"><div id="statPointBody"></div></div>
        <div class="pf-panel" data-pfpanel="goods"><div id="goods"></div></div>
        <div class="pf-panel blessing-panel" data-pfpanel="blessings">
          <div class="blessing-list" aria-label="축복 상품">
            <article class="blessing-card blessing-card-yusaeng" data-blessing-key="yusaeng">
              <div class="blessing-visual">
                <img src="/static/assets/blessing-yusaeng.webp?v=3" alt="유생의 축복 일러스트" loading="lazy">
              </div>
              <div class="blessing-content">
                <div class="blessing-heading">
                  <h2>유생의 축복</h2>
                  <div class="blessing-price"><img src="${SHOP_CURR_IMG.point}" alt="포인트"><strong>1,500</strong></div>
                </div>
                <section class="blessing-reward-section" aria-label="출석체크 보상">
                  <div class="blessing-section-label">출석체크 보상</div>
                  <div class="blessing-rewards">
                    <div class="blessing-reward">
                      <div class="blessing-reward-thumb"><img class="blessing-reward-frame" src="${getAuctionFrameUrl('item')}" alt=""><img class="blessing-reward-icon" src="${getItemImageUrl('티켓', '헬 초대장.png')}" alt="헬 초대장"></div>
                      <span>헬 초대장</span><b>x30</b>
                    </div>
                    <div class="blessing-reward">
                      <div class="blessing-reward-thumb"><img class="blessing-reward-frame" src="${getAuctionFrameUrl('item')}" alt=""><img class="blessing-reward-icon" src="${getItemImageUrl('티켓', '쥬얼.png')}" alt="쥬얼"></div>
                      <span>쥬얼</span><b>x5</b>
                    </div>
                    <div class="blessing-reward blessing-reward-currency">
                      <div class="blessing-reward-thumb"><img class="blessing-reward-icon" src="${SHOP_CURR_IMG.garnet}" alt="가넷"></div>
                      <span>가넷</span><b>x50</b>
                    </div>
                  </div>
                </section>
                <ul class="blessing-perks">
                  <li><strong>강화비용 5% 할인</strong><small>재료 및 골드</small></li>
                </ul>
                <div class="blessing-purchase"><strong class="blessing-remaining">미적용</strong><button class="blessing-buy-btn" data-blessing-buy="yusaeng" type="button">구매</button></div>
              </div>
            </article>
            <article class="blessing-card blessing-card-divine" data-blessing-key="divine">
              <div class="blessing-visual">
                <img src="/static/assets/blessing-yusaeng-divine.webp?v=3" alt="신성한 유생의 축복 일러스트" loading="lazy">
              </div>
              <div class="blessing-content">
                <div class="blessing-heading">
                  <h2>신성한 유생의 축복</h2>
                  <div class="blessing-price"><img src="${SHOP_CURR_IMG.point}" alt="포인트"><strong>2,500</strong></div>
                </div>
                <section class="blessing-reward-section" aria-label="출석체크 보상">
                  <div class="blessing-section-label">출석체크 보상</div>
                  <div class="blessing-rewards">
                    <div class="blessing-reward">
                      <div class="blessing-reward-thumb"><img class="blessing-reward-frame" src="${getAuctionFrameUrl('item')}" alt=""><img class="blessing-reward-icon" src="${getItemImageUrl('재료', '지니어스의 열쇠.png')}" alt="지니어스의 열쇠"></div>
                      <span>지니어스의 열쇠</span><b>x3</b>
                    </div>
                    <div class="blessing-reward">
                      <div class="blessing-reward-thumb"><img class="blessing-reward-frame" src="${getAuctionFrameUrl('item')}" alt=""><img class="blessing-reward-icon" src="${getItemImageUrl('티켓', '헬 초대장.png')}" alt="헬 초대장"></div>
                      <span>헬 초대장</span><b>x30</b>
                    </div>
                    <div class="blessing-reward">
                      <div class="blessing-reward-thumb"><img class="blessing-reward-frame" src="${getAuctionFrameUrl('item')}" alt=""><img class="blessing-reward-icon" src="${getItemImageUrl('티켓', '화이트 쥬얼.png')}" alt="화이트 쥬얼"></div>
                      <span>화이트 쥬얼</span><b>x5</b>
                    </div>
                    <div class="blessing-reward blessing-reward-currency">
                      <div class="blessing-reward-thumb"><img class="blessing-reward-icon" src="${SHOP_CURR_IMG.garnet}" alt="가넷"></div>
                      <span>가넷</span><b>x50</b>
                    </div>
                    <div class="blessing-reward">
                      <div class="blessing-reward-thumb"><img class="blessing-reward-frame" src="${getAuctionFrameUrl('item')}" alt=""><img class="blessing-reward-icon" src="${getItemImageUrl('재료', '상급 강화석.png')}" alt="상급 강화석"></div>
                      <span>상급 강화석</span><b>x10</b>
                    </div>
                  </div>
                </section>
                <ul class="blessing-perks">
                  <li><strong>경매장·메일 수수료 3% 면제</strong></li>
                  <li><strong>강화비용 10% 할인</strong><small>재료 및 골드</small></li>
                  <li><strong>PVP 추가비용 무료</strong></li>
                </ul>
                <div class="blessing-purchase"><strong class="blessing-remaining">미적용</strong><button class="blessing-buy-btn" data-blessing-buy="divine" type="button">구매</button></div>
              </div>
            </article>
            <article class="blessing-card blessing-card-rukim" data-blessing-key="rukim">
              <div class="blessing-visual">
                <img src="/static/assets/blessing-rukim.webp" alt="루킴의 축복 일러스트" loading="lazy">
              </div>
              <div class="blessing-content">
                <div class="blessing-heading">
                  <h2>루킴의 축복</h2>
                  <div class="blessing-price"><img src="${SHOP_CURR_IMG.point}" alt="포인트"><strong>990</strong></div>
                </div>
                <div class="blessing-stat-grid">
                  <div class="blessing-stat"><span>아이템 획득 확률</span><b>+10%</b></div>
                  <div class="blessing-stat"><span>경험치 획득량</span><b>+10%</b></div>
                  <div class="blessing-stat"><span>골드 획득량</span><b>+10%</b></div>
                  <div class="blessing-stat"><span>보스 추가 피해</span><b>+5%</b></div>
                  <div class="blessing-stat"><span>최대 체력</span><b>+1,000</b></div>
                  <div class="blessing-stat"><span>최대 MP</span><b>+200</b></div>
                </div>
                <div class="blessing-purchase"><strong class="blessing-remaining">미적용</strong><button class="blessing-buy-btn" data-blessing-buy="rukim" type="button">구매</button></div>
              </div>
            </article>
          </div>
        </div>
      </div>
    </div>
  </div>
  <div class="page" data-page="inventory">
    <div id="inventoryBanner" class="profile-banner" style="display:none"><span id="inventoryBannerText"></span><button id="inventoryBackBtn" class="primary">내 인벤토리로 돌아가기</button></div>
    <section class="panel inventory-shell">
      <div class="inventory-head">
        <div class="inventory-title-block"><h2 id="viewerTitle">인벤토리</h2></div>
        <div class="inventory-total"><span id="inventoryTotalLabel">보유 슬롯</span><b id="inventoryTotal">0</b><button id="inventoryExpand" type="button" aria-label="카드 인벤토리 확장" hidden>+</button></div>
      </div>
      <div class="inventory-console">
        <div class="inv-kind-tabs" role="tablist" aria-label="인벤토리 분류">
          <button class="view-btn inv-kind-tab" data-kind="items" role="tab">아이템</button>
          <button class="view-btn inv-kind-tab" data-kind="cards" role="tab">캐릭터 카드</button>
          <button class="view-btn inv-kind-tab" data-kind="equipment" role="tab">장비</button>
          <button class="view-btn inv-kind-tab" data-kind="pet" role="tab">펫</button>
        </div>
        <label class="inventory-search"><span aria-hidden="true">⌕</span><input id="inventorySearch" type="search" placeholder="이름으로 검색" autocomplete="off"><button id="inventorySearchClear" type="button" aria-label="검색어 지우기">×</button></label>
      </div>
      <div id="inventoryActions" class="inventory-actions"></div>
      <label id="inventoryCardSortControl" class="inventory-card-tools" hidden>카드 정렬
        <select id="inventoryCardSort" aria-label="카드 정렬">
          <option value="character-asc">캐릭터명 오름차순</option><option value="character-desc">캐릭터명 내림차순</option>
          <option value="star-asc">성급 오름차순</option><option value="star-desc">성급 내림차순</option>
        </select>
      </label>
      <div id="viewer" class="viewer inventory-viewer"></div>
    </section>
  </div>
  <div class="page" data-page="dispatch"><div id="dispatchRoot"></div></div>
  <div class="page" data-page="낚시"><section id="fishingPanel"></section></div>
  <div class="page" data-page="mail"><section class="market-stage-host" id="mailStageRoot"></section></div>
  <div class="page" data-page="preset"><section class="market-stage-host" id="presetStageRoot"></section></div>
  <div class="page" data-page="event">
    <section class="event-dice-panel"><div id="eventDiceRoot"></div></section>
  </div>
  <div class="page" data-page="익스프레스"><section id="winterExpressRoot" aria-label="알피짓 익스프레스"></section></div>
  <div class="page" data-page="자정의 선물 우체국"><div id="midnightPostRoot"></div></div>
  <div class="page" data-page="퍼스널뽑기"><div id="personalDrawRoot"></div></div>
  <div class="page" data-page="pvp">
    <div id="pvpRoot"></div>
  </div>
  <div class="page" data-page="자물쇠">
    <section class="lockbox-panel"><div id="lockboxRoot"></div></section>
  </div>
  <div class="page" data-page="combine"></div>
  <div class="page" data-page="jobcombine"></div>
  <div class="page" data-page="awakeningcombine"></div>
  <div class="page" data-page="berserkcombine"></div>
  <div class="page" data-page="orb-fusion"><div id="orbFusionRoot"></div></div>
  <div class="page" data-page="equipment-synthesis">
    <section class="panel equipment-synthesis-board">
      <div class="equipment-synthesis-head"><div><span>EQUIPMENT SYNTHESIS</span><h2>장비 합성</h2><p>합성 가능한 장비를 선택해 상위 장비로 진화시키세요.</p></div><b id="equipmentSynthesisRule">재료 선택</b></div>
      <div id="equipmentSynthesisStage" class="equipment-synthesis-stage"></div>
      <div id="equipmentSynthesisInfo" class="equipment-synthesis-info"></div>
    </section>
    <div id="equipmentSynthesisDock" class="equipment-synthesis-dock" aria-hidden="true"></div>
    <section class="panel equipment-synthesis-inventory">
      <div class="equipment-synthesis-pool-head"><div><h2>재료 장비 선택</h2><p>일반 합성은 동일한 +10 장비 3개, 초월 합성은 같은 이름의 장비 2개가 필요합니다.</p></div><span id="equipmentSynthesisCount"></span></div>
      <div class="equipment-synthesis-tools"><label><span>검색</span><input id="equipmentSynthesisSearch" type="search" placeholder="장비 이름 검색" autocomplete="off"></label><label class="equipment-synthesis-toggle"><input id="equipmentSynthesisCompatibleOnly" type="checkbox"><span>선택 가능한 장비만</span></label><button id="equipmentSynthesisClear" type="button">선택 초기화</button></div>
      <div id="equipmentSynthesisPool" class="equipment-synthesis-grid"></div>
    </section>
  </div>
  <div class="page" data-page="레벨보상">
    <div id="levelRewardRoot"></div>
  </div>
  <div class="page" data-page="퀘스트">
    <section class="quest-board" aria-labelledby="questBoardTitle">
      <canvas id="questBoardFx" class="quest-board-fx" aria-hidden="true"></canvas>
      <aside class="quest-pinboard">
        <div class="quest-pinboard-head">
          <h2 id="questBoardTitle">의뢰 게시판</h2>
          <span id="questReadyCount" class="quest-ready-count"></span>
        </div>
        <div id="questList" class="quest-list"></div>
      </aside>
      <article id="questDetail" class="quest-scroll"><div class="empty">불러오는 중...</div></article>
    </section>
  </div>
  <div class="page" data-page="사냥">
    <div id="huntMenu" class="hunt-menu"></div>
  </div>
  <div class="page" data-page="auction"><section class="market-stage-host" id="auctionStageRoot"></section></div>
  <div class="page" data-page="ranking"><section class="panel rank-section"><div class="auction-bar"><h2 style="margin:0">랭킹</h2><div class="rank-tabs"><button class="rank-tab active" data-tab="cp">전투력 랭킹</button><button class="rank-tab" data-tab="exp">경험치 랭킹</button><button class="rank-tab" data-tab="worldBoss">월드보스 랭킹</button></div></div><div id="rankMe"></div><div id="rankList" class="rank-list"></div></section></div>
  <div class="page" data-page="dex"><section class="panel dex-shell cdx" id="dexShell">
    <div class="cdx-bar">
      <button type="button" class="cdx-tool cdx-exit" id="dexExit" aria-label="도감 나가기"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4.5L7 10l5.5 5.5"/></svg><span>나가기</span></button>
      <div class="cdx-heading"><h2>도감</h2></div>
    </div>
    <aside class="dex-sidebar" aria-label="도감 종류">
      <div class="dex-tabs">
        <button class="dex-tab active" data-tab="weapon">무기</button><button class="dex-tab" data-tab="hat">모자</button><button class="dex-tab" data-tab="armor">갑옷</button><button class="dex-tab" data-tab="pants">하의</button><button class="dex-tab" data-tab="shoes">신발</button><button class="dex-tab" data-tab="accessory">장신구</button><button class="dex-tab" data-tab="support">보조</button><button class="dex-tab" data-tab="orb">보주</button><button class="dex-tab" data-tab="specter">스펙터</button><button class="dex-tab" data-tab="pet">펫</button><button class="dex-tab" data-tab="character"><span>캐릭터</span> <span>카드</span></button><button class="dex-tab" data-tab="title">칭호</button><button class="dex-tab" data-tab="potential">잠재능력</button><button class="dex-tab" data-tab="augment">천상</button>
      </div>
    </aside>
    <div class="dex-content" id="dexWall"><div class="cdx-find" id="dexFind"><label class="cdx-search"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5"/><path d="M13 13l4.5 4.5"/></svg><input id="dexSearch" type="search" placeholder="이름, 세트, 패시브로 찾기" aria-label="도감 검색" autocomplete="off" enterkeyhint="search"><button type="button" id="dexSearchClear" class="cdx-search-clear" aria-label="검색어 지우기" hidden><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15"/></svg></button></label><span id="dexCount" class="cdx-count" aria-live="polite"></span><div id="dexChips" class="cdx-chips" role="group" aria-label="분류"></div></div><div id="dexList" class="dex-grid"></div></div>
    <aside class="cdx-dock" id="dexDock" aria-label="선택한 항목 상세">
      <div id="dexDetail" class="cdx-detail"></div>
      <div class="cdx-dock-bar"><button type="button" id="dexDockBack" class="cdx-dock-back"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4.5L7 10l5.5 5.5"/></svg><span>목록</span></button><button type="button" id="dexPrev" class="cdx-step" aria-label="이전 항목"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4.5L7 10l5.5 5.5"/></svg><span>이전</span></button><span id="dexPos" class="cdx-pos" aria-live="polite"></span><button type="button" id="dexNext" class="cdx-step" aria-label="다음 항목"><span>다음</span><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 4.5L13 10l-5.5 5.5"/></svg></button></div>
    </aside>
  </section></div>
  <div class="page" data-page="directtrade"><section class="market-stage-host" id="directTradeRoot"></section></div>
  <div class="page" data-page="shop"><section class="panel shop-wrap"><div id="shopBody"></div></section></div>
  <div class="page" data-page="buyorder"><section class="market-stage-host" id="buyOrderStageRoot"></section></div>
  <div class="page" data-page="patchnotes"><section class="panel patch-wrap"><div class="auction-bar"><h2 style="margin:0">패치노트</h2><button class="primary" id="patchNew" style="display:none">+ 작성</button></div><div class="patch-editor" id="patchEditor"><input id="patchTitle" placeholder="제목"><input id="patchDate" placeholder="패치 일자 (비워두면 작성일시)" type="datetime-local"><textarea id="patchBody" placeholder="본문 (Markdown 지원)"></textarea><div class="actions"><button class="primary" id="patchSubmit">등록</button><button id="patchCancel">취소</button></div></div><div id="patchList" class="patch-list"></div></section></div>
</main>
<div id="modalBg" class="modal-bg"><div class="modal"><h3 id="modalTitle">-</h3><div class="sub" id="modalSub"></div><div id="modalBody"></div><button class="primary close" id="modalClose">닫기</button></div></div>
<div id="enhanceOverlay" class="enhance-overlay" role="dialog" aria-modal="true" aria-label="장비 강화" tabindex="-1"><div class="enhance-wrap"><div id="enhanceContent"></div><div id="enhanceResultOverlay" class="enhance-result-overlay"></div></div></div>
<div id="potentialOverlay" class="enhance-overlay"><div class="enhance-wrap pot-wrap"><div id="potentialContent"></div><div id="potentialResultOverlay" class="enhance-result-overlay"></div></div></div>
<div id="lockboxOverlay" class="lockbox-overlay"><video id="lockboxVideo" src="/static/assets/%EC%9E%90%EB%AC%BC%EC%87%A0.mp4" playsinline muted></video><button id="lockboxSkip" class="lockbox-skip-btn">건너뛰기</button></div>
<div id="lockboxResultOverlay" class="lockbox-result-overlay"></div>
<div id="loadingOverlay" class="loading-overlay"><div class="loading-spinner"></div></div>
<nav class="bottom-tabs" id="bottomTabs"></nav>
<script>window.HAS_PARTY=${sess.canPartyQuest ? 'true' : 'false'};window.IS_ADMIN=${sess.admin ? 'true' : 'false'};</script>
<script src="/static/awakening-effects.js"></script>
<script src="/static/fusion-effects.js"></script>
<script src="/static/game-actions.js"></script>
<script src="/static/artifact-effects.js"></script>
<script src="/static/artifact-ui.js"></script>
<script src="/static/potential-forge-audio.js"></script>
<script src="/static/potential-forge-ui.js"></script>
<script src="/static/quest-board-effects.js"></script>
<script src="/static/pvp-lobby.js"></script>
<script src="/static/enhance-effects.js"></script>
<script src="/static/black-market.js"></script>
<script src="/static/shop-painter.js"></script>
<script src="/static/shop-scene.js"></script>
<script src="/static/orb-fusion.js"></script>
<link rel="stylesheet" href="/static/unique-avatar.css">
<script src="/static/unique-avatar-ui.js"></script>
<link rel="stylesheet" href="/static/dispatch.css">
<script src="/static/dispatch.js"></script>
<link rel="stylesheet" href="/static/level-rewards.css">
<script src="/static/level-rewards.js"></script>
<link rel="stylesheet" href="/static/dex-scene.css">
<link rel="stylesheet" href="/static/dex-catalogs.css">
<link rel="stylesheet" href="/static/dex-passives.css">
<script src="/static/dex-passives.js"></script>
<link rel="stylesheet" href="/static/game-font.css?v=20261123">
<link rel="stylesheet" href="/static/fusion-stage.css">
<script src="/static/combat-fx.js"></script>
<script src="/static/combat-fx-kit.js"></script>
<script src="/static/fusion-fx.js"></script>
<script src="/static/fusion-stage.js"></script>
<script src="/static/app.js"></script>
<script src="/static/dex-scene.js"></script>
<script src="/static/market-stage.js"></script>
<script src="/static/direct-trade.js"></script>
<script src="/static/mail-stage.js"></script>
<script src="/static/account-gameplay.js"></script>
<script src="/static/preset-stage.js"></script>
<script src="/static/market-board.js"></script>
<script type="module" src="/static/chuseok.js"></script>
</body></html>`;
}

function renderHFieldApp(sess) {
    return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><title>헬 필드 [H]</title>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,user-scalable=no">
<link rel="stylesheet" href="/static/hfield.css"><link rel="stylesheet" href="/static/combat-shortcuts.css"></head><body>
<main id="hFieldRoot" class="hf-root" aria-label="헬 필드">
  <canvas id="hfCanvas" aria-label="헬 필드 전투 화면"></canvas>
  <canvas id="hfHud"></canvas>
</main>
<script>window.HFIELD_ME=${JSON.stringify(sess.name)};</script>
<link rel="stylesheet" href="/static/ultimate-cutscene.css"><script src="/static/ultimate-cutscene.js"></script><script src="/static/combat-amounts.js"></script><script src="/static/damage-numbers.js"></script><script src="/static/combat-effects.js"></script>
<script src="/static/combat-fx.js"></script>
<script src="/static/combat-fx-kit.js"></script>
<script src="/static/combat-fx-scenes.js"></script>
<script src="/static/combat-fx-skills.js"></script>
<script src="/static/combat-fx-berserk.js"></script>
<script src="/static/combat-shortcuts.js"></script>
<script src="/static/hfield.js"></script>
<script type="module" src="/static/chuseok.js"></script>
</body></html>`;
}

function renderGeneralFieldApp(sess, mode = 'regular') {
    const title = mode === 'daily' ? '일일 던전' : mode === 'training' ? '훈련장' : '일반 필드';
    return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><title>${title}</title>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,user-scalable=no">
<link rel="stylesheet" href="/static/hfield.css"><link rel="stylesheet" href="/static/combat-shortcuts.css"></head><body>
<main id="hFieldRoot" class="hf-root" aria-label="${title}">
  <canvas id="hfCanvas" aria-label="${title} 전투 화면"></canvas>
  <canvas id="hfHud"></canvas>
</main>
<script>window.HFIELD_ME=${JSON.stringify(sess.name)};window.FIELD_MODE=${JSON.stringify(mode)};</script>
<link rel="stylesheet" href="/static/ultimate-cutscene.css"><script src="/static/ultimate-cutscene.js"></script><script src="/static/combat-amounts.js"></script><script src="/static/damage-numbers.js"></script><script src="/static/combat-effects.js"></script>
<script src="/static/combat-fx.js"></script>
<script src="/static/combat-fx-kit.js"></script>
<script src="/static/combat-fx-scenes.js"></script>
<script src="/static/combat-fx-skills.js"></script>
<script src="/static/combat-fx-berserk.js"></script>
<script src="/static/combat-shortcuts.js"></script>
<script src="/static/hfield.js"></script>
<script type="module" src="/static/chuseok.js"></script>
</body></html>`;
}

function renderWorldBossApp(sess) {
    return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><title>월드보스 [흑막]</title>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,user-scalable=no">
<link rel="stylesheet" href="/static/worldboss.css"><link rel="stylesheet" href="/static/combat-shortcuts.css"></head><body>
<main id="worldBossRoot" class="wb-root" aria-label="월드보스 흑막 전투">
  <canvas id="wbCanvas" aria-label="월드보스 WebGL 전투 화면"></canvas>
  <canvas id="wbHud" tabindex="-1"></canvas>
  <section id="wbSelection" class="wb-selection" aria-labelledby="wbSelectionTitle" hidden>
    <div class="wb-selection-content">
      <header><p class="wb-eyebrow">WORLD BOSS</p><h1 id="wbSelectionTitle">전용 스킬 선택</h1><p>이번 도전에서 사용할 힘을 선택하세요.</p></header>
      <div id="wbSkillCards" class="wb-skill-cards"></div>
      <button id="wbCancelSelection" class="wb-cancel" type="button">선택 취소</button>
    </div>
  </section>
</main>
<dialog id="wbRewardDialog" class="wb-reward-dialog" aria-labelledby="wbRewardTitle" aria-describedby="wbRewardSummary">
  <p class="wb-eyebrow">WORLD BOSS · REWARDS</p>
  <div class="wb-reward-sigil" aria-hidden="true">✦</div>
  <h2 id="wbRewardTitle"></h2>
  <p id="wbRewardSummary"></p>
  <ul id="wbRewardList" class="wb-reward-list"></ul>
  <details id="wbRewardDetails"><summary>상세 수령 내역</summary><p id="wbRewardMessage"></p></details>
  <button id="wbRewardClose" class="wb-skill-select" type="button" autofocus>확인</button>
</dialog>
<script>window.WORLD_BOSS_ME=${JSON.stringify(sess.name)};</script>
<link rel="stylesheet" href="/static/ultimate-cutscene.css"><script src="/static/ultimate-cutscene.js"></script><script src="/static/combat-amounts.js"></script><script src="/static/damage-numbers.js"></script><script src="/static/combat-effects.js"></script>
<script src="/static/combat-fx.js"></script>
<script src="/static/combat-fx-kit.js"></script>
<script src="/static/combat-fx-scenes.js"></script>
<script src="/static/combat-fx-skills.js"></script>
<script src="/static/combat-fx-berserk.js"></script>
<script src="/static/combat-shortcuts.js"></script>
<script src="/static/worldboss.js"></script>
<script type="module" src="/static/chuseok.js"></script>
</body></html>`;
}

function renderPvpApp(sess, opponent) {
    return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><title>PVP</title>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,user-scalable=no">
<link rel="stylesheet" href="/static/pvp.css"></head><body>
<main id="pvpStage" class="pvp-root" aria-label="PVP 대전">
  <canvas id="pvpCanvas" aria-label="PVP 전투 화면"></canvas>
  <canvas id="pvpHud"></canvas>
</main>
<script>window.PVP_ME=${JSON.stringify(sess.name)};window.PVP_OPPONENT=${JSON.stringify(opponent || '')};</script>
<link rel="stylesheet" href="/static/ultimate-cutscene.css"><script src="/static/ultimate-cutscene.js"></script><script src="/static/combat-amounts.js"></script><script src="/static/damage-numbers.js"></script><script src="/static/combat-effects.js"></script>
<script src="/static/combat-fx.js"></script>
<script src="/static/combat-fx-kit.js"></script>
<script src="/static/combat-fx-scenes.js"></script>
<script src="/static/combat-fx-skills.js"></script>
<script src="/static/combat-fx-berserk.js"></script>
<script src="/static/pvp.js"></script>
<script type="module" src="/static/chuseok.js"></script>
</body></html>`;
}

function renderPartyApp(sess) {
    return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><title>레이드 | RPGenius</title>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<link rel="stylesheet" href="/static/party.css"><link rel="stylesheet" href="/static/mansion-raid.css"><link rel="stylesheet" href="/static/raid-presentation.css"><link rel="stylesheet" href="/static/raid-party-fx.css"><link rel="stylesheet" href="/static/birthday-raid.css"></head><body>
<div class="frame" id="frame">
  <div class="pq-header">
    <button class="pq-icon-btn" id="pqHome" title="홈으로">←</button>
    <h1 id="pqTitle">파티 퀘스트</h1>
    <span class="me">${escapeHtml(sess.name)}</span>
  </div>
  <div class="pq-body" id="pqBody">

    <section class="pq-screen active" data-screen="lobby">
      <div class="pq-bar">
        <div class="pq-section-title" style="margin:0">파티 퀘스트</div>
        <div class="pq-row" style="gap:6px">
          <button class="pq-btn pq-lobby-tool" id="pqKeybindOpen" type="button">⚙ 설정</button>
          <button class="pq-btn" id="pqRefresh" style="height:32px;padding:0 12px;font-size:12px">새로고침</button>
        </div>
      </div>
      <div id="pqRoomList" class="pq-screen" style="display:flex;gap:10px"></div>
    </section>

    <section class="pq-screen" data-screen="room">
      <div class="pq-room-top">
        <button class="pq-back" id="pqLeave" type="button">← 나가기</button>
        <span class="pq-room-host" id="pqRoomHost"></span>
        <button class="pq-btn pq-lobby-tool" id="pqRoomSettings" type="button">설정</button>
      </div>
      <div class="pq-room-main">
        <div class="pq-room-stage">
          <header class="pq-raid-hero" id="pqRaidHero" data-difficulty="normal">
            <div class="pq-raid-cover" id="pqRaidCover"></div>
            <div class="pq-raid-head">
              <span class="pq-diff-tag" id="pqRaidDiff" data-difficulty="normal">NORMAL</span>
              <h2 id="pqRoomQuestName"></h2>
              <div class="pq-raid-facts" id="pqRaidFacts"></div>
            </div>
          </header>
          <div id="pqQuestInfo" class="pq-quest-info"></div>
          <div class="pq-room-party">
            <div class="pq-room-label">파티 <b id="pqPartyCount"></b></div>
            <div id="pqMemberList" class="pq-formation"></div>
          </div>
        </div>
        <div class="pq-room-prep">
          <div class="pq-prep-block" id="pqPositionPanel">
            <div class="pq-room-label">포지션</div>
            <div id="pqPositionGrid" class="pq-position-grid"></div>
            <div id="pqPositionDetail" class="pq-stat-list" style="display:none"></div>
          </div>
          <div class="pq-prep-block" id="pqPotionPanel">
            <div class="pq-room-label">휴대 물약 <b id="pqPotionCount"></b><button class="pq-btn" id="pqOpenPotion" type="button">변경</button></div>
            <div id="pqPotionSummary" class="pq-belt"></div>
          </div>
          <div class="pq-prep-block pq-room-chat">
            <div class="pq-room-label">채팅</div>
            <div id="pqChat" class="pq-chat"></div>
            <form id="pqChatForm" class="pq-chat-form">
              <input id="pqChatInput" class="pq-input" placeholder="메시지 입력" autocomplete="off" maxlength="500">
              <button type="submit" class="pq-btn primary">전송</button>
            </form>
          </div>
        </div>
      </div>
      <div class="pq-room-dock">
        <div class="pq-room-status" id="pqRoomStatus" aria-live="polite"></div>
        <button class="pq-btn" id="pqReadyBtn" type="button">준비</button>
        <button class="pq-btn primary" id="pqStartBtn" type="button" style="display:none">퀘스트 시작</button>
      </div>
    </section>

    <section class="pq-screen" data-screen="play">
      <div class="pq-game-top">
        <button class="pq-game-leave" id="pqPlayLeave" type="button">← 나가기</button>
        <div class="pq-game-phase"><span id="pqPhaseLabel">PHASE</span><b id="pqPhaseName">-</b></div>
        <span id="pqSpectatorBadge" class="pq-spectator-badge" hidden>관전</span>
        <div class="pq-enrage" style="display:none" id="pqEnrage"></div>
        <button class="pq-game-leave pq-chat-open" id="pqChatOpen" type="button" aria-controls="pqGameChat" aria-expanded="false">채팅</button>
        <button class="pq-game-leave" id="pqSettingsBtn" type="button">설정</button>
      </div>
      <div class="pq-game-stagewrap">
        <div id="pqPhaseStage" class="pq-game-stage"></div>
        <canvas id="pqRaidFx" class="pq-raid-fx" aria-hidden="true"></canvas>
        <div id="pqBossSpeech" class="pq-boss-speech" role="status" aria-live="polite" hidden></div>
        <div class="pq-game-chat" id="pqGameChat">
          <div class="tabs">
            <button type="button" class="on" id="pqTabChat">채팅</button>
            <button type="button" id="pqTabLog">로그</button>
            <button type="button" id="pqChatCollapse">접기</button>
          </div>
          <div id="pqPlayChat" class="pq-chat"></div>
          <div id="pqCombatLog" class="pq-combat-log" style="display:none"></div>
          <form id="pqPlayChatForm" class="pq-chat-form">
            <input id="pqPlayChatInput" class="pq-input" placeholder="메시지..." autocomplete="off" maxlength="500">
            <button type="submit" class="pq-btn primary">전송</button>
          </form>
        </div>
        <div class="pq-my-vitals" id="pqMyVitals" style="display:none"></div>
        <div class="pq-member-detail" id="pqMemberDetail" style="display:none"></div>
      </div>
      <div id="pqMansionRoot" hidden></div>
      <div id="pqPlayMembers" class="pq-game-party"></div>
      <div class="pq-game-actions" id="pqActionRow">
        <div id="pqSupportPanel" style="display:none">
            <div class="sup-head">
              <span>지원군</span>
              <div class="pq-prog gauge"><div id="pqSupportGaugeFill" class="fill" style="width:0%"></div></div>
              <span id="pqSupportGaugeVal">0%</span>
            </div>
            <div id="pqSupportSkills" class="pq-skill-strip"></div>
        </div>
        <div class="pq-game-bars">
          <div id="pqSkillBar" class="pq-skill-strip"></div>
          <div id="pqPotionBar" class="pq-skill-strip potion"></div>
          <div id="pqSealOverlay" class="pq-seal-overlay" style="display:none"></div>
        </div>
        <div class="pq-game-attack">
          <span id="pqAttackKey" class="pq-attack-key"></span>
          <button id="pqAttackBtn" class="pq-attack-btn" type="button" disabled>공격</button>
          <div id="pqAttackOrder" class="pq-attack-order"></div>
        </div>
      </div>
    </section>

  </div>

  <button class="pq-fab" id="pqCreateFab" style="display:none">＋ 파티 생성</button>

  <div class="pq-modal-bg" id="pqCreateBg">
    <div class="pq-modal pq-create-modal" role="dialog" aria-modal="true" aria-labelledby="pqCreateTitle">
      <div class="pq-create-head">
        <div>
          <span>PARTY MISSION</span>
          <h3 id="pqCreateTitle">새로운 원정대 생성</h3>
        </div>
        <button class="pq-create-close" id="pqCreateClose" type="button" aria-label="파티 생성 닫기">×</button>
      </div>
      <div class="pq-create-section-head">
        <span>퀘스트 선택</span>
        <b id="pqQuestPager">1 / 1</b>
      </div>
      <div class="pq-quest-picker">
        <button class="pq-quest-arrow prev" id="pqQuestPrev" type="button" aria-label="이전 퀘스트">&#8249;</button>
        <div class="pq-quest-card" id="pqQuestCard">
          <div class="pq-quest-card-img" id="pqQuestCardImg"></div>
          <div class="pq-quest-card-body">
            <div class="pq-quest-difficulty" id="pqQuestDifficulty">NORMAL</div>
            <div class="pq-quest-card-name" id="pqQuestCardName">-</div>
            <div class="pq-quest-card-meta" id="pqQuestCardMeta"></div>
          </div>
        </div>
        <button class="pq-quest-arrow next" id="pqQuestNext" type="button" aria-label="다음 퀘스트">&#8250;</button>
      </div>
      <div class="pq-create-private">
        <label for="pqCreatePw"><span>파티 비밀번호</span><b>선택</b></label>
        <input id="pqCreatePw" class="pq-input" type="text" placeholder="비워두면 누구나 참가할 수 있습니다" autocomplete="off">
      </div>
      <div class="pq-actions pq-create-actions">
        <button class="pq-btn" id="pqCreateCancel" type="button">취소</button>
        <button class="pq-btn primary" id="pqCreateConfirm" type="button">원정대 생성</button>
      </div>
    </div>
  </div>

  <div class="pq-modal-bg" id="pqJoinBg">
    <div class="pq-modal">
      <h3 id="pqJoinTitle">파티 입장</h3>
      <div id="pqJoinSub" style="font-size:12px;color:#94a3b8"></div>
      <input id="pqJoinPw" class="pq-input" type="text" placeholder="비밀번호">
      <div class="pq-actions">
        <button class="pq-btn" id="pqJoinCancel" type="button">취소</button>
        <button class="pq-btn primary" id="pqJoinConfirm" type="button">입장</button>
      </div>
    </div>
  </div>

  <div class="pq-modal-bg" id="pqChoiceBg">
    <div class="pq-modal pq-raid-dialog pq-skill-modal" role="dialog" aria-modal="true" aria-labelledby="pqChoiceTitle">
      <header class="pq-dialog-head">
        <span class="pq-dialog-kicker">관문 보상</span>
        <h3 id="pqChoiceTitle">스킬 선택</h3>
        <p class="pq-dialog-sub">이번 전투에서 사용할 스킬을 선택하세요.</p>
      </header>
      <div id="pqChoiceList" class="pq-choice-grid"></div>
    </div>
  </div>

  <div class="pq-modal-bg" id="pqVoteBg">
    <div class="pq-modal">
      <h3 id="pqVoteTitle">투표</h3>
      <div class="pq-vote-timer" id="pqVoteTimer"></div>
      <div id="pqVoteList" class="pq-target-list"></div>
      <div style="font-size:12px;color:#94a3b8;display:none" id="pqVoteDone">투표 완료 — 결과를 기다리는 중...</div>
    </div>
  </div>

  <div class="pq-modal-bg" id="pqPotionBg">
    <div class="pq-modal" style="max-width:420px">
      <h3>물약 휴대 설정</h3>
      <div id="pqPotionLimitInfo" style="font-size:12px;font-weight:700;color:#cbb68c">최대 0개</div>
      <div id="pqPotionListEditor" style="display:flex;flex-direction:column;gap:6px;max-height:min(340px,55dvh);overflow-y:auto"></div>
      <div class="pq-actions">
        <button class="pq-btn" id="pqPotionCancel" type="button">취소</button>
        <button class="pq-btn primary" id="pqPotionSave" type="button">저장</button>
      </div>
    </div>
  </div>

  <div class="pq-modal-bg" id="pqKeybindBg">
    <div class="pq-modal pq-raid-dialog pq-settings-modal" role="dialog" aria-modal="true" aria-labelledby="pqSettingsTitle">
      <header class="pq-dialog-head">
        <span class="pq-dialog-kicker">레이드</span>
        <h3 id="pqSettingsTitle">설정</h3>
      </header>
      <div class="pq-settings-tabs" role="tablist" aria-label="설정 항목">
        <button id="pqSettingsSoundTab" class="pq-settings-tab" type="button" role="tab" aria-controls="pqSettingsSoundPage" aria-selected="true">사운드</button>
        <button id="pqSettingsKeysTab" class="pq-settings-tab" type="button" role="tab" aria-controls="pqSettingsKeysPage" aria-selected="false" tabindex="-1">단축키</button>
      </div>
      <div class="pq-settings-body">
        <section id="pqSettingsSoundPage" class="pq-settings-page" role="tabpanel" aria-labelledby="pqSettingsSoundTab">
          <div class="pq-sound-row"><label for="pqVolBgm">배경음악</label><input type="range" id="pqVolBgm" min="0" max="100" step="1"><b id="pqVolBgmVal">18%</b></div>
          <div class="pq-sound-row"><label for="pqVolSfx">효과음</label><input type="range" id="pqVolSfx" min="0" max="100" step="1"><b id="pqVolSfxVal">50%</b></div>
        </section>
        <section id="pqSettingsKeysPage" class="pq-settings-page" role="tabpanel" aria-labelledby="pqSettingsKeysTab" hidden>
          <p class="pq-dialog-sub">항목을 선택한 뒤 키를 누르세요. Backspace로 해제, Esc로 취소.</p>
          <div id="pqKeybindList" class="pq-keybind-list"></div>
        </section>
      </div>
      <div class="pq-actions pq-dialog-footer">
        <button class="pq-btn" id="pqKeybindReset" type="button" hidden>키 기본값</button>
        <button class="pq-btn primary" id="pqKeybindClose" type="button">닫기</button>
      </div>
    </div>
  </div>

  <div class="pq-modal-bg" id="pqTargetBg">
    <div class="pq-modal">
      <h3 id="pqTargetTitle">대상 선택</h3>
      <div id="pqTargetList" class="pq-target-list"></div>
      <div class="pq-actions"><button class="pq-btn" id="pqTargetCancel" type="button">취소</button></div>
    </div>
  </div>

  <div class="pq-modal-bg" id="pqRewardBg">
    <div class="pq-modal pq-reward-modal">
      <h3 id="pqRewardTitle">전리품 획득</h3>
      <div class="pq-reward-sub" id="pqRewardSummary">획득 보상</div>
      <div id="pqRewardList" class="pq-reward-list"></div>
      <div class="pq-actions"><button class="pq-btn primary" id="pqRewardClose" type="button">확인</button></div>
    </div>
  </div>

  <div class="pq-modal-bg" id="pqFirstClearBg">
    <div class="pq-modal pq-fc-modal">
      <div class="pq-fc-badge">최초 클리어</div>
      <h3 class="pq-fc-title" id="pqFirstClearTitle">최초 클리어</h3>
      <div class="pq-fc-sub">최초 클리어 보상</div>
      <div id="pqFirstClearList" class="pq-fc-list"></div>
      <div class="pq-actions"><button class="pq-btn primary" id="pqFirstClearClose" type="button">확인</button></div>
    </div>
  </div>

  <div class="pq-notice-stack" id="pqNoticeStack"></div>
  <div class="pq-toast" id="pqToast"></div>
  <div class="pq-intro" id="pqIntro">
    <div class="pq-intro-quest" id="pqIntroQuest"></div>
    <div class="pq-intro-count" id="pqIntroCount"></div>
  </div>
</div>
<script>window.PARTY_ME = ${JSON.stringify(sess.name)};</script>
<script src="/static/combat-amounts.js"></script><script src="/static/mansion-raid.js"></script>
<script src="/static/raid-pattern-fx.js"></script>
<script src="/static/birthday-raid.js"></script>
<script src="/static/raid-party-fx.js"></script>
<link rel="stylesheet" href="/static/ultimate-cutscene.css"><script src="/static/ultimate-cutscene.js"></script><script src="/static/party.js"></script>
<script type="module" src="/static/chuseok.js"></script>
</body></html>`;
}

function renderAdminDashboard(sess) {
    const html = fs.readFileSync(ADMIN_HTML_PATH, 'utf8');
    return html
        .replace(/{{ADMIN_NAME}}/g, escapeHtml(sess.name))
        .replace(/{{DATA_KEYS}}/g, JSON.stringify(rpgenius.RPGENIUS_DATA_KEYS));
}

function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function keepAlive() {
    const port = Number(process.env.PORT || 3000);
    const listener = server.listen(port, () => console.log('서버 준비 완료! http://localhost:' + port));
    const timer = setInterval(() => rpgenius.initRpgeniusData().then(() => blackMarket.tick()).catch(error => console.error('[암시장 정산]', error.message)), 30000);
    timer.unref();
    listener.on('close', () => clearInterval(timer));
    return listener;
}

if (require.main === module) keepAlive();

keepAlive.setKakaoClient = setKakaoClient;

module.exports = keepAlive;
