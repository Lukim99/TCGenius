'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const sandbox = require('../scripts/paradise-lab/sandbox');
const passwords = require('../web_password');
let base;
before(async () => { base = 'http://127.0.0.1:' + await sandbox.start(); });
after(() => sandbox.close());

async function post(path, body, cookie) {
    return fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'password-test',
        ...(cookie && { Cookie: cookie }) }, body: JSON.stringify(body) });
}

test('가입 시 설정한 비밀번호로 계정에 로그인하고 본인 확인 후 변경한다', async () => {
    const name = '웹비번검증', password = ' test pass word ', next = '새 비밀번호 123';
    const created = await post('/api/register', { name, password });
    assert.equal(created.status, 200, await created.text());
    const cookie = created.headers.get('set-cookie').split(';')[0];
    const player = await sandbox.rpg.getAccountUserByLogin(name);
    const account = sandbox.rpg.getCharacterStore().accountFor(player);
    assert.equal(await passwords.verify(password, account.webPasswordHash), true);
    assert.equal(player.webPasswordHash, undefined);
    const first = await post('/api/login', { name });
    assert.deepEqual(await first.json(), { needCode: true, canOtp: false, canPassword: true });
    assert.equal(first.headers.get('set-cookie'), null);
    assert.equal((await post('/api/login', { name, password: password.trim() })).status, 401);
    assert.equal((await post('/api/login', { name, password })).status, 200);
    assert.equal((await post('/api/account/password', { proof: password, password: next })).status, 401);
    assert.equal((await post('/api/account/password', { proof: '잘못된 증명', password: next }, cookie)).status, 401);
    const changed = await post('/api/account/password', { proof: password, password: next }, cookie);
    assert.equal(changed.status, 200, await changed.text());
    assert.equal((await post('/api/login', { name, password })).status, 401);
    assert.equal((await post('/api/login', { name, password: next })).status, 200);
});

test('기존 계정의 코드로 등록하면 코드를 교체하고, 다른 로그인 수단과 같은 캐릭터에 연결한다', async () => {
    const user = await sandbox.rpg.ensureCharacterAccount(await sandbox.rpg.getAccountUserByLogin(sandbox.account.name));
    const account = sandbox.rpg.getCharacterStore().accountFor(user);
    const previous = account.code, password = '기존 계정 테스트';
    const changed = await post('/api/account/password', { password, proof: previous }, sandbox.cookie());
    assert.equal(changed.status, 200, await changed.text());
    const signIn = await post('/api/login', { name: account.name, password });
    assert.equal(signIn.status, 200);
    const roster = await fetch(base + '/api/characters', { headers: { Cookie: signIn.headers.get('set-cookie').split(';')[0] } });
    assert.equal((await roster.json()).activeId, user.id);
    assert.equal((await post('/api/login', { name: account.name, code: previous })).status, 401);
    assert.equal((await post('/api/login', { name: account.name, code: sandbox.rpg.getCharacterStore().accountFor(user).code })).status, 200);
    for (let i = 0; i < 8; i++) assert.equal((await post('/api/login', { name: account.name, password: '시도 횟수 확인' })).status, 401);
    assert.equal((await post('/api/login', { name: account.name, password })).status, 429);
});
