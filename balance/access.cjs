'use strict';
const { randomBytes, createHash, timingSafeEqual } = require('node:crypto');

function sameCode(value, stored) {
    if (!value || typeof stored !== 'string') return false;
    const a = Buffer.from(value), b = Buffer.from(stored);
    return a.length === b.length && timingSafeEqual(a, b);
}
function access({ rpg, webPassword, verifyTotp }) {
    // 연구소 세션은 RPGenius의 비밀번호, OTP 또는 1회용 코드를 확인한 뒤 서버에서만 발급한다.
    const sessions = new Map(), attempts = new Map(), used = new Map(), loggingIn = new Set();
    const cookie = '__Secure-rpg_balance', lifetime = 2 * 60 * 60 * 1000;
    const opts = { secure: true, httpOnly: true, path: '/balance', sameSite: 'strict' };
    const token = req => (req.headers.cookie || '').match(/(?:^|;\s*)__Secure-rpg_balance=([\w-]{43})(?:;|$)/)?.[1];
    const digest = account => createHash('sha256').update(JSON.stringify([account.webPasswordHash, account.otpSecret])).digest('base64url');
    function clean() {
        const now = Date.now();
        for (const entries of [sessions, attempts, used]) for (const [key, v] of entries) if (now >= v.until) entries.delete(key);
    }
    function exit(req, res) {
        sessions.delete(token(req));
        res.clearCookie(cookie, opts);
    }
    function denied(res, status=403) {
        return res.status(status).json({error:status===429?'시도가 많습니다. 잠시 후 다시 시도하세요.':'관리자 계정과 인증 정보를 확인하세요.'});
    }
    function allowed(req) {
        const address = String(req.get('X-Forwarded-For') || '').split(',').pop().trim() || req.socket.remoteAddress;
        const ip = attempts.get(address) || { until: Date.now()+600000, count:0 };
        attempts.set(address, ip);
        return ++ip.count <= 18;
    }
    async function identity(name) {
        const user = await rpg.getAccountUserByLogin(name);
        if (!user || user.isAdmin !== true) return null;
        const account = user.accountId ? rpg.getCharacterStore().accountFor(user) : user;
        if (!account || account.isAdmin !== true || account.name !== name) return null;
        return { user, account };
    }
    async function login(req, res) {
        clean();
        if (!allowed(req)) return denied(res,429);
        const {name,method,proof} = req.body || {};
        if (typeof name !== 'string' || !name.trim() || name.length > 128 || typeof proof !== 'string' ||
            proof.length > 128 || !proof || !['code','password','otp'].includes(method)) return denied(res);
        const key = name.trim();
        const current = await identity(key);
        if (!current) return denied(res);
        const {account, user} = current;
        if (loggingIn.has(account.id) || !webPassword.takeAttempt(account.id)) return denied(res,429);
        loggingIn.add(account.id);
        try {
            const prior = digest(account);
            const claim = createHash('sha256').update(JSON.stringify([account.id,method,proof.trim()])).digest('hex');
            if (method === 'password') {
                if (!await webPassword.verify(proof, account.webPasswordHash)) return denied(res);
            } else {
                if (used.has(claim)) return denied(res);
                if (method === 'otp') {
                    if (!user.otpSecret || !verifyTotp(user.otpSecret, proof.trim())) return denied(res);
                } else {
                    if (!sameCode(proof.trim(), user.code)) return denied(res);
                    await user.changeCode();
                }
                used.set(claim, {until: Date.now()+120000});
            }
            const live = await identity(key);
            if (!live || account.id !== live.account.id || digest(live.account) !== prior) return denied(res);
            webPassword.clearAttempts(account.id);
            const id = randomBytes(32).toString('base64url');
            sessions.delete(token(req));
            sessions.set(id, {owner:account.id, name:key, prior, until:Date.now()+lifetime});
            res.cookie(cookie, id, {...opts,maxAge:lifetime}).json({ok:true});
        } finally {
            loggingIn.delete(account.id);
        }
    }
    async function check(req) {
        clean();
        const id=token(req), session=sessions.get(id);
        if (!session) return null;
        const live=await identity(session.name);
        if (!live || session.owner !== live.account.id || session.prior !== digest(live.account) || !sessions.has(id)) {
            sessions.delete(id);
            return null;
        }
        return session;
    }
    return {login, check, exit};
}
module.exports = { access };
