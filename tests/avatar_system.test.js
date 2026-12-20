const assert = require('assert');
const fs = require('fs');
const path = require('path');

const { DynamoDBDocumentClient } = require('@aws-sdk/lib-dynamodb');
const AWS = require('aws-sdk');
AWS.S3.prototype.makeRequest = operation => {
    if (operation === 'listObjectsV2') return { promise: async () => ({ Contents: [] }) };
    throw new Error('Unexpected S3 operation: ' + operation);
};
DynamoDBDocumentClient.prototype.send = async command => {
    if (command.constructor.name === 'GetCommand' && command.input.TableName === 'rpgenius_data') {
        const file = path.join(__dirname, '../DB/RPGenius', command.input.Key.key + '.json');
        return { Item: { data: fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [] } };
    }
    if (command.constructor.name === 'ScanCommand') return { Items: [] };
    throw new Error('Unexpected isolated database command: ' + command.constructor.name);
};

const rpg = require('../rpgenius');

(async () => {
    await rpg.initRpgeniusData();
    const items = rpg.getDataCache('Item', []);
    const fashions = rpg.getFashionData();
    assert.ok(fashions.length > 0, 'Fashion 데이터 로드');

    const exclusiveFashion = fashions.find(f => f && f.exclusive === true);
    const highFashion = fashions.find(f => f && f.isHigh === true && f.exclusive !== true);
    const normalFashion = fashions.find(f => f && !f.isHigh && !f.exclusive && Array.isArray(f.primary_card) && f.primary_card.length > 0);
    assert.ok(exclusiveFashion && highFashion && normalFashion, '등급별 패션 존재');

    // 1) 등급 판정
    assert.strictEqual(rpg.getAvatarGradeByName(exclusiveFashion.name), '한정', 'exclusive → 한정');
    assert.strictEqual(rpg.getAvatarGradeByName(highFashion.name), '프레스티지', 'isHigh → 프레스티지');
    assert.strictEqual(rpg.getAvatarGradeByName(normalFashion.name), '일반', '기본 → 일반');
    assert.strictEqual(rpg.getAvatarGradeByName('없는아바타'), null, '미존재 → null');

    // 2) 해금/중복
    const user = new rpg.RPGUser('아바타테스트', '아바타테스트-id');
    user.save = async () => {};
    assert.strictEqual(rpg.hasAvatar(user, normalFashion.name), false, '초기 미보유');
    assert.strictEqual(rpg.unlockAvatar(user, normalFashion.name, 0), true, '해금 성공');
    assert.strictEqual(rpg.unlockAvatar(user, normalFashion.name, 0), true, '중복 보유 허용');
    assert.strictEqual(rpg.getUserAvatars(user).length, 2, '사본 2개 보유');
    assert.notStrictEqual(user.avatars[0].id, user.avatars[1].id, '사본별 식별자');
    rpg.removeUserAvatar(user, normalFashion.name, user.avatars[1].id);
    assert.strictEqual(rpg.hasAvatar(user, normalFashion.name), true, '보유 확인');

    // 3) 거래 가능 규칙: 일반=가능, 프레스티지=불가, 한정=1회
    rpg.unlockAvatar(user, highFashion.name, 0);
    rpg.unlockAvatar(user, exclusiveFashion.name, 0);
    assert.strictEqual(rpg.getAvatarTradeBlockReason(user, normalFashion.name), null, '일반 거래 가능');
    assert.ok(String(rpg.getAvatarTradeBlockReason(user, highFashion.name)).includes('프레스티지'), '프레스티지 거래 불가');
    assert.strictEqual(rpg.getAvatarTradeBlockReason(user, exclusiveFashion.name), null, '한정 trades=0 거래 가능');
    rpg.findUserAvatar(user, exclusiveFashion.name).trades = 1;
    assert.ok(String(rpg.getAvatarTradeBlockReason(user, exclusiveFashion.name)).includes('최초 1회'), '한정 trades=1 거래 불가');
    assert.ok(String(rpg.getAvatarTradeBlockReason(user, '없는아바타')).includes('보유하지'), '미보유 거래 불가');

    // 4) 장착/해제
    const isJobFashion = normalFashion.type === '전직';
    const cardId = Number(normalFashion.primary_card[0]);
    const card = { id: cardId, star: Math.max(6, Number(normalFashion.requireStar || 0)), type: isJobFashion ? '전직' : '일반' };
    user.inventory.card.push(card);
    assert.strictEqual(rpg.equipAvatarOnCard(user, card, normalFashion.name), null, '장착 성공');
    assert.strictEqual(card.skin, normalFashion.name, 'card.skin 기록');
    assert.strictEqual(rpg.equipAvatarOnCard(user, card, ''), null, '해제 성공');
    assert.strictEqual(typeof card.skin, 'undefined', 'card.skin 제거');
    // 미보유 아바타 장착 거부
    const lockedFashion = fashions.find(f => f && !f.isHigh && !f.exclusive && f !== normalFashion && Array.isArray(f.primary_card) && f.primary_card.length > 0);
    if (lockedFashion) {
        const lockedCard = { id: Number(lockedFashion.primary_card[0]), star: 11, type: lockedFashion.type === '전직' ? '전직' : '일반' };
        assert.ok(String(rpg.equipAvatarOnCard(user, lockedCard, lockedFashion.name)).includes('보유하지'), '미보유 장착 거부');
    }
    // 성급 미달 거부
    if (Number(normalFashion.requireStar || 0) > 0) {
        const lowCard = { id: cardId, star: 0, type: isJobFashion ? '전직' : '일반' };
        assert.ok(String(rpg.equipAvatarOnCard(user, lowCard, normalFashion.name)).includes('성 이상'), '성급 미달 거부');
    }

    // 5) getAvatarOptionsForCard: 캐릭터 필터(타입 무관) + 상태 플래그
    rpg.equipAvatarOnCard(user, card, normalFashion.name);
    const options = rpg.getAvatarOptionsForCard(user, card);
    assert.ok(options.length > 0, '옵션 목록 존재');
    options.forEach(option => {
        assert.ok(option.fashion.primary_card.map(Number).includes(cardId), '캐릭터 일치');
    });
    const equippedOption = options.find(option => option.name === normalFashion.name);
    assert.ok(equippedOption && equippedOption.equipped && equippedOption.unlocked, '장착/해금 플래그');
    // 타입 구분 없음: 반대 타입 카드에도 같은 아바타 장착 가능
    const crossCard = { id: cardId, star: Math.max(6, Number(normalFashion.requireStar || 0)), type: isJobFashion ? '일반' : '전직' };
    user.inventory.card.push(crossCard);
    assert.strictEqual(rpg.equipAvatarOnCard(user, crossCard, normalFashion.name), null, '반대 타입 카드 장착 성공');
    assert.strictEqual(crossCard.skin, normalFashion.name, '반대 타입 카드 skin 기록');
    assert.ok(rpg.getCardFashion(crossCard), '반대 타입 카드에서 getCardFashion 인식');
    rpg.equipAvatarOnCard(user, crossCard, '');

    // 6) removeUserAvatar: 해금 제거 + 장착 카드에서 스킨 해제 (거래 등록 시나리오)
    const removed = rpg.removeUserAvatar(user, normalFashion.name);
    assert.ok(removed && removed.name === normalFashion.name, '해금 제거 반환');
    assert.strictEqual(typeof card.skin, 'undefined', '등록 시 카드에서 스킨 해제');
    assert.strictEqual(rpg.hasAvatar(user, normalFashion.name), false, '해금 목록에서 제거');
    rpg.unlockAvatar(user, normalFashion.name, Number(removed.trades || 0));

    // 7) 마이그레이션: 전용 적용권 보유자만 한정 해금 + 티켓 회수, 미해금 스킨 일괄 해제
    const ticketId = items.findIndex(it => it && it.fashion && fashions.some(f => f && f.name == it.fashion && f.exclusive === true));
    assert.ok(ticketId >= 0, '전용 적용권 아이템 존재');
    const ticketFashion = items[ticketId].fashion;
    const migrUser = new rpg.RPGUser('아바타이전', '아바타이전-id');
    migrUser.save = async () => {};
    const rawData = JSON.parse(JSON.stringify(Object.assign({}, migrUser)));
    delete rawData.avatars;
    delete rawData.avatarMigrated;
    rawData.inventory.item.push({ id: ticketId, count: 1 });
    rawData.inventory.card.push({ id: 0, star: 6, type: '일반', skin: normalFashion.name }); // 미해금 스킨 → 해제되어야 함
    rawData.main_card = { id: 0, star: 6, type: '일반', skin: ticketFashion }; // 티켓 해금 대상 스킨 → 유지
    const loaded = new rpg.RPGUser('아바타이전', '아바타이전-id').load(rawData);
    loaded.save = async () => {};
    assert.strictEqual(loaded.avatarMigrated, true, '마이그레이션 완료 플래그');
    assert.strictEqual(rpg.hasAvatar(loaded, ticketFashion), true, '티켓 보유자 한정 해금');
    assert.strictEqual(rpg.getInventoryItemCount(loaded, ticketId), 0, '티켓 회수');
    assert.strictEqual(typeof loaded.inventory.card[0].skin, 'undefined', '미해금 스킨 해제');
    assert.strictEqual(loaded.main_card.skin, ticketFashion, '해금된 한정 스킨 유지');
    // 재로드 시 중복 실행 안 함 (idempotent)
    const reloaded = new rpg.RPGUser('아바타이전', '아바타이전-id').load(JSON.parse(JSON.stringify(Object.assign({}, loaded))));
    assert.strictEqual(rpg.getUserAvatars(reloaded).filter(a => a.name === ticketFashion).length, 1, '재로드 중복 해금 없음');

    // 8) 적용권 아이템 사용 차단 (데이터 상태와 무관하게 useItem이 거부해야 함)
    const legacyTicketId = items.findIndex(it => it && it.name === '패션 적용권');
    if (legacyTicketId >= 0) {
        const useUser = new rpg.RPGUser('아바타사용', '아바타사용-id');
        useUser.save = async () => {};
        useUser.need_character_card_select = false;
        rpg.addInventoryItem(useUser, legacyTicketId, 1);
        const reply = await rpg.useItem(useUser, '패션 적용권', 1);
        assert.ok(String(reply).includes('❌'), '패션 적용권 사용 차단: ' + reply);
        assert.strictEqual(useUser.pendingAction, null, 'pending 미생성');
        assert.strictEqual(rpg.getInventoryItemCount(useUser, legacyTicketId), 1, '아이템 미소모');
    }

    // 9) grantPackReward '아바타' 보상
    const rewardUser = new rpg.RPGUser('아바타보상', '아바타보상-id');
    rewardUser.save = async () => {};
    const summary = {};
    rpg.grantPackReward(rewardUser, { type: '아바타', fashion: normalFashion.name, count: 1 }, summary);
    assert.strictEqual(rpg.hasAvatar(rewardUser, normalFashion.name), true, '아바타 보상 해금');
    assert.ok(Object.keys(summary).some(key => key === 'avatar:' + normalFashion.name), '보상 요약 기록');

    // 10) 능력치만 적용 (card.statSkin)
    const statUser = new rpg.RPGUser('아바타스탯', '아바타스탯-id');
    statUser.save = async () => {};
    statUser.need_character_card_select = false;
    rpg.unlockAvatar(statUser, normalFashion.name, 0);
    const statCard = { id: cardId, star: Math.max(6, Number(normalFashion.requireStar || 0)), type: '일반' };
    statUser.main_card = statCard;
    assert.ok(String(rpg.applyAvatarStatsOnCard(statUser, statCard, '없는아바타')).includes('보유하지'), '미보유 능력치 적용 거부');
    if (Number(normalFashion.requireStar || 0) > 0) {
        const lowStatCard = { id: cardId, star: 0, type: '일반' };
        assert.ok(String(rpg.applyAvatarStatsOnCard(statUser, lowStatCard, normalFashion.name)).includes('성 이상'), '성급 미달 능력치 적용 거부');
    }
    assert.strictEqual(rpg.applyAvatarStatsOnCard(statUser, statCard, normalFashion.name), null, '능력치 적용 성공');
    assert.strictEqual(statCard.statSkin, normalFashion.name, 'statSkin 기록');
    assert.strictEqual(typeof statCard.skin, 'undefined', '외형(skin)은 변하지 않음');
    assert.strictEqual(rpg.getCardStatFashion(statCard).name, normalFashion.name, '스탯 소스는 statSkin');
    const hpWith = Number(rpg.calculateUserStats(statUser).hp || 0);
    delete statCard.statSkin;
    const hpWithout = Number(rpg.calculateUserStats(statUser).hp || 0);
    if (Number(normalFashion.option && normalFashion.option.stat && normalFashion.option.stat.hp || 0) > 0) {
        assert.ok(hpWith > hpWithout, '능력치만 적용 시 스탯 반영 (hp ' + hpWithout + ' → ' + hpWith + ')');
    }
    // 같은 아바타를 외형 장착하면 statSkin 중복 제거
    rpg.applyAvatarStatsOnCard(statUser, statCard, normalFashion.name);
    assert.strictEqual(rpg.equipAvatarOnCard(statUser, statCard, normalFashion.name), null, '외형 장착');
    assert.strictEqual(typeof statCard.statSkin, 'undefined', '외형 장착 시 statSkin 정리');
    // 해금 회수 시 statSkin도 해제
    rpg.equipAvatarOnCard(statUser, statCard, '');
    rpg.applyAvatarStatsOnCard(statUser, statCard, normalFashion.name);
    rpg.removeUserAvatar(statUser, normalFashion.name);
    assert.strictEqual(typeof statCard.statSkin, 'undefined', '해금 회수 시 statSkin 해제');
    // 능력치 적용 해제 (빈 이름)
    rpg.unlockAvatar(statUser, normalFashion.name, 0);
    rpg.applyAvatarStatsOnCard(statUser, statCard, normalFashion.name);
    assert.strictEqual(rpg.applyAvatarStatsOnCard(statUser, statCard, ''), null, '능력치 적용 해제');
    assert.strictEqual(typeof statCard.statSkin, 'undefined', '해제 후 statSkin 없음');

    const ehyu = require('../DB/RPGenius/CharacterCards.json').findIndex(c => c.name === '에휴에요');
    const swimmer = new rpg.RPGUser('수영장테스트', 'swim-test');
    for (const skin of ['수영장 파티', '고급 수영장 파티']) {
        rpg.unlockAvatar(swimmer, skin, 0);
        assert.match(rpg.equipAvatarOnCard(swimmer, { id: ehyu, star: 5, type: '일반' }, skin), /7성 이상/);
        for (const type of ['일반', '전직', '각성', '광폭']) {
            const target = { id: ehyu, star: 6, type };
            assert.strictEqual(rpg.applyAvatarStatsOnCard(swimmer, target, skin), null);
            assert.strictEqual(rpg.getCardStatFashion(target).name, skin);
            assert.strictEqual(rpg.equipAvatarOnCard(swimmer, target, skin), null);
            assert.strictEqual(rpg.getCardFashion(target).name, skin);
        }
    }

    console.log('avatar_system.test.js: 모든 검증 통과');
    process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
