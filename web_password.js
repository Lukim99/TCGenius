'use strict';

const { randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const derive = require('node:util').promisify(scrypt);
const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const attempts = new Map();
const windowMs = 10 * 60 * 1000;

function valid(value) {
    return typeof value === 'string' && value.length >= 8 && value.length <= 128;
}

async function hash(value) {
    if (!valid(value)) throw new Error('비밀번호는 8~128자로 입력해주세요.');
    const salt = randomBytes(16).toString('hex');
    const key = await derive(value, salt, 32, options);
    return salt + '.' + key.toString('hex');
}

async function verify(value, stored) {
    if (!valid(value) || !/^[a-f0-9]{32}\.[a-f0-9]{64}$/.test(stored || '')) return false;
    const [salt, encoded] = stored.split('.');
    const key = await derive(value, salt, 32, options);
    return timingSafeEqual(key, Buffer.from(encoded, 'hex'));
}

// Reserve an attempt before starting the asynchronous password check.
function takeAttempt(account, now = Date.now()) {
    let entry = attempts.get(account);
    if (!entry || now >= entry.until) {
        entry = { count: 0, until: now + windowMs };
        attempts.set(account, entry);
    }
    return ++entry.count <= 8;
}
function clearAttempts(account) { attempts.delete(account); }

module.exports = { valid, hash, verify, takeAttempt, clearAttempts };
