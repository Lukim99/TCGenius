const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, PutCommand, UpdateCommand, GetCommand, DeleteCommand, BatchGetCommand, TransactWriteCommand, ScanCommand } = require('@aws-sdk/lib-dynamodb');
const fs = require('fs');
const tcgEquipment = require('./tcg_equipment_effects');
const path = require('path');
const crypto = require('crypto');
const { isDeepStrictEqual } = require('node:util');
const ragbot = require('./ragbot');
const transcendEquipment = require('./transcend_equipment');
const gear181 = require('./equipment_181');
const armorExpansion = require('./armor_expansion');
const combatEffects = require('./public/combat-effects.js');
const wisdomPuzzle = require('./wisdom_puzzle');
const paradise = require('./paradise');
const paradiseCharacters = require('./paradise_augments_characters');
const paradiseMechanics = require('./paradise_mechanics');
const paradiseFeatures = require('./paradise_features');
const paradisePower = require('./paradise_power');
const paradiseStones = require('./paradise_stones');
const paradiseRoutes = require('./paradise_routes');
const paradiseShieldHits = require('./paradise_shield_hits');
const paradisePrism = require('./paradise_prism');
const shopCatalog = require('./shop_catalog');
const midnightPost = require('./midnight_post');
const pointUsage = require('./point_usage');
const { measureWork, waitFor, instrumentDynamo } = require('./paradise_timing');
const { inventoryLocks: yutInventoryLocks } = require('./yut_event');
const { regularCardPackBaseChance } = require('./chuseok_event');
const { applyBlackWhite } = require('./reggiero');

const TARGET_CHANNEL_IDS = ['442097040687921', '18470462260425659', "18483114949710565", "18483115447101144", "18483115484530406", "18483115510764240"];
const TABLE_NAME = 'rpgenius_user';
const characterAccounts = require('./character_accounts');
const SID_TABLE_NAME = 'rpgenius_sid'; // senderId → accountId 매핑 (getRPGUserById 전체 스캔 제거용)
const MAIL_TABLE_NAME = 'rpgenius_mail'; // 메일 본문/선물 저장 (user.mail에는 id+읽음여부만)
const MAIL_GIFT_MAX = 5;                 // 메일당 최대 선물 슬롯
const MAIL_READ_TTL_MS = 3 * 24 * 60 * 60 * 1000; // 읽은 메일은 3일 뒤 삭제(선물 미수령 시 제외)
const MAIL_GOLD_FEE_RATE = 0.05;         // 골드/가넷 선물 수수료
const MAIL_GOLD_FEE_MIN = 5;             // 최소 수수료
const BLESSING_DAY_MS = 24 * 60 * 60 * 1000;
const BLESSING_DURATION_MS = 30 * BLESSING_DAY_MS;
const BLESSING_DEFINITIONS = Object.freeze({
    yusaeng: Object.freeze({ key: 'yusaeng', name: '유생의 축복', price: 1500, durationMs: BLESSING_DURATION_MS }),
    divine: Object.freeze({ key: 'divine', name: '신성한 유생의 축복', price: 2500, durationMs: BLESSING_DURATION_MS }),
    rukim: Object.freeze({ key: 'rukim', name: '루킴의 축복', price: 990, durationMs: BLESSING_DURATION_MS })
});
const DATA_TABLE_NAME = 'rpgenius_data';
const RPGENIUS_DATA_KEYS = ['Bundle', 'Coupon', 'Equipment', 'Item', 'Pack', 'Recipe', 'Shop', 'EliteState', 'Ices', 'Fashion', 'Auction', 'BuyOrder', 'Bait', 'ShopState', 'TradeLog', 'Patchnote', 'WorldBossState', 'VoteState', 'Pet', 'HotDealOverride', 'Logs', 'Ceil', 'Prob', 'PunchRank', 'PunchState', 'PointLogs', 'NameMatch', 'Banner', 'Capsule100', 'Quest', 'PointMine', 'Paradise', 'PersonalDraw', 'PeperoEvent', 'WinterExpress', 'MidnightPost'];
const VIEWMORE = '\u200e'.repeat(500);
const pendingChecks = {};
const CHARACTER_CARDS_PATH = path.join(__dirname, 'DB', 'RPGenius', 'CharacterCards.json');
const SKILLS_PATH = path.join(__dirname, 'DB', 'RPGenius', 'Skills.json');
const EQUIPMENT_PASSIVE_PATH = path.join(__dirname, 'DB', 'RPGenius', 'EquipmentPassive.json');
const ITEMS_PATH = path.join(__dirname, 'DB', 'RPGenius', 'Item.json');
const EQUIPMENT_PATH = path.join(__dirname, 'DB', 'RPGenius', 'Equipment.json');
const POTENTIAL_PATH = path.join(__dirname, 'DB', 'RPGenius', 'Potential.json');
const PACKS_PATH = path.join(__dirname, 'DB', 'RPGenius', 'Pack.json');
const BUNDLE_PATH = path.join(__dirname, 'DB', 'RPGenius', 'Bundle.json');
const RECIPE_PATH = path.join(__dirname, 'DB', 'RPGenius', 'Recipe.json');
const SHOP_PATH = path.join(__dirname, 'DB', 'RPGenius', 'Shop.json');
const COUPON_PATH = path.join(__dirname, 'DB', 'RPGenius', 'Coupon.json');
const FASHION_PATH = path.join(__dirname, 'DB', 'RPGenius', 'Fashion.json');
const BAIT_PATH = path.join(__dirname, 'DB', 'RPGenius', 'Bait.json');
const BASE_STAT_PATH = path.join(__dirname, 'DB', 'RPGenius', 'BaseStat.json');
const EXP_TABLE_PATH = path.join(__dirname, 'DB', 'RPGenius', 'ExpTable.json');
const DUNGEON_PATH = path.join(__dirname, 'DB', 'RPGenius', 'Dungeon.json');
const EXTRA_SKILLS_PATH = path.join(__dirname, 'DB', 'RPGenius', 'ExtraSkills.json');
const TITLES_PATH = path.join(__dirname, 'DB', 'RPGenius', 'titles.json');
const TITLE_IMAGE_PATH = path.join(__dirname, 'DB', 'RPGenius', 'ui', '칭호');
const WORLD_BOSS_PATH = path.join(__dirname, 'DB', 'RPGenius', 'WorldBoss.json');
const PETSET_PATH = path.join(__dirname, 'DB', 'RPGenius', 'PetSet.json');
const ORB_PATH = path.join(__dirname, 'DB', 'RPGenius', 'Orb.json');
const SPECTER_PATH = path.join(__dirname, 'DB', 'RPGenius', 'Specter.json');
const berserk = require('./berserk');
const specterEcho = require('./specter_echo');
const cardAwakening = require('./card_awakening');
const ilionCards = require('./ilion_cards');
const randoCharacters = require('./rando_characters');
const ehyu = require('./ehyu');
const combatShields = require('./combat_shields');
const WORLD_BOSS_DAILY_LIMIT = 2;
const WORLD_BOSS_VALOR_TOKEN_NAME = '용맹의 증표';
const WORLD_BOSS_VALOR_TOKEN_DAILY_LIMIT = 3;
const WORLD_BOSS_FORCE_DEFEAT_MS = 3 * 24 * 60 * 60 * 1000;
const WORLD_BOSS_SKILL_INTERVAL = 7000;
const ITEM_TYPE_ORDER = ['이벤트', '가챠', '번들', '사용', '소모품', '티켓', '미끼', '재료'];
const artifacts = require('./artifacts');
const EQUIPMENT_SINGLE_SLOTS = ['weapon', 'hat', 'armor', 'pants', 'shoes', 'support', 'artifact'];
const EQUIPMENT_TYPE_LABELS = { weapon: '무기', hat: '모자', armor: '갑옷', pants: '하의', shoes: '신발', accessory: '장신구', support: '보조', artifact: '아티팩트' };
const ELITE_KILL_REQUIREMENT = 100;
const BIG_LEVEL_DIFF_THRESHOLD = 30;
const BIG_LEVEL_DIFF_KILL_CAP = 50;
const NO_ITEM_DROP_LEVEL_DIFF = 100;
const DAILY_DUNGEON_KILL_TARGET = 5000;
const DAILY_DUNGEON_STAT_DIVISOR = 20;
const DAILY_DUNGEON_EFFECT_CHANCE = 0.5;
const DAILY_DUNGEON_EFFECT_DURATION_MS = 10 * 1000;
const DAILY_DUNGEON_LUCKY_CHANCE = 0.1;
const DAILY_DUNGEON_EFFECTS = ['fever', 'punch', 'hit'];
const REGULAR_HUNT_HP_MULTIPLIER = 0.9;
const REGULAR_MOB_STAT_MULTIPLIER = 0.9;
const HELL_PILLAR_MAX_HP = 2;
const hellFields = require('./hell_fields');
const randolandHell = hellFields['란도랜드2[H]'];
const clockMaster = randolandHell.rareElite;
const cocktail = require('./cocktail');
const HELL_INVITATION_COST = hellFields['부타게임[H]'].cost;
const EVENT_DICE_DROP_ITEM_NAME = '유생의 주사위';
const PUNCH_TOKEN_ITEM_NAME = '펀치기계 토큰';
const EVENT_DICE_END_TS = new Date('2026-07-10T23:59:00+09:00').getTime();
const AWAKENING_GEM_NAMES = ['용기의 보석', '희생의 보석', '투지의 보석', '권능의 보석', '지혜의 보석', '인내의 보석'];
// 광폭조합: 같은 캐릭터의 일반, 전직, 각성 카드 1장씩과 광폭의 결정 1개. 결정은 조각 100개로 제작한다(Recipe).
const BERSERK_CRYSTAL_NAME = '광폭의 결정';
const BERSERK_FRAGMENT_NAME = '광폭의 결정 조각';
const BERSERK_COMBINE_CRYSTALS = 1;
const BERSERK_FRAGMENT_DROP_CHANCE = 0.005;
const BERSERK_COMBINE_TYPES = ['일반', '전직', '각성'];
const FRAGMENT_TIERS = {
    low: {
        name: '하급 편린',
        chance: 0.005,
        minLevel: 1, maxLevel: 46,
        rewards: [
            { weight: 40, type: 'gold', amount: 10000 },
            { weight: 20, type: 'gold', amount: 20000 },
            { weight: 10, type: 'gold', amount: 50000 },
            { weight: 5,  type: 'gold', amount: 100000 },
            { weight: 5,  type: 'item', name: '5성 카드팩', count: 1 },
            { weight: 5,  type: 'item', name: '6성 카드팩', count: 1 },
            { weight: 15, type: 'item', name: '강화석', count: 1000 }
        ]
    },
    mid: {
        name: '중급 편린',
        chance: 0.003,
        minLevel: 51, maxLevel: 96,
        rewards: [
            { weight: 120,  type: 'gold', amount: 100000 },
            { weight: 50,  type: 'gold', amount: 200000 },
            { weight: 10,   type: 'gold', amount: 300000 },
            { weight: 2,   type: 'gold', amount: 500000 },
            { weight: 10,   type: 'item', name: '7성 카드팩', count: 1 },
            { weight: 2,   type: 'item', name: '8성 카드팩', count: 1 },
            { weight: 5, type: 'item', name: '지니어스의 열쇠', count: 10 },
            { weight: 1, type: 'item', name: '지니어스의 열쇠', count: 30 }
        ]
    },
    high: {
        name: '상급 편린',
        chance: 0.002,
        minLevel: 101, maxLevel: 140,
        rewards: [
            { weight: 140,  type: 'gold', amount: 200000 },
            { weight: 20,  type: 'item', name: '강화석', count: 3000 },
            { weight: 20,  type: 'gold', amount: 400000 },
            { weight: 12,   type: 'item', name: '지니어스의 열쇠', count: 10 },
            { weight: 4,   type: 'gold', amount: 600000 },
            { weight: 2,   type: 'item', name: '지니어스의 열쇠', count: 30 },
            { weight: 2,   type: 'gold', amount: 1000000 },
            { weight: 3, type: 'item', name: '8성 카드팩', count: 1 },
            { weight: 1, type: 'item', name: '9성 카드팩', count: 1 }
        ]
    },
    supreme: {
        name: '최상급 편린',
        chance: 0.002,
        minLevel: 141, maxLevel: Infinity,
        rewards: [
            { weight: 330, type: 'gold', amount: 1000000 },
            { weight: 150, type: 'gold', amount: 3000000 },
            { weight: 65, type: 'gold', amount: 5000000 },
            { weight: 15, type: 'gold', amount: 10000000 },
            { weight: 110, type: 'item', name: '상급 강화석', count: 30 },
            { weight: 60, type: 'item', name: '상급 강화석', count: 50 },
            { weight: 20, type: 'item', name: '상급 강화석', count: 100 },
            { weight: 55, type: 'card', display_star: 8, card_type: '일반' },
            { weight: 15, type: 'card', display_star: 8, card_type: '전직' },
            { weight: 20, type: 'card', display_star: 9, card_type: '일반' },
            { weight: 5, type: 'card', display_star: 9, card_type: '전직' },
            { weight: 50, type: 'item', name: '헬 초대장', count: 100 },
            { weight: 22, type: 'item', name: '헬 초대장', count: 300 },
            { weight: 10, type: 'item', name: '헬 초대장', count: 500 },
            { weight: 3, type: 'item', name: '헬 초대장', count: 1000 },
            { weight: 40, type: 'item', name: '헬 도전장', count: 50 },
            { weight: 18, type: 'item', name: '헬 도전장', count: 150 },
            { weight: 8, type: 'item', name: '헬 도전장', count: 250 },
            { weight: 2, type: 'item', name: '헬 도전장', count: 500 },
            { weight: 2, type: 'item', name: '초월 상자', count: 1 }
        ]
    }
};
const ELITE_ENCOUNTER_RATE = 0.1;
const ELITE_RESPAWN_COOLDOWN = 60 * 60 * 1000;
const TAXATION_GUN_NAME = '징수의 총';
const TAXATION_GUN_EXECUTE_THRESHOLD = 0.05;
const ATTENDANCE_STAMP_ITEM_ID = 71;
const ICE_HAMMER_ITEM_ID = 74;
const ICE_SUMMON_REWARDS = {
    '소': { chance: 0.9, gold: 5000 },
    '중': { chance: 0.7, gold: 10000 },
    '대': { chance: 0.4, gold: 25000 },
    '특대': { chance: 0.25, gold: 50000 }
};
const eliteFieldStates = {};
const worldBossStates = {};
const worldBossSkillTimers = {};
const worldBossChannels = {};
const activeFieldChannels = {};
const fieldIktaeBotTimers = {};
const FIELD_IKTAE_TICK_MS = 4000;
const FIELD_SUNATA_TICK_MS = 5000;
const FIELD_MARK_TICK_MS = 2000;
// 유저 닉네임 → 해당 유저가 명령을 보낼 때 쓰는 큐 키(senderId). 타이머 틱을 같은 큐에 묶어 경합을 막는 데 사용.
const fieldQueueKeys = {};
// 봇/보스 타이머 틱을 유저의 명령 큐에 합류시켜, 유저의 수동 공격과 동시에 실행되어 한쪽 갱신이 유실(씹힘)되는 것을 방지한다.
function enqueueFieldTick(userName, task) {
    return enqueueUserCommand(fieldQueueKeys[userName] || userName, task);
}

function startFieldIktaeBot(userName, trainingUser, intervalMs = FIELD_IKTAE_TICK_MS) {
    if (trainingUser) { const ticks = trainingUser.field.training.ticks || (trainingUser.field.training.ticks = {}); ticks.iktaeBot = Date.now() + FIELD_IKTAE_TICK_MS; return; }
    clearFieldIktaeBot(userName);
    fieldIktaeBotTimers[userName] = setInterval(() => enqueueFieldTick(userName, () => runFieldIktaeBotTick(userName)).catch(e => console.error('[iktaebot tick]', e.message)), intervalMs);
}

function ensureFieldIktaeBotTimer(user, channel) {
    if (!user || !user.field || user.field.training || !user.field.iktaeBot) return;
    if (channel) activeFieldChannels[user.name] = channel;
    if (fieldIktaeBotTimers[user.name]) return;
    startFieldIktaeBot(user.name, null, paradiseCharacters.iktaeInterval(user));
}

function clearFieldIktaeBot(userName) {
    if (fieldIktaeBotTimers[userName]) {
        clearInterval(fieldIktaeBotTimers[userName]);
        delete fieldIktaeBotTimers[userName];
    }
}

// ===== 필드 틱 이벤트 버퍼 — 채널이 없는 웹 프론트(H필드)가 소환수/지속 피해 틱을 데미지 표시·로그로 보여주기 위해 최근 틱을 보관한다 =====
const fieldTickEvents = {};
const fieldActionEffects = {};
function markTriggeredCombatEffect(extra, kind, name) {
    if (!extra || !kind || !name) return;
    if (!Array.isArray(extra.triggeredEffectIds)) extra.triggeredEffectIds = [];
    const effectId = combatEffects.id(kind, name);
    if (!extra.triggeredEffectIds.includes(effectId)) extra.triggeredEffectIds.push(effectId);
}
function storeFieldActionEffectIds(userName, effectIds, effectElement) {
    if (!userName) return;
    fieldActionEffects[userName] = { triggeredEffectIds: combatEffects.unique(effectIds || []), effectElement };
}
function drainFieldActionEffects(userName) {
    const effects = fieldActionEffects[userName] || { triggeredEffectIds: [] };
    delete fieldActionEffects[userName];
    return effects;
}
function drainFieldActionEffectIds(userName) {
    return drainFieldActionEffects(userName).triggeredEffectIds;
}
function getFieldPhaseForTick(user) {
    if (!user || !user.field) return null;
    if (user.field.hell) return user.field.phase == 'pillar' ? 'pillar' : 'elite';
    if (user.field.worldBoss) return 'worldBoss';
    if (user.field.dailyDungeon) return 'dailyDungeon';
    return user.field.elite ? 'elite' : 'normal';
}
function getFieldTargetHpForTick(user) {
    const field = user && user.field;
    if (!field || !field.elite || typeof field.elite.hp == 'undefined') return null;
    return Number(field.elite.hp || 0);
}
function getRegularFieldKillCountForTick(user) {
    const field = user && user.field;
    if (!field || field.hell || field.worldBoss) return null;
    return Number(field.killCount || 0);
}
const combatAmounts = require('./public/combat-amounts');
function parseFieldTickDamage(message) {
    return combatAmounts.hits(message).reduce((sum, hit) => sum + hit.damage, 0);
}
function captureFieldTickState(user) {
    const context = getFieldCombatContext(user);
    return {
        fieldName: user && user.field && user.field.name || null,
        phase: getFieldPhaseForTick(user),
        targetKey: context && !context.error ? getFieldCombatTargetKey(user, context) : null,
        targetHp: getFieldTargetHpForTick(user),
        killCount: getRegularFieldKillCountForTick(user),
        gold: Number(user && user.gold || 0),
        cardCount: (user && user.inventory && user.inventory.card || []).length,
        equipmentCount: (user && user.inventory && user.inventory.equipment || []).length,
        itemCounts: new Map(user && user.inventory && Array.isArray(user.inventory.item)
            ? user.inventory.item.map(item => [Number(item.id), Number(item.count || 0)]) : [])
    };
}
function getFieldTickRewards(user, before, message) {
    if (!user || !before) return [];
    const rewards = [];
    const exp = String(message || '').split(/\r?\n/).reduce((total, line) => {
        const match = line.match(/^- XP\s+\+?([\d,]+)/);
        return total + (match ? Number(match[1].replace(/,/g, '')) : 0);
    }, 0);
    const gold = Math.max(0, Number(user.gold || 0) - Number(before.gold || 0));
    if (exp > 0) rewards.push({ kind: 'exp', name: '경험치', count: exp });
    if (gold > 0) rewards.push({ kind: 'currency', name: '골드', count: gold });
    const items = getDataCache('Item', []);
    const currentItems = user.inventory && Array.isArray(user.inventory.item) ? user.inventory.item : [];
    currentItems.forEach(item => {
        const itemId = Number(item.id);
        const gained = Number(item.count || 0) - Number(before.itemCounts.get(itemId) || 0);
        if (gained <= 0) return;
        rewards.push({ kind: 'item', itemId, name: items[itemId] && items[itemId].name || '알 수 없는 아이템', count: gained });
    });
    (user.inventory && user.inventory.card || []).slice(before.cardCount || 0).forEach(card => {
        rewards.push({ kind: 'card', card: { ...card }, name: formatUserCard(card), count: 1 });
    });
    (user.inventory && user.inventory.equipment || []).slice(before.equipmentCount || 0).forEach(equipment => {
        const data = getEquipmentData(equipment.type, equipment.id);
        if (data) rewards.push({ kind: 'equipment', equipment: { ...equipment }, name: data.name, rarity: data.rarity, count: 1 });
    });
    return rewards;
}
function pushFieldTickEvent(userName, source, before, user, damageOverride, message, summonHit) {
    before = before || {};
    const hpAfter = getFieldTargetHpForTick(user);
    const damage = typeof damageOverride == 'number' ? damageOverride : (before.targetHp == null ? null : Math.max(0, before.targetHp - (hpAfter == null ? 0 : hpAfter)));
    const killCountAfter = getRegularFieldKillCountForTick(user);
    const killedCount = before.killCount == null || killCountAfter == null ? 0 : Math.max(0, killCountAfter - before.killCount);
    const phaseAfter = getFieldPhaseForTick(user);
    const sameField = !!before.fieldName && !!(user && user.field) && user.field.name == before.fieldName;
    const list = fieldTickEvents[userName] || (fieldTickEvents[userName] = []);
    list.push({
        at: Date.now(), fieldName: before.fieldName, source, damage: summonHit?.damage ?? damage, killedCount,
        hits: summonHit?.hits, effectElement: summonHit?.effectElement,
        message: before.phase == 'worldBoss' || source == '무한홀덤덱' ? message : undefined,
        defeated: (before.phase == 'dailyDungeon' || before.phase == 'worldBoss') && !sameField && Number(user.hp || 0) <= 1,
        bossDefeated: before.phase == 'worldBoss' && !sameField && Number(getWorldBossState(before.fieldName).hp || 0) <= 0,
        phaseBefore: before.phase, phaseAfter,
        phaseChanged: sameField && before.phase != phaseAfter,
        eliteEncountered: sameField && before.phase == 'normal' && phaseAfter == 'elite',
        eliteName: sameField && phaseAfter == 'elite' ? user.field.eliteVariant : undefined,
        eliteDefeated: sameField && before.phase == 'elite' && phaseAfter == 'normal',
        cleared: before.phase == 'dailyDungeon' && !sameField && /일일 던전 클리어/.test(String(message)),
        lucky: before.phase == 'dailyDungeon' && /럭키 타임!/.test(String(message)),
        rewards: getFieldTickRewards(user, before, message)
    });
    if (list.length > 30) list.splice(0, list.length - 30);
}
function clearFieldTickEvents(userName) {
    delete fieldTickEvents[userName];
}
function drainFieldTickEvents(userName) {
    const list = fieldTickEvents[userName] || [];
    clearFieldTickEvents(userName);
    return list;
}

async function runFieldIktaeBotTick(userName, trainingUser) {
    const user = trainingUser || await getRPGUserByName(userName);
    const channel = activeFieldChannels[userName] || worldBossChannels[userName];
    if (!user || !user.field || !user.field.iktaeBot) { clearFieldIktaeBot(userName); return; }
    if (Date.now() > user.field.iktaeBot.expired_at || user.field.iktaeBot.hp <= 0) {
        user.field.iktaeBot = null;
        clearFieldIktaeBot(userName);
        if (!trainingUser) await user.save();
        return;
    }
    const context = getFieldCombatContext(user);
    if (context.error) return;
    if (context.type == 'hell' && context.phase == 'pillar') return;
    const stats = calculateUserStats(user);
    const botDamage = Math.max(1, Math.round(Number(stats.atk || 0) * user.field.iktaeBot.atkMul));
    const summonHit = {};
    const extra = { summonHit, isSkill: true, isBotAutoAttack: true, summonAttack: true, disableEquipmentBonusDamage: true, hitCount: 1, attackElement: getAttackElement(user, null, stats, context) }; // 소환수 자동공격은 단일 타격 (파티와 동일; 플레이어 연격 미적용)
    const lines = [];
    const tickBefore = captureFieldTickState(user);
    if (context.type == 'training') {
        const result = buildTrainingHuntResult(user, context.dungeon, botDamage, extra);
        lines.push(result);
    } else if (context.type == 'hell') {
        lines.push(buildEliteHuntResult(user, context.dungeon, botDamage, extra));
    } else if (context.type == 'worldBoss') {
        const result = dealDamageToWorldBoss(user, context.boss, botDamage, extra);
        lines.push('🤖 익테봇 자동 공격! ' + context.boss.name + '에게 ' + combatAmounts.exact(result.damage) + (result.isCritical ? ' 치명타' : '') + ' 피해를 입혔습니다!');
        resolveBlackCurtainDamageRetaliation(user, context.boss, result, lines);
        if (Number(result.after) <= 0) await finalizeWorldBossDefeat(user, context.boss, lines);
        else defeatWorldBossPlayer(user, context.boss, lines);
    } else if (context.type == 'elite') {
        const result = buildEliteHuntResult(user, context.dungeon, botDamage, extra);
        lines.push(result);
    } else {
        const result = buildHuntResult(user, context.dungeon, botDamage, extra);
        lines.push(result);
    }
    pushFieldTickEvent(userName, '익테봇', tickBefore, user, undefined, lines.join('\n'), summonHit);
    if (!trainingUser) await user.save({ defer: true });
    if (channel && lines.length > 0) channel.sendChat(lines.join('\n'));
}

// ===== 수나타 소환 (이익태 전직 궁극기) — 체력 없는 공격 전용 소환 =====
const fieldSunataTimers = {};
function startFieldSunata(userName, trainingUser) {
    if (trainingUser) { const ticks = trainingUser.field.training.ticks || (trainingUser.field.training.ticks = {}); ticks.sunata = Date.now() + FIELD_SUNATA_TICK_MS; return; }
    clearFieldSunata(userName);
    fieldSunataTimers[userName] = setInterval(() => enqueueFieldTick(userName, () => runFieldSunataTick(userName)).catch(e => console.error('[sunata tick]', e.message)), FIELD_SUNATA_TICK_MS);
}
function ensureFieldSunataTimer(user, channel) {
    if (!user || !user.field || user.field.training || !user.field.sunata) return;
    if (channel) activeFieldChannels[user.name] = channel;
    if (fieldSunataTimers[user.name]) return;
    startFieldSunata(user.name);
}
function clearFieldSunata(userName) {
    if (fieldSunataTimers[userName]) {
        clearInterval(fieldSunataTimers[userName]);
        delete fieldSunataTimers[userName];
    }
}
async function runFieldSunataTick(userName, trainingUser) {
    const user = trainingUser || await getRPGUserByName(userName);
    const channel = activeFieldChannels[userName] || worldBossChannels[userName];
    if (!user || !user.field || !user.field.sunata) { clearFieldSunata(userName); return; }
    if (Date.now() > user.field.sunata.expired_at) {
        user.field.sunata = null;
        clearFieldSunata(userName);
        if (!trainingUser) await user.save();
        const ch = activeFieldChannels[userName] || worldBossChannels[userName];
        if (ch) ch.sendChat('🎵 수나타의 소환이 종료되었습니다.');
        return;
    }
    const context = getFieldCombatContext(user);
    if (context.error) return;
    if (context.type == 'hell' && context.phase == 'pillar') return;
    const stats = calculateUserStats(user);
    const dmg = Math.max(1, Math.round(Number(stats.atk || 0) * Number(user.field.sunata.atkMul || 0)));
    const summonHit = {};
    const extra = { summonHit, isSkill: true, isBotAutoAttack: true, summonAttack: true, disableEquipmentBonusDamage: true, hitCount: 1, attackElement: getAttackElement(user, null, stats, context) }; // 소환수 자동공격은 단일 타격 (파티와 동일; 플레이어 연격 미적용)
    const lines = [];
    const tickBefore = captureFieldTickState(user);
    if (context.type == 'training') {
        const result = buildTrainingHuntResult(user, context.dungeon, dmg, extra);
        lines.push(result);
    } else if (context.type == 'hell') {
        lines.push(buildEliteHuntResult(user, context.dungeon, dmg, extra));
    } else if (context.type == 'worldBoss') {
        const result = dealDamageToWorldBoss(user, context.boss, dmg, extra);
        lines.push('🎵 수나타 공격! ' + context.boss.name + '에게 ' + combatAmounts.exact(result.damage) + (result.isCritical ? ' 치명타' : '') + ' 피해를 입혔습니다!');
        resolveBlackCurtainDamageRetaliation(user, context.boss, result, lines);
        if (Number(result.after) <= 0) await finalizeWorldBossDefeat(user, context.boss, lines);
        else defeatWorldBossPlayer(user, context.boss, lines);
    } else if (context.type == 'elite') {
        lines.push(buildEliteHuntResult(user, context.dungeon, dmg, extra));
    } else {
        const result = buildHuntResult(user, context.dungeon, dmg, extra);
        lines.push(result);
    }
    pushFieldTickEvent(userName, '수나타', tickBefore, user, undefined, lines.join('\n'), summonHit);
    if (!trainingUser) await user.save({ defer: true });
    if (channel && lines.length > 0) channel.sendChat(lines.join('\n'));
}
const fieldMarkTimers = {};
function startFieldMark(userName, trainingUser) {
    if (trainingUser) { const ticks = trainingUser.field.training.ticks || (trainingUser.field.training.ticks = {}); ticks.mark = Date.now() + FIELD_MARK_TICK_MS; return; }
    clearFieldMark(userName);
    fieldMarkTimers[userName] = setInterval(() => enqueueFieldTick(userName, () => runFieldMarkTick(userName)).catch(e => console.error('[mark tick]', e.message)), FIELD_MARK_TICK_MS);
}
function ensureFieldMarkTimer(user, channel) {
    if (!user || !user.field || user.field.training || !user.field.mark) return;
    if (channel) activeFieldChannels[user.name] = channel;
    if (fieldMarkTimers[user.name]) return;
    startFieldMark(user.name);
}
function clearFieldMark(userName) {
    if (fieldMarkTimers[userName]) {
        clearInterval(fieldMarkTimers[userName]);
        delete fieldMarkTimers[userName];
    }
}
async function runFieldMarkTick(userName, trainingUser) {
    const user = trainingUser || await getRPGUserByName(userName);
    const channel = activeFieldChannels[userName] || worldBossChannels[userName];
    if (!user || !user.field || !user.field.mark) { clearFieldMark(userName); return; }
    if (Date.now() > user.field.mark.expired_at) {
        user.field.mark = null;
        clearFieldMark(userName);
        if (!trainingUser) await user.save();
        const ch = activeFieldChannels[userName] || worldBossChannels[userName];
        if (ch) ch.sendChat('✍️ 유서새김의 표식이 사라졌습니다.');
        return;
    }
    const context = getFieldCombatContext(user);
    if (context.error) return;
    if (context.type == 'hell' && context.phase == 'pillar') return;
    const dmg = Math.max(1, Math.round(Number(user.field.mark.dot || 0)));
    const extra = { isBotAutoAttack: true, summonAttack: true, disableEquipmentBonusDamage: true, hitCount: 1, attackElement: getAttackElement(user, null, undefined, context) }; // 지속 피해 틱은 단일 타격 (파티와 동일)
    if (paradiseMechanics.active(user)) Object.assign(extra, { dotAttack: true, paradiseDot: true, skillName: '유서새김' });
    const lines = [];
    const tickBefore = captureFieldTickState(user);
    let tickDamage;
    if (context.type == 'training') {
        const result = buildTrainingHuntResult(user, context.dungeon, dmg, extra);
        lines.push(result);
        tickDamage = parseFieldTickDamage(result);
    } else if (context.type == 'hell') {
        lines.push(buildEliteHuntResult(user, context.dungeon, dmg, extra));
    } else if (context.type == 'worldBoss') {
        const result = dealDamageToWorldBoss(user, context.boss, dmg, extra);
        tickDamage = Number(result.damage || 0);
        lines.push('✍️ 유서새김 지속 피해! ' + context.boss.name + '에게 ' + combatAmounts.exact(result.damage) + ' 피해를 입혔습니다!');
        resolveBlackCurtainDamageRetaliation(user, context.boss, result, lines);
        if (Number(result.after) <= 0) await finalizeWorldBossDefeat(user, context.boss, lines);
        else defeatWorldBossPlayer(user, context.boss, lines);
    } else if (context.type == 'elite') {
        lines.push(buildEliteHuntResult(user, context.dungeon, dmg, extra));
    } else {
        const result = buildHuntResult(user, context.dungeon, dmg, extra);
        lines.push(result);
        tickDamage = parseFieldTickDamage(result);
    }
    pushFieldTickEvent(userName, '유서새김', tickBefore, user, tickDamage, lines.join('\n'));
    if (!trainingUser) await user.save({ defer: true });
    if (channel && lines.length > 0) channel.sendChat(lines.join('\n'));
}

const fieldEquipmentDotTimers = {};
function ensureFieldEquipmentDotTimer(user, channel) {
    if (paradisePower.context(user)) return;
    if (!user || !user.field || user.field.training) return;
    const deckStage = getIlionWeaponStage(user, '무한홀덤덱');
    const state = deckStage ? getEquipmentCombatState(user) : user.field.equipmentState || {};
    if (!deckStage && !user.field.rage?.name && !user.field.specterEchoes && !paradiseMechanics.hasTicks(user) && !user.field.kino?.dot && !state.burn && !state.hellfire && !state.judgment && !state.dragonRegen && !(Array.isArray(state.shadowQueue) && state.shadowQueue.length > 0)) return;
    if (deckStage) ilionCards.autoDrawAt(user.field, deckStage, Number(user.field.enteredAt || Date.now()));
    if (channel) activeFieldChannels[user.name] = channel;
    if (fieldEquipmentDotTimers[user.name]) return;
    fieldEquipmentDotTimers[user.name] = setInterval(() => enqueueFieldTick(user.name, () => runFieldEquipmentDotTick(user.name)).catch(e => console.error('[equipment dot tick]', e.message)), 200);
}
function clearFieldEquipmentDotTimer(userName) {
    if (!fieldEquipmentDotTimers[userName]) return;
    clearInterval(fieldEquipmentDotTimers[userName]);
    delete fieldEquipmentDotTimers[userName];
}
async function runFieldEquipmentDotTick(userName, trainingUser) {
    const user = trainingUser || await getRPGUserByName(userName);
    const resources = paradise.getResources(user);
    const channel = activeFieldChannels[userName] || worldBossChannels[userName];
    const deckStage = getIlionWeaponStage(user, '무한홀덤덱');
    const state = user && user.field && (deckStage ? getEquipmentCombatState(user) : user.field.equipmentState);
    if (!user || !user.field || !state || (!deckStage && !user.field.rage?.name && !user.field.specterEchoes && !paradiseMechanics.hasTicks(user) && !user.field.kino?.dot && !state.burn && !state.hellfire && !state.judgment && !state.dragonRegen && !(Array.isArray(state.shadowQueue) && state.shadowQueue.length > 0))) { clearFieldEquipmentDotTimer(userName); return; }
    const context = getFieldCombatContext(user);
    if (context.error) { clearFieldEquipmentDotTimer(userName); return; }
    const tickTargetKey = getFieldCombatTargetKey(user, context);
    const now = Date.now();
    const pending = paradiseMechanics.takeTicks(user, now);
    if (user.field.rage?.name) for (const hit of berserk.ticks(calculateUserStats(user), user.field, getFieldBerserkTarget(user.field, tickTargetKey), now)) {
        pending.push({ ...hit, rageHit: true, element: hit.element || null });
    }
    const echoCount = user.field.specterEchoes?.length || 0;
    if (echoCount) {
        for (const hit of specterEcho.take(user.field, getSpecterTarget(user.field, tickTargetKey), now))
            pending.push({ ...hit, specterHit: true });
    }
    const ilionBefore = captureFieldTickState(user);
    const drawn = ilionCards.tick(user.field, user.field.skillCooldowns, deckStage, getIlionWeaponStage(user, '어머니의 마음'), Number(user.field.enteredAt || now), now, undefined, calculateCardSlotEffects(user));
    if (drawn) {
        tcgEquipment.record(state, '무한홀덤덱');
        tcgEquipment.outsideAttack(state, extra => activateFieldTcg(user, extra));
        let message = drawn.text;
        if (Number(user.field.ilion.balanceHits || 0) > 0) message += '\n' + await applyFieldDamageAction(user, context, 0,
            { cardDamage: true, dotAttack: true, disableEquipmentBonusDamage: true, notice: drawn.text, triggeredEffectIds: ['equipment:무한홀덤덱'] }, 'card', null);
        pushFieldTickEvent(userName, '무한홀덤덱', ilionBefore, user, parseFieldTickDamage(message), message);
    }
    const sprayRate = user.field.kino?.dot?.rate;
    const sprayStats = sprayRate != null ? calculateUserStats(user) : null;
    const sprayTicks = sprayStats ? randoCharacters.sprayTicks(sprayStats, user.field, tickTargetKey, now) : 0;
    for (let i = 0; i < sprayTicks; i++) pending.push({ label: '카스 살포', rawDamage: Math.round(sprayStats.atk * sprayRate * (1 + Number(sprayStats.dotDamage || 0))), element: getAttackElement(user, findUsableSkill(user, '카스 살포')?.skill, sprayStats, context) });
    if (!drawn && echoCount === (user.field.specterEchoes?.length || 0) && !pending.length && !state.burn && !state.hellfire && !state.judgment && !state.dragonRegen && !(Array.isArray(state.shadowQueue) && state.shadowQueue.length)) return;
    if (Array.isArray(state.shadowQueue) && state.shadowQueue.length > 0) {
        const currentTargetKey = getFieldCombatTargetKey(user, context);
        const waiting = [];
        for (const shadow of state.shadowQueue) {
            if (now < Number(shadow.dueAt || 0)) waiting.push(shadow);
            else if (shadow.targetKey == currentTargetKey && !(context.type == 'hell' && context.phase == 'pillar')) pending.push({ label: '그림자 공격', rawDamage: Number(shadow.damage || 0), precalculated: true });
        }
        state.shadowQueue = waiting;
    }
    if (state.judgment && now >= Number(state.judgment.expiresAt || 0)) {
        const currentTargetKey = getFieldCombatTargetKey(user, context);
        if (state.judgment.targetKey === currentTargetKey && !(context.type == 'hell' && context.phase == 'pillar')) {
            const stats = calculateUserStats(user);
            const defenderStats = context.type == 'worldBoss'
                ? getWorldBossDefenderStats(context.boss)
                : getCombatStats(context.dungeon && ((context.type == 'normal' || context.type == 'dailyDungeon' || context.type == 'training') ? context.dungeon : context.dungeon.elite));
            const lightMul = getElementDamageMultiplier('명', stats, defenderStats);
            const damage = Math.max(1, Math.round(Number(state.judgment.damage || 0) * .05 * lightMul));
            if (Number(state.judgment.damage || 0) > 0) pending.push({ label: '심판 폭발', rawDamage: damage, precalculated: true, element: '명' });
        }
        delete state.judgment;
    }
    for (const key of ['burn', 'hellfire']) {
        const dot = state[key];
        if (!dot) continue;
        let ticks = 0;
        while (Number(dot.nextTickAt || 0) <= now && Number(dot.nextTickAt || 0) <= Number(dot.expiredAt || 0)) {
            ticks++;
            dot.nextTickAt = Number(dot.nextTickAt || 0) + Number(dot.intervalMs || 2000);
        }
        if (ticks > 0 && !(context.type == 'hell' && context.phase == 'pillar')) {
            for (let tick = 0; tick < ticks; tick++) pending.push({ label: key == 'burn' ? '화상' : '겁화', rawDamage: Number(dot.tickDamage || 0) });
        }
        if (now >= Number(dot.expiredAt || 0) && Number(dot.nextTickAt || 0) > Number(dot.expiredAt || 0)) {
            if (key == 'burn' && getEquippedSetCount(user, '잿불의 장송곡') >= 4 && !(context.type == 'hell' && context.phase == 'pillar')) {
                const stats = calculateUserStats(user);
                pending.push({ label: '장송곡 폭발', rawDamage: Number(stats.atk || 0) });
            }
            delete state[key];
        }
    }
    const lines = [];
    if (state.dragonRegen) {
        const regen = state.dragonRegen;
        let healTicks = 0;
        while (regen.ticksLeft > 0 && Number(regen.nextTickAt || 0) <= now) {
            healTicks++;
            regen.ticksLeft--;
            regen.nextTickAt = Number(regen.nextTickAt || 0) + 1000;
        }
        if (healTicks > 0) {
            const stats = calculateUserStats(user);
            const maxHp = Number(stats.hp || 0);
            const beforeHp = typeof resources.hp == 'undefined' ? maxHp : Number(resources.hp || 0);
            resources.hp = Math.min(maxHp, beforeHp + applyRecoveryEfficiency(maxHp * IMMORTAL_DRAGON_ARMOR_REGEN_HP_PCT * healTicks, user, stats));
            const recovered = resources.hp - beforeHp;
            if (recovered > 0) lines.push('🔥 불굴 효과로 HP +' + comma(recovered) + ' 회복 (' + comma(resources.hp) + '/' + comma(maxHp) + ')');
        }
        if (regen.ticksLeft <= 0) delete state.dragonRegen;
    }
    for (const effect of pending) {
        if (!user.field) break;
        const effectContext = getFieldCombatContext(user);
        if (effectContext.error || getFieldCombatTargetKey(user, effectContext) !== tickTargetKey) break;
        if (effect.specterHit && effect.target !== getSpecterTarget(user.field, tickTargetKey)) continue;
        const extra = { hitCount: 1, disableCritical: true, disableEquipmentBonusDamage: true, summonAttack: true, dotAttack: true, isBotAutoAttack: true, attackElement: effect.label === '카스 살포' || effect.element === null ? effect.element : effect.element || (effect.precalculated ? '암' : '화'), precalculatedDamage: !!effect.precalculated, skillName: effect.label === '카스 살포' ? effect.label : null };
        if (effect.rageHit) Object.assign(extra, { disableCritical: !!effect.extra?.dotAttack, dotAttack: false, summonAttack: false }, effect.extra,
            { rageHit: true, isSkill: true, skillName: effect.label, rageCue: effect.cue });
        if (effect.specterHit) Object.assign(extra, { specterHit: true, disableCritical: false, dotAttack: false, summonAttack: false, isBotAutoAttack: false, isSkill: true, skillName: effect.label });
        if (effect.summon) { extra.paradiseSummon = true; extra.skillName = effect.label; }
        if (effect.paradiseDot || ['카스 살포', '화상', '겁화'].includes(effect.label)) { extra.paradiseDot = true; extra.skillName = effect.label; }
        const tickBefore = captureFieldTickState(user);
        let tickDamage;
        let effectMessage = '';
        if (effectContext.type == 'training') {
            effectMessage = buildTrainingHuntResult(user, effectContext.dungeon, effect.rawDamage, extra);
            lines.push(effectMessage);
            tickDamage = parseFieldTickDamage(effectMessage);
        } else if (effectContext.type == 'worldBoss') {
            const result = dealDamageToWorldBoss(user, effectContext.boss, effect.rawDamage, extra);
            tickDamage = Number(result.damage || 0);
            effectMessage = '🔥 ' + effect.label + '! ' + effectContext.boss.name + '에게 ' + comma(result.damage) + ' 피해';
            lines.push(effectMessage);
            resolveBlackCurtainDamageRetaliation(user, effectContext.boss, result, lines);
            if (Number(result.after) <= 0) await finalizeWorldBossDefeat(user, effectContext.boss, lines);
            else defeatWorldBossPlayer(user, effectContext.boss, lines);
        } else if (effectContext.type == 'hell') {
            effectMessage = buildEliteHuntResult(user, effectContext.dungeon, effect.rawDamage, extra);
            lines.push(effectMessage);
        } else if (effectContext.type == 'elite') {
            effectMessage = buildEliteHuntResult(user, effectContext.dungeon, effect.rawDamage, extra);
            lines.push(effectMessage);
        }
        else {
            const result = buildHuntResult(user, effectContext.dungeon, effect.rawDamage, extra);
            effectMessage = result;
            lines.push(effectMessage);
            tickDamage = parseFieldTickDamage(result);
        }
        pushFieldTickEvent(userName, String(berserk.cueName(effect) || '장비 효과'), tickBefore, user, tickDamage, effectMessage);
    }
    if (!deckStage && !user.field?.rage?.name && !user.field?.specterEchoes && !paradiseMechanics.hasTicks(user) && !user.field?.kino?.dot && !state.burn && !state.hellfire && !state.judgment && !(Array.isArray(state.shadowQueue) && state.shadowQueue.length > 0)) clearFieldEquipmentDotTimer(userName);
    if (!trainingUser) await user.save({ defer: true });
    if (channel && lines.length > 0) channel.sendChat(lines.join('\n'));
}

async function tickTrainingCombat(user) {
    if (!user.field || !user.field.training) return;
    const now = Date.now(), ticks = user.field.training.ticks || (user.field.training.ticks = {});
    for (const [key, interval, run] of [['iktaeBot', FIELD_IKTAE_TICK_MS, runFieldIktaeBotTick], ['sunata', FIELD_SUNATA_TICK_MS, runFieldSunataTick], ['mark', FIELD_MARK_TICK_MS, runFieldMarkTick]]) {
        if (!user.field[key]) { delete ticks[key]; continue; }
        if (!ticks[key]) ticks[key] = now + interval;
        if (now >= ticks[key]) { ticks[key] = now + interval; await run(user.name, user); }
    }
    await runFieldEquipmentDotTick(user.name, user);
}
const commandQueues = {};
const userCommandContext = new (require('node:async_hooks').AsyncLocalStorage)();
const petShortcutCache = {};
const commandSpamStates = {};
const COMMAND_SPAM_WINDOW_MS = 1000;
const COMMAND_SPAM_LIMIT = 4;
const COMMAND_SPAM_BLOCK_MS = 10 * 60 * 1000;

const dynamoClient = new DynamoDBClient({
    region: 'ap-northeast-2',
    credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID,
        secretAccessKey: process.env.AWS_SECRET_KEY_ID,
        sessionToken: process.env.AWS_SESSION_TOKEN
    }
});
const docClient = DynamoDBDocumentClient.from(dynamoClient);
instrumentDynamo(dynamoClient);

const rpgeniusDataCache = {};
const shopCatalogSnapshots = new WeakMap();
let rpgeniusDataLoadPromise = null;

function normalizeQuestData(data) {
    if (!Array.isArray(data)) return data;
    return data.map(def => def && typeof def == 'object'
        ? Object.assign({}, def, { maxLevel: Math.min(300, Math.max(1, Number(def.maxLevel) || 1)) })
        : def);
}

async function loadRpgeniusDataEntry(key, options) {
    const res = await docClient.send(new GetCommand({ TableName: DATA_TABLE_NAME, Key: { key: key }, ...(key == 'Shop' || key === 'Item' || options && options.consistentRead ? { ConsistentRead: true } : {}) }));
    if (res && res.Item && typeof res.Item.data != 'undefined') {
        let data = res.Item.data;
        if (key == 'Equipment') data = transcendEquipment.applyEquipmentBalancePatch(data);
        else if (key == 'Quest') data = normalizeQuestData(data);
        rpgeniusDataCache[key] = data;
        return true;
    }
    return false;
}

async function saveRpgeniusDataEntry(key, data, options) {
    if (!RPGENIUS_DATA_KEYS.includes(key)) throw new Error('허용되지 않은 키: ' + key);
    if (key === 'Item' && (!Array.isArray(data) || data.some(item => item && item.accountScope !== undefined && !['account', 'character'].includes(item.accountScope)))) {
        throw Object.assign(new Error('아이템 귀속을 계정귀속 또는 캐릭터귀속으로 지정해주세요.'), { status: 400 });
    }
    if (key === 'PersonalDraw') require('./personal_draw_event').validateConfig(data);
    if (key === 'Paradise') { const error = paradise.validateConfig(data); if (error) throw new Error(error); }
    if (key == 'Quest' && Array.isArray(data) && data.some(def => def && (def.rewards || []).some(reward => reward && reward.type == '레이드해금' && getRaidRewardName(reward.raid_id) == '알 수 없는 레이드'))) throw new Error('해금할 레이드 설정을 확인해주세요.');
    if (key == 'Shop') {
        const conflict = () => Object.assign(new Error('상점 정보가 변경되었습니다. 다시 불러온 뒤 저장해주세요.'), { status: 409 });
        let previous = shopCatalogSnapshots.get(data);
        if (!previous) {
            if (!options || !options.revision) throw conflict();
            await loadRpgeniusDataEntry('Shop');
            previous = rpgeniusDataCache.Shop || {};
            if (shopCatalog.shopCatalogRevision(shopCatalog.readShopCatalog(previous)) != options.revision) throw conflict();
        }
        shopCatalog.validateShopCatalog(data, shopCatalog.readShopCatalog(previous), getDataCache('Equipment', {}));
        try {
            await docClient.send(new PutCommand({
                TableName: DATA_TABLE_NAME, Item: { key, data },
                ConditionExpression: '#data = :previous',
                ExpressionAttributeNames: { '#data': 'data' }, ExpressionAttributeValues: { ':previous': previous }
            }));
        } catch (error) {
            if (error.name == 'ConditionalCheckFailedException') throw conflict();
            throw error;
        }
        rpgeniusDataCache.Shop = structuredClone(data);
        shopCatalogSnapshots.set(data, structuredClone(data));
        return true;
    }
    const normalizedData = key == 'Quest' ? normalizeQuestData(data) : data;
    const put = { TableName: DATA_TABLE_NAME, Item: { key, data: normalizedData } };
    if (key === 'Item' && options) {
        const previous = rpgeniusDataCache.Item;
        if (!previous || options.revision !== shopCatalog.shopCatalogRevision(previous)) throw Object.assign(new Error('아이템 목록이 변경되었습니다. 다시 불러와주세요.'), { status: 409 });
        if (previous.some((item, index) => data[index] && characterAccounts.isAccountItem(item) !== characterAccounts.isAccountItem(data[index]))) {
            await initUserCache();
            await getCharacterStore().settleInventoryScopes();
        }
        Object.assign(put, { ConditionExpression: '#data = :previous', ExpressionAttributeNames: { '#data': 'data' }, ExpressionAttributeValues: { ':previous': previous } });
    }
    try { await docClient.send(new PutCommand(put)); }
    catch (error) {
        if (key === 'Item' && error.name === 'ConditionalCheckFailedException') throw Object.assign(new Error('아이템 목록이 변경되었습니다. 다시 불러와주세요.'), { status: 409 });
        throw error;
    }
    rpgeniusDataCache[key] = normalizedData;
    return true;
}

async function saveShopPackage(shop, items, bundles) {
    const entries = [
        { key: 'Shop', data: shop, previous: shopCatalogSnapshots.get(shop) },
        { key: 'Item', data: items, previous: rpgeniusDataCache.Item },
        { key: 'Bundle', data: bundles, previous: rpgeniusDataCache.Bundle }
    ];
    if (entries.some(entry => entry.previous == null)) throw new Error('패키지 등록 데이터를 다시 불러와주세요.');
    shopCatalog.validateShopCatalog(shop, shopCatalog.readShopCatalog(entries[0].previous));
    try {
        await docClient.send(new TransactWriteCommand({ TransactItems: entries.map(entry => ({ Put: {
            TableName: DATA_TABLE_NAME, Item: { key: entry.key, data: entry.data },
            ConditionExpression: '#data = :previous', ExpressionAttributeNames: { '#data': 'data' },
            ExpressionAttributeValues: { ':previous': structuredClone(entry.previous) }
        } })) }));
    } catch (error) {
        if (error.name == 'TransactionCanceledException' && (error.CancellationReasons || []).some(reason => reason.Code == 'ConditionalCheckFailed')) {
            throw Object.assign(new Error('상점 또는 패키지 데이터가 변경되었습니다. 다시 불러온 뒤 등록해주세요.'), { status: 409 });
        }
        throw error;
    }
    entries.forEach(entry => { rpgeniusDataCache[entry.key] = structuredClone(entry.data); });
    shopCatalogSnapshots.set(shop, structuredClone(shop));
}

async function initRpgeniusData() {
    if (rpgeniusDataLoadPromise) return rpgeniusDataLoadPromise;
    rpgeniusDataLoadPromise = (async () => {
        for (const key of RPGENIUS_DATA_KEYS) {
            try {
                const ok = await loadRpgeniusDataEntry(key);
                if (!ok) console.warn('[rpgenius_data] ' + key + ' × 데이터 없음');
            } catch (e) {
                console.error('[rpgenius_data] ' + key + ' 로드 실패: ' + e.message);
            }
        }
        const cachedEliteState = rpgeniusDataCache.EliteState;
        if (cachedEliteState && typeof cachedEliteState == 'object') {
            Object.keys(cachedEliteState).forEach(k => { eliteFieldStates[k] = cachedEliteState[k]; });
        }
        const cachedWorldBossState = rpgeniusDataCache.WorldBossState;
        if (cachedWorldBossState && typeof cachedWorldBossState == 'object') {
            Object.keys(cachedWorldBossState).forEach(k => { worldBossStates[k] = cachedWorldBossState[k]; });
        }
        console.log('[rpgenius_data] 데이터 로드 완료 (' + Object.keys(rpgeniusDataCache).length + '/' + RPGENIUS_DATA_KEYS.length + ')');
    })();
    return rpgeniusDataLoadPromise;
}

function getDataCache(key, fallback) {
    if (key == 'Shop') {
        const source = rpgeniusDataCache.Shop || fallback;
        if (source == null) return source;
        const data = shopCatalog.readShopCatalog(source);
        shopCatalogSnapshots.set(data, structuredClone(source));
        return data;
    }
    if (typeof rpgeniusDataCache[key] != 'undefined') return rpgeniusDataCache[key];
    return fallback;
}

const BLACK_CURTAIN_SOUL_NAME = '흑막의 영혼석';
const BLACK_CURTAIN_FRAGMENT_NAME = '흑막의 영혼석 조각';
const BLACK_CURTAIN_BUNDLE_NAMES = ['흑막의 상급 꾸러미', '흑막의 중급 꾸러미', '흑막의 하급 꾸러미'];

async function migrateBlackCurtainContent() {
    const items = getDataCache('Item', readJson(ITEMS_PATH, []));
    const bundles = getDataCache('Bundle', readJson(BUNDLE_PATH, []));
    const recipes = getDataCache('Recipe', readJson(RECIPE_PATH, []));
    if (!Array.isArray(items) || !Array.isArray(bundles) || !Array.isArray(recipes)) return;
    const localItems = readJson(ITEMS_PATH, []);
    const definition = name => localItems.find(item => item && item.name == name);
    let itemsChanged = false;
    const createdItems = new Set();
    const upsertItem = name => {
        const index = items.findIndex(item => item && item.name == name);
        if (index >= 0) return index;
        const desired = definition(name);
        if (!desired) throw new Error('로컬 아이템 정의 누락: ' + name);
        items.push(JSON.parse(JSON.stringify(desired)));
        itemsChanged = true;
        createdItems.add(items.length - 1);
        return items.length - 1;
    };
    const soulId = upsertItem(BLACK_CURTAIN_SOUL_NAME);
    const fragmentId = upsertItem(BLACK_CURTAIN_FRAGMENT_NAME);
    const itemId = name => items.findIndex(item => item && item.name == name);
    const reward = (name, count) => ({ type: '아이템', item_id: itemId(name), count: { min: count, max: count } });
    const bundleDefs = [
        [reward(BLACK_CURTAIN_SOUL_NAME, 1), reward(BLACK_CURTAIN_FRAGMENT_NAME, 15), reward('레전더리 잠재능력 주문서', 1), reward('축복받은 장비 보호권', 2), { type: '가넷', count: { min: 1500, max: 1500 } }, { type: '골드', count: { min: 5000000, max: 5000000 } }],
        [reward(BLACK_CURTAIN_FRAGMENT_NAME, 10), reward('유니크 잠재능력 주문서', 1), reward('고급 장비 보호권', 2), { type: '가넷', count: { min: 900, max: 900 } }, { type: '골드', count: { min: 3000000, max: 3000000 } }],
        [reward(BLACK_CURTAIN_FRAGMENT_NAME, 5), reward('에픽 잠재능력 주문서', 1), reward('장비 보호권', 3), { type: '가넷', count: { min: 500, max: 500 } }, { type: '골드', count: { min: 1500000, max: 1500000 } }]
    ];
    let bundlesChanged = false;
    BLACK_CURTAIN_BUNDLE_NAMES.forEach((name, index) => {
        const bundleItemId = upsertItem(name);
        // 명시적 초기 생성에만 기본값을 사용한다. 기존 운영 구성/연결은 그대로 둔다.
        if (!createdItems.has(bundleItemId)) return;
        items[bundleItemId].pack = bundles.length;
        bundles.push(bundleDefs[index]);
        bundlesChanged = true;
    });
    const recipe = { name: BLACK_CURTAIN_SOUL_NAME, materials: [{ type: '아이템', item_id: fragmentId, count: 15 }], crafted: [{ type: '아이템', item_id: soulId, count: 1 }] };
    const recipeIndex = recipes.findIndex(entry => entry && entry.name == BLACK_CURTAIN_SOUL_NAME);
    let recipesChanged = false;
    if (recipeIndex < 0) { recipes.push(recipe); recipesChanged = true; }
    if (itemsChanged) await saveRpgeniusDataEntry('Item', items);
    if (bundlesChanged) await saveRpgeniusDataEntry('Bundle', bundles);
    if (recipesChanged) await saveRpgeniusDataEntry('Recipe', recipes);
}

initRpgeniusData().catch(e => console.error('[RPGenius 데이터 초기화] ' + e.message));

function getRandomString(len) {
    const chars = '023456789ABCDEFGHJKLMNOPQRSTUVWXTZabcdefghikmnopqrstuvwxyz';
    let randomstring = '';
    for (let i = 0; i < len; i++) {
        const rnum = Math.floor(Math.random() * chars.length);
        randomstring += chars.substring(rnum, rnum + 1);
    }
    return randomstring;
}

function readJson(filePath, fallback) {
    try {
        return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch (e) {
        return fallback;
    }
}

// mtime 기반 캐시 readJson — 전투 계산 등 초당 수십 회 호출되는 경로 전용.
// 반환 객체는 공유되므로 호출부는 절대 변형하지 말 것 (BaseStat/ExpTable/Potential — 값 복사·숫자 조회만 함).
const readJsonCacheStore = {};
function readJsonCached(filePath, fallback) {
    try {
        const mtime = fs.statSync(filePath).mtimeMs;
        const hit = readJsonCacheStore[filePath];
        if (hit && hit.mtime === mtime) return hit.value;
        const value = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        readJsonCacheStore[filePath] = { mtime, value };
        return value;
    } catch (e) {
        return fallback;
    }
}

function clonePlain(value) {
    return value == null ? value : JSON.parse(JSON.stringify(value));
}

function formatValue(format) {
    const value = Number(format && format.base || 0);
    if (format && format.type == 'flat') return value.toString();
    return Math.round(value * 1000) / 10 + '%';
}

function formatCurrentValue(format, star) {
    const value = Number(format && format.base || 0) + Number(format && format.per_star || 0) * Number(star || 0);
    if (format && format.type == 'flat') return value.toString();
    return Math.round(value * 1000) / 10 + '%';
}

function formatIncreaseValue(format) {
    const value = Number(format && (format.per_star || format.per_level) || 0);
    if (format && format.type == 'flat') return value.toString();
    return Math.round(value * 1000) / 10 + '%';
}

function formatIncreaseText(format) {
    const value = Number(format && (format.per_star || format.per_level) || 0);
    const text = formatIncreaseValue(format);
    return value > 0 ? '+' + text : text;
}

// 슬롯 효과 성급별 수치 나열 표기: "1 / 2 / 3 / 4 / 5 / 6 / 8 / 12%" (flat형은 % 없이)
function formatSlotEffectProgression(se) {
    if (!se) return '';
    if (Array.isArray(se.values) && se.values.length > 0) {
        const flat = se.type == 'flat' || se.type == 'seconds';
        const nums = se.values.map(v => flat ? String(Number(v || 0)) : String(Math.round(Number(v || 0) * 1000) / 10));
        return nums.join(' / ') + (se.type === 'seconds' ? '초' : flat ? '' : '%');
    }
    return se.type === 'seconds' ? Number(se.base || 0) + '초' : formatValue(se);
}

function formatSkillDesc(skill) {
    if (!skill) return '알 수 없는 스킬입니다.';
    return skillElementPrefix(skill) + skill.desc.replace(/\$\{(\d+)\}/g, (match, index) => {
        const format = skill.format && skill.format[Number(index) - 1];
        return formatValue(format);
    });
}

function formatSkillDescWithIncrease(skill) {
    if (!skill) return '알 수 없는 스킬입니다.';
    return skillElementPrefix(skill) + skill.desc.replace(/\$\{(\d+)\}/g, (match, index) => {
        const format = skill.format && skill.format[Number(index) - 1];
        return formatValue(format) + '(' + formatIncreaseText(format) + ')';
    });
}

function formatCurrentSkillDesc(skill, star) {
    if (!skill) return '알 수 없는 스킬입니다.';
    return skillElementPrefix(skill) + skill.desc.replace(/\$\{(\d+)\}/g, (match, index) => {
        const format = skill.format && skill.format[Number(index) - 1];
        return formatCurrentValue(format, star);
    });
}

function formatCooltime(ms) {
    const seconds = Number(ms || 0) / 1000;
    return Number.isInteger(seconds) ? seconds + '초' : seconds.toFixed(1).replace(/\.0$/, '') + '초';
}

function formatCharacterCardList() {
    const characterCards = readJson(CHARACTER_CARDS_PATH, []);
    const skills = readJson(SKILLS_PATH, []);

    const lines = ['[ 캐릭터 카드 ]', VIEWMORE];
    characterCards.forEach(card => {
        lines.push('{ ' + card.name + ' }');
        if (card.slot_effect) lines.push('- ' + card.slot_effect.name + ' ' + formatSlotEffectProgression(card.slot_effect));
        (card.skills || []).forEach(skillIndex => {
            const skill = skills[skillIndex];
            if (skill) {
                lines.push('- 스킬: [ ' + skill.name + ' ]  ' + (skill.hp_rate ? '현재 HP ' + skill.hp_rate * 100 + '%' : (skill.mental_cost != null ? '정신력' : 'MP') + ' ' + Number(skill.mental_cost ?? skill.mp_cost ?? 0)));
                formatSkillDesc(skill).split('\n').forEach(desc => lines.push(' ㄴ ' + desc));
                lines.push(' ㄴ 쿨타임: ' + formatCooltime(skill.cooltime));
            }
        });
        lines.push('');
    });

    lines.push('/RPGenius 캐릭터카드 선택 [캐릭터카드 이름]');
    return lines.join('\n').trim();
}

function findCharacterCardByName(name) {
    const characterCards = readJson(CHARACTER_CARDS_PATH, []);
    const index = characterCards.findIndex(card => card.name == name);
    if (index == -1) return null;
    return { index, card: characterCards[index] };
}

function comma(value) {
    const n = Number(value || 0);
    if (!Number.isFinite(n)) return String(value);
    if (Math.abs(n) < 1_000_000_000) return n.toLocaleString('ko-KR');
    return combatAmounts.compact(Math.trunc(n));
}

function normalizeBlessings(user) {
    if (!user.blessings || typeof user.blessings != 'object' || Array.isArray(user.blessings)) user.blessings = {};
    Object.keys(BLESSING_DEFINITIONS).forEach(key => {
        const expiresAt = Number(user.blessings[key] || 0);
        if (Number.isFinite(expiresAt) && expiresAt > 0) user.blessings[key] = expiresAt;
        else delete user.blessings[key];
    });
    return user.blessings;
}

function getBlessingExpiresAt(user, key) {
    if (!BLESSING_DEFINITIONS[key]) return 0;
    return Math.max(0, Number(user && user.blessings && user.blessings[key] || 0));
}

function isBlessingActive(user, key, nowArg) {
    const now = Number.isFinite(Number(nowArg)) ? Number(nowArg) : Date.now();
    return getBlessingExpiresAt(user, key) > now;
}

function getBlessingStates(user, nowArg) {
    const now = Number.isFinite(Number(nowArg)) ? Number(nowArg) : Date.now();
    return Object.values(BLESSING_DEFINITIONS).map(def => {
        const expiresAt = getBlessingExpiresAt(user, def.key);
        return {
            key: def.key,
            name: def.name,
            price: def.price,
            expiresAt,
            active: expiresAt > now,
            remainingMs: Math.max(0, expiresAt - now)
        };
    });
}

function extendBlessing(user, key, durationMs, nowArg) {
    const def = BLESSING_DEFINITIONS[String(key || '')];
    const duration = Number(durationMs);
    if (!def) return { error: '존재하지 않는 축복입니다.' };
    if (!Number.isFinite(duration) || duration <= 0) return { error: '축복 적용 기간이 올바르지 않습니다.' };
    const now = Number.isFinite(Number(nowArg)) ? Number(nowArg) : Date.now();
    normalizeBlessings(user);
    const expiresAt = Math.max(now, getBlessingExpiresAt(user, def.key)) + duration;
    user.blessings[def.key] = expiresAt;
    return { ok: true, key: def.key, name: def.name, durationMs: duration, expiresAt };
}

// 포인트 소모 시 소모량의 10%를 마일리지로 적립. 적립액을 반환.
function addPointSpendMileage(user, amount) {
    const earned = Math.round(Number(amount || 0) * 0.1);
    if (earned > 0) user.mileage = Number(user.mileage || 0) + earned;
    return earned;
}

function purchaseBlessing(user, key, nowArg) {
    const def = BLESSING_DEFINITIONS[String(key || '')];
    if (!def) return { error: '존재하지 않는 축복입니다.' };
    const point = Number(user && user.point || 0);
    if (!Number.isFinite(point) || point < def.price) return { error: '포인트가 부족합니다. (' + comma(def.price) + 'P 필요)' };
    const applied = extendBlessing(user, def.key, def.durationMs, nowArg);
    if (applied.error) return applied;
    user.point = point - def.price;
    pointUsage.record(user, { amount: def.price, category: 'blessing', action: 'buy', productId: def.key, productName: def.name, details: { durationDays: 30, expiresAt: applied.expiresAt } });
    const mileageEarned = addPointSpendMileage(user, def.price);
    return { ok: true, key: def.key, name: def.name, price: def.price, expiresAt: applied.expiresAt, point: user.point, mileageEarned };
}

function getBlessingEnhancementDiscount(user, nowArg) {
    let discount = 0;
    if (isBlessingActive(user, 'yusaeng', nowArg)) discount += 0.05;
    if (isBlessingActive(user, 'divine', nowArg)) discount += 0.10;
    return Math.round(discount * 100) / 100;
}

function applyBlessingEnhancementDiscount(user, cost, nowArg) {
    const discountRate = getBlessingEnhancementDiscount(user, nowArg);
    const originalStone = Math.max(0, Number(cost && cost.stone || 0));
    const originalGold = Math.max(0, Number(cost && cost.gold || 0));
    return Object.assign({}, cost, {
        stone: Math.ceil(originalStone * (1 - discountRate)),
        gold: Math.ceil(originalGold * (1 - discountRate)),
        originalStone,
        originalGold,
        discountRate
    });
}

function getBlessingFeeDiscount(user, nowArg) {
    return isBlessingActive(user, 'divine', nowArg) ? 0.03 : 0;
}

function getMailFeeRate(recipient, nowArg) {
    return Math.max(0, Math.round((MAIL_GOLD_FEE_RATE - getBlessingFeeDiscount(recipient, nowArg)) * 100) / 100);
}

function formatRoll(value) {
    const percent = Number(value || 0) * 100;
    return (Number.isInteger(percent) ? percent : percent.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')) + '%';
}

function formatCount(count) {
    if (!count) return 'x1';
    if (typeof count != 'object') return 'x' + comma(Number(count));
    const min = Number(count.min || 0);
    const max = Number(count.max || 0);
    if (min == max) return 'x' + comma(min);
    return 'x' + comma(min) + '~' + comma(max);
}

function getCharacterCardRewardId(entry) {
    if (entry.card_id != null) return Number(entry.card_id);
    if (entry.character_card_id != null) return Number(entry.character_card_id);
    if (entry.id != null) return Number(entry.id);
    return -1;
}

function getCharacterCardRewardStar(entry) {
    if (entry.display_star != null) return Math.max(0, Number(entry.display_star) - 1);
    if (entry.star_display != null) return Math.max(0, Number(entry.star_display) - 1);
    if (entry.star && typeof entry.star == 'object') return Math.max(0, rollCount(entry.star) - 1);
    if (entry.range && typeof entry.range == 'object') return Math.max(0, randomInt(Number(entry.range.min || 1), Number(entry.range.max || entry.range.min || 1)) - 1);
    return Math.max(0, Number(entry.star || 0));
}

function buildCharacterCardReward(entry) {
    const characterCards = readJson(CHARACTER_CARDS_PATH, []);
    const cardType = entry.card_type || entry.cardType || '일반';
    let id = getCharacterCardRewardId(entry);
    if (!Number.isInteger(id) || id < 0) {
        const candidates = characterCards.map((_, i) => i).filter(i => ['각성', '광폭'].includes(cardType)
            ? !!cardAwakening.getDefinition({ id: i, type: cardType }) : cardType !== '전직' || hasJobClass(i));
        if (!candidates.length) return null;
        id = candidates[randomInt(0, candidates.length - 1)];
    }
    if (!characterCards[id]) return null;
    const card = {
        id,
        star: getCharacterCardRewardStar(entry),
        type: cardType
    };
    if (cardType === '광폭' && !berserk.definition(card)) return null;
    if (entry.skin) card.skin = String(entry.skin);
    return card;
}

function formatStatValue(key, value) {
    const number = Number(value || 0);
    const sign = number > 0 ? '+' : '';
    if (key == 'skillCooldown' || key == 'ultimateCooldownFlat') return sign + (Math.round(number / 100) / 10) + '초';
    if (key == 'equipmentEffectDurationFlat' || key == 'burnDurationFlat') return sign + (Math.round(number * 10) / 10) + '초';
    if (key == 'comboLastCrit') return number ? '적용' : '미적용';
    if (key == 'pntPercent') return sign + (Math.round(number * 1000) / 10) + '%';
    if ([
        'crit', 'critMul', 'critDef', 'cmb',
        'atk%', 'def%', 'hp%', 'mp%', 'pnt%', 'crit%', 'critMul%', 'critDef%', 'cmb%',
        'gold%', 'potion%', 'afterBasic%', 'avd%', 'afterSkill%', '000%',
        'exp%', 'finalAtk%', 'eliteDmg%', 'mpReduce%', 'itemDropChance%', 'recoveryEfficiency%',
        'takenDamage%', 'damageBonus%', 'finalDamage%', 'extraDamage%', 'bossDmg%', 'summonDuration%', 'cooldown%', 'nonElementDamage%',
        'dotDamage%', 'waldolandDmg%', 'butagamePartyQuestDmg%',
        'ultimateDamage%', 'elementalExtraDamage%', 'burnDamage%', 'lightFinalDamage%',
        'attackBuffEfficiency', 'shieldEfficiency', 'normalSkillCooldown', 'critLightBonus', 'nonCritLightBonus',
        'manaAmplifierFinalAtk', 'comboCritMul', 'comboDamage', 'comboLastCritMul', 'wonyoddiShieldChance%'
    ].includes(key)) return sign + (Math.round(number * 1000) / 10) + '%';
    return sign + comma(number);
}

function formatPlusStatValue(key, value) {
    if (key == 'skillCooldown' || key == 'maxCmb' || key == 'skillTrueDmg') return formatStatValue(key, value);
    return formatStatValue(key + '%', value);
}

function formatPackEntry(entry) {
    const items = getDataCache('Item', []);
    const equipments = getDataCache('Equipment', {});
    const characterCards = readJson(CHARACTER_CARDS_PATH, []);
    if (entry.type == '아이템') {
        const item = items[entry.item_id];
        return item ? item.name + ' ' + formatCount(entry.count) : '알 수 없는 아이템';
    }
    if (entry.type == '캐릭터카드') {
        const card = buildCharacterCardReward(entry);
        if (!card) return '알 수 없는 캐릭터카드';
        const data = characterCards[card.id];
        return (data ? data.name : '알 수 없는 캐릭터카드') + ' ' + formatStar(card.star) + ' ' + formatCount(entry.count);
    }
    if (entry.type == '무기') {
        const weapon = equipments.weapon && equipments.weapon[entry.weapon_id];
        return weapon ? '<' + weapon.rarity + '> ' + weapon.name : '알 수 없는 무기';
    }
    if (entry.type == '갑옷') {
        const armor = equipments.armor && equipments.armor[entry.armor_id];
        return armor ? '<' + armor.rarity + '> ' + armor.name : '알 수 없는 갑옷';
    }
    if (entry.type == '장신구') {
        const accessory = equipments.accessory && equipments.accessory[entry.accessory_id];
        return accessory ? '<' + accessory.rarity + '> ' + accessory.name : '알 수 없는 장신구';
    }
    if (entry.type == '보조' || entry.type == '보조무기') {
        const support = equipments.support && equipments.support[entry.support_id];
        return support ? '<' + support.rarity + '> ' + support.name : '알 수 없는 보조 장비';
    }
    if (entry.type == '펫') {
        if (typeof entry.pet_id != 'undefined') {
            const pet = getPetData(entry.pet_id);
            return pet ? '<' + pet.rarity + '> ' + pet.name + ' (펫)' : '알 수 없는 펫';
        }
        return '<' + (entry.rarity || '?') + '> 랜덤 펫';
    }
    if (entry.type === '아티팩트') { const data = getEquipmentData('artifact', entry.artifact_id); return '<' + (data?.rarity || entry.rarity || '') + '> 아티팩트 x' + comma(entry.count || 1); }
    if (entry.type == '칭호') {
        const title = getTitleById(entry.title_id);
        return '🏅 ' + (title ? title.name : '알 수 없는') + ' 칭호';
    }
    if (entry.type == '골드') return '🪙 ' + formatCount(entry.count);
    if (entry.type == '가넷') return '💠 ' + formatCount(entry.count);
    if (entry.type == '마일리지') return 'Ⓜ️ ' + formatCount(entry.count) + '마일리지';
    if (entry.type == '포인트') return '💰 ' + formatCount(entry.count) + 'P';
    return entry.type || '알 수 없는 보상';
}

function formatPack(pack) {
    if (!Array.isArray(pack)) return '';
    return pack.map(entry => formatRoll(entry.roll) + ' [ ' + formatPackEntry(entry) + ' ]').join('\n');
}

function formatBundle(bundle) {
    if (!Array.isArray(bundle)) return '';
    return bundle.map(entry => '[ ' + formatPackEntry(entry) + ' ]').join('\n');
}

function formatCharacterCardDetail(card) {
    const skills = readJson(SKILLS_PATH, []);
    const lines = [];
    if (card.slot_effect) {
        lines.push('[ 카드 슬롯 효과 ]');
        lines.push('- ' + card.slot_effect.name + ' ' + formatSlotEffectProgression(card.slot_effect));
        lines.push('');
    }
    lines.push('[ 스킬 ]');
    (card.skills || []).forEach(skillIndex => {
        const skill = skills[skillIndex];
        if (skill) {
            lines.push('- ' + skill.name + ' [ ' + (skill.hp_rate ? '현재 HP ' + skill.hp_rate * 100 + '%' : Number(skill.mental_cost ?? skill.mp_cost ?? 0) + ' ' + (skill.mental_cost != null ? '정신력' : 'MP')) + ' ]');
            formatSkillDescWithIncrease(skill).split('\n').forEach(desc => lines.push(' ㄴ ' + desc));
        }
    });
    if (card.class) {
        lines.push('');
        lines.push('[ 전직 ]');
        if (Array.isArray(card.class.slot_effects) && card.class.slot_effects.length > 0) {
            lines.push('〈 슬롯 효과 〉');
            card.class.slot_effects.forEach(se => {
                lines.push('- ' + se.name + ' ' + formatSlotEffectProgression(se));
            });
        }
        if (Array.isArray(card.class.skills) && card.class.skills.length > 0) {
            lines.push('〈 스킬 〉');
            card.class.skills.forEach(skillIndex => {
                const skill = skills[skillIndex];
                if (skill) {
                    lines.push('- ' + skill.name + ' [ ' + (skill.hp_rate ? '현재 HP ' + skill.hp_rate * 100 + '%' : Number(skill.mental_cost ?? skill.mp_cost ?? 0) + ' ' + (skill.mental_cost != null ? '정신력' : 'MP')) + ' ]');
                    formatSkillDescWithIncrease(skill).split('\n').forEach(desc => lines.push(' ㄴ ' + desc));
                }
            });
        }
    }
    return lines.join('\n').trim();
}

const EQUIP_STAT_LABELS = {
    mental: '최대 정신력',
    atk: '공격력',
    pnt: '방어 관통력',
    def: '방어력',
    hp: '체력',
    mp: 'MP',
    plusGold: '처치 당 골드',
    crit: '치명타 확률',
    critMul: '치명타 피해량',
    critDef: '치명타 피해 감소율',
    cmb: '연격 확률',
    maxCmb: '추가 공격 횟수',
    skillCooldown: '스킬 쿨타임',
    skillTrueDmg: '스킬 사용 시 추가 고정 피해',
    cardStarAtk: '카드 1성당 공격력',
    attackHpRecovery: '공격 시 10% 확률로 HP 회복',
    attackMpRecovery: '공격 시 10% 확률로 MP 회복',
    level9Atk: '레벨 9당 공격력',
    atkPerMillionGold: '보유 골드 100만 당 공격력',
    fireAtk: '[화]속성 강화',
    waterAtk: '[수]속성 강화',
    lightAtk: '[명]속성 강화',
    darkAtk: '[암]속성 강화',
    fireRes: '[화]속성 저항',
    waterRes: '[수]속성 저항',
    lightRes: '[명]속성 저항',
    darkRes: '[암]속성 저항',
    allElementAtk: '모든 속성 강화',
    allElementRes: '모든 속성 저항',
    allStat: '올스탯',
    attackBuffEfficiency: '공격력 증가 효과 효율',
    shieldEfficiency: '보호막 효율',
    normalSkillCooldown: '일반 스킬 쿨타임 감소',
    ultimateCooldownFlat: '궁극기 쿨타임 감소',
    burnDurationFlat: '화상 지속시간',
    critLightBonus: '치명타 시 명속성 추가 피해',
    nonCritLightBonus: '비치명타 시 명속성 추가 피해',
    manaAmplifierFinalAtk: 'MP 20% 초과 시 공격력',
    equipmentEffectDurationFlat: '장비 효과 지속시간',
    partyAllElementAtk: '파티원 모든 속성 강화',
    comboCritMul: '연격 추가 타격 치명타 피해',
    comboDamage: '연격 추가 타격 피해',
    comboLastCrit: '최대 연격 마지막 타격 치명타 확정',
    comboLastCritMul: '최대 연격 마지막 타격 치명타 피해',
    atkDefReduce: '공격 시 5초간 방어력 감소'
};
const EQUIP_PLUSSTAT_LABELS = {
    wonyoddiShieldChance: '각성 패시브 보호막 획득 확률',
    atk: '최종 공격력',
    def: '최종 방어력',
    hp: '최종 체력',
    mp: '최종 MP',
    pnt: '방어력 관통',
    gold: '골드 획득량',
    potion: '물약 효율',
    afterBasic: '일반 공격 피해',
    avd: '회피 확률',
    afterSkill: '스킬 공격 피해',
    '000': '공격 시 10/100/1000 추가 피해 확률',
    exp: '경험치 획득량',
    finalAtk: '최종 공격력', eliteDmg: '엘리트 몬스터 대상 추가 피해',
    mpReduce: 'MP 소모량',
    itemDropChance: '아이템 획득 확률',
    recoveryEfficiency: '회복 효율',
    crit: '치명타 확률',
    critMul: '치명타 피해량',
    critDef: '치명타 피해 감소율',
    cmb: '연격 확률',
    maxCmb: '추가 공격 횟수',
    skillCooldown: '스킬 쿨타임',
    skillTrueDmg: '스킬 사용 시 추가 고정 피해',
    takenDamage: '받는 피해 증가',
    damageBonus: '일반 몬스터에게 주는 피해 증가',
    finalDamage: '최종 피해',
    extraDamage: '추가 피해',
    nonElementDamage: '[무]속성 공격 피해',
    ultimateDamage: '궁극기 스킬 피해',
    elementalExtraDamage: '속성 공격 추가 피해',
    burnDamage: '화상 피해',
    lightFinalDamage: '명속성 공격 최종 피해',
    bossDmg: '보스 몬스터에게 주는 피해 증가',
    summonDuration: '소환 지속시간',
    cooldown: '쿨타임 감소',
    dotDamage: '지속 피해',
    waldolandDmg: "'월도랜드' 필드 공격 시 추가 피해",
    butagamePartyQuestDmg: "'부타게임' 파티 퀘스트 내 추가 피해"
};

const WILL_ACCESSIBLE_FIELDS = {
    self: {
        stats: {
            atk: { label: '공격력', valueType: 'flat' },
            def: { label: '방어력', valueType: 'flat' },
            hp: { label: '체력', valueType: 'flat' },
            mp: { label: 'MP', valueType: 'flat' },
            pnt: { label: '방어 관통력', valueType: 'flat' },
            pntPercent: { label: '방어력 감소율', valueType: 'ratio' },
            plusGold: { label: '처치 당 골드', valueType: 'flat' },
            crit: { label: '치명타 확률', valueType: 'ratio' },
            critMul: { label: '치명타 피해량', valueType: 'ratio' },
            critDef: { label: '치명타 피해 감소율', valueType: 'ratio' },
            cmb: { label: '연격 확률', valueType: 'ratio' },
            maxCmb: { label: '추가 공격 횟수', valueType: 'flat' },
            skillCooldown: { label: '스킬 쿨타임', valueType: 'milliseconds' },
            skillTrueDmg: { label: '스킬 사용 시 추가 고정 피해', valueType: 'flat' },
            cardStarAtk: { label: '카드 1성당 공격력', valueType: 'flat' },
            attackHpRecovery: { label: '공격 시 10% 확률로 HP 회복', valueType: 'flat' },
            attackMpRecovery: { label: '공격 시 10% 확률로 MP 회복', valueType: 'flat' },
            level9Atk: { label: '레벨 9당 공격력', valueType: 'flat' },
            atkPerMillionGold: { label: '보유 골드 100만 당 공격력', valueType: 'flat' },
            atkDefReduce: { label: '공격 시 5초간 방어력 감소', valueType: 'flat' },
            fireAtk: { label: '[화]속성 강화', valueType: 'flat' },
            waterAtk: { label: '[수]속성 강화', valueType: 'flat' },
            lightAtk: { label: '[명]속성 강화', valueType: 'flat' },
            darkAtk: { label: '[암]속성 강화', valueType: 'flat' },
            allElementAtk: { label: '모든 속성 강화', valueType: 'flat' },
            fireRes: { label: '[화]속성 저항', valueType: 'flat' },
            waterRes: { label: '[수]속성 저항', valueType: 'flat' },
            lightRes: { label: '[명]속성 저항', valueType: 'flat' },
            darkRes: { label: '[암]속성 저항', valueType: 'flat' },
            allElementRes: { label: '모든 속성 저항', valueType: 'flat' },
            gold: { label: '골드 획득량', valueType: 'ratio' },
            potion: { label: '물약 효율', valueType: 'ratio' },
            afterBasic: { label: '일반 공격 피해', valueType: 'ratio' },
            afterSkill: { label: '스킬 공격 피해', valueType: 'ratio' },
            avd: { label: '회피 확률', valueType: 'ratio' },
            '000': { label: '공격 시 10/100/1000 추가 피해 확률', valueType: 'ratio' },
            exp: { label: '경험치 획득량', valueType: 'ratio' },
            eliteDmg: { label: '엘리트 몬스터 대상 추가 피해', valueType: 'ratio' },
            mpReduce: { label: 'MP 소모량', valueType: 'ratio' },
            itemDropChance: { label: '아이템 획득 확률', valueType: 'ratio' },
            recoveryEfficiency: { label: '회복 효율', valueType: 'ratio' },
            takenDamage: { label: '받는 피해 증가', valueType: 'ratio' },
            damageBonus: { label: '일반 몬스터에게 주는 피해 증가', valueType: 'ratio' },
            finalDamage: { label: '최종 피해', valueType: 'ratio' },
            extraDamage: { label: '추가 피해', valueType: 'ratio' },
            bossDmg: { label: '보스 몬스터에게 주는 피해 증가', valueType: 'ratio' },
            summonDuration: { label: '소환 지속시간', valueType: 'ratio' },
            cooldown: { label: '쿨타임 감소', valueType: 'ratio' },
            dotDamage: { label: '지속 피해', valueType: 'ratio' },
            waldolandDmg: { label: "'월도랜드' 필드 공격 시 추가 피해", valueType: 'ratio' }
        }
    },
    enemy: {
        stats: {
            atk: { label: '공격력', valueType: 'flat' },
            def: { label: '방어력', valueType: 'flat' },
            hp: { label: '체력', valueType: 'flat' },
            mp: { label: 'MP', valueType: 'flat' },
            pnt: { label: '방어 관통력', valueType: 'flat' },
            pntPercent: { label: '방어력 감소율', valueType: 'ratio' },
            crit: { label: '치명타 확률', valueType: 'ratio' },
            critMul: { label: '치명타 피해량', valueType: 'ratio' },
            critDef: { label: '치명타 피해 감소율', valueType: 'ratio' },
            cmb: { label: '연격 확률', valueType: 'ratio' },
            maxCmb: { label: '추가 공격 횟수', valueType: 'flat' },
            damageBonus: { label: '주는 피해 증가', valueType: 'ratio' },
            finalDamage: { label: '최종 피해', valueType: 'ratio' },
            takenDamage: { label: '받는 피해 증가', valueType: 'ratio' },
            fireAtk: { label: '[화]속성 강화', valueType: 'flat' },
            waterAtk: { label: '[수]속성 강화', valueType: 'flat' },
            lightAtk: { label: '[명]속성 강화', valueType: 'flat' },
            darkAtk: { label: '[암]속성 강화', valueType: 'flat' },
            allElementAtk: { label: '모든 속성 강화', valueType: 'flat' },
            fireRes: { label: '[화]속성 저항', valueType: 'flat' },
            waterRes: { label: '[수]속성 저항', valueType: 'flat' },
            lightRes: { label: '[명]속성 저항', valueType: 'flat' },
            darkRes: { label: '[암]속성 저항', valueType: 'flat' },
            allElementRes: { label: '모든 속성 저항', valueType: 'flat' }
        }
    }
};

const WILL_COST_SETTINGS = {
    dailyBudgetBasis: 1000,
    baseCost: 8,
    impactScale: 14,
    minimumCost: 1,
    aiCostPolicy: 'respect_ai_estimate',
    aiCostAuditTolerance: 0.35,
    aiCostRejectOnAuditMismatch: false,
    multiOperationSurcharge: 0.12,
    targetMultiplier: {
        self: 1.0,
        enemy: 1.12,
        party: 1.45,
        allEnemies: 1.7,
        worldBoss: 2.2
    },
    durationMultiplier: [
        { mode: 'instant', multiplier: 1.0 },
        { mode: 'nextAction', multiplier: 1.15 },
        { mode: 'seconds', maxSeconds: 5, multiplier: 1.35 },
        { mode: 'seconds', maxSeconds: 15, multiplier: 2.0 },
        { mode: 'seconds', maxSeconds: 30, multiplier: 2.9 },
        { mode: 'seconds', maxSeconds: 60, multiplier: 4.2 },
        { mode: 'field', multiplier: 6.0 },
        { mode: 'daily', multiplier: 12.0 },
        { mode: 'permanent', multiplier: 35.0 }
    ],
    magnitudeCurve: {
        small: { upTo: 0.25, exponent: 1.0 },
        medium: { upTo: 1.0, exponent: 1.18 },
        large: { exponent: 1.38 }
    }
};

const WILL_STAT_COST_CONFIG = {
    atk: { metric: 'relativeFlat', power: 9, basis: 'currentStat', beneficialDirection: 'increase' },
    def: { metric: 'relativeFlat', power: 4, basis: 'currentStat', beneficialDirection: 'increase' },
    hp: { metric: 'relativeFlat', power: 5, basis: 'currentStat', beneficialDirection: 'increase' },
    mp: { metric: 'relativeFlat', power: 2, basis: 'currentStat', beneficialDirection: 'increase' },
    pnt: { metric: 'targetDefenseFlat', power: 4, basis: 'targetEffectiveDefense', beneficialDirection: 'increase' },
    pntPercent: { metric: 'defenseReductionRatio', power: 7, basis: 'targetRemainingDefense', beneficialDirection: 'increase' },
    plusGold: { metric: 'economyFlatPerKill', power: 5, basis: 'fieldAverageGold', beneficialDirection: 'increase' },
    crit: { metric: 'critChanceRatio', power: 7, basis: 'currentCritExpectedDamage', beneficialDirection: 'increase' },
    critMul: { metric: 'critMultiplierRatio', power: 3, basis: 'currentCritChance', beneficialDirection: 'increase' },
    critDef: { metric: 'critDefenseRatio', power: 3, basis: 'incomingCritExpectedDamage', beneficialDirection: 'increase' },
    cmb: { metric: 'comboChanceRatio', power: 10, basis: 'expectedComboHits', beneficialDirection: 'increase' },
    maxCmb: { metric: 'comboCapFlat', power: 6, basis: 'currentComboChance', beneficialDirection: 'increase' },
    skillCooldown: { metric: 'cooldownMilliseconds', power: 6, basis: 8000, beneficialDirection: 'decrease' },
    skillTrueDmg: { metric: 'fixedDamageFlat', power: 8, basis: 'expectedActionDamage', beneficialDirection: 'increase' },
    cardStarAtk: { metric: 'derivedAttackFlat', power: 9, basis: 'mainCardStar', beneficialDirection: 'increase' },
    attackHpRecovery: { metric: 'recoveryFlat', power: 3, basis: 'currentHp', procChance: 0.1, beneficialDirection: 'increase' },
    attackMpRecovery: { metric: 'recoveryFlat', power: 1, basis: 'currentMp', procChance: 0.1, beneficialDirection: 'increase' },
    level9Atk: { metric: 'derivedAttackFlat', power: 9, basis: 'level9Count', beneficialDirection: 'increase' },
    atkPerMillionGold: { metric: 'derivedAttackFlat', power: 9, basis: 'heldGoldMillionCount', beneficialDirection: 'increase' },
    atkDefReduce: { metric: 'targetDefenseFlat', power: 4, basis: 'targetEffectiveDefense', beneficialDirection: 'increase' },
    fireAtk: { metric: 'elementAttackFlat', power: 3, basis: 1000, elementCoverage: 0.25, beneficialDirection: 'increase' },
    waterAtk: { metric: 'elementAttackFlat', power: 3, basis: 1000, elementCoverage: 0.25, beneficialDirection: 'increase' },
    lightAtk: { metric: 'elementAttackFlat', power: 3, basis: 1000, elementCoverage: 0.25, beneficialDirection: 'increase' },
    darkAtk: { metric: 'elementAttackFlat', power: 3, basis: 1000, elementCoverage: 0.25, beneficialDirection: 'increase' },
    allElementAtk: { metric: 'elementAttackFlat', power: 9, basis: 1000, elementCoverage: 1.0, beneficialDirection: 'increase' },
    fireRes: { metric: 'elementResistFlat', power: 2, basis: 1000, elementCoverage: 0.25, beneficialDirection: 'increase' },
    waterRes: { metric: 'elementResistFlat', power: 2, basis: 1000, elementCoverage: 0.25, beneficialDirection: 'increase' },
    lightRes: { metric: 'elementResistFlat', power: 2, basis: 1000, elementCoverage: 0.25, beneficialDirection: 'increase' },
    darkRes: { metric: 'elementResistFlat', power: 2, basis: 1000, elementCoverage: 0.25, beneficialDirection: 'increase' },
    allElementRes: { metric: 'elementResistFlat', power: 5, basis: 1000, elementCoverage: 1.0, beneficialDirection: 'increase' },
    gold: { metric: 'economyRatio', power: 4, basis: 0.10, longTermSensitive: true, beneficialDirection: 'increase' },
    potion: { metric: 'potionEfficiencyRatio', power: 2, basis: 0.10, beneficialDirection: 'increase' },
    afterBasic: { metric: 'contextDamageRatio', power: 4, basis: 0.10, actionCoverage: 0.52, beneficialDirection: 'increase' },
    afterSkill: { metric: 'contextDamageRatio', power: 7, basis: 0.10, actionCoverage: 0.48, beneficialDirection: 'increase' },
    avd: { metric: 'avoidanceRatio', power: 7, basis: 0.10, cap: 0.8, beneficialDirection: 'increase' },
    '000': { metric: 'fixedDamageChanceRatio', power: 10, basis: 'expectedActionDamage', expectedProcDamage: 370, beneficialDirection: 'increase' },
    exp: { metric: 'economyRatio', power: 4, basis: 0.10, longTermSensitive: true, beneficialDirection: 'increase' },
    eliteDmg: { metric: 'contextDamageRatio', power: 3, basis: 0.10, contextCoverage: 0.2, beneficialDirection: 'increase' },
    mpReduce: { metric: 'mpCostRatio', power: 4, basis: 0.10, cap: 0.8, beneficialDirection: 'decrease' },
    itemDropChance: { metric: 'dropRatio', power: 6, basis: 0.10, longTermSensitive: true, beneficialDirection: 'increase' },
    recoveryEfficiency: { metric: 'recoveryRatio', power: 3, basis: 0.10, beneficialDirection: 'increase' },
    takenDamage: { metric: 'takenDamageRatio', power: 7, basis: 0.10, cap: 0.8, beneficialDirection: 'decrease', requiresDamagePipelineHook: true },
    damageBonus: { metric: 'contextDamageRatio', power: 5, basis: 0.10, contextCoverage: 0.7, beneficialDirection: 'increase' },
    finalDamage: { metric: 'globalDamageRatio', power: 10, basis: 0.10, beneficialDirection: 'increase' },
    extraDamage: { metric: 'globalDamageRatio', power: 10, basis: 0.10, beneficialDirection: 'increase' },
    bossDmg: { metric: 'contextDamageRatio', power: 5, basis: 0.10, contextCoverage: 0.35, worldBossMultiplier: 2.2, beneficialDirection: 'increase' },
    summonDuration: { metric: 'summonDurationRatio', power: 3, basis: 0.10, summonSkillCoverage: 0.25, beneficialDirection: 'increase' },
    cooldown: { metric: 'cooldownRatio', power: 6, basis: 0.10, cap: 0.8, beneficialDirection: 'increase' },
    dotDamage: { metric: 'dotDamageRatio', power: 3, basis: 0.10, dotSkillCoverage: 0.25, beneficialDirection: 'increase' },
    waldolandDmg: { metric: 'contextDamageRatio', power: 3, basis: 0.10, contextCoverage: 0.16, beneficialDirection: 'increase' }
};

function resolveWillExecutionCost(aiEstimatedCost, systemEstimatedCost, settings) {
    const config = settings || WILL_COST_SETTINGS;
    const minimumCost = Math.max(0, Math.ceil(Number(config.minimumCost || 0)));
    const systemCost = Math.max(minimumCost, Math.ceil(Number(systemEstimatedCost || 0)));
    const parsedAiCost = Number(aiEstimatedCost);
    const hasAiCost = Number.isFinite(parsedAiCost) && parsedAiCost >= 0;
    const aiCost = hasAiCost ? Math.max(minimumCost, Math.ceil(parsedAiCost)) : null;
    const cost = config.aiCostPolicy == 'respect_ai_estimate' && aiCost !== null ? aiCost : systemCost;
    const diffRate = systemCost > 0 ? Math.abs(cost - systemCost) / systemCost : 0;
    const auditMismatch = aiCost !== null && diffRate > Number(config.aiCostAuditTolerance || 0);
    return {
        cost,
        aiCost,
        systemCost,
        policy: config.aiCostPolicy || 'system_estimate',
        auditMismatch,
        reject: auditMismatch && config.aiCostRejectOnAuditMismatch === true
    };
}

// ===== 속성(Element) 시스템 =====
const ELEMENT_ATK_KEYS = { '화': 'fireAtk', '수': 'waterAtk', '명': 'lightAtk', '암': 'darkAtk' };
const ELEMENT_RES_KEYS = { '화': 'fireRes', '수': 'waterRes', '명': 'lightRes', '암': 'darkRes' };
const ELEMENT_DAMAGE_PER_POINT = 0.001; // 속성 스탯 1 당 최종 피해 +0.1%

function getWeaponAttackElement(user) {
    const equip = user?.equipments?.weapon;
    if (equip?.id == null) return null;
    const data = getEquipmentData('weapon', equip.id);
    if (!data || !isEquipmentEffectActive(user, data)) return null;
    if (Object.hasOwn(ELEMENT_ATK_KEYS, equip.orb?.element)) return equip.orb.element;
    const stats = getEquipmentStatsAtLevel(data, equip.level);
    addStats(stats, getTranscendStageStatBonus(data, equip.transcendStage).stat);
    addOrbStats(stats, {}, equip.orb);
    addPotentialStats(stats, {}, equip.potential);
    addSoulStats(stats, {}, equip.soul);
    let best = null, bestVal = 0;
    Object.keys(ELEMENT_ATK_KEYS).forEach(e => {
        const v = Number(stats[ELEMENT_ATK_KEYS[e]] || 0);
        if (v > bestVal) { bestVal = v; best = e; }
    });
    return best || (stats.allElementAtk > 0 ? '모든' : null);
}

function resolveAttackElement(weapon, skillElement, attackerStats, defenderStats) {
    if (Object.hasOwn(ELEMENT_ATK_KEYS, weapon)) return weapon;
    if (Object.hasOwn(ELEMENT_ATK_KEYS, skillElement)) return skillElement;
    if (weapon !== '모든') return null;
    let best = null, bestMultiplier = -1;
    for (const element of Object.keys(ELEMENT_ATK_KEYS)) {
        const multiplier = getElementDamageMultiplier(element, attackerStats, defenderStats);
        if (multiplier > bestMultiplier) { best = element; bestMultiplier = multiplier; }
    }
    return best;
}

function getAttackElement(user, skill, stats, context) {
    const weapon = getWeaponAttackElement(user);
    let defender;
    if (weapon === '모든' && !Object.hasOwn(ELEMENT_ATK_KEYS, skill?.element)) {
        context ||= getFieldCombatContext(user);
        defender = context.boss || (['elite', 'hell'].includes(context.type) ? context.dungeon?.elite : context.dungeon);
        if (defender?.mirror) defender = { ...defender, ...require('./pvp').getCorridorMirrorStats(defender.mirror) };
        stats ||= calculateUserStats(user);
    }
    return resolveAttackElement(weapon, skill?.element, stats, defender);
}

// 공격 속성 배수: 1 + (속성 강화 - 대상 저항) * 0.1%. '최종 피해%' 뒤, 계산의 맨 마지막에 적용
function getElementDamageMultiplier(element, attackerStats, defenderStats) {
    if (!element || !ELEMENT_ATK_KEYS[element]) return 1;
    // 모든 속성 강화/저항(allElementAtk/allElementRes)은 모든 속성에 합산된다
    const power = Number((attackerStats && attackerStats[ELEMENT_ATK_KEYS[element]]) || 0) + Number((attackerStats && attackerStats.allElementAtk) || 0);
    const resist = Number((defenderStats && defenderStats[ELEMENT_RES_KEYS[element]]) || 0) + Number((defenderStats && defenderStats.allElementRes) || 0);
    return Math.max(0, 1 + (power - resist) * ELEMENT_DAMAGE_PER_POINT);
}

function skillElementPrefix(skill) {
    const e = skill && skill.element;
    return (e && ELEMENT_ATK_KEYS[e]) ? '[' + e + ']속성 ' : '';
}

function formatEquipmentStatLines(equipment) {
    const statNames = EQUIP_STAT_LABELS;
    const plusStatNames = EQUIP_PLUSSTAT_LABELS;
    const lines = [];
    Object.keys(statNames).forEach(key => {
        if (equipment.stat && typeof equipment.stat[key] != 'undefined') lines.push('- ' + statNames[key] + ' ' + formatStatValue(key, equipment.stat[key]));
    });
    Object.keys(plusStatNames).forEach(key => {
        if (equipment.plusStat && typeof equipment.plusStat[key] != 'undefined') lines.push('- ' + plusStatNames[key] + ' ' + formatPlusStatValue(key, equipment.plusStat[key]));
    });
    if (typeof equipment.requireLevel != 'undefined') lines.push('- 장착 필요 레벨: Lv. ' + Number(equipment.requireLevel));
    if (typeof equipment.underLevel != 'undefined') lines.push('- 장착 가능 최대 레벨: Lv. ' + Number(equipment.underLevel));
    if (typeof equipment.exactlyStar != 'undefined') lines.push('- 효과 적용 조건: 메인 캐릭터 카드 ' + (Number(equipment.exactlyStar) + 1) + '성');
    if (Array.isArray(equipment.require) && equipment.require.length > 0) {
        const equipments = getDataCache('Equipment', {});
        const reqNames = equipment.require.map(req => {
            if (req.type == '장신구') {
                const data = equipments.accessory && equipments.accessory[req.accessory_id];
                return data ? '<' + data.rarity + '> ' + data.name : '알 수 없는 장신구';
            }
            if (req.type == '무기') {
                const data = equipments.weapon && equipments.weapon[req.weapon_id];
                return data ? '<' + data.rarity + '> ' + data.name : '알 수 없는 무기';
            }
            if (req.type == '갑옷') {
                const data = equipments.armor && equipments.armor[req.armor_id];
                return data ? '<' + data.rarity + '> ' + data.name : '알 수 없는 갑옷';
            }
            return '알 수 없음';
        });
        lines.push('- 효과 적용 조건: ' + reqNames.join(', ') + ' 장착');
    }
    return lines.join('\n');
}

function formatEquipmentBaseStatLines(equipment, level) {
    if (!equipment) return '';
    const lvl = Number(level || 0);
    const stat = getEquipmentStatsAtLevel(equipment, lvl);
    const plusStat = getEquipmentPlusStatsAtLevel(equipment, lvl);
    const rangeStat = getEquipmentStatRangeAtLevel(equipment, lvl);
    const rangePlus = getEquipmentPlusStatRangeAtLevel(equipment, lvl);
    const statKeys = Object.keys(SUPPORT_STAT_LABELS_OR_FALLBACK());
    const plusKeys = Object.keys(SUPPORT_PLUS_STAT_LABELS_OR_FALLBACK());
    const lines = [];
    statKeys.forEach(key => {
        const hasBase = stat && typeof stat[key] != 'undefined';
        const range = Number(rangeStat[key] || 0);
        if (!hasBase && range == 0) return;
        const base = Number(stat[key] || 0);
        const label = SUPPORT_STAT_LABELS[key] || key;
        if (range > 0) lines.push('- ' + label + ' ' + formatStatValue(key, base) + ' ~ ' + formatStatValue(key, base + range));
        else lines.push('- ' + label + ' ' + formatStatValue(key, base));
    });
    plusKeys.forEach(key => {
        const hasBase = plusStat && typeof plusStat[key] != 'undefined';
        const range = Number(rangePlus[key] || 0);
        if (!hasBase && range == 0) return;
        const base = Number(plusStat[key] || 0);
        const label = SUPPORT_PLUS_STAT_LABELS[key] || key;
        if (range > 0) lines.push('- ' + label + ' ' + formatPlusStatValue(key, base) + ' ~ ' + formatPlusStatValue(key, base + range));
        else lines.push('- ' + label + ' ' + formatPlusStatValue(key, base));
    });
    if (typeof equipment.requireLevel != 'undefined') lines.push('- 장착 필요 레벨: Lv. ' + Number(equipment.requireLevel));
    if (typeof equipment.underLevel != 'undefined') lines.push('- 장착 가능 최대 레벨: Lv. ' + Number(equipment.underLevel));
    if (typeof equipment.exactlyStar != 'undefined') lines.push('- 효과 적용 조건: 메인 캐릭터 카드 ' + (Number(equipment.exactlyStar) + 1) + '성');
    if (Array.isArray(equipment.require) && equipment.require.length > 0) {
        const equipments = getDataCache('Equipment', {});
        const reqNames = equipment.require.map(req => {
            if (req.type == '장신구') {
                const data = equipments.accessory && equipments.accessory[req.accessory_id];
                return data ? '<' + data.rarity + '> ' + data.name : '알 수 없는 장신구';
            }
            if (req.type == '무기') {
                const data = equipments.weapon && equipments.weapon[req.weapon_id];
                return data ? '<' + data.rarity + '> ' + data.name : '알 수 없는 무기';
            }
            if (req.type == '갑옷') {
                const data = equipments.armor && equipments.armor[req.armor_id];
                return data ? '<' + data.rarity + '> ' + data.name : '알 수 없는 갑옷';
            }
            return '알 수 없음';
        });
        lines.push('- 효과 적용 조건: ' + reqNames.join(', ') + ' 장착');
    }
    if (Array.isArray(equipment.requireMainCard) && equipment.requireMainCard.length > 0) {
        const characterCards = readJson(CHARACTER_CARDS_PATH, []);
        const names = equipment.requireMainCard.map(id => {
            const card = characterCards[Number(id)];
            return card ? card.name : ('#' + id);
        });
        lines.push('- 장착 가능 메인 카드: ' + names.join(', '));
    }
    const dyn = getEquipmentDynamicBonusAtLevel(equipment, lvl);
    const stars = Object.keys(dyn).sort((a, b) => Number(a) - Number(b));
    stars.forEach(starKey => {
        const entry = dyn[starKey];
        const parts = [];
        Object.keys(entry.stat || {}).forEach(k => {
            if (Number(entry.stat[k] || 0) == 0) return;
            parts.push((SUPPORT_STAT_LABELS[k] || k) + ' ' + formatStatValue(k, entry.stat[k]));
        });
        Object.keys(entry.plusStat || {}).forEach(k => {
            if (Number(entry.plusStat[k] || 0) == 0) return;
            parts.push((SUPPORT_PLUS_STAT_LABELS[k] || k) + ' ' + formatPlusStatValue(k, entry.plusStat[k]));
        });
        if (parts.length == 0) return;
        lines.push('[ ' + (Number(starKey) + 1) + '성 보너스 ]');
        parts.forEach(p => lines.push('- ' + p));
    });
    return lines.join('\n');
}

// 라벨 맵을 늦은 시점에 참조하기 위한 헬퍼 (순환 참조 방지용)
function SUPPORT_STAT_LABELS_OR_FALLBACK() { return typeof SUPPORT_STAT_LABELS != 'undefined' ? SUPPORT_STAT_LABELS : {}; }
function SUPPORT_PLUS_STAT_LABELS_OR_FALLBACK() { return typeof SUPPORT_PLUS_STAT_LABELS != 'undefined' ? SUPPORT_PLUS_STAT_LABELS : {}; }

function getPotentialRarityLabel(rarity) {
    return { rare: '레어', epic: '에픽', unique: '유니크', legendary: '레전더리', bronze: '브론즈', silver: '실버', gold: '골드', platinum: '플레티넘' }[rarity] || rarity || '레어';
}

function getPotentialRarityKey(label) {
    return { '레어': 'rare', '에픽': 'epic', '유니크': 'unique', '레전더리': 'legendary', rare: 'rare', epic: 'epic', unique: 'unique', legendary: 'legendary' }[label] || 'rare';
}

function getPotentialRarityRank(label) {
    return { rare: 0, epic: 1, unique: 2, legendary: 3 }[getPotentialRarityKey(label)] || 0;
}

const POTENTIAL_REROLL_COST = {
    weapon: { rare: 80000, epic: 200000, unique: 680000, legendary: 1400000 },
    armor: { rare: 60000, epic: 150000, unique: 520000, legendary: 1070000 },
    accessory: { rare: 70000, epic: 180000, unique: 600000, legendary: 1240000 },
    support: { rare: 80000, epic: 200000, unique: 680000, legendary: 1400000 }
};

const POTENTIAL_UPGRADE = {
    rare: { next: 'epic', rate: 0.02381, guarantee: 62 },
    epic: { next: 'unique', rate: 0.009804, guarantee: 152 },
    unique: { next: 'legendary', rate: 0.007, guarantee: 214 }
};
const POTENTIAL_JEWEL_ITEM_NAME = '쥬얼';
const POTENTIAL_WHITE_JEWEL_ITEM_NAME = '화이트 쥬얼';
const POTENTIAL_MAGNIFIER_ITEM_NAME = '돋보기';
const POTENTIAL_JEWEL_DISCOUNT = 0.3;
const POTENTIAL_WHITE_JEWEL_DISCOUNT = 0.6;

function addPotentialStats(stat, plusStat, potential) {
    (potential && Array.isArray(potential.option) ? potential.option : []).forEach(option => {
        addStats(stat, option && option.stat || {});
        addStats(plusStat, option && option.plusStat || {});
    });
}

function applyPotentialDerivedStats(stats, user) {
    if (Number(stats.cardStarAtk || 0) != 0) stats.atk = Number(stats.atk || 0) + Number(stats.cardStarAtk || 0) * (Number(user.main_card && user.main_card.star || 0) + 1);
    if (Number(stats.level9Atk || 0) != 0) stats.atk = Number(stats.atk || 0) + Number(stats.level9Atk || 0) * Math.floor(Number(user.level || 1) / 9);
    if (Number(stats.atkPerMillionGold || 0) != 0) stats.atk = Number(stats.atk || 0) + Number(stats.atkPerMillionGold || 0) * Math.min(10, Math.floor(Number(user.gold || 0) / 1000000));
}

function getPotentialData() {
    return readJsonCached(POTENTIAL_PATH, {});
}

function pickPotentialGroup(type, rarity) {
    const data = getPotentialData();
    const table = data[type];
    const groups = table && Array.isArray(table[rarity]) ? table[rarity] : [];
    if (groups.length == 0) return null;
    const total = groups.reduce((sum, group) => sum + Number(group.rate || 0), 0);
    let roll = Math.random() * total;
    for (const group of groups) {
        roll -= Number(group.rate || 0);
        if (roll < 0) return group;
    }
    return groups[groups.length - 1];
}

function getPotentialOptionPoolKey(rarity, index) {
    const key = getPotentialRarityKey(rarity);
    if (key == 'rare') return 'bronze';
    if (key == 'epic') return index == 0 || Math.random() < 0.047 ? 'silver' : 'bronze';
    if (key == 'unique') return index == 0 || Math.random() < 0.019 ? 'gold' : 'silver';
    if (key == 'legendary') return index == 0 || Math.random() < 0.005 ? 'platinum' : 'gold';
    return 'bronze';
}

function rollPotentialOption(type, poolKey) {
    const group = pickPotentialGroup(type, poolKey);
    const rolls = Array.isArray(group && group.roll) ? group.roll : [];
    if (rolls.length == 0) return null;
    return clonePlain(rolls[randomInt(0, rolls.length - 1)]);
}

function rollEquipmentPotential(type, rarity) {
    const options = [];
    const tier = getPotentialRarityKey(rarity);
    for (let i = 0; i < 3; i++) {
        const poolKey = getPotentialOptionPoolKey(tier, i);
        const rolled = rollPotentialOption(type, poolKey);
        if (!rolled) return null;
        rolled.grade = poolKey;
        options.push(rolled);
    }
    return { rarity: getPotentialRarityLabel(tier), option: options, failCount: 0 };
}

function getPotentialDefaultGradeKey(rarity) {
    return { rare: 'bronze', epic: 'bronze', unique: 'silver', legendary: 'gold' }[getPotentialRarityKey(rarity)] || 'bronze';
}

function getPotentialGradeLabel(grade) {
    return { bronze: '브론즈', silver: '실버', gold: '골드', platinum: '플레티넘' }[grade] || '브론즈';
}

function formatPotentialOptionEntries(potential) {
    if (!potential || !Array.isArray(potential.option)) return [];
    const fallback = getPotentialDefaultGradeKey(potential.rarity);
    return potential.option.map(opt => {
        const text = formatEquipmentStatLines({ stat: opt && opt.stat || {}, plusStat: opt && opt.plusStat || {} });
        const lines = String(text || '').split('\n').filter(Boolean).map(l => l.replace(/^-\s*/, ''));
        const grade = (opt && opt.grade) || fallback;
        return { grade, gradeLabel: getPotentialGradeLabel(grade), text: lines.join(', ') };
    });
}

// 웹 도감용: 잠재능력 옵션 표 (장비 타입 × 등급 × 라인별 확률/옵션)
const POTENTIAL_DEX_TYPE_LABELS = { weapon: '무기', armor: '갑옷', accessory: '장신구', support: '보조장비' };

function formatPotentialRollText(roll) {
    const text = formatEquipmentStatLines({ stat: (roll && roll.stat) || {}, plusStat: (roll && roll.plusStat) || {} });
    return String(text || '').split('\n').filter(Boolean).map(l => l.replace(/^-\s*/, '')).join(', ');
}

function buildPotentialDex() {
    const data = getPotentialData();
    const gradeOrder = ['bronze', 'silver', 'gold', 'platinum'];
    const types = Object.keys(POTENTIAL_DEX_TYPE_LABELS).filter(t => data[t]).map(type => {
        const grades = gradeOrder.filter(g => Array.isArray(data[type][g])).map(grade => {
            const groups = data[type][grade];
            const total = groups.reduce((sum, g) => sum + Number(g.rate || 0), 0) || 1;
            return {
                grade,
                gradeLabel: getPotentialGradeLabel(grade),
                groups: groups.map(g => ({
                    percent: Math.round(Number(g.rate || 0) / total * 1000) / 10,
                    optionPercent: Array.isArray(g.roll) && g.roll.length ? Number((Number(g.rate || 0) / total / g.roll.length * 100).toFixed(4)) : 0,
                    options: (Array.isArray(g.roll) ? g.roll : []).map(formatPotentialRollText).filter(Boolean)
                }))
            };
        });
        return { type, label: POTENTIAL_DEX_TYPE_LABELS[type], grades };
    });
    return { types };
}

function getUpgradeTicketTargets(user, ugLevel) {
    return getAllUserEquipments(user)
        .map((entry, index) => {
            const type = entry.equip.type || entry.type;
            const equipment = getEquipmentData(type, entry.equip.id);
            if (!equipment) return null;
            const maxLevel = Array.isArray(equipment.upgrade) ? equipment.upgrade.length : 0;
            if (maxLevel < ugLevel) return null;
            if (Number(entry.equip.level || 0) >= ugLevel) return null;
            return { number: index + 1, entry, type, equipment };
        })
        .filter(Boolean);
}

function formatUpgradeTicketTargetList(targets, ugLevel) {
    const lines = ['[ +' + ugLevel + ' 강화 대상 ]', VIEWMORE];
    targets.forEach(target => {
        const lvl = Number(target.entry.equip.level || 0);
        const lockMark = target.entry.equip.locked ? ' 🔒' : '';
        const equippedMark = target.entry.source == 'equipped' ? ' (장착)' : '';
        lines.push('[' + target.number + '] <' + target.equipment.rarity + '> ' + getEquipmentDisplayName(target.equipment, target.entry.equip) + (lvl > 0 ? ' +' + lvl : '') + equippedMark + lockMark);
    });
    return lines.join('\n');
}

function applyUpgradeTicket(user, numberArg) {
    const pending = user.pendingAction;
    if (!pending || pending.type != '장비강화권') return '❌ 진행 중인 장비 강화권 사용이 없습니다.';
    const number = Number(numberArg);
    if (!Number.isInteger(number) || number < 1) return '❌ /RPGenius 선택 [장비번호]';
    const selected = getAllUserEquipments(user)[number - 1];
    if (!selected) return '❌ 존재하지 않는 장비 번호입니다.';
    const type = selected.equip.type || selected.type;
    const equipment = getEquipmentData(type, selected.equip.id);
    if (!equipment) return '❌ 잘못된 장비 데이터입니다.';
    const ugLevel = Number(pending.ugLevel || 0);
    const ugRoll = Number(pending.ugRoll || 0);
    const maxLevel = Array.isArray(equipment.upgrade) ? equipment.upgrade.length : 0;
    if (maxLevel < ugLevel) return '❌ +' + ugLevel + ' 강화가 불가능한 장비입니다.';
    if (Number(selected.equip.level || 0) >= ugLevel) return '❌ 이미 +' + ugLevel + ' 이상으로 강화된 장비입니다.';
    user.pendingAction = null;
    const beforeLevel = Number(selected.equip.level || 0);
    const success = Math.random() < ugRoll;
    const lines = ['[ +' + ugLevel + ' 장비 강화권 ]'];
    lines.push('- 대상: <' + equipment.rarity + '> ' + getEquipmentDisplayName(equipment, selected.equip) + (beforeLevel > 0 ? ' +' + beforeLevel : ''));
    lines.push('- 성공 확률: ' + (Math.round(ugRoll * 10000) / 100) + '%');
    if (success) {
        selected.equip.level = ugLevel;
        recordEnhanceSuccess(user, ugLevel);
        lines.push('✨ +' + ugLevel + ' 강화 성공!\n' + getEquipmentDisplayName(equipment, selected.equip) + ' +' + beforeLevel + ' -> +' + ugLevel);
    } else {
        lines.push('❌ +' + ugLevel + ' 강화 실패..');
    }
    return lines.join('\n');
}

function getSoulTargets(user) {
    return getAllUserEquipments(user)
        .map((entry, index) => {
            const type = entry.equip.type || entry.type;
            if (!['weapon', 'hat', 'armor', 'pants', 'shoes'].includes(type)) return null;
            if (entry.equip.soul && !isSoulExpired(entry.equip.soul)) return null;
            const equipment = getEquipmentData(type, entry.equip.id);
            if (!equipment) return null;
            return { number: index + 1, entry, type, equipment };
        })
        .filter(Boolean);
}

function formatSoulTargetList(targets) {
    const lines = ['[ 영혼 부여 대상 ]', VIEWMORE];
    targets.forEach(target => {
        const lvl = Number(target.entry.equip.level || 0);
        const lockMark = target.entry.equip.locked ? ' 🔒' : '';
        const equippedMark = target.entry.source == 'equipped' ? ' (장착)' : '';
        lines.push('[' + target.number + '] <' + target.equipment.rarity + '> ' + getEquipmentDisplayName(target.equipment, target.entry.equip) + (lvl > 0 ? ' +' + lvl : '') + equippedMark + lockMark);
    });
    return lines.join('\n');
}

function applySoulToEquipment(user, numberArg) {
    const pending = user.pendingAction;
    if (!pending || pending.type != '영혼부여') return '❌ 진행 중인 영혼석 사용이 없습니다.';
    const soulData = pending.soul;
    if (!soulData || typeof soulData != 'object') { user.pendingAction = null; return '❌ 영혼석 데이터가 잘못되었습니다.'; }
    const number = Number(numberArg);
    if (!Number.isInteger(number) || number < 1) return '❌ /RPGenius 선택 [장비번호]';
    const selected = getAllUserEquipments(user)[number - 1];
    if (!selected) return '❌ 존재하지 않는 장비 번호입니다.';
    const type = selected.equip.type || selected.type;
    if (!['weapon', 'hat', 'armor', 'pants', 'shoes'].includes(type)) return '❌ 영혼은 무기 또는 방어구에만 부여할 수 있습니다.';
    const equipment = getEquipmentData(type, selected.equip.id);
    if (!equipment) return '❌ 잘못된 장비 데이터입니다.';
    if (selected.equip.soul && !isSoulExpired(selected.equip.soul)) return '❌ 이미 영혼이 깃든 장비입니다.';
    const slot = soulData[type];
    if (!slot || typeof slot != 'object') return '❌ 해당 장비 부위에 부여할 수 있는 영혼 정보가 없습니다.';
    const days = Number(soulData.date || 0);
    const expiresAt = days > 0 ? Date.now() + days * 86400000 : 0;
    selected.equip.soul = {
        name: soulData.name || '',
        expired_at: expiresAt,
        stat: Object.assign({}, slot.stat || {}),
        plusStat: Object.assign({}, slot.plusStat || {})
    };
    user.pendingAction = null;
    const lvl = Number(selected.equip.level || 0);
    const lines = ['✨ ' + (soulData.name || '') + '의 영혼이 깃들었습니다.'];
    lines.push('- 대상: <' + equipment.rarity + '> ' + getEquipmentDisplayName(equipment, selected.equip) + (lvl > 0 ? ' +' + lvl : ''));
    if (expiresAt > 0) lines.push('- 유지 기간: ' + days + '일 (만료: ' + new Date(expiresAt).toLocaleString('ko-KR') + ')');
    const soulStatText = formatEquipmentStatLines({ stat: slot.stat || {}, plusStat: slot.plusStat || {} });
    if (soulStatText) lines.push('', '[ 영혼 효과 ]', ...String(soulStatText).split('\n').filter(Boolean));
    return lines.join('\n');
}

function getOrbTargets(user, orbData) {
    const parts = Array.isArray(orbData && orbData.parts) ? orbData.parts : [];
    return getAllUserEquipments(user)
        .map((entry, index) => {
            const type = entry.equip.type || entry.type;
            if (!parts.includes(type)) return null;
            const equipment = getEquipmentData(type, entry.equip.id);
            if (!equipment) return null;
            return { number: index + 1, entry, type, equipment };
        })
        .filter(Boolean);
}

function formatOrbTargetList(targets) {
    const lines = ['[ 보주 부여 대상 ]', VIEWMORE];
    targets.forEach(target => {
        const lvl = Number(target.entry.equip.level || 0);
        const lockMark = target.entry.equip.locked ? ' 🔒' : '';
        const equippedMark = target.entry.source == 'equipped' ? ' (장착)' : '';
        const orbMark = target.entry.equip.orb ? ' [' + (target.entry.equip.orb.name || '보주') + ']' : '';
        lines.push('[' + target.number + '] <' + target.equipment.rarity + '> ' + getEquipmentDisplayName(target.equipment, target.entry.equip) + (lvl > 0 ? ' +' + lvl : '') + equippedMark + lockMark + orbMark);
    });
    return lines.join('\n');
}

// 장비당 보주 1개. 이미 부여된 장비를 고르면 확인 단계를 거쳐 교체한다
function applyOrbToEquipment(user, numberArg, confirmed) {
    const pending = user.pendingAction;
    if (!pending || pending.type != '보주부여') return '❌ 진행 중인 보주 사용이 없습니다.';
    const orbData = findOrbByName(pending.orbName);
    if (!orbData) { user.pendingAction = null; return '❌ 보주 데이터가 잘못되었습니다.'; }
    const number = Number(numberArg);
    if (!Number.isInteger(number) || number < 1) return '❌ /RPGenius 선택 [장비번호]';
    const selected = getAllUserEquipments(user)[number - 1];
    if (!selected) return '❌ 존재하지 않는 장비 번호입니다.';
    const type = selected.equip.type || selected.type;
    if (!(orbData.parts || []).includes(type)) return '❌ ' + orbData.name + '을(를) 부여할 수 없는 부위입니다.';
    const equipment = getEquipmentData(type, selected.equip.id);
    if (!equipment) return '❌ 잘못된 장비 데이터입니다.';
    const lvl = Number(selected.equip.level || 0);
    const title = '<' + equipment.rarity + '> ' + getEquipmentDisplayName(equipment, selected.equip) + (lvl > 0 ? ' +' + lvl : '');
    if (selected.equip.orb && !confirmed) {
        pending.equipNumber = number;
        return ['❗ 이미 보주가 부여된 장비입니다. 교체하시겠습니까?', '- 대상: ' + title, '']
            .concat(formatOrbLines(selected.equip.orb))
            .concat(['', '기존 보주는 사라집니다.', '/RPGenius 확인', '/RPGenius 사용취소']).join('\n');
    }
    const orb = { name: orbData.name };
    if (orbData.stat) orb.stat = Object.assign({}, orbData.stat);
    if (orbData.plusStat) orb.plusStat = Object.assign({}, orbData.plusStat);
    if (orbData.element) orb.element = orbData.element;
    selected.equip.orb = orb;
    user.pendingAction = null;
    return ['✨ ' + orbData.name + '을(를) 부여했습니다.', '- 대상: ' + title, ''].concat(formatOrbLines(orb)).join('\n');
}

function getSpecterTargetTypes(specter) {
    if (specter?.type === '광폭') return ['일반', '전직', '각성'];
    return specter && specter.type === '각성' ? ['일반', '전직'] : ['일반'];
}

// 번호는 인벤토리 카드 번호를 유지한다.
function getSpecterTargets(user, specter) {
    const types = getSpecterTargetTypes(specter);
    const cards = user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card : [];
    return cards
        .map((card, index) => ({ number: index + 1, card }))
        .filter(target => target.card && types.includes(target.card.type || '일반'));
}

function formatSpecterTargetList(targets) {
    const lines = ['[ 스펙터 부여 대상 ]', VIEWMORE];
    targets.forEach(target => {
        const specterMark = [target.card.specter, target.card.awakeningSpecter, target.card.berserkSpecter].filter(Boolean).map(name => ' [' + name + ']').join('');
        lines.push('[' + target.number + '] ' + formatUserCard(target.card) + specterMark);
    });
    return lines.join('\n');
}

// 전직·각성·광폭 스펙터를 각각 1개씩 부여한다. 같은 타입만 확인 후 교체한다.
function applySpecterToCard(user, numberArg, confirmed) {
    const pending = user.pendingAction;
    if (!pending || pending.type != '스펙터부여') return '❌ 진행 중인 스펙터 사용이 없습니다.';
    const specterData = findSpecterByName(pending.specterName);
    if (!specterData) { user.pendingAction = null; return '❌ 스펙터 데이터가 잘못되었습니다.'; }
    const number = Number(numberArg);
    if (!Number.isInteger(number) || number < 1) return '❌ /RPGenius 선택 [카드번호]';
    const cards = user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card : [];
    const card = cards[number - 1];
    if (!card) return '❌ 존재하지 않는 카드 번호입니다.';
    const types = getSpecterTargetTypes(specterData);
    if (!types.includes(card.type || '일반')) return '❌ 이 스펙터는 ' + types.join('·') + ' 카드에만 부여할 수 있습니다.';
    const specterKey = { 각성: 'awakeningSpecter', 광폭: 'berserkSpecter' }[specterData.type] || 'specter';
    if (card[specterKey] && !confirmed) {
        pending.cardNumber = number;
        const existing = findSpecterByName(card[specterKey]);
        return ['❗ 이미 스펙터가 부여된 카드입니다. 교체하시겠습니까?', '- 대상: ' + formatUserCard(card), '']
            .concat(existing ? formatSpecterLines(existing, card.star) : ['[ 스펙터 ] ' + card[specterKey]])
            .concat(['', '같은 타입의 기존 스펙터가 사라집니다.', '/RPGenius 확인', '/RPGenius 사용취소']).join('\n');
    }
    card[specterKey] = specterData.name;
    user.pendingAction = null;
    return ['✨ ' + specterData.name + '을(를) 부여했습니다.', '- 대상: ' + formatUserCard(card), '']
        .concat(formatSpecterLines(specterData, card.star)).join('\n');
}

function getPotentialAwakenTargets(user, tier) {
    const tierRank = tier ? getPotentialRarityRank(tier) : null;
    return getAllUserEquipments(user)
        .map((entry, index) => {
            const type = entry.equip.type || entry.type;
            const equipment = getEquipmentData(type, entry.equip.id);
            if (!equipment) return null;
            if (!getPotentialData()[getPotentialEquipmentType(type)]) return null;
            if (tierRank == null) {
                if (entry.equip.potential) return null;
            } else {
                const curRank = entry.equip.potential ? getPotentialRarityRank(entry.equip.potential.rarity) : -1;
                if (curRank >= tierRank) return null;
            }
            return { number: index + 1, entry, type, equipment };
        })
        .filter(Boolean);
}

function formatPotentialAwakenTargetList(targets) {
    const lines = ['[ 잠재능력 부여 대상 ]', VIEWMORE];
    targets.forEach(target => {
        const lvl = Number(target.entry.equip.level || 0);
        const lockMark = target.entry.equip.locked ? ' 🔒' : '';
        const equippedMark = target.entry.source == 'equipped' ? ' (장착)' : '';
        lines.push('[' + target.number + '] <' + target.equipment.rarity + '> ' + getEquipmentDisplayName(target.equipment, target.entry.equip) + (lvl > 0 ? ' +' + lvl : '') + equippedMark + lockMark);
    });
    return lines.join('\n');
}

function awakenEquipmentPotential(user, numberArg) {
    const pending = user.pendingAction;
    if (!pending || pending.type != '잠재능력부여') return '❌ 진행 중인 잠재능력 부여가 없습니다.';
    const number = Number(numberArg);
    if (!Number.isInteger(number) || number < 1) return '❌ /RPGenius 선택 [장비번호]';
    const selected = getAllUserEquipments(user)[number - 1];
    if (!selected) return '❌ 존재하지 않는 장비 번호입니다.';
    const type = selected.equip.type || selected.type;
    const equipment = getEquipmentData(type, selected.equip.id);
    if (!equipment) return '❌ 잘못된 장비 데이터입니다.';
    if (!getPotentialData()[getPotentialEquipmentType(type)]) return '❌ 해당 장비 타입에는 잠재능력을 부여할 수 없습니다.';
    const tierKey = pending.tier || null;
    if (tierKey) {
        const curRank = selected.equip.potential ? getPotentialRarityRank(selected.equip.potential.rarity) : -1;
        if (curRank >= getPotentialRarityRank(tierKey)) return '❌ 이미 ' + getPotentialRarityLabel(tierKey) + ' 이상의 잠재능력이 부여된 장비입니다.';
    } else if (selected.equip.potential) {
        return '❌ 이미 잠재능력이 부여된 장비입니다.';
    }
    const potential = rollEquipmentPotential(getPotentialEquipmentType(type), tierKey || undefined);
    if (!potential) return '❌ 잠재능력 데이터를 찾을 수 없습니다.';
    selected.equip.potential = potential;
    user.pendingAction = null;
    const lvl = Number(selected.equip.level || 0);
    return ['✅ 잠재능력을 부여했습니다.', '- <' + equipment.rarity + '> ' + getEquipmentDisplayName(equipment, selected.equip) + (lvl > 0 ? ' +' + lvl : ''), '', ...formatPotentialLines(potential)].join('\n');
}

function getPotentialRerollCost(type, rarity) {
    const tier = getPotentialRarityKey(rarity);
    const potentialType = getPotentialEquipmentType(type);
    return Number(POTENTIAL_REROLL_COST[potentialType] && POTENTIAL_REROLL_COST[potentialType][tier] || 0);
}

function getItemIdByName(name) {
    const items = getDataCache('Item', []);
    return items.findIndex(item => item && item.name == name);
}

function rerollEquipmentPotential(user, numberArg, jewelChoice) {
    if (user.potentialAuto || user.pendingAction) return '❌ 진행 중인 재설정 또는 선택을 먼저 완료해주세요.';
    const number = Number(numberArg);
    if (!Number.isInteger(number) || number < 1) return '❌ /RPGenius 잠재능력 재설정 [장비번호]';
    const selected = getAllUserEquipments(user)[number - 1];
    if (!selected) return '❌ 존재하지 않는 장비 번호입니다.';
    const type = selected.equip.type || selected.type;
    const equipment = getEquipmentData(type, selected.equip.id);
    if (!equipment) return '❌ 잘못된 장비 데이터입니다.';
    if (!selected.equip.potential) return '❌ 잠재능력이 부여된 장비만 재설정할 수 있습니다.';
    if (!getPotentialData()[getPotentialEquipmentType(type)]) return '❌ 해당 장비 타입에는 잠재능력을 재설정할 수 없습니다.';
    const currentTier = getPotentialRarityKey(selected.equip.potential.rarity);
    const baseCost = getPotentialRerollCost(type, currentTier);
    if (baseCost <= 0) return '❌ 잠재능력 재설정 비용 정보를 찾을 수 없습니다.';
    const whiteJewelItemId = getItemIdByName(POTENTIAL_WHITE_JEWEL_ITEM_NAME);
    const jewelItemId = getItemIdByName(POTENTIAL_JEWEL_ITEM_NAME);
    const ownWhite = whiteJewelItemId != -1 && getInventoryItemCount(user, whiteJewelItemId) > 0;
    const ownJewel = jewelItemId != -1 && getInventoryItemCount(user, jewelItemId) > 0;
    let hasWhiteJewel, hasJewel;
    if (jewelChoice === 'white') { if (!ownWhite) return '❌ 화이트 쥬얼이 부족합니다.'; hasWhiteJewel = true; hasJewel = false; }
    else if (jewelChoice === 'jewel') { if (!ownJewel) return '❌ 쥬얼이 부족합니다.'; hasWhiteJewel = false; hasJewel = true; }
    else if (jewelChoice === 'none') { hasWhiteJewel = false; hasJewel = false; }
    else { hasWhiteJewel = ownWhite; hasJewel = !ownWhite && ownJewel; } // 미지정: 기존 자동 선택
    const useJewel = hasWhiteJewel || hasJewel;
    const usedJewelItemId = hasWhiteJewel ? whiteJewelItemId : (hasJewel ? jewelItemId : -1);
    const usedJewelName = hasWhiteJewel ? POTENTIAL_WHITE_JEWEL_ITEM_NAME : POTENTIAL_JEWEL_ITEM_NAME;
    const discountRate = hasWhiteJewel ? POTENTIAL_WHITE_JEWEL_DISCOUNT : (hasJewel ? POTENTIAL_JEWEL_DISCOUNT : 0);
    const cost = Math.max(0, Math.floor(baseCost * (1 - discountRate)));
    if (Number(user.gold || 0) < cost) return '❌ 골드가 부족합니다.\n- 필요 골드: 🪙 ' + comma(cost) + '\n- 보유 골드: 🪙 ' + comma(user.gold || 0);

    user.gold = Number(user.gold || 0) - cost;
    if (useJewel && !removeInventoryItem(user, usedJewelItemId, 1)) {
        user.gold = Number(user.gold || 0) + cost;
        return '❌ ' + usedJewelName + ' 소모에 실패했습니다.';
    }
    let nextTier = currentTier;
    let upgraded = false;
    let guaranteed = false;
    const upgrade = POTENTIAL_UPGRADE[currentTier];
    const previousFailCount = Number(selected.equip.potential.failCount || 0);
    const jewelUpgradeBonus = useJewel && currentTier != 'unique';
    const failIncrement = jewelUpgradeBonus ? 2 : 1;
    if (upgrade) {
        guaranteed = previousFailCount + failIncrement >= Number(upgrade.guarantee || 0);
        upgraded = guaranteed || Math.random() < Number(upgrade.rate || 0) * (jewelUpgradeBonus ? 2 : 1);
        if (upgraded) nextTier = upgrade.next;
    }
    const potential = rollEquipmentPotential(getPotentialEquipmentType(type), nextTier);
    if (!potential) {
        user.gold = Number(user.gold || 0) + cost;
        if (useJewel) addInventoryItem(user, usedJewelItemId, 1);
        return '❌ 잠재능력 데이터를 찾을 수 없어 골드를 반환했습니다.';
    }
    selected.equip.potential.failCount = upgrade && !upgraded ? previousFailCount + failIncrement : 0;
    potential.failCount = selected.equip.potential.failCount;
    const oldPotential = JSON.parse(JSON.stringify(selected.equip.potential));
    user.pendingAction = {
        type: '잠재능력재설정확인',
        number: number,
        targetUid: ensureEquipmentUid(selected.equip),
        oldPotential: oldPotential,
        newPotential: potential,
        cost: cost,
        useJewel: useJewel,
        currentTier: currentTier,
        nextTier: nextTier,
        upgraded: upgraded,
        guaranteed: guaranteed
    };
    const lvl = Number(selected.equip.level || 0);
    const lines = [
        '[ 잠재능력 재설정 ]',
        '- <' + equipment.rarity + '> ' + getEquipmentDisplayName(equipment, selected.equip) + (lvl > 0 ? ' +' + lvl : ''),
        '- 소모 골드: 🪙 ' + comma(cost)
    ];
    if (useJewel) {
        const discountText = ' ㄴ 골드 소모 ' + Math.round(discountRate * 100) + '% 감소';
        lines.push('- ' + usedJewelName + ' x1 소모' + (jewelUpgradeBonus ? '\n' + discountText + '\n ㄴ 승급 확률/카운트 2배' : '\n' + discountText));
    }
    if (upgraded) lines.push('- 잠재능력 티어: ' + getPotentialRarityLabel(currentTier) + ' → ' + getPotentialRarityLabel(nextTier) + (guaranteed ? ' (확정)' : ''));
    else if (upgrade) lines.push('- 승급 확정까지: ' + comma(selected.equip.potential.failCount) + '/' + comma(upgrade.guarantee));
    lines.push('', '[ 이전 잠재능력 ]');
    formatPotentialLines(oldPotential).forEach(line => { if (! line.startsWith("[잠재능력]")) lines.push(line) });
    lines.push('', '[ 새로운 잠재능력 ]');
    formatPotentialLines(potential).forEach(line => { if (! line.startsWith("[잠재능력]")) lines.push(line) });
    lines.push('', '적용하시겠습니까?\n소모된 골드/' + usedJewelName + '은 반환되지 않습니다.\n');
    lines.push('/RPGenius 재설정확인');
    lines.push('/RPGenius 재설정포기');
    return lines.join('\n');
}

function confirmPotentialReroll(user) {
    const pending = user.pendingAction;
    if (!pending || pending.type != '잠재능력재설정확인') return '❌ 진행 중인 잠재능력 재설정이 없습니다.';
    const selected = pending.targetUid ? getAllUserEquipments(user).find(entry => entry.equip.uid === pending.targetUid) : getAllUserEquipments(user)[Number(pending.number) - 1];
    if (!selected) { user.pendingAction = null; return '❌ 대상 장비를 찾을 수 없습니다.'; }
    const equipment = getEquipmentData(selected.equip.type || selected.type, selected.equip.id);
    if (!equipment) { user.pendingAction = null; return '❌ 잘못된 장비 데이터입니다.'; }
    if (!isDeepStrictEqual(selected.equip.potential, pending.oldPotential)) return '❌ 대상 잠재능력이 변경되었습니다. 이전 유지를 선택해주세요.';
    selected.equip.potential = pending.newPotential;
    const lvl = Number(selected.equip.level || 0);
    const lines = [
        '✅ 잠재능력을 재설정했습니다.',
        '- <' + equipment.rarity + '> ' + getEquipmentDisplayName(equipment, selected.equip) + (lvl > 0 ? ' +' + lvl : '')
    ];
    lines.push('', ...formatPotentialLines(pending.newPotential));
    user.pendingAction = null;
    return lines.join('\n');
}

function cancelPotentialReroll(user, force) {
    const pending = user.pendingAction;
    if (!pending || pending.type != '잠재능력재설정확인') return '❌ 진행 중인 잠재능력 재설정이 없습니다.';
    if (pending.upgraded && !force) {
        return [
            '❗ 잠재능력 티어가 승급합니다.',
            '- ' + getPotentialRarityLabel(pending.currentTier) + ' → ' + getPotentialRarityLabel(pending.nextTier) + (pending.guaranteed ? ' (확정)' : ''),
            '취소하면 이 승급도 함께 사라지며, 소모된 골드' + (pending.useJewel ? '/쥬얼은' : '는') + ' 반환되지 않습니다.',
            '',
            '정말 포기하시려면 아래 명령어를 입력해주세요.',
            '/RPGenius 재설정포기확정'
        ].join('\n');
    }
    user.pendingAction = null;
    return '✅ 잠재능력이 유지됩니다.';
}

// ===== 웹 잠재능력 래퍼 =====

// 해당 장비 타입이 잠재능력을 지원하는지
function equipmentTypeSupportsPotential(type) {
    return !!getPotentialData()[getPotentialEquipmentType(type)];
}

// 웹: 돋보기를 소모해 잠재능력 부여
function webAwakenPotential(user, number) {
    if (user.potentialAuto || user.pendingAction) return { error: '진행 중인 재설정 또는 선택을 먼저 완료해주세요.' };
    const idx = Number(number);
    if (!Number.isInteger(idx) || idx < 1) return { error: '잘못된 장비 번호입니다.' };
    const selected = getAllUserEquipments(user)[idx - 1];
    if (!selected) return { error: '존재하지 않는 장비입니다.' };
    const type = selected.equip.type || selected.type;
    const equipment = getEquipmentData(type, selected.equip.id);
    if (!equipment) return { error: '잘못된 장비 데이터입니다.' };
    if (selected.equip.potential) return { error: '이미 잠재능력이 부여된 장비입니다.' };
    if (!equipmentTypeSupportsPotential(type)) return { error: '해당 장비 타입에는 잠재능력을 부여할 수 없습니다.' };
    const magId = getItemIdByName(POTENTIAL_MAGNIFIER_ITEM_NAME);
    if (magId == -1 || getInventoryItemCount(user, magId) < 1) return { error: '돋보기가 부족합니다.' };
    const potential = rollEquipmentPotential(getPotentialEquipmentType(type));
    if (!potential) return { error: '잠재능력 데이터를 찾을 수 없습니다.' };
    removeInventoryItem(user, magId, 1);
    selected.equip.potential = potential;
    return { ok: true, potential };
}

// 웹: 재설정 모달용 정보 (현재 잠재능력, 쥬얼 보유, 옵션별 비용)
function getPotentialRerollInfo(user, number, includeTargets = true) {
    const idx = Number(number);
    if (!Number.isInteger(idx) || idx < 1) return { error: '잘못된 장비 번호입니다.' };
    const selected = getAllUserEquipments(user)[idx - 1];
    if (!selected) return { error: '존재하지 않는 장비입니다.' };
    const type = selected.equip.type || selected.type;
    if (!equipmentTypeSupportsPotential(type)) return { error: '해당 장비 타입에는 잠재능력을 재설정할 수 없습니다.' };
    if (!selected.equip.potential) return { error: '잠재능력이 부여된 장비만 재설정할 수 있습니다.' };
    const currentTier = getPotentialRarityKey(selected.equip.potential.rarity);
    const baseCost = getPotentialRerollCost(type, currentTier);
    const whiteJewelItemId = getItemIdByName(POTENTIAL_WHITE_JEWEL_ITEM_NAME);
    const jewelItemId = getItemIdByName(POTENTIAL_JEWEL_ITEM_NAME);
    const whiteCount = whiteJewelItemId != -1 ? getInventoryItemCount(user, whiteJewelItemId) : 0;
    const jewelCount = jewelItemId != -1 ? getInventoryItemCount(user, jewelItemId) : 0;
    const upgrade = POTENTIAL_UPGRADE[currentTier] || null;
    const failCount = Number(selected.equip.potential.failCount || 0);
    const costOf = discount => Math.max(0, Math.floor(baseCost * (1 - discount)));
    return {
        ok: true,
        currentTier,
        currentTierLabel: getPotentialRarityLabel(currentTier),
        current: { tierKey: currentTier, tierLabel: getPotentialRarityLabel(currentTier), entries: formatPotentialOptionEntries(selected.equip.potential) },
        jewels: { jewel: jewelCount, white: whiteCount },
        options: {
            none: { cost: costOf(0), discountPct: 0 },
            jewel: { cost: costOf(POTENTIAL_JEWEL_DISCOUNT), discountPct: Math.round(POTENTIAL_JEWEL_DISCOUNT * 100), available: jewelCount > 0 },
            white: { cost: costOf(POTENTIAL_WHITE_JEWEL_DISCOUNT), discountPct: Math.round(POTENTIAL_WHITE_JEWEL_DISCOUNT * 100), available: whiteCount > 0 }
        },
        upgrade: upgrade ? { next: getPotentialRarityLabel(upgrade.next), guarantee: Number(upgrade.guarantee || 0), failCount } : null,
        ...(includeTargets ? { targetOptions: getPotentialTargetOptions(getPotentialEquipmentType(type), currentTier) } : {}),
        gold: Number(user.gold || 0)
    };
}

// 웹: 재설정 실행 (롤 + pending 설정). 비교용 구조 반환
function webRerollPotential(user, number, jewelChoice) {
    const msg = rerollEquipmentPotential(user, number, jewelChoice);
    if (typeof msg === 'string' && msg.startsWith('❌')) return { error: msg.replace(/^❌\s*/, '') };
    return getPotentialRerollResult(user, user.pendingAction);
}

function getPotentialRerollResult(user, p, includeCombatPower = true) {
    if (!p || p.type !== '잠재능력재설정확인') return { error: '재설정에 실패했습니다.' };
    const selected = p.targetUid ? getAllUserEquipments(user).find(entry => entry.equip.uid === p.targetUid) : getAllUserEquipments(user)[Number(p.number) - 1];
    let combatPower = null;
    if (includeCombatPower && selected && selected.equip) {
        const currentPotential = selected.equip.potential;
        try {
            selected.equip.potential = p.oldPotential;
            const oldPower = Number(calculateCombatPower(user).total || 0);
            selected.equip.potential = p.newPotential;
            const newPower = Number(calculateCombatPower(user).total || 0);
            combatPower = { old: oldPower, new: newPower, diff: newPower - oldPower };
        } finally {
            selected.equip.potential = currentPotential;
        }
    }
    return {
        ok: true,
        cost: p.cost,
        useJewel: p.useJewel,
        upgraded: p.upgraded,
        guaranteed: p.guaranteed,
        currentTierLabel: getPotentialRarityLabel(p.currentTier),
        nextTierLabel: getPotentialRarityLabel(p.nextTier),
        old: { tierKey: getPotentialRarityKey(p.oldPotential.rarity), tierLabel: getPotentialRarityLabel(p.oldPotential.rarity), entries: formatPotentialOptionEntries(p.oldPotential) },
        new: { tierKey: getPotentialRarityKey(p.newPotential.rarity), tierLabel: getPotentialRarityLabel(p.newPotential.rarity), entries: formatPotentialOptionEntries(p.newPotential) },
        combatPower
    };
}

const POTENTIAL_GOAL_GRADES = ['bronze', 'silver', 'gold', 'platinum'];
function potentialOptionKey(option) {
    return ['stat', 'plusStat'].flatMap(group => Object.keys(option && option[group] || {}).sort().map(key => group + ':' + key)).join('|');
}

function getPotentialTargetOptions(type, tier) {
    const data = getPotentialData()[type] || {}, options = new Map();
    const minGrade = { rare: 0, epic: 0, unique: 1, legendary: 2 }[tier] || 0;
    for (const grade of POTENTIAL_GOAL_GRADES.slice(minGrade)) for (const group of data[grade] || []) {
        if (!(group.rate > 0)) continue;
        for (const roll of group.roll || []) {
            const key = potentialOptionKey(roll);
            if (!key) continue;
            if (!options.has(key)) options.set(key, { key, label: key.split('|').map(part => {
                const [kind, stat] = part.split(':');
                return (kind === 'stat' ? EQUIP_STAT_LABELS : EQUIP_PLUSSTAT_LABELS)[stat] || stat;
            }).join(' / '), grades: [] });
            if (!options.get(key).grades.includes(grade)) options.get(key).grades.push(grade);
        }
    }
    return [...options.values()];
}

function potentialTargetKeys(target) {
    return Array.isArray(target?.keys) ? target.keys : target?.key ? [target.key] : [];
}

function matchPotentialGoals(potential, targets) {
    const lines = potential?.option || [];
    let best = { matched: targets.map(target => !target), lineMatches: lines.map(() => null) }, bestCount = -1;
    // 최대 세 조건을 서로 다른 줄에 배정한다. 겹치는 허용 옵션과 최소 등급은 최대 일치 조합으로 판정한다.
    function visit(index, matched, assignments, count) {
        if (index === targets.length) {
            if (count > bestCount) { bestCount = count; best = { matched: [...matched], lineMatches: [...assignments] }; }
            return;
        }
        const target = targets[index];
        if (!target) { matched[index] = true; visit(index + 1, matched, assignments, count); return; }
        const keys = potentialTargetKeys(target);
        for (let line = 0; line < lines.length; line++) {
            const option = lines[line];
            if (assignments[line] !== null || !keys.includes(potentialOptionKey(option))
                || POTENTIAL_GOAL_GRADES.indexOf(option.grade || getPotentialDefaultGradeKey(potential.rarity)) < POTENTIAL_GOAL_GRADES.indexOf(target.grade)) continue;
            matched[index] = true; assignments[line] = index;
            visit(index + 1, matched, assignments, count + 1);
            assignments[line] = null;
        }
        matched[index] = false;
        visit(index + 1, matched, assignments, count);
    }
    visit(0, [], lines.map(() => null), 0);
    return best;
}

function getPotentialAutoTarget(user) {
    return getAllUserEquipments(user).find(entry => entry.equip.uid === user.potentialAuto?.targetUid);
}

function getPotentialAutoView(user, detailed = true) {
    const run = user.potentialAuto;
    if (!run) return null;
    const target = getPotentialAutoTarget(user);
    const number = target ? getAllUserEquipments(user).findIndex(entry => entry.equip.uid === run.targetUid) + 1 : null;
    return {
        ok: true, number, jewel: run.jewel, targets: run.targets, gold: Number(user.gold || 0),
        jewels: { jewel: getInventoryItemCount(user, getItemIdByName(POTENTIAL_JEWEL_ITEM_NAME)), white: getInventoryItemCount(user, getItemIdByName(POTENTIAL_WHITE_JEWEL_ITEM_NAME)) },
        current: { tierKey: getPotentialRarityKey(run.original.rarity), tierLabel: getPotentialRarityLabel(run.original.rarity), entries: formatPotentialOptionEntries(run.original) },
        ...(detailed ? { targetOptions: getPotentialTargetOptions(run.type, getPotentialRarityKey(run.original.rarity)) } : {}),
        run: { id: run.id, rolls: run.rolls, spent: run.spent, goldLimit: run.goldLimit, jewelUsed: run.jewelUsed,
            ...matchPotentialGoals(run.candidate, run.targets), status: run.status, stopReason: run.stopReason },
        result: run.candidate ? getPotentialRerollResult(user, { type: '잠재능력재설정확인', targetUid: run.targetUid,
            oldPotential: run.original, newPotential: run.candidate, cost: run.lastCost, useJewel: run.jewel !== 'none',
            currentTier: getPotentialRarityKey(run.original.rarity), nextTier: getPotentialRarityKey(run.candidate.rarity),
            upgraded: getPotentialRarityKey(run.original.rarity) !== getPotentialRarityKey(run.candidate.rarity), guaranteed: run.guaranteed }, detailed && run.status !== 'running') : null
    };
}

function startPotentialAuto(user, input) {
    if (user.potentialAuto) return user.potentialAuto.requestId === input.requestId ? getPotentialAutoView(user) : { error: '진행 중인 자동 재설정 결과를 먼저 선택해주세요.' };
    if (user.pendingAction) return { error: '진행 중인 선택을 먼저 완료해주세요.' };
    if (typeof input.requestId !== 'string' || !/^[a-zA-Z0-9-]{16,80}$/.test(input.requestId)) return { error: '재설정 요청 번호가 올바르지 않습니다.' };
    if (!['none', 'jewel', 'white'].includes(input.jewel)) return { error: '쥬얼 선택이 올바르지 않습니다.' };
    const info = getPotentialRerollInfo(user, input.number);
    if (info.error) return info;
    const targets = input.targets;
    if (!Array.isArray(targets) || targets.length !== 3 || !targets.some(Boolean)) return { error: '목표 옵션을 한 자리 이상 선택해주세요.' };
    const target = getAllUserEquipments(user)[Number(input.number) - 1];
    const type = getPotentialEquipmentType(target.equip.type || target.type);
    const table = getPotentialData()[type];
    for (let i = 0; i < targets.length; i++) {
        const goal = targets[i];
        if (goal === null) continue;
        const keys = potentialTargetKeys(goal);
        if (!goal || !keys.length || keys.length > info.targetOptions.length || new Set(keys).size !== keys.length
            || !keys.every(key => info.targetOptions.some(option => option.key === key))
            || !keys.some(key => info.targetOptions.find(option => option.key === key).grades.includes(goal.grade))) return { error: '선택할 수 없는 목표 옵션입니다.' };
        const reachable = POTENTIAL_GOAL_GRADES.slice(POTENTIAL_GOAL_GRADES.indexOf(goal.grade));
        if (!keys.every(key => reachable.some(grade => (table[grade] || []).some(group => group.rate > 0 && (group.roll || []).some(roll => potentialOptionKey(roll) === key))))) {
            return { error: (i + 1) + '번째 조건에서 나올 수 없는 목표 옵션입니다.' };
        }
    }
    const limit = input.goldLimit == null || input.goldLimit === '' ? null : Number(input.goldLimit);
    if (limit !== null && (!['number', 'string'].includes(typeof input.goldLimit) || !Number.isSafeInteger(limit) || limit < 1)) return { error: '골드 한도는 1 이상의 정수로 입력해주세요.' };
    user.potentialAuto = {
        id: crypto.randomUUID(), requestId: input.requestId, targetUid: ensureEquipmentUid(target.equip), type,
        original: clonePlain(target.equip.potential), candidate: null, targets: targets.map(goal => goal ? { keys: [...potentialTargetKeys(goal)], grade: goal.grade } : null),
        jewel: input.jewel, goldLimit: limit, spent: 0, rolls: 0, jewelUsed: 0, status: 'running', stopReason: null
    };
    return getPotentialAutoView(user);
}

function stopPotentialAuto(user, id, reason = 'manual') {
    if (!user.potentialAuto || user.potentialAuto.id !== id) return { error: '진행 중인 자동 재설정을 찾을 수 없습니다.' };
    if (user.potentialAuto.status === 'running') { user.potentialAuto.status = 'stopped'; user.potentialAuto.stopReason = reason; }
    return getPotentialAutoView(user);
}

function stepPotentialAuto(user, id, expectedRolls, batchSize = 1) {
    const run = user.potentialAuto;
    if (!run || run.id !== id) return { error: '진행 중인 자동 재설정을 찾을 수 없습니다.' };
    if (!Number.isSafeInteger(expectedRolls) || expectedRolls < 0 || expectedRolls > run.rolls) return { error: '재설정 진행 번호가 올바르지 않습니다.' };
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 3) return { error: '한 번에 1~3회만 각인할 수 있습니다.' };
    // 같은 회차를 재전송하거나 여러 탭에서 보내도 한 번만 차감한다.
    if (expectedRolls < run.rolls || run.status !== 'running') return getPotentialAutoView(user);
    const frames = [];
    // 각 회차의 비용과 목표를 따로 검사하되, 최대 3회의 변경을 서버에서 한 번에 저장한다.
    for (let i = 0; i < batchSize && run.status === 'running'; i++) {
        rollPotentialAutoOnce(user);
        frames.push(getPotentialAutoView(user, false));
    }
    return { ...getPotentialAutoView(user), frames };
}

function rollPotentialAutoOnce(user) {
    const run = user.potentialAuto;
    const halt = reason => { run.status = 'stopped'; run.stopReason = reason; };
    const target = getPotentialAutoTarget(user);
    if (!target || !isDeepStrictEqual(target.equip.potential, run.original) || user.pendingAction) return halt('error');
    const number = getAllUserEquipments(user).findIndex(entry => entry.equip.uid === run.targetUid) + 1;
    const original = target.equip.potential;
    target.equip.potential = clonePlain(run.candidate || run.original);
    const info = getPotentialRerollInfo(user, number, false), option = info.options?.[run.jewel];
    let result, rolled;
    try {
        if (!option) return halt('error');
        if (run.goldLimit !== null && run.spent + option.cost > run.goldLimit) return halt('budget');
        if (Number(user.gold || 0) < option.cost) return halt('gold');
        if (run.jewel !== 'none' && !option.available) return halt('jewel');
        user.potentialAuto = null;
        result = rerollEquipmentPotential(user, number, run.jewel);
        rolled = user.pendingAction;
    } finally {
        target.equip.potential = original;
        user.potentialAuto = run;
        user.pendingAction = null;
    }
    if (result.startsWith('❌') || !rolled) return halt('error');
    // 승급 전 실패 누적은 기존 취소 규칙처럼 보존하고, 승급 이후에는 원본 티어에 누적하지 않는다.
    if (getPotentialRarityKey(run.original.rarity) === rolled.currentTier) {
        run.original.failCount = rolled.oldPotential.failCount;
        original.failCount = rolled.oldPotential.failCount;
    }
    run.candidate = rolled.newPotential;
    run.spent += rolled.cost; run.lastCost = rolled.cost; run.rolls++;
    if (run.jewel !== 'none') run.jewelUsed++;
    run.guaranteed = run.guaranteed || rolled.guaranteed;
    if (matchPotentialGoals(run.candidate, run.targets).matched.every(Boolean)) halt('matched');
}

function finishPotentialAuto(user, id, choice) {
    const run = user.potentialAuto;
    if (!run || run.id !== id) return { error: '진행 중인 자동 재설정을 찾을 수 없습니다.' };
    if (!['keep', 'apply'].includes(choice)) return { error: '이전 유지 또는 새 잠재능력 적용을 선택해주세요.' };
    if (run.status === 'running') return { error: '자동 재설정을 중단한 뒤 결과를 선택해주세요.' };
    if (choice === 'apply') {
        const target = getPotentialAutoTarget(user);
        if (!run.candidate || !target || !isDeepStrictEqual(target.equip.potential, run.original)) return { error: '대상 잠재능력이 변경되어 적용할 수 없습니다. 이전 유지를 선택해주세요.' };
        target.equip.potential = clonePlain(run.candidate);
    }
    user.potentialAuto = null;
    return { ok: true };
}

function formatPotentialLines(potential) {
    if (!potential || !Array.isArray(potential.option) || potential.option.length == 0) return [];
    const lines = ['[잠재능력] ' + getPotentialRarityLabel(potential.rarity)];
    formatPotentialOptionEntries(potential).forEach(entry => {
        lines.push({'브론즈':'🟤','실버':'⚪','골드':'🟡','플레티넘':'🟢'}[entry.gradeLabel] + ' ' + entry.text);
    });
    return lines;
}

function formatCurrentEquipmentStatLines(equipment, level, rolled, context) {
    const stat = getEquipmentStatsAtLevel(equipment, level);
    const plusStat = getEquipmentPlusStatsAtLevel(equipment, level);
    const resolved = resolveRolledStats(equipment, level, rolled);
    addStats(stat, resolved.stat);
    addStats(plusStat, resolved.plusStat);
    addPotentialStats(stat, plusStat, context && context.potential);
    addSoulStats(stat, plusStat, context && context.soul);
    // 초월 2·3단계 고정 보너스도 현재 스탯 표기에 포함 (calculateUserStats 적용값과 일치)
    if (context && context.transcendStage != null) {
        const stageBonus = getTranscendStageStatBonus(equipment, context.transcendStage);
        addStats(stat, stageBonus.stat);
        addStats(plusStat, stageBonus.plusStat);
    }
    if (context && context.mainCardStar != null) {
        const dyn = getEquipmentDynamicBonusAtLevel(equipment, level);
        const entry = dyn[String(context.mainCardStar)];
        if (entry) {
            addStats(stat, entry.stat || {});
            addStats(plusStat, entry.plusStat || {});
        }
    }
    return formatEquipmentStatLines({ stat, plusStat });
}

function hasActiveSupportEquipment(user, name) {
    const support = user.equipments && user.equipments.support;
    if (!support || typeof support.id == 'undefined') return false;
    const data = getEquipmentData('support', support.id);
    return !!(data && data.name == name && isEquipmentEffectActive(user, data));
}

function findEquipmentByName(name) {
    const equipments = getDataCache('Equipment', {});
    const types = Object.keys(EQUIPMENT_TYPE_LABELS).map(key => ({ key, name: EQUIPMENT_TYPE_LABELS[key] }));
    for (const type of types) {
        const list = equipments[type.key] || [];
        const index = list.findIndex(equipment => equipment.name == name);
        if (index != -1) return { index, type: type.name, equipment: list[index] };
    }
    return null;
}

function formatNameWithTrade(data) {
    return data.name + (data.no_trade && data.rarity != '신화' ? ' [거래불가]' : '');
}

function getFashionData() {
    const cached = getDataCache('Fashion', null);
    return Array.isArray(cached) ? cached : readJson(FASHION_PATH, []);
}

// 캐릭터 선택형 아바타는 같은 이름을 써도 보유권과 거래 단위는 각각 다르다.
// 기존 보유분과 장착 카드, 우편 및 거래에는 이전 이름이 식별자로 남아 있다.
function avatarKey(entry) {
    return entry.key || entry.name;
}

function getCardFashion(card) {
    if (!card || typeof card.skin != 'string' || !card.skin.trim()) return null;
    const skin = card.skin.trim();
    // 아바타는 일반/전직 타입 구분 없이 캐릭터만 맞으면 적용된다
    return getFashionData().find(fashion => {
        if (!fashion || avatarKey(fashion) != skin) return false;
        return (fashion.primary_card || []).map(id => Number(id)).includes(Number(card.id));
    }) || null;
}

// 능력치 적용 아바타: 외형(card.skin)과 별개로 스탯만 가져오는 아바타(card.statSkin). 없으면 외형 아바타의 스탯을 쓴다.
function getCardStatFashion(card) {
    if (card && typeof card.statSkin == 'string' && card.statSkin.trim()) {
        const skin = card.statSkin.trim();
        const fashion = getFashionData().find(entry => {
            if (!entry || avatarKey(entry) != skin) return false;
            return (entry.primary_card || []).map(id => Number(id)).includes(Number(card.id));
        });
        if (fashion) return fashion;
    }
    return getCardFashion(card);
}

function applyPackSkinToCard(card, skinName) {
    const skin = typeof skinName == 'string' ? skinName.trim() : '';
    if (!card || !skin) return;
    const fashion = getFashionData().find(data => data && avatarKey(data) == skin && Array.isArray(data.primary_card) && data.primary_card.length > 0);
    if (!fashion) return;
    const primaryCards = fashion.primary_card.map(id => Number(id)).filter(id => Number.isInteger(id) && id >= 0);
    if (primaryCards.length == 0) return;
    card.id = primaryCards[randomInt(0, primaryCards.length - 1)];
    if (Number(card.star || 0) >= Number(fashion.requireStar || 0)) card.skin = avatarKey(fashion);
}

// ===== 아바타 (계정 단위 패션 해금) =====
// user.avatars: [{ id, name, key?, trades, option? }] — 중복 보유는 개별 id로 구별하고 trades는 거래된 횟수다.
// 등급: uniqueSeries=1 유니크(3회), exclusive=한정(1회), isHigh=프레스티지(불가), 그 외 일반(무제한).

function getUserAvatars(user) {
    if (!user.avatars || !Array.isArray(user.avatars)) user.avatars = [];
    user.avatars.forEach((entry, index) => {
        if (entry && !entry.id) entry.id = 'legacy-' + require('crypto').createHash('sha256').update(JSON.stringify([user.id, index, entry.name, entry.trades])).digest('hex').slice(0, 24);
    });
    return user.avatars;
}

function findUserAvatar(user, name, id) {
    const key = String(name || '').trim();
    const entries = getUserAvatars(user).filter(entry => entry && avatarKey(entry) == key && (!id || entry.id === id));
    return entries.sort((a, b) => Number(a.trades || 0) - Number(b.trades || 0))[0] || null;
}

function hasAvatar(user, name) {
    return !!findUserAvatar(user, name);
}

function getAvatarGradeByName(name) {
    const key = String(name || '').trim();
    const entries = getFashionData().filter(fashion => fashion && avatarKey(fashion) == key);
    if (entries.length == 0) return null;
    if (entries.some(entry => entry.uniqueSeries === 1)) return '유니크';
    if (entries.some(entry => entry.exclusive === true)) return '한정';
    if (entries.some(entry => entry.isHigh === true)) return '프레스티지';
    return '일반';
}

function unlockAvatar(user, name, trades, instance) {
    const key = String(name || '').trim();
    const fashion = key && getFashionData().find(f => f && avatarKey(f) === key);
    if (!fashion) return false;
    const entry = { id: instance?.id || require('crypto').randomUUID(), name: fashion.name, trades: Math.max(0, Number(trades || 0)) };
    if (fashion.key) entry.key = fashion.key;
    if (getAvatarGradeByName(key) === '유니크') entry.option = require('./unique_avatar').option(instance?.option).id;
    if (getUserAvatars(user).some(old => old.id === entry.id)) return false;
    user.avatars.push(entry);
    return true;
}

// 아바타 거래 불가 사유. null이면 거래 가능.
function getAvatarTradeBlockReason(user, name, id) {
    const entry = findUserAvatar(user, name, id);
    if (!entry) return '보유하지 않은 아바타입니다.';
    const grade = getAvatarGradeByName(name);
    if (grade == '프레스티지') return '프레스티지 아바타는 거래할 수 없습니다.';
    if (grade == '한정' && Number(entry.trades || 0) >= 1) return '한정판 아바타는 최초 1회만 거래할 수 있습니다.';
    if (grade == '유니크' && Number(entry.trades || 0) >= 3) return '유니크 아바타는 최대 3회만 거래할 수 있습니다.';
    return null;
}

function stripAvatarFromUserCards(user, name, id) {
    const key = String(name || '').trim();
    const strip = card => {
        if (card && card.skin === key && (!hasAvatar(user, key) || card.avatarId === id)) { delete card.skin; delete card.avatarId; }
        if (card && card.statSkin === key && (!hasAvatar(user, key) || card.statAvatarId === id)) { delete card.statSkin; delete card.statAvatarId; }
    };
    strip(user.main_card);
    (Array.isArray(user.card_slot) ? user.card_slot : []).forEach(strip);
    (user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card : []).forEach(strip);
}

// 아바타 해금을 계정에서 제거(거래/경매 등록용). 장착 중인 카드에서도 해제한다.
function removeUserAvatar(user, name, id) {
    const key = String(name || '').trim();
    const list = getUserAvatars(user);
    const selected = findUserAvatar(user, key, id);
    const index = list.indexOf(selected);
    if (index < 0) return null;
    const entry = list.splice(index, 1)[0];
    stripAvatarFromUserCards(user, key, entry.id);
    return entry;
}

// 카드 클릭 시 보여줄 아바타 목록: 캐릭터가 일치하는 전체 아바타(일반/전직 구분 없음) + 해금/성급/장착 상태.
function getAvatarOptionsForCard(user, card) {
    if (!card || typeof card.id == 'undefined') return [];
    const star = Number(card.star || 0);
    const seen = new Set();
    return getFashionData().filter(fashion => {
        if (!fashion || !Array.isArray(fashion.primary_card)) return false;
        if (!fashion.primary_card.map(id => Number(id)).includes(Number(card.id))) return false;
        if (seen.has(fashion.name)) return false;
        seen.add(fashion.name);
        return true;
    }).map(fashion => {
        const key = avatarKey(fashion);
        const instances = getUserAvatars(user).filter(entry => avatarKey(entry) === key)
            .map(entry => ({ ...entry, name: fashion.name }));
        return {
            fashion, key, name: fashion.name, grade: getAvatarGradeByName(key),
            unlocked: instances.length > 0, ownedCount: instances.length, instances,
            requireStar: Number(fashion.requireStar || 0),
            starOk: star >= Number(fashion.requireStar || 0),
            equipped: typeof card.skin == 'string' && card.skin.trim() == key,
            statApplied: typeof card.statSkin == 'string' && card.statSkin.trim() == key
        };
    });
}

// 카드에 아바타 장착/해제. name이 비면 해제. 성공 시 null, 실패 시 사유 문자열.
function equipAvatarOnCard(user, card, name, id) {
    if (!card || typeof card.id == 'undefined') return '카드를 찾을 수 없습니다.';
    const key = String(name || '').trim();
    if (!key) {
        delete card.skin;
        delete card.avatarId;
        return null;
    }
    const option = getAvatarOptionsForCard(user, card).find(entry => entry.name === key || entry.key === key);
    const instance = findUserAvatar(user, option?.key || key, id);
    if (!instance) return '보유하지 않은 아바타입니다.';
    if (!option) return '이 카드에 적용할 수 없는 아바타입니다.';
    if (!option.starOk) return (option.requireStar + 1) + '성 이상 카드에만 장착할 수 있습니다.';
    card.skin = option.key;
    card.avatarId = instance.id;
    if (typeof card.statSkin == 'string' && card.statSkin.trim() == option.key) { delete card.statSkin; delete card.statAvatarId; }
    return null;
}

// 능력치만 적용: 외형은 현재 장착 아바타(card.skin) 그대로, 스탯만 해당 아바타로 바꾼다. name이 비면 해제.
// 보유한 아바타만 가능. 성공 시 null, 실패 시 사유 문자열.
function applyAvatarStatsOnCard(user, card, name, id) {
    if (!card || typeof card.id == 'undefined') return '카드를 찾을 수 없습니다.';
    const key = String(name || '').trim();
    if (!key) {
        delete card.statSkin;
        delete card.statAvatarId;
        return null;
    }
    const option = getAvatarOptionsForCard(user, card).find(entry => entry.name === key || entry.key === key);
    const instance = findUserAvatar(user, option?.key || key, id);
    if (!instance) return '보유하지 않은 아바타입니다.';
    if (!option) return '이 카드에 적용할 수 없는 아바타입니다.';
    if (!option.starOk) return (option.requireStar + 1) + '성 이상 카드에만 적용할 수 있습니다.';
    if (typeof card.skin == 'string' && card.skin.trim() == option.key && (!card.avatarId || card.avatarId === instance.id)) {
        delete card.statSkin; // 장착 중인 아바타는 이미 스탯이 적용된다
        delete card.statAvatarId;
        return null;
    }
    card.statSkin = option.key;
    card.statAvatarId = instance.id;
    return null;
}

// 아바타 시스템 1회성 마이그레이션: 전용 적용권(item.fashion이 한정판인 아이템) 보유자만 해당 한정 아바타 해금 + 티켓 제거,
// 해금이 없는 카드 스킨은 일괄 해제. 데이터 캐시가 아직 비어있으면 플래그를 남기지 않고 다음 로드에서 재시도한다.
function migrateUserToAvatarSystem(user) {
    if (user.avatarMigrated) return;
    const fashions = getFashionData();
    const items = getDataCache('Item', []);
    if (!Array.isArray(fashions) || fashions.length == 0 || !Array.isArray(items) || items.length == 0) return;
    getUserAvatars(user);
    items.forEach((item, itemId) => {
        if (!item || !item.fashion) return;
        if (!fashions.some(fashion => fashion && avatarKey(fashion) == item.fashion && fashion.exclusive === true)) return;
        const count = getInventoryItemCount(user, itemId);
        if (count > 0) {
            unlockAvatar(user, item.fashion, 0);
            removeInventoryItem(user, itemId, count);
        }
    });
    const strip = card => {
        if (card && typeof card.skin == 'string' && card.skin.trim() && !hasAvatar(user, card.skin.trim())) delete card.skin;
    };
    strip(user.main_card);
    (Array.isArray(user.card_slot) ? user.card_slot : []).forEach(strip);
    (user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card : []).forEach(strip);
    user.avatarMigrated = true;
}

function formatUserCard(card) {
    const characterCards = readJson(CHARACTER_CARDS_PATH, []);
    if (!card || typeof card.id == 'undefined') return '없음';
    const data = characterCards[card.id];
    if (!data) return '없음';
    const fashion = getCardFashion(card);
    const typeText = card.type && card.type != '일반' ? card.type + ' ' : '';
    const fashionName = fashion?.uniqueSeries === 1 ? '할로윈' : fashion?.name;
    return '[' + formatStar(card.star) + '] ' + typeText + (fashionName ? fashionName + ' ' : '') + data.name;
}

function getEquipmentData(type, id) {
    const equipments = getDataCache('Equipment', {});
    const list = equipments[type] || [];
    return list[id];
}

function getPotentialEquipmentType(type) {
    return ['hat', 'pants', 'shoes'].includes(type) ? 'armor' : type;
}

function isSoulExpired(soul) {
    return !!(soul && soul.expired_at && Date.now() >= Number(soul.expired_at));
}

function formatSoulRemainingText(soul) {
    if (!soul || !soul.expired_at || isSoulExpired(soul)) return null;
    const diff = Number(soul.expired_at) - Date.now();
    let value, unit;
    if (diff >= 86400000) { value = Math.floor(diff / 86400000); unit = '일'; }
    else if (diff >= 3600000) { value = Math.floor(diff / 3600000); unit = '시간'; }
    else if (diff >= 60000) { value = Math.floor(diff / 60000); unit = '분'; }
    else if (diff >= 1000) { value = Math.floor(diff / 1000); unit = '초'; }
    else return null;
    return '영혼이 ' + value + unit + ' 후 빠져나갑니다.';
}

function getEquipmentDisplayName(data, equip) {
    const baseName = (data && data.name) || '';
    const soul = equip && equip.soul;
    if (soul && !isSoulExpired(soul) && soul.name) return soul.name + '의 ' + baseName;
    return baseName;
}

function getEquipmentRarityLabel(data, equip) {
    if (!data) return '';
    if (data.rarity == '초월') return '초월 ' + Math.max(1, Math.min(3, Number(equip && equip.transcendStage || 1))) + '단계';
    return data.rarity;
}

function addSoulStats(stat, plusStat, soul) {
    if (!soul || isSoulExpired(soul)) return;
    addStats(stat, soul.stat || {});
    addStats(plusStat, soul.plusStat || {});
}

// 보주는 만료가 없다(영구). allStat(올스탯)은 표시 전용 키라 여기서 atk/def/hp/mp로 풀어 넣는다
function addOrbStats(stat, plusStat, orb) {
    if (!orb) return;
    const orbStat = Object.assign({}, orb.stat || {});
    const allStat = Number(orbStat.allStat || 0);
    delete orbStat.allStat;
    if (allStat) ['atk', 'def', 'hp', 'mp'].forEach(key => { orbStat[key] = Number(orbStat[key] || 0) + allStat; });
    addStats(stat, orbStat);
    addStats(plusStat, orb.plusStat || {});
}

function getOrbData() {
    const data = readJson(ORB_PATH, {});
    return Array.isArray(data.orbs) ? data.orbs : [];
}

function findOrbByName(name) {
    const target = String(name || '').trim();
    return getOrbData().find(orb => orb && orb.name == target) || null;
}

function formatOrbLines(orb) {
    if (!orb) return [];
    const lines = ['[ 보주 ] ' + (orb.name || '')];
    if (orb.element) lines.push('- [' + orb.element + ']속성 부여');
    const statText = formatEquipmentStatLines({ stat: orb.stat || {}, plusStat: orb.plusStat || {} });
    if (statText) String(statText).split('\n').filter(Boolean).forEach(line => lines.push(line));
    return lines;
}

function getSpecterData() {
    const data = readJson(SPECTER_PATH, {});
    return Array.isArray(data.specters) ? data.specters : [];
}

function findSpecterByName(name) {
    const target = String(name || '').trim();
    return getSpecterData().find(specter => specter && specter.name == target) || null;
}

function getCardSpecter(card) {
    if (!card || !card.specter) return null;
    return findSpecterByName(card.specter);
}

function getCardAwakeningSpecter(card) {
    if (!card || !card.awakeningSpecter) return null;
    const specter = findSpecterByName(card.awakeningSpecter);
    return specter && specter.type === '각성' && getSpecterTargetTypes(specter).includes(card.type || '일반') ? specter : null;
}

function getSpecterSkill(specter) {
    if (specter?.berserkSkill) return specter.berserkSkill;
    if (!specter || typeof specter.skill != 'number') return null;
    const skills = readJson(SKILLS_PATH, []);
    return skills[specter.skill] || null;
}

function formatSpecterLines(specter, star) {
    if (!specter) return [];
    const lines = ['[ ' + (specter.type || '전직') + ' 스펙터 ] ' + (specter.name || '')];
    const statLines = formatEquipmentStatLines({ stat: specter.stat || {}, plusStat: specter.plusStat || {} });
    if (statLines) lines.push(...statLines.split('\n'));
    const skill = getSpecterSkill(specter);
    if (skill) {
        lines.push('- 부여 스킬: ' + skill.name + ' (MP ' + comma(Number(skill.mp_cost || 0)) + ', 쿨타임 ' + formatCooltime(Number(skill.cooltime || 0)) + ')');
        String(formatCurrentSkillDesc(skill, Number(star || 0))).split('\n').filter(Boolean).forEach(line => lines.push('- ' + line));
    }
    return lines;
}

function cleanupExpiredSouls(user) {
    let changed = false;
    const strip = equip => {
        if (equip && equip.soul && isSoulExpired(equip.soul)) {
            delete equip.soul;
            changed = true;
        }
    };
    (user && user.inventory && Array.isArray(user.inventory.equipment) ? user.inventory.equipment : []).forEach(strip);
    if (user && user.equipments) {
        EQUIPMENT_SINGLE_SLOTS.forEach(type => strip(user.equipments[type]));
        const accessories = user.equipments.accessory || {};
        Object.keys(accessories).forEach(key => strip(accessories[key]));
    }
    return changed;
}

function formatEquippedEquipment(label, type, equip) {
    if (!equip || typeof equip.id == 'undefined') return '[' + label + '] 없음';
    const data = getEquipmentData(type, equip.id);
    if (!data) return '[' + label + '] 없음';
    const level = Number(equip.level || 0);
    return '[' + label + '] <' + getEquipmentRarityLabel(data, equip) + '> ' + getEquipmentDisplayName(data, equip) + (level > 0 ? ' +' + level : '');
}

function addStats(target, stats) {
    Object.keys(stats || {}).forEach(key => {
        target[key] = Number(target[key] || 0) + Number(stats[key] || 0);
    });
}

function getEquipmentStatsAtLevel(equipment, level) {
    const stats = Object.assign({}, equipment && equipment.stat || {});
    const max = Math.min(Number(level || 0), Array.isArray(equipment && equipment.upgrade) ? equipment.upgrade.length : 0);
    for (let i = 0; i < max; i++) addStats(stats, equipment.upgrade[i].stat || {});
    return stats;
}

const SUPPORT_PERCENT_STATS = new Set(['crit', 'critMul', 'critDef', 'cmb']);

function getEquipmentStatRangeAtLevel(equipment, level) {
    const result = Object.assign({}, equipment && equipment.statRange || {});
    const max = Math.min(Number(level || 0), Array.isArray(equipment && equipment.upgrade) ? equipment.upgrade.length : 0);
    for (let i = 0; i < max; i++) addStats(result, equipment.upgrade[i].statRange || {});
    return result;
}

function getEquipmentPlusStatRangeAtLevel(equipment, level) {
    const result = Object.assign({}, equipment && equipment.plusStatRange || {});
    const max = Math.min(Number(level || 0), Array.isArray(equipment && equipment.upgrade) ? equipment.upgrade.length : 0);
    for (let i = 0; i < max; i++) addStats(result, equipment.upgrade[i].plusStatRange || {});
    return result;
}

function normalizeMainCardStarEntry(entry) {
    if (entry == null) return { stat: {}, plusStat: {} };
    if (typeof entry == 'number') return { stat: {}, plusStat: { atk: Number(entry) || 0 } };
    return { stat: Object.assign({}, entry.stat || {}), plusStat: Object.assign({}, entry.plusStat || {}) };
}

function getEquipmentDynamicBonusAtLevel(equipment, level) {
    const result = {};
    const merge = (src) => {
        Object.keys(src || {}).forEach(starKey => {
            const norm = normalizeMainCardStarEntry(src[starKey]);
            if (!result[starKey]) result[starKey] = { stat: {}, plusStat: {} };
            addStats(result[starKey].stat, norm.stat);
            addStats(result[starKey].plusStat, norm.plusStat);
        });
    };
    merge(equipment && equipment.dynamicBonus && equipment.dynamicBonus.mainCardStar);
    const max = Math.min(Number(level || 0), Array.isArray(equipment && equipment.upgrade) ? equipment.upgrade.length : 0);
    for (let i = 0; i < max; i++) {
        merge(equipment.upgrade[i].dynamicBonus && equipment.upgrade[i].dynamicBonus.mainCardStar);
    }
    return result;
}

function resolveRolledStats(equipment, level, rolled) {
    const result = { stat: {}, plusStat: {} };
    if (!rolled) return result;
    const rangeStat = getEquipmentStatRangeAtLevel(equipment, level);
    const rangePlus = getEquipmentPlusStatRangeAtLevel(equipment, level);
    Object.keys(rolled.stat || {}).forEach(key => {
        const ratio = Math.min(1, Math.max(0, Number(rolled.stat[key] || 0)));
        const range = Number(rangeStat[key] || 0);
        if (SUPPORT_PERCENT_STATS.has(key)) result.stat[key] = Math.round(ratio * range * 10000) / 10000;
        else result.stat[key] = Math.round(ratio * range);
    });
    Object.keys(rolled.plusStat || {}).forEach(key => {
        const ratio = Math.min(1, Math.max(0, Number(rolled.plusStat[key] || 0)));
        const range = Number(rangePlus[key] || 0);
        result.plusStat[key] = Math.round(ratio * range * 10000) / 10000;
    });
    return result;
}

function getEquipmentPlusStatsAtLevel(equipment, level) {
    const stats = Object.assign({}, equipment && equipment.plusStat || {});
    const max = Math.min(Number(level || 0), Array.isArray(equipment && equipment.upgrade) ? equipment.upgrade.length : 0);
    for (let i = 0; i < max; i++) addStats(stats, equipment.upgrade[i].plusStat || {});
    return stats;
}

function isEquipmentEffectActive(user, data) {
    if (!data) return false;
    if (typeof data.exactlyStar != 'undefined') {
        const star = Number(user.main_card && user.main_card.star || 0);
        if (star != Number(data.exactlyStar)) return false;
    }
    if (Array.isArray(data.requireMainCard) && data.requireMainCard.length > 0) {
        const mainId = user.main_card && typeof user.main_card.id != 'undefined' ? Number(user.main_card.id) : null;
        if (mainId == null || !data.requireMainCard.map(Number).includes(mainId)) return false;
    }
    if (Array.isArray(data.require) && data.require.length > 0) {
        const accessories = user.equipments && user.equipments.accessory || {};
        const equippedAccessoryIds = Object.keys(accessories)
            .map(key => accessories[key] && accessories[key].id)
            .filter(id => typeof id != 'undefined')
            .map(id => Number(id));
        const equippedWeaponId = user.equipments && user.equipments.weapon && typeof user.equipments.weapon.id != 'undefined' ? Number(user.equipments.weapon.id) : null;
        const equippedArmorId = user.equipments && user.equipments.armor && typeof user.equipments.armor.id != 'undefined' ? Number(user.equipments.armor.id) : null;
        for (const req of data.require) {
            if (req.type == '장신구' && !equippedAccessoryIds.includes(Number(req.accessory_id))) return false;
            if (req.type == '무기' && equippedWeaponId !== Number(req.weapon_id)) return false;
            if (req.type == '갑옷' && equippedArmorId !== Number(req.armor_id)) return false;
        }
    }
    return true;
}

function hasJobClass(id) {
    const characterCards = readJson(CHARACTER_CARDS_PATH, []);
    const data = characterCards[Number(id)];
    return !!(data && data.class);
}

// 슬롯 효과 성급별 수치: values 배열(★5=index 0 … ★12=index 7) 우선, 구형 base/per_level 폴백
function getSlotEffectValueAtStar(se, star) {
    if (!se) return 0;
    const s = Number(star || 0);
    if (s < 4) return 0;
    if (Array.isArray(se.values) && se.values.length > 0) return Number(se.values[Math.min(s - 4, se.values.length - 1)] || 0);
    return Number(se.base || 0) + Number(se.per_level || 0) * (s - 4);
}

function getCardSlotEffectDefinitions(card) {
    const data = readJsonCached(CHARACTER_CARDS_PATH, [])[card?.id];
    if (!data) return [];
    if (card.type === '광폭') return data.berserkSlotEffects || [];
    if (card.type === '각성') return cardAwakening.getDefinition(card)?.slots || [];
    if (card.type === '전직') return data.class?.slot_effects || [];
    return data.slot_effect ? [data.slot_effect] : [];
}

function getCardSlotGradeBonus(card) {
    return [.01, .02, .03, .04, .06, .08, .10, .12][Math.min(7, Number(card?.star || 0) - 4)] || 0;
}

function calculateCardSlotEffects(user, preview) {
    if (paradisePower.context(user)) return { ...paradisePower.context(user).slots };
    const effects = {
        expBonus: 0,
        hpDamageReduction: 0,
        killRecoveryChance: 0,
        crit: 0,
        mpCostReduction: 0,
        damageBonus: 0,
        critMul: 0,
        goldBonus: 0,
        itemDropChance: 0,
        defReduction: 0,
        basicDamageBonus: 0,
        skillDamageBonus: 0,
        nonElementFinalDamage: 0,
        tenthHitFinalAtk: 0,
        skillCoolReduction: 0,
        shieldEfficiency: 0,
        attackBuffEfficiency: 0,
        finalDamage: 0,
        takenDamageIncrease: 0,
        maxHpBonus: 0,
        lightAtk: 0,
        waterAtk: 0,
        darkAtk: 0,
        ultimateDamage: 0,
        shieldFinalDamage: 0,
        finalAttackBonus: 0, cmb: 0, recoveryEfficiency: 0, bossDmg: 0, defBonus: 0,
        criticalFinalDamage: 0, pnt: 0, summonDuration: 0, dotDamage: 0,
        ilionDeckAttack: 0, firstStrikeDamage: 0,
        wonyoddiBasicCooldown: 0, actionCooldownFlat: 0, shieldAttack: 0, mentalRegen: 0, nonCriticalFinalDamage: 0,
        alternateDamage: 0, maxCmb: 0, maxMpBonus: 0, summonAttack: 0, mentalCostReduction: 0, mentalMax: 0,
        ehyuCostReduction: 0, ehyuCostIncrease: 0, highHpAttack: 0, lowHpReduction: 0,
        ilionCardDuration: 0, ilionDeckSize: 0, missingHpDef: 0, missingHpFinal: 0, missingHpExtra: 0, missingHpAttack: 0
    };
    // 감소형 페널티 키는 대응 보너스 키에서 차감 (표시 수치는 양수로 저장)
    const applyEffect = (key, value) => {
        if (!value) return;
        if (key === 'ilionDeckAttack' && Number(user.main_card?.id) !== ilionCards.CARD_ID) return;
        if (key === 'wonyoddiBasicCooldown' && Number(user.main_card?.id) !== randoCharacters.WONYODDI_ID) return;
        if (['ilionCardDuration', 'ilionDeckSize'].includes(key) && Number(user.main_card?.id) !== ilionCards.CARD_ID) return;
        if (['mentalCostReduction', 'mentalMax', 'mentalRegen'].includes(key) && Number(user.main_card?.id) !== randoCharacters.KINO_ID) return;
        if (['ehyuCostReduction', 'ehyuCostIncrease'].includes(key) && Number(user.main_card?.id) !== ehyu.CARD_ID) return;
        if (key === 'skillDamageReduction') { effects.skillDamageBonus -= value; return; }
        if (key === 'basicDamageReduction') { effects.basicDamageBonus -= value; return; }
        if (typeof effects[key] === 'undefined') return;
        effects[key] += value;
    };
    const slotCards = preview?.slotCards ?? getCharacterSlotCards(user);
    [user.main_card, ...slotCards].filter(Boolean).forEach(card => {
        const star = Math.max(card === user.main_card ? 4 : 0, Number(card.star || 0));
        getCardSlotEffectDefinitions(card).forEach(effect => applyEffect(effect.effect, getSlotEffectValueAtStar(effect, star) + (preview?.slotBonus?.(card, effect, star) ?? 0)));
    });
    effects.finalAttackBonus += slotCards.reduce((sum, card) => sum + getCardSlotGradeBonus(card), 0);
    const levelSum = preview?.linkedLevel ?? getLinkedCharacterLevelSum(user);
    effects.linkedHp = levelSum;
    effects.goldBonus += levelSum / 1000;
    effects.expBonus += levelSum / 1000;
    effects.itemDropChance += levelSum / 1000;
    return effects;
}

function getLinkedCharacterLevelSum(user) {
    if (!user.accountId) return 0;
    // 현재 플레이 중인 캐릭터와 유효한 슬롯 부캐의 레벨을 각각 한 번씩 합산한다.
    return getCharacterSlots(user).reduce((sum, slot) => sum + (slot.member ? Number(slot.member.level || 1) : 0), Number(user.level || 1));
}

function getCharacterSlots(user, links) {
    return characterAccounts.resolveSlots(user, getCharacterStore().members(user), links);
}

function getCharacterSlotCards(user) {
    return user.accountId ? getCharacterSlots(user).flatMap(slot => slot.member ? [slot.member.main_card] : []) : (user.card_slot || []);
}

function formatCardSlotEffectLines(user) {
    const slotEffects = calculateCardSlotEffects(user);
    const flatKeys = new Set(['lightAtk', 'waterAtk', 'darkAtk', 'pnt', 'mentalRegen', 'mentalMax', 'mentalCostReduction', 'maxCmb', 'ilionDeckSize', 'linkedHp']);
    const effectMap = [
        ['skillCoolReduction', '스킬 쿨타임 감소'],
        ['basicDamageBonus', '일반 공격 피해'],
        ['skillDamageBonus', '스킬 피해'],
        ['shieldEfficiency', '보호막 효율 증가'],
        ['attackBuffEfficiency', '공격력 버프 효율 증가'],
        ['finalDamage', '최종 피해 증가'],
        ['takenDamageIncrease', '받는 피해 증가'],
        ['hpDamageReduction', '받는 피해 감소'],
        ['maxHpBonus', '최대 HP 증가'],
        ['crit', '치명타 확률 증가'],
        ['critMul', '치명타 피해량 증가'],
        ['lightAtk', '[명]속성 강화'],
        ['waterAtk', '[수]속성 강화'],
        ['darkAtk', '[암]속성 강화'],
        ['goldBonus', '골드 획득량 증가'],
        ['itemDropChance', '아이템 드랍율 증가'],
        ['defReduction', '방어 관통력'],
        ['ultimateDamage', '궁극기 사용 시 추가 피해'],
        ['nonElementFinalDamage', '[무]속성 공격 시 최종 피해 증가'],
        ['tenthHitFinalAtk', '10번째 공격마다 공격력 증가'],
        ['shieldFinalDamage', '보호막 유지 중 최종 피해 증가'],
        ['expBonus', '경험치 획득 증가량'],
        ['killRecoveryChance', '받은 피해의 20%만큼 체력 회복 확률'],
        ['mpCostReduction', 'MP 소모량 감소'],
        ['damageBonus', '일반 몬스터 대상 피해'],
        ['finalAttackBonus', '공격력 증가'], ['cmb', '연격 확률 증가'], ['recoveryEfficiency', '회복 효율 증가'],
        ['bossDmg', '보스 추가 피해 증가'], ['defBonus', '방어력 증가'], ['criticalFinalDamage', '치명타 공격 시 최종 피해 증가'],
        ['pnt', '방어 관통력 증가'], ['summonDuration', '소환수 지속 시간 증가'], ['dotDamage', '지속 피해 증가'],
        ['ilionDeckAttack', '카드덱의 카드 1장당 공격력 증가'], ['firstStrikeDamage', '선제공격 강화'],
        ['wonyoddiBasicCooldown', '일반 공격 쿨타임 감소'], ['actionCooldownFlat', '행동 쿨타임 감소'],
        ['shieldAttack', '보호막 유지 중 공격력 강화'], ['mentalRegen', '초당 정신력 회복량'], ['nonCriticalFinalDamage', '비치명타 최종 피해 증가'],
        ['alternateDamage', '교차 공격 피해'], ['maxCmb', '최대 연격 횟수'], ['maxMpBonus', '최대 MP 증가'],
        ['summonAttack', '소환수 공격력'], ['mentalCostReduction', '정신력 소모량 감소'], ['mentalMax', '최대 정신력'],
        ['ilionCardDuration', '카드 지속 시간'], ['ilionDeckSize', '카드덱 최대 카드 수'], ['linkedHp', '캐릭터 레벨 보너스 HP'],
        ['missingHpDef', '잃은 HP 1%당 방어력'], ['missingHpFinal', '잃은 HP 1%당 최종 피해'],
        ['ehyuCostReduction', '에휴에요 스킬 HP 소모율 감소'], ['ehyuCostIncrease', '에휴에요 스킬 HP 소모율 증가'],
        ['highHpAttack', 'HP 50% 이상일 때 공격력 증가'], ['lowHpReduction', 'HP 50% 미만일 때 받는 피해 감소'],
        ['missingHpExtra', '잃은 HP 1%당 추가 피해'], ['missingHpAttack', '잃은 HP 1%당 공격력']
    ];
    return effectMap
        .filter(entry => Number(slotEffects[entry[0]] || 0) != 0)
        .map(entry => {
            const value = Number(slotEffects[entry[0]] || 0);
            const display = ['actionCooldownFlat', 'ilionCardDuration'].includes(entry[0]) ? value + '초' : flatKeys.has(entry[0]) ? '+' + comma(value) : Math.round(value * 1000) / 10 + '%';
            return '◆ ' + entry[1] + ' ' + display;
        });
}

function getCharacterInventoryCard(user, numberArg) {
    const number = Number(numberArg);
    if (!Number.isInteger(number) || number < 1) return null;
    const cards = user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card : [];
    return cards[number - 1] || null;
}

const CARD_COMBINE_TABLE = [
    { rate: 0.90, gold: 400 },
    { rate: 0.90, gold: 800 },
    { rate: 0.90, gold: 1600 },
    { rate: 0.85, gold: 3200 },
    { rate: 0.80, gold: 6400 },
    { rate: 0.70, gold: 12800 },
    { rate: 0.60, gold: 25600 },
    { rate: 0.50, gold: 51200 },
    { rate: 0.40, gold: 128000 },
    { rate: 0.30, gold: 256000 },
    { rate: 0.20, gold: 512000 },
    { gold: 1024000 }
];

const CARD_COMBINE_GUARANTEE_COUNTS = {
    4: 3,
    5: 3,
    6: 5,
    7: 5
};

function getCardCombineInfo(star) {
    return CARD_COMBINE_TABLE[Number(star || 0)] || null;
}

function normalizeCardCombineCounts(user) {
    if (!user.cardCombineCounts || typeof user.cardCombineCounts != 'object') user.cardCombineCounts = {};
    if (!user.cardPackCombineCounts || typeof user.cardPackCombineCounts != 'object') user.cardPackCombineCounts = {};
}

function getCardCombineGuaranteeCount(star) {
    return CARD_COMBINE_GUARANTEE_COUNTS[Number(star)];
}

function getCardCombineCount(user, kind, star) {
    normalizeCardCombineCounts(user);
    const target = kind == 'pack' ? user.cardPackCombineCounts : user.cardCombineCounts;
    return Number(target[String(star)] || 0);
}

// baseRate(럭키 미적용 확률)를 함께 넘기면, 룰렛값이 baseRate~rate 구간에 걸려 성공한 경우
// (= 럭키 카드 덕분에 성공) luckyDecisive=true 를 반환한다.
function rollCardCombineSuccess(user, kind, star, rate, baseRate) {
    normalizeCardCombineCounts(user);
    const target = kind == 'pack' ? user.cardPackCombineCounts : user.cardCombineCounts;
    const key = String(star);
    const probCombine = getDataCache('Prob', {}).combine || {};
    const nicknameBonus = Number(probCombine[user.name] || 0) + (kind === 'card' ? getActivePetSpecials(user).cardCombineBonus : 0);
    const effectiveRate = Math.min(1, Number(rate || 0) + nicknameBonus);
    const baseEffectiveRate = Math.min(1, Number(baseRate != null ? baseRate : rate) + nicknameBonus);
    const guarantee = getCardCombineGuaranteeCount(star);
    if (!guarantee) {
        const roll = Math.random();
        const success = roll < effectiveRate;
        return { success, guaranteed: false, count: 0, guarantee: 0, luckyDecisive: success && roll >= baseEffectiveRate };
    }
    const nextCount = Number(target[key] || 0) + 1;
    if (nextCount >= guarantee) {
        target[key] = 0;
        return { success: true, guaranteed: true, count: 0, guarantee, luckyDecisive: false };
    }
    const roll = Math.random();
    const success = roll < effectiveRate;
    target[key] = success ? 0 : nextCount;
    return { success, guaranteed: false, count: Number(target[key] || 0), guarantee, luckyDecisive: success && roll >= baseEffectiveRate };
}

function formatRatePercent(rate) {
    return Math.round(Number(rate || 0) * 1000) / 10 + '%';
}

function getProtectItemIdForCardStar(user, star) {
    const items = getDataCache('Item', []);
    return items.findIndex((item, id) => item && item.protect && Number(item.protect.star) == Number(star) && getInventoryItemCount(user, id) > 0);
}

// 럭키 카드: item.lucky(예: 0.1)만큼 카드 조합 성공률이 상승. 등급에 구애받지 않는다.
function getLuckyCardItems(user) {
    const items = getDataCache('Item', []);
    const result = [];
    items.forEach((item, id) => {
        if (item && Number(item.lucky) > 0 && getInventoryItemCount(user, id) > 0) {
            result.push({ id, lucky: Number(item.lucky), name: item.name });
        }
    });
    return result.sort((a, b) => b.lucky - a.lucky);
}

function getBestLuckyCardItem(user) {
    const list = getLuckyCardItems(user);
    return list.length ? list[0] : null;
}

function getLuckyItemIdForRate(user, rate) {
    const items = getDataCache('Item', []);
    const target = Number(rate);
    return items.findIndex((item, id) => item && Number(item.lucky) > 0 && Math.abs(Number(item.lucky) - target) < 1e-9 && getInventoryItemCount(user, id) > 0);
}

// "10%" -> 0.1, "10" -> 0.1, "0.1" -> 0.1
function parseLuckyRateArg(arg) {
    const s = String(arg || '').trim().replace(/%$/, '');
    const n = Number(s);
    if (!Number.isFinite(n) || n <= 0) return NaN;
    return n < 1 ? n : n / 100;
}

function getCardCombineSelection(user, numberArgs) {
    const cards = user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card : [];
    if (!Array.isArray(numberArgs) || numberArgs.length != 3) return { error: '❌ /RPGenius 카드조합 [카드번호1] [카드번호2] [카드번호3]' };
    const numbers = numberArgs.map(arg => Number(arg));
    if (numbers.some(number => !Number.isInteger(number) || number < 1 || number > cards.length)) return { error: '❌ 존재하지 않는 카드 번호가 있습니다.' };
    if (new Set(numbers).size != 3) return { error: '❌ 서로 다른 카드 3장을 선택해야 합니다.' };
    const selected = numbers.map(number => cards[number - 1]);
    const star = Number(selected[0].star || 0);
    if (selected.some(card => Number(card.star || 0) != star)) return { error: '❌ 입력된 카드 3개는 모두 같은 등급이어야 합니다.' };
    const cardType = selected[0].type || '일반';
    if (selected.some(card => (card.type || '일반') !== cardType)) return { error: '❌ 카드 3개는 모두 같은 종류(일반/전직/각성/광폭)여야 합니다.' };
    const info = getCardCombineInfo(star);
    if (!info) return { error: '❌ 해당 등급은 카드조합을 할 수 없습니다.' };
    const isOmega = star === 11;
    const sameCardId = selected.every(card => Number(card.id) == Number(selected[0].id)) ? Number(selected[0].id) : null;
    return { numbers, selected, star, info, sameCardId, cardType, isOmega };
}

function setCardCombineProtection(user, indexArg) {
    const pending = user.pendingAction;
    if (!pending || pending.type != '카드조합') return '❌ 진행 중인 카드조합이 없습니다.';
    const index = Number(indexArg);
    if (!Number.isInteger(index) || index < 1 || index > 3) return '❌ /RPGenius 보호카드사용 [1/2/3]';
    const selection = getCardCombineSelection(user, pending.numbers);
    if (selection.error) return selection.error;
    const protectItemId = getProtectItemIdForCardStar(user, selection.star);
    if (protectItemId == -1) return '❌ 해당 등급에 사용할 수 있는 보호 아이템이 없습니다.';
    pending.protectIndex = index - 1;
    pending.protectItemId = protectItemId;
    // 보호 카드와 럭키 카드는 동시 사용 불가 → 럭키 선택 해제
    delete pending.luckyItemId;
    delete pending.luckyRate;
    return '🛡️ 보호 카드 사용 대상이 변경되었습니다.\n- 보호 대상: ' + formatUserCard(selection.selected[index - 1]);
}

function setCardCombineLucky(user, rateArg) {
    const pending = user.pendingAction;
    if (!pending || pending.type != '카드조합') return '❌ 진행 중인 카드조합이 없습니다.';
    const selection = getCardCombineSelection(user, pending.numbers);
    if (selection.error) return selection.error;
    if (selection.isOmega) return '❌ 오메가 조합에는 럭키 카드를 사용할 수 없습니다.';
    const rate = parseLuckyRateArg(rateArg);
    if (!Number.isFinite(rate) || rate <= 0) return '❌ /RPGenius 럭키카드사용 [확률] (예: 10%)';
    const luckyItemId = getLuckyItemIdForRate(user, rate);
    if (luckyItemId == -1) return '❌ 해당 확률의 럭키 카드를 보유하고 있지 않습니다.';
    // 럭키 카드와 보호 카드는 동시 사용 불가 → 보호 선택 해제
    delete pending.protectIndex;
    delete pending.protectItemId;
    pending.luckyItemId = luckyItemId;
    pending.luckyRate = rate;
    const finalRate = Math.min(1, Number(selection.info.rate || 0) * (1 + rate));
    return '🍀 럭키 카드를 사용합니다. (' + formatRatePercent(rate) + ' 증가)\n- 성공 확률: ' + formatRatePercent(finalRate);
}

function getRandomCardCombineNumbers(user, starArg) {
    const starText = String(starArg || '').trim();
    const star = starText == '제타' ? 9 : starText == '시그마' ? 10 : starText == '오메가' ? 11 : Number(starText.replace(/성$/, '')) - 1;
    if (!Number.isInteger(star) || star < 0) return { error: '❌ /RPGenius 랜덤카드조합 [등급]' };
    const info = getCardCombineInfo(star);
    if (!info) return { error: '❌ 해당 등급은 카드조합을 할 수 없습니다.' };
    const cards = user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card : [];
    const sameStar = cards.map((card, index) => ({ card, number: index + 1 })).filter(entry => Number(entry.card.star || 0) == star);
    const byType = {};
    sameStar.forEach(entry => { const t = entry.card.type || '일반'; (byType[t] = byType[t] || []).push(entry.number); });
    const numbers = Object.values(byType).find(arr => arr.length >= 3) || [];
    if (numbers.length < 3) return { error: '❌ 해당 등급의 같은 종류(일반/전직/각성/광폭) 카드가 3장 이상 필요합니다.' };
    for (let i = numbers.length - 1; i > 0; i--) {
        const j = randomInt(0, i);
        const temp = numbers[i];
        numbers[i] = numbers[j];
        numbers[j] = temp;
    }
    return { numbers: numbers.slice(0, 3) };
}

function formatCardCombinePreview(user, numberArgs) {
    const selection = getCardCombineSelection(user, numberArgs);
    if (selection.error) return selection.error;
    const characterCards = readJson(CHARACTER_CARDS_PATH, []);
    const lines = ['[ 캐릭터 카드 조합 ]'];
    selection.selected.forEach(card => {
        lines.push('- ' + formatUserCard(card));
    });
    if (selection.isOmega) {
        lines.push('', '- 100% 확률로 오메가 캐릭터 카드를 획득합니다. (조합 재료 캐릭터 제외)');
    } else {
        lines.push('', '- ' + formatRatePercent(Math.min(1, selection.info.rate + getActivePetSpecials(user).cardCombineBonus)) + ' 확률로 ' + formatStar(selection.star + 1) + ' 캐릭터 카드를 획득합니다.');
        const guarantee = getCardCombineGuaranteeCount(selection.star);
        if (guarantee) lines.push('- 보정 카운트: ' + comma(getCardCombineCount(user, 'card', selection.star)) + '/' + comma(guarantee));
    }
    lines.push('- 필요 골드: 🪙 ' + comma(selection.info.gold));
    if (Number(user.gold || 0) < selection.info.gold) {
        user.pendingAction = null;
        lines.push('', '❌ 골드가 부족합니다.');
    } else {
        user.pendingAction = { type: '카드조합', numbers: selection.numbers };
        if (!selection.isOmega) {
            const protectItemId = getProtectItemIdForCardStar(user, selection.star);
            if (protectItemId != -1) {
                lines.push('', '🛡️ 보호 카드를 사용할 수 있습니다.', '/RPGenius 보호카드사용 [1/2/3]');
            }
            const bestLucky = getBestLuckyCardItem(user);
            if (bestLucky) {
                lines.push('', '🍀 럭키 카드를 사용할 수 있습니다.', '/RPGenius 럭키카드사용 ' + formatRatePercent(bestLucky.lucky));
            }
        }
        lines.push('', '/RPGenius 조합');
    }
    return lines.join('\n');
}

function runCardCombine(user) {
    const pending = user.pendingAction;
    if (!pending || pending.type != '카드조합') return '❌ 진행 중인 카드조합이 없습니다.';
    const selection = getCardCombineSelection(user, pending.numbers);
    user.pendingAction = null;
    if (selection.error) return selection.error;
    if (Number(user.gold || 0) < selection.info.gold) return '❌ 골드가 부족합니다.';
    const characterCards = readJson(CHARACTER_CARDS_PATH, []);
    if (characterCards.length == 0) return '❌ 캐릭터 카드 데이터가 없습니다.';
    if (selection.isOmega) {
        user.gold = Number(user.gold || 0) - selection.info.gold;
        selection.numbers.slice().sort((a, b) => b - a).forEach(number => user.inventory.card.splice(number - 1, 1));
        const usedIds = new Set(selection.selected.map(c => Number(c.id)));
        const candidates = characterCards.map((_, i) => i).filter(i => !usedIds.has(i));
        const newId = candidates.length > 0 ? candidates[randomInt(0, candidates.length - 1)] : randomInt(0, characterCards.length - 1);
        const resultCard = { id: newId, star: 11, type: selection.cardType || '일반' };
        user.inventory.card.push(resultCard);
        const prog = getTitleProgress(user);
        prog.omegaCombines = Number(prog.omegaCombines || 0) + 1;
        checkAndUnlockTitles(user);
        return '🌟 오메가 카드 3장을 조합했습니다!\n[ 획득 결과 ]\n- ' + formatUserCard(resultCard);
    }
    const protectIndex = Number(pending.protectIndex);
    const useProtection = Number.isInteger(protectIndex) && protectIndex >= 0 && protectIndex < 3;
    const items = getDataCache('Item', []);
    const protectItemId = useProtection ? (pending.protectItemId ?? getProtectItemIdForCardStar(user, selection.star)) : -1;
    if (useProtection && (!items[protectItemId]?.protect || Number(items[protectItemId].protect.star) !== selection.star || getInventoryItemCount(user, protectItemId) < 1)) return '❌ 보호 카드가 부족합니다.';
    const protectedCard = useProtection ? Object.assign({}, selection.selected[protectIndex]) : null;
    // 럭키 카드 (보호 카드와 동시 사용 불가)
    const luckyRate = Math.max(0, Number(pending.luckyRate || 0));
    const useLucky = !useProtection && luckyRate > 0;
    const luckyItemId = useLucky ? (pending.luckyItemId ?? getLuckyItemIdForRate(user, luckyRate)) : -1;
    if (useLucky && (!(Number(items[luckyItemId]?.lucky) > 0) || Math.abs(Number(items[luckyItemId].lucky) - luckyRate) >= 1e-9 || getInventoryItemCount(user, luckyItemId) < 1)) return '❌ 럭키 카드가 부족합니다.';
    user.gold = Number(user.gold || 0) - selection.info.gold;
    selection.numbers.slice().sort((a, b) => b - a).forEach(number => user.inventory.card.splice(number - 1, 1));
    const combineRoll = rollCardCombineSuccess(user, 'card', selection.star, selection.info.rate * (useLucky ? (1 + luckyRate) : 1), useLucky ? selection.info.rate : null);
    const success = combineRoll.success;
    if (useProtection) removeInventoryItem(user, protectItemId, 1);
    if (useLucky) removeInventoryItem(user, luckyItemId, 1);
    if (!success && protectedCard) user.inventory.card.push(protectedCard);
    let resultId;
    if (selection.sameCardId != null) {
        resultId = selection.sameCardId;
    } else if (['전직', '각성', '광폭'].includes(selection.cardType)) {
        const jobCandidates = characterCards.map((_, i) => i).filter(i => hasJobClass(i));
        resultId = jobCandidates.length > 0 ? jobCandidates[randomInt(0, jobCandidates.length - 1)] : randomInt(0, characterCards.length - 1);
    } else {
        resultId = randomInt(0, characterCards.length - 1);
    }
    const resultCard = {
        id: resultId,
        star: success ? selection.star + 1 : selection.star,
        type: selection.cardType || '일반'
    };
    user.inventory.card.push(resultCard);
    if (success) {
        const prog = getTitleProgress(user);
        if (resultCard.star == 10) prog.sigmaCombines = Number(prog.sigmaCombines || 0) + 1; // 시그마 생성
        if (resultCard.star == 11) prog.omegaCombines = Number(prog.omegaCombines || 0) + 1; // 오메가 생성
        if (resultCard.star == 10 || resultCard.star == 11) checkAndUnlockTitles(user);
    }
    const successHeadline = combineRoll.guaranteed
        ? '⚜️ 카드 3장을 확정 조합했습니다!'
        : (combineRoll.luckyDecisive ? '🍀 카드 3장을 조합했습니다!' : '🌟 카드 3장을 조합했습니다!');
    const lines = [success ? successHeadline : '✅ 카드 3장을 조합했습니다.'];
    if (useProtection) lines.push(success ? '🛡️ 조합에 성공해 보호 카드는 소모되었지만 재료 카드는 보존되지 않았습니다.' : '🛡️ 보호 카드 효과로 재료 카드 1장을 보존했습니다.\n- ' + formatUserCard(protectedCard));
    lines.push('[ 획득 결과 ]', '- ' + formatUserCard(resultCard));
    return lines.join('\n');
}

function getBulkCardCombineFilters(stars, cardTypes) {
    stars = Array.isArray(stars) ? stars : [stars];
    cardTypes = Array.isArray(cardTypes) ? cardTypes : [cardTypes];
    const types = ['일반', '전직', '각성', '광폭'];
    if (!stars.length || stars.length > CARD_COMBINE_TABLE.length || stars.some(star => !Number.isInteger(star) || !getCardCombineInfo(star))
        || new Set(stars).size !== stars.length || !cardTypes.length || cardTypes.length > types.length
        || cardTypes.some(type => !types.includes(type)) || new Set(cardTypes).size !== cardTypes.length) return { error: '조합할 성급과 카드 종류를 선택해주세요.' };
    return { stars: [...stars].sort((a, b) => a - b), cardTypes: types.filter(type => cardTypes.includes(type)) };
}

function getBulkCardCombineSelection(user, stars, cardTypes, assist = null) {
    const filters = getBulkCardCombineFilters(stars, cardTypes);
    if (filters.error) return filters;
    const groups = [];
    for (const star of filters.stars) for (const cardType of filters.cardTypes) {
        const cards = (user.inventory?.card || []).filter(card => Number(card.star || 0) === star && (card.type || '일반') === cardType && !card.locked);
        const times = Math.floor(cards.length / 3);
        if (times) groups.push({ star, cardType, times, gold: times * getCardCombineInfo(star).gold, cards: cards.slice(0, times * 3) });
    }
    const times = groups.reduce((sum, group) => sum + group.times, 0);
    if (!times) return { error: '같은 성급·종류의 잠기지 않은 카드가 3장 이상 필요합니다.' };
    let support = null;
    if (assist != null) {
        if (typeof assist !== 'object' || Array.isArray(assist) || !Number.isSafeInteger(assist.itemId) || assist.itemId < 0) return { error: '사용할 보조 카드를 선택해주세요.' };
        if (filters.stars.includes(11)) return { error: '오메가 조합에는 보조 카드를 사용할 수 없습니다.' };
        const item = getDataCache('Item', [])[assist.itemId];
        if (item?.protect && filters.stars.length === 1 && Number(item.protect.star) === filters.stars[0] && Number.isInteger(assist.protectIndex) && assist.protectIndex >= 0 && assist.protectIndex < 3) {
            support = { itemId: assist.itemId, kind: 'protect', name: item.name, protectIndex: assist.protectIndex, count: times };
        } else if (Number(item?.lucky) > 0 && assist.protectIndex == null) {
            support = { itemId: assist.itemId, kind: 'lucky', name: item.name, luckyRate: Number(item.lucky), count: times };
        } else return { error: '선택한 성급에 맞는 럭키 카드 또는 보호 대상을 선택해주세요.' };
        if (getInventoryItemCount(user, assist.itemId) < times) return { error: support.name + '가 부족합니다. 조합 ' + times + '회에 ' + times + '장이 필요합니다.' };
    }
    return { ...filters, groups, times, gold: groups.reduce((sum, group) => sum + group.gold, 0), assist: support };
}

function runBulkCardCombine(user, stars, cardTypes, assist = null) {
    const selection = getBulkCardCombineSelection(user, stars, cardTypes, assist);
    if (selection.error) return selection;
    if (Number(user.gold || 0) < selection.gold) return { error: '골드가 부족합니다. 필요 골드: ' + comma(selection.gold) };
    const results = [];
    for (const group of selection.groups) for (let i = 0; i < group.cards.length; i += 3) {
        const numbers = group.cards.slice(i, i + 3).map(card => user.inventory.card.indexOf(card) + 1);
        user.pendingAction = { type: '카드조합', numbers };
        const support = selection.assist;
        if (support?.kind === 'protect') Object.assign(user.pendingAction, { protectIndex: support.protectIndex, protectItemId: support.itemId });
        if (support?.kind === 'lucky') Object.assign(user.pendingAction, { luckyRate: support.luckyRate, luckyItemId: support.itemId });
        const message = runCardCombine(user);
        if (message.startsWith('❌')) throw new Error(message);
        const card = { ...user.inventory.card[user.inventory.card.length - 1] };
        const success = group.star === 11 || card.star > group.star;
        const preservedCard = !success && support?.kind === 'protect' ? { ...group.cards[i + support.protectIndex] } : null;
        results.push({ star: group.star, cardType: group.cardType, card, success, preservedCard });
    }
    return { times: selection.times, spentGold: selection.gold, assist: selection.assist, results };
}

function getJobCombineSelection(user, numberArgs) {
    const cards = user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card : [];
    if (!Array.isArray(numberArgs) || numberArgs.length != 3) return { error: '❌ 카드번호 3개를 선택해주세요.' };
    const numbers = numberArgs.map(arg => Number(arg));
    if (numbers.some(n => !Number.isInteger(n) || n < 1 || n > cards.length)) return { error: '❌ 존재하지 않는 카드 번호가 있습니다.' };
    if (new Set(numbers).size != 3) return { error: '❌ 서로 다른 카드 3장을 선택해야 합니다.' };
    const selected = numbers.map(n => cards[n - 1]);
    if (selected.some(card => (card.type || '일반') !== '일반')) return { error: '❌ 일반 카드만 전직조합 재료로 사용할 수 있습니다.' };
    const star = Number(selected[0].star || 0);
    if (star < 4) return { error: '❌ 5성 이상 카드만 전직조합할 수 있습니다.' };
    if (selected.some(card => Number(card.star || 0) != star)) return { error: '❌ 카드 3개는 모두 같은 등급이어야 합니다.' };
    const ids = selected.map(card => Number(card.id));
    if (ids[0] != ids[1] || ids[1] != ids[2]) return { error: '❌ 같은 캐릭터 카드 3장이 필요합니다.' };
    const sameCardId = ids[0];
    if (!hasJobClass(sameCardId)) return { error: '❌ 해당 캐릭터는 전직이 없습니다.' };
    const info = getCardCombineInfo(star);
    if (!info) return { error: '❌ 해당 등급의 카드는 전직조합을 할 수 없습니다.' };
    const jobInfo = Object.assign({}, info, { gold: info.gold * 2 });
    return { numbers, selected, star, info: jobInfo, sameCardId };
}

function runJobCombine(user) {
    const pending = user.pendingAction;
    if (!pending || pending.type != '전직조합') return '❌ 진행 중인 전직조합이 없습니다.';
    const selection = getJobCombineSelection(user, pending.numbers);
    user.pendingAction = null;
    if (selection.error) return selection.error;
    if (Number(user.gold || 0) < selection.info.gold) return '❌ 골드가 부족합니다.';
    user.gold = Number(user.gold || 0) - selection.info.gold;
    selection.numbers.slice().sort((a, b) => b - a).forEach(n => user.inventory.card.splice(n - 1, 1));
    const resultCard = { id: selection.sameCardId, star: selection.star, type: '전직' };
    user.inventory.card.push(resultCard);
    return '✅ 전직조합이 완료되었습니다!\n[ 결과 ]\n- ' + formatUserCard(resultCard) + '\n- 🪙 ' + comma(selection.info.gold) + ' 소모';
}

function getAwakeningMaterials(user) {
    const items = getDataCache('Item', []);
    return AWAKENING_GEM_NAMES.map(name => {
        const itemId = items.findIndex(item => item && item.name === name);
        return { name, itemId, count: itemId >= 0 ? getInventoryItemCount(user, itemId) : 0, required: 1 };
    });
}

function getAwakeningCombineSelection(user, numberArgs) {
    const cards = user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card : [];
    if (!Array.isArray(numberArgs) || numberArgs.length !== 3) return { error: '❌ 전직 카드 3장을 선택해주세요.' };
    const numbers = numberArgs.map(Number);
    if (numbers.some(n => !Number.isInteger(n) || n < 1 || n > cards.length) || new Set(numbers).size !== 3) return { error: '❌ 서로 다른 카드 3장을 선택해주세요.' };
    const selected = numbers.map(n => cards[n - 1]);
    const star = Number(selected[0].star || 0);
    const id = Number(selected[0].id);
    if (selected.some(card => card.type !== '전직')) return { error: '❌ 전직 카드만 각성조합 재료로 사용할 수 있습니다.' };
    if (!Number.isInteger(star) || star < 4 || star > 11 || !hasJobClass(id)) return { error: '❌ 각성할 수 없는 카드입니다.' };
    if (selected.some(card => Number(card.id) !== id || Number(card.star || 0) !== star)) return { error: '❌ 같은 캐릭터·같은 등급의 전직 카드 3장이 필요합니다.' };
    const materials = getAwakeningMaterials(user);
    const missing = materials.filter(item => item.count < item.required);
    if (missing.length) return { error: '❌ 재료가 부족합니다.\n- ' + missing.map(item => item.name + ' ' + item.count + '/' + item.required).join('\n- ') };
    return { numbers, selected, id, star, materials };
}

function runAwakeningCombine(user, numberArgs) {
    const selection = getAwakeningCombineSelection(user, numberArgs);
    if (selection.error) return selection;
    const resultCard = { id: selection.id, star: selection.star, type: '각성' };
    selection.materials.forEach(item => removeInventoryItem(user, item.itemId, item.required));
    selection.numbers.slice().sort((a, b) => b - a).forEach(n => user.inventory.card.splice(n - 1, 1));
    user.inventory.card.push(resultCard);
    return { resultCard, message: '✨ 각성조합이 완료되었습니다!\n- ' + formatUserCard(resultCard) };
}

function getBerserkMaterials(user) {
    const items = getDataCache('Item', []);
    const find = name => items.findIndex(item => item && item.name === name);
    const crystalId = find(BERSERK_CRYSTAL_NAME), fragmentId = find(BERSERK_FRAGMENT_NAME);
    return {
        crystal: { name: BERSERK_CRYSTAL_NAME, itemId: crystalId, count: crystalId >= 0 ? getInventoryItemCount(user, crystalId) : 0, required: BERSERK_COMBINE_CRYSTALS },
        fragment: { name: BERSERK_FRAGMENT_NAME, itemId: fragmentId, count: fragmentId >= 0 ? getInventoryItemCount(user, fragmentId) : 0 }
    };
}

function getBerserkCombineSelection(user, numberArgs) {
    const cards = user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card : [];
    if (!Array.isArray(numberArgs) || numberArgs.length !== 3) return { error: '❌ 일반·전직·각성 카드를 1장씩 선택해주세요.' };
    const numbers = numberArgs.map(Number);
    if (numbers.some(n => !Number.isInteger(n) || n < 1 || n > cards.length) || new Set(numbers).size !== 3) return { error: '❌ 서로 다른 카드 3장을 선택해주세요.' };
    const selected = numbers.map(n => cards[n - 1]);
    const types = selected.map(card => card.type || '일반');
    if (BERSERK_COMBINE_TYPES.some(type => types.filter(entry => entry === type).length !== 1)) return { error: '❌ 일반·전직·각성 카드가 1장씩 필요합니다.' };
    const id = Number(selected[0].id), star = Number(selected[0].star || 0);
    if (selected.some(card => Number(card.id) !== id || Number(card.star || 0) !== star)) return { error: '❌ 같은 캐릭터·같은 등급의 일반·전직·각성 카드가 필요합니다.' };
    if (!Number.isInteger(star) || star > 11 || !berserk.definition({ id, star, type: '광폭' })) return { error: '❌ 광폭할 수 없는 카드입니다.' };
    const { crystal } = getBerserkMaterials(user);
    if (crystal.count < crystal.required) return { error: '❌ 재료가 부족합니다.\n- ' + crystal.name + ' ' + crystal.count + '/' + crystal.required };
    return { numbers, selected, id, star, crystal };
}

function runBerserkCombine(user, numberArgs) {
    const selection = getBerserkCombineSelection(user, numberArgs);
    if (selection.error) return selection;
    const resultCard = { id: selection.id, star: selection.star, type: '광폭' };
    removeInventoryItem(user, selection.crystal.itemId, selection.crystal.required);
    selection.numbers.slice().sort((a, b) => b - a).forEach(n => user.inventory.card.splice(n - 1, 1));
    user.inventory.card.push(resultCard);
    return { resultCard, message: '✨ 광폭조합이 완료되었습니다!\n- ' + formatUserCard(resultCard) };
}

function rollAwakeningGemDrop(user, name, chance) {
    const items = getDataCache('Item', []);
    const itemId = items.findIndex(item => item && item.name === name);
    if (itemId < 0 || Math.random() >= chance) return null;
    addInventoryItem(user, itemId, 1);
    return { itemId, name, count: 1 };
}

function getCardPackNameByStar(starIndex) {
    if (!Number.isInteger(starIndex) || starIndex < 0 || starIndex > 11) return null;
    if (starIndex == 9) return '제타 카드팩';
    if (starIndex == 10) return '시그마 카드팩';
    if (starIndex == 11) return '오메가 카드팩';
    return (starIndex + 1) + '성 카드팩';
}

function combineCardPacks(user, starArg, countArg) {
    const star = parseCardStarArg(starArg);
    if (star == null) return '❌ /RPGenius 카드팩조합 [등급] <횟수>';
    const info = getCardCombineInfo(star);
    if (!info) return '❌ 해당 등급의 카드팩은 더 이상 조합할 수 없습니다.';
    let times = 1;
    if (countArg != null && countArg !== '') {
        times = Number(countArg);
        if (!Number.isInteger(times) || times < 1) return '❌ 횟수는 1 이상의 정수여야 합니다.';
    }
    const inputPackName = getCardPackNameByStar(star);
    const outputPackName = getCardPackNameByStar(star + 1);
    if (!inputPackName || !outputPackName) return '❌ 해당 등급의 카드팩은 더 이상 조합할 수 없습니다.';
    const items = getDataCache('Item', []);
    const inputItemId = items.findIndex(it => it.name == inputPackName);
    const outputItemId = items.findIndex(it => it.name == outputPackName);
    if (inputItemId == -1) return '❌ 사용 가능한 카드팩이 없습니다: ' + inputPackName;
    if (outputItemId == -1) return '❌ 결과 카드팩 데이터를 찾을 수 없습니다: ' + outputPackName;
    const requiredPacks = times * 3;
    const havePacks = getInventoryItemCount(user, inputItemId);
    if (havePacks < requiredPacks) return '❌ ' + inputPackName + '이(가) 부족합니다. (' + comma(havePacks) + '/' + comma(requiredPacks) + ')';
    const totalGold = info.gold * times;
    if (Number(user.gold || 0) < totalGold) return '❌ 골드가 부족합니다. (필요 🪙 ' + comma(totalGold) + ')';
    if (!removeInventoryItem(user, inputItemId, requiredPacks)) return '❌ 카드팩 차감에 실패했습니다.';
    user.gold = Number(user.gold || 0) - totalGold;
    let successCount = 0;
    let guaranteedCount = 0;
    let lastRoll = null;
    for (let i = 0; i < times; i++) {
        const roll = rollCardCombineSuccess(user, 'pack', star, info.rate);
        if (roll.success) successCount++;
        if (roll.guaranteed) guaranteedCount++;
        lastRoll = roll;
    }
    const failCount = times - successCount;
    const result = successCount > 0 ? grantItemReward(user, outputItemId, successCount) : null;
    if (failCount > 0) addInventoryItem(user, inputItemId, failCount);
    cleanupInventoryItems(user);
    const lines = ['✅ ' + inputPackName + ' x' + comma(requiredPacks) + ' 조합 완료 (' + comma(times) + '회)'];
    lines.push('- 성공 확률: ' + formatRatePercent(info.rate));
    if (guaranteedCount > 0) lines.push('- 보정 카운트 확정 성공: ' + comma(guaranteedCount) + '회');
    else if (lastRoll && lastRoll.guarantee > 0) lines.push('- 보정 카운트: ' + comma(lastRoll.count) + '/' + comma(lastRoll.guarantee));
    lines.push('- 소모 🪙 ' + comma(totalGold));
    lines.push('', '[ 결과 ]');
    if (result) lines.push(...formatItemReward(result));
    else lines.push('- 성공 결과 없음');
    if (failCount > 0) lines.push('- ' + inputPackName + ' x' + comma(failCount) + ' 반환');
    return lines.join('\n');
}

function parseCardStarArg(starArg) {
    const starText = String(starArg || '').trim();
    const star = starText == '제타' ? 9 : starText == '시그마' ? 10 : starText == '오메가' ? 11 : Number(starText.replace(/성$/, '')) - 1;
    return Number.isInteger(star) && star >= 0 ? star : null;
}

function getCardSalePrice(card) {
    const info = getCardCombineInfo(Number(card && card.star || 0));
    return info ? Math.floor(Number(info.gold || 0) / 2) : 0;
}

function getCardSaleSelection(user, numberArgs) {
    const cards = user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card : [];
    if (!Array.isArray(numberArgs) || numberArgs.length == 0) return { error: '❌ /RPGenius 카드판매 [카드번호1] [카드번호2] [카드번호3] ...' };
    const numbers = numberArgs.map(arg => Number(arg));
    if (numbers.some(number => !Number.isInteger(number) || number < 1 || number > cards.length)) return { error: '❌ 존재하지 않는 카드 번호가 있습니다.' };
    if (new Set(numbers).size != numbers.length) return { error: '❌ 같은 카드를 중복 선택할 수 없습니다.' };
    const selected = numbers.map(number => cards[number - 1]);
    const gold = selected.reduce((sum, card) => sum + getCardSalePrice(card), 0);
    if (gold <= 0) return { error: '❌ 판매할 수 없는 등급의 카드가 포함되어 있습니다.' };
    return { numbers, selected, gold };
}

function getRandomCardSaleNumbers(user, starArg, countArg) {
    const star = parseCardStarArg(starArg);
    if (star == null) return { error: '❌ /RPGenius 카드일괄판매 [등급] <갯수>' };
    if (!getCardCombineInfo(star)) return { error: '❌ 해당 등급은 판매할 수 없습니다.' };
    const count = countArg == null || countArg === '' ? null : Number(countArg);
    if (count != null && (!Number.isInteger(count) || count < 1)) return { error: '❌ 갯수는 1 이상의 정수여야 합니다.' };
    const cards = user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card : [];
    const numbers = cards
        .map((card, index) => ({ card, number: index + 1 }))
        .filter(entry => Number(entry.card.star || 0) == star)
        .map(entry => entry.number);
    if (numbers.length == 0) return { error: '❌ 해당 등급의 카드가 없습니다.' };
    for (let i = numbers.length - 1; i > 0; i--) {
        const j = randomInt(0, i);
        const temp = numbers[i];
        numbers[i] = numbers[j];
        numbers[j] = temp;
    }
    return { numbers: numbers.slice(0, count == null ? numbers.length : Math.min(count, numbers.length)) };
}

function formatCardSalePreview(user, numberArgs) {
    const selection = getCardSaleSelection(user, numberArgs);
    if (selection.error) return selection.error;
    const characterCards = readJson(CHARACTER_CARDS_PATH, []);
    user.pendingAction = { type: '카드판매', numbers: selection.numbers };
    const lines = ['[ 카드 판매 ]'];
    selection.selected.forEach(card => {
        lines.push('- ' + formatUserCard(card));
    });
    lines.push('', '판매 시 획득:', '- 🪙 ' + comma(selection.gold), '', '정말 판매하시겠습니까?', '/RPGenius 판매');
    return lines.join('\n');
}

function runCardSale(user) {
    const pending = user.pendingAction;
    if (!pending || pending.type != '카드판매') return '❌ 진행 중인 카드판매가 없습니다.';
    const selection = getCardSaleSelection(user, pending.numbers);
    user.pendingAction = null;
    if (selection.error) return selection.error;
    selection.numbers.slice().sort((a, b) => b - a).forEach(number => user.inventory.card.splice(number - 1, 1));
    user.gold = Number(user.gold || 0) + selection.gold;
    return '✅ 카드 ' + comma(selection.selected.length) + '장을 판매했습니다.\n[ 획득 결과 ]\n- 🪙 ' + comma(selection.gold);
}

function selectStarterCard(user, cardName) {
    if (!user.need_character_card_select) return '❌ 이미 캐릭터 카드를 선택했습니다.';
    const characterCard = findCharacterCardByName(cardName);
    if (!characterCard) return '❌ 존재하지 않는 캐릭터 카드입니다.';
    user.main_card = { id: characterCard.index, star: 4, type: '일반' };
    user.need_character_card_select = false;
    const stats = calculateUserStats(user);
    user.hp = Number(stats.hp || 0);
    user.mp = Number(stats.mp || 0);
    addInventoryItem(user, 41, 1);
    return '✅ 캐릭터 카드를 선택했습니다.\n- ' + characterCard.card.name + '\n\n🎁 초보자 키트를 받았습니다!';
}

function canUsePartyQuest(user) {
    return !!user && Number(user.level || 1) >= 71;
}

function getWebGameActionBlock(user, allowStarter = false) {
    if (user.dispatch?.status === 'active') return '파견 중인 캐릭터입니다. 다른 캐릭터로 전환할 수 있습니다.';
    if (!allowStarter && user.need_character_card_select) return '먼저 시작 캐릭터를 선택해주세요.';
    if (getTradeSessionForUser(user.name)) return '거래를 완료하거나 취소한 뒤 이용해주세요.';
    if (user.pendingFragment) return '먼저 편린 보상을 받아주세요.';
    if (user.pendingAction) return '먼저 진행 중인 작업을 완료하거나 취소해주세요.';
    if (user.field && user.field.name) return '사냥을 마친 뒤 이용해주세요.';
    return null;
}

function refreshPetShortcuts(user) {
    const map = getActivePetShortcutMap(user);
    ['web:' + user.id, ...(user.logged_in || [])].forEach(id => { petShortcutCache[String(id)] = map; });
}

function equipMainCharacterCard(user, numberArg) {
    const resources = paradise.getResources(user);
    const number = Number(numberArg);
    if (!Number.isInteger(number) || number < 1) return '❌ 존재하지 않는 카드 번호입니다.';
    if (!user.inventory || !Array.isArray(user.inventory.card)) user.inventory = { card: [], item: [], equipment: [] };
    const card = user.inventory.card[number - 1];
    if (!card) return '❌ 존재하지 않는 카드 번호입니다.';
    if (getCharacterSlotCards(user).some(slotCard => Number(slotCard.id) == Number(card.id) && (slotCard.type || '일반') == (card.type || '일반'))) return '❌ 같은 타입의 동일 캐릭터가 슬롯에 지정되어 있습니다. 슬롯을 해제한 뒤 메인 카드를 변경해주세요.';
    user.inventory.card.splice(number - 1, 1);
    if (user.main_card && typeof user.main_card.id != 'undefined') user.inventory.card.push(user.main_card);
    user.main_card = card;
    const removed = autoUnequipInvalidSupport(user);
    const stats = calculateUserStats(user);
    resources.hp = Math.min(typeof resources.hp == 'undefined' ? Number(stats.hp || 0) : Number(resources.hp || 0), Number(stats.hp || 0));
    resources.mp = Math.min(typeof resources.mp == 'undefined' ? Number(stats.mp || 0) : Number(resources.mp || 0), Number(stats.mp || 0));
    let msg = '✅ 메인 캐릭터 카드를 장착했습니다.\n- ' + formatUserCard(card);
    if (removed) msg += '\n⚠️ 메인 카드 변경으로 보조 장비 <' + removed.rarity + '> ' + removed.name + '(이)가 장착 해제되었습니다.';
    return msg;
}

function getCardInventoryState(user) {
    const limit = Number(user.maxCardLimit || 52);
    const expansions = Math.max(0, Math.floor((limit - 52) / 8));
    return { used: (user.inventory && user.inventory.card || []).length, limit, maxLimit: 300, step: 8,
        expansions, maxExpansions: 31, nextCost: limit < 300 && expansions < 31 ? (expansions + 1) * 10 : null };
}

function getRemainingCardInventorySpace(user) {
    if (!user.inventory) user.inventory = { card: [], item: [], equipment: [] };
    if (!Array.isArray(user.inventory.card)) user.inventory.card = [];
    return Math.max(0, Number(user.maxCardLimit || 52) - user.inventory.card.length);
}

function equipCharacterCardSlot(user, numberArg) {
    if (user.accountId) return '❌ 슬롯에는 카드를 장착하지 않습니다. 캐릭터 선택 화면의 슬롯 연결에서 부캐를 지정해주세요.';
    const maxCardSlot = Number(user.maxCardSlot || 5);
    if (Array.isArray(user.card_slot) && user.card_slot.length >= maxCardSlot) return '❌ 카드 슬롯이 가득 찼습니다.';
    const number = Number(numberArg);
    if (!Number.isInteger(number) || number < 1) return '❌ 존재하지 않는 카드 번호입니다.';
    if (!user.inventory || !Array.isArray(user.inventory.card)) user.inventory = { card: [], item: [], equipment: [] };
    const card = user.inventory.card[number - 1];
    if (!card) return '❌ 존재하지 않는 카드 번호입니다.';
    if (Number(card.star || 0) < 4) return '❌ 카드 슬롯에는 5성 이상 카드만 장착할 수 있습니다.';
    if (!Array.isArray(user.card_slot)) user.card_slot = [];
    if (user.main_card && typeof user.main_card.id != 'undefined' && Number(user.main_card.id) == Number(card.id) && (user.main_card.type || '일반') == (card.type || '일반')) return '❌ 메인 카드와 같은 타입의 동일 캐릭터는 카드 슬롯에 장착할 수 없습니다.';
    if (user.card_slot.some(slotCard => slotCard && Number(slotCard.id) == Number(card.id))) return '❌ 슬롯에는 타입에 관계없이 같은 캐릭터를 한 장만 장착할 수 있습니다.';
    user.inventory.card.splice(number - 1, 1);
    user.card_slot.push(card);
    if (Array.isArray(user.slotCharacterLinks)) user.slotCharacterLinks[user.card_slot.length - 1] = null;
    return '✅ 카드 슬롯에 장착했습니다.\n- ' + formatUserCard(card);
}

function removeCharacterCardSlot(user, slotArg) {
    const slotNumber = Number(slotArg);
    const maxCardSlot = user.accountId ? 5 : Number(user.maxCardSlot || 5);
    if (!Number.isInteger(slotNumber) || slotNumber < 1 || slotNumber > maxCardSlot) return '❌ 슬롯 번호는 1~' + maxCardSlot + ' 사이여야 합니다.';
    if (user.accountId) {
        if (!user.slotCharacterLinks?.[slotNumber - 1]) return '❌ 해당 슬롯에 지정한 부캐가 없습니다.';
        user.slotCharacterLinks[slotNumber - 1] = null;
        return '✅ ' + slotNumber + '번 슬롯의 부캐 지정을 해제했습니다.';
    }
    if (!Array.isArray(user.card_slot) || !user.card_slot[slotNumber - 1]) return '❌ 해당 슬롯에 장착된 카드가 없습니다.';
    const removed = user.card_slot[slotNumber - 1];
    if (!user.inventory || !Array.isArray(user.inventory.card)) user.inventory = { card: [], item: [], equipment: [] };
    if (getRemainingCardInventorySpace(user) < 1) return '❌ 캐릭터 카드 인벤토리가 가득 차서 슬롯에서 제거할 수 없습니다.';
    user.inventory.card.push(removed);
    user.card_slot.splice(slotNumber - 1, 1);
    if (Array.isArray(user.slotCharacterLinks)) user.slotCharacterLinks.splice(slotNumber - 1, 1);
    return '✅ 카드 슬롯 ' + slotNumber + '번에서 제거했습니다.\n- ' + formatUserCard(removed);
}

const CHARACTER_CONVERT_MAX_STAR = { '제타': 10, '시그마': 11, '오메가': 12 };
// 각성·광폭 변환석을 쓸 수 있는 등급의 위쪽 경계(이 값 미만). 등급 표시가 없으면 광폭은 제타 미만까지, 각성은 제한이 없다.
function advancedConvertStarLimit(type, can) {
    return CHARACTER_CONVERT_MAX_STAR[can] || (type === '광폭' ? 9 : Infinity);
}

function convertCharacterCard(user, numberArg, confirmedFashion, can) {
    const number = Number(numberArg);
    const cards = user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card : [];
    if (!Number.isInteger(number) || number < 1 || number > cards.length) return '❌ 존재하지 않는 카드 번호입니다.';
    const characterCards = readJson(CHARACTER_CARDS_PATH, []);
    if (characterCards.length <= 1) return '❌ 변환할 수 있는 캐릭터 카드 데이터가 부족합니다.';
    const card = cards[number - 1];
    if (['각성', '광폭'].includes(card.type)) return '❌ ' + card.type + ' 카드는 지정 캐릭터 변환석 또는 만능 캐릭터 변환석으로 변환할 수 있습니다.';
    if (card.type === '전직') return '❌ 전직 카드는 캐릭터 변환석을 사용할 수 없습니다. (전직 변환석 사용)';
    const maxStar = CHARACTER_CONVERT_MAX_STAR[can] || 9;
    if (Number(card.star || 0) >= maxStar) return '❌ 해당 등급 카드는 캐릭터 변환석을 사용할 수 없습니다.';
    if (typeof card.skin == 'string' && card.skin.trim() && !confirmedFashion) {
        user.pendingAction.cardNumber = number;
        return '❗ 패션 카드를 변환하시겠습니까?\n\n적용된 패션이 사라지고 일반 카드로 변환됩니다.\n/RPGenius 확인\n/RPGenius 사용취소';
    }
    const before = Object.assign({}, card);
    let newId = card.id;
    while (newId == card.id) newId = randomInt(0, characterCards.length - 1);
    card.id = newId;
    delete card.skin;
    user.pendingAction = null;
    return '✅ 캐릭터 카드가 변환되었습니다.\n- 이전: ' + formatUserCard(before) + '\n- 결과: ' + formatUserCard(card);
}

function convertCharacterCardToTarget(user, numberArg) {
    const pending = user.pendingAction;
    if (!pending || pending.type != '지정캐릭터변환') return '❌ 진행 중인 캐릭터 변환이 없습니다.';
    const number = Number(numberArg);
    const cards = user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card : [];
    if (!Number.isInteger(number) || number < 1 || number > cards.length) return '❌ 존재하지 않는 카드 번호입니다.';
    const characterCards = readJson(CHARACTER_CARDS_PATH, []);
    const targetId = Number(pending.charId);
    if (!Number.isInteger(targetId) || !characterCards[targetId]) return '❌ 변환 대상 캐릭터 정보가 없습니다.';
    const card = cards[number - 1];
    if (Number(card.id) == targetId) return '❌ 이미 변환 대상 캐릭터 카드입니다.\n/RPGenius 선택 [카드번호]\n/RPGenius 사용취소';
    const before = Object.assign({}, card);
    card.id = targetId;
    delete card.skin;
    user.pendingAction = null;
    return '✅ 캐릭터 카드가 변환되었습니다.\n- 이전: ' + formatUserCard(before) + '\n- 결과: ' + formatUserCard(card);
}

// 만능 캐릭터 변환: 등급/타입 제한 없이 어떤 카드든 변환한다.
// 전직 카드는 다른 전직 카드로, 일반 카드는 다른 일반 카드로 변환해 카드 유효성을 유지한다.
function convertCharacterCardUniversal(user, numberArg, confirmedFashion) {
    const number = Number(numberArg);
    const cards = user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card : [];
    if (!Number.isInteger(number) || number < 1 || number > cards.length) return '❌ 존재하지 않는 카드 번호입니다.';
    const characterCards = readJson(CHARACTER_CARDS_PATH, []);
    if (characterCards.length <= 1) return '❌ 변환할 수 있는 캐릭터 카드 데이터가 부족합니다.';
    const card = cards[number - 1];
    if (typeof card.skin == 'string' && card.skin.trim() && !confirmedFashion) {
        user.pendingAction.cardNumber = number;
        return '❗ 패션 카드를 변환하시겠습니까?\n\n적용된 패션이 사라지고 일반 카드로 변환됩니다.\n/RPGenius 확인\n/RPGenius 사용취소';
    }
    const before = Object.assign({}, card);
    if (['전직', '각성', '광폭'].includes(card.type)) {
        const jobIds = characterCards.map((c, i) => i).filter(i => characterCards[i] && characterCards[i].class && i != Number(card.id));
        if (jobIds.length == 0) return '❌ 변환할 수 있는 다른 전직 캐릭터가 없습니다.';
        card.id = jobIds[randomInt(0, jobIds.length - 1)];
    } else {
        let newId = card.id;
        while (newId == card.id) newId = randomInt(0, characterCards.length - 1);
        card.id = newId;
    }
    delete card.skin;
    user.pendingAction = null;
    return '✅ 캐릭터 카드가 변환되었습니다.\n- 이전: ' + formatUserCard(before) + '\n- 결과: ' + formatUserCard(card);
}

function convertJobCharacterCard(user, numberArg, can) {
    const number = Number(numberArg);
    const cards = user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card : [];
    if (!Number.isInteger(number) || number < 1 || number > cards.length) return '❌ 존재하지 않는 카드 번호입니다.';
    const card = cards[number - 1];
    if (card.type !== '전직') return '❌ 전직 카드만 전직 변환석으로 변환할 수 있습니다.';
    const maxStar = CHARACTER_CONVERT_MAX_STAR[can] || 9;
    if (Number(card.star || 0) >= maxStar) return '❌ 해당 등급 카드는 이 전직 변환석을 사용할 수 없습니다.';
    const characterCards = readJson(CHARACTER_CARDS_PATH, []);
    const jobCardIds = characterCards.map((c, i) => i).filter(i => characterCards[i] && characterCards[i].class);
    const candidates = jobCardIds.filter(id => id != Number(card.id));
    if (candidates.length == 0) return '❌ 변환할 수 있는 다른 전직 캐릭터가 없습니다.';
    const before = Object.assign({}, card);
    card.id = candidates[randomInt(0, candidates.length - 1)];
    delete card.skin;
    user.pendingAction = null;
    return '✅ 전직 캐릭터 카드가 변환되었습니다.\n- 이전: ' + formatUserCard(before) + '\n- 결과: ' + formatUserCard(card);
}

function convertAdvancedCharacterCard(user, numberArg, can, type) {
    const card = getCharacterInventoryCard(user, numberArg);
    if (!card) return '❌ 존재하지 않는 카드 번호입니다.';
    if (card.type !== type) return '❌ ' + type + ' 카드만 ' + type + ' 캐릭터 변환석으로 변환할 수 있습니다.';
    if (Number(card.star || 0) >= advancedConvertStarLimit(type, can)) return '❌ 해당 등급 카드는 이 ' + type + ' 변환석을 사용할 수 없습니다.';
    const candidates = readJson(CHARACTER_CARDS_PATH, []).map((_, id) => id)
        .filter(id => id !== Number(card.id) && cardAwakening.getDefinition({ id, type }));
    if (!candidates.length) return '❌ 변환할 수 있는 다른 ' + type + ' 캐릭터가 없습니다.';
    const before = { ...card };
    card.id = candidates[randomInt(0, candidates.length - 1)];
    delete card.skin;
    user.pendingAction = null;
    return '✅ ' + type + ' 캐릭터 카드가 변환되었습니다.\n- 이전: ' + formatUserCard(before) + '\n- 결과: ' + formatUserCard(card);
}

function getBaseStat(card) {
    const table = readJsonCached(BASE_STAT_PATH, []);
    const star = Number(card && card.star || 0);
    const base = table[star] || table[0] || {};
    return Object.assign({ atk: 0, pnt: 0, def: 0, hp: 0, mp: 0, crit: 0, critMul: 1.4 }, base);
}

function getMaxExpForLevel(level) {
    const table = readJsonCached(EXP_TABLE_PATH, []);
    const value = table[Math.max(1, Number(level || 1)) - 1];
    return typeof value == 'number' ? value : 0;
}

const STAT_POINT_OPTIONS = {
    '공격력': { key: 'atk', plusKey: 'atk', flat: 2, plus: 0.01, label: '공격력', plusLabel: '공격력' },
    '체력': { key: 'hp', plusKey: 'hp', flat: 10, plus: 0.01, label: '체력', plusLabel: '최종 체력' },
    'MP': { key: 'mp', plusKey: 'mp', flat: 12, plus: 0.01, label: 'MP', plusLabel: '최종 MP' },
    'mp': { key: 'mp', plusKey: 'mp', flat: 12, plus: 0.01, label: 'MP', plusLabel: '최종 MP' },
    '방어력': { key: 'def', plusKey: 'def', flat: 3, plus: 0.01, label: '방어력', plusLabel: '최종 방어력' },
    '방어관통력': { key: 'pnt', plusKey: 'pnt', flat: 1, plus: 0.003, label: '방어 관통력', plusLabel: '방어력 관통' },
    '방어 관통력': { key: 'pnt', plusKey: 'pnt', flat: 1, plus: 0.003, label: '방어 관통력', plusLabel: '방어력 관통' }
};

const STAT_POINT_DISPLAY = [
    { name: '공격력', key: 'atk', plusKey: 'atk', flat: 2, plus: 1 },
    { name: '체력', key: 'hp', plusKey: 'hp', flat: 10, plus: 1 },
    { name: 'MP', key: 'mp', plusKey: 'mp', flat: 12, plus: 1 },
    { name: '방어력', key: 'def', plusKey: 'def', flat: 3, plus: 1 },
    { name: '방어 관통력', key: 'pnt', plusKey: 'pnt', flat: 1, plus: 0.3 }
];

function normalizeStatPointData(user) {
    if (!user.statPointStats || typeof user.statPointStats != 'object') user.statPointStats = {};
    ['atk', 'hp', 'mp', 'def', 'pnt'].forEach(key => {
        user.statPointStats[key] = Number(user.statPointStats[key] || 0);
    });
    user.statPoint = Number(user.statPoint || 0);
    user.statPointBuyCount = Math.max(0, Math.floor(Number(user.statPointBuyCount || 0)));
}

const STAT_POINT_BUY_MAX = 200;
const STAT_POINT_BUY_BASE_A = 500;
const STAT_POINT_BUY_BASE_B = 800;

function getStatPointBuyPrice(n) {
    const idx = Math.max(1, Math.floor(Number(n || 1)));
    if (idx == 1) return STAT_POINT_BUY_BASE_A;
    let a = STAT_POINT_BUY_BASE_A;
    let b = STAT_POINT_BUY_BASE_B;
    if (idx == 2) return b;
    for (let i = 3; i <= idx; i++) {
        const c = a + b;
        a = b;
        b = c;
    }
    if (idx < 21) return b;
    // 피보나치(약 1.618배/스텝)를 감쇠로 눌러 스텝당 증가율을 만든다.
    // idx 21~49: 1.618 * 0.75 = 약 1.21배/스텝
    // idx 50~  : 여기에 0.89를 더 곱해 약 1.08배/스텝 → 100개째 수백억, 200개째 수백조 유지
    let price = b * Math.pow(0.75, idx - 20);
    if (idx >= 50) price *= Math.pow(0.89, idx - 49);
    return Math.round(price);
}

function getStatPointBuyTotalPrice(currentCount, buyCount) {
    let total = 0;
    for (let i = 1; i <= buyCount; i++) total += getStatPointBuyPrice(currentCount + i);
    return total;
}

function buyStatPoint(user, countArg) {
    normalizeStatPointData(user);
    const count = typeof countArg == 'undefined' ? 1 : Number(countArg);
    if (!Number.isInteger(count) || count < 1) return '❌ 숫자는 1 이상의 정수여야 합니다.';
    const currentCount = Number(user.statPointBuyCount || 0);
    if (currentCount + count > STAT_POINT_BUY_MAX) return '❌ 스탯포인트는 최대 ' + comma(STAT_POINT_BUY_MAX) + '개까지만 구매할 수 있습니다.\n- 누적 구매 횟수: ' + comma(currentCount) + '회\n- 남은 구매 가능: ' + comma(STAT_POINT_BUY_MAX - currentCount) + '개';
    const totalPrice = getStatPointBuyTotalPrice(currentCount, count);
    if (Number(user.gold || 0) < totalPrice) {
        const nextPrice = getStatPointBuyPrice(currentCount + 1);
        return '❌ 골드가 부족합니다.\n- ' + comma(count) + '개 구매 필요 골드: 🪙 ' + comma(totalPrice) + '\n- 다음 1개 가격: 🪙 ' + comma(nextPrice) + ')';
    }
    user.gold = Number(user.gold || 0) - totalPrice;
    user.statPoint = Number(user.statPoint || 0) + count;
    user.statPointBuyCount = currentCount + count;
    const nextPriceLine = user.statPointBuyCount < STAT_POINT_BUY_MAX ? '\n- 다음 1개 가격: 🪙 ' + comma(getStatPointBuyPrice(user.statPointBuyCount + 1)) : '';
    return '✅ ' + comma(count) + ' 스탯포인트를 🪙 ' + comma(totalPrice) + ' 골드에 구매했습니다.\n- 누적 구매 횟수: ' + comma(user.statPointBuyCount) + '/' + comma(STAT_POINT_BUY_MAX) + '회' + nextPriceLine + '\n- 잔여 스탯포인트: ' + comma(user.statPoint);
}

// ===== 칭호 시스템 =====
let _titlesCache = null;
function getTitleDefs() {
    if (!_titlesCache) {
        try { _titlesCache = JSON.parse(fs.readFileSync(TITLES_PATH, 'utf8')).titles || []; }
        catch (_) { _titlesCache = []; }
    }
    return _titlesCache;
}

function getTitleById(id) { return getTitleDefs().find(t => t.id === id) || null; }

function getTitleProgress(user) {
    if (!user.titleProgress) user.titleProgress = {};
    return user.titleProgress;
}

function getUnlockedTitles(user) {
    if (!Array.isArray(user.titles)) user.titles = [];
    return user.titles;
}

function unlockTitle(user, id) {
    if (!Array.isArray(user.titles)) user.titles = [];
    if (user.titles.includes(id)) return false;
    user.titles.push(id);
    return true;
}

function checkAndUnlockTitles(user) {
    const prog = getTitleProgress(user);
    // 유저 상태에서 즉시 도출되는 진행도 동기화
    prog.playerLevel = Number(user.level || 1);
    const unlocked = [];
    for (const t of getTitleDefs()) {
        const c = t.condition;
        if (!c || !c.progressKey) continue;
        if (Number(prog[c.progressKey] || 0) >= Number(c.count || 0) && unlockTitle(user, t.id)) {
            unlocked.push(t.id);
        }
    }
    return unlocked;
}

// 현재 장착 중인 모든 장비(무기/갑옷/장신구/보조)의 강화 레벨 합산
function getEquippedWeaponEnhanceLevel(user) {
    const weapon = user.equipments && user.equipments.weapon;
    return weapon ? Number(weapon.level || 0) : 0;
}

// 강화 성공 시 도달 최고 강화 레벨 기록 (강화 달인/대가/신 칭호 조건)
function recordEnhanceSuccess(user, level) {
    const prog = getTitleProgress(user);
    if (Number(level || 0) > Number(prog.maxEnhanceLevel || 0)) prog.maxEnhanceLevel = Number(level || 0);
    checkAndUnlockTitles(user);
    recordQuestEvent(user, 'enhance', {});
}

// 카드 등급(star) 표시명 (0-index)
function cardStarLabel(star) {
    const s = Number(star || 0);
    if (s == 9) return '제타';
    if (s == 10) return '시그마';
    if (s == 11) return '오메가';
    return (s + 1) + '성';
}

function getEquippedTitleDef(user) {
    if (!user.equippedTitle) return null;
    return getTitleById(user.equippedTitle);
}

function getTitleStatsDef(user) {
    if (user.statTitle && Array.isArray(user.titles) && user.titles.includes(user.statTitle)) {
        const title = getTitleById(user.statTitle);
        if (title) return title;
    }
    return getEquippedTitleDef(user);
}

// 아바타와 동일하게 표시 칭호를 유지하면서 능력치 하나만 별도로 적용한다.
function equipTitle(user, id, statsOnly = false) {
    if (id) {
        if (!getTitleById(id)) return '존재하지 않는 칭호입니다.';
        if (!getUnlockedTitles(user).includes(id)) return '아직 획득하지 않은 칭호입니다.';
    }
    if (statsOnly) {
        if (!id || id === user.equippedTitle) delete user.statTitle;
        else user.statTitle = id;
    } else {
        user.equippedTitle = id || null;
        if (id && user.statTitle === id) delete user.statTitle;
    }
    return null;
}

function getTitleImageUrl(titleName) {
    return '/rpg-ui-title?file=' + encodeURIComponent(titleName + '.png');
}

// 칭호 스탯을 장비와 동일한 라벨·포맷으로 표시 (stat: formatStatValue, plusStat: formatPlusStatValue)
function formatTitleStatLines(title) {
    if (!title) return '';
    const lines = [];
    Object.keys(EQUIP_STAT_LABELS).forEach(key => {
        if (title.stat && typeof title.stat[key] != 'undefined') lines.push('- ' + EQUIP_STAT_LABELS[key] + ' ' + formatStatValue(key, title.stat[key]));
    });
    Object.keys(EQUIP_PLUSSTAT_LABELS).forEach(key => {
        if (title.plusStat && typeof title.plusStat[key] != 'undefined') lines.push('- ' + EQUIP_PLUSSTAT_LABELS[key] + ' ' + formatPlusStatValue(key, title.plusStat[key]));
    });
    const se = title.specialEffect;
    if (se) {
        if (se.type == 'atkPerEnhanceLevel') lines.push('- 장착 무기 강화 1강 당 공격력 +' + comma(Number(se.value || 0)));
        else if (se.type == 'worldBossAtkPct') lines.push('- 월드보스 토벌 중 공격력 +' + (Math.round(Number(se.value || 0) * 1000) / 10) + '%');
        else if (se.type == 'worldBossAvoid') lines.push('- 월드보스 토벌 중 회피 확률 +' + (Math.round(Number(se.value || 0) * 1000) / 10) + '%');
        else if (se.type == 'atkPctIfCardStar') lines.push('- ' + cardStarLabel(se.minStar) + ' 이상 캐릭터 카드 장착 시 공격력 +' + (Math.round(Number(se.value || 0) * 1000) / 10) + '%');
    }
    return lines.join('\n');
}

function formatTitleList(user) {
    const defs = getTitleDefs();
    const owned = getUnlockedTitles(user);
    const equipped = user.equippedTitle || null;
    const equippedDef = equipped ? getTitleById(equipped) : null;
    const lines = ['[ ' + user.name + '님의 칭호 ]'];
    lines.push('보유 ' + owned.length + ' / 전체 ' + defs.length);
    lines.push('✅ 장착 중: ' + (equippedDef ? equippedDef.name : '없음'), VIEWMORE);
    if (user.statTitle) lines.push('능력치 적용: ' + (getTitleStatsDef(user)?.name || '없음'));
    const ownedDefs = defs.filter(t => owned.includes(t.id));
    const lockedDefs = defs.filter(t => !owned.includes(t.id));
    if (ownedDefs.length) {
        lines.push('', '《 보유 칭호 》');
        ownedDefs.forEach(t => lines.push((t.id === equipped ? '▶ ' : '- ') + t.name));
    }
    if (lockedDefs.length) {
        lines.push('', '《 미보유 칭호 》');
        lockedDefs.forEach(t => lines.push('🔒 ' + t.name + '\n- 획득 방법: ' + (t.description || '')));
    }
    return lines.join('\n');
}

function equipTitleByName(user, name) {
    const trimmed = String(name || '').trim();
    if (!trimmed || trimmed === '해제' || trimmed === '없음') {
        equipTitle(user, null);
        return '✅ 칭호를 해제했습니다.';
    }
    const title = getTitleDefs().find(t => t.name === trimmed);
    if (!title) return '❌ 존재하지 않는 칭호입니다.';
    if (!getUnlockedTitles(user).includes(title.id)) return '❌ 아직 획득하지 않은 칭호입니다.';
    equipTitle(user, title.id);
    return '✅ 칭호 「' + title.name + '」을(를) 장착했습니다.';
}

const attackStats = require('./attack_stats');

function calculateUserStats(user, _out, preview) {
    if (paradisePower.context(user)) return attackStats.applyAllElements({ ...paradisePower.context(user).stats });
    const resources = paradise.getResources(user);
    const stats = getBaseStat(user.main_card);
    // Balance previews supply immutable, request-local definitions on a detached character.
    if (preview?.base) addStats(stats, preview.base);
    const lookupEquipment = preview?.getEquipment || getEquipmentData;
    if (user.main_card && ['전직', '각성', '광폭'].includes(user.main_card.type)) {
        ['atk', 'def', 'hp', 'mp', 'pnt'].forEach(k => { if (stats[k]) stats[k] = Math.round(stats[k] * (user.main_card.type === '광폭' ? 1.04 : 1.02)); });
    }
    if (berserk.definition(user.main_card)) {
        const { id, star, type = '일반', berserkSpecter } = user.main_card;
        stats.berserkCard = { id, star, type };
        if (berserkSpecter) stats.berserkCard.berserkSpecter = berserkSpecter;
    }
    const plusStats = {};
    const awakeningSpecter = getCardAwakeningSpecter(user.main_card);
    if (awakeningSpecter) {
        addStats(stats, awakeningSpecter.stat || {});
        addStats(plusStats, awakeningSpecter.plusStat || {});
    }
    normalizeStatPointData(user);
    Object.keys(user.statPointStats).forEach(key => {
        const count = Number(user.statPointStats[key] || 0);
        if (key == 'atk') {
            stats.atk = Number(stats.atk || 0) + count * 2;
            plusStats.atk = Number(plusStats.atk || 0) + count * 0.01;
        }
        if (key == 'hp') {
            stats.hp = Number(stats.hp || 0) + count * 10;
            plusStats.hp = Number(plusStats.hp || 0) + count * 0.01;
        }
        if (key == 'mp') {
            stats.mp = Number(stats.mp || 0) + count * 12;
            plusStats.mp = Number(plusStats.mp || 0) + count * 0.01;
        }
        if (key == 'def') {
            stats.def = Number(stats.def || 0) + count * 3;
            plusStats.def = Number(plusStats.def || 0) + count * 0.01;
        }
        if (key == 'pnt') {
            stats.pnt = Number(stats.pnt || 0) + count;
            plusStats.pnt = Number(plusStats.pnt || 0) + count * 0.003;
        }
    });
    EQUIPMENT_SINGLE_SLOTS.filter(type => type != 'support').map(type => [type, user.equipments && user.equipments[type]]).forEach(entry => {
        const data = entry[1] && lookupEquipment(entry[0], entry[1].id);
        if (data && isEquipmentEffectActive(user, data)) {
            addStats(stats, getEquipmentStatsAtLevel(data, entry[1].level));
            addStats(plusStats, getEquipmentPlusStatsAtLevel(data, entry[1].level));
            addPotentialStats(stats, plusStats, entry[1].potential);
            addSoulStats(stats, plusStats, entry[1].soul);
            addOrbStats(stats, plusStats, entry[1].orb);
        }
    });
    const accessories = user.equipments && user.equipments.accessory || {};
    Object.keys(accessories).forEach(key => {
        const equip = accessories[key];
        const data = equip && lookupEquipment('accessory', equip.id);
        if (data && isEquipmentEffectActive(user, data)) {
            addStats(stats, getEquipmentStatsAtLevel(data, equip.level));
            addStats(plusStats, getEquipmentPlusStatsAtLevel(data, equip.level));
            addPotentialStats(stats, plusStats, equip.potential);
            addOrbStats(stats, plusStats, equip.orb);
        }
    });
    getEquippedPets(user).forEach(pet => {
        if (!isPetEffectActive(pet)) return;
        const data = getPetData(pet.id);
        if (!data) return;
        addStats(stats, getEquipmentStatsAtLevel(data, pet.level));
        addStats(plusStats, getEquipmentPlusStatsAtLevel(data, pet.level));
    });
    getActivePetSetEffects(user).forEach(set => {
        set.applied.forEach(a => {
            addStats(stats, a.effect.stat || {});
            addStats(plusStats, a.effect.plusStat || {});
        });
    });
    const support = user.equipments && user.equipments.support;
    if (support && typeof support.id != 'undefined') {
        const data = lookupEquipment('support', support.id);
        if (data && isEquipmentEffectActive(user, data)) {
            const level = Number(support.level || 0);
            addStats(stats, getEquipmentStatsAtLevel(data, level));
            addStats(plusStats, getEquipmentPlusStatsAtLevel(data, level));
            const resolved = resolveRolledStats(data, level, support.rolled);
            addStats(stats, resolved.stat);
            addStats(plusStats, resolved.plusStat);
            addPotentialStats(stats, plusStats, support.potential);
            addOrbStats(stats, plusStats, support.orb);
            const dyn = getEquipmentDynamicBonusAtLevel(data, level);
            const star = String(Number(user.main_card && user.main_card.star || 0));
            if (dyn[star]) {
                addStats(stats, dyn[star].stat || {});
                addStats(plusStats, dyn[star].plusStat || {});
            }
        }
    }
    applyTranscendEquipmentStats(user, stats, plusStats);
    const equippedPassiveIds = getEquippedPassiveIds(user);
    if (equippedPassiveIds.has(0)) stats.trueDamageChance = Math.max(Number(stats.trueDamageChance || 0), (preview?.destiny ?? DESTINY_AION_TRUE_DAMAGE_CHANCE));
    if (equippedPassiveIds.has(1)) stats.hasAbyssDoom = true;
    if (equippedPassiveIds.has(2)) stats.hasCelestia = true;
    if (equippedPassiveIds.has(armorExpansion.PASSIVE_IDS.clairvoyance)) stats.hasClairvoyance = true;
    if (equippedPassiveIds.has(armorExpansion.PASSIVE_IDS.hellfire)) stats.hasHellfireRage = true;
    if (equippedPassiveIds.has(armorExpansion.PASSIVE_IDS.stormWalker)) stats.hasStormWalker = true;
    const fashion = preview?.fashion || getCardStatFashion(user.main_card);
    if (fashion && (fashion.uniqueSeries !== 1 || hasAvatar(user, fashion.name)) && Number(user.main_card && user.main_card.star || 0) >= Number(fashion.requireStar || 0)) {
        addStats(stats, fashion.option && fashion.option.stat || {});
        addStats(plusStats, fashion.option && fashion.option.plusStat || {});
        if (fashion.uniqueSeries === 1) {
            const card = user.main_card;
            const avatar = findUserAvatar(user, fashion.name, card.statSkin ? card.statAvatarId : card.avatarId);
            if (avatar) addStats(stats, preview?.uniqueStats || require('./unique_avatar').option(avatar.option).stats);
        }
    }
    // 칭호 스탯 (장비와 동일하게 stat/plusStat 누적 → 아래 마무리 연산에서 처리)
    const titleDef = getTitleStatsDef(user);
    if (titleDef) {
        addStats(stats, titleDef.stat || {});
        addStats(plusStats, titleDef.plusStat || {});
    }
    attackStats.applyAllElements(stats);
    applyPotentialDerivedStats(stats, user);
    if (Number(stats.blackEchoArmorDarkAtkRate || 0) > 0) {
        stats.darkAtk = Number(stats.darkAtk || 0) + Number(stats.darkRes || 0) * Number(stats.blackEchoArmorDarkAtkRate);
        delete stats.blackEchoArmorDarkAtkRate;
    }
    // 칭호: 강화 1강 당 공격력 — 기본 공격력에 가산하여 공격력% 증폭을 함께 받도록 % 연산 이전에 적용
    if (titleDef && titleDef.specialEffect && titleDef.specialEffect.type == 'atkPerEnhanceLevel') {
        stats.atk = Number(stats.atk || 0) + Number(titleDef.specialEffect.value || 0) * getEquippedWeaponEnhanceLevel(user);
    }
    // 기존 운영 데이터의 finalAtk는 읽을 때만 공격력%로 합친다.
    plusStats.atk = Number(plusStats.atk || 0) + Number(plusStats.finalAtk || 0);
    delete plusStats.finalAtk;
    ['def', 'hp', 'mp'].forEach(key => {
        if (Number(plusStats[key] || 0) != 0) stats[key] = Math.round(Number(stats[key] || 0) * (1 + Number(plusStats[key] || 0)));
    });
    stats.pntPercent = Number(stats.pntPercent || 0) + Number(plusStats.pnt || 0);
    ['gold', 'potion', 'afterBasic', 'avd', 'afterSkill', '000', 'exp', 'eliteDmg', 'mpReduce', 'itemDropChance', 'recoveryEfficiency', 'crit', 'critMul', 'critDef', 'cmb', 'maxCmb', 'skillCooldown', 'skillTrueDmg', 'takenDamage', 'damageBonus', 'finalDamage', 'extraDamage', 'bossDmg', 'summonDuration', 'cooldown', 'dotDamage', 'waldolandDmg', 'butagamePartyQuestDmg', 'ultimateDamage', 'elementalExtraDamage', 'burnDamage', 'lightFinalDamage', 'nonElementDamage'].forEach(key => {
        stats[key] = Number(stats[key] || 0) + Number(plusStats[key] || 0);
    });
    const slotEffects = preview?.slots ?? calculateCardSlotEffects(user, preview);
    stats.hp = Number(stats.hp || 0) + Number(slotEffects.linkedHp || 0);
    stats.crit = Number(stats.crit || 0) + slotEffects.crit;
    stats.critMul = Number(stats.critMul || 0) + slotEffects.critMul;
    // 스탯 파이프라인으로 흡수되는 슬롯 효과 (솔로/파티/PVP 공통 반영)
    stats.cooldown = Number(stats.cooldown || 0) + Number(slotEffects.skillCoolReduction || 0);
    stats.shieldEfficiency = Number(stats.shieldEfficiency || 0) + Number(slotEffects.shieldEfficiency || 0);
    stats.attackBuffEfficiency = Number(stats.attackBuffEfficiency || 0) + Number(slotEffects.attackBuffEfficiency || 0);
    stats.finalDamage = Number(stats.finalDamage || 0) + Number(slotEffects.finalDamage || 0);
    stats.takenDamage = Number(stats.takenDamage || 0) + Number(slotEffects.takenDamageIncrease || 0);
    stats.ultimateDamage = Number(stats.ultimateDamage || 0) + Number(slotEffects.ultimateDamage || 0);
    stats.lightAtk = Number(stats.lightAtk || 0) + Number(slotEffects.lightAtk || 0);
    stats.waterAtk = Number(stats.waterAtk || 0) + Number(slotEffects.waterAtk || 0);
    stats.darkAtk = Number(stats.darkAtk || 0) + Number(slotEffects.darkAtk || 0);
    ['cmb', 'recoveryEfficiency', 'bossDmg', 'criticalFinalDamage', 'nonCriticalFinalDamage', 'pnt', 'summonDuration', 'dotDamage'].forEach(key => {
        stats[key] = Number(stats[key] || 0) + Number(slotEffects[key] || 0);
    });
    stats.def = Math.round(Number(stats.def || 0) * (1 + Number(slotEffects.defBonus || 0)));
    if (Number(slotEffects.maxHpBonus || 0) != 0) stats.hp = Math.round(Number(stats.hp || 0) * (1 + Number(slotEffects.maxHpBonus || 0)));
    if (Number(slotEffects.maxMpBonus || 0) != 0) stats.mp = Math.round(Number(stats.mp || 0) * (1 + Number(slotEffects.maxMpBonus || 0)));
    for (const key of ['maxCmb', 'summonAttack', 'alternateDamage', 'mentalCostReduction']) stats[key] = Number(stats[key] || 0) + Number(slotEffects[key] || 0);
    stats.mental = Number(stats.mental || 0) + Number(slotEffects.mentalMax || 0);
    if (stats.forceZeroCrit) stats.crit = 0;
    // 칭호 특수 효과도 동일한 공격력%에 합산한다.
    if (titleDef && titleDef.specialEffect) {
        const se = titleDef.specialEffect;
        if (user.field && user.field.worldBoss && !user.field.skillSelecting) {
            if (se.type == 'worldBossAtkPct') plusStats.atk += Number(se.value || 0);
            else if (se.type == 'worldBossAvoid') stats.avd = Number(stats.avd || 0) + Number(se.value || 0);
        }
        if (se.type == 'atkPctIfCardStar') {
            const star = Number(user.main_card && user.main_card.star || 0);
            if (star >= Number(se.minStar || 0)) plusStats.atk += Number(se.value || 0);
        }
    }
    const rukimActive = isBlessingActive(user, 'rukim');
    if (rukimActive) {
        stats.itemDropChance = Number(stats.itemDropChance || 0) + 0.10;
        stats.exp = Number(stats.exp || 0) + 0.10;
        stats.gold = Number(stats.gold || 0) + 0.10;
        stats.bossDmg = Number(stats.bossDmg || 0) + 0.05;
        stats.hp = Number(stats.hp || 0) + 1000;
        stats.mp = Number(stats.mp || 0) + 200;
    }
    if (user.field && user.field.training) {
        const overrides = user.field.training.overrides || {};
        Object.assign(stats, overrides);
        if (overrides.atk != null) plusStats.atk = 0;
    }
    // 건력 봉인: 상태 동안 최대 HP의 일부 삭제 (회복 상한 포함 모든 최대 HP 소비처에 적용)
    const gunryeokSeal = user.field && user.field.gunryeok;
    if (gunryeokSeal && Date.now() < Number(gunryeokSeal.expired_at || 0)) {
        stats.hp = Math.max(1, Math.round(Number(stats.hp || 0) * (1 - Number(gunryeokSeal.sealRate || 0))));
    }
    const artifactEquip = user.equipments && user.equipments.artifact;
    const artifactData = artifactEquip && lookupEquipment('artifact', artifactEquip.id);
    const artifactValues = artifactData ? artifacts.evaluate(artifactEquip, artifactData.rarity, { ...user, card_slot: preview?.slotCards ?? getCharacterSlotCards(user) }, stats, lookupEquipment).values : {};
    for (const [key, value] of Object.entries(artifactValues)) {
        if (['hp', 'mp', 'pnt'].includes(key)) stats[key] = Math.round(Number(stats[key] || 0) * (1 + value));
        else if (key === 'atk') plusStats.atk += value;
        else stats[key] = Number(stats[key] || 0) + value;
    }
    if (!rukimActive && getBlessingExpiresAt(user, 'rukim') > 0) {
        if (typeof resources.hp != 'undefined') resources.hp = Math.min(Number(resources.hp || 0), Number(stats.hp || 0));
        if (typeof resources.mp != 'undefined') resources.mp = Math.min(Number(resources.mp || 0), Number(stats.mp || 0));
    }
    stats.awakening = cardAwakening.getPassive(user.main_card);
    if (stats.awakening) {
        const passive = stats.awakening;
        if (passive.effect === 'hpAttack') stats.atk += Number(stats.hp || 0) / 10000 * passive.value;
        if (passive.effect === 'mpAttack') stats.atk += Number(stats.mp || 0) / 1000 * passive.value;
        if (passive.effect === 'riskAttack') stats.takenDamage = Number(stats.takenDamage || 0) + passive.value;
        if (passive.effect === 'headsUpDamage') stats.afterBasic = Number(stats.afterBasic || 0) + .20;
    }
    let awakeningReduction = Number(slotEffects.hpDamageReduction || 0) - Number(stats.takenDamage || 0);
    if (stats.awakening && stats.awakening.effect === 'reductionAttack') {
        awakeningReduction += getActiveFieldDamageReduction(user) + 1 - getActiveFieldDamageMultiplier(user) + Number(user.field && user.field.passiveDamageReduction || 0);
        const hpRatio = Number(resources.hp ?? stats.hp) / Math.max(1, Number(stats.hp || 1));
        if (hpRatio <= .50) awakeningReduction += Number(stats.bloodFlowReduction || 0) * (hpRatio <= .30 ? 2 : 1);
        const target = user.field && (user.field.worldBoss ? getWorldBossState(user.field.name) : user.field.elite);
        const targetDef = user.field && user.field.worldBoss ? findWorldBossByName(user.field.name) : user.field && findDungeonByName(user.field.name);
        const maxTargetHp = user.field && user.field.worldBoss ? Number(targetDef && targetDef.hp || 0) : Number(targetDef && targetDef.elite && getCombatStats(targetDef.elite).hp || 0);
        const armor = target && maxTargetHp > 0 && Number(target.hp || 0) / maxTargetHp <= .50 ? getEquippedNamed(user, '최후통첩 아머') : null;
        if (armor) awakeningReduction += .10 + .04 * Math.max(0, getTranscendStage(armor.ref.equip, armor.data) - 1);
        const counter = getFieldBuffs(user).counterReady;
        if (counter && Date.now() < Number(counter.expired_at || 0)) awakeningReduction += Number(counter.reduceRate || 0);
        awakeningReduction += Number(getFieldBuffs(user).nextDamageReduction && getFieldBuffs(user).nextDamageReduction.value || 0);
    }
    stats.awakeningAttackBonus = cardAwakening.getAttackBonus(stats.awakening, awakeningReduction, Number(user.field && user.field.nmmStacks || 0));
    plusStats.atk += stats.awakeningAttackBonus + Number(slotEffects.finalAttackBonus || 0);
    if (user.battleCryPotion && Date.now() < user.battleCryPotion.expired_at) plusStats.atk += Number(user.battleCryPotion.amount || 0);
    stats.baseAtk = Number(stats.atk || 0);
    stats.plusStats = plusStats;
    stats.atk = Math.max(0, Math.round(stats.baseAtk * (1 + plusStats.atk)));
    const hackedCard = paradise.active(user) && user.paradise.mode !== 'hell' && user.paradise.phase === 'combat' ? user.paradise.battle?.hackCard : null;
    stats.ilion = Number(user.main_card?.id) === ilionCards.CARD_ID || hackedCard?.id === ilionCards.CARD_ID;
    stats.ilionStar = Number(user.main_card?.star || 0);
    ilionCards.applyStats(stats, user.field, slotEffects, Date.now());
    const combatEquipment = getTranscendEquipmentSnapshot(user);
    randoCharacters.configureStats(stats, user.main_card, combatEquipment);
    if (Number(user.main_card?.id) === ehyu.CARD_ID) ehyu.configure(stats, Object.fromEntries(combatEquipment.entries.map(e => [e.name, e.stage])), slotEffects);
    if (hackedCard?.id === randoCharacters.WONYODDI_ID) {
        stats.wonyoddi = true;
        stats.randoEquipment ||= Object.fromEntries(getTranscendEquipmentSnapshot(user).entries.map(entry => [entry.name, entry.stage]));
    }
    stats.wonyoddiShieldChance = Number(stats.wonyoddiShieldChance || 0) + Number(plusStats.wonyoddiShieldChance || 0);
    if (!_out?.skipRandoRuntime) randoCharacters.tickMental(stats, user.field, slotEffects, Date.now());
    if (stats.equipment181 && user.field && !_out?.skipRandoRuntime) {
        const state = getEquipmentCombatState(user);
        stats.block181Recovery = isBlackCurtainHealingBlocked(user) || state.ignoreHealingUntil > Date.now();
        getFieldShield(user);
        gear181.shieldCycle(stats, state, user.field, user.field.enteredAt, Date.now(), stats.hp);
        gear181.liveStats(stats, state, getFieldShield(user)?.amount, Date.now());
    }
    const randoShield = !_out?.skipRandoRuntime && getFieldShield(user);
    if (!_out?.skipRandoRuntime) berserk.liveStats(stats, user.field, Date.now());
    if (!_out?.skipRandoRuntime) randoCharacters.applyStats(stats, user.field, slotEffects, randoShield && randoShield.expired_at > Date.now() ? randoShield.amount : 0, Date.now());
    paradise.applyStats(user, stats);
    const blackWhite = findEquipWithPassiveId(user, transcendEquipment.uniquePassiveIds['흑백']);
    if (blackWhite) {
        stats.blackWhitePower = 100 * paradise.equipmentMultiplier(user, blackWhite.name);
        applyBlackWhite(stats, user.field?.enteredAt);
    }
    if (findEquipWithPassiveId(user, cocktail.passiveId)) {
        stats.cocktailEquipped = true;
        stats.cocktailUntil = Number(user.cocktail?.until || 0);
        cocktail.applyStats(stats, stats.cocktailUntil);
    }
    if (_out && typeof _out == 'object') _out.plusStats = stats.plusStats;
    if (stats.ehyu) {
        stats.mp = 0;
        if (!_out?.skipRandoRuntime) ehyu.applySword(stats, user.field, Date.now());
    }
    require('./slot_runtime').applyMissingHp(stats, slotEffects, resources.hp, stats.hp);
    return transcendEquipment.capPrisonKeyCritical(armorExpansion.applyConditionalStats(stats));
}

const CP_WEIGHTS = {
    OFFENSE_SCALE: 10,
    DEFENSE_SCALE: 25,
    AFTER_SKILL_RATIO: 0.6,
    DAMAGE_BONUS_RATIO: 0.7,
    ELITE_DMG_RATIO: 0.3,
    BOSS_DMG_RATIO: 0.3,
    FINAL_DAMAGE_RATIO: 0.9,
    EXTRA_DAMAGE_RATIO: 0.9,
    PEN_DIVISOR: 280,
    DEF_REDUCTION_RATIO: 0.5,
    TRIPLE_ZERO_RATIO: 0.15,
    SKILL_TRUE_DMG_RATIO: 0.2,
    TRUE_DAMAGE_RATIO: 0.125,
    AVOID_CAP: 0.8,
    MITIGATE_CAP: 0.8,
    TAKEN_DAMAGE_CAP: 0.8,
    RECOVERY_RATIO: 0.5,
    RECOVERY_EFFICIENCY_RATIO: 0.25,
    MP_DIVISOR: 8,
    COOLDOWN_DIVISOR: 8000,
    ECON_SCALE: 30,
    POTION_SCALE: 25,
    PLUS_GOLD_DIVISOR: 1000,
    DROP_SCALE: 80,
    ELEMENT_COVERAGE: 0.25,
    ELEMENT_RESIST_CAP: 0.8,
    ATTACK_BUFF_REFERENCE: 0.2,
    SHIELD_EHP_RATIO: 0.25,
    ULTIMATE_ACTION_RATIO: 0.15,
    ELEMENTAL_ACTION_RATIO: 0.5,
    LIGHT_ACTION_RATIO: 0.25,
    NON_ELEMENT_ACTION_RATIO: 0.25,
    DOT_ACTION_RATIO: 0.2,
    SUMMON_ACTION_RATIO: 0.25,
    SKILL_FREQUENCY_RATIO: 0.3,
    CONTEXT_ACTION_RATIO: 0.16,
    PARTY_SUPPORT_RATIO: 0.35,
    MANA_AMPLIFIER_UPTIME: 0.8,
    ULTIMATE_REFERENCE_COOLDOWN: 60000,
    BURN_REFERENCE_DURATION: 8,
    EQUIPMENT_TIMING_RATIO: 0.005
};

function getAdvancedEquipmentCombatPowerModifiers(user, stats) {
    const result = { offense: 0, defense: 0, utility: 0 };
    const setCounts = {};
    getEquippedEquipmentData(user).forEach(({ ref, data }) => {
        if ((data.rarity != '초월' && data.rarity != '신화') || !isEquipmentEffectActive(user, data)) return;
        const stage = getTranscendStage(ref.equip, data);
        const effect = transcendEquipment.resolveConditionalCombatPowerEffect(data.name, stage, stats);
        result.offense += Number(effect.offense || 0);
        result.defense += Number(effect.defense || 0);
        result.utility += Number(effect.utility || 0);
        if (data.name == '감옥열쇠' && Number(stats && stats.prisonKeyOverflow || 0) > 0) {
            const overflowSkillDamage = Number(stats.prisonKeyOverflow) * (2 + .5 * Math.max(0, stage - 1));
            result.offense += overflowSkillDamage * CP_WEIGHTS.AFTER_SKILL_RATIO;
        }
        if (data.set) setCounts[data.set] = Number(setCounts[data.set] || 0) + 1;
    });
    Object.keys(setCounts).forEach(set => {
        const effect = transcendEquipment.conditionalSetCombatPowerEffects[set];
        if (!effect || setCounts[set] < Number(effect.count || 0)) return;
        result.offense += Number(effect.offense || 0);
        result.defense += Number(effect.defense || 0);
        result.utility += Number(effect.utility || 0);
    });
    return result;
}

function calculateCombatPower(user, knownStats, knownSlots, preview) {
    const stats = knownStats ? { ...knownStats } : calculateUserStats(user);
    const slot = knownSlots || calculateCardSlotEffects(user);
    if (findEquipWithPassiveId(user, 4)) {
        const passive = getEquipmentPassives()[4];
        if (passive) stats.finalDamage = (Number(stats.finalDamage || 0) + Number(passive.format && passive.format[1] && passive.format[1].base || 0.05));
    }
    const base = computeCombatPowerFromStats(stats, slot, getAdvancedEquipmentCombatPowerModifiers(user, stats), preview);
    return paradisePower.apply(user, stats, slot, base);
}

function calculateTownCombatPower(user) {
    // A copy prevents ranking reads from advancing battle timers or changing the character's HP.
    const town = structuredClone({ ...user, field: null, paradise: null, pvp: null, battleCryPotion: null, cocktail: null,
        hp: undefined, mp: undefined });
    return calculateCombatPower(town);
}

function getTotalDefenseReductionRate(stats, slotEffects) {
    return Math.max(0, Math.min(1, Number(stats && stats.pntPercent || 0) + Number(slotEffects && slotEffects.defReduction || 0)));
}

function computeCombatPowerFromStats(stats, slot, equipmentModifiers, preview) {
    stats = stats || {};
    slot = slot || {};
    equipmentModifiers = equipmentModifiers || {};
    const W = CP_WEIGHTS;

    const atk = Math.max(0, Number(stats.atk || 0));
    const def = Math.max(0, Number(stats.def || 0));
    const hp = Math.max(0, Number(stats.hp || 0));
    const mp = Math.max(0, Number(stats.mp || 0));
    const resource = stats.kino ? Math.max(0, Number(stats.mental || 0)) : mp;
    const crit = Math.max(0, Number(stats.crit || 0));
    const critMul = Math.max(1, Number(stats.critMul || 1.4));
    const critDef = Math.max(0, Math.min(1, Number(stats.critDef || 0)));
    const cmb = Math.max(0, Math.min(1, Number(stats.cmb || 0)));
    const maxCmb = 2 + Math.max(0, Math.floor(Number(stats.maxCmb || 0)));
    const pnt = Math.max(0, Number(stats.pnt || 0));
    const pntPercent = getTotalDefenseReductionRate(stats, slot);

    const mAttack = (1 + Number(stats.afterBasic || 0) + Number(slot.basicDamageBonus || 0)) * (1 + (Number(stats.afterSkill || 0) + Number(slot.skillDamageBonus || 0)) * W.AFTER_SKILL_RATIO);
    const mContext = 1 + (Number(stats.damageBonus || 0) + Number(slot.damageBonus || 0)) * W.DAMAGE_BONUS_RATIO + Number(stats.eliteDmg || 0) * W.ELITE_DMG_RATIO + Number(stats.bossDmg || 0) * W.BOSS_DMG_RATIO + Number(stats.finalDamage || 0) * W.FINAL_DAMAGE_RATIO + Number(stats.extraDamage || 0) * W.EXTRA_DAMAGE_RATIO;
    const critChance = Math.min(1, crit);
    const regularCritMultiplier = 1 + critChance * (critMul - 1);
    const comboCritMul = Number(stats.comboCritMul || 0);
    const comboDamageMultiplier = Math.max(0.2, 1 + Number(stats.comboDamage || 0));
    let mHits = regularCritMultiplier;
    for (let i = 1; i < maxCmb; i++) {
        const reachesHit = Math.pow(cmb, i);
        const isLastHit = i == maxCmb - 1;
        const hitCritMultiplier = isLastHit && stats.comboLastCrit
            ? Math.max(1, critMul + comboCritMul + Number(stats.comboLastCritMul || 0))
            : 1 + critChance * Math.max(0, critMul + comboCritMul - 1);
        mHits += reachesHit * hitCritMultiplier * comboDamageMultiplier;
    }
    const mPen = 1 + (pnt + Math.max(0, Number(stats.atkDefReduce || 0))) / W.PEN_DIVISOR + pntPercent * W.DEF_REDUCTION_RATIO;
    const abyssChance = preview?.abyssChance ?? 0.3;
    const abyssDoomBonus = stats.hasAbyssDoom ? Math.min(1, crit) * abyssChance / (1 - Math.min(0.9, Math.min(1, crit) * abyssChance)) : 0;
    const celestiaBonus = stats.hasCelestia ? 0.03 : 0;
    const lightProcBonus = critChance * Number(stats.critLightBonus || 0) + (1 - critChance) * Number(stats.nonCritLightBonus || 0);
    const mExtra = 1 + Math.min(1, Number(stats['000'] || 0)) * W.TRIPLE_ZERO_RATIO
                     + Number(stats.skillTrueDmg || 0) / Math.max(atk, 1) * W.SKILL_TRUE_DMG_RATIO
                     + Math.min(1, Number(stats.trueDamageChance || 0)) * W.TRUE_DAMAGE_RATIO
                     + lightProcBonus + abyssDoomBonus + celestiaBonus;
    const elementAttack = Number(stats.allElementAtk || 0) + ['fireAtk', 'waterAtk', 'lightAtk', 'darkAtk']
        .reduce((sum, key) => sum + Number(stats[key] || 0) * W.ELEMENT_COVERAGE, 0);
    const mElement = Math.max(0.2, 1 + elementAttack * ELEMENT_DAMAGE_PER_POINT);
    const cooldownRate = getSkillCooldownRate(stats);
    const flatCooldownPower = Math.max(-0.8, Math.min(0.8, -Number(stats.skillCooldown || 0) / W.COOLDOWN_DIVISOR));
    const normalRate = getSkillCooldownRate(stats, true);
    const frequency = (1 - W.ULTIMATE_ACTION_RATIO) / normalRate + W.ULTIMATE_ACTION_RATIO / cooldownRate;
    const skillFrequencyPower = (frequency - 1 + flatCooldownPower) * W.SKILL_FREQUENCY_RATIO;
    const specialDamage = attackStats.ratio(stats, Number(stats.attackBuffEfficiency || 0) * W.ATTACK_BUFF_REFERENCE
        + Number(stats.manaAmplifierFinalAtk || 0) * W.MANA_AMPLIFIER_UPTIME) - 1
        + Number(stats.ultimateDamage || 0) * W.ULTIMATE_ACTION_RATIO
        + Number(stats.elementalExtraDamage || 0) * W.ELEMENTAL_ACTION_RATIO
        + Number(stats.lightFinalDamage || 0) * W.LIGHT_ACTION_RATIO
        + Number(stats.nonElementDamage || 0) * W.NON_ELEMENT_ACTION_RATIO
        + (Number(stats.dotDamage || 0) + Number(stats.burnDamage || 0)) * W.DOT_ACTION_RATIO
        + Number(stats.summonDuration || 0) * W.SUMMON_ACTION_RATIO
        + skillFrequencyPower
        + (Number(stats.waldolandDmg || 0) + Number(stats.butagamePartyQuestDmg || 0)) * W.CONTEXT_ACTION_RATIO
        + Number(stats.partyAllElementAtk || 0) * ELEMENT_DAMAGE_PER_POINT * W.PARTY_SUPPORT_RATIO
        + Math.max(0, Number(stats.ultimateCooldownFlat || 0)) / W.ULTIMATE_REFERENCE_COOLDOWN * W.ULTIMATE_ACTION_RATIO
        + Math.max(0, Number(stats.burnDurationFlat || 0)) / W.BURN_REFERENCE_DURATION * W.DOT_ACTION_RATIO;
    const mSpecialDamage = Math.max(0.2, 1 + specialDamage);
    const mEquipmentOffense = Math.max(0.2, 1 + Number(equipmentModifiers.offense || 0));
    const offense = atk * mAttack * mContext * mHits * mPen * mExtra * mElement * mSpecialDamage * mEquipmentOffense * W.OFFENSE_SCALE;

    const ehp = hp * (1 + def / 100);
    const mAvoid = 1 / (1 - Math.min(W.AVOID_CAP, Math.max(0, Number(stats.avd || 0))));
    const mMitigate = 1 / (1 - Math.min(W.MITIGATE_CAP, Math.max(0, Number(slot.hpDamageReduction || 0))));
    const mTakenDamage = 1 / Math.max(1 - W.TAKEN_DAMAGE_CAP, 1 + Number(stats.takenDamage || 0));
    const mRecover = 1 + (Number(slot.killRecoveryChance || 0) + Number(stats.recoveryEfficiency || 0) * W.RECOVERY_EFFICIENCY_RATIO + (Number(stats.attackHpRecovery || 0) / Math.max(hp, 1) + Number(stats.attackMpRecovery || 0) / Math.max(mp, 1)) * 0.1) * W.RECOVERY_RATIO;
    const mCritDef = 1 / (1 - Math.min(W.MITIGATE_CAP, critDef));
    const elementResist = Number(stats.allElementRes || 0) + ['fireRes', 'waterRes', 'lightRes', 'darkRes']
        .reduce((sum, key) => sum + Number(stats[key] || 0) * W.ELEMENT_COVERAGE, 0);
    const elementResistRate = Math.max(-W.ELEMENT_RESIST_CAP, Math.min(W.ELEMENT_RESIST_CAP, elementResist * ELEMENT_DAMAGE_PER_POINT));
    const mElementResist = 1 / (1 - elementResistRate);
    const mShield = stats.disableShield ? 1 : Math.max(0.2, 1 + Number(stats.shieldEfficiency || 0) * W.SHIELD_EHP_RATIO);
    const mEquipmentDefense = Math.max(0.2, 1 + Number(equipmentModifiers.defense || 0));
    const defense = Math.sqrt(ehp) * mAvoid * mMitigate * mTakenDamage * mRecover * mCritDef * mElementResist * mShield * mEquipmentDefense * W.DEFENSE_SCALE;

    const mpCostChange = Math.max(-0.8, Math.min(0.8, Number(stats.mpReduce || 0)));
    const mMpSave = 1 - mpCostChange + Math.min(0.8, Number(slot.mpCostReduction || 0));
    const mCooldown = 1 + flatCooldownPower + Math.min(0.8, Math.max(-0.8, Number(stats.cooldown || 0)));
    const resourcePower = (resource / W.MP_DIVISOR) * (stats.kino ? 1 : mMpSave) * mCooldown;
    const economyPower = (Number(stats.gold || 0) + Number(stats.exp || 0) + Number(slot.goldBonus || 0) + Number(slot.expBonus || 0)) * W.ECON_SCALE
                       + Number(stats.potion || 0) * W.POTION_SCALE
                       + Number(stats.plusGold || 0) / W.PLUS_GOLD_DIVISOR * W.ECON_SCALE
                       + (Number(stats.itemDropChance || 0) + Number(slot.itemDropChance || 0)) * W.DROP_SCALE;
    const equipmentTiming = (Math.max(0, Number(stats.equipmentEffectDurationFlat || 0)) + Math.max(0, Number(stats.equipmentEffectCooldownFlat || 0))) * W.EQUIPMENT_TIMING_RATIO;
    const mEquipmentUtility = Math.max(0.2, 1 + equipmentTiming + Number(equipmentModifiers.utility || 0));
    const utility = (resourcePower + economyPower) * mEquipmentUtility;

    return {
        offense: Math.round(offense),
        defense: Math.round(defense),
        utility: Math.round(utility),
        total: Math.round(offense + defense + utility)
    };
}

function formatMyInfo(user) {
    const level = Number(user.level || 1);
    const exp = Number(user.exp || 0);
    const maxExp = getMaxExpForLevel(level);
    const stats = calculateUserStats(user);
    const maxHp = Number(stats.hp || 0);
    const hp = typeof user.hp == 'undefined' ? maxHp : Number(user.hp || 0);
    const maxMp = Number(stats.mp || 0);
    const mp = typeof user.mp == 'undefined' ? maxMp : Number(user.mp || 0);
    const characterSlots = user.accountId ? getCharacterSlots(user) : null;
    const cardSlots = characterSlots ? characterSlots.map(slot => slot.member?.main_card || null) : user.card_slot || [];
    const maxCardSlot = user.accountId ? 5 : Number(user.maxCardSlot || 5);

    const cp = calculateCombatPower(user);
    const lines = [
        '[ ' + user.name + '님의 정보 ]',
        VIEWMORE,
        'Lv. ' + level + ' (' + comma(exp) + '/' + comma(maxExp) + ')',
        'HP: ' + comma(hp) + '/' + comma(maxHp),
        'MP: ' + comma(mp) + '/' + comma(maxMp),
        '',
        '〈 전투력 〉',
        '⚔️ 총 전투력: ' + comma(cp.total),
        '- 공격: ' + comma(cp.offense),
        '- 방어: ' + comma(cp.defense),
        '- 유틸: ' + comma(cp.utility),
        '',
        '〈 장착 중인 캐릭터 카드 〉',
        '- ' + formatUserCard(user.main_card),
        '',
        '〈 지정한 캐릭터 슬롯 (' + cardSlots.filter(Boolean).length + '/' + maxCardSlot + ') 〉'
    ];
    for (let i = 0; i < maxCardSlot; i++) lines.push(cardSlots[i] ? '- ' + (characterSlots ? characterSlots[i].member.name + ' Lv.' + characterSlots[i].member.level + ' ' : '') + formatUserCard(cardSlots[i]) : '-');
    const slotEffectLines = formatCardSlotEffectLines(user);
    if (slotEffectLines.length > 0) lines.push('', '〈 카드 슬롯 효과 〉', ...slotEffectLines);
    lines.push('', '〈 장착 중인 장비 〉');
    lines.push(formatEquippedEquipment('무기', 'weapon', user.equipments && user.equipments.weapon));
    lines.push(formatEquippedEquipment('모자', 'hat', user.equipments && user.equipments.hat));
    lines.push(formatEquippedEquipment('갑옷', 'armor', user.equipments && user.equipments.armor));
    lines.push(formatEquippedEquipment('하의', 'pants', user.equipments && user.equipments.pants));
    lines.push(formatEquippedEquipment('신발', 'shoes', user.equipments && user.equipments.shoes));

    const accessories = user.equipments && user.equipments.accessory || {};
    const accessoryKeys = Object.keys(accessories).filter(key => accessories[key] && typeof accessories[key].id != 'undefined');
    if (accessoryKeys.length == 0) lines.push('[장신구] 없음');
    accessoryKeys.forEach(key => lines.push(formatEquippedEquipment('장신구', 'accessory', accessories[key])));
    lines.push(formatEquippedEquipment('보조', 'support', user.equipments && user.equipments.support));
    lines.push(formatEquippedEquipment('아티팩트', 'artifact', user.equipments && user.equipments.artifact));
    lines.push('', '〈 스탯 〉');
    lines.push('공격력: ' + comma(stats.atk));
    lines.push('방어력: ' + comma(stats.def));
    lines.push('방어 관통력: ' + comma(stats.pnt));
    lines.push('치명타 확률: ' + formatStatValue('crit', stats.crit).replace(/^\+/, ''));
    lines.push('치명타 피해량: ' + formatStatValue('critMul', stats.critMul).replace(/^\+/, ''));
    lines.push('치명타 피해 감소율: ' + formatStatValue('crit', stats.critDef).replace(/^\+/, ''));
    lines.push('연격 확률: ' + formatStatValue('crit', stats.cmb).replace(/^\+/, ''));
    lines.push('최대 공격 횟수: ' + comma(2 + Math.max(0, Math.floor(Number(stats.maxCmb || 0)))));
    const elementLines = [];
    Object.keys(ELEMENT_ATK_KEYS).forEach(e => {
        const atkVal = Number(stats[ELEMENT_ATK_KEYS[e]] || 0);
        const resVal = Number(stats[ELEMENT_RES_KEYS[e]] || 0);
        if (atkVal > 0) elementLines.push('[' + e + ']속성 강화: ' + comma(atkVal));
        if (resVal !== 0) elementLines.push('[' + e + ']속성 저항: ' + comma(resVal));
    });
    if (elementLines.length > 0) lines.push('', '〈 속성 〉', ...elementLines);
    return lines.join('\n');
}

const RECOMMEND_CP_TUNING = {
    NORMAL_KILL_COUNT: 2,   // 일반 몹을 한 번에 이 수 이상 잡을 수 있어야 함
    SURVIVAL_HITS: 50,      // 일반 몹 피해를 이 횟수 이상 버틸 수 있어야 함
    DEF_RATIO: 0.30,
    PEN_RATIO: 0.15,
    BASE_MP: 350,
    BASE_CRIT: 0.05,
    BASE_CRIT_MUL: 1.5,
    SAFE_RATIO: 1.0,
    CAUTION_RATIO: 0.7
};

function getDungeonRecommendedCP(dungeon) {
    if (!dungeon) return 0;
    const T = RECOMMEND_CP_TUNING;
    const N = getCombatStats(dungeon);
    const normalCritMitigation = 1 + T.BASE_CRIT * (T.BASE_CRIT_MUL - 1) * (1 - Math.max(0, Math.min(1, Number(N.critDef || 0))));
    // 공격력: 일반 몹 N마리를 한 번에 처치할 수 있는 수준
    const atk = Number(N.hp || 0) * (100 + Number(N.def || 0)) / 100 * T.NORMAL_KILL_COUNT / normalCritMitigation;
    // 방어/HP: 일반 몹으로부터 50대 버틸 수 있는 수준
    const def = Number(N.atk || 0) * T.DEF_RATIO;
    const effDef = Math.max(0, def - Number(N.pnt || 0));
    const normalExpectedCrit = 1 + Math.max(0, Math.min(1, Number(N.crit || 0))) * (Math.max(1, Number(N.critMul || 1.5)) - 1);
    const normalMaxCmb = 2 + Math.max(0, Math.floor(Number(N.maxCmb || 0)));
    const normalCmb = Math.max(0, Math.min(1, Number(N.cmb || 0)));
    const normalExpectedCombo = Array.from({ length: normalMaxCmb }, (_, i) => Math.pow(normalCmb, i)).reduce((sum, v) => sum + v, 0);
    const incomingPerHit = Number(N.atk || 0) * normalExpectedCrit * normalExpectedCombo * 100 / (100 + effDef);
    const hp = incomingPerHit * T.SURVIVAL_HITS;
    const pnt = Number(N.def || 0) * T.PEN_RATIO;
    const stats = {
        atk, def, hp, pnt,
        mp: T.BASE_MP,
        crit: T.BASE_CRIT,
        critMul: T.BASE_CRIT_MUL
    };
    return computeCombatPowerFromStats(stats, {}).total;
}

function getDungeonCPStatus(userCP, recommendCP) {
    if (!recommendCP || recommendCP <= 0) return 'safe';
    const ratio = Number(userCP || 0) / recommendCP;
    if (ratio >= RECOMMEND_CP_TUNING.SAFE_RATIO) return 'safe';
    if (ratio >= RECOMMEND_CP_TUNING.CAUTION_RATIO) return 'caution';
    return 'danger';
}

function formatDungeonCPLine(userCP, recommendCP) {
    const status = getDungeonCPStatus(userCP, recommendCP);
    const prefix = status == 'safe' ? '' : status == 'caution' ? '⚠️ ' : '❌ ';
    const tag = status == 'safe' ? '' : status == 'caution' ? ' (도전)' : ' (위험)';
    return prefix + '권장 ⚔️ ' + comma(recommendCP) + tag;
}

function getAccessibleDungeons(level) {
    const dungeons = readJson(DUNGEON_PATH, []);
    const lvl = Number(level || 1);
    const accessible = dungeons.filter(dungeon => {
        if (getDungeonConfigurationError(dungeon)) return false;
        if (lvl < Number(dungeon.requireLevel || 1)) return false;
        if (typeof dungeon.maxLevel != 'undefined' && lvl > Number(dungeon.maxLevel)) return false;
        return true;
    }).map(applyRegularFieldBalance);
    for (const name of Object.keys(hellFields)) {
        const dungeon = getHellDungeon(name);
        if (dungeon && !getDungeonConfigurationError(dungeon) && lvl >= dungeon.requireLevel && (dungeon.maxLevel == null || lvl <= dungeon.maxLevel)) accessible.push(dungeon);
    }
    return accessible;
}

function getDailyDungeons() {
    return readJson(DUNGEON_PATH, []).filter(dungeon => dungeon && dungeon.dailyDungeon);
}

function getAccessibleDailyDungeons(level) {
    const lvl = Number(level || 1);
    return getDailyDungeons().filter(dungeon => !getDungeonConfigurationError(dungeon, true) && lvl >= Number(dungeon.requireLevel || 1));
}

function getDungeonConfigurationError(dungeon, daily) {
    if (dungeon && dungeon.enabled === false) return '운영 설정 준비 중입니다.';
    if (dungeon && dungeon.name == '인트리그미션') {
        const required = ['requireLevel', 'atk', 'def', 'hp', 'pnt', 'pntPercent', 'crit', 'critMul', 'critDef', 'cmb', 'maxCmb'];
        if (required.some(key => !Number.isFinite(dungeon[key])) || Number(dungeon.hp) <= 0) return '필드 능력치 설정이 필요합니다.';
        if (daily && (!dungeon.dailyDungeon || dungeon.dailyDungeon.enabled === false || !Number.isFinite(dungeon.dailyDungeon.exp) || !dungeon.dailyDungeon.gold || ['min', 'max'].some(key => !Number.isFinite(dungeon.dailyDungeon.gold[key])))) return '일일 던전 보상 설정이 필요합니다.';
        if (!daily && (!dungeon.elite || !dungeon.elite.name || required.filter(key => key != 'requireLevel').some(key => !Number.isFinite(dungeon.elite[key])) || dungeon.elite.hp <= 0)) return '엘리트 설정이 필요합니다.';
        if (!daily && (!dungeon.reward || !Number.isFinite(dungeon.reward.exp) || !dungeon.reward.gold || ['min', 'max'].some(key => !Number.isFinite(dungeon.reward.gold[key])) || (dungeon.elite.reward || []).some(reward => reward.item_name === '금괴0.1돈' && (!Number.isFinite(reward.roll) || reward.roll < 0 || reward.roll > 1)))) return '필드 보상과 고유 재료 드랍 확률 설정이 필요합니다.';
    }
    return null;
}

function findDailyDungeonByName(name) {
    return getDailyDungeons().find(dungeon => dungeon.name == name);
}

function getDailyDungeonCombatData(dungeon) {
    if (!dungeon) return dungeon;
    const combatData = Object.assign({}, dungeon);
    ['atk', 'pnt', 'pntPercent', 'def', 'hp', 'crit', 'critDef', 'cmb'].forEach(key => {
        combatData[key] = Number(dungeon[key] || 0) / DAILY_DUNGEON_STAT_DIVISOR;
    });
    combatData.critMul = 1 + Math.max(0, Number(dungeon.critMul || 1) - 1) / DAILY_DUNGEON_STAT_DIVISOR;
    combatData.maxCmb = Math.max(0, Math.floor(Number(dungeon.maxCmb || 0) / DAILY_DUNGEON_STAT_DIVISOR));
    return combatData;
}

function getDailyDungeonDailyState(user, now) {
    const date = now instanceof Date ? now : new Date(typeof now == 'undefined' ? Date.now() : now);
    const today = getKoreanDateKey(date);
    if (!user.dailyDungeonDaily || user.dailyDungeonDaily.date != today) {
        user.dailyDungeonDaily = { date: today, used: false, dungeonName: null, outcome: null };
    }
    user.dailyDungeonDaily.used = user.dailyDungeonDaily.used === true;
    return user.dailyDungeonDaily;
}

function startFieldElite(field, dungeon) {
    field.elite = { hp: dungeon.elite.hp, encounteredAt: Date.now() };
    const randoland = dungeon.name === randolandHell.base || dungeon.name === '란도랜드2[H]';
    if (randoland && !field.dailyDungeon && dungeon.elite.name === '글렀노젠' && Math.random() < clockMaster.chance) {
        field.eliteVariant = clockMaster.name;
    }
    return field.eliteVariant || dungeon.elite.name;
}

function getEncounterDungeon(dungeon, field) {
    if (field?.eliteVariant !== clockMaster.name || dungeon?.name !== field.name) return dungeon;
    const image = clockMaster.name + '.png';
    return { ...dungeon, eliteImage: dungeon.isHell ? '몬스터/' + image : image,
        encounterMedia: field.phase === 'pillar' ? null : clockMaster.media,
        elite: { ...dungeon.elite, name: clockMaster.name, def: Math.round(dungeon.elite.def * clockMaster.defenseMultiplier) } };
}

function getHellDungeon(name = '부타게임[H]') {
    if (!Object.hasOwn(hellFields, name)) return null;
    const config = hellFields[name];
    const base = readJson(DUNGEON_PATH, []).find(dungeon => dungeon?.name === config.base);
    if (!base) return null;
    const elite = Object.assign({}, base.elite || {});
    ['atk', 'pnt', 'def', 'hp'].forEach(key => { elite[key] = Math.round(Number(elite[key] || 0) * 1.05); });
    if (config.eliteName) elite.name = config.eliteName;
    elite.reward = [];
    return { ...base, name, maxLevel: config.maxLevel, elite, eliteImage: config.eliteImage, isHell: true, ticketCost: config.cost };
}

function applyRegularHuntHpBalance(dungeon) {
    if (!dungeon) return dungeon;
    const balanced = Object.assign({}, dungeon, {
        hp: Math.round(Number(dungeon.hp || 0) * REGULAR_HUNT_HP_MULTIPLIER)
    });
    if (dungeon.elite) {
        balanced.elite = Object.assign({}, dungeon.elite, {
            hp: Math.round(Number(dungeon.elite.hp || 0) * REGULAR_HUNT_HP_MULTIPLIER)
        });
    }
    return balanced;
}

function applyRegularFieldBalance(dungeon) {
    const balanced = applyRegularHuntHpBalance(dungeon);
    if (!balanced) return balanced;
    balanced.hp = Math.round(balanced.hp * REGULAR_MOB_STAT_MULTIPLIER);
    balanced.def = Math.round(balanced.def * REGULAR_MOB_STAT_MULTIPLIER);
    return balanced;
}

function getFieldMonsterTemplates() {
    return readJson(DUNGEON_PATH, [])
        .filter(dungeon => dungeon && !dungeon.isHell && !dungeon.worldBoss);
}

function getRegularFieldDungeons() {
    return getFieldMonsterTemplates().map(applyRegularFieldBalance);
}

function getParadiseFieldTemplates() {
    return getFieldMonsterTemplates().map(applyRegularHuntHpBalance);
}

function formatDungeonLevelRange(dungeon) {
    const min = Number(dungeon.requireLevel || 1);
    if (dungeon.isHell) return 'Lv.' + min;
    if (typeof dungeon.maxLevel != 'undefined') return 'Lv. ' + min + ' ~ ' + Number(dungeon.maxLevel);
    return 'Lv. ' + min;
}

function formatFieldList(user) {
    const level = Number(user.level || 1);
    const dungeons = getAccessibleDungeons(level);
    const userCP = calculateCombatPower(user).total;
    const lines = ['[ 입장 가능한 필드 목록 ]', '내 전투력: ⚔️ ' + comma(userCP), VIEWMORE];
    lines.push('', '[ 던전 ]');
    dungeons.forEach(dungeon => {
        const recCP = getDungeonRecommendedCP(dungeon);
        lines.push('〈 ' + dungeon.name + ' 〉 ' + formatDungeonLevelRange(dungeon) + ' · ' + formatDungeonCPLine(userCP, recCP));
    });
    const bosses = getWorldBossList();
    if (bosses.length > 0) {
        lines.push('', '[ 월드보스 ]');
        bosses.forEach(boss => {
            forceDefeatExpiredWorldBoss(boss);
            const state = getWorldBossState(boss.name);
            const aliveHp = Number(state.hp || 0);
            if (aliveHp > 0) {
                const ratio = Math.max(0, Math.min(1, aliveHp / Number(boss.hp || 1)));
                const naturalDeathAt = Number(state.revivedAt || 0) + WORLD_BOSS_FORCE_DEFEAT_MS;
                lines.push('〈 ' + boss.name + ' 〉 HP ' + comma(aliveHp) + '/' + comma(Number(boss.hp || 0)) + ' (' + (Math.round(ratio * 1000) / 10) + '%)\n· 강제 처치: ' + formatTimestampLocal(naturalDeathAt));
            } else {
                const respawnAt = getWorldBossRespawnTimestamp(state);
                if (Date.now() >= respawnAt) {
                    lines.push('〈 ' + boss.name + ' 〉 HP ' + comma(Number(boss.hp || 0)) + '/' + comma(Number(boss.hp || 0)));
                } else {
                    lines.push('〈 ' + boss.name + ' 〉 ❌ 부활 대기 (' + formatTimestampLocal(respawnAt) + ')');
                }
            }
        });
    }
    return lines.join('\n');
}

function formatDailyDungeonList(user) {
    const userCP = calculateCombatPower(user).total;
    const daily = getDailyDungeonDailyState(user);
    const lines = [
        '[ 입장 가능한 일일 던전 목록 ]',
        '내 전투력: ⚔️ ' + comma(userCP),
        '오늘 입장: ' + (daily.used ? '❌ 사용 완료' : '✅ 1회 가능'),
        VIEWMORE
    ];
    if (daily.used) {
        if (daily.dungeonName) lines.push('', '- 선택 던전: ' + daily.dungeonName);
        lines.push('- 결과: ' + (daily.outcome == 'cleared' ? '클리어' : daily.outcome == 'left' ? '중도 퇴장' : daily.outcome == 'failed' ? '사망 퇴장' : '진행 중'));
        return lines.join('\n');
    }
    const dungeons = getAccessibleDailyDungeons(user.level);
    if (dungeons.length == 0) {
        lines.push('', '❌ 입장 가능한 일일 던전이 없습니다.');
        return lines.join('\n');
    }
    dungeons.forEach(dungeon => {
        const recCP = getDungeonRecommendedCP(getDailyDungeonCombatData(dungeon));
        lines.push('', '〈 ' + dungeon.name + ' 〉 ' + formatDungeonLevelRange(dungeon) + ' · ' + formatDungeonCPLine(userCP, recCP));
    });
    lines.push('', '/RPGenius 일일던전 입장 [던전이름]');
    return lines.join('\n');
}

function formatTimestampLocal(ts) {
    if (!ts) return '-';
    const kst = new Date(Number(ts) + 9 * 60 * 60 * 1000);
    const month = kst.getUTCMonth() + 1;
    const day = kst.getUTCDate();
    const hour = String(kst.getUTCHours()).padStart(2, '0');
    const min = String(kst.getUTCMinutes()).padStart(2, '0');
    return month + '/' + day + ' ' + hour + ':' + min;
}

function findDungeonByName(name) {
    if (Object.hasOwn(hellFields, name)) return getHellDungeon(name);
    const dungeons = readJson(DUNGEON_PATH, []);
    return applyRegularFieldBalance(dungeons.find(dungeon => dungeon.name == name));
}

function getDamageAfterDefense(damage, defense, penetration) {
    const finalDefense = Math.max(0, Number(defense || 0) - Number(penetration || 0));
    return Math.floor(Number(damage || 0) * (100 / (100 + finalDefense)));
}

function getDamageAfterReducedDefense(damage, defense, penetration, defenseReductionRate) {
    const reducedDefense = Number(defense || 0) * (1 - Math.min(1, Math.max(0, Number(defenseReductionRate || 0))));
    return getDamageAfterDefense(damage, reducedDefense, penetration);
}

function getDamageAfterDestinyDefense(damage, defense, penetration, defenseReductionRate) {
    const reducedDefense = Number(defense || 0) * (1 - Math.min(1, Math.max(0, Number(defenseReductionRate || 0))));
    const penetratedDefense = Math.max(0, reducedDefense - Number(penetration || 0));
    return getDamageAfterDefense(damage, penetratedDefense * 0.5, 0);
}

function getCombatStats(data) {
    return attackStats.applyAllElements({
        atk: 0,
        pnt: 0,
        pntPercent: 0,
        def: 0,
        hp: 0,
        crit: 0,
        critMul: 1.5,
        critDef: 0,
        cmb: 0,
        maxCmb: 0,
        ...data
    });
}

function getComboHitCount(stats, random = Math.random) {
    const chance = Math.max(0, Math.min(1, Number(stats && stats.cmb || 0)));
    const maxHits = 2 + Math.max(0, Math.floor(Number(stats && stats.maxCmb || 0)));
    let hitCount = 1;
    while (hitCount < maxHits && random() < chance) hitCount++;
    return hitCount;
}

function applyCriticalDamage(damage, stats, extra, defenderStats) {
    const random = extra?.random || Math.random;
    if (extra?.skillName === '감사합니다 친구야' || extra && extra.disableCritical && !stats.ilionForceCritical) return { damage: Number(damage || 0), isCritical: false };
    const rawCritChance = Math.max(0, Number(stats.crit || 0) + Number(stats.prisonKeyOverflow || 0) + Number(extra && extra.critChanceBonus || 0)) * (extra && typeof extra.critChanceMul != 'undefined' ? Number(extra.critChanceMul) : 1) + Number(extra && extra.awakeningCritChanceBonus || 0);
    const critChance = stats.prisonKeyConversion ? Math.min(.80, rawCritChance) : rawCritChance;
    const critMul = Number(stats.critMul || 1.4) + Number(extra && extra.critMulBonus || 0)
        + armorExpansion.criticalBonus(stats, stats.fixedCriticalChance ?? critChance) - Number(stats.clairvoyanceBonus || 0);
    const critDef = Math.max(0, Math.min(1, Number(defenderStats && defenderStats.critDef || 0)));
    const finalCritMul = 1 + Math.max(0, critMul - 1) * (1 - critDef);
    const isCritical = stats.fixedCriticalChance != null ? random() < stats.fixedCriticalChance
        : stats.ilionForceCritical || (extra && extra.forceCritical) ? true : random() < critChance;
    return {
        damage: isCritical ? Math.round(Number(damage || 0) * finalCritMul) : Number(damage || 0),
        isCritical: isCritical
    };
}

function applyDamageVariance(damage) {
    return Math.max(0, Math.round(Number(damage || 0) * (randomInt(98, 102) / 100)));
}

const DESTINY_AION_NAME = '운명의 아이온';
const DESTINY_AION_TRUE_DAMAGE_CHANCE = 0.25;

function calculateAttackHitResult(rawDamage, defense, penetration, stats, slotEffects, extra, defenderStats) {
    const random = extra?.random || Math.random;
    if (extra && extra.precalculatedDamage) {
        const damage = Math.max(0, Math.round(Number(rawDamage || 0)));
        return { hitCount: 1, comboHitCount: 1, attackUnitCount: 1, hitDamages: [damage], hitDetails: [{ damage, isCritical: false, isDestinyDamage: false, isTenthAtk: false, isComboHit: false }], damageComponents: [{ damage, type: 'hit', label: null, hitIndex: 0, isCritical: false, isDestinyDamage: false, isTenthAtk: false, isComboHit: false }], finalDamage: damage, criticalCount: 0, bonusTripleZero: 0, destinyDamageCount: 0, trueDamageCount: 0, extraDamageDealt: 0 };
    }
    if (extra?.summonAttack && !extra.dotAttack) {
        rawDamage *= Math.max(0, 1 + Number(stats?.summonAttack || 0));
        if (extra.isSkill) rawDamage *= Math.max(0, 1 + Number(stats?.afterSkill || 0) + Number(slotEffects?.skillDamageBonus || 0));
    }
    if (extra?.moonCombo) rawDamage *= .40;
    const isFixedMultiHit = !!(extra && extra.hitCount) && !extra?.moonCombo;
    const separateBasicAttackHits = !!(isFixedMultiHit && extra && extra.separateBasicAttackHits);
    const comboHitCount = isFixedMultiHit ? 1 : Math.max(1, Math.floor(Number(extra && extra.comboHitCount || getComboHitCount(stats, random))));
    const hitCount = isFixedMultiHit ? Math.max(1, Math.floor(Number(extra.hitCount || 1))) : comboHitCount;
    const hitDamages = [];
    const hitDetails = [];
    const damageComponents = [];
    let finalDamage = 0;
    let criticalCount = 0;
    let bonusTripleZero = 0;
    let destinyDamageCount = 0;
    const trueChance = Number(stats && stats.trueDamageChance || 0);
    let totalHits = hitCount;
    const maxCriticalHits = extra && extra.extraOnCrit ? Math.max(hitCount, Math.floor(Number(extra.extraOnCrit.max || hitCount))) : hitCount;
    let abyssDoomUsed = false;
    const maxComboHits = 2 + Math.max(0, Math.floor(Number(stats && stats.maxCmb || 0)));
    const hitElementStats = {};
    for (let i = 0; i < totalHits; i++) {
        const unitIndex = isFixedMultiHit ? 0 : Math.min(i, comboHitCount - 1);
        const unitModifier = extra && Array.isArray(extra.perAttackUnitExtras) ? (extra.perAttackUnitExtras[unitIndex] || {}) : {};
        const hitExtra = Object.assign({}, extra || {});
        if (extra?.auroraElements) hitExtra.attackElement = extra.auroraElements[i % 2];
        Object.keys(unitModifier).forEach(key => {
            if (typeof unitModifier[key] == 'number') hitExtra[key] = Number(hitExtra[key] || 0) + Number(unitModifier[key]);
            else hitExtra[key] = unitModifier[key];
        });
        if (extra && typeof extra.beforeAttackUnit == 'function') extra.beforeAttackUnit({ unitIndex, hitIndex: i, isFixedMultiHit, hitExtra });
        // 연격마다 전체 능력치를 복사하지 않고, 타격별로 달라지는 속성 강화만 갱신한다.
        const allElements = Number(stats?.allElementAtk || 0) + Number(unitModifier.allElementAtk || 0);
        for (const key of ['fireAtk', 'waterAtk', 'lightAtk', 'darkAtk']) hitElementStats[key] = Number(stats?.[key] || 0) + Number(unitModifier[key] || 0) + allElements;
        // 무속성 공격일 때만 [무]속성 공격 피해가 적용된다 (속성 배수 자리에 곱연산)
        const elementMul = hitExtra.attackElement
            ? getElementDamageMultiplier(hitExtra.attackElement, hitElementStats, defenderStats)
            : 1 + Number(stats && stats.nonElementDamage || 0);
        const lightMul = getElementDamageMultiplier('명', hitElementStats, defenderStats);
        const darkMul = getElementDamageMultiplier('암', hitElementStats, defenderStats);
        const prisonKeyBonus = transcendEquipment.prisonKeySkillBonus(stats, hitExtra);
        let hitBonusMul = Number(hitExtra.damageBonusMul || 0) + prisonKeyBonus;
        if (prisonKeyBonus > 0) extra?.onEquipmentProc?.('감옥열쇠');
        // 고정 다단 공격은 명령 1회를 공격 1회로, 연격은 타격마다 별도 공격으로 집계한다.
        const countsAsAttack = isFixedMultiHit ? true : i < comboHitCount;
        const attackOffset = separateBasicAttackHits ? i : (isFixedMultiHit ? 0 : i);
        const isTenthAtk = !!(countsAsAttack && Number(hitExtra.tenthAtkBonus || 0) > 0 && (Number(hitExtra.tenthAtkStart || 0) + attackOffset + 1) % 10 === 0);
        const attackBonus = Number(hitExtra.attackPercentBonus || 0) + (isTenthAtk ? Number(hitExtra.tenthAtkBonus || 0) : 0);
        // 명속성 공격 최종 피해(lightFinalDamage): 공격 속성이 명일 때 최종 피해%에 가산 (천공의 갑옷 등 스탯 보유 장비 공통)
        const lightFinalBonus = hitExtra.attackElement == '명' ? Number(stats && stats.lightFinalDamage || 0) : 0;
        const finalDamageMultiplier = 1 + Number(stats && stats.finalDamage || 0) + Number(hitExtra.finalDamageBonus || 0) + lightFinalBonus;
        const baseDamage = Number(rawDamage || 0) * attackStats.ratio(hitExtra.attackStats || stats, attackBonus, Number(hitExtra.attackFlatBonus || 0)) * (1 + hitBonusMul) * finalDamageMultiplier * cardAwakening.basicHitMultiplier(stats, hitExtra);
        const isComboExtraHit = !isFixedMultiHit && i > 0 && i < comboHitCount;
        const isAbyssExtraHit = !isFixedMultiHit && i >= comboHitCount;
        const forceComboLastCrit = !!(isComboExtraHit && stats && stats.comboLastCrit && comboHitCount >= maxComboHits && i == comboHitCount - 1);
        if (isComboExtraHit && Number(stats && stats.comboCritMul || 0) > 0) hitExtra.critMulBonus = Number(hitExtra.critMulBonus || 0) + Number(stats.comboCritMul);
        if (forceComboLastCrit) {
            hitExtra.forceCritical = true;
            hitExtra.critMulBonus = Number(hitExtra.critMulBonus || 0) + Number(stats.comboLastCritMul || 0);
        }
        const criticalResult = applyCriticalDamage(baseDamage, stats, hitExtra, defenderStats);
        if (finalDamageMultiplier > 0) criticalResult.damage *= Math.max(0, finalDamageMultiplier + cardAwakening.conditionalFinalDamage(stats, criticalResult.isCritical)) / finalDamageMultiplier;
        if (!extra?.moonCombo && criticalResult.isCritical && extra && extra.extraOnCrit && totalHits < maxCriticalHits) totalHits++;
        if (!extra?.moonCombo && criticalResult.isCritical && stats && stats.hasAbyssDoom && extra && extra.isBasic && !abyssDoomUsed && random() < (extra.powerPreview ? extra.abyssChance ?? 0.3 : 0.3)) {
            totalHits++;
            abyssDoomUsed = true;
            extra.onEquipmentProc?.('심연');
        }
        let hitDamage = 0;
        const earlyDamageComponents = [];
        const addEarlyDamage = (damage, label) => {
            const value = Math.max(0, Number(damage || 0));
            if (value > 0) earlyDamageComponents.push({ damage: value, label });
        };
        const isFixedCriticalDamage = !!(hitExtra.trueDamageOnCrit && criticalResult.isCritical);
        const forcedDestiny = i < Number(extra?.tcgDestiny || 0);
        const isDestinyDamage = !isFixedCriticalDamage && (forcedDestiny || (trueChance > 0 && random() < trueChance));
        if (isDestinyDamage && !forcedDestiny) extra?.onEquipmentProc?.('운명');
        hitDamage = isFixedCriticalDamage ? Math.max(0, Math.round(criticalResult.damage)) : isDestinyDamage
            ? getDamageAfterDestinyDefense(criticalResult.damage, defense, Number(penetration || 0) + Number(unitModifier.pntBonus || 0), Math.max(0, Math.min(1, getTotalDefenseReductionRate(stats, slotEffects) + Number(hitExtra.defReductionBonus || 0))))
            : getDamageAfterReducedDefense(criticalResult.damage, defense, Number(penetration || 0) + Number(unitModifier.pntBonus || 0), Math.max(0, Math.min(1, getTotalDefenseReductionRate(stats, slotEffects) + Number(hitExtra.defReductionBonus || 0))));
        
        if (!(extra && extra.disableEquipmentBonusDamage) && stats && stats.hasCelestia && extra && extra.isSkill && random() < 0.2) {
            addEarlyDamage(Math.round(criticalResult.damage * 0.15), '셀레스티아 추가 피해');
            extra.onEquipmentProc?.('별빛의 축복');
        }
        if (i === 0 && Number(extra?.tcgCelestia || 0) > 0) addEarlyDamage(Math.round(criticalResult.damage * .15 * Number(extra.tcgCelestia)), 'TCG 셀레스티아 추가 피해');

        if (isDestinyDamage) destinyDamageCount++;
        if (criticalResult.isCritical) criticalCount++;
        if (!(extra && extra.disableEquipmentBonusDamage) && Number(stats['000'] || 0) > 0 && random() < Number(stats['000'])) {
            const bonus = [10, 100, 1000][Math.floor(random() * 3)];
            bonusTripleZero += bonus;
            addEarlyDamage(bonus, '000 추가 피해');
        }
        if (extra && Number(extra.skillTrueDmg || 0) > 0) addEarlyDamage(Number(extra.skillTrueDmg), '스킬 고정 피해');
        if (i == 0 && extra && Number(extra.oneTimeTrueDmg || 0) > 0) addEarlyDamage(Number(extra.oneTimeTrueDmg), '일회 고정 피해');
        const comboDamageMul = isComboExtraHit && Number(stats && stats.comboDamage || 0) != 0 ? 1 + Number(stats.comboDamage) : 1;
        const varianceMul = extra?.powerPreview ? 1 : randomInt(98, 102) / 100;
        const transformEarlyDamage = value => {
            let transformed = Number(value || 0);
            if (comboDamageMul !== 1) transformed = Math.round(transformed * comboDamageMul);
            transformed = Math.round(transformed * varianceMul);
            if (elementMul !== 1) transformed = Math.round(transformed * elementMul);
            return Math.max(0, transformed);
        };
        const transformedTotal = transformEarlyDamage(hitDamage + earlyDamageComponents.reduce((sum, component) => sum + component.damage, 0));
        const transformedEarly = earlyDamageComponents.map(component => ({ damage: transformEarlyDamage(component.damage), label: component.label }));
        let baseComponentDamage = transformedTotal - transformedEarly.reduce((sum, component) => sum + component.damage, 0);
        // 독립 반올림 합이 전체 반올림을 1~2 넘는 경우 추가 피해 쪽 반올림만 보정한다.
        for (let j = transformedEarly.length - 1; baseComponentDamage < 0 && j >= 0; j--) {
            const correction = Math.min(transformedEarly[j].damage, -baseComponentDamage);
            transformedEarly[j].damage -= correction;
            baseComponentDamage += correction;
        }
        hitDamage = transformedTotal;
        const componentMeta = { hitIndex: i, isCritical: criticalResult.isCritical, isDestinyDamage, isTenthAtk, isComboHit: isComboExtraHit, isComboLastCrit: forceComboLastCrit, isAbyssExtraHit };
        damageComponents.push(Object.assign({ damage: Math.max(0, baseComponentDamage), type: 'hit', fixed: isFixedCriticalDamage, label: isAbyssExtraHit ? '심연 추가 공격' : isFixedCriticalDamage ? '고정 피해' : null }, componentMeta));
        transformedEarly.forEach(component => {
            if (component.damage > 0) damageComponents.push(Object.assign({}, componentMeta, { damage: component.damage, type: 'additional', fixed: true, label: component.label, isCritical: false, isDestinyDamage: false, isTenthAtk: false, isComboLastCrit: false }));
        });
        const addDamageComponent = (damage, type, label) => {
            const value = Math.max(0, Math.round(Number(damage || 0)));
            if (value <= 0) return;
            hitDamage += value;
            damageComponents.push(Object.assign({}, componentMeta, { damage: value, type, label, isCritical: false, isDestinyDamage: false, isTenthAtk: false, isComboLastCrit: false }));
        };
        // 각 속성 추가 피해는 주 타격의 속성 계산 뒤에 해당 속성 배수만 적용한다.
        if (!(extra && extra.disableEquipmentBonusDamage) && criticalResult.isCritical && Number(stats && stats.critLightBonus || 0) > 0) { addDamageComponent(Number(stats.atk || 0) * Number(stats.critLightBonus) * lightMul, 'additional', '치명 명속성 추가 피해'); extra?.onEquipmentProc?.('천공의 모자'); }
        if (!(extra && extra.disableEquipmentBonusDamage) && !criticalResult.isCritical && Number(stats && stats.nonCritLightBonus || 0) > 0) { addDamageComponent(Number(stats.atk || 0) * Number(stats.nonCritLightBonus) * lightMul, 'additional', '명속성 추가 피해'); extra?.onEquipmentProc?.('천공의 하의'); extra?.onEquipmentProc?.('심판자의 하의'); }
        if (i === 0 && Number(extra?.tcgExtraHit || 0) > 0) addDamageComponent(transformEarlyDamage(getDamageAfterReducedDefense(baseDamage, defense, penetration, getTotalDefenseReductionRate(stats, slotEffects))) * Number(extra.tcgExtraHit), 'additional', 'TCG 심연 추가 공격');
        if (!(extra && extra.disableEquipmentBonusDamage) && criticalResult.isCritical && i == 0 && Number(extra && extra.bribeDarkBonus || 0) > 0) addDamageComponent(Number(stats.atk || 0) * Number(extra.bribeDarkBonus) * darkMul, 'additional', '비리의 맛 추가 피해');
        if (!(extra && extra.disableEquipmentBonusDamage) && i == 0 && Number(extra && extra.deepWaterBonus || 0) > 0) addDamageComponent(Number(stats.atk || 0) * Number(extra.deepWaterBonus) * getElementDamageMultiplier('수', hitElementStats, defenderStats), 'additional', '심해 추가 피해');
        if (!(extra && extra.disableEquipmentBonusDamage) && hitExtra.attackElement && Number(stats && stats.elementalExtraDamage || 0) > 0) addDamageComponent(Math.floor(hitDamage * Number(stats.elementalExtraDamage)), 'additional', '속성 추가 피해');
        if (!(extra && extra.disableEquipmentBonusDamage) && Number(hitExtra.rainbowAttackRatio || 0) > 0) addDamageComponent(Number(stats.atk || 0) * Number(hitExtra.rainbowAttackRatio) * elementMul, 'additional', '프리즘 추가 공격'); // 레인보우 프리즘 추가타: 공격력 × 비율 × 속성 배수 (파티와 동일)
        if (Number(unitModifier.extraDamageBonus || 0) > 0) addDamageComponent(Math.floor(hitDamage * Number(unitModifier.extraDamageBonus)), 'additional', '장비 추가 피해');
        extra?.on181Hit?.(criticalResult.isCritical, i === 0, hitDamage,
            element => getElementDamageMultiplier(element, hitElementStats, defenderStats), addDamageComponent);
        if (!isFixedMultiHit && i < comboHitCount && extra && typeof extra.afterAttackUnit == 'function') {
            const post = extra.afterAttackUnit({ unitIndex, hitIndex: i, isFixedMultiHit, isCritical: criticalResult.isCritical, hitDamage, hitExtra }) || {};
            addDamageComponent(post.additionalDamage, 'additional', post.label || '후속 추가 피해');
        }
        if (i == 0 && Number(extra && extra.oneTimeFinalDamage || 0) > 0) addDamageComponent(extra.oneTimeFinalDamage, 'additional', extra.oneTimeFinalDamageLabel || '일회 추가 피해');
        if (i === 0 && extra?.shadowFirst181) addDamageComponent(hitDamage * .15, 'additional', '그림자');
        hitDamages.push(hitDamage);
        const fixedDamage = transformedEarly.reduce((sum, component) => sum + component.damage, 0) + (isFixedCriticalDamage ? Math.max(0, baseComponentDamage) : 0);
        hitDetails.push({ damage: hitDamage, fixedDamage, destinyDamage: isDestinyDamage ? Math.max(0, baseComponentDamage) : 0, isCritical: criticalResult.isCritical, isDestinyDamage, isTenthAtk, isComboHit: isComboExtraHit, isComboLastCrit: forceComboLastCrit, isAbyssExtraHit });
        finalDamage += hitDamage;
    }
    if (isFixedMultiHit && extra && typeof extra.afterAttackUnit == 'function') {
        const post = extra.afterAttackUnit({
            unitIndex: 0,
            hitIndex: hitDetails.length - 1,
            isFixedMultiHit: true,
            isCritical: hitDetails.some(detail => detail.isCritical),
            hitDamage: hitDamages.reduce((sum, value) => sum + Number(value || 0), 0),
            hitExtra: extra
        }) || {};
        const additionalDamage = Math.max(0, Math.round(Number(post.additionalDamage || 0)));
        if (additionalDamage > 0 && hitDamages.length > 0) {
            hitDamages[hitDamages.length - 1] += additionalDamage;
            hitDetails[hitDetails.length - 1].damage += additionalDamage;
            const lastDetail = hitDetails[hitDetails.length - 1];
            damageComponents.push({ damage: additionalDamage, type: 'additional', label: post.label || '후속 추가 피해', hitIndex: hitDetails.length - 1, isCritical: false, isDestinyDamage: false, isTenthAtk: false, isComboHit: !!lastDetail.isComboHit });
            finalDamage += additionalDamage;
        }
    }
    // 추가 피해: 모든 계산(방어/속성 등)이 끝난 최종 피해에 마지막으로 비율만큼 더한다 (연격과 유사)
    let extraDamageDealt = 0;
    const extraDamageRate = extra && extra.disableEquipmentBonusDamage ? 0 : Math.max(0, Number(stats && stats.extraDamage || 0)) + Math.max(0, Number(extra && extra.extraDamageBonus || 0));
    if (extraDamageRate > 0 && finalDamage > 0) {
        extraDamageDealt = Math.floor(finalDamage * extraDamageRate);
        finalDamage += extraDamageDealt;
        if (extraDamageDealt > 0) damageComponents.push({ damage: extraDamageDealt, type: 'additional', label: '추가 피해', hitIndex: null, isCritical: false, isDestinyDamage: false, isTenthAtk: false, isComboHit: false });
    }
    if (Number(extra && extra.awakeningExtraDamage || 0) > 0 && finalDamage > 0) {
        const awakeningDamage = Math.round(finalDamage * extra.awakeningExtraDamage);
        finalDamage += awakeningDamage;
        damageComponents.push({ damage: awakeningDamage, type: 'additional', label: '각성 추가 피해', hitIndex: null, isCritical: false, isDestinyDamage: false, isTenthAtk: false, isComboHit: false });
    }
    for (let i = 0; i < Number(extra?.ilionBalanceHits || 0); i++) {
        const balance = calculateAttackHitResult(Number(stats.atk || 0), defense, penetration, stats, slotEffects,
            { hitCount: 1, cardDamage: true, disableEquipmentBonusDamage: true, attackElement: extra.attackElement }, defenderStats);
        finalDamage += balance.finalDamage;
        criticalCount += balance.criticalCount;
        damageComponents.push({ damage: balance.finalDamage, type: 'additional', label: '균형', hitIndex: null, isCritical: balance.criticalCount > 0, isDestinyDamage: false, isTenthAtk: false, isComboHit: false });
    }
    const modeFixedDamage = Math.max(0, Number(extra?.modeFixedDamage || 0));
    if (modeFixedDamage > 0) {
        finalDamage += modeFixedDamage;
        damageComponents.push({ damage: modeFixedDamage, type: 'additional', label: '각성 고정 피해', hitIndex: null, isCritical: false, isDestinyDamage: false, isTenthAtk: false, isComboHit: false });
    }
    if (extra?.summonHit) {
        extra.summonHit.effectElement = extra.attackElement;
        extra.summonHit.damage = finalDamage;
        extra.summonHit.hits = damageComponents.filter(hit => hit.damage > 0).map(hit => ({
            damage: hit.damage, critical: hit.isCritical, destiny: hit.isDestinyDamage, label: hit.label
        }));
    }
    return { hitCount, comboHitCount, attackUnitCount: separateBasicAttackHits ? hitCount : comboHitCount, hitDamages, hitDetails, damageComponents, finalDamage, criticalCount, bonusTripleZero, destinyDamageCount, trueDamageCount: destinyDamageCount, extraDamageDealt };
}

function calculateMonsterAttackHitResult(monster, defenderStats, slotEffects, extra) {
    const monsterStats = getCombatStats(monster);
    const fieldDamageBase = Number(monsterStats.atk || 0) * (extra && extra.receivedDamageMul || 1) * Math.max(0, 1 + Number(defenderStats && defenderStats.takenDamage || 0)) * (1 - Math.min(1, Number(slotEffects && slotEffects.hpDamageReduction || 0))) * (1 - Math.min(1, Number(extra && extra.receivedDamageReduction || 0)));
    // 몬스터가 element 속성을 가지면 그 속성으로 공격 → 플레이어 속성 저항 적용
    const monsterExtra = ELEMENT_ATK_KEYS[monsterStats.element] ? { attackElement: monsterStats.element } : {};
    // 몬스터 방어력 관통%(pntPercent)는 getTotalDefenseReductionRate가 stats.pntPercent로 읽으므로 slotEffects.defReduction으로 다시 넘기지 않는다 (이중 적용 방지)
    return calculateAttackHitResult(fieldDamageBase, defenderStats.def, monsterStats.pnt, monsterStats, {}, monsterExtra, defenderStats);
}

function formatHitDetailLines(hitResult, prefix, suffix) {
    if (!hitResult) return [];
    const components = Array.isArray(hitResult.damageComponents) ? hitResult.damageComponents : [];
    if (components.length > 0) return components.map(component => (component.isComboLastCrit ? '✦ ' : '') + (component.isTenthAtk ? '✨ ' : '') + prefix + combatAmounts.exact(component.damage) + (component.isDestinyDamage ? ' 운명' : '') + (component.isCritical ? ' 치명타' : '') + (component.label || component.type == 'additional' ? ' · ' + (component.label || '추가 피해') : '') + ' ' + suffix);
    const details = Array.isArray(hitResult.hitDetails) ? hitResult.hitDetails : [];
    return details.map(detail => (detail.isComboLastCrit ? '✦ ' : '') + (detail.isTenthAtk ? '✨ ' : '') + prefix + combatAmounts.exact(detail.damage) + (detail.isDestinyDamage ? ' 운명' : '') + (detail.isCritical ? ' 치명타 ' : ' ') + suffix);
}

function hasSeparateDamageComponents(hitResult) {
    return !!(hitResult && Array.isArray(hitResult.damageComponents) && (hitResult.damageComponents.length > 1 || hitResult.damageComponents.some(component => component.fixed)));
}

function getSkillValue(skill, index, star) {
    const format = skill.format && skill.format[index];
    return Number(format && format.base || 0) + Number(format && format.per_star || 0) * Number(star || 0);
}

function getMainCardSkills(user) {
    const powerPreview = paradisePower.context(user);
    if (powerPreview?.skills) return powerPreview.skills;
    const characterCards = readJson(CHARACTER_CARDS_PATH, []);
    const skills = readJson(SKILLS_PATH, []);
    const card = user.main_card && characterCards[user.main_card.id];
    if (!card) return [];
    let skillIndices = card.skills || [];
    const hackedCard = paradise.active(user) && user.paradise.mode !== 'hell' && user.paradise.phase === 'combat' ? user.paradise.battle?.hackCard : null;
    if (hackedCard) skillIndices = [...new Set([...skillIndices, ...(characterCards[hackedCard.id]?.skills || [])])];
    if (user.main_card && ['전직', '각성', '광폭'].includes(user.main_card.type) && card.class && Array.isArray(card.class.skills)) {
        skillIndices = skillIndices.concat(card.class.skills);
    }
    // 스펙터 스킬은 항상 마지막 → isUltimateSkillForUser가 궁극기로 판정
    const specter = getCardSpecter(user.main_card);
    if (specter && typeof specter.skill == 'number') skillIndices = skillIndices.concat([specter.skill]);
    const stone = paradiseStones.skill(user);
    const result = skillIndices.map(index => stone && index === card.skills?.[0]
        ? { index: 'paradise:stoneThrow', skill: { ...stone, desc: `공격력의 10%만큼 피해를 입히며 고정 피해 ${paradiseStones.flatDamage(user).toLocaleString('ko-KR')}을 추가합니다.` } }
        : { index, skill: skills[index] }).filter(data => data.skill);
    result.unshift(...getField181Skills(user).filter(bonus => !result.some(entry => entry.skill.name === bonus.skill.name)));
    const rageSkill = berserk.definition(user.main_card);
    if (rageSkill) result.splice(Math.min(2, result.length), 0, { index: 'berserk', skill: rageSkill });
    if (powerPreview) powerPreview.skills = result;
    return result;
}

function getField181Skills(user) {
    if (!user.field) return [];
    const borrowed = user.field.equipmentState?.borrowed;
    return gear181.bonusSkills({ '별을 접은 지도': getEquippedSetCount(user, '별을 접은 지도'),
        '물품 카드 교환권': borrowed && getEquippedNamed(user, '물품 카드 교환권') }, user.field.equipmentState);
}

// 장비 교환권 또는 천상 증강으로 빌린 스킬의 원래 카드를 찾는다.
function getParadiseBorrowedCard(user, skillName) {
    const borrowed = user.field?.equipmentState?.borrowed;
    if (borrowed?.until > Date.now() && getField181Skills(user).some(entry => entry.index === borrowed.index && entry.skill.name === skillName)) {
        return { id: borrowed.id, name: readJson(CHARACTER_CARDS_PATH, [])[borrowed.id].name };
    }
    const hacked = paradise.active(user) && user.paradise.mode !== 'hell' && user.paradise.phase === 'combat' ? user.paradise.battle?.hackCard : null;
    if (!hacked || !skillName) return null;
    const cards = readJson(CHARACTER_CARDS_PATH, []), skills = readJson(SKILLS_PATH, []), own = cards[user.main_card?.id], card = cards[hacked.id];
    const names = list => (list || []).map(index => skills[index]?.name);
    if (!card || names(own?.skills).includes(skillName) || names(own?.class?.skills).includes(skillName) || !names(card.skills).includes(skillName)) return null;
    return { id: Number(hacked.id), name: card.name };
}
// 빌린 스킬의 비용 기준. 정신력을 쓰는 키노와 MP를 쓰는 카드가 서로의 스킬을 빌리면 단위를 바꾼다:
// 키노가 빌린 MP 스킬은 MP 비용의 절반을 정신력으로(최대 정신력의 80%까지), 다른 카드가 빌린 키노 스킬은 정신력 비용의 두 배를 MP로 낸다.
function getParadiseBorrowedCostSkill(user, stats, skill) {
    if (!skill || skill.hp_rate || !getParadiseBorrowedCard(user, skill.name)) return skill;
    if (stats.kino && skill.mental_cost == null) return { ...skill, mental_cost: Math.min(Math.floor(Number(stats.mental || 100) * .8), Math.ceil(Number(skill.mp_cost || 0) / 2)) };
    if (!stats.kino && skill.mental_cost != null && !Number(skill.mp_cost || 0)) return { ...skill, mp_cost: Number(skill.mental_cost) * 2 };
    return skill;
}
// 천상 화면의 빌린 스킬 단추: 빌려 온 카드 이름과 내가 실제로 내는 비용.
function getParadiseBorrowedSkillView(user, stats, skillName) {
    const card = getParadiseBorrowedCard(user, skillName);
    if (!card) return null;
    const skill = getParadiseBorrowedCostSkill(user, stats, readJson(SKILLS_PATH, []).find(entry => entry && entry.name === skillName)), slots = calculateCardSlotEffects(user);
    const hpCost = ehyu.cost(stats, skill, paradise.getResources(user).hp);
    if (hpCost != null) return { sourceCard: card.name, mpCost: 0, hpCost, resourceLabel: 'HP' };
    const mpCost = stats.kino ? randoCharacters.mentalCost(stats, skill) : Math.max(0, Math.round(Number(skill.mp_cost || 0) * (1 - Math.min(1, Number(slots.mpCostReduction || 0))) * (1 + Number(stats.mpReduce || 0))));
    return { sourceCard: card.name, mpCost, resourceLabel: stats.kino ? '정신력' : 'MP' };
}

function findUsableSkill(user, skillName) {
    return getMainCardSkills(user).find(data => data.skill.name == skillName);
}

function getUltimateSkills(user) {
    const powerPreview = paradisePower.context(user);
    if (powerPreview?.ultimates) return powerPreview.ultimates;
    const card = readJson(CHARACTER_CARDS_PATH, [])[user.main_card?.id];
    const indices = new Set(['전직', '각성', '광폭'].includes(user.main_card?.type) ? card?.class?.skills || [] : []);
    const specter = getCardSpecter(user.main_card);
    if (typeof specter?.skill === 'number') indices.add(specter.skill);
    const result = getMainCardSkills(user).filter(entry => indices.has(entry.index));
    if (powerPreview) powerPreview.ultimates = result;
    return result;
}

function getPassiveMpRecovery(user) {
    // 피아스트 개편으로 '공격 시 MP 회복' 패시브 제거됨
    return 0;
}

const IMMORTAL_DRAGON_ARMOR_COOLDOWN_MS = 65 * 1000;
const IMMORTAL_DRAGON_ARMOR_TRIGGER_HP_RATIO = 0.2;
const IMMORTAL_DRAGON_ARMOR_REGEN_TICKS = 5;
const IMMORTAL_DRAGON_ARMOR_REGEN_HP_PCT = 0.03;

function getEquipmentPassives() {
    const passives = readJson(EQUIPMENT_PASSIVE_PATH, []).slice();
    Object.keys(transcendEquipment.uniquePassiveDescriptions || {}).forEach(name => {
        const id = Number(transcendEquipment.uniquePassiveIds[name]);
        passives[id] = { name, desc: transcendEquipment.uniquePassiveDescriptions[name], format: [] };
    });
    for (const [id, passive] of Object.entries(armorExpansion.passives)) passives[id] = passive;
    passives[cocktail.passiveId] = cocktail.passive;
    return passives;
}

function getThornsReflect(user, stats) {
    const equipped = findEquipWithPassiveId(user, 5);
    if (!equipped) return 0;
    const p = getEquipmentPassives()[5];
    const ratio = Number(p && p.format && p.format[0] && p.format[0].base || 0);
    return Math.max(0, Math.round(Number(stats && stats.def || 0) * ratio * paradise.equipmentMultiplier(user, equipped.name)));
}

function getManaResonanceBonus(user, stats) {
    const resources = paradise.getResources(user);
    const equipped = findEquipWithPassiveId(user, 4);
    if (!equipped) return 0;
    const passive = getEquipmentPassives()[4];
    if (!passive) return 0;
    const maxMp = Number(stats && stats.mp || 0);
    if (maxMp <= 0) return 0;
    const currentMp = typeof resources.mp === 'undefined' ? maxMp : Number(resources.mp || 0);
    const threshold = Number(passive.format && passive.format[0] && passive.format[0].base || 0.75);
    const bonus = Number(passive.format && passive.format[1] && passive.format[1].base || 0.05);
    return currentMp / maxMp >= threshold ? bonus * paradise.equipmentMultiplier(user, equipped.name) : 0;
}

function findEquipWithPassiveId(user, passiveId) {
    const eq = user.equipments || {};
    const check = (slot, equip) => {
        if (!equip || typeof equip.id == 'undefined') return null;
        const data = getEquipmentData(slot, equip.id);
        if (data && data.passive_id === passiveId && isEquipmentEffectActive(user, data)) return data;
        return null;
    };
    return EQUIPMENT_SINGLE_SLOTS.reduce((found, slot) => found || check(slot, eq[slot]), null)
        || Object.values(eq.accessory || {}).reduce((f, e) => f || check('accessory', e), null)
        || null;
}

function getEquippedPassiveIds(user) {
    const result = new Set();
    const eq = user.equipments || {};
    const check = (slot, equip) => {
        if (!equip || typeof equip.id == 'undefined') return;
        const data = getEquipmentData(slot, equip.id);
        if (data && typeof data.passive_id != 'undefined' && isEquipmentEffectActive(user, data))
            result.add(Number(data.passive_id));
    };
    EQUIPMENT_SINGLE_SLOTS.forEach(slot => check(slot, eq[slot]));
    Object.values(eq.accessory || {}).forEach(e => check('accessory', e));
    return result;
}

function tryImmortalArmorRegen(user, maxHp, lines) {
    const resources = paradise.getResources(user);
    if (!user.field || isBlackCurtainHealingBlocked(user)) return false;
    const curHp = Number(resources.hp || 0);
    if (curHp <= 0 || curHp > Number(maxHp || 0) * IMMORTAL_DRAGON_ARMOR_TRIGGER_HP_RATIO) return false;
    const data = findEquipWithPassiveId(user, 3);
    if (!data) return false;
    if (!user.equipmentPassiveCd || typeof user.equipmentPassiveCd != 'object') user.equipmentPassiveCd = {};
    const now = Date.now();
    if (Number(user.equipmentPassiveCd.immortalDragonArmor || 0) > now) return false;
    user.equipmentPassiveCd.immortalDragonArmor = now + Math.max(0, IMMORTAL_DRAGON_ARMOR_COOLDOWN_MS - Number(calculateUserStats(user).equipmentEffectCooldownFlat || 0) * 1000);
    const state = user.field.equipmentState = user.field.equipmentState || {};
    state.dragonRegen = { ticksLeft: IMMORTAL_DRAGON_ARMOR_REGEN_TICKS, nextTickAt: now + 1000 };
    tcgEquipment.record(state, '불굴');
    tcgEquipment.outsideAttack(state, extra => activateFieldTcg(user, extra));
    lines.push('🔥 ' + data.name + '의 불굴 효과 발동! ' + IMMORTAL_DRAGON_ARMOR_REGEN_TICKS + '초에 걸쳐 초당 최대 체력의 ' + Math.round(IMMORTAL_DRAGON_ARMOR_REGEN_HP_PCT * 100) + '%를 회복합니다.');
    ensureFieldEquipmentDotTimer(user);
    return true;
}

function tryHellfireRage(user, maxHp, lines = []) {
    if (!user.field || !findEquipWithPassiveId(user, armorExpansion.PASSIVE_IDS.hellfire)) return false;
    const state = getEquipmentCombatState(user), stats = calculateUserStats(user);
    if (!armorExpansion.triggerHellfire(stats, state, Number(paradise.getResources(user).hp || 0), maxHp ?? stats.hp)) return false;
    lines.push('업화 발동! 5초 동안 공격력이 20% 증가합니다.');
    tcgEquipment.record(state, '불멸하는 업화의 하의');
    tcgEquipment.outsideAttack(state, extra => activateFieldTcg(user, extra));
    return true;
}
function tryLowHpEquipmentEffects(user, maxHp, lines) {
    tryHellfireRage(user, maxHp, lines);
    return tryImmortalArmorRegen(user, maxHp, lines);
}

function applySkillRecovery(user, maxHp, extra, lines) {
    const resources = paradise.getResources(user);
    if (!extra || Number(extra.skillRecoveryChance || 0) <= 0 || Number(extra.skillRecoveryAmount || 0) <= 0) return;
    if (Math.random() >= Number(extra.skillRecoveryChance || 0)) return;
    const beforeHp = typeof resources.hp == 'undefined' ? Number(maxHp || 0) : Number(resources.hp || 0);
    resources.hp = Math.min(Number(maxHp || 0), beforeHp + applyRecoveryEfficiency(extra.skillRecoveryAmount, user));
    const recovered = resources.hp - beforeHp;
    if (recovered > 0) lines.push('- HP +' + comma(recovered) + ' 회복');
}

function applyDamageTakenSlotRecovery(user, maxHp, fieldDamage, slotEffects, stats, lines) {
    const resources = paradise.getResources(user);
    if (Number(fieldDamage || 0) <= 0 || Number(slotEffects && slotEffects.killRecoveryChance || 0) <= 0) return;
    if (Math.random() >= Number(slotEffects.killRecoveryChance || 0)) return;
    const beforeHp = typeof resources.hp == 'undefined' ? Number(maxHp || 0) : Number(resources.hp || 0);
    const recovery = applyRecoveryEfficiency(Number(fieldDamage || 0) * 0.2, user, stats);
    resources.hp = Math.min(Number(maxHp || 0), beforeHp + recovery);
    const recovered = resources.hp - beforeHp;
    if (recovered > 0) lines.push('- 피해 회복: HP +' + comma(recovered) + ' (' + Math.round(Number(slotEffects.killRecoveryChance || 0) * 1000) / 10 + '% 확률)');
}

function applyFlatSkillRecovery(user, maxHp, amount, stats, lines) {
    const resources = paradise.getResources(user);
    const beforeHp = typeof resources.hp == 'undefined' ? Number(maxHp || 0) : Number(resources.hp || 0);
    resources.hp = Math.min(Number(maxHp || 0), beforeHp + applyRecoveryEfficiency(amount, user, stats));
    const recovered = resources.hp - beforeHp;
    if (recovered > 0) lines.push('- HP +' + comma(recovered) + ' 회복');
}

function applySkillMpRecovery(user, maxMp, amount, stats, lines) {
    const resources = paradise.getResources(user);
    const beforeMp = typeof resources.mp == 'undefined' ? Number(maxMp || 0) : Number(resources.mp || 0);
    resources.mp = Math.min(Number(maxMp || 0), beforeMp + applyRecoveryEfficiency(amount, user, stats));
    const recovered = resources.mp - beforeMp;
    if (recovered > 0) lines.push('- MP +' + comma(recovered));
}

function applyAttackPotentialRecovery(user, stats, lines) {
    if (Math.random() < 0.1 && Number(stats.attackHpRecovery || 0) > 0) applyFlatSkillRecovery(user, Number(stats.hp || 0), Number(stats.attackHpRecovery || 0), stats, lines);
    if (Math.random() < 0.1 && Number(stats.attackMpRecovery || 0) > 0) applySkillMpRecovery(user, Number(stats.mp || 0), Number(stats.attackMpRecovery || 0), stats, lines);
}

function applyRecoveryEfficiency(amount, user, stats) {
    if (isBlackCurtainHealingBlocked(user)) return 0;
    const equipmentState = user && user.field && user.field.equipmentState;
    if (equipmentState && Date.now() < Number(equipmentState.ignoreHealingUntil || 0)) return 0;
    const currentStats = stats || calculateUserStats(user);
    return Math.round(Number(amount || 0) * (1 + Number(currentStats.recoveryEfficiency || 0)));
}

function autoUnequipOverLevelEquipment(user) {
    if (!user || !user.equipments) return;
    const userLevel = Number(user.level || 1);
    let changed = false;
    if (!user.inventory) user.inventory = { card: [], item: [], equipment: [] };
    if (!Array.isArray(user.inventory.equipment)) user.inventory.equipment = [];

    const unequip = (type, equip, remove) => {
        if (!equip || typeof equip.id == 'undefined') return;
        const data = getEquipmentData(type, equip.id);
        if (!data || typeof data.underLevel == 'undefined' || !(userLevel > Number(data.underLevel))) return;
        user.inventory.equipment.push(cloneEquipmentInstance(equip, type));
        remove();
        changed = true;
    };

    EQUIPMENT_SINGLE_SLOTS.forEach(type => {
        unequip(type, user.equipments[type], () => { user.equipments[type] = null; });
    });
    const accessories = user.equipments.accessory || {};
    Object.keys(accessories).forEach(slotKey => {
        unequip('accessory', accessories[slotKey], () => { delete accessories[slotKey]; });
    });
    if (changed) clampHpToMaxStat(user);
}

function addExperience(user, amount) {
    user.level = Number(user.level || 1);
    user.exp = Number(user.exp || 0) + Number(amount || 0);
    let levelUps = 0;
    let need = getMaxExpForLevel(user.level);
    while (need > 0 && user.exp >= need) {
        user.exp -= need;
        user.level += 1;
        levelUps++;
        need = getMaxExpForLevel(user.level);
    }
    if (levelUps > 0) user.statPoint = Number(user.statPoint || 0) + levelUps;
    if (levelUps > 0) {
        autoUnequipOverLevelEquipment(user);
        checkAndUnlockTitles(user);
    }
    return levelUps;
}

function applyPrestigeExpBonus(user, amount) {
    return Math.round(Number(amount || 0) * (user && user.prestige === true ? 1.1 : 1));
}

function applyLowLevelExpBonus(user, amount) {
    const level = Number(user && user.level || 1);
    return Math.round(Number(amount || 0) * (level >= 1 && level <= 30 ? 1.5 : 1));
}

function getActivePotionBonus(potion) {
    if (potion && Number(potion.amount || 0) > 0 && Number(potion.expired_at || 0) > Date.now()) return Number(potion.amount || 0);
    return 0;
}

function getExpPotionBonus(user) {
    return getActivePotionBonus(user && user.expPotion);
}

function getGoldPotionBonus(user) {
    return getActivePotionBonus(user && user.goldPotion);
}

// 비약 버프 적용: 중첩 불가. 같은 %는 시간 연장, 더 높은 %는 새 버프로 리셋. (더 낮은 % 사용 불가는 호출 전 검증)
function applyPotionBuff(user, field, amount, duration, label, resultLines) {
    const now = Date.now();
    const cur = user[field];
    const active = cur && Number(cur.expired_at || 0) > now;
    if (active && amount === Number(cur.amount || 0)) {
        cur.expired_at = Number(cur.expired_at || 0) + Number(duration || 0);
    } else {
        user[field] = { amount: amount, expired_at: now + Number(duration || 0) };
    }
    const remainMin = Math.max(1, Math.ceil((Number(user[field].expired_at) - now) / 60000));
    resultLines.push('- ' + label + ' +' + Math.round(amount * 100) + '% (남은 시간 약 ' + remainMin + '분)');
}

function getLevelExpMultiplier(userLevel, requireLevel) {
    const n = Number(userLevel || 1) - Number(requireLevel || 1);
    if (n <= 1) return 1.2;
    if (n <= 4) return 1.1;
    if (n <= 9) return 1.05;
    if (n == 10) return 1;
    if (n <= 12) return 0.99;
    if (n <= 14) return 0.98;
    if (n <= 16) return 0.97;
    if (n <= 18) return 0.96;
    if (n <= 20) return 0.95;
    if (n <= 39) return Math.max(0.71, 1.1 - n * 0.01);
    return 0.7;
}

const STAT_POINT_PER_STAT_LIMIT = 100;

function investStatPoint(user, statArg, countArg) {
    const resources = paradise.getResources(user);
    normalizeStatPointData(user);
    const option = STAT_POINT_OPTIONS[String(statArg || '').trim()];
    if (!option) return '❌ /RPGenius 스탯포인트 [공격력|체력|MP|방어력|방어 관통력] <숫자>';
    const count = typeof countArg == 'undefined' ? 1 : Number(countArg);
    if (!Number.isInteger(count) || count < 1) return '❌ 숫자는 1 이상의 정수여야 합니다.';
    if (Number(user.statPoint || 0) < count) return '❌ 잔여 스탯포인트가 부족합니다.';
    const invested = Number(user.statPointStats[option.key] || 0);
    const remaining = Math.max(0, STAT_POINT_PER_STAT_LIMIT - invested);
    if (remaining <= 0) return '❌ ' + option.label + '에는 이미 최대 ' + comma(STAT_POINT_PER_STAT_LIMIT) + '까지 투자했습니다.';
    if (count > remaining) return '❌ ' + option.label + '에는 최대 ' + comma(remaining) + '까지만 추가 투자할 수 있습니다. (현재 ' + comma(invested) + ' / ' + comma(STAT_POINT_PER_STAT_LIMIT) + ')';
    user.statPoint -= count;
    user.statPointStats[option.key] = invested + count;
    const flatValue = option.flat * count;
    const plusValue = option.plus * count;
    const stats = calculateUserStats(user);
    resources.hp = Math.min(typeof resources.hp == 'undefined' ? Number(stats.hp || 0) : Number(resources.hp || 0), Number(stats.hp || 0));
    resources.mp = Math.min(typeof resources.mp == 'undefined' ? Number(stats.mp || 0) : Number(resources.mp || 0), Number(stats.mp || 0));
    if (plusValue > 0) return '✅ ' + option.label + '에 스탯포인트 ' + comma(count) + '을 투자해 ' + option.label + '이 ' + comma(flatValue) + ', ' + option.plusLabel + '이 +' + (Math.round(plusValue * 1000) / 10) + '% 증가했습니다.';
    return '✅ ' + option.label + '에 스탯포인트를 ' + comma(count) + ' 투자해 ' + option.label + '이 ' + comma(flatValue) + ' 증가했습니다.';
}

function getEquippedEquipmentData(user) {
    return getEquippedEquipmentRefs(user).map(ref => ({ ref, data: getEquipmentData(ref.type, ref.equip.id) })).filter(entry => entry.data);
}

function getTranscendStage(equip, data) {
    return data && data.rarity == '초월' ? Math.max(1, Math.min(3, Number(equip && equip.transcendStage || 1))) : 1;
}

// 초월 단계(2·3단계)에 따라 장비 자체에 더해지는 고정 스탯 (uniqueStaticPerStageEffects × (단계-1)).
// calculateUserStats 적용과 장비 스탯 표기(formatCurrentEquipmentStatLines)가 같은 값을 쓰도록 단일 헬퍼로 계산한다.
function getTranscendStageStatBonus(data, stage) {
    const result = { stat: {}, plusStat: {} };
    if (!data || data.rarity != '초월') return result;
    const step = Math.max(1, Math.min(3, Number(stage || 1))) - 1;
    const stageEffect = transcendEquipment.uniqueStaticPerStageEffects[data.name];
    if (step <= 0 || !stageEffect) return result;
    Object.keys(stageEffect.stat || {}).forEach(key => { result.stat[key] = Number(stageEffect.stat[key] || 0) * step; });
    Object.keys(stageEffect.plusStat || {}).forEach(key => { result.plusStat[key] = Number(stageEffect.plusStat[key] || 0) * step; });
    return result;
}

function applyTranscendEquipmentStats(user, stats, plusStats) {
    const equipped = getEquippedEquipmentData(user);
    const setCounts = {};
    equipped.forEach(({ data }) => { if (data.set) setCounts[data.set] = Number(setCounts[data.set] || 0) + 1; });
    const add = (target, values) => addStats(target, values);

    equipped.forEach(({ ref, data }) => {
        if (data.rarity != '초월' && data.rarity != '신화') return;
        const step = getTranscendStage(ref.equip, data) - 1;
        if (data.requireLevel === 181) {
            stats.equipment181 ||= { 'TCG의 유산': setCounts['TCG의 유산'] || 0 };
            stats.equipment181[data.name] = step + 1;
            if (data.set) stats.equipment181[data.set] = setCounts[data.set];
        }
        const passiveMultiplier = paradise.equipmentMultiplier(user, data.name, 'static');
        const v = (base, per) => (Number(base || 0) + Number(per || 0) * step) * passiveMultiplier;
        const stageBonus = getTranscendStageStatBonus(data, step + 1);
        add(stats, stageBonus.stat);
        add(plusStats, stageBonus.plusStat);
        if (passiveMultiplier !== 1) {
            const passive = transcendEquipment.uniqueStaticEffects[data.name] || {};
            for (const [target, key] of [[stats, 'stat'], [plusStats, 'plusStat']]) {
                for (const name of new Set([...Object.keys(passive[key] || {}), ...Object.keys(stageBonus[key] || {})])) {
                    const amount = (Object.hasOwn(passive[key] || {}, name) ? Number(data[key]?.[name] || 0) : 0) + Number(stageBonus[key]?.[name] || 0);
                    target[name] = Number(target[name] || 0) + amount * (passiveMultiplier - 1);
                }
            }
        }
        switch (data.name) {
            case '감옥열쇠': stats.prisonKeyConversion = (2 + .5 * step) * paradise.equipmentMultiplier(user, data.name); break;
            case '콰트로 1악장': stats.disableShield = 1; break;
            case '일레이나 전용 동전': stats.disableShield = 1; break;
            case '야구공': stats.forceZeroCrit = 1; break;
            case '피의 흐름': {
                stats.bloodFlowReduction = v(.15, .03);
                break;
            }
            case '블러디 슈즈': stats.bloodyShoesExtraDamage = v(.16, .04); break;
            case '블라디미르': stats.vladimirExtraDamage = .32; break;
            case '검은 잔향 갑옷': {
                const definedDarkRes = Number(data.stat && data.stat.darkRes || 0);
                if (definedDarkRes < 100) add(stats, { darkRes: 100 - definedDarkRes });
                stats.blackEchoArmorDarkAtkRate = v(.20, .10);
                break;
            }
            case '검은 잔향 하의': stats.blackEchoSkillDamage = v(.18, .06); break;
            case '777 목걸이': if (Number(user.main_card && user.main_card.star) == 6) add(plusStats, { extraDamage: .77 }); break;
            case '777 반지': if (Number(user.main_card && user.main_card.star) == 6) add(stats, { crit: v(.07, .07) }); break;
            case '777 팔찌': if (Number(user.main_card && user.main_card.star) == 6) add(stats, { pntPercent: v(.07, .07) }); break;
            case '777 장갑': if (Number(user.main_card && user.main_card.star) == 6) add(stats, { atk: v(777, 77) }); break;
            case '행운의 장갑': if (Number(user.main_card && user.main_card.star) == 6) { add(stats, { atk: 777 }); add(plusStats, { atk: .77 }); } break;
        }
    });

    Object.keys(setCounts).forEach(set => {
        const count = setCounts[set];
        if (count >= 2) {
            if (['S2TG의 사계절', '별을 접은 지도'].includes(set)) add(stats, { allElementAtk: 40 });
            if (['시간감옥', '유리별의 포화', '시계의 주인', '블라인드 경매품'].includes(set)) add(plusStats, { afterSkill: .08 });
            if (set === '이름 없는 한 수') add(plusStats, { afterSkill: .14 });
            if (['시계의 주인', '먼 길의 박자'].includes(set)) add(plusStats, { mp: .10 });
            if (set === '금 간 새벽') add(plusStats, { hp: .05 });
            if (set == '마나번') { add(stats, { atk: 250 }); add(plusStats, { takenDamage: -.10 }); }
            if (set == '피의 맹세') { add(stats, { atk: 350 }); add(plusStats, { atk: .16 }); }
            if (set == '최후 통첩') add(stats, { atk: 200, pnt: 80 });
            if (set == '성역의 인도자') { add(stats, { hp: 1000, mp: 500, shieldEfficiency: .12, recoveryEfficiency: .12 }); }
            if (set == '잿불의 장송곡') add(stats, { atk: 200, fireAtk: 70 });
            if (set == '심해의 순환') add(stats, { atk: 180, waterAtk: 100 });
            if (set == '천공의 심판') { add(stats, { atk: 200, lightAtk: 40 }); add(plusStats, { critMul: .10 }); }
            if (set == '검은 잔향') { add(stats, { atk: 220, darkAtk: 100 }); add(plusStats, { recoveryEfficiency: -.20 }); }
            if (set == 'TCG의 유산') { add(stats, { crit: .10, equipmentEffectCooldownFlat: 1 }); }
            if (set == '아드레날린') { add(stats, { crit: .07, allElementAtk: 77 }); add(plusStats, { critMul: .07 }); }
            if (set == '딜레이') add(plusStats, { afterSkill: .10 });
            if (set == '킹메이커') { add(stats, { hp: 1000, mp: 300, shieldEfficiency: .10, recoveryEfficiency: .10 }); }
            if (set == '유랄') { add(stats, { cmb: .07, maxCmb: 1 }); add(plusStats, { atk: -.07 }); }
            if (set == '복선 회수') { add(stats, { crit: .10 }); add(plusStats, { extraDamage: .08 }); }
        }
        if (count >= 4) {
            if (set == '마나번') { add(stats, { mp: 1000, manaBurnAttackRecovery: .01 }); add(plusStats, { atk: .15 }); }
            if (set == '심해의 순환') add(stats, { waterAtk: 150 });
            if (set == '피의 맹세') { add(plusStats, { hp: -.50, takenDamage: -.10 }); }
            if (set == '아드레날린') { add(stats, { pnt: 77 }); add(plusStats, { atk: .07, finalDamage: .07, afterSkill: .07 }); }
            if (set == '유랄') { add(stats, { cmb: .07, maxCmb: 1 }); add(plusStats, { atk: -.15 }); }
        }
    });
    const combatState = user.field && user.field.equipmentState;
    if (combatState && combatState.liberationBuff && Date.now() < Number(combatState.liberationBuff.expiredAt || 0)) {
        const choices = combatState.liberationBuff.choices || [combatState.liberationBuff.choice];
        if (choices.includes('element')) add(stats, { allElementAtk: Number(combatState.liberationBuff.elementValue || 70) });
        if (choices.includes('resist')) add(stats, { allElementRes: Number(combatState.liberationBuff.resistValue || 80) });
    }
    if (combatState) {
        add(plusStats, { atk: armorExpansion.attackBonus(combatState) });
        const active = key => combatState[key] && Date.now() < Number(combatState[key].expiredAt || 0) ? combatState[key] : null;
        const manaAtk = active('manaBurnAttackBuff');
        const manaElement = active('manaBurnElementBuff');
        const manaCrit = active('manaBurnCritBuff');
        const manaExtra = active('manaBurnExtraBuff');
        const coin = active('coinBuff');
        const encore = active('encoreBuff');
        const bloodHat = active('bloodHatBuff');
        if (manaAtk) add(plusStats, { atk: Number(manaAtk.value || 0) });
        if (manaElement) add(stats, { allElementAtk: Number(manaElement.value || 0) });
        if (manaCrit) add(stats, { crit: Number(manaCrit.value || 0) });
        if (manaExtra) add(plusStats, { extraDamage: Number(manaExtra.value || 0) });
        if (coin && coin.type == 'water') add(stats, { waterAtk: Number(coin.value || 0) });
        if (coin && coin.type == 'crit') add(stats, { crit: Number(coin.value || 0) });
        if (encore) { add(plusStats, { atk: Number(encore.attack || 0), critMul: Number(encore.critMul || 0) }); }
        if (bloodHat) add(plusStats, { atk: Number(bloodHat.value || 0) });
    }
}

function formatStatPointStatus(user) {
    normalizeStatPointData(user);
    const lines = ['[ 스탯포인트 현황 ]'];
    STAT_POINT_DISPLAY.forEach(stat => {
        const count = Number(user.statPointStats[stat.key] || 0);
        const flat = count * stat.flat;
        const progress = ' [' + comma(count) + '/' + comma(STAT_POINT_PER_STAT_LIMIT) + ']';
        if (stat.plusKey) lines.push('- ' + stat.name + ' +' + comma(flat) + ' / +' + (Math.round(count * stat.plus * 10) / 10) + '%' + progress);
        else lines.push('- ' + stat.name + ' +' + comma(flat) + progress);
    });
    lines.push('', '잔여 스탯포인트: ' + comma(user.statPoint || 0));
    const buyCount = Number(user.statPointBuyCount || 0);
    lines.push('누적 구매: ' + comma(buyCount) + '/' + comma(STAT_POINT_BUY_MAX) + '회');
    if (buyCount < STAT_POINT_BUY_MAX) lines.push('다음 1개 가격: 🪙 ' + comma(getStatPointBuyPrice(buyCount + 1)));
    return lines.join('\n');
}

// 웹 정보 탭용: 스탯포인트 현황을 구조화된 객체로 반환
function getStatPointInfo(user) {
    normalizeStatPointData(user);
    const buyCount = Number(user.statPointBuyCount || 0);
    return {
        available: Number(user.statPoint || 0),
        perStatLimit: STAT_POINT_PER_STAT_LIMIT,
        buyCount,
        buyMax: STAT_POINT_BUY_MAX,
        nextPrice: buyCount < STAT_POINT_BUY_MAX ? getStatPointBuyPrice(buyCount + 1) : null,
        buyPrices: Array.from({ length: Math.max(0, STAT_POINT_BUY_MAX - buyCount) }, (_, index) => getStatPointBuyPrice(buyCount + index + 1)),
        stats: STAT_POINT_DISPLAY.map(stat => {
            const count = Number(user.statPointStats[stat.key] || 0);
            return {
                name: stat.name,
                invested: count,
                flat: count * stat.flat,
                plusPercent: stat.plusKey ? Math.round(count * stat.plus * 10) / 10 : null
            };
        })
    };
}

function getDailyDungeonRewardItemNames(dungeon) {
    const reward = dungeon && dungeon.dailyDungeon;
    if (!reward) return [];
    const names = [];
    (reward.items || []).forEach(item => { if (item && item.name) names.push(item.name); });
    (reward.itemChoices || []).forEach(pool => {
        (pool || []).forEach(item => { if (item && item.name) names.push(item.name); });
    });
    return Array.from(new Set(names));
}

function getMissingDailyDungeonRewardItems(dungeon) {
    const items = getDataCache('Item', []);
    return getDailyDungeonRewardItemNames(dungeon).filter(name => items.findIndex(item => item && item.name == name) == -1);
}

async function enterDailyDungeon(user, dungeonName, channel) {
    if (user.field && user.field.name) return '❌ 이미 다른 필드에 입장 중입니다. 먼저 퇴장해주세요.';
    const dungeon = findDailyDungeonByName(dungeonName);
    if (!dungeon) return '❌ 존재하지 않는 일일 던전입니다.';
    const configurationError = getDungeonConfigurationError(dungeon, true);
    if (configurationError) return '❌ ' + configurationError;
    if (Number(user.level || 1) < Number(dungeon.requireLevel || 1)) return '❌ 입장 레벨이 부족합니다.';
    const daily = getDailyDungeonDailyState(user);
    if (daily.used) return '❌ 오늘의 일일 던전 입장 횟수를 이미 사용했습니다.';
    await initRpgeniusData();
    const missingItems = getMissingDailyDungeonRewardItems(dungeon);
    if (missingItems.length > 0) return '❌ 일일 던전 보상 데이터를 찾을 수 없습니다.\n- ' + missingItems.join(', ');
    const stats = calculateUserStats(user);
    const maxHp = Number(stats.hp || 0);
    const hp = typeof user.hp == 'undefined' ? maxHp : Number(user.hp || 0);
    if (hp <= 1) return '❌ 체력이 1 이하일 때는 일일 던전에 입장할 수 없습니다.';
    const cooldowns = getFieldCooldowns(user);
    const now = Date.now();
    daily.used = true;
    daily.dungeonName = dungeon.name;
    daily.outcome = 'in_progress';
    daily.enteredAt = now;
    delete daily.finishedAt;
    if (channel) activeFieldChannels[user.name] = channel;
    user.hp = hp;
    user.field = {
        name: dungeon.name,
        dailyDungeon: true,
        enteredAt: now,
        basicUntil: Number(cooldowns.basicUntil || 0), nextActionAt: Number(cooldowns.nextActionAt || 0),
        skillCooldowns: cooldowns.skillCooldowns,
        killCount: 0,
        elite: null,
        dailyEffects: []
    };
    ensureFieldEquipmentDotTimer(user, channel);
    return [
        '✅ 일일 던전에 입장했습니다.',
        '- ' + dungeon.name,
        '- 목표: 몬스터 ' + comma(DAILY_DUNGEON_KILL_TARGET) + '마리 처치',
        '- 중도 퇴장 시 오늘은 다시 입장할 수 없습니다.'
    ].join('\n');
}

async function enterField(user, fieldName, options, channel) {
    if (channel) activeFieldChannels[user.name] = channel;
    if (user.field && user.field.name) return '❌ 이미 다른 필드에 입장 중입니다. 먼저 퇴장해주세요.';
    const worldBoss = findWorldBossByName(fieldName);
    if (worldBoss) return await enterWorldBossField(user, worldBoss, options, channel);
    const dungeon = findDungeonByName(fieldName);
    if (!dungeon) return '❌ 존재하지 않는 필드입니다.';
    const configurationError = getDungeonConfigurationError(dungeon);
    if (configurationError) return '❌ ' + configurationError;
    const level = Number(user.level || 1);
    if (level < Number(dungeon.requireLevel || 1)) return '❌ 입장 레벨이 부족합니다.';
    if (typeof dungeon.maxLevel != 'undefined' && level > Number(dungeon.maxLevel)) return '❌ 입장 가능한 최대 레벨을 초과했습니다. (Lv. ' + Number(dungeon.maxLevel) + ' 이하만 입장 가능)';
    const hellInvitationId = dungeon.isHell ? getItemIdByName('헬 초대장') : -1;
    if (dungeon.isHell && (hellInvitationId == -1 || getInventoryItemCount(user, hellInvitationId) < dungeon.ticketCost)) return '❌ 헬 초대장 ' + dungeon.ticketCost + '장이 필요합니다.';
    const stats = calculateUserStats(user);
    const maxHp = Number(stats.hp || 0);
    const hp = typeof user.hp == 'undefined' ? maxHp : Number(user.hp || 0);
    if (hp <= 1) return '❌ 체력이 1 이하일 때는 필드에 입장할 수 없습니다.';
    if (!(options && options.confirmed)) {
        const userCP = calculateCombatPower(user).total;
        const recCP = getDungeonRecommendedCP(dungeon);
        const status = getDungeonCPStatus(userCP, recCP);
        if (status == 'danger') {
            user.pendingAction = { type: '필드입장확인', name: dungeon.name };
            return [
                '❌ 권장 전투력에 한참 미치지 못합니다.',
                '- 내 전투력: ⚔️ ' + comma(userCP),
                '- 권장 전투력: ⚔️ ' + comma(recCP),
                '',
                '정말 입장하시겠습니까?',
                '/RPGenius 입장확인',
                '/RPGenius 입장취소'
            ].join('\n');
        }
    }
    if (user.pendingAction && user.pendingAction.type == '필드입장확인') user.pendingAction = null;
    user.hp = hp;
    const cooldowns = getFieldCooldowns(user);
    if (dungeon.isHell) {
        if (!removeInventoryItem(user, hellInvitationId, dungeon.ticketCost)) return '❌ 헬 초대장 차감에 실패했습니다.';
        user.field = {
            name: dungeon.name, hell: true, phase: 'elite', enteredAt: Date.now(),
            basicUntil: Number(cooldowns.basicUntil || 0), nextActionAt: Number(cooldowns.nextActionAt || 0), skillCooldowns: cooldowns.skillCooldowns,
            killCount: 0
        };
        const eliteName = startFieldElite(user.field, dungeon);
        ensureFieldEquipmentDotTimer(user, channel);
        return '✅ ' + dungeon.name + '에 입장했습니다.\n- 헬 초대장 x' + dungeon.ticketCost + ' 소모\n- ' + eliteName + ' 등장!\n- HP ' + comma(dungeon.elite.hp);
    }
    user.field = { name: dungeon.name, enteredAt: Date.now(), basicUntil: Number(cooldowns.basicUntil || 0), nextActionAt: Number(cooldowns.nextActionAt || 0), skillCooldowns: cooldowns.skillCooldowns, killCount: 0, elite: null };
    ensureFieldEquipmentDotTimer(user, channel);
    return '✅ 필드에 입장했습니다.\n- ' + dungeon.name;
}

function clearFieldRuntimeTimers(userName) {
    clearFieldIktaeBot(userName);
    clearFieldSunata(userName);
    clearFieldMark(userName);
    clearFieldEquipmentDotTimer(userName);
    clearFieldTickEvents(userName);
    delete activeFieldChannels[userName];
}

function finishDailyDungeonState(user, outcome) {
    if (!user || !user.field || !user.field.dailyDungeon) return;
    const daily = getDailyDungeonDailyState(user);
    daily.used = true;
    daily.dungeonName = user.field.name;
    daily.outcome = outcome;
    daily.finishedAt = Date.now();
}

function leaveField(user) {
    if (!user.field || !user.field.name) return '❌ 입장 중인 필드가 없습니다.';
    if (user.field.paradise) {
        const result = paradise.finish(user);
        return result.error ? '❌ ' + result.error : '✅ ' + result.message;
    }
    if (user.field.worldBoss && user.field.skillSelecting) {
        // 스킬 선택 단계는 아직 전투 시작 전(토큰/입장 횟수 미소모)이라 언제든 취소 가능.
        // 보스가 강제 처치되어 선택도 퇴장도 못하는 '갇힘' 상태도 이 경로로 빠져나간다.
        user.field = null;
        if (user.pendingAction && user.pendingAction.type == '월드보스스킬선택') user.pendingAction = null;
        clearWorldBossSkillTimer(user.name);
        return '✅ 월드보스 입장을 취소했습니다.';
    }
    if (user.field.worldBoss) return '❌ 월드보스 전투 중에는 퇴장할 수 없습니다.';
    const fieldName = user.field.name;
    const isDailyDungeon = user.field.dailyDungeon === true;
    saveFieldCooldowns(user);
    releaseEliteEncounter(user);
    if (isDailyDungeon) finishDailyDungeonState(user, 'left');
    clearFieldRuntimeTimers(user.name);
    user.field = null;
    if (isDailyDungeon) return '✅ 일일 던전에서 퇴장했습니다.\n- ' + fieldName + '\n- 오늘은 다시 입장할 수 없습니다.';
    return '✅ 필드에서 퇴장했습니다.\n- ' + fieldName;
}

function getWorldBossChannelId(channel) {
    if (!channel) return null;
    return typeof channel.channelId != 'undefined' ? String(channel.channelId) : null;
}

function getActiveWorldBossUserInChannel(channel, currentUserName) {
    const channelId = getWorldBossChannelId(channel);
    if (!channelId) return null;
    for (const userName of Object.keys(worldBossChannels)) {
        if (currentUserName && userName == currentUserName) continue;
        if (!worldBossSkillTimers[userName]) continue;
        if (getWorldBossChannelId(worldBossChannels[userName]) == channelId) return userName;
    }
    return null;
}

function formatWorldBossChannelBusyMessage(userName) {
    return '❌ 이 채널에서는 이미 ' + userName + '님이 월드보스를 진행 중입니다.';
}

async function enterWorldBossField(user, boss, options, channel) {
    const activeUser = getActiveWorldBossUserInChannel(channel, user.name);
    if (activeUser) return formatWorldBossChannelBusyMessage(activeUser);
    ensureWorldBossRevived(boss);
    const state = getWorldBossState(boss.name);
    if (Number(state.hp || 0) <= 0) {
        const respawnAt = getWorldBossRespawnTimestamp(state);
        return '❌ ' + boss.name + '은(는) 현재 처치된 상태입니다.\n- 부활: ' + formatTimestampLocal(respawnAt);
    }
    const daily = getWorldBossDailyState(user);
    const useToken = Number(daily.count || 0) >= WORLD_BOSS_DAILY_LIMIT;
    if (useToken) {
        if (Number(daily.tokenCount || 0) >= WORLD_BOSS_VALOR_TOKEN_DAILY_LIMIT) return '❌ 오늘 사용할 수 있는 ' + WORLD_BOSS_VALOR_TOKEN_NAME + ' 한도에 도달했습니다. (' + comma(daily.tokenCount) + '/' + comma(WORLD_BOSS_VALOR_TOKEN_DAILY_LIMIT) + ')';
        const tokenId = getValorTokenItemId();
        if (tokenId == -1 || getInventoryItemCount(user, tokenId) < 1) return '❌ 오늘의 입장 횟수를 모두 사용했습니다. (' + comma(daily.count) + '/' + comma(WORLD_BOSS_DAILY_LIMIT) + ')\n- ' + WORLD_BOSS_VALOR_TOKEN_NAME + '가 있으면 추가 입장할 수 있습니다.';
    }
    const pool = (boss.skillPool || []).map(id => ({ id: Number(id), skill: getExtraSkillById(id) })).filter(entry => entry.skill);
    if (pool.length < 3) return '❌ 스킬이 부족합니다.';
    const candidates = [];
    const used = new Set();
    while (candidates.length < 3 && used.size < pool.length) {
        const idx = randomInt(0, pool.length - 1);
        if (used.has(idx)) continue;
        used.add(idx);
        candidates.push(pool[idx].id);
    }
    // 도전 기회/티켓은 선택 단계 진입 시점에 소모한다.
    // (스킬 선택 중 퇴장하거나 보스가 처치돼 입장이 취소돼도 도전 기회는 소모된 것으로 처리)
    if (useToken) {
        removeInventoryItem(user, getValorTokenItemId(), 1);
        daily.tokenCount = Number(daily.tokenCount || 0) + 1;
    } else {
        daily.count = Number(daily.count || 0) + 1;
    }
    user.field = { name: boss.name, worldBoss: true, skillSelecting: true };
    user.pendingAction = { type: '월드보스스킬선택', boss: boss.name, candidates: candidates, useToken: useToken };
    const lines = ['[ 월드보스 ] ' + boss.name];
    lines.push('HP ' + comma(Number(state.hp || 0)) + '/' + comma(Number(boss.hp || 0)));
    lines.push('', '입장 시 사용할 스킬을 선택해주세요.');
    candidates.forEach((id, i) => {
        const skill = getExtraSkillById(id);
        const star = Number(user.main_card && user.main_card.star || 0);
        lines.push('');
        const kino = Number(user.main_card?.id) === randoCharacters.KINO_ID;
        const cost = kino ? randoCharacters.mentalCost(calculateUserStats(user), skill) : Number(skill.mp_cost || 0);
        lines.push((i + 1) + '. ' + skill.name + ' [ ' + (Number(user.main_card?.id) === ehyu.CARD_ID ? 'HP' : kino ? '정신력' : 'MP') + ' ' + comma(cost) + ' ] 쿨타임 ' + (Number(skill.cooltime || 0) / 1000) + '초');
        lines.push(' ㄴ ' + formatSkillDesc(skill, star));
    });
    lines.push('', '/RPGenius 월드보스선택 [1/2/3]');
    if (useToken) lines.push('* ' + WORLD_BOSS_VALOR_TOKEN_NAME + ' 1개를 사용해 입장합니다. (' + comma(Number(daily.tokenCount || 0)) + '/' + comma(WORLD_BOSS_VALOR_TOKEN_DAILY_LIMIT) + ')');
    else lines.push('* 오늘 남은 입장: ' + comma(WORLD_BOSS_DAILY_LIMIT - Number(daily.count || 0)) + '/' + comma(WORLD_BOSS_DAILY_LIMIT));
    return lines.join('\n');
}

function confirmWorldBossSkill(user, indexArg, channel) {
    const pending = user.pendingAction;
    if (!pending || pending.type != '월드보스스킬선택') return '❌ 진행 중인 월드보스 입장이 없습니다.';
    const activeUser = getActiveWorldBossUserInChannel(channel, user.name);
    if (activeUser) {
        user.pendingAction = null;
        user.field = null;
        clearWorldBossSkillTimer(user.name);
        return formatWorldBossChannelBusyMessage(activeUser);
    }
    const index = Number(indexArg);
    if (!Number.isInteger(index) || index < 1 || index > (pending.candidates || []).length) return '❌ /RPGenius 월드보스선택 [1/2/3]';
    const skillId = Number(pending.candidates[index - 1]);
    const skill = getExtraSkillById(skillId);
    if (!skill) return '❌ 선택한 스킬 데이터를 찾을 수 없습니다.';
    const boss = findWorldBossByName(pending.boss);
    if (!boss) {
        user.pendingAction = null;
        user.field = null;
        clearWorldBossSkillTimer(user.name);
        return '❌ 월드보스 데이터를 찾을 수 없습니다. 입장이 취소되었습니다.';
    }
    ensureWorldBossRevived(boss);
    const state = getWorldBossState(boss.name);
    if (Number(state.hp || 0) <= 0) {
        user.pendingAction = null;
        user.field = null;
        clearWorldBossSkillTimer(user.name);
        return '❌ 보스가 이미 처치되었습니다. 입장이 취소되었습니다.';
    }
    // 도전 기회/티켓은 입장(스킬 선택 단계 진입) 시점에 이미 소모됨 — 여기서는 재소모하지 않는다.
    user.pendingAction = null;
    // 스킬 선택을 마친 실제 월드보스 입장을 한 번만 집계한다.
    if (boss.name === '독재자' || boss.name === '흑막') {
        const prog = getTitleProgress(user);
        const key = boss.name === '흑막' ? 'blackCurtainParticipations' : 'dictatorParticipations';
        prog[key] = Number(prog[key] || 0) + 1;
        checkAndUnlockTitles(user);
    }
    const stats = calculateUserStats(user);
    user.hp = Number(stats.hp || 0);
    user.mp = Number(stats.mp || 0);
    const passiveDamageReduction = skill.name == '000' ? Number(getSkillValue(skill, 3, 0) || 0) : 0;
    const enteredAt = Date.now();
    user.field = {
        name: boss.name,
        worldBoss: true,
        enteredAt,
        nextActionAt: 0,
        skillCooldowns: {},
        bossSkillCooldowns: {},
        bossSkillUseCounts: {},
        chosenSkillId: skillId,
        chosenSkillName: skill.name,
        buffs: {},
        karmaStack: 0,
        passiveDamageReduction: passiveDamageReduction
    };
    if (boss.pattern == 'blackCurtain') {
        user.field.blackCurtain = {
            nextDarkPulseAt: enteredAt + 2500,
            nextPercentSlashAt: enteredAt + 40000,
            curseAt: enteredAt + 80000,
            darkPulseUseCount: 0,
            damageSinceIcham: 0,
            curseApplied: false
        };
    }
    ensureFieldEquipmentDotTimer(user, channel);
    if (channel) startWorldBossSkillTimer(user, boss, channel);
    const lines = ['⚔️ 월드보스 ' + boss.name + ' 전투 시작!'];
    lines.push('- 선택 스킬: ' + skill.name);
    lines.push('- ' + boss.name + ' HP: ' + comma(Number(state.hp || 0)) + '/' + comma(Number(boss.hp || 0)));
    return lines.join('\n');
}

function forceLeaveWorldBoss(user) {
    if (!user || !user.field || !user.field.worldBoss) return;
    clearWorldBossSkillTimer(user.name);
    user.field = null;
}

function getFieldCooldowns(user) {
    if (!user.fieldCooldowns || typeof user.fieldCooldowns != 'object') user.fieldCooldowns = {};
    if (!user.fieldCooldowns.skillCooldowns || typeof user.fieldCooldowns.skillCooldowns != 'object') user.fieldCooldowns.skillCooldowns = {};
    user.fieldCooldowns.nextActionAt = Number(user.fieldCooldowns.nextActionAt || 0);
    return user.fieldCooldowns;
}

function saveFieldCooldowns(user) {
    if (!user || !user.field) return;
    const cooldowns = getFieldCooldowns(user);
    if (!user.field.dailyDungeon) cooldowns.nextActionAt = Number(user.field.nextActionAt || 0);
    cooldowns.skillCooldowns = user.field.skillCooldowns && typeof user.field.skillCooldowns == 'object' ? user.field.skillCooldowns : {};
    cooldowns.basicUntil = Number(user.field.basicUntil || 0);
}

function setFieldNextActionAt(user, nextActionAt) {
    if (!user || !user.field) return;
    user.field.nextActionAt = nextActionAt;
    if (!user.field.dailyDungeon) getFieldCooldowns(user).nextActionAt = nextActionAt;
}

function getActiveDailyDungeonEffects(user, now) {
    if (!user || !user.field || !user.field.dailyDungeon) return [];
    if (!Array.isArray(user.field.dailyEffects)) {
        const legacyEffect = user.field.dailyEffect;
        user.field.dailyEffects = legacyEffect && legacyEffect.type
            ? [{ type: legacyEffect.type, expiresAt: Number(legacyEffect.expiresAt || 0) }]
            : [];
        delete user.field.dailyEffect;
    }
    const timestamp = typeof now == 'undefined' ? Date.now() : Number(now);
    user.field.dailyEffects = user.field.dailyEffects.filter(effect => effect && effect.type && timestamp < Number(effect.expiresAt || 0));
    return user.field.dailyEffects;
}

function getActiveDailyDungeonEffect(user, now) {
    const effects = getActiveDailyDungeonEffects(user, now);
    return effects.length > 0 ? effects[effects.length - 1] : null;
}

function getFieldActionCooldownMs(user, now) {
    const base = getActiveDailyDungeonEffects(user, now).some(effect => effect.type == 'punch') ? 1000 : randomInt(2000, 3000);
    // 천상 결투 신청의 가속(10초) 동안에는 다 줄인 행동 쿨타임이 다시 절반이 된다.
    return Math.round(Math.max(500, base - ilionCards.actionReduction({ ilion: Number(user.main_card?.id) === ilionCards.CARD_ID }, user.field, now) - Number(calculateCardSlotEffects(user).actionCooldownFlat || 0) * 1000 - paradisePrism.actionReduction(user)) * paradisePrism.actionMultiplier(user, now) * berserk.actionRate(user.field, now));
}

function setNextFieldActionAt(user) {
    if (user.autoPotion?.hp?.enabled || user.autoPotion?.mp?.enabled) applyAutoPotion(user, calculateUserStats(user), null);
    const now = Date.now();
    setFieldNextActionAt(user, now + getFieldActionCooldownMs(user, now));
}

function tryActivateDailyDungeonEffect(user, now, rng) {
    if (!user || !user.field || !user.field.dailyDungeon) return null;
    const effects = getActiveDailyDungeonEffects(user, now);
    const random = typeof rng == 'function' ? rng : Math.random;
    if (random() >= DAILY_DUNGEON_EFFECT_CHANCE) return null;
    const timestamp = typeof now == 'undefined' ? Date.now() : Number(now);
    const index = Math.min(DAILY_DUNGEON_EFFECTS.length - 1, Math.floor(random() * DAILY_DUNGEON_EFFECTS.length));
    const effect = { type: DAILY_DUNGEON_EFFECTS[index], expiresAt: timestamp + DAILY_DUNGEON_EFFECT_DURATION_MS };
    effects.push(effect);
    return effect;
}

function applyDailyDungeonEffectToAttack(user, extra, actionType) {
    if (!user || !user.field || !user.field.dailyDungeon) return;
    if (actionType != 'basic' && actionType != 'skill') return;
    if (extra && (extra.isBotAutoAttack || extra.summonAttack || extra.dotAttack)) return;
    const now = Date.now();
    const activatedEffect = tryActivateDailyDungeonEffect(user, now);
    const effects = getActiveDailyDungeonEffects(user, now);
    if (effects.length == 0) return;
    if (activatedEffect) {
        const notice = activatedEffect.type == 'fever'
            ? '🔥 피버타임! 10초간 최종 피해 +300%'
            : activatedEffect.type == 'punch'
                ? '🥊 펀치타임! 10초간 행동 쿨타임 1초'
                : '🎯 히트타임! 10초간 추가 피해 +200%';
        extra.notice = (extra.notice ? extra.notice + ' / ' : '') + notice;
    }
    effects.forEach(effect => {
        if (effect.type == 'fever') extra.finalDamageBonus = Number(extra.finalDamageBonus || 0) + 3;
        if (effect.type == 'hit') extra.extraDamageBonus = Number(extra.extraDamageBonus || 0) + 2;
    });
}

function getFieldBuffs(user) {
    if (!user.field || typeof user.field != 'object') return {};
    if (!user.field.buffs || typeof user.field.buffs != 'object') user.field.buffs = {};
    return user.field.buffs;
}

// 시벌론 상태: 일반 공격 쿨타임 0.5초 (만료는 lazy 체크)
function isSivalonActive(user) {
    return !!(user.field && user.field.sivalon && Date.now() < Number(user.field.sivalon.expired_at || 0));
}

// 건력 상태: 최대 HP 봉인 + 받는 피해 감소 + 공격력 증가 (만료는 lazy 체크)
function getGunryeokState(user) {
    const state = user.field && user.field.gunryeok;
    return state && Date.now() < Number(state.expired_at || 0) ? state : null;
}

function getActiveFieldDamageReduction(user) {
    const gunryeok = getGunryeokState(user);
    const gunryeokReduction = gunryeok ? Number(gunryeok.dmgReduce || 0) : 0;
    const buffs = getFieldBuffs(user);
    const buff = buffs.receivedDamageReduction;
    if (!buff || Number(buff.expired_at || 0) <= Date.now()) {
        if (buffs.receivedDamageReduction) delete buffs.receivedDamageReduction;
        return gunryeokReduction;
    }
    return Number(buff.value || 0) + gunryeokReduction;
}

function getActiveFieldDamageMultiplier(user) {
    const mitigation = berserk.incoming(user.field, Date.now());
    const buffs = getFieldBuffs(user);
    const buff = buffs.receivedDamageMultiplier;
    if (!buff || Number(buff.expired_at || 0) <= Date.now()) {
        if (buffs.receivedDamageMultiplier) delete buffs.receivedDamageMultiplier;
        return mitigation;
    }
    return Math.max(0, Number(buff.value || 1)) * mitigation;
}

function getFieldShield(user, now = Date.now()) {
    const field = user && user.field;
    if (!field) return null;
    combatShields.layers(field, field.shield && { amount: field.shield.amount, expiresAt: field.shield.expired_at });
    combatShields.expire(field, now);
    const shield = combatShields.summary(field, now);
    field.shield = shield.amount > 0 ? { amount: shield.amount, expired_at: shield.expiresAt } : null;
    return field.shield;
}

function grantFieldShield(user, source, shield) {
    getFieldShield(user);
    combatShields.grant(user.field, { source, caster: user.name, amount: shield.amount, expiresAt: shield.expired_at });
    return getFieldShield(user);
}

function getFieldShieldView(user, stats) {
    if (!user.field || (stats || calculateUserStats(user)).disableShield) return { shield: 0, shieldLayers: [] };
    const summary = getFieldShield(user);
    return { shield: Number(summary?.amount || 0), shieldLayers: combatShields.active(user.field, Date.now()).map(({ amount, expiresAt }) => ({ amount, expiresAt })) };
}

function applyFieldShieldAbsorption(user, damage, lines) {
    const stats = calculateUserStats(user);
    if (stats.disableShield) {
        if (user.field) { user.field.shieldLayers = []; user.field.shield = null; }
        return damage;
    }
    if (!getFieldShield(user)) return damage;
    const result = combatShields.absorb(user.field, damage);
    if (result.broken.length && stats.equipment181?.['금 간 새벽'] >= 3) getEquipmentCombatState(user).dawnBrokenUntil = Date.now() + gear181.duration(stats, 4);
    const shield = getFieldShield(user);
    if (lines && result.absorbed > 0) lines.push('🛡 보호막이 ' + combatAmounts.exact(Math.round(result.absorbed)) + ' 피해를 흡수했습니다! (잔여 ' + comma(Math.round(shield && shield.amount || 0)) + ')');
    return result.damage;
}

function getEliteState(fieldName) {
    if (!eliteFieldStates[fieldName]) eliteFieldStates[fieldName] = { owner: null, defeatedAt: 0 };
    return eliteFieldStates[fieldName];
}

let eliteStatePersistTimer = null;
function persistEliteState() {
    if (eliteStatePersistTimer) return;
    eliteStatePersistTimer = setTimeout(() => {
        eliteStatePersistTimer = null;
        saveRpgeniusDataEntry('EliteState', eliteFieldStates).catch(e => console.error('EliteState 저장 실패:', e.message));
    }, 1000);
}

function releaseEliteEncounter(user) {
    if (!user || !user.field || !user.field.name) return;
    const state = getEliteState(user.field.name);
    if (state.owner == user.name) { state.owner = null; persistEliteState(); }
}

function getExtraSkills() {
    return readJson(EXTRA_SKILLS_PATH, []);
}

function getExtraSkillById(id) {
    const skills = getExtraSkills();
    return skills[Number(id)] || null;
}

function findExtraSkillIdByName(name) {
    const skills = getExtraSkills();
    const idx = skills.findIndex(skill => skill && skill.name == name);
    return idx == -1 ? null : idx;
}

function getWorldBossList() {
    return readJson(WORLD_BOSS_PATH, []);
}

function findWorldBossByName(name) {
    return getWorldBossList().find(boss => boss && boss.name == name) || null;
}

function getWorldBossState(bossName) {
    if (!worldBossStates[bossName]) {
        const boss = findWorldBossByName(bossName);
        const now = Date.now();
        worldBossStates[bossName] = {
            hp: boss ? Number(boss.hp || 0) : 0,
            revivedAt: now,
            defeatedAt: 0,
            defeatedBy: null,
            contributions: {},
            claimedRewards: {},
            rankRewards: {},
            rankRewardsDistributed: false
        };
    }
    const state = worldBossStates[bossName];
    if (!state.contributions || typeof state.contributions != 'object') state.contributions = {};
    if (!state.claimedRewards || typeof state.claimedRewards != 'object') state.claimedRewards = {};
    if (!state.rankRewards || typeof state.rankRewards != 'object') state.rankRewards = {};
    if (typeof state.rankRewardsDistributed == 'undefined') state.rankRewardsDistributed = false;
    if (!state.revivedAt && Number(state.hp || 0) > 0) state.revivedAt = Date.now();
    // A character rename must keep past damage and claims under the same character.
    for (const field of ['contributions', 'claimedRewards', 'rankRewards']) {
        for (const [name, value] of Object.entries(state[field])) {
            const current = userCacheById.get(userIdByName.get(name))?.raw.name;
            if (!current || current === name) continue;
            if (field === 'contributions') state[field][current] = Number(state[field][current] || 0) + Number(value || 0);
            else if (field === 'claimedRewards') state[field][current] = Math.max(Number(state[field][current] || 0), Number(value || 0));
            else state[field][current] ||= value;
            delete state[field][name];
        }
    }
    return state;
}

let worldBossStatePersistTimer = null;
function persistWorldBossState() {
    if (worldBossStatePersistTimer) return;
    worldBossStatePersistTimer = setTimeout(() => {
        worldBossStatePersistTimer = null;
        saveRpgeniusDataEntry('WorldBossState', worldBossStates).catch(e => console.error('WorldBossState 저장 실패:', e.message));
    }, 1000);
}

function getWorldBossRespawnTimestamp(state) {
    if (!state || !state.defeatedAt) return 0;
    const defeated = new Date(Number(state.defeatedAt));
    const respawnDate = new Date(defeated.getTime() + 9 * 60 * 60 * 1000);
    respawnDate.setUTCDate(respawnDate.getUTCDate() + 1);
    respawnDate.setUTCHours(18, 0, 0, 0);
    return respawnDate.getTime() - 9 * 60 * 60 * 1000;
}

function forceDefeatExpiredWorldBoss(boss) {
    const state = getWorldBossState(boss.name);
    if (Number(state.hp || 0) <= 0) return state;
    if (!state.revivedAt) state.revivedAt = Date.now();
    if (Date.now() < Number(state.revivedAt || 0) + WORLD_BOSS_FORCE_DEFEAT_MS) return state;
    state.hp = 0;
    state.defeatedAt = Date.now();
    state.defeatedBy = '시간 초과';
    persistWorldBossState();
    return state;
}

function isWorldBossAlive(boss) {
    forceDefeatExpiredWorldBoss(boss);
    const state = getWorldBossState(boss.name);
    if (Number(state.hp || 0) > 0) return true;
    return Date.now() >= getWorldBossRespawnTimestamp(state);
}

function ensureWorldBossRevived(boss) {
    const state = getWorldBossState(boss.name);
    forceDefeatExpiredWorldBoss(boss);
    if (Number(state.hp || 0) > 0) return state;
    if (Date.now() < getWorldBossRespawnTimestamp(state)) return state;
    state.hp = Number(boss.hp || 0);
    state.revivedAt = Date.now();
    state.defeatedAt = 0;
    state.defeatedBy = null;
    state.contributions = {};
    state.claimedRewards = {};
    state.rankRewards = {};
    state.rankRewardsDistributed = false;
    persistWorldBossState();
    return state;
}

function getWorldBossContributionRanking() {
    const totals = {};
    getWorldBossList().forEach(boss => {
        forceDefeatExpiredWorldBoss(boss);
        const state = getWorldBossState(boss.name);
        Object.entries(state.contributions || {}).forEach(([name, damage]) => {
            const value = Number(damage || 0);
            if (value <= 0) return;
            const currentName = userCacheById.get(userIdByName.get(name))?.raw.name || name;
            totals[currentName] = Number(totals[currentName] || 0) + value;
        });
    });
    return Object.entries(totals)
        .map(([name, value]) => ({ name, value }))
        .filter(entry => Number(entry.value || 0) > 0)
        .sort((a, b) => Number(b.value || 0) - Number(a.value || 0) || a.name.localeCompare(b.name, 'ko-KR'))
        .map((entry, i) => ({ rank: i + 1, name: entry.name, value: Math.round(Number(entry.value || 0)) }));
}

function getWorldBossDailyState(user) {
    const today = getKoreanDateKey(new Date());
    if (!user.worldBossDaily || user.worldBossDaily.date != today) user.worldBossDaily = { date: today, count: 0, tokenCount: 0 };
    user.worldBossDaily.tokenCount = Number(user.worldBossDaily.tokenCount || 0);
    return user.worldBossDaily;
}

function getValorTokenItemId() {
    const items = getDataCache('Item', []);
    return items.findIndex(item => item && item.name == WORLD_BOSS_VALOR_TOKEN_NAME);
}

function grantWorldBossRewardItems(user, rewardItems, lines) {
    const items = getDataCache('Item', []);
    let granted = 0;
    (rewardItems || []).forEach(it => {
        const count = rollCount(it.count);
        if (count <= 0) return;
        if (it.type == '골드') {
            user.gold = Number(user.gold || 0) + count;
            if (lines) lines.push('- 🪙 ' + comma(count));
            granted++;
            return;
        }
        if (it.type == '가넷') {
            user.garnet = Number(user.garnet || 0) + count;
            if (lines) lines.push('- 💠 ' + comma(count));
            granted++;
            return;
        }
        if (it.type == '아이템') {
            const itemId = typeof it.item_name == 'string'
                ? items.findIndex(item => item && item.name == it.item_name)
                : Number(it.item_id);
            const item = items[itemId];
            if (!item) {
                if (lines) lines.push('- (아이템 누락) item_id=' + itemId);
                return;
            }
            const result = grantItemReward(user, itemId, count);
            if (lines) lines.push(...formatItemReward(result));
            granted++;
        }
    });
    return granted;
}

function grantWorldBossThresholdRewards(user, boss, state, lines, title) {
    const contributed = Number(state.contributions && state.contributions[user.name] || 0);
    if (contributed <= 0) return 0;
    const claimedMax = Number(state.claimedRewards && state.claimedRewards[user.name] || 0);
    const newRewards = (boss.rewards || []).filter(r => Number(r.threshold || 0) > claimedMax && contributed >= Number(r.threshold || 0));
    if (newRewards.length == 0) return 0;
    if (lines && title) {
        lines.push('', title);
        lines.push('- 누적 피해: ' + comma(contributed));
    }
    let highestThreshold = claimedMax;
    let granted = 0;
    newRewards.forEach(reward => {
        granted += grantWorldBossRewardItems(user, reward.items || [], lines);
        if (Number(reward.threshold || 0) > highestThreshold) highestThreshold = Number(reward.threshold || 0);
    });
    state.claimedRewards[user.name] = highestThreshold;
    persistWorldBossState();
    return granted;
}

function getWorldBossRankRewardForRank(boss, rank) {
    return (boss.rankRewards || []).filter(reward => {
        if (!reward) return false;
        if (typeof reward.rank != 'undefined') return Number(reward.rank) == Number(rank);
        const minRank = Number(reward.minRank || reward.from || 0);
        const maxRank = Number(reward.maxRank || reward.to || minRank);
        return minRank > 0 && rank >= minRank && rank <= maxRank;
    });
}

async function grantWorldBossRankRewards(defeater, boss, state, lines) {
    if (state.rankRewardsDistributed) return 0;
    const rankings = Object.entries(state.contributions || {})
        .map(([name, value]) => ({ name, value: Number(value || 0) }))
        .filter(entry => entry.value > 0)
        .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'ko-KR'))
        .map((entry, i) => Object.assign(entry, { rank: i + 1 }));
    let grantedUsers = 0;
    for (const entry of rankings) {
        const rewards = getWorldBossRankRewardForRank(boss, entry.rank);
        if (rewards.length == 0) continue;
        const target = entry.name == defeater.name ? defeater : await getRPGUserByName(entry.name);
        if (!target) continue;
        const rewardLines = [];
        let granted = 0;
        rewards.forEach(reward => { granted += grantWorldBossRewardItems(target, reward.items || [], rewardLines); });
        if (granted <= 0) continue;
        if (!state.rankRewards) state.rankRewards = {};
        state.rankRewards[entry.name] = { rank: entry.rank, damage: Math.round(entry.value), rewardedAt: Date.now() };
        if (target !== defeater) await target.save();
        if (entry.name == defeater.name && lines) {
            lines.push('', '[ 월드보스 딜기여 랭킹 보상 ]');
            lines.push('- 순위: ' + entry.rank + '위 / 피해: ' + comma(entry.value));
            rewardLines.forEach(line => lines.push(line));
        }
        grantedUsers++;
    }
    if (grantedUsers > 0) {
        state.rankRewardsDistributed = true;
        persistWorldBossState();
    }
    return grantedUsers;
}

function tryEncounterElite(user, dungeon, lines) {
    if (!dungeon.elite || !user.field || user.field.elite) return;
    if (Number(user.field.killCount || 0) < ELITE_KILL_REQUIREMENT) return;
    const state = getEliteState(dungeon.name);
    if (state.owner || Date.now() - Number(state.defeatedAt || 0) < ELITE_RESPAWN_COOLDOWN) return;
    if (Math.random() >= ELITE_ENCOUNTER_RATE) return;
    state.owner = user.name;
    persistEliteState();
    const eliteName = startFieldElite(user.field, dungeon);
    lines.push('', '⚠️ 엘리트 몬스터 조우!');
    lines.push('- ' + eliteName + '이(가) 나타났습니다!');
}

function applyEliteReward(user, dungeon, slotEffects, extra, lines) {
    const items = getDataCache('Item', []);
    const stats = calculateUserStats(user);
    const rewardLines = [];
    let levelUps = 0;
    const levelMultiplier = getLevelExpMultiplier(user.level, dungeon.requireLevel);
    const rare = dungeon.elite.name === clockMaster.name;
    (dungeon.elite.reward || []).forEach(reward => {
        if (rare && reward.type === '장신구') return;
        const dropMultiplier = reward.type == '장신구' ? 1 : levelMultiplier;
        if (reward.roll != null && Math.random() >= Number(reward.roll || 0) * dropMultiplier) return;
        const count = rollCount(reward.count);
        if (reward.type == '경험치') {
            const amount = applyLowLevelExpBonus(user, applyPrestigeExpBonus(user, Math.round(count * levelMultiplier * (1 + Number(slotEffects.expBonus || 0) + Number(stats.exp || 0) + getExpPotionBonus(user)))));
            levelUps += addExperience(user, amount);
            rewardLines.push('- XP ' + comma(amount));
            return;
        }
        if (reward.type == '골드') {
            const baseGold = (count + Number(stats.plusGold || 0)) * levelMultiplier;
            const amount = capHuntingGold(user, baseGold, Math.round(baseGold * (1 + Number(slotEffects.goldBonus || 0) + Number(extra && extra.goldBonus || 0) + Number(stats.gold || 0) + (user.jobPrestige === true ? 0.05 : 0) + getGoldPotionBonus(user))));
            user.gold = Number(user.gold || 0) + amount;
            rewardLines.push('- 🪙 ' + comma(amount));
            return;
        }
        if (reward.type == '아이템') {
            const itemId = Number.isInteger(reward.item_id) ? reward.item_id : items.findIndex(item => item && item.name == reward.item_name);
            if (!items[itemId]) { rewardLines.push('- 보상 아이템 설정 필요: ' + String(reward.item_name || reward.item_id)); return; }
            rewardLines.push(...formatItemReward(grantItemReward(user, itemId, count)));
        }
        if (reward.type == '장신구') {
            const accessories = getDataCache('Equipment', {}).accessory || [];
            const id = accessories.findIndex(item => item && item.name == reward.accessory_name);
            if (id < 0) { rewardLines.push('- 보상 장신구 설정 필요: ' + reward.accessory_name); return; }
            for (let i = 0; i < count; i++) addEquipmentInventory(user, 'accessory', id);
            rewardLines.push('- <' + accessories[id].rarity + '> ' + accessories[id].name + ' x' + comma(count));
        }
    });
    if (rare) grantHellEquipment(user, pickHellRarity(clockMaster.equipment), rewardLines, null, randolandHell.equipmentLevel);
    lines.push('', '[ 엘리트 처치 보상 ]');
    if (rewardLines.length > 0) rewardLines.forEach(line => lines.push(line));
    else lines.push('- 없음');
    if (levelUps > 0) lines.push('- 레벨업! Lv. ' + user.level);
}

// 나인 멘스 모리스: 명중 1회당 중첩 1 (연격 각각), 최대 9
function applyNmmStackGain(user, extra, hitResult) {
    if (!extra || !extra.buildNmmStack || !user || !user.field) return;
    const hits = Math.max(1, Number(hitResult && hitResult.attackUnitCount || 1));
    user.field.nmmStacks = Math.min(9, Number(user.field.nmmStacks || 0) + hits * (extra.isBasic && berserk.active(user.field, '악몽', Date.now()) ? 3 : 1));
}

// 10번째 공격마다 공격력 증가: 이번 행동에서 실제로 발생한 히트 수만큼 카운터를 전진시켜 저장
function applyTenthAtkCounter(user, extra, hitResult) {
    if (!extra || typeof extra.tenthAtkStart == 'undefined' || !user || !user.field) return;
    const hits = Math.max(1, Number(hitResult && hitResult.attackUnitCount || 1));
    user.field.attackCount = Number(extra.tenthAtkStart || 0) + hits;
}

function buildEliteHuntResult(user, dungeon, rawDamage, extra) {
    if (user.field?.paradise) return buildParadiseHuntResult(user, rawDamage, extra || {});
    const stats = calculateUserStats(user);
    cardAwakening.prepareAttack(stats, user.field, user.field && user.field.elite || user.field, extra, extra && extra.awakeningAttackKind || (extra && extra.isBasic ? 'basic' : 'skill'), Date.now());
    applyPetRegen(user, stats, null);
    const slotEffects = calculateCardSlotEffects(user);
    const elite = getCombatStats(dungeon.elite);
    const isHell = !!(user.field && user.field.hell);
    const currentHp = Math.min(Number(user.field.elite && user.field.elite.hp || elite.hp || 0), Number(elite.hp || 0));
    const damageWithEliteBonus = extra && extra.precalculatedDamage ? Number(rawDamage || 0) : Number(rawDamage || 0) * (1 + Number(stats.eliteDmg || 0));
    const eliteExtra = Object.assign({}, extra, { finalDamageBonus: Number(extra && extra.finalDamageBonus || 0) + getManaResonanceBonus(user, stats) });
    // '월도랜드' 필드 공격 시 추가 피해
    if (user.field && /월도랜드/.test(String(user.field.name || ''))) eliteExtra.extraDamageBonus = Number(eliteExtra.extraDamageBonus || 0) + Number(stats.waldolandDmg || 0);
    // 공격 시 방어력 감소(flat)
    const eliteDef = Math.max(0, Number(elite.def || 0) - Number(stats.atkDefReduce || 0));
    const hitResult = calculateAttackHitResult(damageWithEliteBonus, eliteDef, (eliteExtra && eliteExtra.pnt || stats.pnt) + Number(eliteExtra.pntBonus || 0), stats, slotEffects, eliteExtra, elite);
    applyNmmStackGain(user, extra, hitResult);
    applyTenthAtkCounter(user, extra, hitResult);
    const finalDamage = hitResult.finalDamage;
    queueBlackShadow(user, extra, finalDamage);
    recordFieldJudgmentDamage(user, eliteExtra, finalDamage);
    let remainHp = Math.max(0, currentHp - finalDamage);
    const executedByTaxationGun = remainHp > 0 && Number(elite.hp || 0) > 0 && remainHp / Number(elite.hp || 0) < TAXATION_GUN_EXECUTE_THRESHOLD && hasActiveSupportEquipment(user, TAXATION_GUN_NAME);
    if (executedByTaxationGun) remainHp = 0;
    if (user.field.rage?.name) berserk.onHit(user.field, extra || {}, hitResult?.finalDamage ?? finalDamage, hitResult?.criticalCount, getFieldBerserkTarget(user.field, extra?.combatTargetKey), user.field.skillCooldowns, Date.now());
    randoCharacters.onHit(stats, user.field, hitResult.hitCount, extra || {}, remainHp === 0 ? 1 : 0, Date.now());
    const maxHp = Number(stats.hp || 0);
    const lines = hitResult.hitCount > 1 || hasSeparateDamageComponents(hitResult)
        ? formatHitDetailLines(hitResult, '⚔️ ' + elite.name + '에게 ', '피해를 입혔습니다!')
        : [(hitResult.hitDetails[0] && hitResult.hitDetails[0].isTenthAtk ? '✨ ' : '') + '⚔️ ' + elite.name + '에게 ' + combatAmounts.exact(finalDamage) + (hitResult.destinyDamageCount > 0 ? ' 운명' : '') + (hitResult.criticalCount > 0 ? ' 치명타 ' : ' ') + '피해를 입혔습니다!'];
    if (extra && extra.notice) lines.push('- ' + extra.notice);
    if (extra && extra.shieldNotice) lines.push('- ' + extra.shieldNotice);
    if (extra && typeof extra.mpCost != 'undefined') lines.push('- ' + (extra.resourceLabel || 'MP') + ' ' + comma(extra.mpCost) + ' 소모 (' + comma(extra.mpAfter) + '/' + comma(extra.maxMp) + ')');
    if (!(extra && (extra.summonAttack || extra.dotAttack || extra.isBotAutoAttack))) applyAttackPotentialRecovery(user, stats, lines); // 소환수/지속피해 틱 제외 (파티와 동일: 본인 공격에만)
    if (extra && Number(extra.lifeStealFromPreMitigation || 0) > 0) applyFlatSkillRecovery(user, maxHp, damageWithEliteBonus * Number(extra.lifeStealFromPreMitigation || 0), stats, lines);
    if (extra && Number(extra.skillHpRecovery || 0) > 0) applyFlatSkillRecovery(user, maxHp, Number(extra.skillHpRecovery || 0), stats, lines);
    if (extra && Number(extra.skillMpRecovery || 0) > 0) applySkillMpRecovery(user, Number(stats.mp || 0), Number(extra.skillMpRecovery || 0), stats, lines);
    if (!extra || !extra.skipPassiveMpRecovery) {
        const passiveMp = getPassiveMpRecovery(user);
        if (passiveMp > 0) applySkillMpRecovery(user, Number(stats.mp || 0), passiveMp, stats, lines);
    }
    if (executedByTaxationGun) lines.push('- ❌ ' + TAXATION_GUN_NAME + ' 효과: ' + elite.name + ' 처형!');
    const finishEliteKill = () => {
        lines.push('- ' + elite.name + ' 처치!');
        recordQuestEvent(user, 'eliteKill', { field: dungeon.name });
        applySkillRecovery(user, maxHp, extra, lines);
        if (isHell) {
            // 헬 필드는 엘리트 처치 후 기둥 페이즈로 전환
            user.field.phase = 'pillar';
            user.field.elite = null;
            user.field.pillarHp = HELL_PILLAR_MAX_HP;
            lines.push('', '🏛️ 기둥이 나타났습니다.');
        } else {
            applyEliteReward(user, dungeon, slotEffects, extra, lines);
            const state = getEliteState(dungeon.name);
            state.owner = null;
            state.defeatedAt = Date.now();
            persistEliteState();
            user.field.elite = null;
            delete user.field.eliteVariant;
        }
        if (!(extra && extra.isBotAutoAttack)) setNextFieldActionAt(user);
        return lines.join('\n');
    };
    if (remainHp <= 0) return finishEliteKill();
    user.field.elite.hp = remainHp;
    lines.push('- ' + elite.name + ' HP: ' + comma(remainHp) + '/' + comma(elite.hp));
    const avoided = Number(stats.avd || 0) > 0 && Math.random() < Number(stats.avd);
    const monsterHitResult = avoided ? null : calculateMonsterAttackHitResult(elite, stats, slotEffects, extra);
    let fieldDamage = avoided ? 0 : monsterHitResult.finalDamage;
    if (extra && extra.summonAttack) fieldDamage = 0; // 소환수 자동공격은 몬스터 반격을 유발하지 않음
    const beforeHp = typeof user.hp == 'undefined' ? maxHp : Number(user.hp || 0);
    
    if (user.field.iktaeBot && user.field.iktaeBot.hp > 0 && Date.now() < user.field.iktaeBot.expired_at) {
        if (extra && extra.isBotAutoAttack) {
            user.field.iktaeBot.hp -= fieldDamage;
            lines.push('- 익테봇 체력: ' + comma(user.field.iktaeBot.hp) + '(-' + comma(fieldDamage) + ')');
            fieldDamage = 0;
            if (user.field.iktaeBot.hp <= 0) {
                user.field.iktaeBot = null;
                lines.push('💥 익테봇이 파괴되었습니다!');
                clearFieldIktaeBot(user.name);
            }
        } else {
            const absorb = Math.round(fieldDamage * 0.3);
            fieldDamage -= absorb;
            user.field.iktaeBot.hp -= absorb;
            lines.push('🤖 익테봇이 피해를 대신 받았습니다!\n- 익테봇 체력: ' + comma(user.field.iktaeBot.hp) + '(-' + comma(absorb) + ')');
            if (user.field.iktaeBot.hp <= 0) {
                user.field.iktaeBot = null;
                lines.push('💥 익테봇이 파괴되었습니다!');
                clearFieldIktaeBot(user.name);
            }
        }
    }

    fieldDamage = consumeNextDamageReduction(user, fieldDamage);
    if (isAwakeningInvincible(user.name, stats)) fieldDamage = 0;
    fieldDamage = applyFieldShieldAbsorption(user, fieldDamage, lines);
    user.hp = resolveAwakeningHp(user.name, stats, beforeHp, berserk.survive(user.field, Math.max(0, beforeHp - fieldDamage), Date.now()));
    if (user.hp !== Math.max(0, beforeHp - fieldDamage)) fieldDamage = Math.max(0, beforeHp - user.hp);
    let eliteDefeatedByThorns = false;
    if (avoided) lines.push('💨 ' + elite.name + '의 공격을 회피했습니다!');
    else {
        const hitLines = monsterHitResult.hitCount > 1 || hasSeparateDamageComponents(monsterHitResult)
            ? formatHitDetailLines(monsterHitResult, '❗ ' + elite.name + '에게 ', '피해를 입었습니다!')
            : ['❗ ' + elite.name + '에게 ' + combatAmounts.exact(fieldDamage) + (monsterHitResult.criticalCount > 0 ? ' 치명타 ' : ' ') + '피해를 입었습니다!'];
        // 가시 반사: 받은 반격 히트 하나하나에 대해 개별적으로 반사 (몰아서 한 번에 계산하지 않음)
        hitLines.forEach(hitLine => {
            lines.push(hitLine);
            if (eliteDefeatedByThorns || fieldDamage <= 0 || !user.field.elite) return;
            const thornsReflect = applyDamageVariance(getThornsReflect(user, stats));
            if (thornsReflect <= 0) return;
            tcgEquipment.record(getEquipmentCombatState(user), '가시');
            if (user.hp > 0) tcgEquipment.outsideAttack(getEquipmentCombatState(user), extra => activateFieldTcg(user, extra));
            user.field.elite.hp = Math.max(0, user.field.elite.hp - thornsReflect);
            lines.push('💥 가시 반사로 ' + elite.name + '에게 ' + combatAmounts.exact(thornsReflect) + ' 피해를 입혔습니다!');
            lines.push('- ' + elite.name + ' HP: ' + comma(user.field.elite.hp) + '/' + comma(elite.hp));
            if (user.field.elite.hp <= 0) eliteDefeatedByThorns = true;
        });
    }
    if (eliteDefeatedByThorns) return finishEliteKill();
    applyDamageTakenSlotRecovery(user, maxHp, fieldDamage, slotEffects, stats, lines);
    applySkillRecovery(user, maxHp, extra, lines);
    if (user.hp <= 0) {
        user.hp = 1;
        saveFieldCooldowns(user);
        releaseEliteEncounter(user);
        clearFieldRuntimeTimers(user.name);
        user.field = null;
        lines.push('- 남은 체력: 1/' + comma(maxHp));
        lines.push('', isHell ? '💀 보상을 획득하지 못하고 퇴장했습니다. 소모한 헬 초대장은 반환되지 않습니다.' : '💀 보상을 획득하지 못하고 필드에서 퇴장했습니다.');
        return lines.join('\n');
    }
    tryLowHpEquipmentEffects(user, maxHp, lines);
    lines.push('- 남은 체력: ' + comma(user.hp) + '/' + comma(maxHp));
    if (!(extra && extra.isBotAutoAttack)) setNextFieldActionAt(user);
    return lines.join('\n');
}

function grantButagameFieldBonusDrops(user, dungeon, killCount, lines, rng = Math.random) {
    const granted = { invitation: 0, challenge: 0, advancedStone: 0 };
    if (!dungeon || dungeon.isHell || dungeon.worldBoss || Number(dungeon.requireLevel || 0) < 141 || Number(killCount || 0) < 1) return granted;
    const drops = [
        { key: 'invitation', name: '헬 초대장', chance: .07, count: () => Math.floor(rng() * 2) + 1, icon: '🎟️' },
        { key: 'challenge', name: '헬 도전장', chance: .04, count: () => Math.floor(rng() * 2) + 1, icon: '🎫' }
    ];
    if (dungeon.name == '부타게임' || dungeon.name == '서울오프라인') {
        drops.push({ key: 'advancedStone', name: '상급 강화석', chance: .015, count: () => 1, icon: '💎' });
    }
    drops.forEach(drop => {
        if (rng() >= drop.chance) return;
        const itemId = getItemIdByName(drop.name);
        if (itemId == -1) return;
        const count = drop.count();
        addInventoryItem(user, itemId, count);
        granted[drop.key] = count;
        lines.push('- ' + drop.icon + ' ' + drop.name + ' x' + comma(count));
    });
    return granted;
}

function rollDailyDungeonRange(value, rng) {
    if (typeof value == 'number') return Math.max(0, Math.floor(value));
    const min = Math.floor(Number(value && value.min || 0));
    const max = Math.floor(Number(value && value.max || min));
    const low = Math.min(min, max);
    const high = Math.max(min, max);
    return low + Math.floor((typeof rng == 'function' ? rng() : Math.random()) * (high - low + 1));
}

function pickDailyDungeonWeightedItem(pool, rng) {
    const entries = (pool || []).filter(entry => entry && Number(entry.weight || 0) > 0);
    const total = entries.reduce((sum, entry) => sum + Number(entry.weight || 0), 0);
    if (entries.length == 0 || total <= 0) return null;
    let roll = (typeof rng == 'function' ? rng() : Math.random()) * total;
    for (const entry of entries) {
        if (roll < Number(entry.weight || 0)) return entry;
        roll -= Number(entry.weight || 0);
    }
    return entries[entries.length - 1];
}

function rollDailyDungeonClearReward(dungeon, rng) {
    const random = typeof rng == 'function' ? rng : Math.random;
    const reward = dungeon && dungeon.dailyDungeon;
    if (!reward) return null;
    const itemCounts = {};
    (reward.items || []).forEach(item => {
        if (!item || !item.name) return;
        itemCounts[item.name] = Number(itemCounts[item.name] || 0) + rollDailyDungeonRange(item.count, random);
    });
    (reward.itemChoices || []).forEach(pool => {
        const picked = pickDailyDungeonWeightedItem(pool, random);
        if (!picked) return;
        itemCounts[picked.name] = Number(itemCounts[picked.name] || 0) + rollDailyDungeonRange(picked.count, random);
    });
    return {
        exp: Math.max(0, Math.floor(Number(reward.exp || 0))),
        gold: rollDailyDungeonRange(reward.gold, random),
        items: itemCounts,
        lucky: random() < DAILY_DUNGEON_LUCKY_CHANCE
    };
}

function grantDailyDungeonClearReward(user, dungeon, stats, slotEffects, extra, rng) {
    const rolled = rollDailyDungeonClearReward(dungeon, rng);
    if (!rolled) return { error: '❌ 일일 던전 보상 설정을 찾을 수 없습니다.' };
    const items = getDataCache('Item', []);
    const itemRewards = Object.entries(rolled.items).map(([name, count]) => ({
        name,
        count: Number(count || 0),
        id: items.findIndex(item => item && item.name == name)
    }));
    const missing = itemRewards.filter(item => item.id == -1).map(item => item.name);
    if (missing.length > 0) return { error: '❌ 일일 던전 보상 데이터를 찾을 수 없습니다.\n- ' + missing.join(', ') };
    const expBase = Math.round(rolled.exp * (1 + Number(slotEffects.expBonus || 0) + Number(stats.exp || 0) + getExpPotionBonus(user)));
    let expReward = applyLowLevelExpBonus(user, applyPrestigeExpBonus(user, expBase));
    let goldReward = Math.round(rolled.gold * (1 + Number(slotEffects.goldBonus || 0) + Number(extra && extra.goldBonus || 0) + Number(stats.gold || 0) + (user.jobPrestige === true ? 0.05 : 0) + getGoldPotionBonus(user)));
    const rewardMultiplier = rolled.lucky ? 2 : 1;
    expReward *= rewardMultiplier;
    goldReward *= rewardMultiplier;
    itemRewards.forEach(item => { item.count *= rewardMultiplier; });
    const levelUps = addExperience(user, expReward);
    user.gold = Number(user.gold || 0) + goldReward;
    const grantedItems = itemRewards.map(item => grantItemReward(user, item.id, item.count));
    const lines = ['🎉 일일 던전 클리어!', '- ' + dungeon.name];
    if (rolled.lucky) lines.push('', '🍀 럭키 타임! 클리어 보상을 2배로 획득합니다!');
    lines.push('', '[ 클리어 보상 ]', '- XP ' + comma(expReward), '- 🪙 ' + comma(goldReward));
    grantedItems.forEach(result => lines.push(...formatItemReward(result)));
    if (levelUps > 0) lines.push('- 레벨업! Lv. ' + user.level);
    saveFieldCooldowns(user);
    finishDailyDungeonState(user, 'cleared');
    midnightPost.recordProgress(user, getDataCache('MidnightPost'), getKoreanDateKey(new Date()), 0, true);
    getDailyDungeonDailyState(user).clearReward = {
        exp: expReward, gold: goldReward, lucky: rolled.lucky,
        items: grantedItems.map(({ name, count, itemId, discarded, converted, cards }) => ({
            name, count, itemId, discarded, ...(converted ? { cards } : {})
        }))
    };
    clearFieldRuntimeTimers(user.name);
    user.field = null;
    lines.push('', '✅ 보상을 획득하고 일일 던전에서 자동 퇴장했습니다.');
    return { text: lines.join('\n'), exp: expReward, gold: goldReward, items: itemRewards, lucky: rolled.lucky };
}

function buildHuntResult(user, dungeon, rawDamage, extra) {
    if (user.field?.paradise) return buildParadiseHuntResult(user, rawDamage, extra || {});
    const isDailyDungeon = !!(user.field && user.field.dailyDungeon);
    const stats = calculateUserStats(user);
    cardAwakening.prepareAttack(stats, user.field, user.field, extra, extra && extra.awakeningAttackKind || (extra && extra.isBasic ? 'basic' : 'skill'), Date.now());
    applyPetRegen(user, stats, null);
    const slotEffects = calculateCardSlotEffects(user);
    const monster = getCombatStats(dungeon);
    const damageWithSlotBonus = extra && extra.precalculatedDamage ? Number(rawDamage || 0) : Number(rawDamage || 0) * (1 + slotEffects.damageBonus) * (1 + Number(stats.damageBonus || 0));
    const huntExtra = Object.assign({}, extra, { finalDamageBonus: Number(extra && extra.finalDamageBonus || 0) + getManaResonanceBonus(user, stats) });
    // '월도랜드' 필드 공격 시 추가 피해
    if (user.field && /월도랜드/.test(String(user.field.name || ''))) huntExtra.extraDamageBonus = Number(huntExtra.extraDamageBonus || 0) + Number(stats.waldolandDmg || 0);
    // 공격 시 방어력 감소(flat): 솔로는 단일 적이므로 유효 방어력에서 차감
    const monsterDef = Math.max(0, Number(monster.def || 0) - Number(stats.atkDefReduce || 0));
    const hitResult = calculateAttackHitResult(damageWithSlotBonus, monsterDef, (huntExtra && huntExtra.pnt || stats.pnt) + Number(huntExtra.pntBonus || 0), stats, slotEffects, huntExtra, monster);
    applyNmmStackGain(user, extra, hitResult);
    applyTenthAtkCounter(user, extra, hitResult);
    const finalDamage = hitResult.finalDamage;
    queueBlackShadow(user, extra, finalDamage);
    recordFieldJudgmentDamage(user, huntExtra, finalDamage);
    let killCount = Math.floor(finalDamage / Number(monster.hp || 1));
    const requireLevel = Number(dungeon.requireLevel || 1);
    const levelDiff = Number(user.level || 1) - requireLevel;
    const noItemDrop = levelDiff >= NO_ITEM_DROP_LEVEL_DIFF;
    const overLeveledCap = !isDailyDungeon && levelDiff >= BIG_LEVEL_DIFF_THRESHOLD;
    let killCapNote = null;
    if (overLeveledCap && killCount > BIG_LEVEL_DIFF_KILL_CAP) {
        killCount = BIG_LEVEL_DIFF_KILL_CAP;
    }
    if (isDailyDungeon) {
        const remaining = Math.max(0, DAILY_DUNGEON_KILL_TARGET - Number(user.field.killCount || 0));
        killCount = Math.min(killCount, remaining);
    }
    if (user.field.rage?.name) berserk.onHit(user.field, extra || {}, hitResult?.finalDamage ?? finalDamage, hitResult?.criticalCount, getFieldBerserkTarget(user.field, extra?.combatTargetKey), user.field.skillCooldowns, Date.now());
    randoCharacters.onHit(stats, user.field, hitResult.hitCount, extra || {}, killCount, Date.now());
    if (killCount > 0) recordQuestEvent(user, 'kill', { count: killCount, field: dungeon.name });
    const avoided = Number(stats.avd || 0) > 0 && Math.random() < Number(stats.avd);
    const monsterHitResult = avoided ? null : calculateMonsterAttackHitResult(monster, stats, slotEffects, extra);
    let fieldDamage = avoided ? 0 : monsterHitResult.finalDamage;
    if (extra && extra.summonAttack) fieldDamage = 0; // 소환수 자동공격은 몬스터 반격을 유발하지 않음
    const maxHp = Number(stats.hp || 0);
    const beforeHp = typeof user.hp == 'undefined' ? maxHp : Number(user.hp || 0);

    const lines = hitResult.hitCount > 1 || hasSeparateDamageComponents(hitResult)
        ? formatHitDetailLines(hitResult, '⚔️ ', '피해를 입혔습니다!')
        : [(hitResult.hitDetails[0] && hitResult.hitDetails[0].isTenthAtk ? '✨ ' : '') + '⚔️ ' + combatAmounts.exact(finalDamage) + (hitResult.destinyDamageCount > 0 ? ' 운명' : '') + (hitResult.criticalCount > 0 ? ' 치명타 ' : ' ') + '피해를 입혔습니다!'];

    if (user.field.iktaeBot && user.field.iktaeBot.hp > 0 && Date.now() < user.field.iktaeBot.expired_at) {
        if (extra && extra.isBotAutoAttack) {
            user.field.iktaeBot.hp -= fieldDamage;
            lines.push('- 익테봇 체력: ' + comma(user.field.iktaeBot.hp) + '(-' + comma(fieldDamage) + ')');
            fieldDamage = 0;
            if (user.field.iktaeBot.hp <= 0) {
                user.field.iktaeBot = null;
                lines.push('💥 익테봇이 파괴되었습니다!');
                clearFieldIktaeBot(user.name);
            }
        } else {
            const absorb = Math.round(fieldDamage * 0.3);
            fieldDamage -= absorb;
            user.field.iktaeBot.hp -= absorb;
            lines.push('🤖 익테봇이 피해를 대신 받았습니다!\n- 익테봇 체력: ' + comma(user.field.iktaeBot.hp) + '(-' + comma(absorb) + ')');
            if (user.field.iktaeBot.hp <= 0) {
                user.field.iktaeBot = null;
                lines.push('💥 익테봇이 파괴되었습니다!');
                clearFieldIktaeBot(user.name);
            }
        }
    }

    fieldDamage = consumeNextDamageReduction(user, fieldDamage);
    if (isAwakeningInvincible(user.name, stats)) fieldDamage = 0;
    fieldDamage = applyFieldShieldAbsorption(user, fieldDamage, lines);
    user.hp = resolveAwakeningHp(user.name, stats, beforeHp, berserk.survive(user.field, Math.max(0, beforeHp - fieldDamage), Date.now()));
    if (user.hp !== Math.max(0, beforeHp - fieldDamage)) fieldDamage = Math.max(0, beforeHp - user.hp);
    // 가시 반사: 받은 반격 히트 각각에 대해 개별적으로 반사 (몰아서 한 번에 계산하지 않음). 표시는 아래 피해 로그와 히트별로 이어붙인다.
    const thornsHitLines = [];
    if (fieldDamage > 0 && !avoided) {
        let remainingKills = isDailyDungeon
            ? Math.max(0, DAILY_DUNGEON_KILL_TARGET - Number(user.field.killCount || 0) - killCount)
            : Infinity;
        const incomingHitCount = Math.max(1, Number(monsterHitResult && monsterHitResult.hitCount || 1));
        for (let i = 0; i < incomingHitCount; i++) {
            const thornsReflect = applyDamageVariance(getThornsReflect(user, stats));
            if (thornsReflect <= 0) { thornsHitLines.push(null); continue; }
            tcgEquipment.record(getEquipmentCombatState(user), '가시');
            if (user.hp > 0) tcgEquipment.outsideAttack(getEquipmentCombatState(user), extra => activateFieldTcg(user, extra));
            const bonusKills = Math.floor(thornsReflect / Number(monster.hp || 1));
            const granted = Math.min(bonusKills, Math.max(0, remainingKills));
            killCount += granted;
            remainingKills -= granted;
            thornsHitLines.push('💥 가시 반사로 ' + comma(thornsReflect) + ' 피해 (추가 처치 ' + comma(granted) + '마리)');
        }
    }
    if (extra && extra.notice) lines.push('- ' + extra.notice);
    if (extra && extra.shieldNotice) lines.push('- ' + extra.shieldNotice);
    lines.push('- 총 ' + comma(killCount) + '마리 처치');
    if (killCapNote) lines.push(killCapNote);
    if (extra && typeof extra.mpCost != 'undefined') lines.push('- ' + (extra.resourceLabel || 'MP') + ' ' + comma(extra.mpCost) + ' 소모 (' + comma(extra.mpAfter) + '/' + comma(extra.maxMp) + ')');
    if (!(extra && (extra.summonAttack || extra.dotAttack || extra.isBotAutoAttack))) applyAttackPotentialRecovery(user, stats, lines); // 소환수/지속피해 틱 제외 (파티와 동일: 본인 공격에만)
    if (extra && Number(extra.lifeStealFromPreMitigation || 0) > 0) applyFlatSkillRecovery(user, maxHp, damageWithSlotBonus * Number(extra.lifeStealFromPreMitigation || 0), stats, lines);
    if (extra && Number(extra.skillHpRecovery || 0) > 0) applyFlatSkillRecovery(user, maxHp, Number(extra.skillHpRecovery || 0), stats, lines);
    if (extra && Number(extra.skillMpRecovery || 0) > 0) applySkillMpRecovery(user, Number(stats.mp || 0), Number(extra.skillMpRecovery || 0), stats, lines);
    if (!extra || !extra.skipPassiveMpRecovery) {
        const passiveMp = getPassiveMpRecovery(user);
        if (passiveMp > 0) applySkillMpRecovery(user, Number(stats.mp || 0), passiveMp, stats, lines);
    }
    if (avoided) lines.push('💨 필드 피해를 회피했습니다!');
    else {
        const hitLines = monsterHitResult.hitCount > 1 || hasSeparateDamageComponents(monsterHitResult)
            ? formatHitDetailLines(monsterHitResult, '❗ ', '피해를 입었습니다!')
            : ['❗ ' + combatAmounts.exact(fieldDamage) + (monsterHitResult.criticalCount > 0 ? ' 치명타 ' : ' ') + '피해를 입었습니다!'];
        hitLines.forEach((hitLine, idx) => {
            lines.push(hitLine);
            if (thornsHitLines[idx]) lines.push(thornsHitLines[idx]);
        });
    }
    applyDamageTakenSlotRecovery(user, maxHp, fieldDamage, slotEffects, stats, lines);
    applySkillRecovery(user, maxHp, extra, lines);

    if (user.hp <= 0) {
        user.hp = 1;
        saveFieldCooldowns(user);
        if (isDailyDungeon) {
            finishDailyDungeonState(user, 'failed');
        }
        clearFieldRuntimeTimers(user.name);
        user.field = null;
        lines.push('- 남은 체력: 1/' + comma(maxHp));
        lines.push('', isDailyDungeon
            ? '💀 보상을 획득하지 못하고 일일 던전에서 퇴장했습니다. 오늘은 다시 입장할 수 없습니다.'
            : '💀 보상을 획득하지 못하고 필드에서 퇴장했습니다.');
        return lines.join('\n');
    }

    tryLowHpEquipmentEffects(user, maxHp, lines);
    lines.push('- 남은 체력: ' + comma(user.hp) + '/' + comma(maxHp));

    if (isDailyDungeon) {
        if (killCount > 0) user.field.killCount = Math.min(DAILY_DUNGEON_KILL_TARGET, Number(user.field.killCount || 0) + killCount);
        const progress = Number(user.field.killCount || 0);
        lines.push('', '[ 일일 던전 진행 ]', '- ' + comma(progress) + '/' + comma(DAILY_DUNGEON_KILL_TARGET) + '마리');
        if (progress >= DAILY_DUNGEON_KILL_TARGET) {
            const clearResult = grantDailyDungeonClearReward(user, dungeon, stats, slotEffects, extra);
            if (clearResult.error) {
                lines.push('', clearResult.error);
                if (!(extra && extra.isBotAutoAttack)) setNextFieldActionAt(user);
            } else {
                lines.push('', clearResult.text);
            }
            return lines.join('\n');
        }
        if (!(extra && extra.isBotAutoAttack)) setNextFieldActionAt(user);
        return lines.join('\n');
    }

    const levelMultiplier = getLevelExpMultiplier(user.level, dungeon.requireLevel);
    if (killCount > 0) {
        user.field.killCount = Number(user.field.killCount || 0) + killCount;
        midnightPost.recordProgress(user, getDataCache('MidnightPost'), getKoreanDateKey(new Date()), killCount);
        if (dungeon.name && String(dungeon.name).includes('뉴비즈')) {
            const prog = getTitleProgress(user);
            prog.newbieKills = Math.min(1000, Number(prog.newbieKills || 0) + killCount);
            checkAndUnlockTitles(user);
        }
        let expReward = applyLowLevelExpBonus(user, applyPrestigeExpBonus(user, Math.round(Number(dungeon.reward && dungeon.reward.exp || 0) * killCount * levelMultiplier * (1 + slotEffects.expBonus + Number(stats.exp || 0) + getExpPotionBonus(user)))));
        let goldReward = 0;
        for (let i = 0; i < killCount; i++) goldReward += randomInt(Number(dungeon.reward.gold.min || 0), Number(dungeon.reward.gold.max || 0)) + Number(stats.plusGold || 0);
        const baseGold = goldReward * levelMultiplier;
        goldReward = capHuntingGold(user, baseGold, Math.round(baseGold * (1 + slotEffects.goldBonus + Number(extra && extra.goldBonus || 0) + Number(stats.gold || 0) + (user.jobPrestige === true ? 0.05 : 0) + getGoldPotionBonus(user))));
        user.gold = Number(user.gold || 0) + goldReward;
        const levelUps = addExperience(user, expReward);
        lines.push('', '[ 보상 ]');
        lines.push('- XP ' + comma(expReward));
        lines.push('- 🪙 ' + comma(goldReward));
        if (!noItemDrop) {
            const dropMultiplier = getItemDropMultiplier(stats, slotEffects);
            let stoneDropCount = 0;
            for (let i = 0; i < killCount; i++) if (Math.random() < 0.2 * dropMultiplier * levelMultiplier) stoneDropCount++;
            if (stoneDropCount > 0) {
                addInventoryItem(user, EQUIPMENT_STONE_ITEM_ID, stoneDropCount);
                lines.push('- 강화석 x' + comma(stoneDropCount));
            }
            const items = getDataCache('Item', []);
            const baitItemId = items.findIndex(item => item.name == '일반 떡밥');
            let baitDropCount = 0;
            for (let i = 0; i < killCount; i++) if (Math.random() < 0.35 * dropMultiplier * levelMultiplier) baitDropCount++;
            if (baitItemId != -1 && baitDropCount > 0) {
                addInventoryItem(user, baitItemId, baitDropCount);
                lines.push('- 일반 떡밥 x' + comma(baitDropCount));
            }
            grantButagameFieldBonusDrops(user, dungeon, killCount, lines);
        }
        if (levelUps > 0) lines.push('- 레벨업! Lv. ' + user.level);
    }

    if (killCount > 0 && !noItemDrop) {
        const dropMultiplier = getItemDropMultiplier(stats, slotEffects);
        const dropChance = 0.03 * dropMultiplier * levelMultiplier;
        if (Math.random() < dropChance) {
            const items = getDataCache('Item', []);
            const equipBoxName = Number(dungeon.requireLevel || 0) >= 71
                ? (Math.random() < 0.7 ? '중급 장비 상자' : '보조 장비 상자')
                : '장비 상자';
            const dropItemId = items.findIndex(item => item.name == equipBoxName);
            if (dropItemId != -1) {
                addInventoryItem(user, dropItemId, 1);
                lines.push('- 📦 ' + items[dropItemId].name + ' 획득!');
            }
        }
        if (Math.random() < regularCardPackBaseChance() * dropMultiplier * levelMultiplier) {
            const items = getDataCache('Item', []);
            const dropItemId = items.findIndex(item => item.name == '카드팩 상자');
            if (dropItemId != -1) {
                lines.push(...formatItemReward(grantItemReward(user, dropItemId, 1)));
            }
        }
        const patienceGem = rollAwakeningGemDrop(user, '인내의 보석', 0.001 * dropMultiplier * levelMultiplier);
        if (patienceGem) lines.push('- 💎 ' + patienceGem.name + ' 획득!');
        const rageFragment = rollAwakeningGemDrop(user, BERSERK_FRAGMENT_NAME, BERSERK_FRAGMENT_DROP_CHANCE * dropMultiplier * levelMultiplier);
        if (rageFragment) lines.push('- 💢 ' + rageFragment.name + ' 획득!');
    }

    if (!(extra && extra.isBotAutoAttack)) setNextFieldActionAt(user);
    if (killCount > 0 && !noItemDrop) tryEncounterFragment(user, dungeon, lines);
    if (killCount > 0) tryEncounterElite(user, dungeon, lines);
    return lines.join('\n');
}

function getFragmentTierForDungeon(dungeon) {
    if (!dungeon || dungeon.isHell || dungeon.worldBoss) return null;
    const lvl = Number(dungeon.requireLevel || 0);
    if (!lvl) return null;
    for (const tier of Object.keys(FRAGMENT_TIERS)) {
        const cfg = FRAGMENT_TIERS[tier];
        if (lvl >= cfg.minLevel && lvl <= cfg.maxLevel) return tier;
    }
    return null;
}

function tryEncounterFragment(user, dungeon, lines) {
    if (user.pendingFragment) return;
    const tier = getFragmentTierForDungeon(dungeon);
    if (!tier) return;
    const cfg = FRAGMENT_TIERS[tier];
    if (Math.random() >= cfg.chance) return;
    user.pendingFragment = tier;
    const autoChance = getActivePetSpecials(user).autoFragment;
    if (autoChance > 0 && Math.random() < autoChance) {
        lines.push('', '✨ ' + cfg.name + '이(가) 등장했습니다!');
        lines.push('🐾 펫 효과로 자동 사용했습니다.');
        lines.push(consumeFragment(user));
        return;
    }
    lines.push('', '✨ ' + cfg.name + '이(가) 등장했습니다!');
    lines.push('🔓 /RPGenius 편린 명령어로 사용해야 다른 명령을 사용할 수 있습니다.');
}

async function useBasicAttackInField(user, channel) {
    if (paradise.isTimedOut(user)) { paradise.advanceTime(user); return '제한 시간이 종료되어 천상에서 자동 귀환했습니다.'; }
    if (user.field?.paradise && user.paradise?.phase !== 'combat') return '❌ 낙원 화면에서 다음 선택을 완료해주세요.';
    if (user && user.name) storeFieldActionEffectIds(user.name, []);
    if (!user.field || !user.field.name) return '❌ 필드에 입장한 상태가 아닙니다.';
    if (user.field.skillSelecting) return '❌ 스킬을 먼저 선택해주세요. (/RPGenius 월드보스선택 [1/2/3])';
    if (channel) activeFieldChannels[user.name] = channel;
    if (user.field.iktaeBot) ensureFieldIktaeBotTimer(user, channel);
    if (user.field.sunata) ensureFieldSunataTimer(user, channel);
    if (user.field.mark) ensureFieldMarkTimer(user, channel);
    ensureFieldEquipmentDotTimer(user, channel);
    const now = Date.now();
    if (now < Number(user.field.nextActionAt || 0)) return '❌ 아직 행동할 수 없습니다. (' + Math.ceil((user.field.nextActionAt - now) / 1000) + '초)';
    const context = getFieldCombatContext(user);
    if (context.error) return context.error;
    if (context.type == 'worldBoss') ensureWorldBossSkillTimer(user, channel);
    const stats = calculateUserStats(user);
    const slotEffects = calculateCardSlotEffects(user);
    if (stats.kino && user.field.kino.exhausted) return '❌ 정신력이 30까지 회복될 때까지 전투불능 상태입니다.';
    if (stats.wonyoddi && now < Number(user.field.basicUntil || 0)) return '❌ 일반 공격 쿨타임입니다. (' + ((user.field.basicUntil - now) / 1000).toFixed(1) + '초)';
    if (stats.wonyoddi) user.field.basicUntil = now + randoCharacters.basicCooldown(stats, user.field, slotEffects, getFieldActionCooldownMs(user, now));
    const buffs = getFieldBuffs(user);
    const isHellPillar = context.type == 'hell' && context.phase == 'pillar';
    berserk.gauge(stats, user.field, user.field.enteredAt, now, 3);
    const nextBasicBuff = isHellPillar ? null : buffs.nextBasicDamageBonus;
    const nextBasicBonus = nextBasicBuff && Number(nextBasicBuff.value || 0) > 0 ? Number(nextBasicBuff.value || 0) : 0;
    if (nextBasicBuff) delete buffs.nextBasicDamageBonus;
    const rawDamage = Math.round(Number(stats.atk || 0) * (1 + Number(stats.afterBasic || 0) + Number(slotEffects.basicDamageBonus || 0) + nextBasicBonus));
    const extra = {};
    extra.receivedDamageReduction = getActiveFieldDamageReduction(user);
    extra.receivedDamageMul = getActiveFieldDamageMultiplier(user);
    if (nextBasicBonus > 0) extra.notice = '자인 효과: 다음 일반 공격 피해 +' + (Math.round(nextBasicBonus * 1000) / 10) + '%';
    // 시벌론 상태에서는 충전하지 않는다. 천상 전용 증강은 충전량을 늘린다.
    const sivalonActive = isSivalonActive(user);
    if (!sivalonActive && findUsableSkill(user, '시벌론')) {
        user.field.sivalonCharge = Math.min(5, Number(user.field.sivalonCharge || 0) + (paradiseCharacters.has(user, 'sivalonWarmup') ? 2 : 1));
        extra.notice = (extra.notice ? extra.notice + ' / ' : '') + '시벌론 충전 ' + user.field.sivalonCharge + '/5';
    }
    const result = await applyFieldDamageAction(user, context, rawDamage, extra, 'basic', null);
    if (sivalonActive && user.field) setFieldNextActionAt(user, Date.now() + 500);
    return result;
}

function getFieldCombatContext(user) {
    if (!user.field || !user.field.name) return { error: '❌ 필드에 입장한 상태가 아닙니다.' };
    if (user.field.paradise) {
        if (paradise.isTimedOut(user)) return { error: '❌ 탐험 제한 시간이 종료되었습니다.' };
        if (!paradise.active(user) || user.paradise.phase !== 'combat') return { error: '❌ 낙원 화면에서 다음 선택을 완료해주세요.' };
        const enemy = user.paradise.enemy;
        return { type: enemy.kind === 'normal' ? 'normal' : 'elite', dungeon: { ...enemy, hp: enemy.maxHp, elite: { ...enemy, hp: enemy.maxHp } } };
    }
    if (user.field.training) return { type: 'training', dungeon: user.field.training.target };
    if (user.field.skillSelecting) return { error: '❌ 스킬을 먼저 선택해주세요. (/RPGenius 월드보스선택 [1/2/3])' };
    if (user.field.dailyDungeon) {
        const dungeon = findDailyDungeonByName(user.field.name);
        if (!dungeon) return { error: '❌ 현재 일일 던전을 찾을 수 없습니다.' };
        return { type: 'dailyDungeon', dungeon: getDailyDungeonCombatData(dungeon) };
    }
    if (user.field.hell) return { type: 'hell', dungeon: getEncounterDungeon(getHellDungeon(user.field.name), user.field), phase: user.field.phase };
    if (user.field.worldBoss) {
        const boss = findWorldBossByName(user.field.name);
        if (!boss) return { error: '❌ 월드보스 데이터를 찾을 수 없습니다.' };
        return { type: 'worldBoss', boss: boss };
    }
    const dungeon = findDungeonByName(user.field.name);
    if (!dungeon) return { error: '❌ 현재 필드를 찾을 수 없습니다.' };
    return { type: user.field.elite ? 'elite' : 'normal', dungeon: getEncounterDungeon(dungeon, user.field) };
}

function pickHellRarity(table) {
    const roll = Math.floor(Math.random() * 1000);
    let sum = 0;
    for (const [rarity, weight] of Object.entries(table)) {
        sum += weight;
        if (roll < sum) return rarity;
    }
}

function grantHellEquipment(user, rarity, lines, rewards, equipmentLevel) {
    const equipments = getDataCache('Equipment', {});
    const pools = ['weapon', 'hat', 'armor', 'pants', 'shoes', 'accessory', 'support'].map(type => ({
        type,
        entries: (equipments[type] || []).map((data, id) => ({ type, id, data })).filter(entry => entry.data && entry.data.rarity == rarity && !entry.data.isRaid && (equipmentLevel === 181 || entry.data.requireLevel !== 181 || !['초월', '신화'].includes(rarity)))
    })).filter(pool => pool.entries.length > 0);
    if (pools.length == 0) return;
    const pool = pools[randomInt(0, pools.length - 1)];
    const picked = pool.entries[randomInt(0, pool.entries.length - 1)];
    addEquipmentInventory(user, picked.type, picked.id);
    const label = picked.data.rarity == '초월' ? '초월 1단계' : picked.data.rarity;
    lines.push('- <' + label + '> ' + picked.data.name);
    if (rewards) rewards.push({ kind: 'equipment', equipment: { type: picked.type, id: picked.id }, name: picked.data.name, rarity: label, count: 1 });
}

function getItemDropMultiplier(stats, slotEffects) {
    return 1 + Number(slotEffects.itemDropChance || 0) + Number(stats.itemDropChance || 0);
}

function getHellExtraEquipmentChance(stats, slotEffects) {
    return Math.max(0, Math.min(1, .20 * getItemDropMultiplier(stats, slotEffects)));
}

function grantHellRewards(user, extraEquipmentChance = getHellExtraEquipmentChance(calculateUserStats(user), calculateCardSlotEffects(user)), rewards, tables = hellFields['부타게임[H]']) {
    const lines = [];
    const grantItem = (name, min, max, chance) => {
        if (Math.random() >= chance) return;
        const id = getItemIdByName(name);
        if (id == -1) return;
        const count = randomInt(min, max);
        addInventoryItem(user, id, count);
        lines.push('- ' + name + ' x' + comma(count));
        if (rewards) rewards.push({ kind: 'item', itemId: id, name, count });
    };
    grantItem('헬 초대장', 1, 3, .75);
    grantItem('헬 도전장', 1, 2, .75);
    grantItem('초월 조각', 1, 1, .03);
    lines.push('', '[ 확정 장비 ]');
    grantHellEquipment(user, pickHellRarity(tables.guaranteed), lines, rewards, tables.equipmentLevel);
    if (extraEquipmentChance > 0 && Math.random() < extraEquipmentChance) {
        lines.push('', '[ 추가 장비 ]');
        grantHellEquipment(user, pickHellRarity(tables.extra), lines, rewards, tables.equipmentLevel);
    }
    return lines;
}

function grantHellPillarRewards(user) {
    const rare = user.field.eliteVariant === clockMaster.name;
    const tables = hellFields[user.field.name];
    const rewards = rare
        ? grantHellRewards(user, 0, null, { ...tables, guaranteed: clockMaster.equipment })
        : grantHellRewards(user, undefined, null, tables);
    const lines = ['🏛️ 기둥을 파괴했습니다!', '', '[ ' + (rare ? clockMaster.name : user.field.name) + ' 보상 ]', ...rewards];
    saveFieldCooldowns(user);
    clearFieldRuntimeTimers(user.name);
    user.field = null;
    lines.push('', '✅ 보상 획득 후 자동으로 퇴장했습니다.');
    return lines.join('\n');
}

// 헬 필드 기둥 페이즈 전용: 엘리트 전투는 buildEliteHuntResult(hell 분기)에서 처리
function buildHellPillarResult(user, extra) {
    extra = extra || {};
    if (extra.isBotAutoAttack || extra.summonAttack) return '🏛️ 기둥에 피해를 줄 수 없습니다.';
    user.field.pillarHp = Math.max(0, Math.min(Number(user.field.pillarHp || HELL_PILLAR_MAX_HP), HELL_PILLAR_MAX_HP) - 1);
    const lines = ['🏛️ 기둥에 1 피해를 입혔습니다.', '- 기둥 HP: ' + user.field.pillarHp + '/' + HELL_PILLAR_MAX_HP];
    if (extra.notice) lines.push('- ' + extra.notice);
    if (typeof extra.mpCost != 'undefined') lines.push('- ' + (extra.resourceLabel || 'MP') + ' ' + comma(extra.mpCost) + ' 소모 (' + comma(extra.mpAfter) + '/' + comma(extra.maxMp) + ')');
    if (user.field.pillarHp <= 0) return grantHellPillarRewards(user);
    setNextFieldActionAt(user);
    return lines.join('\n');
}

function getEquippedNamed(user, name) {
    return getEquippedEquipmentData(user).find(entry => entry.data.name == name) || null;
}

function getEquippedSetCount(user, setName) {
    return getEquippedEquipmentData(user).filter(entry => entry.data.set == setName).length;
}

function getTranscendEquipmentSnapshot(user, options) {
    const includeAllActive = !!(options && options.includeAllActive);
    const entries = getEquippedEquipmentData(user)
        .filter(entry => includeAllActive ? isEquipmentEffectActive(user, entry.data) : (entry.data.rarity == '초월' || entry.data.rarity == '신화'))
        .map(entry => ({
            name: entry.data.name,
            rarity: entry.data.rarity,
            stage: getTranscendStage(entry.ref.equip, entry.data),
            passiveId: entry.data.passive_id == null ? null : Number(entry.data.passive_id),
            set: entry.data.set || null
        }));
    const setCounts = {};
    entries.forEach(entry => {
        if (entry.set) setCounts[entry.set] = Number(setCounts[entry.set] || 0) + 1;
    });
    return { entries, setCounts };
}

function getCombatTargetHpRatio(user, context) {
    if (user.field?.paradise) return user.paradise.enemy.hp / Math.max(1, user.paradise.enemy.maxHp);
    if (context.type == 'training') return Number(user.field.training.targetHp) / Math.max(1, Number(context.dungeon.hp));
    if (context.type == 'worldBoss') {
        const state = getWorldBossState(context.boss.name);
        return Number(state.hp || 0) / Math.max(1, Number(context.boss.hp || 1));
    }
    if (context.type == 'hell') {
        if (user.field.phase == 'pillar') return 1;
        return Number(user.field.elite && user.field.elite.hp || context.dungeon.elite.hp) / Math.max(1, Number(context.dungeon.elite.hp || 1));
    }
    if (context.type == 'elite') return Number(user.field.elite && user.field.elite.hp || context.dungeon.elite.hp) / Math.max(1, Number(context.dungeon.elite.hp || 1));
    return 1;
}

function getSpecterTarget(field, key) {
    if (field.training) return key + ':' + field.training.metrics.kills;
    if (field.hell) return key + ':' + (field.elite?.encounteredAt || 0);
    return getFieldBerserkTarget(field, key);
}

function getFieldBerserkTarget(field, key) {
    return key?.startsWith('field:') && !field.training ? key + ':' + Number(field.killCount || 0) : key;
}

function getFieldCombatTargetKey(user, context) {
    if (!user || !user.field || !context) return null;
    if (user.field.paradise) return 'paradise:' + user.paradise.enemy.id;
    if (context.type == 'worldBoss') return 'worldBoss:' + context.boss.name;
    if (context.type == 'hell') return 'hell:' + user.field.name + ':' + user.field.phase;
    if (context.type == 'elite') return 'elite:' + user.field.name + ':' + Number(user.field.elite && user.field.elite.encounteredAt || 0);
    return 'field:' + user.field.name;
}

function queueBlackShadow(user, extra, finalDamage) {
    if (!user || !user.field || !extra || extra.disableEquipmentBonusDamage || Number(extra.shadowDamageRate || 0) <= 0 || Number(finalDamage || 0) <= 0) return;
    const state = getEquipmentCombatState(user);
    if (!Array.isArray(state.shadowQueue)) state.shadowQueue = [];
    state.shadowQueue.push({ dueAt: Date.now() + 2000, damage: Math.max(1, Math.round(Number(finalDamage) * Number(extra.shadowDamageRate))), targetKey: extra.combatTargetKey });
    ensureFieldEquipmentDotTimer(user);
}

function recordFieldJudgmentDamage(user, extra, finalDamage) {
    if (!user || !user.field || !extra || extra.disableEquipmentBonusDamage || Number(finalDamage || 0) <= 0) return;
    const state = getEquipmentCombatState(user);
    if (!state.judgment || state.judgment.targetKey !== extra.combatTargetKey || Date.now() >= Number(state.judgment.expiresAt || 0)) return;
    state.judgment.damage = Number(state.judgment.damage || 0) + Number(finalDamage || 0);
}

function getEquipmentCombatState(user) {
    if (!user.field.equipmentState || typeof user.field.equipmentState != 'object') user.field.equipmentState = {};
    return user.field.equipmentState;
}

function getIlionWeaponStage(user, name) {
    if (Number(user?.main_card?.id) !== ilionCards.CARD_ID) return 0;
    const entry = getEquippedNamed(user, name);
    return entry ? getTranscendStage(entry.ref.equip, entry.data) : 0;
}

function activateFieldTcg(user, extra) {
    const resources = paradise.getResources(user);
    if (!user.field) return;
    const state = getEquipmentCombatState(user);
    const equipment = getTranscendEquipmentSnapshot(user, { includeAllActive: true });
    if (!state.tcgSources?.length || Number(equipment.setCounts['TCG의 유산'] || 0) < 4) { delete state.tcgSources; return []; }
    const stats = calculateUserStats(user), now = Date.now();
    const target = getFieldCombatContext(user);
    const defender = target.boss || target.dungeon?.elite || target.dungeon || {};
    return tcgEquipment.activate(tcgEquipment.context({
        mode: 'field', state, runtime: user.field, actor: user, resources, stats, now, extra,
        cardId: user.main_card?.id, isUltimate: key => isUltimateSkillForUser(user, { name: key }),
        entries: equipment.entries, setCount: equipment.setCounts['TCG의 유산'] || 0,
        cooldowns: user.field.skillCooldowns || (user.field.skillCooldowns = {}),
        disabled: extra.summonAttack || extra.dotAttack || extra.disableEquipmentBonusDamage || (target.type === 'hell' && target.phase === 'pillar'),
        heal: amount => { if (Number(resources.hp || 0) > 0 && !isBlackCurtainHealingBlocked(user)) resources.hp = Math.min(stats.hp, Number(resources.hp || 0) + amount); },
        shield: (amount, until, name) => { if (!stats.disableShield) grantFieldShield(user, 'equipment:' + name, { amount: Math.round(amount * (1 + Number(stats.shieldEfficiency || 0))), expired_at: until }); },
        gold: amount => { user.gold = Number(user.gold || 0) + amount; },
        element: element => getElementDamageMultiplier(element, stats, defender),
        startTimer: () => ensureFieldEquipmentDotTimer(user),
        ally: () => {},
        defense: (value, milliseconds) => { state.kingmakerDefenseDebuff = { value, expiredAt: now + milliseconds }; extra.defReductionBonus = Number(extra.defReductionBonus || 0) + value; },
        culprit: (takenFinalDamage, defReduction, milliseconds) => { state.culprit = { takenFinalDamage, defReduction, expiredAt: now + milliseconds }; },
        prisonKey: until => {
            getFieldBuffs(user).receivedDamageMultiplier = { value: 1.5, expired_at: Math.max(until, Number(getFieldBuffs(user).receivedDamageMultiplier?.expired_at || 0)) };
            extra.critChanceBonus = Number(extra.critChanceBonus || 0) + .10;
            extra.damageBonusMul = Number(extra.damageBonusMul || 0) + .30;
        }
    }));
}

function applyTranscendPreAttack(user, context, rawDamage, extra, actionType, skill) {
    const resources = paradise.getResources(user);
    const stats = calculateUserStats(user);
    // 타격 도중 켜진 버프는 perAttackUnitExtras로 더하므로, 보정 기준은 발동 전 공격력이다.
    extra.attackStats = { atk: stats.atk, baseAtk: stats.baseAtk, plusStats: stats.plusStats };
    const state = getEquipmentCombatState(user);
    const tcgBefore = tcgEquipment.capture(state);
    tcgEquipment.consumeAttack(state, extra);
    extra.onEquipmentProc = name => tcgEquipment.record(state, name);
    const targetHpRatio = getCombatTargetHpRatio(user, context);
    const isHellPillar = !!(context && context.type == 'hell' && context.phase == 'pillar');
    const stageOf = name => {
        const found = getEquippedNamed(user, name);
        return found ? getTranscendStage(found.ref.equip, found.data) : 0;
    };
    const stepValue = (name, base, per) => (base + per * Math.max(0, stageOf(name) - 1)) * paradise.equipmentMultiplier(user, name);
    const appendNotice = text => { extra.notice = extra.notice ? extra.notice + ' / ' + text : text; };
    const markEquipment = name => { markTriggeredCombatEffect(extra, 'equipment', name); tcgEquipment.recordInstant(state, name); };
    const markSet = name => markTriggeredCombatEffect(extra, 'set', name);
    // 장비 효과 쿨타임 감소/지속시간 증가는 스탯(equipmentEffectCooldownFlat: TCG의 유산 2세트, equipmentEffectDurationFlat: 행운의 복주머니 등)으로 공통 적용
    const equipmentCooldownMs = seconds => Math.max(0, Number(seconds || 0) - Number(stats.equipmentEffectCooldownFlat || 0)) * 1000;
    const equipmentDurationMs = seconds => (Number(seconds || 0) + Number(stats.equipmentEffectDurationFlat || 0)) * 1000;
    const triggerEquipmentGoldEffect = () => {
        if (stageOf('행운의 복주머니')) state.fortuneExtraDamage = { value: stepValue('행운의 복주머니', .15, .07), expiredAt: Date.now() + equipmentDurationMs(10) };
    };
    const attackUnitCount = Math.max(1, Number(extra.attackUnitCount || 1));
    if (attackUnitCount > 1) {
        if (stageOf('유랄 목걸이')) markEquipment('유랄 목걸이');
        if (stageOf('유랄 장갑')) markEquipment('유랄 장갑');
        if (stageOf('유생의 개지랄')) markEquipment('유생의 개지랄');
        if (getEquippedSetCount(user, '유랄') >= 2) markSet('유랄');
    }
    const perAttackUnitExtras = Array.from({ length: attackUnitCount }, () => ({}));
    const addUnit = (unit, key, value) => { perAttackUnitExtras[unit][key] = Number(perAttackUnitExtras[unit][key] || 0) + Number(value || 0); };
    const activeAtStart = key => !!(state[key] && Date.now() < Number(state[key].expiredAt || 0));
    const includedAtStart = {
        manaBurnAttackBuff: activeAtStart('manaBurnAttackBuff'),
        manaBurnElementBuff: activeAtStart('manaBurnElementBuff'),
        manaBurnCritBuff: activeAtStart('manaBurnCritBuff'),
        manaBurnExtraBuff: activeAtStart('manaBurnExtraBuff'),
        coinBuff: activeAtStart('coinBuff'),
        encoreBuff: activeAtStart('encoreBuff'),
        bloodHatBuff: activeAtStart('bloodHatBuff'),
        liberationBuff: activeAtStart('liberationBuff')
    };

    [
        ['manaBurnAttackBuff', '마나번 햇'], ['manaBurnElementBuff', stageOf('현자의 마나번 로브') ? '현자의 마나번 로브' : '마나번 로브'],
        ['manaBurnCritBuff', '마나번 트라우저'], ['manaBurnExtraBuff', '마나번 슈즈'],
        ['coinBuff', '일레이나 전용 동전'], ['encoreBuff', '앵콜'], ['bloodHatBuff', '핏빛 모자'], ['liberationBuff', '해방의 열쇠']
    ].forEach(([key, name]) => { if (includedAtStart[key]) markEquipment(name); });

    if (extra && (extra.summonAttack || extra.dotAttack)) return rawDamage;

    if (getEquippedSetCount(user, '천공의 심판') >= 4 && !isHellPillar) {
        if (!state.judgment && Date.now() >= Number(state.judgmentReadyAt || 0)) {
            state.judgment = {
                targetKey: extra.combatTargetKey,
                damage: 0,
                expiresAt: Date.now() + equipmentDurationMs(8)
            };
            state.judgmentReadyAt = Date.now() + equipmentCooldownMs(15);
            ensureFieldEquipmentDotTimer(user);
            markSet('천공의 심판');
            markTriggeredCombatEffect(extra, 'combat', '심판 표식');
        }
    }

    if (state.culprit && Date.now() < Number(state.culprit.expiredAt || 0)) {
        extra.finalDamageBonus = Number(extra.finalDamageBonus || 0) + Number(state.culprit.takenFinalDamage || 0);
        extra.defReductionBonus = Number(extra.defReductionBonus || 0) + Number(state.culprit.defReduction || 0);
        markEquipment('피의 서약');
    }
    if (state.kyochonGoldBuff && Date.now() < Number(state.kyochonGoldBuff.expiredAt || 0)) { extra.goldBonus = Number(extra.goldBonus || 0) + Number(state.kyochonGoldBuff.value || 0); markEquipment('교촌 주머니'); }
    if (state.fortuneExtraDamage && Date.now() < Number(state.fortuneExtraDamage.expiredAt || 0)) { extra.extraDamageBonus = Number(extra.extraDamageBonus || 0) + Number(state.fortuneExtraDamage.value || 0); markEquipment('행운의 복주머니'); }
    if (state.ultimatumHatBuff && Date.now() < Number(state.ultimatumHatBuff.expiredAt || 0)) {
        extra.attackPercentBonus = Number(extra.attackPercentBonus || 0) + Number(state.ultimatumHatBuff.value || 0) * (1 + Number(stats.attackBuffEfficiency || 0));
        markEquipment('최후통첩 모자');
    }
    if (Date.now() < Number(state.beomStacksUntil || 0) && Number(state.beomStacks || 0) > 0) {
        const stacks = Math.min(7, Number(state.beomStacks || 0));
        if (extra.attackElement == '명') extra.finalDamageBonus = Number(extra.finalDamageBonus || 0) + stacks * .02;
        extra.goldBonus = Number(extra.goldBonus || 0) + stacks * .01;
        markEquipment('범부의 대나무');
    }
    if (state.trueBeom) {
        extra.attackPercentBonus = Number(extra.attackPercentBonus || 0) + stepValue('범부의 대나무', .30, .10) * (1 + Number(stats.attackBuffEfficiency || 0));
        if (actionType == 'skill') extra.extraDamageBonus = Number(extra.extraDamageBonus || 0) + stepValue('범부의 대나무', .30, .10);
        markEquipment('범부의 대나무');
    }

    // 궁극기 스킬 피해(ultimateDamage): 초심권 등 스탯 보유 장비 공통 (파티 preparePartyTranscendSkill과 동일 규칙)
    if (actionType == 'skill' && Number(stats.ultimateDamage || 0) != 0 && isUltimateSkillForUser(user, skill)) {
        extra.damageBonusMul = Number(extra.damageBonusMul || 0) + Number(stats.ultimateDamage);
    }
    if (actionType == 'skill' && skill && skill.name == '끝판왕' && stageOf('Lv1 초보')) {
        extra.damageBonusMul = Number(extra.damageBonusMul || 0) + stepValue('Lv1 초보', 1.30, .40);
        const hpRatio = Number(resources.hp || 0) / Math.max(1, Number(stats.hp || 1));
        if (hpRatio <= .30) extra.finalDamageBonus = Number(extra.finalDamageBonus || 0) + stepValue('Lv1 초보', .40, .15);
        markEquipment('Lv1 초보');
    }
    if (actionType == 'skill' && skill && skill.name == '청정수 투척' && stageOf('정수 필터망')) {
        extra.pntBonus = Number(extra.pntBonus || 0) + stepValue('정수 필터망', 25, 10);
        state.cleanWaterBuff = { value: stepValue('정수 필터망', .15, .05), expiredAt: Date.now() + equipmentDurationMs(15) };
        markEquipment('정수 필터망');
    }
    if (state.cleanWaterBuff && Date.now() < Number(state.cleanWaterBuff.expiredAt || 0) && extra.attackElement == '수') {
        extra.extraDamageBonus = Number(extra.extraDamageBonus || 0) + Number(state.cleanWaterBuff.value || 0);
        markEquipment('정수 필터망');
    }
    if (state.deepWaterAttackBuff && Date.now() < Number(state.deepWaterAttackBuff.expiredAt || 0) && extra.attackElement == '수') {
        extra.finalDamageBonus = Number(extra.finalDamageBonus || 0) + Number(state.deepWaterAttackBuff.value || 0);
        markEquipment('심해의 모자');
    }
    if (actionType == 'skill' && skill && skill.name == '댄져' && stageOf('썩어버린 물')) {
        const stacks = Math.min(3, Number(state.rottenWaterStacks || 0));
        if (stacks >= 3) extra.extraDamageBonus = Number(extra.extraDamageBonus || 0) + .20;
        state.rottenWaterStacks = 0;
        markEquipment('썩어버린 물');
    }
    if (actionType == 'skill' && skill && skill.name == '비리' && stageOf('치명적인 매력')) {
        const crit = Math.max(0, Number(stats.crit || 0));
        extra.critChanceBonus = Number(extra.critChanceBonus || 0) - crit;
        extra.critMulBonus = Number(extra.critMulBonus || 0) + crit * stepValue('치명적인 매력', .70, .15);
        markEquipment('치명적인 매력');
    }
    if (actionType == 'skill' && skill && skill.name == '비리' && stageOf('비리의 맛')) {
        state.bribeNextBasic = {
            damage: stepValue('비리의 맛', .40, .12),
            darkBonus: stepValue('비리의 맛', .65, .15)
        };
        markEquipment('비리의 맛');
    }
    if (actionType == 'basic' && state.bribeNextBasic) {
        rawDamage = Math.round(Number(rawDamage || 0) * (1 + Number(state.bribeNextBasic.damage || 0)));
        extra.bribeDarkBonus = Number(state.bribeNextBasic.darkBonus || 0);
        delete state.bribeNextBasic;
        markEquipment('비리의 맛');
    }
    if (!isHellPillar && actionType == 'skill' && state.burn && Date.now() < Number(state.burn.expiredAt || 0)) {
        const mythicBurnShoes = getEquippedNamed(user, '종말을 걷는 장송곡');
        const emberShoesStage = stageOf('잿불 신발');
        const readyKey = mythicBurnShoes ? 'mythicBurnShoesReadyAt' : 'emberShoesReadyAt';
        const cooldown = mythicBurnShoes ? 8 : 10;
        if ((mythicBurnShoes || emberShoesStage) && Date.now() >= Number(state[readyKey] || 0)) {
            const nextTickAt = Math.max(Date.now(), Number(state.burn.nextTickAt || Date.now()));
            const remainingTicks = Math.max(0, Math.floor((Number(state.burn.expiredAt || 0) - nextTickAt) / Number(state.burn.intervalMs || 2000)) + 1);
            const detonationRate = mythicBurnShoes ? 1 : (.60 + .10 * Math.max(0, emberShoesStage - 1));
            extra.oneTimeFinalDamage = Number(extra.oneTimeFinalDamage || 0) + Math.round(Number(state.burn.tickDamage || 0) * remainingTicks * detonationRate);
            delete state.burn;
            state[readyKey] = Date.now() + equipmentCooldownMs(cooldown);
            if (mythicBurnShoes) {
                state.hellfire = { tickDamage: Math.max(1, Math.round(Number(stats.atk || 0) * .50 * (1 + Number(stats.dotDamage || 0)))), intervalMs: 2000, nextTickAt: Date.now() + 2000, expiredAt: Date.now() + 6000 };
                ensureFieldEquipmentDotTimer(user);
                markTriggeredCombatEffect(extra, 'combat', '겁화 부여');
            }
            markEquipment(mythicBurnShoes ? '종말을 걷는 장송곡' : '잿불 신발');
            markTriggeredCombatEffect(extra, 'combat', '화상 폭발');
        }
    }

    const currentHpRatio = Number(resources.hp || 0) / Math.max(1, Number(stats.hp || 1));
    if (stageOf('진사이') && currentHpRatio <= .20) { extra.finalDamageBonus = Number(extra.finalDamageBonus || 0) + stepValue('진사이', .30, .05); markEquipment('진사이'); }
    if (currentHpRatio <= .50) {
        extra.extraDamageBonus = Number(extra.extraDamageBonus || 0) + Number(stats.bloodyShoesExtraDamage || 0) + Number(stats.vladimirExtraDamage || 0);
        if (Number(stats.bloodyShoesExtraDamage || 0) > 0) markEquipment('블러디 슈즈');
        if (Number(stats.vladimirExtraDamage || 0) > 0) markEquipment('블라디미르');
        const bloodReduction = Number(stats.bloodFlowReduction || 0) * (currentHpRatio <= .30 ? 2 : 1);
        extra.receivedDamageReduction = Number(extra.receivedDamageReduction || 0) + bloodReduction;
        if (bloodReduction > 0) markEquipment('피의 흐름');
    }
    if (actionType == 'skill' && currentHpRatio <= .80 && Number(stats.blackEchoSkillDamage || 0) > 0) {
        const currentSkillMul = Math.max(.01, 1 + Number(stats.afterSkill || 0));
        rawDamage = Math.round(rawDamage * ((currentSkillMul + Number(stats.blackEchoSkillDamage)) / currentSkillMul));
        markEquipment('검은 잔향 하의');
    }
    if (stageOf('강릉함씨 32대손') && user.field.shield && Number(user.field.shield.amount || 0) > 0 && Date.now() < Number(user.field.shield.expired_at || 0)) {
        extra.attackPercentBonus = Number(extra.attackPercentBonus || 0) + stepValue('강릉함씨 32대손', .18, .05);
        markEquipment('강릉함씨 32대손');
    }
    // 천공의 갑옷(명속성 공격 최종 피해)은 장비 스탯 lightFinalDamage로 calculateAttackHitResult에서 공통 적용된다
    if (stageOf('심연의 신발') && currentHpRatio <= .50 && state.abyssBuff && Date.now() < Number(state.abyssBuff.expiredAt || 0)) {
        extra.damageBonusMul = Number(extra.damageBonusMul || 0) + .08;
        markEquipment('심연의 신발');
    }

    if (getEquippedSetCount(user, '최후 통첩') >= 4) {
        if (targetHpRatio >= .70) extra.finalDamageBonus = Number(extra.finalDamageBonus || 0) + .10;
        if (targetHpRatio <= .30) extra.finalDamageBonus = Number(extra.finalDamageBonus || 0) + .18;
        if (targetHpRatio >= .70 || targetHpRatio <= .30) markSet('최후 통첩');
    }
    if (targetHpRatio <= .60 && getEquippedNamed(user, '정복자의 최후통첩')) { extra.finalDamageBonus = Number(extra.finalDamageBonus || 0) + stepValue('정복자의 최후통첩', .20, 0); markEquipment('정복자의 최후통첩'); }
    if (targetHpRatio <= .50 && stageOf('최후통첩 아머')) { extra.receivedDamageReduction = Number(extra.receivedDamageReduction || 0) + stepValue('최후통첩 아머', .10, .04); markEquipment('최후통첩 아머'); }
    if (targetHpRatio <= .30 && stageOf('최후통첩 트라우저')) { extra.pntBonus = Number(extra.pntBonus || 0) + stepValue('최후통첩 트라우저', 150, 40); markEquipment('최후통첩 트라우저'); }
    if (targetHpRatio <= .30 && stageOf('최후통첩 슈즈')) { extra.extraDamageBonus = Number(extra.extraDamageBonus || 0) + stepValue('최후통첩 슈즈', .20, .05); markEquipment('최후통첩 슈즈'); }
    if (targetHpRatio <= .50 && stageOf('최후통첩 모자') && Date.now() >= Number(state.ultimatumHatReadyAt || 0)) {
        state.ultimatumHatBuff = { value: stepValue('최후통첩 모자', .15, .04), expiredAt: Date.now() + equipmentDurationMs(8) };
        state.ultimatumHatReadyAt = Date.now() + equipmentCooldownMs(12);
        appendNotice('최후통첩 모자: 공격력 증가');
        markEquipment('최후통첩 모자');
    }

    if (stageOf('과소평가')) {
        const elapsed = Date.now() - Number(user.field.enteredAt || Date.now());
        extra.damageBonusMul = Number(extra.damageBonusMul || 0) + (elapsed < 10000 ? -.15 : stepValue('과소평가', .25, .08));
        if (elapsed >= 10000) extra.critMulBonus = Number(extra.critMulBonus || 0) + stepValue('과소평가', .20, .06);
        markEquipment('과소평가');
    }

    const hpRatio = Number(resources.hp || 0) / Math.max(1, Number(stats.hp || 1));
    const mpRatio = Number(resources.mp || 0) / Math.max(1, Number(stats.mp || 1));
    if (getEquippedPassiveIds(user).has(4) && mpRatio >= .75) markEquipment('마력 감응');
    if (stageOf('마나 증폭 장치')) {
        if (mpRatio > .20) extra.attackPercentBonus = Number(extra.attackPercentBonus || 0) + Number(stats.manaAmplifierFinalAtk || (.10 + .06 * Math.max(0, stageOf('마나 증폭 장치') - 1))) * paradise.equipmentMultiplier(user, '마나 증폭 장치') / paradise.equipmentMultiplier(user, '마나 증폭 장치', 'static');
        if (mpRatio >= .50) extra.extraDamageBonus = Number(extra.extraDamageBonus || 0) + stepValue('마나 증폭 장치', .08, .04);
        if (mpRatio > .20) markEquipment('마나 증폭 장치');
    }
    if (stageOf('포상 정산 반지')) {
        const diff = Math.abs(hpRatio - mpRatio);
        if (diff >= .30) extra.attackPercentBonus = Number(extra.attackPercentBonus || 0) + stepValue('포상 정산 반지', .12, .04);
        if (diff >= .50) extra.finalDamageBonus = Number(extra.finalDamageBonus || 0) + stepValue('포상 정산 반지', .16, .04);
        if (diff >= .30) markEquipment('포상 정산 반지');
        const intervalMs = 4000;
        if (!state.settlementRecoveryAt) state.settlementRecoveryAt = Number(user.field.enteredAt || Date.now()) + intervalMs;
        if (Date.now() >= Number(state.settlementRecoveryAt || 0)) {
            const ticks = Math.floor((Date.now() - Number(state.settlementRecoveryAt)) / intervalMs) + 1;
            if (hpRatio < mpRatio && !isBlackCurtainHealingBlocked(user)) resources.hp = Math.min(Number(stats.hp || 0), Number(resources.hp || 0) + Math.max(1, Math.round(Number(stats.hp || 0) * .01 * ticks * (1 + Number(stats.recoveryEfficiency || 0)))));
            else if (mpRatio < hpRatio) resources.mp = Math.min(Number(stats.mp || 0), Number(resources.mp || 0) + Math.max(1, Math.round(Number(stats.mp || 0) * .01 * ticks)));
            state.settlementRecoveryAt += ticks * intervalMs;
            if (hpRatio !== mpRatio) tcgEquipment.record(state, '포상 정산 반지');
            markEquipment('포상 정산 반지');
        }
    }

    if (state.darkAttackBuff && Date.now() < Number(state.darkAttackBuff.expiredAt || 0) && extra.attackElement == '암') { extra.finalDamageBonus = Number(extra.finalDamageBonus || 0) + Number(state.darkAttackBuff.value || 0); markEquipment('심연의 신발'); }
    if (state.blackEchoShoesBuff && Date.now() < Number(state.blackEchoShoesBuff.expiredAt || 0) && extra.attackElement == '암') { extra.extraDamageBonus = Number(extra.extraDamageBonus || 0) + Number(state.blackEchoShoesBuff.value || 0); markEquipment('검은 잔향 신발'); }
    if (user.field.sunata && Date.now() < Number(user.field.sunata.expired_at || 0) && !(extra && extra.summonAttack)) {
        extra.attackPercentBonus = Number(extra.attackPercentBonus || 0) + Number(user.field.sunata.buff || 0) * (1 + Number(stats.attackBuffEfficiency || 0));
        markTriggeredCombatEffect(extra, 'summon', '수나타 강화');
    }
    const gunryeokBuff = getGunryeokState(user);
    if (gunryeokBuff && !(extra && extra.summonAttack)) {
        extra.attackPercentBonus = Number(extra.attackPercentBonus || 0) + Number(gunryeokBuff.atkBuff || 0) * (1 + Number(stats.attackBuffEfficiency || 0));
        markTriggeredCombatEffect(extra, 'skill', '건력');
    }
    if (actionType == 'basic' && Number(state.deepNextBasic || 0) > 0) {
        // 심해의 모자: 다음 일반 공격에 수속성 추가 피해 (파티와 동일하게 수속성 배수로 별도 가산)
        extra.deepWaterBonus = Number(extra.deepWaterBonus || 0) + Number(state.deepNextBasic);
        delete state.deepNextBasic;
        markEquipment('심해의 모자');
    }
    const markHpCostPassive = () => {
        if (stageOf('흐르는 피')) { state.flowingBloodNext = stepValue('흐르는 피', .12, .04); tcgEquipment.record(state, '흐르는 피'); }
    };
    const manaBurnConfigs = [
        ['마나번 햇', 'manaBurnAttackBuff', .02, 'attackPercentBonus', stepValue('마나번 햇', .15, .03) * (1 + Number(stats.attackBuffEfficiency || 0))],
        ['마나번 로브', 'manaBurnElementBuff', .02, 'allElementAtk', stepValue('마나번 로브', 60, 10)],
        ['마나번 트라우저', 'manaBurnCritBuff', .02, 'critChanceBonus', stepValue('마나번 트라우저', .10, .02)],
        ['마나번 슈즈', 'manaBurnExtraBuff', .02, 'extraDamageBonus', stepValue('마나번 슈즈', .10, .03)],
        ['현자의 마나번 로브', 'manaBurnElementBuff', .01, 'allElementAtk', stepValue('현자의 마나번 로브', 100, 0)]
    ];
    for (let unit = 0; unit < attackUnitCount; unit++) {
        if (Number(state.flowingBloodNext || 0) > 0) {
            addUnit(unit, 'finalDamageBonus', Number(state.flowingBloodNext));
            delete state.flowingBloodNext;
            markEquipment('흐르는 피');
        }

        for (const config of manaBurnConfigs) {
            const [name, buffKey, costRate, modifierKey, value] = config;
            if (isHellPillar || !stageOf(name)) continue;
            const readyKey = buffKey + 'ReadyAt';
            if (Date.now() >= Number(state[readyKey] || 0)) {
                const cost = Math.max(1, Math.round(Number(stats.mp || 0) * costRate));
                const currentMp = typeof resources.mp == 'undefined' ? Number(stats.mp || 0) : Number(resources.mp || 0);
                if (currentMp >= cost) {
                    resources.mp = currentMp - cost;
                    state[buffKey] = { value, expiredAt: Date.now() + equipmentDurationMs(60) };
                    state[readyKey] = Date.now() + equipmentCooldownMs(60);
                    markEquipment(name);
                    if (getEquippedSetCount(user, '마나번') >= 2) markSet('마나번');
                    markTriggeredCombatEffect(extra, 'combat', 'MP 소모');
                }
            }
            if (!includedAtStart[buffKey] && state[buffKey] && Date.now() < Number(state[buffKey].expiredAt || 0)) {
                addUnit(unit, modifierKey, Number(state[buffKey].value || 0));
                markEquipment(name);
            }
        }

        if (stageOf('핏빛 모자') && Date.now() >= Number(state.bloodHatReadyAt || 0)) {
            const before = typeof resources.hp == 'undefined' ? Number(stats.hp || 0) : Number(resources.hp || 0);
            const cost = Math.max(1, Math.floor(before * .03));
            resources.hp = Math.max(1, before - cost);
            state.bloodHatBuff = { value: stepValue('핏빛 모자', .24, .05) * (1 + Number(stats.attackBuffEfficiency || 0)), expiredAt: Date.now() + equipmentDurationMs(15) };
            state.bloodHatReadyAt = Date.now() + equipmentCooldownMs(15);
            markHpCostPassive();
            markEquipment('핏빛 모자');
            markTriggeredCombatEffect(extra, 'combat', '자해');
            if (stageOf('흐르는 피')) markEquipment('흐르는 피');
        }
        if (!includedAtStart.bloodHatBuff && state.bloodHatBuff && Date.now() < Number(state.bloodHatBuff.expiredAt || 0)) addUnit(unit, 'attackPercentBonus', Number(state.bloodHatBuff.value || 0));

        if (stageOf('일레이나 전용 동전') && Date.now() >= Number(state.coinReadyAt || 0)) {
            state.coinBuff = Math.random() < .5
                ? { type: 'water', value: stepValue('일레이나 전용 동전', 250, 50), expiredAt: Date.now() + equipmentDurationMs(300) }
                : { type: 'crit', value: stepValue('일레이나 전용 동전', .20, .05), expiredAt: Date.now() + equipmentDurationMs(300) };
            state.coinReadyAt = Date.now() + equipmentCooldownMs(300);
            markEquipment('일레이나 전용 동전');
        }
        if (!includedAtStart.coinBuff && state.coinBuff && Date.now() < Number(state.coinBuff.expiredAt || 0)) {
            if (state.coinBuff.type == 'water') addUnit(unit, 'waterAtk', Number(state.coinBuff.value || 0));
            if (state.coinBuff.type == 'crit') addUnit(unit, 'critChanceBonus', Number(state.coinBuff.value || 0));
        }

        if (stageOf('메가카운트 추첨기')) {
            const pool = ['extra', 'final', 'mp', 'gold'];
            const picked = [];
            const pickCount = 1;
            while (picked.length < pickCount) {
                const choice = pool[randomInt(0, pool.length - 1)];
                if (!picked.includes(choice)) picked.push(choice);
            }
            picked.forEach(choice => {
                if (choice == 'extra') addUnit(unit, 'extraDamageBonus', stepValue('메가카운트 추첨기', .25, .07));
                if (choice == 'final') addUnit(unit, 'finalDamageBonus', stepValue('메가카운트 추첨기', .25, .07));
                if (choice == 'mp') resources.mp = Math.min(Number(stats.mp || 0), Number(resources.mp || 0) + Math.max(1, Math.round(Number(stats.mp || 0) * stepValue('메가카운트 추첨기', .005, .005) / paradise.equipmentMultiplier(user, '메가카운트 추첨기') * paradise.equipmentMultiplier(user, '메가카운트 추첨기', 'recovery'))));
                if (choice == 'gold') { user.gold = Number(user.gold || 0) + 500; triggerEquipmentGoldEffect(); }
            });
            appendNotice('메가카운트: ' + picked.join(', '));
            markEquipment('메가카운트 추첨기');
        }

        if (stageOf('해방의 열쇠') && Date.now() >= Number(state.liberationReadyAt || 0)) {
            const pool = ['element', 'attack', 'resist'];
            const choices = [];
            const pickCount = 1;
            while (choices.length < pickCount) {
                const choice = pool[randomInt(0, pool.length - 1)];
                if (!choices.includes(choice)) choices.push(choice);
            }
            state.liberationBuff = { choices, elementValue: stepValue('해방의 열쇠', 70, 20), resistValue: stepValue('해방의 열쇠', 80, 20), expiredAt: Date.now() + equipmentDurationMs(10) };
            state.liberationReadyAt = Date.now() + equipmentCooldownMs(15);
            markEquipment('해방의 열쇠');
        }
        if (state.liberationBuff && Date.now() < Number(state.liberationBuff.expiredAt || 0)) {
            const choices = state.liberationBuff.choices || [];
            if (choices.includes('attack')) addUnit(unit, 'attackPercentBonus', stepValue('해방의 열쇠', .15, .05) * (1 + Number(stats.attackBuffEfficiency || 0)));
            if (!includedAtStart.liberationBuff && choices.includes('element')) addUnit(unit, 'allElementAtk', Number(state.liberationBuff.elementValue || 0));
        }

        if (stageOf('킹메이커 팔찌')) {
            state.kingmakerDefenseDebuff = { value: stepValue('킹메이커 팔찌', .10, .02), expiredAt: Date.now() + equipmentDurationMs(5) };
            markEquipment('킹메이커 팔찌');
            markTriggeredCombatEffect(extra, 'combat', '방어력 감소');
        }
        if (state.kingmakerDefenseDebuff && Date.now() < Number(state.kingmakerDefenseDebuff.expiredAt || 0)) addUnit(unit, 'defReductionBonus', Number(state.kingmakerDefenseDebuff.value || 0));

        const unitElementBonus = Number(perAttackUnitExtras[unit].allElementAtk || 0) * 4 + Number(perAttackUnitExtras[unit].waterAtk || 0);
        const totalElement = ['fireAtk', 'waterAtk', 'lightAtk', 'darkAtk'].reduce((sum, key) => sum + Number(stats[key] || 0) + Number(stats.allElementAtk || 0), 0) + unitElementBonus;
        if (!isHellPillar && stageOf('레인보우 프리즘') && totalElement >= 1000) {
            addUnit(unit, 'finalDamageBonus', stepValue('레인보우 프리즘', .12, .04));
            if (Date.now() >= Number(state.rainbowReadyAt || 0)) {
                addUnit(unit, 'rainbowAttackRatio', stepValue('레인보우 프리즘', 1.4, .4));
                state.rainbowReadyAt = Date.now() + equipmentCooldownMs(5);
                markEquipment('레인보우 프리즘');
                markTriggeredCombatEffect(extra, 'combat', '프리즘 추가 공격');
            }
        }

        state.attackCount = Number(state.attackCount || 0) + 1;
        if (stageOf('예고편')) {
            addUnit(unit, 'finalDamageBonus', -.04 + Number(state.previewNextFinal || 0));
            state.previewNextFinal = stepValue('예고편', .06, .02);
            markEquipment('예고편');
        }
        if (stageOf('예고의 예고') && state.attackCount % 2 == 0) { addUnit(unit, 'extraDamageBonus', stepValue('예고의 예고', .15, .05)); markEquipment('예고의 예고'); }
        if (stageOf('예고의 예고의 예고') && state.attackCount % 3 == 0) { addUnit(unit, 'critChanceBonus', stepValue('예고의 예고의 예고', .10, .05)); markEquipment('예고의 예고의 예고'); }
        if (getEquippedSetCount(user, '복선 회수') >= 4) {
            const cycle = getEquippedNamed(user, '리턴즈파겜') ? ((state.attackCount % 3) + 1) : (((state.attackCount - 1) % 3) + 1);
            if (cycle == 1) addUnit(unit, 'finalDamageBonus', -.08);
            if (cycle == 2) { addUnit(unit, 'critChanceBonus', .20); addUnit(unit, 'critMulBonus', .20); }
            if (cycle == 3) { addUnit(unit, 'finalDamageBonus', .25); addUnit(unit, 'pntBonus', 120); }
            markSet('복선 회수');
            if (stageOf('리턴즈파겜')) markEquipment('리턴즈파겜');
            else if (stageOf('판테온 레거시')) markEquipment('판테온 레거시');
        }
        if (Number(stats.manaBurnAttackRecovery || 0) > 0) { resources.mp = Math.min(Number(stats.mp || 0), Number(resources.mp || 0) + Math.max(1, Math.round(Number(stats.mp || 0) * Number(stats.manaBurnAttackRecovery)))); markSet('마나번'); markTriggeredCombatEffect(extra, 'combat', 'MP 회복'); }
    }
    extra.perAttackUnitExtras = perAttackUnitExtras;

    extra.beforeAttackUnit = ({ hitExtra }) => {
        if (!includedAtStart.encoreBuff && state.encoreBuff && Date.now() < Number(state.encoreBuff.expiredAt || 0)) {
            hitExtra.attackPercentBonus = Number(hitExtra.attackPercentBonus || 0) + Number(state.encoreBuff.attack || 0);
            if (!includedAtStart.encoreCritInStats) hitExtra.critMulBonus = Number(hitExtra.critMulBonus || 0) + Number(state.encoreBuff.critMul || 0);
        }
        if (getEquippedSetCount(user, '잿불의 장송곡') >= 4 && state.burn && Date.now() < Number(state.burn.expiredAt || 0)) { hitExtra.finalDamageBonus = Number(hitExtra.finalDamageBonus || 0) + .10; markSet('잿불의 장송곡'); }
        if (stageOf('왓 타임 이즈 잇 나우') && Number(state.dropoutStacks || 0) > 0) {
            hitExtra.critMulBonus = Number(hitExtra.critMulBonus || 0) + Math.min(4, Number(state.dropoutStacks || 0)) * stepValue('왓 타임 이즈 잇 나우', .08, .03);
            markEquipment('왓 타임 이즈 잇 나우');
        }
    };
    extra.afterAttackUnit = ({ isCritical }) => {
        const tcgHitBefore = tcgEquipment.capture(state);
        let additionalDamage = 0;
        if (stageOf('앵콜') && isCritical) {
            state.encoreBuff = { attack: stepValue('앵콜', .12, .03) * (1 + Number(stats.attackBuffEfficiency || 0)), critMul: .20, expiredAt: Date.now() + equipmentDurationMs(6) };
            markEquipment('앵콜');
        }
        if (stageOf('왓 타임 이즈 잇 나우')) {
            const stacks = Math.min(4, Number(state.dropoutStacks || 0));
            if (isCritical) {
                if (stacks > 0) additionalDamage += Math.round(Number(stats.atk || 0) * stepValue('왓 타임 이즈 잇 나우', .50, .05) * stacks * getElementDamageMultiplier(extra.attackElement, stats, {}));
                state.dropoutStacks = 0;
                if (stacks > 0) markEquipment('왓 타임 이즈 잇 나우');
            } else state.dropoutStacks = Math.min(4, stacks + 1);
        }
        if (stageOf('진사이') && Math.random() < .05 && !isBlackCurtainHealingBlocked(user)) { resources.hp = Math.min(Number(stats.hp || 0), Number(resources.hp || 0) + Math.round(200 * (1 + Number(stats.recoveryEfficiency || 0)))); markEquipment('진사이'); markTriggeredCombatEffect(extra, 'combat', 'HP 회복'); tcgEquipment.record(state, '진사이'); }
        if (stageOf('잿불 모자') && Date.now() >= Number(state.burnReadyAt || 0)) {
            const duration = 8 + Number(stats.burnDurationFlat || 0) + (getEquippedNamed(user, '행운의 복주머니') ? 3 : 0);
            const tickDamage = Math.max(1, Math.round(Number(stats.atk || 0) * stepValue('잿불 모자', .30, .05) * (1 + Number(stats.dotDamage || 0) + Number(stats.burnDamage || 0) + (getEquippedSetCount(user, '잿불의 장송곡') >= 4 ? .35 : 0))));
            state.burn = { tickDamage, intervalMs: 2000, nextTickAt: Date.now() + 2000, expiredAt: Date.now() + duration * 1000 };
            state.burnReadyAt = Date.now() + equipmentCooldownMs(6);
            ensureFieldEquipmentDotTimer(user);
            markEquipment('잿불 모자');
            markTriggeredCombatEffect(extra, 'combat', '화상 부여');
        }
        additionalDamage += tcgEquipment.finishHit(state, tcgHitBefore, extra, post => activateFieldTcg(user, post));
        return { additionalDamage };
    };
    if (actionType == 'basic' && stageOf('쿨다운 목걸이')) {
        const skills = getMainCardSkills(user).map(entry => entry.skill.name);
        const allCooling = skills.length > 0 && skills.every(name => Number(user.field.skillCooldowns && user.field.skillCooldowns[name] || 0) > Date.now());
        if (allCooling) {
            extra.attackPercentBonus = Number(extra.attackPercentBonus || 0) + stepValue('쿨다운 목걸이', .12, .03);
            rawDamage = Math.round(rawDamage * (1 + stepValue('쿨다운 목걸이', .35, .10)));
            if (!isBlackCurtainHealingBlocked(user)) resources.hp = Math.min(Number(stats.hp || 0), Number(resources.hp || 0) + Math.max(1, Math.round(Number(stats.hp || 0) * .001 * attackUnitCount * (1 + Number(stats.recoveryEfficiency || 0)) * paradise.equipmentMultiplier(user, '쿨다운 목걸이', 'recovery'))));
            markEquipment('쿨다운 목걸이');
            markTriggeredCombatEffect(extra, 'combat', 'HP 회복');
        }
    }
    tcgEquipment.collect(state, tcgBefore);
    const encoreBeforeTcg = state.encoreBuff;
    activateFieldTcg(user, extra);
    if (state.encoreBuff !== encoreBeforeTcg) includedAtStart.encoreCritInStats = true;
    return rawDamage;
}

function getEquipmentAttackOrderPreview(user) {
    if (!getEquippedNamed(user, '판테온 레거시') && !getEquippedNamed(user, '리턴즈파겜')) return null;
    const count = Number(user && user.field && user.field.equipmentState && user.field.equipmentState.attackCount || 0);
    return getEquippedNamed(user, '리턴즈파겜') ? ((count + 1) % 3) + 1 : (count % 3) + 1;
}

function applyCurrentSkillHitEquipment(user, skill, extra) {
    const resources = paradise.getResources(user);
    if (!skill || !getEquippedNamed(user, '해류를 거스르는 신발')) return;
    const state = getEquipmentCombatState(user);
    const now = Date.now();
    if (now < Number(state.currentShoesReadyAt || 0)) return;
    const cooldownEnd = Number(user.field.skillCooldowns && user.field.skillCooldowns[skill.name] || now);
    const remaining = Math.max(0, cooldownEnd - now);
    const passiveMultiplier = paradise.equipmentMultiplier(user, '해류를 거스르는 신발');
    const reduction = Math.min(5000 * passiveMultiplier, remaining * .08 * passiveMultiplier);
    user.field.skillCooldowns[skill.name] = Math.max(now, cooldownEnd - reduction);
    const stats = calculateUserStats(user);
    const recoveryRate = .03 * passiveMultiplier;
    if (!isBlackCurtainHealingBlocked(user)) resources.mp = Math.min(Number(stats.mp || 0), Number(resources.mp || 0) + Math.max(1, Math.round(Number(stats.mp || 0) * recoveryRate)));
    if (extra) {
        extra.mpAfter = resources.mp;
        extra.notice = (extra.notice ? extra.notice + ' / ' : '') + '해류를 거스르는 신발: 쿨타임 ' + (reduction / 1000).toFixed(1) + '초 감소' + (isBlackCurtainHealingBlocked(user) ? '' : ', MP ' + Number((recoveryRate * 100).toFixed(2)) + '% 회복');
        markTriggeredCombatEffect(extra, 'equipment', '해류를 거스르는 신발');
        markTriggeredCombatEffect(extra, 'combat', '쿨타임 감소');
        markTriggeredCombatEffect(extra, 'combat', 'MP 회복');
    }
    const cooldownSeconds = Math.max(0, 8 - (getEquippedSetCount(user, 'TCG의 유산') >= 2 ? 1 : 0));
    state.currentShoesReadyAt = now + cooldownSeconds * 1000;
    tcgEquipment.record(state, '해류를 거스르는 신발');
    activateFieldTcg(user, extra || {});
    if (!user.field.worldBoss) getFieldCooldowns(user).skillCooldowns = user.field.skillCooldowns;
}

function applyFieldDamageAction(user, context, rawDamage, extra, actionType, skill) {
    const resources = paradise.getResources(user);
    extra = extra || {};
    if (user.field?.paradise) { extra.paradiseHpBefore = Number(resources.hp); extra.paradiseMpBefore = Number(resources.mp); }
    if (actionType === 'skill') extra.isSkill = true;
    if (actionType === 'basic') extra.isBasic = true;
    extra.awakeningAttackKind = actionType === 'skill' && isUltimateSkillForUser(user, skill) ? 'ultimate' : actionType;
    const directStats = calculateUserStats(user);
    extra.attackElement = extra.rageElement || getAttackElement(user, actionType === 'skill' ? skill : null, directStats, context);
    if (actionType === 'basic' && cardAwakening.getPassive(user.main_card)?.effect === 'waterBasic') extra.attackElement = '수';
    extra.combatTargetKey = getFieldCombatTargetKey(user, context);
    if (skill) extra.skillName = skill.name;
    rawDamage *= berserk.ignite(user.field, extra.awakeningAttackKind, extra, Date.now());
    randoCharacters.prepareAttack(directStats, user.field, extra);
    ilionCards.prepareAttack(directStats, user.field, calculateCardSlotEffects(user), extra.combatTargetKey,
        context.type === 'normal' || context.type === 'dailyDungeon' || (context.type === 'training' && context.dungeon.kind === 'normal'), extra, Date.now());
    const isHellPillar = context && context.type === 'hell' && context.phase === 'pillar';
    if (isHellPillar) {
        extra.hitCount = 1;
        delete extra.comboHitCount;
        extra.attackUnitCount = 1;
        const equipmentState = getEquipmentCombatState(user);
        equipmentState.attackCount = Number(equipmentState.attackCount || 0) + 1;
        storeFieldActionEffectIds(user.name, extra.triggeredEffectIds, extra.attackElement);
        return buildHellPillarResult(user, extra);
    }
    if (directStats.equipment181) gear181.prepareAttack(directStats, getEquipmentCombatState(user), resources, user.field.skillCooldowns ||= {}, user.main_card?.id, extra, Date.now());
    if (!extra.hitCount && !extra.comboHitCount) extra.comboHitCount = getComboHitCount(directStats);
    extra.attackUnitCount = extra.hitCount ? 1 : Math.max(1, Number(extra.comboHitCount || 1));
    // 카드 슬롯효과 기반 per-공격 보정 (안성재/흠시원)
    const fieldSlot = calculateCardSlotEffects(user);
    // [무]속성 공격 시 최종 피해 증가
    if (!extra.attackElement && Number(fieldSlot.nonElementFinalDamage || 0) > 0) extra.finalDamageBonus = Number(extra.finalDamageBonus || 0) + Number(fieldSlot.nonElementFinalDamage || 0);
    // 10번째 공격마다 공격력 증가 (일반+스킬 모두 카운트, 연격 각각 별도 집계 — 실제 적용/카운터 전진은 build* 단계에서 처리)
    if (Number(fieldSlot.tenthHitFinalAtk || 0) > 0) {
        extra.tenthAtkBonus = Number(fieldSlot.tenthHitFinalAtk || 0);
        extra.tenthAtkStart = Number(user.field.attackCount || 0);
    }
    // 유서새김 표식: 방어력 감소(관통 보너스)
    const fieldBuffsForAttack = getFieldBuffs(user);
    if (user.field.mark && Date.now() < Number(user.field.mark.expired_at || 0)) extra.defReductionBonus = Number(extra.defReductionBonus || 0) + Number(user.field.mark.defReduce || 0);
    // 나인 멘스 모리스 패시브: 일반 공격/일반 취급 공격은 각 타격마다 중첩 (연격 각각, 실제 명중 수는 build 단계에서 반영)
    if ((extra.isBasic || extra.basicAttackSkill) && findUsableSkill(user, '나인 멘스 모리스')) extra.buildNmmStack = true;
    // 범인은 이 안에: 10초간 방어 관통력 부여
    if (fieldBuffsForAttack.pntBuff && Date.now() < Number(fieldBuffsForAttack.pntBuff.expired_at || 0)) extra.pntBonus = Number(extra.pntBonus || 0) + Number(fieldBuffsForAttack.pntBuff.value || 0);
    // 범인은 이 안에: 다음 기본 공격 시 최종 피해량 증가 (기본 공격에서만 1회 소모)
    if (extra.isBasic && fieldBuffsForAttack.nextFinalDamageBonus) {
        extra.finalDamageBonus = Number(extra.finalDamageBonus || 0) + Number(fieldBuffsForAttack.nextFinalDamageBonus.value || 0);
        delete fieldBuffsForAttack.nextFinalDamageBonus;
    }
    applyDailyDungeonEffectToAttack(user, extra, actionType);
    rawDamage = applyTranscendPreAttack(user, context, rawDamage, extra, actionType, skill);
    if (!(extra && (extra.summonAttack || extra.dotAttack))) {
        const nextOrder = getEquipmentAttackOrderPreview(user);
        if (nextOrder) extra.notice = (extra.notice ? extra.notice + ' / ' : '') + '다음 공격 순서: ' + nextOrder + '번째';
    }
    if (actionType == 'skill' && !(extra && extra.summonAttack)) applyCurrentSkillHitEquipment(user, skill, extra);
    let result;
    if (context.type == 'training') result = buildTrainingHuntResult(user, context.dungeon, rawDamage, extra);
    else if (context.type == 'hell') result = buildEliteHuntResult(user, context.dungeon, rawDamage, extra);
    else if (context.type == 'worldBoss') result = applyWorldBossDamageAction(user, context.boss, rawDamage, extra, actionType, skill);
    else if (context.type == 'elite') result = buildEliteHuntResult(user, context.dungeon, rawDamage, extra);
    else result = buildHuntResult(user, context.dungeon, rawDamage, extra);
    storeFieldActionEffectIds(user.name, extra.triggeredEffectIds, extra.attackElement);
    return result;
}

// 일반 필드의 카드/스킬/장비 계산을 그대로 쓰고, 처치·보상·사망만 회랑 규칙으로 처리한다.
function receiveParadiseDamage(user, received, receivedHits, stats, slots, lines, at = Date.now(), extra = {}) {
    const resources = paradise.getResources(user);
    const run = user.paradise, enemy = run.enemy, field = user.field;
    if (!extra.dotAttack && !extra.summonAttack) received = paradiseRoutes.incoming(user, received);
    if (receivedHits > 0 && run.mode !== 'hell' && !extra.dotAttack && !extra.summonAttack) (run.battle.mechanics ||= {}).enemyActionAt = at;
    received = Math.round(received * paradise.incomingMultiplier(user, received) * (received > 0 ? paradiseMechanics.incomingMultiplier(user) : 1) * paradiseFeatures.incomingMultiplier(user, received));
    received = Math.round(received * paradisePrism.incoming(user, received, extra, at));
    if (field.iktaeBot && field.iktaeBot.hp > 0 && at < Number(field.iktaeBot.expired_at || 0)) {
        const absorbed = Math.round(received * .30);
        received -= absorbed; field.iktaeBot.hp -= absorbed;
        lines.push('🤖 익테봇이 ' + comma(absorbed) + ' 피해를 대신 받았습니다.');
        if (field.iktaeBot.hp <= 0) { field.iktaeBot = null; clearFieldIktaeBot(user.name); }
    }
    received = consumeNextDamageReduction(user, received);
    if (isAwakeningInvincible(user.name, stats, at)) received = 0;
    const beforeShield = received;
    const shieldBefore = Number(getFieldShield(user)?.amount || 0);
    received = applyFieldShieldAbsorption(user, received, lines);
    extra.shieldAbsorbed = beforeShield - received;
    paradiseCharacters.onDamage(user, stats, beforeShield - received, received);
    const prismThorns = !extra.dotAttack && !extra.summonAttack ? paradisePrism.thorns(user, stats, beforeShield) : 0;
    const beforeHp = Number(resources.hp);
    resources.hp = paradise.survive(user, paradisePrism.rewind(user, stats, beforeHp, resolveAwakeningHp(user.name, stats, beforeHp, berserk.survive(user.field, Math.max(0, beforeHp - received), Date.now()), at), at), stats.hp);
    const lostHp = Math.max(0, beforeHp - resources.hp);
    run.battle.comeback += lostHp / Math.max(1, stats.hp);
    paradise.onDamageTaken(user, lostHp);
    paradisePrism.afterDamage(user, stats, at);
    paradiseRoutes.onDamage(user, stats, lostHp);
    const mechanicNotice = {};
    paradiseMechanics.onDamage(user, stats, beforeShield - received, lostHp, shieldBefore, mechanicNotice);
    paradiseFeatures.call('onDamage', user, stats, beforeShield - received, lostHp, shieldBefore, mechanicNotice);
    if (mechanicNotice.notice) lines.push(mechanicNotice.notice);
    lines.push('❗ 받은 피해 ' + comma(lostHp));
    if (received > 0 && receivedHits) {
        let reflected = 0;
        for (let i = 0; i < receivedHits; i++) reflected += applyDamageVariance(getThornsReflect(user, stats));
        reflected = paradiseRoutes.reflection(user, reflected);
        if (enemy.mirror) enemy.hp = require('./pvp').corridorMirrorReflection(enemy.mirror, reflected, at);
        else enemy.hp = Math.max(0, enemy.hp - reflected);
        if (field.elite) field.elite.hp = enemy.hp;
        if (reflected) lines.push('💥 가시 반사 ' + comma(reflected));
        const routeNotice = { summonAttack: true };
        paradiseRoutes.afterHit(user, stats, routeNotice);
        if (routeNotice.notice) lines.push(routeNotice.notice);
    }
    if (prismThorns > 0 && resources.hp > 0) {
        if (enemy.mirror) enemy.hp = require('./pvp').corridorMirrorReflection(enemy.mirror, prismThorns, at);
        else enemy.hp = Math.max(0, enemy.hp - prismThorns);
        if (field.elite) field.elite.hp = enemy.hp;
        extra.reflectedHits = [...(extra.reflectedHits || []), { damage: prismThorns, label: '가시 갑옷', fixed: true }];
        lines.push('가시 갑옷 반사 ' + comma(prismThorns));
    }
    applyDamageTakenSlotRecovery(user, stats.hp, received, slots, stats, lines);
    tryLowHpEquipmentEffects(user, stats.hp, lines);
    return received;
}

function advanceParadiseCombat(user, at = Date.now()) {
    const run = user.paradise;
    if (!paradise.active(user) || run.mode === 'hell' || run.phase !== 'combat' || paradise.isTimedOut(user, at)) return false;
    if (run.enemy?.mirror) return advanceParadiseMirror(user, at);
    const enemy = run.enemy, field = user.field, resources = paradise.getResources(user);
    let changed = false;
    const prismTick = paradisePrism.advance(user, at);
    if (prismTick?.defeated) {
        paradise.finish(user, 'defeated');
        run.combatSequence = Number(run.combatSequence || 0) + 1;
        run.combatEvents = [...(run.combatEvents || []), combatEffects.annotateEvent({ id: run.id + ':' + run.combatSequence, at, enemyId: enemy.id, actor: 'player', action: 'augment', effectTarget: 'actor',
            hits: [], damage: 0, receivedHits: [], received: 0, targetHp: enemy.hp, defeated: true, triggeredEffectIds: paradisePrism.drainCues(user) })].slice(-12);
        return true;
    }
    if (prismTick) changed = true;
    // 시각을 저장하므로 새로고침하거나 공격해도 몬스터의 공격 주기가 밀리지 않는다.
    const interval = paradise.enemyAttackInterval(enemy.kind) + paradisePrism.enemyIntervalBonus(user);
    field.nextEnemyAttackAt ||= Number(field.enteredAt || at) + interval;
    while (field.nextEnemyAttackAt <= at && paradise.active(user) && run.phase === 'combat' && run.enemy === enemy) {
        const time = field.nextEnemyAttackAt;
        // 결투 신청의 가속 동안에는 적의 공격 주기도 절반이다(그 공격의 시각으로 따진다).
        field.nextEnemyAttackAt += Math.round(interval * paradisePrism.enemyIntervalMultiplier(user, time));
        const stats = calculateUserStats(user), slots = calculateCardSlotEffects(user), lines = [];
        // 읽어 낸 살의: 미리 계산해 보여 준 공격이 그대로 들어온다.
        const planned = paradisePrism.takeForesight(user);
        const avoided = planned ? !!planned.avoided : Math.random() < Number(stats.avd || 0);
        const hit = avoided ? null : planned ? { finalDamage: planned.finalDamage, hitCount: planned.hitCount, criticalCount: planned.criticalCount } : calculateMonsterAttackHitResult(enemy, stats, slots, {});
        const incomingExtra = {};
        const received = receiveParadiseDamage(user, hit?.finalDamage || 0, hit?.hitCount || 0, stats, slots, lines, time, incomingExtra);
        if (avoided) lines.unshift('💨 공격을 회피했습니다.');
        paradisePrism.afterEnemyAttack(user, { avoided, planned: !!planned }, () => {
            const next = calculateUserStats(user), dodge = Math.random() < Number(next.avd || 0), roll = dodge ? null : calculateMonsterAttackHitResult(enemy, next, calculateCardSlotEffects(user), {});
            return { avoided: dodge, finalDamage: Number(roll?.finalDamage || 0), hitCount: Number(roll?.hitCount || 0), criticalCount: Number(roll?.criticalCount || 0) };
        });
        const defeated = resources.hp <= 0, cleared = enemy.hp <= 0 && !defeated;
        run.combatLog = [...lines, ...(run.combatLog || [])].slice(0, 18);
        changed = true;
        if (defeated) paradise.finish(user, 'defeated');
        else if (cleared) paradise.victory(user);
        run.combatSequence = Number(run.combatSequence || 0) + 1;
        run.combatEvents = [...(run.combatEvents || []), combatEffects.annotateEvent({
            id: run.id + ':' + run.combatSequence, at: time, enemyId: enemy.id, actor: 'enemy', action: 'basic',
            hits: [], damage: 0, received, receivedHits: avoided ? [{ avoided: true, damage: 0 }] : [{ damage: received, critical: !!hit?.criticalCount }, ...(incomingExtra.shieldAbsorbed > 0 ? [{ damage: incomingExtra.shieldAbsorbed, type: 'absorbed' }] : [])],
            ...(incomingExtra.reflectedHits ? { reflectedHits: incomingExtra.reflectedHits } : {}), triggeredEffectIds: paradisePrism.drainCues(user),
            targetHp: enemy.hp, defeated, cleared, ...paradiseWaveInfo(run, enemy)
        })].slice(-12);
        // 움직일수록 깊게: 적이 행동할 때마다 출혈이 한 번 터진다.
        const bleed = !defeated && !cleared ? paradisePrism.onEnemyAction(user) : 0;
        if (bleed > 0) buildParadiseHuntResult(user, bleed, paradiseBleedExtra());
    }
    return changed;
}

// 처치한 적 다음에 같은 전투의 다음 적이 나왔으면 그 순번을 사건에 싣는다(2마리 전투의 '다음 적 2 / 2').
function paradiseWaveInfo(run, enemy) {
    return run.enemy !== enemy && run.phase === 'combat' && run.enemy?.wave ? { nextWave: run.enemy.wave.index, waveTotal: run.enemy.wave.total } : {};
}
function paradiseBleedExtra() {
    return { hitCount: 1, disableCritical: true, disableEquipmentBonusDamage: true, summonAttack: true, dotAttack: true, isBotAutoAttack: true, paradiseDot: true, skillName: '행동성 출혈', attackElement: null };
}

function advanceParadiseMirror(user, at = Date.now()) {
    const resources = paradise.getResources(user);
    const run = user.paradise;
    if (!paradise.active(user) || paradise.isTimedOut(user, at) || run.phase !== 'combat' || !run.enemy?.mirror) return false;
    const enemy = run.enemy, stats = calculateUserStats(user), slots = calculateCardSlotEffects(user), lines = [];
    const result = require('./pvp').corridorMirrorTurn(enemy.mirror, user, stats, enemy.hp,
        (damage, count, time, extra) => receiveParadiseDamage(user, damage, count, stats, slots, lines, time, extra), at);
    if (!result.changed) return false;
    Object.assign(enemy, { hp: result.hp, maxHp: result.maxHp, mp: result.mp, maxMp: result.maxMp });
    if (user.field.elite) user.field.elite.hp = enemy.hp;
    run.combatLog = [...result.messages, ...lines, ...(run.combatLog || [])].slice(0, 18);
    const defeated = resources.hp <= 0, cleared = enemy.hp <= 0 && !defeated;
    if (defeated) paradise.finish(user, 'defeated');
    else if (cleared) paradise.victory(user);
    result.events.forEach((event, index) => {
        run.combatSequence = Number(run.combatSequence || 0) + 1;
        const last = index === result.events.length - 1, incoming = event.actor === 'opp';
        const hits = event.hits || [];
        run.combatEvents = [...(run.combatEvents || []), combatEffects.annotateEvent({
            ...event, id: run.id + ':' + run.combatSequence, enemyId: enemy.id,
            actor: incoming ? 'enemy' : 'player',
            dot: event.action === 'dot',
            action: event.action === 'attack' ? 'basic' : event.action === 'skill' ? 'skill' : 'tick',
            hits: incoming ? [] : hits, damage: incoming ? 0 : event.damage,
            receivedHits: incoming ? hits : [], received: incoming ? event.damage : 0,
            targetHp: enemy.hp, cleared: last && cleared, defeated: last && defeated
        })].slice(-12);
    });
    return true;
}

function buildParadiseHuntResult(user, rawDamage, extra) {
    const resources = paradise.getResources(user);
    const run = user.paradise;
    if (!paradise.active(user) || run.phase !== 'combat') return '❌ 낙원 화면에서 다음 선택을 완료해주세요.';
    if (paradise.isTimedOut(user)) return '❌ 탐험 제한 시간이 종료되었습니다.';
    const enemy = run.enemy, field = user.field;
    const presentationHits = [];
    const stats = calculateUserStats(user), slots = calculateCardSlotEffects(user);
    applyPetRegen(user, stats, null);
    cardAwakening.prepareAttack(stats, field, enemy, extra, extra.awakeningAttackKind || (extra.isBasic ? 'basic' : 'skill'), Date.now());
    const targetStats = enemy.mirror ? Object.assign({}, enemy, require('./pvp').getCorridorMirrorStats(enemy.mirror)) : enemy;
    const bonus = enemy.kind === 'normal' ? Number(stats.damageBonus || 0) + Number(slots.damageBonus || 0) : enemy.kind === 'elite' ? Number(stats.eliteDmg || 0) : Number(stats.bossDmg || 0);
    const raw = extra.precalculatedDamage ? Number(rawDamage) : Number(rawDamage) * (1 + bonus);
    extra.paradiseEnemyHpBefore = enemy.hp;
    paradise.prepareAttack(user, extra);
    paradiseCharacters.prepareAttack(user, stats, extra);
    paradiseMechanics.prepareAttack(user, stats, extra);
    paradiseFeatures.call('prepareAttack', user, stats, extra);
    paradiseRoutes.prepareAttack(user, extra);
    paradisePrism.prepareAttack(user, stats, extra);
    const attackExtra = Object.assign({}, extra, { finalDamageBonus: Number(extra.finalDamageBonus || 0) + getManaResonanceBonus(user, stats) });
    const hit = calculateAttackHitResult(raw, Math.max(0, Number(targetStats.def || 0) - Number(stats.atkDefReduce || 0)), Number(extra.pnt ?? stats.pnt ?? 0) + Number(extra.pntBonus || 0), stats, slots, attackExtra, getCombatStats(targetStats));
    const multiplier = paradise.attackMultiplier(user, extra);
    extra.paradiseAttackMultiplier = multiplier;
    hit.finalDamage = Math.max(0, Math.round(hit.finalDamage * multiplier));
    if (multiplier !== 1) for (const detail of hit.hitDetails || []) { detail.damage = Math.round(Number(detail.damage || 0) * multiplier); if (detail.fixedDamage) detail.fixedDamage = Math.round(detail.fixedDamage * multiplier); }
    paradiseFeatures.call('prepareHit', user, stats, extra, hit);
    paradise.modifyHit(user, extra, hit);
    paradiseCharacters.modifyHit(user, extra, hit);
    paradiseMechanics.modifyHit(user, stats, extra, hit);
    paradiseFeatures.call('modifyHit', user, stats, extra, hit);
    paradiseRoutes.modifyHit(user, stats, extra, hit);
    paradisePrism.modifyHit(user, stats, extra, hit);
    // 증강이 부여한 적 보호막도 갈림길 기믹 유무와 관계없이 소모한다.
    if (!enemy.mirror && extra.routeShieldAbsorbed == null) {
        combatShields.expire(enemy, Date.now());
        if (combatShields.summary(enemy, Date.now()).amount > 0) {
            const result = combatShields.absorb(enemy, hit.finalDamage);
            paradiseShieldHits.applyAbsorption(hit, result);
            extra.routeShieldAbsorbed = result.absorbed;
        }
    }
    let mirrorAbsorbed = [];
    if (enemy.mirror) {
        enemy.mirror.hp = enemy.hp;
        const result = require('./pvp').corridorMirrorHit(enemy.mirror, user, hit.finalDamage, extra);
        mirrorAbsorbed = (result.hits || []).filter(detail => ['absorbed', 'summonAbsorbed'].includes(detail.type));
        hit.finalDamage = result.damage; enemy.hp = result.hp;
        if (result.dodged) { hit.criticalCount = 0; hit.hitCount = 0; }
        if (result.reflectedDamage) resources.hp = paradise.survive(user, resolveAwakeningHp(user.name, stats, resources.hp, berserk.survive(user.field, Math.max(0, resources.hp - result.reflectedDamage), Date.now()), Date.now()), stats.hp);
    }
    extra.enemyShieldAbsorbed = Number(extra.routeShieldAbsorbed || 0) + mirrorAbsorbed.filter(detail => detail.type === 'absorbed').reduce((sum, detail) => sum + Number(detail.damage || 0), 0);
    const defeatedByReflection = resources.hp <= 0;
    paradise.afterAttack(user, extra, hit);
    applyNmmStackGain(user, extra, hit); applyTenthAtkCounter(user, extra, hit);
    queueBlackShadow(user, extra, hit.finalDamage); recordFieldJudgmentDamage(user, attackExtra, hit.finalDamage);
    if (!enemy.mirror) enemy.hp = Math.max(0, enemy.hp - hit.finalDamage);
    if (field.elite) field.elite.hp = enemy.hp;
    paradiseRoutes.afterHit(user, stats, extra);
    if (field.rage?.name) berserk.onHit(field, extra, hit.finalDamage, hit?.criticalCount, extra?.combatTargetKey, field.skillCooldowns, Date.now());
    randoCharacters.onHit(stats, field, hit.hitCount, extra, enemy.hp === 0 ? 1 : 0, Date.now());
    paradiseCharacters.afterHit(user, stats, extra, hit);
    paradiseMechanics.afterHit(user, stats, extra, hit);
    paradisePrism.afterHit(user, stats, extra, hit);
    if (!defeatedByReflection) paradiseFeatures.call('afterHit', user, stats, extra, hit);
    if (run.effects.focus) run.focus = Math.min(.50, Number(run.focus || 0) + .05 * Number(hit.criticalCount || 0));
    const lines = ['⚔️ ' + enemy.name + '에게 ' + comma(hit.finalDamage) + ' 피해' + (hit.criticalCount ? ' · 치명타 ' + hit.criticalCount + '회' : '')];
    if (extra.notice) lines.push(extra.notice);
    if (extra.mpCost != null) lines.push((extra.resourceLabel || 'MP') + ' ' + comma(extra.mpCost) + ' 소모');
    const manual = !extra.summonAttack && !extra.dotAttack && !extra.isBotAutoAttack;
    let playerCues = [], counterEvent = null, counterBleed = 0;
    if (manual) {
        applyAttackPotentialRecovery(user, stats, lines);
        if (extra.lifeStealFromPreMitigation) applyFlatSkillRecovery(user, stats.hp, raw * Number(extra.lifeStealFromPreMitigation), stats, lines);
        if (extra.skillHpRecovery) applyFlatSkillRecovery(user, stats.hp, extra.skillHpRecovery, stats, lines);
        if (extra.skillMpRecovery) applySkillMpRecovery(user, stats.mp, extra.skillMpRecovery, stats, lines);
        applySkillRecovery(user, stats.hp, extra, lines);
        if (run.mode === 'hell' && enemy.hp > 0 && !enemy.mirror) {
            let received, receivedHits = 1;
            const incoming = Math.random() < Number(stats.avd || 0) ? null : calculateMonsterAttackHitResult(targetStats, stats, slots, extra);
            received = incoming ? incoming.finalDamage : 0;
            receivedHits = incoming ? Number(incoming.hitCount || 1) : 0;
            if (!incoming) lines.push('💨 공격을 회피했습니다.');
            const incomingExtra = {};
            received = receiveParadiseDamage(user, received, receivedHits, stats, slots, lines, Date.now(), incomingExtra);
            if (received > 0) presentationHits.push({ damage: received, critical: false });
            if (incomingExtra.shieldAbsorbed > 0) presentationHits.push({ damage: incomingExtra.shieldAbsorbed, type: 'absorbed' });
        }
        // 결투 신청(첫 일반 스킬)과 원펀치 룰(일반 공격): 그 직후 적이 즉시 반격한다. 반격은 플레이어 사건 다음의 적 사건으로 보인다.
        const reply = paradisePrism.counter(user, extra);
        if (reply) {
            playerCues = paradisePrism.drainCues(user);
            const replyStats = calculateUserStats(user), dodge = Math.random() < Number(replyStats.avd || 0);
            const incoming = dodge ? null : calculateMonsterAttackHitResult(targetStats, replyStats, slots, { receivedDamageMul: reply.mul });
            const replyExtra = { counter: true };
            const received = receiveParadiseDamage(user, incoming?.finalDamage || 0, incoming?.hitCount || 0, replyStats, slots, lines, Date.now(), replyExtra);
            if (dodge) lines.push('💨 반격을 회피했습니다.');
            if (reply.resetTimer) field.nextEnemyAttackAt = Date.now() + Math.round((paradise.enemyAttackInterval(enemy.kind) + paradisePrism.enemyIntervalBonus(user)) * paradisePrism.enemyIntervalMultiplier(user));
            paradisePrism.afterCounter(user);
            counterEvent = { received, receivedHits: dodge ? [{ avoided: true, damage: 0 }] : [{ damage: received, critical: !!incoming?.criticalCount }, ...(replyExtra.shieldAbsorbed > 0 ? [{ damage: replyExtra.shieldAbsorbed, type: 'absorbed' }] : [])],
                reflectedHits: replyExtra.reflectedHits, triggeredEffectIds: [...reply.cues, ...paradisePrism.drainCues(user)] };
            if (enemy.hp > 0 && resources.hp > 0) counterBleed = paradisePrism.onEnemyAction(user);
        }
    }
    if (run.effects.noHealing) {
        resources.hp = Math.min(resources.hp, Number(extra.paradiseHpBefore ?? resources.hp));
        resources.mp = Math.min(resources.mp, Number(extra.paradiseMpBefore ?? resources.mp));
    }
    run.combatLog = [...lines, ...(run.combatLog || [])].slice(0, 18);
    const defeated = defeatedByReflection || resources.hp <= 0;
    if (defeated) resources.hp = 0;
    if (defeated) { const result = paradise.finish(user, 'defeated'); lines.push(run.mode === 'hell' ? '지옥 탐험이 끝났습니다. 마지막 클리어 층의 보상 상자를 확인해주세요.' : result.message); }
    else if (enemy.hp <= 0) { paradise.victory(user); lines.push('전투 승리!'); }
    else if (manual) setNextFieldActionAt(user);
    // 전투 연출에는 회복과 섞인 HP 차이가 아니라 엔진이 판정한 타격을 전달한다.
    const hits = (hit.hitDetails || []).flatMap(detail => {
        const fixed = Math.min(detail.damage, Math.max(0, Number(detail.fixedDamage || 0)));
        return [...(detail.shieldAbsorbed > 0 ? [{ damage: detail.shieldAbsorbed, type: 'absorbed', critical: !!detail.isCritical, label: detail.label }] : []),
            { damage: detail.damage - fixed, critical: !!detail.isCritical, destiny: !!detail.isDestinyDamage, label: detail.label },
            ...(fixed > 0 ? [{ damage: fixed, fixed: true, label: detail.label || '고정 피해' }] : [])].filter(part => part.damage > 0);
    });
    // 거울의 회피/방어가 최종 피해를 바꾼 경우 타격별 숫자에도 같은 판정을 반영한다.
    const hpHits = hits.filter(detail => detail.type !== 'absorbed');
    const detailTotal = hpHits.reduce((sum, detail) => sum + detail.damage, 0);
    if (detailTotal && detailTotal !== hit.finalDamage) {
        let remaining = hit.finalDamage;
        hpHits.forEach((detail, index) => { detail.damage = index === hpHits.length - 1 ? remaining : Math.min(remaining, Math.round(detail.damage * hit.finalDamage / detailTotal)); remaining -= detail.damage; });
    }
    if (!hits.length && hit.finalDamage > 0) hits.push({ damage: hit.finalDamage, critical: !!hit.criticalCount });
    hits.push(...mirrorAbsorbed);
    if (extra.routeShieldAbsorbed > 0 && !hit.shieldedHitDetails) hits.push({ damage: extra.routeShieldAbsorbed, type: 'absorbed' });
    run.combatSequence = Number(run.combatSequence || 0) + 1;
    const event = combatEffects.annotateEvent({
        id: run.id + ':' + run.combatSequence, at: Date.now(), enemyId: enemy.id,
        action: manual ? extra.isBasic && !extra.prismSkill && !extra.rageHit ? 'basic' : 'skill' : 'tick', skillName: (!manual && extra.rageCue ? extra.skillName + ' ' + extra.rageCue : extra.skillName) || null,
        berserkCutscene: manual && extra.rageHit ? berserk.scene(user.main_card, extra.skillName, user.field) : null,
        uniqueCutscene: manual && !extra.isBasic && extra.skillName ? getUniqueAvatarCutscene(user, extra.skillName) : null,
        ...(extra.stoneCast ? { stoneBranch: extra.stoneBranch || 'shared' } : {}),
        dot: !!extra.paradiseDot || !!extra.dotAttack && !extra.isBotAutoAttack,
        triggeredEffectIds: [...(extra.triggeredEffectIds || []), ...playerCues, ...paradisePrism.drainCues(user)], effectElement: extra.attackElement || null,
        receivedEffectElement: enemy.element || null, hits, damage: hit.finalDamage,
        receivedHits: presentationHits, received: presentationHits.filter(detail => detail.type !== 'absorbed').reduce((sum, detail) => sum + detail.damage, 0),
        criticalCount: hit.criticalCount || 0, targetHp: enemy.hp,
        cleared: enemy.hp <= 0 && !defeated, defeated, ...paradiseWaveInfo(run, enemy)
    });
    // 검무처럼 한 행동이 여러 번 때리면 사건을 모아 두었다가 한 번에 묶어 보낸다(extra.eventSink).
    const record = item => { if (extra.eventSink) extra.eventSink.push(item); else run.combatEvents = [...(run.combatEvents || []), item].slice(-12); };
    record(event);
    if (counterEvent) {
        run.combatSequence++;
        record(combatEffects.annotateEvent({ id: run.id + ':' + run.combatSequence, at: Date.now(), enemyId: enemy.id, actor: 'enemy', action: 'basic', counter: true,
            hits: [], damage: 0, ...counterEvent, targetHp: enemy.hp, defeated, cleared: false }));
    }
    if (counterBleed > 0 && paradise.active(user) && run.phase === 'combat' && run.enemy === enemy) buildParadiseHuntResult(user, counterBleed, Object.assign(paradiseBleedExtra(), extra.eventSink ? { eventSink: extra.eventSink } : {}));
    return lines.join('\n');
}

// 훈련장 복사본에만 적용한다. 필드/보스 상태, 퀘스트 진행도, 보상은 건드리지 않는다.
function buildTrainingHuntResult(user, target, rawDamage, extra) {
    const training = user.field.training;
    const stats = calculateUserStats(user);
    applyPetRegen(user, stats, null);
    const slotEffects = calculateCardSlotEffects(user);
    cardAwakening.prepareAttack(stats, user.field, training, extra, extra.awakeningAttackKind || 'basic', Date.now());
    const contextBonus = target.kind == 'boss' ? Number(stats.bossDmg || 0) : target.kind == 'elite' ? Number(stats.eliteDmg || 0) : Number(stats.damageBonus || 0);
    const slotDamageBonus = target.kind == 'elite' ? 0 : Number(slotEffects.damageBonus || 0);
    const raw = extra.precalculatedDamage ? Number(rawDamage) : Number(rawDamage) * (1 + slotDamageBonus) * (1 + contextBonus) * Math.max(0, 1 + Number(target.takenDamage || 0));
    const attackExtra = Object.assign({}, extra, { finalDamageBonus: Number(extra.finalDamageBonus || 0) + getManaResonanceBonus(user, stats) });
    const hit = calculateAttackHitResult(raw, Math.max(0, target.def - Number(stats.atkDefReduce || 0)), (extra.pnt != null ? extra.pnt : stats.pnt) + Number(extra.pntBonus || 0), stats, slotEffects, attackExtra, getCombatStats(target));
    applyNmmStackGain(user, extra, hit);
    applyTenthAtkCounter(user, extra, hit);
    queueBlackShadow(user, extra, hit.finalDamage);
    recordFieldJudgmentDamage(user, attackExtra, hit.finalDamage);
    training.targetHp = Math.max(0, training.targetHp - hit.finalDamage);
    if (user.field.rage?.name) berserk.onHit(user.field, extra, hit.finalDamage, hit?.criticalCount, extra?.combatTargetKey, user.field.skillCooldowns, Date.now());
    randoCharacters.onHit(stats, user.field, hit.hitCount, extra, training.targetHp === 0 ? 1 : 0, Date.now());
    const metrics = training.metrics;
    if (!metrics.startedAt) metrics.startedAt = Date.now();
    metrics.damage += hit.finalDamage;
    metrics.hits += hit.hitCount;
    metrics.criticals += hit.criticalCount;
    metrics.lastDamage = hit.finalDamage;
    metrics.maxDamage = Math.max(metrics.maxDamage, hit.finalDamage);
    if (!training.targetHp) { metrics.kills++; training.targetHp = target.hp; }
    const lines = formatHitDetailLines(hit, '⚔️ 훈련장 허수아비에게 ', '피해를 입혔습니다!');
    if (extra.notice) lines.push('- ' + extra.notice);
    if (extra.mpCost != null) lines.push('- ' + (extra.resourceLabel || 'MP') + ' ' + comma(extra.mpCost) + ' 소모');
    if (Number(extra.lifeStealFromPreMitigation || 0) > 0) applyFlatSkillRecovery(user, stats.hp, raw * Number(extra.lifeStealFromPreMitigation), stats, lines);
    if (Number(extra.skillHpRecovery || 0) > 0) applyFlatSkillRecovery(user, stats.hp, extra.skillHpRecovery, stats, lines);
    if (Number(extra.skillMpRecovery || 0) > 0) applySkillMpRecovery(user, stats.mp, extra.skillMpRecovery, stats, lines);
    if (!extra.summonAttack && !extra.dotAttack) {
        applyAttackPotentialRecovery(user, stats, lines);
        if (target.counterAttack) {
            const incoming = Number(stats.avd || 0) > 0 && Math.random() < stats.avd ? null : calculateMonsterAttackHitResult(target, stats, slotEffects, extra);
            let received = consumeNextDamageReduction(user, incoming ? incoming.finalDamage : 0);
            if (isAwakeningInvincible(user.name, stats)) received = 0;
            received = applyFieldShieldAbsorption(user, received, lines);
            const beforeHp = Number(user.hp);
            user.hp = Math.max(1, resolveAwakeningHp(user.name, stats, beforeHp, berserk.survive(user.field, Math.max(0, beforeHp - received), Date.now())));
            received = Math.max(0, beforeHp - user.hp);
            metrics.received += received;
            if (incoming) lines.push('❗ 훈련장 허수아비에게 ' + combatAmounts.exact(received) + ' 피해를 입었습니다!');
            else lines.push('💨 훈련장 허수아비의 공격을 회피했습니다!');
            applyDamageTakenSlotRecovery(user, stats.hp, received, slotEffects, stats, lines);
        }
        applySkillRecovery(user, stats.hp, extra, lines);
        if (!extra.skipPassiveMpRecovery) applySkillMpRecovery(user, stats.mp, getPassiveMpRecovery(user), stats, lines);
        tryLowHpEquipmentEffects(user, stats.hp, lines);
        setNextFieldActionAt(user);
    }
    return lines.join('\n');
}

async function applyWorldBossDamageAction(user, boss, rawDamage, extra, actionType, skill) {
    extra = extra || {};
    extra.awakeningAttackKind = actionType === 'skill' && isUltimateSkillForUser(user, skill) ? 'ultimate' : actionType;
    if (actionType === 'basic') extra.isBasic = true;
    if (actionType === 'skill') extra.isSkill = true;
    const stats = calculateUserStats(user);
    applyPetRegen(user, stats, null);
    const slotEffects = calculateCardSlotEffects(user);
    forceDefeatExpiredWorldBoss(boss);
    const state = getWorldBossState(boss.name);
    if (Number(state.hp || 0) <= 0) {
        clearWorldBossSkillTimer(user.name);
        user.field = null;
        return '❌ ' + boss.name + '은(는) 이미 사망 상태입니다.';
    }
    const damage = actionType == 'skill' ? Number(rawDamage || 0) * (1 + Number(slotEffects.damageBonus || 0)) : rawDamage;
    const result = dealDamageToWorldBoss(user, boss, damage, extra || {});
    if (!(extra && extra.summonAttack) && !(extra && extra.isBotAutoAttack)) recordQuestEvent(user, 'worldboss', { boss: boss.name });
    const prefix = actionType == 'skill' && skill ? '✨ ' + skill.name + '! ' : '⚔️ ';
    const lines = formatWorldBossDamageLines(boss, result, prefix);
    if (extra && extra.notice) lines.push('- ' + extra.notice);
    if (extra && extra.shieldNotice) lines.push('- ' + extra.shieldNotice);
    if (extra && typeof extra.mpCost != 'undefined') lines.push('- ' + (extra.resourceLabel || 'MP') + ' ' + comma(extra.mpCost) + ' 소모 (' + comma(extra.mpAfter) + '/' + comma(extra.maxMp) + ')');
    // 공격 시 HP/MP 회복(잠재능력)은 일반/엘리트 사냥과 동일하게 월드보스 공격에서도 발동
    applyAttackPotentialRecovery(user, stats, lines);
    grantWorldBossThresholdRewards(user, boss, getWorldBossState(boss.name), lines, '[ 월드보스 딜량 달성 보상 ]');
    if (extra && Number(extra.lifeStealFromPreMitigation || 0) > 0) applyFlatSkillRecovery(user, Number(stats.hp || 0), damage * Number(extra.lifeStealFromPreMitigation || 0), stats, lines);
    if (extra && Number(extra.skillHpRecovery || 0) > 0) applyFlatSkillRecovery(user, Number(stats.hp || 0), Number(extra.skillHpRecovery || 0), stats, lines);
    if (extra && Number(extra.skillMpRecovery || 0) > 0) applySkillMpRecovery(user, Number(stats.mp || 0), Number(extra.skillMpRecovery || 0), stats, lines);
    if (!extra || !extra.skipPassiveMpRecovery) {
        const passiveMp = actionType == 'skill' ? getPassiveMpRecovery(user) : 0;
        if (passiveMp > 0) applySkillMpRecovery(user, Number(stats.mp || 0), passiveMp, stats, lines);
    }
    resolveBlackCurtainDamageRetaliation(user, boss, result, lines);
    appendWorldBossStatusLines(lines, user, boss, result);
    if (Number(result.after) <= 0) await finalizeWorldBossDefeat(user, boss, lines);
    else defeatWorldBossPlayer(user, boss, lines);
    if (user.field) setWorldBossNextActionAt(user);
    return lines.join('\n');
}

function useSkillInField(user, skillName, channel) {
    if (paradise.isTimedOut(user)) { paradise.advanceTime(user); return '제한 시간이 종료되어 천상에서 자동 귀환했습니다.'; }
    const resources = paradise.getResources(user);
    if (user.field?.paradise && user.paradise?.phase !== 'combat') return '❌ 낙원 화면에서 다음 선택을 완료해주세요.';
    const blockedSkill = paradiseCharacters.skillBlocked(user) || paradiseRoutes.skillBlocked(user);
    if (blockedSkill) return '❌ ' + blockedSkill;
    if (user && user.name) storeFieldActionEffectIds(user.name, []);
    if (!user.field || !user.field.name) return '❌ 필드에 입장한 상태가 아닙니다.';
    if (calculateUserStats(user).kino && user.field.kino.exhausted) return '❌ 정신력이 30까지 회복될 때까지 전투불능 상태입니다.';
    if (channel) activeFieldChannels[user.name] = channel;
    if (user.field.iktaeBot) ensureFieldIktaeBotTimer(user, channel);
    if (user.field.sunata) ensureFieldSunataTimer(user, channel);
    if (user.field.mark) ensureFieldMarkTimer(user, channel);
    if (skillName == '자폭') return executeSelfDestructInField(user);
    if (user.field.worldBoss) {
        ensureWorldBossSkillTimer(user, channel);
        if (skillName && findUsableSkill(user, skillName)) return executeMainCardSkillInField(user, skillName);
        return useWorldBossChosenSkill(user, skillName);
    }
    if (user.field.paradise) {
        const beforeHp = Number(resources.hp);
        const stone = paradiseStones.skill(user);
        const gainedSkill = stone?.name === skillName ? stone : paradiseMechanics.skills(user).find(skill => skill.name === skillName) || paradisePrism.skills(user).find(skill => skill.name === skillName);
        const result = gainedSkill?.replay ? replayParadiseSkill(user, gainedSkill) : gainedSkill ? executeParadiseSkillInField(user, gainedSkill) : executeMainCardSkillInField(user, skillName);
        if (paradise.active(user) && user.paradise.effects.noHealing) {
            resources.hp = Math.min(resources.hp, beforeHp);
            if (user.field.paradiseMpCeiling != null) resources.mp = Math.min(resources.mp, user.field.paradiseMpCeiling);
        }
        return result;
    }
    return executeMainCardSkillInField(user, skillName);
}

// 리플레이: 마지막 일반 스킬을 자원 소모 없이 다시 쓴다. 다시 쓴 스킬의 원래 쿨타임은 그대로 둔다.
function replayParadiseSkill(user, skill) {
    const now = Date.now(), field = user.field, cooldowns = field.skillCooldowns ||= {};
    if (now < Number(field.nextActionAt || 0)) return '❌ 아직 행동할 수 없습니다.';
    if (now < Number(cooldowns[skill.name] || 0)) return '❌ 스킬 쿨타임입니다.';
    const target = paradisePrism.replayTarget(user);
    if (!target) return '❌ 다시 쓸 일반 스킬이 없습니다.';
    const run = user.paradise, battleState = run.battle.prism ||= {}, expedition = run.prism ||= {}, saved = cooldowns[target];
    cooldowns[target] = 0; battleState.replayFree = target; expedition.replaying = true;
    (run.prismCues ||= []).push('augment:replay');
    const gained = paradisePrism.skills(user).find(entry => entry.name === target) || paradiseMechanics.skills(user).find(entry => entry.name === target);
    let result;
    try { result = gained ? executeParadiseSkillInField(user, gained) : executeMainCardSkillInField(user, target); }
    finally { delete battleState.replayFree; delete expedition.replaying; }
    cooldowns[target] = saved;
    if (String(result).startsWith('❌')) { run.prismCues = (run.prismCues || []).filter(id => id !== 'augment:replay'); return result; }
    const stats = calculateUserStats(user);
    cooldowns[skill.name] = Date.now() + skill.cooldown * getSkillCooldownRate(stats, true) * paradise.cooldownMultiplier(user);
    tcgEquipment.outsideAttack(getEquipmentCombatState(user), extra => field181SkillUsed(user, stats, skill.name, extra, Date.now()));
    return '리플레이, ' + target + '\n' + result;
}

function executeParadiseSkillInField(user, skill) {
    if (skill.prism && skill.utility) { const outcome = paradisePrism.useUtility(user, skill); return outcome.error ? '❌ ' + outcome.error : outcome.message; }
    const now = Date.now(), resources = paradise.getResources(user), field = user.field;
    if (skill.prism && paradisePrism.disabledReason(user, skill)) return '❌ ' + paradisePrism.disabledReason(user, skill);
    if (now < Number(field.nextActionAt || 0)) return '❌ 아직 행동할 수 없습니다.';
    if (now < Number(field.skillCooldowns[skill.name] || 0)) return '❌ 스킬 쿨타임입니다.';
    if (skill.id === 'skillRupture' && !paradiseMechanics.dots(user).length) return '❌ 폭발시킬 지속 피해가 없습니다.';
    if (skill.id === 'skillWardShatter' && !getFieldShield(user)?.amount) return '❌ 던질 보호막이 없습니다.';
    const context = getFieldCombatContext(user);
    if (context.error) return context.error;
    const stats = calculateUserStats(user), maxResource = stats.kino ? stats.mental : stats.mp;
    const stone = skill.id === 'stoneThrow';
    const synthetic = { name: skill.name, mp_cost: 0, cooltime: skill.cooldown, element: skill.element };
    const equipmentSkill = stone ? prepareTranscendSkillEffects(user, synthetic, stats) : null;
    const payment = paradiseMechanics.payment(user, stats, skill.prism ? paradisePrism.skillCost(user, skill, stats) : stone ? 0 : Math.ceil(maxResource * skill.ratio), skill.name);
    if (stats.ehyu && payment.cost) {
        if (!ehyu.spend(stats, field, resources, payment.cost, now)) return '❌ ' + ehyu.insufficient;
        Object.assign(stats, calculateUserStats(user));
    } else if (stats.kino) {
        if (!randoCharacters.spendMental(stats, field, payment.cost, now)) return '❌ 정신력이 부족합니다.';
    } else {
        if (resources.mp < payment.cost) return '❌ MP가 부족합니다.';
        resources.mp -= payment.cost;
    }
    resources.hp = Math.max(1, resources.hp - payment.hpCost - Math.floor(resources.hp * Number(skill.hpCost || 0)));
    if (equipmentSkill) {
        field.equipmentState = equipmentSkill.state;
        if (equipmentSkill.hpAfter !== undefined) resources.hp = Math.max(1, Number(equipmentSkill.hpAfter));
        if (equipmentSkill.selfShield) grantFieldShield(user, 'equipment:심해의 갑옷', equipmentSkill.selfShield);
    }
    field.paradiseMpCeiling = resources.mp;
    berserk.gauge(stats, field, field.enteredAt, now, 3);
    berserk.spendMp(field, stats.kino || stats.ehyu ? 0 : payment.cost, now);
    paradise.onSkillUsed(user, stats.kino || stats.ehyu ? 0 : payment.cost, skill.name);
    const extra = { ...equipmentSkill?.extra, isSkill: true, skillName: skill.name, mpCost: payment.cost, resourceLabel: stats.ehyu ? 'HP' : stats.kino ? '정신력' : 'MP' };
    if (equipmentSkill?.shadowDamageRate) extra.shadowDamageRate = equipmentSkill.shadowDamageRate;
    if (stone) paradiseCharacters.onSkill(user, synthetic, stats, extra);
    paradiseMechanics.onSkill(user, skill.name, stats, extra);
    paradiseFeatures.call('onSkill', user, skill.name, stats, extra);
    const damage = stone ? paradiseStones.cast(user, stats, extra) : skill.prism ? paradisePrism.activeSkill(user, skill, stats, extra) : paradiseMechanics.activeSkill(user, skill, stats, extra);
    if (stone) { equipmentSkill.extra = extra; commitFieldSkillCooldown(user, synthetic, stats, equipmentSkill, now); }
    else {
        field.skillCooldowns[skill.name] = now + skill.cooldown * getSkillCooldownRate(stats, true) * paradise.cooldownMultiplier(user);
        field181SkillUsed(user, stats, skill.name, extra, now);
        paradiseFeatures.call('afterCooldown', user, skill.name);
    }
    if (skill.prism && skill.id === 'swordDance') return swordDanceInField(user, context, extra);
    return applyFieldDamageAction(user, context, damage, extra, 'skill', synthetic);
}

// 검무: 공격력의 50%로 일반 공격 8번(고정). 한 타 한 타가 일반 공격이자 직접 공격이라 증강과 장비의 일반 공격 효과가 타마다 붙는다. 연격은 없다.
// 화면에는 검무 한 번(그 사이의 모든 타격)과 그사이 적의 반격 한 번으로 묶어 보낸다. 적이 쓰러지거나 전투가 끝나면 남은 타는 멈춘다.
function swordDanceInField(user, context, skillExtra) {
    const run = user.paradise, sink = [], results = [], logBefore = run.combatLog || [];
    const stats = calculateUserStats(user), slots = calculateCardSlotEffects(user);
    const raw = Math.round(Number(stats.atk || 0) * .50 * (1 + Number(stats.afterBasic || 0) + Number(slots.basicDamageBonus || 0)));
    const target = run.enemy?.name || '적';
    for (let strike = 1; strike <= 8; strike++) {
        if (!paradise.active(user) || run.phase !== 'combat' || !run.enemy || run.enemy.hp <= 0) break;
        const enemy = run.enemy;
        // 검무는 8회 고정이라 한 타는 늘 1회 타격이다(hitCount 1). 연격과 연격 수를 바꾸는 효과(한 칸씩 오르는 검무 등)는 붙지 않는다.
        const extra = { skillName: '검무', danceStrike: strike, hitCount: 1, eventSink: sink, ...(strike === 1 ? { mpCost: skillExtra.mpCost, resourceLabel: skillExtra.resourceLabel } : {}) };
        const result = applyFieldDamageAction(user, context, raw, extra, 'basic', null);
        results.push(String(result || ''));
        // 이 타 직후의 증강 지속 상태(정복자 중첩, 갑옷 균열, 꽃 등). 적을 쓰러뜨린 타는 다음 적의 상태라 넣지 않는다.
        const hit = sink.findLast(item => item.actor !== 'enemy' && item.action === 'basic');
        if (hit && !('danceAuras' in hit)) hit.danceAuras = run.enemy === enemy && !hit.cleared ? paradisePrism.view(user) : null;
        if (String(result).startsWith('❌') || run.enemy !== enemy) break;
    }
    paradisePrism.afterAction(user);
    const strikes = sink.filter(item => item.actor !== 'enemy' && item.action === 'basic'), replies = sink.filter(item => item.actor === 'enemy');
    const rest = sink.filter(item => !strikes.includes(item) && !replies.includes(item)), merged = [];
    const sum = (list, key) => list.reduce((total, item) => total + Number(item[key] || 0), 0), union = (list, key) => [...new Set(list.flatMap(item => item[key] || []))];
    // 맞공격이 몇 번째 타 뒤에 왔는지(화면이 그 타에 맞춰 보인다).
    const replyStrike = new Map(); let current = 0;
    for (const item of sink) { if (strikes.includes(item)) current = strikes.indexOf(item) + 1; else if (replies.includes(item)) replyStrike.set(item, current); }
    if (strikes.length) {
        const last = strikes.at(-1), { effectIds, danceAuras, ...base } = last;
        run.combatSequence = Number(run.combatSequence || 0) + 1;
        merged.push(combatEffects.annotateEvent({ ...base, id: run.id + ':' + run.combatSequence, enemyId: strikes[0].enemyId, action: 'skill', skillName: '검무',
            hits: strikes.flatMap((item, index) => (item.hits || []).map(({ effectIds: _, ...hit }) => ({ ...hit, strike: index + 1 }))),
            damage: sum(strikes, 'damage'), criticalCount: sum(strikes, 'criticalCount'), triggeredEffectIds: union(strikes, 'triggeredEffectIds'),
            receivedHits: strikes.flatMap(item => item.receivedHits || []), received: sum(strikes, 'received'),
            // 타마다 터진 신호와 그 타 직후의 지속 상태. 화면은 strikeInterval(ms)마다 한 타씩 차례로 보인다.
            strikeInterval: 100, strikes: strikes.map(item => ({ cues: item.triggeredEffectIds || [], auras: item.danceAuras ?? null })),
            cleared: strikes.some(item => item.cleared), defeated: strikes.some(item => item.defeated) }));
    }
    if (replies.length) {
        run.combatSequence = Number(run.combatSequence || 0) + 1;
        const reflected = replies.flatMap(item => item.reflectedHits || []);
        merged.push(combatEffects.annotateEvent({ id: run.id + ':' + run.combatSequence, at: Date.now(), enemyId: replies[0].enemyId, actor: 'enemy', action: 'basic', counter: true, hits: [], damage: 0,
            receivedHits: replies.flatMap(item => (item.receivedHits || []).map(({ effectIds: _, ...hit }) => ({ ...hit, strike: replyStrike.get(item) || 0 }))), received: sum(replies, 'received'),
            ...(reflected.length ? { reflectedHits: reflected.map(({ effectIds: _, ...hit }) => hit) } : {}),
            triggeredEffectIds: union(replies, 'triggeredEffectIds'), targetHp: replies.at(-1).targetHp, defeated: replies.some(item => item.defeated), cleared: false }));
    }
    run.combatEvents = [...(run.combatEvents || []), ...merged, ...rest].slice(-12);
    if (!strikes.length) return results.find(text => text.startsWith('❌')) || '❌ 검무를 쓸 수 없습니다.';
    const damage = sum(strikes, 'damage'), crits = sum(strikes, 'criticalCount');
    const detail = [...new Set(results.flatMap(text => text.split('\n')).filter(line => line && !line.startsWith('⚔️ ') && !line.startsWith('❌')))];
    const lines = ['⚔️ ' + target + '에게 검무 ' + strikes.length + '타, ' + comma(damage) + ' 피해' + (crits ? ' · 치명타 ' + crits + '회' : ''), ...detail];
    run.combatLog = [...lines, ...logBefore].slice(0, 18);
    return lines.join('\n');
}

function executeSelfDestructInField(user) {
    const resources = paradise.getResources(user);
    if (!getEquippedNamed(user, '카카오의 계략')) return '❌ 사용할 수 없는 스킬입니다.';
    const now = Date.now();
    if (now < Number(user.field.nextActionAt || 0)) return '❌ 아직 행동할 수 없습니다. (' + Math.ceil((user.field.nextActionAt - now) / 1000) + '초)';
    const botActive = !!(user.field.iktaeBot && Number(user.field.iktaeBot.expired_at || 0) > now && Number(user.field.iktaeBot.hp || 0) > 0);
    const sunataActive = !!(user.field.sunata && Number(user.field.sunata.expired_at || 0) > now);
    if (!botActive && !sunataActive) return '❌ 익테봇 또는 수나타가 소환 중일 때만 자폭을 사용할 수 있습니다.';
    const context = getFieldCombatContext(user);
    if (context.error) return context.error;
    if (context.type == 'hell' && context.phase == 'pillar') return '❌ 기둥에는 자폭을 사용할 수 없습니다.';
    const stats = calculateUserStats(user);
    berserk.gauge(stats, user.field, user.field.enteredAt, now, 3);
    const syntheticSkill = { name: '자폭', mp_cost: 0, cooltime: 0 };
    const equipmentSkill = prepareTranscendSkillEffects(user, syntheticSkill, stats);
    user.field.equipmentState = equipmentSkill.state;
    if (typeof equipmentSkill.hpAfter != 'undefined') resources.hp = Math.max(1, Number(equipmentSkill.hpAfter));
    if (equipmentSkill.selfShield) grantFieldShield(user, 'equipment:심해의 갑옷', equipmentSkill.selfShield);
    const stage = getTranscendStage(getEquippedNamed(user, '카카오의 계략').ref.equip, getEquippedNamed(user, '카카오의 계략').data);
    const summonCount = Number(botActive) + Number(sunataActive);
    const slotEffects = calculateCardSlotEffects(user);
    const rawDamage = Math.round(Number(stats.atk || 0) * (.30 * (stage - 1) + 3.30) * summonCount * (1 + Number(stats.afterSkill || 0) + Number(slotEffects.skillDamageBonus || 0)));
    if (!user.field.skillCooldowns) user.field.skillCooldowns = {};
    if (botActive) user.field.skillCooldowns['익테봇 소환'] = Math.max(now, Number(user.field.skillCooldowns['익테봇 소환'] || now) - 5000);
    if (sunataActive) user.field.skillCooldowns['수나타 소환'] = Math.max(now, Number(user.field.skillCooldowns['수나타 소환'] || now) - 5000);
    if (!user.field.worldBoss) getFieldCooldowns(user).skillCooldowns = user.field.skillCooldowns;
    user.field.iktaeBot = null;
    user.field.sunata = null;
    clearFieldIktaeBot(user.name);
    clearFieldSunata(user.name);
    const gunryeokCleared = !!getGunryeokState(user);
    if (gunryeokCleared) delete user.field.gunryeok;
    const extra = Object.assign({}, equipmentSkill.extra || {}, { mpCost: 0, mpAfter: typeof resources.mp == 'undefined' ? Number(stats.mp || 0) : Number(resources.mp || 0), maxMp: Number(stats.mp || 0), notice: '자폭: 소환수 ' + summonCount + '기 파괴' + (gunryeokCleared ? ' / 건력 상태 해제' : '') });
    field181SkillUsed(user, stats, syntheticSkill.name, extra, now);
    markTriggeredCombatEffect(extra, 'equipment', '카카오의 계략');
    markTriggeredCombatEffect(extra, 'combat', '소환 해제');
    if (Number(equipmentSkill.shadowDamageRate || 0) > 0) extra.shadowDamageRate = Number(equipmentSkill.shadowDamageRate);
    const result = applyFieldDamageAction(user, context, rawDamage, extra, 'skill', syntheticSkill);
    if (user.field) {
        if (context.type == 'worldBoss') setWorldBossNextActionAt(user);
        else setNextFieldActionAt(user);
    }
    return result;
}

function consumeNextDamageReduction(user, damage) {
    const buffs = getFieldBuffs(user);
    if (!buffs.nextDamageReduction) return damage;
    const reduction = Number(buffs.nextDamageReduction.value || 0);
    delete buffs.nextDamageReduction;
    return Math.round(damage * (1 - reduction));
}

function isUltimateSkillForUser(user, skill) {
    return getUltimateSkills(user).some(entry => entry.skill.name === skill?.name);
}

function getUniqueAvatarCutscene(user, skillName) {
    const fashion = getCardFashion(user.main_card);
    if (fashion?.uniqueSeries !== 1 || !hasAvatar(user, fashion.name)) return null;
    const ultimate = getUltimateSkills(user).at(-1)?.skill;
    if (!ultimate || (skillName && ultimate.name !== skillName)) return null;
    const character = readJson(CHARACTER_CARDS_PATH, [])[user.main_card.id];
    return { url: '/rpg-ui?file=' + encodeURIComponent('유니크아바타/컷씬/' + character.name + '.webp'),
        posterUrl: '/rpg-ui?file=' + encodeURIComponent('유니크아바타/전신/' + character.name + '.png'), skillName: ultimate.name, characterName: character.name };
}

function getSkillCooldownRate(stats, normal = false) {
    return Math.max(.2, 1 - (Number(stats && stats.cooldown || 0) + (normal ? Number(stats?.normalSkillCooldown || 0) : 0) - Number(stats?.stormWalkerBonus || 0) + armorExpansion.cooldownBonus(stats || {})));
}

function prepareTranscendSkillEffects(user, skill, stats) {
    const resources = paradise.getResources(user);
    const state = JSON.parse(JSON.stringify(getEquipmentCombatState(user)));
    const tcgBefore = tcgEquipment.capture(state);
    const now = Date.now();
    const found = name => getEquippedNamed(user, name);
    const stage = name => { const entry = found(name); return entry ? getTranscendStage(entry.ref.equip, entry.data) : 0; };
    const value = (name, base, per) => (base + per * Math.max(0, stage(name) - 1)) * paradise.equipmentMultiplier(user, name);
    const result = { mpCostMul: 1, extra: {}, cooldownFlatReduction: 0, notices: [], state };
    const markEquipment = name => { markTriggeredCombatEffect(result.extra, 'equipment', name); tcgEquipment.recordInstant(state, name); };
    const markSet = name => markTriggeredCombatEffect(result.extra, 'set', name);
    let virtualHp = typeof resources.hp == 'undefined' ? Number(stats.hp || 0) : Number(resources.hp || 0);
    const sinceSkill = now - Number(state.lastSkillAt || user.field.enteredAt || now);
    const equipmentCooldownMs = seconds => Math.max(0, Number(seconds || 0) - Number(stats.equipmentEffectCooldownFlat || 0)) * 1000; // 스탯 기반 (applyTranscendPreAttack와 동일)
    const equipmentDurationMs = seconds => (Number(seconds || 0) + Number(stats.equipmentEffectDurationFlat || 0)) * 1000;
    const markEquipmentHpCost = () => {
        if (found('흐르는 피')) { state.flowingBloodNext = value('흐르는 피', .12, .04); tcgEquipment.record(state, '흐르는 피'); }
    };
    const spendCurrentHpRate = rate => {
        const cost = Math.max(1, Math.floor(virtualHp * Number(rate || 0)));
        virtualHp = Math.max(1, virtualHp - cost);
        result.hpAfter = virtualHp;
        markEquipmentHpCost();
        return cost;
    };

    if (stage('불량 배터리') && Math.random() < .20) {
        result.noMp = true;
        result.extra.damageBonusMul = Number(result.extra.damageBonusMul || 0) - .12;
        result.notices.push('불량 배터리: MP 미소모, 피해 -12%');
        markEquipment('불량 배터리');
    }
    if (stage('썩어버린 물')) {
        const stacksBeforeSkill = Math.min(3, Number(state.rottenWaterStacks || 0));
        result.mpCostMul *= 1 + .06 * stacksBeforeSkill;
        result.extra.damageBonusMul = Number(result.extra.damageBonusMul || 0) + stacksBeforeSkill * value('썩어버린 물', .05, .02);
        if (skill && skill.name == '청정수 투척') { state.rottenWaterStacks = Math.min(3, stacksBeforeSkill + 1); markEquipment('썩어버린 물'); }
    }
    if (stage('모노레일 타이머') && sinceSkill >= 15000) { result.extra.critMulBonus = Number(result.extra.critMulBonus || 0) + value('모노레일 타이머', .40, .08); markEquipment('모노레일 타이머'); }
    if (stage('결합 타이머') && sinceSkill >= 10000) { result.extra.extraDamageBonus = Number(result.extra.extraDamageBonus || 0) + value('결합 타이머', .20, .07); markEquipment('결합 타이머'); }
    if (found('십결모 타이머') && sinceSkill >= 10000) {
        result.extra.damageBonusMul = Number(result.extra.damageBonusMul || 0) + .30;
        result.extra.critChanceBonus = Number(result.extra.critChanceBonus || 0) + .25;
        markEquipment('십결모 타이머');
    }
    if (getEquippedSetCount(user, '딜레이') >= 4 && sinceSkill >= 15000) {
        result.extra.finalDamageBonus = Number(result.extra.finalDamageBonus || 0) + .25;
        result.extra.pntBonus = Number(result.extra.pntBonus || 0) + 100;
        result.mpCostMul *= 1.25;
        markSet('딜레이');
    }
    if (getEquippedSetCount(user, '복선 회수') >= 4 && getEquipmentAttackOrderPreview(user) === 1) result.mpCostMul *= .80;
    if (stage('DMC 마이크')) {
        state.dmcSkillCount = Number(state.dmcSkillCount || 0) + 1;
        if (state.dmcSkillCount % 3 == 0) { result.extra.finalDamageBonus = Number(result.extra.finalDamageBonus || 0) + value('DMC 마이크', .40, .10); markEquipment('DMC 마이크'); }
    }
    if (skill && skill.name == '백억이요' && stage('범부의 대나무')) {
        if (now >= Number(state.beomStacksUntil || 0)) state.beomStacks = 0;
        state.beomStacks = Math.min(7, Number(state.beomStacks || 0) + 1);
        state.beomStacksUntil = now + equipmentDurationMs(120);
        if (state.beomStacks >= 7) state.trueBeom = true;
        markEquipment('범부의 대나무');
    }
    if (skill && skill.name == '초특급한탕') {
        result.superJackpot = paradiseCharacters.forceJackpot(user) || Math.random() < .10;
        if (!result.superJackpot && stage('교촌 주머니')) {
            result.cooldownFlatReduction += 30000;
            state.kyochonGoldBuff = { value: value('교촌 주머니', .10, .05), expiredAt: now + equipmentDurationMs(30) };
            if (stage('행운의 복주머니')) state.fortuneExtraDamage = { value: value('행운의 복주머니', .15, .07), expiredAt: now + equipmentDurationMs(10) };
            markEquipment('교촌 주머니');
            if (stage('행운의 복주머니')) markEquipment('행운의 복주머니');
        }
    }
    if (stage('운명의 주사위') && now >= Number(state.destinyDiceReadyAt || 0)) {
        const types = [Math.random() < .5 ? 'crit' : 'critMul'];
        state.destinyDiceBuff = { types, expiredAt: now + equipmentDurationMs(8) };
        state.destinyDiceReadyAt = now + equipmentCooldownMs(15);
        markEquipment('운명의 주사위');
    }
    if (state.destinyDiceBuff && now < Number(state.destinyDiceBuff.expiredAt || 0)) {
        const types = state.destinyDiceBuff.types || [state.destinyDiceBuff.type];
        if (types.includes('crit')) result.extra.critChanceBonus = Number(result.extra.critChanceBonus || 0) + value('운명의 주사위', .15, .04);
        if (types.includes('critMul')) result.extra.critMulBonus = Number(result.extra.critMulBonus || 0) + value('운명의 주사위', .30, .08);
        markEquipment('운명의 주사위');
    }
    if (found('심판의 주사위') && now >= Number(state.judgeDiceReadyAt || 0)) {
        const types = [Math.random() < .5 ? 'crit' : 'critMul'];
        state.judgeDiceBuff = { types, expiredAt: now + equipmentDurationMs(10) };
        state.judgeDiceReadyAt = now + equipmentCooldownMs(14);
        markEquipment('심판의 주사위');
    }
    if (state.judgeDiceBuff && now < Number(state.judgeDiceBuff.expiredAt || 0)) {
        const types = state.judgeDiceBuff.types || [state.judgeDiceBuff.type];
        if (types.includes('crit')) result.extra.critChanceBonus = Number(result.extra.critChanceBonus || 0) + value('심판의 주사위', .30, 0);
        if (types.includes('critMul')) result.extra.critMulBonus = Number(result.extra.critMulBonus || 0) + value('심판의 주사위', .50, 0);
        markEquipment('심판의 주사위');
    }
    if (skill && skill.name == '자인' && found('궁택토')) { result.cooldownOverride = 0; markEquipment('궁택토'); }
    // 궁극기 쿨타임 감소(ultimateCooldownFlat, ms): 초심권 등 스탯 보유 장비 공통 (파티와 동일 규칙)
    if (isUltimateSkillForUser(user, skill) && Number(stats.ultimateCooldownFlat || 0) > 0) result.cooldownFlatReduction += Number(stats.ultimateCooldownFlat);
    if (getEquippedSetCount(user, '심해의 순환') >= 4 && now >= Number(state.deepSetReadyAt || 0)) {
        result.ultimateCooldownReduction = 3000;
        state.deepSetReadyAt = now + equipmentCooldownMs(4);
        markSet('심해의 순환');
    }
    if (stage('심해의 신발')) {
        result.selfCooldownRate = value('심해의 신발', .04, .01);
        result.selfCooldownCap = 3000;
        markEquipment('심해의 신발');
    }
    if (stage('심해의 갑옷')) {
        const amount = Math.round(Number(stats.hp || 0) * value('심해의 갑옷', .05, .01) * (1 + Number(stats.shieldEfficiency || 0)));
        if (!stats.disableShield) result.selfShield = { amount, expired_at: now + equipmentDurationMs(5) };
        result.notices.push('심해의 갑옷 보호막 +' + comma(amount));
        markEquipment('심해의 갑옷');
        markTriggeredCombatEffect(result.extra, 'combat', '보호막 부여');
    }
    if (stage('심해의 모자')) {
        state.deepNextBasic = value('심해의 모자', .90, .20);
        state.deepWaterAttackBuff = { value: .08, expiredAt: now + equipmentDurationMs(6) };
        markEquipment('심해의 모자');
    }
    if (stage('검은 잔향 신발') && now >= Number(state.blackEchoShoesReadyAt || 0)) {
        state.blackEchoShoesBuff = { value: value('검은 잔향 신발', .12, .04), expiredAt: now + equipmentDurationMs(60) };
        state.blackEchoShoesReadyAt = now + equipmentCooldownMs(60);
        markEquipment('검은 잔향 신발');
    }
    if (getEquippedSetCount(user, '검은 잔향') >= 4 && now >= Number(state.blackEchoSetReadyAt || 0)) {
        spendCurrentHpRate(.02);
        result.shadowDamageRate = virtualHp / Math.max(1, Number(stats.hp || 1)) <= .50 ? .50 : .35;
        state.blackEchoSetReadyAt = now + equipmentCooldownMs(4);
        markSet('검은 잔향');
        markTriggeredCombatEffect(result.extra, 'combat', '자해');
    }
    if (found('심연의 신발')) {
        const lowHp = virtualHp / Math.max(1, Number(stats.hp || 1)) <= .50;
        if (!lowHp) spendCurrentHpRate(.02);
        state.darkAttackBuff = { value: .25, expiredAt: now + equipmentDurationMs(12) };
        state.abyssBuff = { expiredAt: now + equipmentDurationMs(12) };
        markEquipment('심연의 신발');
        if (!lowHp) markTriggeredCombatEffect(result.extra, 'combat', '자해');
    }
    state.lastSkillAt = now;
    if (skill?.name === '불사조' && stage('감옥열쇠')) tcgEquipment.record(state, '감옥열쇠');
    if (skill?.name === '느억맘' && stage('어머니의 마음')) tcgEquipment.record(state, '어머니의 마음');
    if (skill?.name === '감사합니다 친구야' && stage('강릉함씨 32대손')) tcgEquipment.record(state, '강릉함씨 32대손');
    if (skill?.name === '범인은 이 안에' && stage('피의 서약')) tcgEquipment.record(state, '피의 서약');
    if (result.selfShield) tcgEquipment.record(state, '심해의 갑옷');
    if (skill?.name === '청정수 투척' && stage('썩어버린 물')) tcgEquipment.record(state, '썩어버린 물');
    tcgEquipment.collect(state, tcgBefore);
    tcgEquipment.consumeSkill(state, result, false);
    return result;
}

function field181SkillUsed(user, stats, name, extra, now) {
    if (!stats.equipment181 || (user.field.hell && user.field.phase === 'pillar')) return;
    const state = getEquipmentCombatState(user);
    gear181.skillUsed(stats, state, paradise.getResources(user), user.field.skillCooldowns,
        name, key => isUltimateSkillForUser(user, { name: key }), extra, now);
    if (state.tcgSources?.length) activateFieldTcg(user, extra);
}

function commitFieldSkillCooldown(user, skill, stats, equipmentSkill, now) {
    const baseCooldown = equipmentSkill.cooldownOverride != null
        ? Number(equipmentSkill.cooldownOverride)
        : Number(skill.cooltime || 0) + Number(stats.skillCooldown || 0);
    const cooldownRate = getSkillCooldownRate(stats, !isUltimateSkillForUser(user, skill));
    let duration = Math.max(0, baseCooldown * cooldownRate * randoCharacters.cooldownMultiplier(stats, skill.name) - Number(equipmentSkill.cooldownFlatReduction || 0));
    if (Number(equipmentSkill.selfCooldownRate || 0) > 0) duration -= Math.min(Number(equipmentSkill.selfCooldownCap || 0), duration * Number(equipmentSkill.selfCooldownRate));
    duration *= paradise.cooldownMultiplier(user);
    user.field.skillCooldowns[skill.name] = Math.max(now, now + duration);
    paradiseCharacters.afterCooldown(user, skill.name);
    paradiseMechanics.afterCooldown(user, skill.name);
    paradiseFeatures.call('afterCooldown', user, skill.name);
    if (Number(equipmentSkill.ultimateCooldownReduction || 0) > 0) {
        const skills = getMainCardSkills(user);
        const ultimate = skills.length > 0 && skills[skills.length - 1].skill;
        if (ultimate) user.field.skillCooldowns[ultimate.name] = Math.max(now, Number(user.field.skillCooldowns[ultimate.name] || now) - Number(equipmentSkill.ultimateCooldownReduction));
    }
    user.field.skillCooldowns[skill.name] = berserk.cooldown(user.field, skill.name, user.field.skillCooldowns[skill.name], now);
    field181SkillUsed(user, stats, skill.name, equipmentSkill.extra, now);
    activateFieldTcg(user, equipmentSkill.extra || {});
    if (!user.field.worldBoss) getFieldCooldowns(user).skillCooldowns = user.field.skillCooldowns;
}

function applyFieldWillMark(user, skill, stats, star, now) {
    const emoticon = getEquippedNamed(user, '흐음티콘');
    const emoticonStep = emoticon ? getTranscendStage(emoticon.ref.equip, emoticon.data) - 1 : 0;
    const defDown = getSkillValue(skill, 0, star) + (emoticon ? .12 + .04 * emoticonStep : 0);
    const dotMul = 1 + Number(stats.dotDamage || 0) + (emoticon ? .30 + .10 * emoticonStep : 0);
    const dotDmg = Math.max(1, Math.round(Number(stats.atk || 0) * getSkillValue(skill, 1, star) * dotMul));
    const duration = paradiseCharacters.has(user, 'willMargin') ? 20000 : 10000;
    user.field.mark = { defReduce: defDown, dot: dotDmg, expired_at: now + duration };
    startFieldMark(user.name, user.field.training ? user : null);
    return { defDown, duration, dotDmg };
}

function castFieldBerserk(user, skill, context, stats, slots, now) {
    const field = user.field, resources = paradise.getResources(user);
    const summons = Number(field.iktaeBot?.hp > 0 && field.iktaeBot.expired_at > now) + Number(field.sunata?.expired_at > now);
    const error = berserk.castError(stats, field, field.enteredAt, now, summons);
    if (error) return '❌ ' + error;
    const target = getFieldCombatTargetKey(user, context);
    const ally = { runtime: field, resources, maxHp: stats.hp, maxMp: stats.mp, kino: stats.kino,
        shield(amount, until) {
            if (stats.disableShield) return false;
            grantFieldShield(user, 'skill:' + skill.name, { amount, expired_at: until });
        } };
    const hits = berserk.cast({ stats, runtime: field, resources, cooldowns: field.skillCooldowns, slots, now, target: getFieldBerserkTarget(field, target), allies: [ally], summons,
        deckStage: getIlionWeaponStage(user, '무한홀덤덱'), motherStage: getIlionWeaponStage(user, '어머니의 마음'),
        mark() {
            applyFieldWillMark(user, findUsableSkill(user, '유서새김').skill, stats, user.main_card.star, now);
        } });
    delete field.skillCooldowns[skill.name];
    if (!field.worldBoss) getFieldCooldowns(user).skillCooldowns = field.skillCooldowns;
    ensureFieldEquipmentDotTimer(user);
    if (!hits.length) {
        if (field.worldBoss) setWorldBossNextActionAt(user); else setNextFieldActionAt(user);
        return skill.name + ' 발동!';
    }
    const strike = hit => applyFieldDamageAction(user, context, Math.round(hit.rawDamage),
        { ...hit.extra, rageHit: true, rageElement: hit.element, hitCount: 1 }, 'skill', skill);
    if (hits.length === 1) return strike(hits[0]);
    return (async () => {
        const lines = [];
        for (const hit of hits) {
            if (user.field !== field || getFieldCombatTargetKey(user, getFieldCombatContext(user)) !== target) break;
            lines.push(await strike(hit));
        }
        return lines.join('\n');
    })();
}

function executeMainCardSkillInField(user, skillName) {
    const resources = paradise.getResources(user);
    if (!user.field || !user.field.name) return '❌ 필드에 입장한 상태가 아닙니다.';
    const now = Date.now();
    if (now < Number(user.field.nextActionAt || 0)) return '❌ 아직 행동할 수 없습니다. (' + Math.ceil((user.field.nextActionAt - now) / 1000) + '초)';
    if (!user.field.skillCooldowns) user.field.skillCooldowns = {};
    const skillData = findUsableSkill(user, skillName);
    if (!skillData) return '❌ 사용할 수 없는 스킬입니다.';
    const cooldownEnd = skillData.index === 'berserk' ? 0 : Number(user.field.skillCooldowns[skillData.skill.name] || 0);
    if (now < cooldownEnd) return '❌ 스킬 쿨타임입니다. (' + Math.ceil((cooldownEnd - now) / 1000) + '초)';
    if (skillData.skill.name == '시벌론' && Number(user.field.sivalonCharge || 0) < 5) {
        return '❌ 일반 공격을 5회 사용해야 시벌론이 활성화됩니다. (충전 ' + Number(user.field.sivalonCharge || 0) + '/5)';
    }

    const context = getFieldCombatContext(user);
    if (context.error) return context.error;
    const isWorldBoss = context.type == 'worldBoss';
    const isHellPillar = context.type == 'hell' && context.phase == 'pillar';
    if (isHellPillar && (skillData.skill.name == '유서새김' || skillData.skill.name == '범인은 이 안에')) {
        return '❌ 기둥에는 사용할 수 없는 스킬입니다.';
    }
    const dungeon = context.dungeon;
    const boss = context.boss;
    const stats = calculateUserStats(user);
    const slotEffects = calculateCardSlotEffects(user);
    if (skillData.index === 'berserk') return castFieldBerserk(user, skillData.skill, context, stats, slotEffects, now);
    applyAutoPotion(user, stats, null);
    const maxMp = Number(stats.mp || 0);
    const mp = typeof resources.mp == 'undefined' ? maxMp : Number(resources.mp || 0);
    const equipmentSkill = isHellPillar
        ? { mpCostMul: 1, extra: {}, cooldownFlatReduction: 0, notices: [], state: JSON.parse(JSON.stringify(getEquipmentCombatState(user))) }
        : prepareTranscendSkillEffects(user, skillData.skill, stats);
    if (paradiseCharacters.freeSkill(user, skillData.skill.name)) equipmentSkill.noMp = true;
    const costSkill = getParadiseBorrowedCostSkill(user, stats, skillData.skill);
    const hpCost = ehyu.cost(stats, costSkill, resources.hp);
    const originalMpCost = hpCost != null ? 0 : stats.kino ? randoCharacters.mentalCost(stats, costSkill) : equipmentSkill.noMp ? 0 : Math.max(0, Math.round(Number(costSkill.mp_cost || 0) * (1 - Math.min(1, slotEffects.mpCostReduction)) * (1 + Number(stats.mpReduce || 0)) * Number(equipmentSkill.mpCostMul || 1) * ilionCards.mpMultiplier(stats, user.field, skillData.skill.name, now)));
    const mechanicPayment = paradiseMechanics.payment(user, stats, originalMpCost, skillData.skill.name), mpCost = mechanicPayment.cost;
    if (hpCost != null) {
        if (!ehyu.spend(stats, user.field, resources, hpCost, now, equipmentSkill.hpAfter)) return '❌ ' + ehyu.insufficient;
    } else if (stats.kino) {
        if (user.field.kino.exhausted) return '❌ 정신력이 30까지 회복될 때까지 전투불능 상태입니다.';
        if (!randoCharacters.spendMental(stats, user.field, mpCost, now)) return '❌ 정신력이 부족합니다.';
    } else if (mp < mpCost) return '❌ MP가 부족합니다.';
    user.field.equipmentState = equipmentSkill.state;
    if (hpCost == null && typeof equipmentSkill.hpAfter != 'undefined') resources.hp = Math.max(1, Number(equipmentSkill.hpAfter));
    if (mechanicPayment.hpCost) resources.hp = Math.max(1, resources.hp - mechanicPayment.hpCost);
    if (equipmentSkill.selfShield) grantFieldShield(user, 'equipment:심해의 갑옷', equipmentSkill.selfShield);
    resources.mp = stats.kino || stats.ehyu ? 0 : mp - mpCost;
    berserk.gauge(stats, user.field, user.field.enteredAt, now, isUltimateSkillForUser(user, skillData.skill) ? 8 : 3);
    berserk.spendMp(user.field, stats.kino ? 0 : mpCost, now);
    berserk.onSkill(user.field, skillName, now);
    if (user.field.paradise) {
        user.field.paradiseMpCeiling = resources.mp;
        paradise.onSkillUsed(user, stats.kino ? 0 : mpCost, skillData.skill.name);
    }
    if (stats.kino || hpCost != null) Object.assign(stats, calculateUserStats(user));

    const star = Number(user.main_card && user.main_card.star || 0);
    let multiplier = getSkillValue(skillData.skill, 0, star);
    const extra = Object.assign({}, equipmentSkill.extra || {});
    equipmentSkill.extra = extra;
    if (Number(equipmentSkill.shadowDamageRate || 0) > 0) extra.shadowDamageRate = Number(equipmentSkill.shadowDamageRate);
    extra.mpCost = hpCost ?? mpCost;
    extra.resourceLabel = hpCost != null ? 'HP' : stats.kino ? '정신력' : 'MP';
    extra.skillName = skillData.skill.name;
    extra.mpAfter = hpCost != null ? resources.hp : stats.kino ? Math.floor(user.field.kino.value) : resources.mp;
    extra.maxMp = hpCost != null ? stats.hp : stats.kino ? stats.mental : maxMp;
    extra.receivedDamageReduction = getActiveFieldDamageReduction(user);
    extra.receivedDamageMul = getActiveFieldDamageMultiplier(user);
    paradiseCharacters.onSkill(user, skillData.skill, stats, extra);
    paradiseMechanics.onSkill(user, skillData.skill.name, stats, extra);
    paradiseFeatures.call('onSkill', user, skillData.skill.name, stats, extra);
    if (stats.wonyoddi && ['모드 전환', '원영적사고 모드 전환'].includes(skillData.skill.name)) {
        commitFieldSkillCooldown(user, skillData.skill, stats, equipmentSkill, now);
        if (isWorldBoss) setWorldBossNextActionAt(user); else setNextFieldActionAt(user);
        const mode = randoCharacters.switchMode(stats, user.field, user.field.skillCooldowns, skillData.skill.name, now);
        paradiseCharacters.afterModeSwitch(user, skillData.skill.name, mode);
        if (mode.shield) grantFieldShield(user, 'awakening:워뇨띠', { amount: mode.shield, expired_at: now + 7000 });
        extra.modeSwitchDamage = true;
        extra.modeFixedDamage = mode.fixed;
        extra.notice = mode.mode + ' 모드로 전환했습니다.';
        markTriggeredCombatEffect(extra, 'skill', skillData.skill.name);
        if (mode.skillRate) markTriggeredCombatEffect(extra, 'equipment', '가면 스위처');
        if (stats.randoEquipment['존버의 미학']) markTriggeredCombatEffect(extra, 'equipment', '존버의 미학');
        const finish = result => {
            if (user.field && !stats.randoEquipment['존버의 미학']) setFieldNextActionAt(user, now + Math.max(0, user.field.nextActionAt - now) * .70);
            return result;
        };
        if (mode.skillRate || mode.fixed) {
            const liveStats = calculateUserStats(user);
            const damage = Math.round(liveStats.atk * mode.skillRate * (1 + Number(liveStats.afterSkill || 0) + Number(slotEffects.skillDamageBonus || 0)));
            const result = applyFieldDamageAction(user, context, damage, extra, 'skill', skillData.skill);
            return result && typeof result.then === 'function' ? result.then(finish) : finish(result);
        }
        storeFieldActionEffectIds(user.name, extra.triggeredEffectIds);
        return '✨ ' + extra.notice + '\n- MP ' + comma(mpCost) + ' 소모';
    }
    if (skillData.skill.name === '카스 살포') {
        multiplier *= randoCharacters.sprayDamageMultiplier(stats);
        randoCharacters.startSpray(stats, user.field, getSkillValue(skillData.skill, 1, star), getFieldCombatTargetKey(user, context), now);
        getEquipmentCombatState(user);
        ensureFieldEquipmentDotTimer(user);
        if (stats.randoEquipment['박카스 스프레이']) markTriggeredCombatEffect(extra, 'equipment', '박카스 스프레이');
    }
    if (skillData.skill.name === '헤즈업') {
        commitFieldSkillCooldown(user, skillData.skill, stats, equipmentSkill, now);
        const drawn = ilionCards.draw(user.field, user.field.skillCooldowns, getIlionWeaponStage(user, '무한홀덤덱'), getIlionWeaponStage(user, '어머니의 마음'), now, undefined, slotEffects);
        paradiseCharacters.afterDraw(user, now);
        if (paradiseCharacters.has(user, 'doubleDraw')) {
            const second = ilionCards.draw(user.field, user.field.skillCooldowns, getIlionWeaponStage(user, '무한홀덤덱'), getIlionWeaponStage(user, '어머니의 마음'), now, undefined, slotEffects);
            paradiseCharacters.afterDraw(user, now);
            drawn.text += ' / ' + second.text;
        }
        extra.notice = drawn.text;
        markTriggeredCombatEffect(extra, 'skill', '헤즈업');
        const drawnStats = calculateUserStats(user);
        const damage = drawnStats.awakening?.effect === 'headsUpDamage' ? Math.round(drawnStats.atk * drawnStats.awakening.value * (1 + Number(drawnStats.afterSkill || 0) + Number(slotEffects.skillDamageBonus || 0))) : 0;
        if (!damage) { extra.cardDamage = true; extra.dotAttack = true; }
        if (damage > 0 || Number(user.field.ilion.balanceHits || 0) > 0) return applyFieldDamageAction(user, context, damage, extra, 'skill', skillData.skill);
        storeFieldActionEffectIds(user.name, ['skill:헤즈업']);
        if (isWorldBoss) setWorldBossNextActionAt(user); else setNextFieldActionAt(user);
        return '🃏 ' + drawn.text + '\n- MP ' + comma(mpCost) + ' 소모 (' + comma(resources.mp) + '/' + comma(maxMp) + ')';
    }
    if (skillData.skill.name === '느억맘' && getIlionWeaponStage(user, '어머니의 마음') > 0) {
        const stage = getIlionWeaponStage(user, '어머니의 마음');
        equipmentSkill.cooldownFlatReduction += (10 + 5 * (stage - 1)) * 1000;
        commitFieldSkillCooldown(user, skillData.skill, stats, equipmentSkill, now);
        ilionCards.excludeAll(user.field, user.field.skillCooldowns, stage, now);
        Object.assign(stats, calculateUserStats(user));
        extra.damageBonusMul = Number(extra.damageBonusMul || 0) + .60 + .20 * (stage - 1);
        markTriggeredCombatEffect(extra, 'equipment', '어머니의 마음');
        extra.ilionCooldownCommitted = true;
    }
    if (equipmentSkill.notices.length > 0) extra.notice = equipmentSkill.notices.join(' / ');
    if (skillData.skill.name == '유서새김' && getEquippedNamed(user, '흐음티콘')) markTriggeredCombatEffect(extra, 'equipment', '흐음티콘');
    if (skillData.skill.name == '범인은 이 안에' && getEquippedNamed(user, '피의 서약')) markTriggeredCombatEffect(extra, 'equipment', '피의 서약');
    if (skillData.skill.name == '나인 멘스 모리스' && getEquippedNamed(user, '장미칼')) markTriggeredCombatEffect(extra, 'equipment', '장미칼');
    if (skillData.skill.name == '불사조' && getEquippedNamed(user, '감옥열쇠')) {
        markTriggeredCombatEffect(extra, 'equipment', '감옥열쇠');
        if (getEquippedNamed(user, '행운의 복주머니')) markTriggeredCombatEffect(extra, 'equipment', '행운의 복주머니');
    }
    if (skillData.skill.name == '자인' && getEquippedNamed(user, '쿠루미의 힘이 깃든 지팡이') && !getEquippedNamed(user, '궁택토')) markTriggeredCombatEffect(extra, 'equipment', '쿠루미의 힘이 깃든 지팡이');
    storeFieldActionEffectIds(user.name, extra.triggeredEffectIds);
    // 건력 상태에서 스킬 사용 시 해제 (건력 자체는 아래 블록에서 토글 처리)
    if (skillData.skill.name != '건력' && getGunryeokState(user) && !paradiseCharacters.has(user, 'endlessMight')) {
        delete user.field.gunryeok;
        extra.notice = (extra.notice ? extra.notice + ' / ' : '') + '건력 상태 해제';
    }
    if (skillData.skill.name == '글버지') {
        const ratio = getSkillValue(skillData.skill, 1, star);
        const amount = Math.round(Number(stats.hp || 0) * ratio * (1 + Number(stats.shieldEfficiency || 0)));
        if (!stats.disableShield) grantFieldShield(user, 'skill:글버지', { amount: amount, expired_at: Date.now() + 8000 });
        extra.shieldNotice = '🛡 보호막 +' + comma(amount) + ' (8초)';
    }
    if (!isHellPillar && skillData.skill.name == '나인 멘스 모리스') {
        const stacks = Math.min(9, Number(user.field.nmmStacks || 0));
        const roseKnife = getEquippedNamed(user, '장미칼');
        const perStack = getSkillValue(skillData.skill, 1, star) + (roseKnife ? .06 + .02 * (getTranscendStage(roseKnife.ref.equip, roseKnife.data) - 1) : 0);
        multiplier = getSkillValue(skillData.skill, 0, star) * (1 + perStack * stacks);
        if (stacks >= 9) extra.defReductionBonus = Number(extra.defReductionBonus || 0) + 0.5;
        user.field.nmmStacks = roseKnife && stacks >= 9 ? 3 : 0;
        if (paradiseCharacters.has(user, 'threeMoves')) user.field.nmmStacks = Math.max(3, user.field.nmmStacks);
        extra.notice = '나인 멘스 모리스: ' + stacks + '중첩 소모' + (stacks >= 9 ? ' (방어력 50% 무시)' : '') + (user.field.nmmStacks >= 3 ? ' · 3중첩 유지' : '');
    }
    if (skillData.skill.name == '포커 못 하시네') {
        extra.hitCount = 9;
        extra.basicAttackSkill = true;
        extra.separateBasicAttackHits = true;
    }
    if (!isHellPillar && skillData.skill.name == '자인' && !getEquippedNamed(user, '궁택토')) {
        let zainBonus = getSkillValue(skillData.skill, 1, star);
        const staff = getEquippedNamed(user, '쿠루미의 힘이 깃든 지팡이');
        if (staff) zainBonus += (.75 + .25 * (getTranscendStage(staff.ref.equip, staff.data) - 1)) * paradise.equipmentMultiplier(user, staff.data.name);
        getFieldBuffs(user).nextBasicDamageBonus = { value: zainBonus };
    }
    if (skillData.skill.name == '시벌론') {
        const durationMs = Math.round(getSkillValue(skillData.skill, 0, star) * 1000);
        user.field.sivalon = { expired_at: now + durationMs };
        user.field.sivalonCharge = 0;
        const lines = ['🌀 시벌론! ' + (durationMs / 1000).toFixed(1) + '초간 일반 공격 쿨타임이 0.5초가 됩니다.\n- 상태 중 일반 공격은 충전에 포함되지 않습니다.\n- 즉시 일반 공격을 사용할 수 있습니다.', '- MP ' + comma(mpCost) + ' 소모 (' + comma(resources.mp) + '/' + comma(maxMp) + ')'];
        commitFieldSkillCooldown(user, skillData.skill, stats, equipmentSkill, now);
        setFieldNextActionAt(user, now); // 편의성: 사용 즉시 평타 가능 (행동 쿨타임 초기화)
        return lines.join('\n');
    }
    if (skillData.skill.name == '건력') {
        const gunryeokActive = getGunryeokState(user);
        commitFieldSkillCooldown(user, skillData.skill, stats, equipmentSkill, now);
        if (isWorldBoss) setWorldBossNextActionAt(user);
        else setNextFieldActionAt(user);
        if (gunryeokActive) {
            delete user.field.gunryeok;
            return ['🔓 건력 상태를 해제했습니다.', '- MP ' + comma(mpCost) + ' 소모 (' + comma(resources.mp) + '/' + comma(maxMp) + ')'].join('\n');
        }
        const dmgReduce = getSkillValue(skillData.skill, 0, star);
        const atkBuff = getSkillValue(skillData.skill, 1, star);
        user.field.gunryeok = { expired_at: now + 60000, sealRate: 0.7, dmgReduce: dmgReduce, atkBuff: atkBuff };
        const sealedMax = Number(calculateUserStats(user).hp || 0);
        const curHp = typeof resources.hp == 'undefined' ? Number(stats.hp || 0) : Number(resources.hp || 0);
        resources.hp = Math.min(curHp, sealedMax);
        const lines = ['💪 건력! 60초간 \'건력\' 상태에 진입합니다.',
            '- 최대 HP 70% 봉인 (실질 최대 HP ' + comma(sealedMax) + ')',
            '- 받는 피해 감소 +' + (Math.round(dmgReduce * 1000) / 10) + '% / 공격력 +' + (Math.round(atkBuff * 1000) / 10) + '%',
            paradiseCharacters.has(user, 'endlessMight') ? '- 다른 스킬을 사용해도 건력 상태를 유지합니다.' : '- 상태 중 스킬 사용 시 해제됩니다.',
            '- MP ' + comma(mpCost) + ' 소모 (' + comma(resources.mp) + '/' + comma(maxMp) + ')'];
        return lines.join('\n');
    }
    if (skillData.skill.name == '불사조') {
        extra.damageBonusMul = Number(extra.damageBonusMul || 0) + Number(stats.crit || 0) * 0.5;
        extra.receivedDamageMul = 1.5;
        const prisonKey = getEquippedNamed(user, '감옥열쇠');
        if (prisonKey) {
            extra.critChanceBonus = Number(extra.critChanceBonus || 0) + .10;
            extra.damageBonusMul = Number(extra.damageBonusMul || 0) + .30;
        }
        const until = Date.now() + (prisonKey ? (getEquippedNamed(user, '행운의 복주머니') ? 11000 : 8000) : 6000);
        getFieldBuffs(user).receivedDamageMultiplier = { value: 1.5, expired_at: Math.max(until, Number(getFieldBuffs(user).receivedDamageMultiplier?.expired_at || 0)) };
    }
    if (skillData.skill.name == '피아스트') {
        const ratio = getSkillValue(skillData.skill, 1, star);
        const amount = Math.round(maxMp * ratio * (1 + Number(stats.shieldEfficiency || 0)));
        if (!stats.disableShield) grantFieldShield(user, 'skill:피아스트', { amount: amount, expired_at: Date.now() + 8000 });
        extra.shieldNotice = '🛡 보호막 +' + comma(amount) + ' (8초)';
    }
    if (skillData.skill.name == '수업끝') {
        extra.disableCritical = true;
        extra.receivedDamageReduction = 0.3;
        getFieldBuffs(user).receivedDamageReduction = { value: 0.3, expired_at: Date.now() + 3000 };
        extra.notice = '수업끝 효과: 3초 동안 받는 피해 30% 감소';
    }
    if (skillData.skill.name == '익테봇 소환') {
        const hpRatio = getSkillValue(skillData.skill, 0, star);
        const atkMul = getSkillValue(skillData.skill, 1, star);
        const botHp = Math.round(Number(stats.hp || 0) * hpRatio * cardAwakening.summonMultiplier(stats));
        const summonDurationBonus = 1 + Number(stats.summonDuration || 0);
        const durationMs = Math.round(20000 * summonDurationBonus);
        user.field.iktaeBot = { hp: botHp, atkMul: atkMul * cardAwakening.summonMultiplier(stats), expired_at: Date.now() + durationMs };
        const lines = ['✨ 익테봇을 소환했습니다!\n- 익테봇 체력: ' + comma(botHp) + '\n- ' + (durationMs / 1000).toFixed(1) + '초간 유지', '- MP ' + comma(mpCost) + ' 소모 (' + comma(resources.mp) + '/' + comma(maxMp) + ')'];
        commitFieldSkillCooldown(user, skillData.skill, stats, equipmentSkill, now);
        if (isWorldBoss) setWorldBossNextActionAt(user);
        else setNextFieldActionAt(user);
        startFieldIktaeBot(user.name, user.field.training ? user : null, paradiseCharacters.iktaeInterval(user));
        return lines.join('\n');
    }
    if (skillData.skill.name == 'SUPER EASY') {
        extra.critChanceMul = cardAwakening.skillCritMultiplier(user.main_card);
        extra.critMulBonus = getSkillValue(skillData.skill, 1, star);
    }
    if (skillData.skill.name == '백억이요') extra.goldBonus = getSkillValue(skillData.skill, 1, star);
    if (skillData.skill.name == '청정수 투척') extra.pnt = Number(stats.pnt || 0) + getSkillValue(skillData.skill, 1, star);
    if (skillData.skill.name == '비리') {
        extra.forceCritical = true;
        extra.basicAttackSkill = true;
    }
    if (!isHellPillar && skillData.skill.name == '유드 알레프') {
        getFieldBuffs(user).nextSkillDamageBonus = { value: 0.10 };
        extra.notice = '유드 알레프: 다음 스킬 공격 피해 +10%';
    }
    if (skillData.skill.name == '안면강타') {
        user.field.sivalonCharge = 5;
        extra.notice = '안면강타: 시벌론 활성화';
    }
    if (skillData.skill.name == '감사합니다 친구야') {
        extra.disableCritical = true;
        extra.receivedDamageReduction = 0.3;
        getFieldBuffs(user).receivedDamageReduction = { value: 0.3, expired_at: Date.now() + 10000 };
        extra.notice = '감사합니다 친구야: 10초 동안 받는 피해 30% 감소';
    }
    if (skillData.skill.name == 'KICK BACK') {
        extra.critChanceMul = cardAwakening.skillCritMultiplier(user.main_card);
        extra.critMulBonus = getSkillValue(skillData.skill, 1, star);
    }
    if (skillData.skill.name == '54버스트') {
        extra.forceCritical = true;
    }
    if (skillData.skill.name == '처형박수') {
        extra.damageBonusMul = Number(extra.damageBonusMul || 0) + Number(stats.crit || 0) * .5; // 치명타 확률의 50%만큼 피해 증가
        extra.receivedDamageMul = 1.5;
        getFieldBuffs(user).receivedDamageMultiplier = { value: 1.5, expired_at: Math.max(Date.now() + 12000, Number(getFieldBuffs(user).receivedDamageMultiplier?.expired_at || 0)) };
    }
    if (skillData.skill.name == '핫식스의정력') {
        const amount = Math.round(Number(stats.hp || 0) * getSkillValue(skillData.skill, 1, star) * (1 + Number(stats.shieldEfficiency || 0)));
        if (!stats.disableShield) grantFieldShield(user, 'skill:핫식스의정력', { amount: amount, expired_at: Date.now() + 12000 });
        extra.shieldNotice = '🛡 보호막 +' + comma(amount) + ' (12초)';
    }
    if (skillData.skill.name == '이어브피') {
        const amount = Math.round(maxMp * getSkillValue(skillData.skill, 1, star) * (1 + Number(stats.shieldEfficiency || 0)));
        if (!stats.disableShield) grantFieldShield(user, 'skill:이어브피', { amount: amount, expired_at: Date.now() + 12000 });
        extra.shieldNotice = '🛡 보호막 +' + comma(amount) + ' (12초)';
    }
    if (skillData.skill.name == '댄져') {
        extra.pnt = Number(stats.pnt || 0) + getSkillValue(skillData.skill, 1, star);
    }
    if (skillData.skill.name == '초특급한탕') {
        if (equipmentSkill.superJackpot) {
            multiplier = getSkillValue(skillData.skill, 1, star);
            extra.notice = '💥 초특급 대박! 폭딜 발동!';
        } else if (getEquippedNamed(user, '교촌 주머니')) {
            extra.notice = (extra.notice ? extra.notice + ' / ' : '') + '교촌 주머니: 쿨타임 30초 감소, 골드 획득량 증가';
        }
    }
    if (skillData.skill.name == '수나타 소환') {
        const atkMul = getSkillValue(skillData.skill, 0, star);
        const buffMul = getSkillValue(skillData.skill, 1, star);
        const durationMs = Math.round(45000 * (1 + Number(stats.summonDuration || 0)));
        user.field.sunata = { atkMul: atkMul * cardAwakening.summonMultiplier(stats), buff: buffMul, expired_at: Date.now() + durationMs };
        const lines = ['🎵 수나타를 소환했습니다!\n- 5초마다 공격력의 ' + (Math.round(atkMul * 1000) / 10) + '% 자동 공격\n- 소환 동안 본인 공격력 +' + (Math.round(buffMul * 1000) / 10) + '%\n- ' + (durationMs / 1000).toFixed(1) + '초간 유지', '- MP ' + comma(mpCost) + ' 소모 (' + comma(resources.mp) + '/' + comma(maxMp) + ')'];
        commitFieldSkillCooldown(user, skillData.skill, stats, equipmentSkill, now);
        if (isWorldBoss) setWorldBossNextActionAt(user);
        else setNextFieldActionAt(user);
        startFieldSunata(user.name, user.field.training ? user : null);
        return lines.join('\n');
    }
    if (skillData.skill.name == '유서새김') {
        const { defDown, duration, dotDmg } = applyFieldWillMark(user, skillData.skill, stats, star, now);
        const lines = ['✍️ 유서새김! 대상에게 표식을 새겼습니다.\n- ' + (duration / 1000) + '초간 방어력 ' + (Math.round(defDown * 1000) / 10) + '% 감소\n- 2초마다 지속 피해 ' + comma(dotDmg), '- MP ' + comma(mpCost) + ' 소모 (' + comma(resources.mp) + '/' + comma(maxMp) + ')'];
        commitFieldSkillCooldown(user, skillData.skill, stats, equipmentSkill, now);
        if (isWorldBoss) setWorldBossNextActionAt(user);
        else setNextFieldActionAt(user);
        return lines.join('\n');
    }
    if (skillData.skill.name == '범인은 이 안에') {
        const pnt = getSkillValue(skillData.skill, 0, star);
        const fdmg = getSkillValue(skillData.skill, 1, star);
        const buffs = getFieldBuffs(user);
        const bloodOath = getEquippedNamed(user, '피의 서약');
        if (bloodOath) {
            const step = getTranscendStage(bloodOath.ref.equip, bloodOath.data) - 1;
            getEquipmentCombatState(user).culprit = { takenFinalDamage: .12 + .04 * step, defReduction: .15 + .05 * step, expiredAt: Date.now() + 10000 };
        } else {
            buffs.pntBuff = { value: pnt, expired_at: Date.now() + 10000 };
        }
        buffs.nextFinalDamageBonus = { value: fdmg };
        const curHp = typeof resources.hp == 'undefined' ? Number(stats.hp || 0) : Number(resources.hp || 0);
        const hpCost = Math.floor(curHp * 0.1);
        resources.hp = Math.max(1, curHp - hpCost);
        const effectLine = bloodOath
            ? '- 10초간 적 받는 최종 피해 +' + (12 + 4 * (getTranscendStage(bloodOath.ref.equip, bloodOath.data) - 1)) + '%, 방어력 감소'
            : '- 10초간 방어 관통력 +' + comma(pnt);
        const lines = ['🔎 범인은 이 안에!\n' + effectLine + '\n- 다음 공격 시 최종 피해 +' + (Math.round(fdmg * 1000) / 10) + '%\n- HP ' + comma(hpCost) + ' 소모', '- MP ' + comma(mpCost) + ' 소모 (' + comma(resources.mp) + '/' + comma(maxMp) + ')'];
        commitFieldSkillCooldown(user, skillData.skill, stats, equipmentSkill, now);
        if (isWorldBoss) setWorldBossNextActionAt(user);
        else setNextFieldActionAt(user);
        return lines.join('\n');
    }
    if (Number(stats.skillTrueDmg || 0) > 0) extra.skillTrueDmg = Number(stats.skillTrueDmg);
    const fieldBuffsNow = getFieldBuffs(user);
    let nextSkillBonus = 0;
    if (!isHellPillar && !extra.basicAttackSkill && fieldBuffsNow.nextSkillDamageBonus && skillData.skill.name !== '유드 알레프') {
        nextSkillBonus = Number(fieldBuffsNow.nextSkillDamageBonus.value || 0);
        delete fieldBuffsNow.nextSkillDamageBonus;
    }
    const rawDamage = extra.basicAttackSkill
        ? Math.round(Number(stats.atk || 0) * multiplier * (1 + Number(stats.afterBasic || 0) + Number(slotEffects.basicDamageBonus || 0)))
        : Math.round(Number(stats.atk || 0) * multiplier * (1 + Number(stats.afterSkill || 0) + Number(slotEffects.skillDamageBonus || 0) + nextSkillBonus));
    if (skillData.skill.name === '종말 유예' && !isHellPillar) {
        specterEcho.schedule(user.field, getSpecterTarget(user.field, getFieldCombatTargetKey(user, context)), rawDamage, now);
        ensureFieldEquipmentDotTimer(user);
    }
    if (!extra.ilionCooldownCommitted) commitFieldSkillCooldown(user, skillData.skill, stats, equipmentSkill, now);
    return applyFieldDamageAction(user, context, rawDamage, extra, 'skill', skillData.skill);
}

function setWorldBossNextActionAt(user) {
    if (user.autoPotion?.hp?.enabled || user.autoPotion?.mp?.enabled) applyAutoPotion(user, calculateUserStats(user), null);
    let cooldown = 2500;
    const buffs = getFieldBuffs(user);
    const buff = buffs.actionCooldownReduction;
    if (buff && Number(buff.expired_at || 0) > Date.now()) {
        cooldown = Math.max(500, cooldown - Number(buff.value || 0));
    } else if (buffs.actionCooldownReduction) {
        delete buffs.actionCooldownReduction;
    }
    cooldown = Math.max(500, cooldown - ilionCards.actionReduction({ ilion: Number(user.main_card?.id) === ilionCards.CARD_ID }, user.field, Date.now()) - Number(calculateCardSlotEffects(user).actionCooldownFlat || 0) * 1000);
    setFieldNextActionAt(user, Date.now() + cooldown);
}

function getWorldBossDefenderStats(boss) {
    const stats = {
        def: Number(boss.def || 0),
        critDef: Number(boss.critDef || 0),
        crit: 0,
        critMul: 1,
        cmb: 0,
        maxCmb: 0
    };
    // 속성 저항 패스스루 (보스 데이터에 fireRes 등이 있으면 반영; 모든 속성 저항도 동일하게 통과)
    Object.values(ELEMENT_RES_KEYS).forEach(key => { stats[key] = Number(boss[key] || 0); });
    return attackStats.applyAllElements(stats, 0, Number(boss.allElementRes || 0));
}

function dealDamageToWorldBoss(user, boss, rawDamage, opts) {
    const stats = calculateUserStats(user);
    const slotEffects = calculateCardSlotEffects(user);
    const extra = Object.assign({}, opts || {});
    ilionCards.prepareAttack(stats, user.field, slotEffects, 'worldBoss:' + boss.name, false, extra, Date.now());
    rawDamage *= berserk.ignite(user.field, extra.awakeningAttackKind || (extra.isBasic ? 'basic' : extra.isSkill && !extra.specterHit ? 'skill' : null), extra, Date.now());
    randoCharacters.prepareAttack(stats, user.field, extra);
    cardAwakening.prepareAttack(stats, user.field, getWorldBossState(boss.name), extra, extra.awakeningAttackKind || (extra.isBasic ? 'basic' : 'skill'), Date.now());
    extra.finalDamageBonus = Number(extra.finalDamageBonus || 0) + getManaResonanceBonus(user, stats);
    if (extra.on181Hit && !extra.afterAttackUnit && stats.equipment181?.['TCG의 유산'] >= 4) {
        const state = getEquipmentCombatState(user);
        extra.afterAttackUnit = () => ({ additionalDamage: tcgEquipment.finishHit(state, state, extra, post => activateFieldTcg(user, post)) });
    }
    const defenderStats = getWorldBossDefenderStats(boss);
    let finalDamage = 0;
    let isCritical = false;
    let trueDamageCount = 0;
    let destinyDamageCount = 0;
    let bonusTripleZero = 0;
    let hitResult = null;
    if (extra.precalculatedDamage) {
        finalDamage = Math.max(0, Math.round(Number(rawDamage || 0)));
    } else if (extra.trueDamage) {
        finalDamage = Math.max(0, Math.round(Number(rawDamage || 0)));
        trueDamageCount = 1;
        if (extra.isSkill) {
            isCritical = !!extra.forceCritical;
            finalDamage = Math.max(0, Math.round(finalDamage * (1 + cardAwakening.conditionalFinalDamage(stats, isCritical))));
            finalDamage += Math.round(finalDamage * Number(extra.awakeningExtraDamage || 0));
        }
    } else {
        hitResult = calculateAttackHitResult(Number(rawDamage || 0) * (1 + Number(stats.bossDmg || 0)), Math.max(0, Number(boss.def || 0) - Number(stats.atkDefReduce || 0)), (typeof extra.pnt !== 'undefined' ? Number(extra.pnt || 0) : Number(stats.pnt || 0)) + Number(extra.pntBonus || 0), stats, slotEffects, extra, defenderStats);
        finalDamage = Math.max(0, Math.round(Number(hitResult.finalDamage || 0)));
        isCritical = Number(hitResult.criticalCount || 0) > 0;
        trueDamageCount = Number(hitResult.trueDamageCount || 0);
        destinyDamageCount = Number(hitResult.destinyDamageCount || 0);
        bonusTripleZero = Number(hitResult.bonusTripleZero || 0);
    }
    recordFieldJudgmentDamage(user, extra, finalDamage);
    applyNmmStackGain(user, extra, hitResult);
    applyTenthAtkCounter(user, extra, hitResult);
    queueBlackShadow(user, extra, finalDamage);
    const state = ensureWorldBossRevived(boss);
    const before = Number(state.hp || 0);
    const dealt = Math.min(before, finalDamage);
    state.hp = Math.max(0, before - finalDamage);
    if (user.field.rage?.name) berserk.onHit(user.field, extra, hitResult?.finalDamage ?? finalDamage, hitResult?.criticalCount, getFieldBerserkTarget(user.field, extra?.combatTargetKey), user.field.skillCooldowns, Date.now());
    randoCharacters.onHit(stats, user.field, hitResult ? hitResult.hitCount : 1, extra, state.hp === 0 ? 1 : 0, Date.now());
    state.contributions[user.name] = Number(state.contributions[user.name] || 0) + dealt;
    persistWorldBossState();
    if ((boss.name === '독재자' || boss.name === '흑막') && dealt > 0) {
        const prog = getTitleProgress(user);
        const key = boss.name === '흑막' ? 'blackCurtainDamage' : 'dictatorDamage';
        prog[key] = Number(prog[key] || 0) + dealt;
        checkAndUnlockTitles(user);
    }
    const canTriggerBlackCurtainRetaliation = !extra.summonAttack && !extra.dotAttack && !extra.isBotAutoAttack && !extra.disableBlackCurtainRetaliation;
    return { damage: finalDamage, dealt: dealt, isCritical: isCritical, trueDamageCount: trueDamageCount, destinyDamageCount: destinyDamageCount, bonusTripleZero: bonusTripleZero, hitResult: hitResult, before: before, after: state.hp, canTriggerBlackCurtainRetaliation };
}

function formatWorldBossDamageLines(boss, result, prefix) {
    const head = prefix || '⚔️ ';
    const target = boss.name + '에게 ';
    if (result.hitResult && (Number(result.hitResult.hitCount || 1) > 1 || hasSeparateDamageComponents(result.hitResult))) {
        return formatHitDetailLines(result.hitResult, head + target, '피해를 입혔습니다!');
    }
    const damageLabel = Number(result.destinyDamageCount || 0) > 0 ? ' 운명' : (Number(result.trueDamageCount || 0) > 0 ? ' 고정' : '');
    const singleTenthAtk = result.hitResult && result.hitResult.hitDetails && result.hitResult.hitDetails[0] && result.hitResult.hitDetails[0].isTenthAtk;
    return [(singleTenthAtk ? '✨ ' : '') + head + target + combatAmounts.exact(result.damage) + damageLabel + (result.isCritical ? ' 치명타 ' : ' ') + '피해를 입혔습니다!'];
}

async function useWorldBossChosenSkill(user, skillName) {
    const boss = findWorldBossByName(user.field.name);
    if (!boss) return '❌ 월드보스 데이터를 찾을 수 없습니다.';
    forceDefeatExpiredWorldBoss(boss);
    const state = getWorldBossState(boss.name);
    if (Number(state.hp || 0) <= 0) {
        clearWorldBossSkillTimer(user.name);
        user.field = null;
        return '❌ ' + boss.name + '은(는) 이미 사망 상태입니다.';
    }
    const skillId = Number(user.field.chosenSkillId);
    const skill = getExtraSkillById(skillId);
    if (!skill) return '❌ 선택된 스킬 데이터를 찾을 수 없습니다.';
    if (skillName && skillName != skill.name) return '❌ 이 보스전에서는 ' + skill.name + '만 사용할 수 있습니다.';
    const now = Date.now();
    const isAcceleration = skill.name == '가속';
    if (!isAcceleration && now < Number(user.field.nextActionAt || 0)) return '❌ 아직 행동할 수 없습니다. (' + Math.ceil((user.field.nextActionAt - now) / 1000) + '초)';
    if (!user.field.skillCooldowns) user.field.skillCooldowns = {};
    const cooldownEnd = Number(user.field.skillCooldowns[skill.name] || 0);
    if (now < cooldownEnd) return '❌ 스킬 쿨타임입니다. (' + Math.ceil((cooldownEnd - now) / 1000) + '초)';
    const stats = calculateUserStats(user);
    const slotEffects = calculateCardSlotEffects(user);
    const maxMp = Number(stats.mp || 0);
    const mp = typeof user.mp == 'undefined' ? maxMp : Number(user.mp || 0);
    const mpCost = stats.ehyu ? 0 : stats.kino ? randoCharacters.mentalCost(stats, skill) : Math.max(0, Math.round(Number(skill.mp_cost || 0) * (1 - Math.min(1, slotEffects.mpCostReduction)) * (1 + Number(stats.mpReduce || 0)) * ilionCards.mpMultiplier(stats, user.field, skill.name, now)));
    const hpCost = ehyu.cost(stats, skill, user.hp);
    if (stats.ehyu) {
        if (!ehyu.spend(stats, user.field, user, hpCost, now)) return '❌ ' + ehyu.insufficient;
        Object.assign(stats, calculateUserStats(user));
    } else if (stats.kino) {
        if (user.field.kino.exhausted) return '❌ 정신력이 30까지 회복될 때까지 전투불능 상태입니다.';
        if (!randoCharacters.spendMental(stats, user.field, mpCost, now)) return '❌ 정신력이 부족합니다.';
        Object.assign(stats, calculateUserStats(user));
    } else if (mp < mpCost) return '❌ MP가 부족합니다.';
    user.mp = stats.kino || stats.ehyu ? 0 : mp - mpCost;
    const cooltime = Math.max(0, (Number(skill.cooltime || 0) + Number(stats.skillCooldown || 0)) * getSkillCooldownRate(stats, true));
    user.field.skillCooldowns[skill.name] = now + cooltime;
    berserk.gauge(stats, user.field, user.field.enteredAt, now, 3);
    berserk.spendMp(user.field, stats.kino ? 0 : mpCost, now);
    const skillExtra = { isSkill: true, skillName: skill.name, combatTargetKey: 'worldBoss:' + boss.name, attackElement: getAttackElement(user, skill, stats, { boss }) };
    field181SkillUsed(user, stats, skill.name, skillExtra, now);
    if (stats.equipment181) gear181.prepareAttack(stats, getEquipmentCombatState(user), user, user.field.skillCooldowns, user.main_card?.id, skillExtra, now);
    const lines = [];
    // 건력 상태에서 스킬 사용 시 해제
    if (getGunryeokState(user)) {
        delete user.field.gunryeok;
        lines.push('- 건력 상태 해제');
    }
    let dealtSomething = false;
    let result = null;
    if (skill.name == '빙결') {
        const raw = Math.round(getSkillValue(skill, 0, 0) + Number(stats.atk || 0) * getSkillValue(skill, 1, 0));
        result = dealDamageToWorldBoss(user, boss, raw, skillExtra);
        user.field.bossSkipNext = true;
        formatWorldBossDamageLines(boss, result, '❄️ 빙결! ').forEach(l => lines.push(l));
        dealtSomething = true;
    } else if (skill.name == '피의 맛') {
        const raw = Math.round(getSkillValue(skill, 0, 0) + Number(stats.atk || 0) * getSkillValue(skill, 1, 0));
        result = dealDamageToWorldBoss(user, boss, raw, skillExtra);
        const heal = Number(result.dealt || 0) * getSkillValue(skill, 2, 0);
        formatWorldBossDamageLines(boss, result, '🩸 피의 맛! ').forEach(l => lines.push(l));
        applyFlatSkillRecovery(user, Number(stats.hp || 0), heal, stats, lines);
        dealtSomething = true;
    } else if (skill.name == '가속') {
        const dur = getSkillValue(skill, 0, 0) * 1000;
        const reduce = getSkillValue(skill, 1, 0) * 1000;
        getFieldBuffs(user).actionCooldownReduction = { value: reduce, expired_at: now + dur };
        lines.push('⏩ 가속! ' + (dur / 1000) + '초 동안 행동 쿨타임이 ' + (reduce / 1000) + '초 감소합니다.');
    } else if (skill.name == '카운터') {
        const dur = getSkillValue(skill, 0, 0) * 1000;
        const reduceRate = getSkillValue(skill, 1, 0);
        const flat = getSkillValue(skill, 2, 0);
        const mul = getSkillValue(skill, 3, 0);
        getFieldBuffs(user).counterReady = { expired_at: now + dur, reduceRate: reduceRate, flat: flat, mul: mul };
        lines.push('🛡️ 카운터 준비! ' + (dur / 1000) + '초 동안 보스 스킬을 ' + (Math.round(reduceRate * 100)) + '% 감소시키고 반격합니다.');
    } else if (skill.name == '000') {
        const flat = getSkillValue(skill, 0, 0);
        const critChance = getSkillValue(skill, 1, 0);
        const critFlat = getSkillValue(skill, 2, 0);
        const critical = Math.random() < critChance;
        const damage = critical ? critFlat : flat;
        result = dealDamageToWorldBoss(user, boss, damage, { trueDamage: true, isSkill: true, forceCritical: critical });
        lines.push('0️⃣ 000! ' + boss.name + '에게 ' + combatAmounts.exact(result.damage) + ' 고정 피해를 입혔습니다!');
        dealtSomething = true;
    } else if (skill.name == '럭키펀치') {
        if (Math.random() < getSkillValue(skill, 0, 0)) {
            const raw = Math.round(getSkillValue(skill, 1, 0) + Number(stats.atk || 0) * getSkillValue(skill, 2, 0));
            result = dealDamageToWorldBoss(user, boss, raw, skillExtra);
            formatWorldBossDamageLines(boss, result, '🍀 럭키펀치 적중! ').forEach(l => lines.push(l));
            dealtSomething = true;
        } else {
            lines.push('💢 럭키펀치 빗나감!');
        }
    } else if (skill.name == '갈취') {
        const raw = Math.round(Number(stats.atk || 0) * getSkillValue(skill, 0, 0));
        result = dealDamageToWorldBoss(user, boss, raw, skillExtra);
        const goldMin = getSkillValue(skill, 1, 0);
        const goldMax = getSkillValue(skill, 2, 0);
        const gained = randomInt(Math.round(goldMin), Math.round(goldMax));
        user.gold = Number(user.gold || 0) + gained;
        formatWorldBossDamageLines(boss, result, '💰 갈취! ').forEach(l => lines.push(l));
        lines.push('- 🪙 ' + comma(gained) + ' 획득');
        dealtSomething = true;
    } else if (skill.name == '카르마') {
        const stack = Math.round(Number(user.field.karmaStack || 0));
        if (stack <= 0) {
            lines.push('💢 카르마! 누적된 피해가 없습니다.');
        } else {
            result = dealDamageToWorldBoss(user, boss, stack, { trueDamage: true, isSkill: true });
            user.field.karmaStack = 0;
            lines.push('🌀 카르마! ' + boss.name + '에게 ' + combatAmounts.exact(result.damage) + ' 고정 피해를 입혔습니다!');
            dealtSomething = true;
        }
    } else {
        lines.unshift('✨ ' + skill.name + '을(를) 사용했습니다.');
    }
    if (stats.ehyu) lines.push('- HP ' + comma(hpCost) + ' 소모 (' + comma(user.hp) + '/' + comma(stats.hp) + ')');
    else lines.push('- ' + (stats.kino ? '정신력' : 'MP') + ' ' + comma(mpCost) + ' 소모 (' + comma(stats.kino ? Math.floor(user.field.kino.value) : user.mp) + '/' + comma(stats.kino ? stats.mental : maxMp) + ')');
    if (result) recordQuestEvent(user, 'worldboss', { boss: boss.name });
    if (result) resolveBlackCurtainDamageRetaliation(user, boss, result, lines);
    if (result) grantWorldBossThresholdRewards(user, boss, getWorldBossState(boss.name), lines, '[ 월드보스 딜량 달성 보상 ]');
    if (result) appendWorldBossStatusLines(lines, user, boss, result);
    if (result && Number(result.after) <= 0) await finalizeWorldBossDefeat(user, boss, lines);
    else if (result) defeatWorldBossPlayer(user, boss, lines);
    if (user.field && !isAcceleration) setWorldBossNextActionAt(user);
    storeFieldActionEffectIds(user.name, skillExtra.triggeredEffectIds, skillExtra.attackElement);
    return lines.join('\n');
}

function appendWorldBossStatusLines(lines, user, boss, result) {
    const state = getWorldBossState(boss.name);
    lines.push('- ' + boss.name + ' HP ' + comma(Math.max(0, Number(state.hp || 0))) + '/' + comma(Number(boss.hp || 0)));
    const stats = calculateUserStats(user);
    lines.push('- 남은 체력: ' + comma(Math.max(0, Number(user.hp || 0))) + '/' + comma(Number(stats.hp || 0)));
}

async function finalizeWorldBossDefeat(user, boss, lines) {
    const state = getWorldBossState(boss.name);
    state.hp = 0;
    state.defeatedAt = Date.now();
    if (!state.defeatedBy) state.defeatedBy = user.name;
    persistWorldBossState();
    clearWorldBossSkillTimer(user.name);
    user.field = null;
    lines.push('', '🎉 ' + boss.name + ' 처치!');
    lines.push('- 처치자: ' + state.defeatedBy);
    lines.push('- /RPGenius 월드보스보상 으로 딜기여 랭킹 보상을 수령하세요.');
}

function startWorldBossSkillTimer(user, boss, channel) {
    clearWorldBossSkillTimer(user.name);
    if (channel) worldBossChannels[user.name] = channel;
    const userName = user.name;
    const bossName = boss.name;
    scheduleNextWorldBossSkillTimer(user, boss);
}

function ensureWorldBossSkillTimer(user, channel) {
    if (!user || !user.field || !user.field.worldBoss) return;
    if (user.field.skillSelecting) return;
    if (channel) worldBossChannels[user.name] = channel;
    if (worldBossSkillTimers[user.name]) return;
    const boss = findWorldBossByName(user.field.name);
    if (!boss) return;
    startWorldBossSkillTimer(user, boss, channel || worldBossChannels[user.name]);
}

function getWorldBossSkillIds(boss) {
    return (boss.skills || []).map(id => Number(id)).filter(id => getExtraSkillById(id));
}

function isBlackCurtainBoss(boss) {
    return !!(boss && boss.pattern == 'blackCurtain');
}

function isBlackCurtainHealingBlocked(user) {
    if (paradise.active(user) && user.paradise.effects.noHealing) return true;
    return !!(user && user.field && user.field.worldBoss && user.field.blackCurtain && user.field.blackCurtain.curseApplied);
}

function ensureBlackCurtainPatternState(user) {
    if (!user || !user.field) return null;
    const enteredAt = Number(user.field.enteredAt || Date.now());
    const state = user.field.blackCurtain || (user.field.blackCurtain = {});
    if (!Number(state.nextDarkPulseAt)) state.nextDarkPulseAt = enteredAt + 2500;
    if (!Number(state.nextPercentSlashAt)) state.nextPercentSlashAt = enteredAt + 40000;
    if (!Number(state.curseAt)) state.curseAt = enteredAt + 80000;
    state.darkPulseUseCount = Math.max(0, Number(state.darkPulseUseCount || 0));
    state.damageSinceIcham = Math.max(0, Number(state.damageSinceIcham || 0));
    state.curseApplied = !!state.curseApplied;
    return state;
}

const awakeningSurvivalStates = new Map();

function getAwakeningSurvivalState(name) {
    const entry = userCacheById.get(userIdByName.get(name));
    let state = awakeningSurvivalStates.get(name);
    if (!state) {
        state = { ...(entry && entry.raw.awakeningSurvival || {}) };
        awakeningSurvivalStates.set(name, state);
    }
    return state;
}

function isAwakeningInvincible(name, stats, now) {
    return !!(stats && stats.awakening && stats.awakening.effect === 'lastStand'
        && Number(now ?? Date.now()) < Number(getAwakeningSurvivalState(name).invincibleUntil || 0));
}

function resolveAwakeningHp(name, stats, hpBefore, nextHp, now) {
    if (!stats || !stats.awakening || stats.awakening.effect !== 'lastStand') return nextHp;
    const state = getAwakeningSurvivalState(name);
    const previousReadyAt = state.readyAt;
    const hp = cardAwakening.resolveSurvival(stats.awakening, state, hpBefore, nextHp, Number(now ?? Date.now()), false);
    if (state.readyAt !== previousReadyAt) {
        const entry = userCacheById.get(userIdByName.get(name));
        if (entry) {
            entry.raw.awakeningSurvival = { ...state };
            entry.dirty = true;
            flushUserEntry(entry).catch(error => console.error('[awakening survival]', error.message));
        }
    }
    return hp;
}

function applyBlackCurtainFixedDamage(user, damage) {
    const before = Math.max(0, Number(user.hp || 0));
    const dealt = Math.min(before, Math.max(0, Math.round(Number(damage || 0))));
    user.hp = resolveAwakeningHp(user.name, calculateUserStats(user), before, berserk.survive(user.field, Math.max(0, before - dealt), Date.now()));
    return Math.max(0, before - user.hp);
}

function applyBlackCurtainIncomingHit(user, boss, rawDamage, options, lines) {
    const opts = options || {};
    if (opts.fixed) return { damage: applyBlackCurtainFixedDamage(user, rawDamage), avoided: false };
    const stats = calculateUserStats(user);
    const slotEffects = calculateCardSlotEffects(user);
    let receivedReduction = Number(user.field && user.field.passiveDamageReduction || 0) + Number(slotEffects.hpDamageReduction || 0);
    receivedReduction = Math.max(0, Math.min(.95, receivedReduction));
    const hpRatio = Number(user.hp || 0) / Math.max(1, Number(stats.hp || 1));
    const bossState = getWorldBossState(boss.name);
    const bossHpRatio = Number(bossState.hp || 0) / Math.max(1, Number(boss.hp || 1));
    let equipmentReduction = 0;
    if (hpRatio <= .50) equipmentReduction += Number(stats.bloodFlowReduction || 0) * (hpRatio <= .30 ? 2 : 1);
    const ultimatumArmor = bossHpRatio <= .50 ? getEquippedNamed(user, '최후통첩 아머') : null;
    if (ultimatumArmor) equipmentReduction += .10 + .04 * Math.max(0, getTranscendStage(ultimatumArmor.ref.equip, ultimatumArmor.data) - 1);
    const activeReduction = Math.max(0, Math.min(.95, getActiveFieldDamageReduction(user) + equipmentReduction));
    const activeMultiplier = getActiveFieldDamageMultiplier(user) * Math.max(0, 1 + Number(stats.takenDamage || 0));
    const reduced = Number(rawDamage || 0) * activeMultiplier * (1 - receivedReduction) * (1 - activeReduction) * (1 - Number(opts.counterReduction || 0));
    const elementMultiplier = getElementDamageMultiplier('암', boss, stats);
    const avoided = Number(stats.avd || 0) > 0 && Math.random() < Number(stats.avd);
    let damage = avoided ? 0 : Math.max(0, Math.round(getDamageAfterDefense(reduced, stats.def, boss.pnt) * elementMultiplier));
    if (user.field && user.field.iktaeBot && user.field.iktaeBot.hp > 0 && Date.now() < user.field.iktaeBot.expired_at) {
        const absorbed = Math.round(damage * .3);
        damage -= absorbed;
        user.field.iktaeBot.hp -= absorbed;
        if (user.field.iktaeBot.hp <= 0) {
            user.field.iktaeBot = null;
            clearFieldIktaeBot(user.name);
        }
    }
    damage = consumeNextDamageReduction(user, damage);
    if (isAwakeningInvincible(user.name, stats)) damage = 0;
    damage = applyFieldShieldAbsorption(user, damage, lines || []);
    const awakeningHpBefore = Number(user.hp || 0);
    user.hp = resolveAwakeningHp(user.name, calculateUserStats(user), awakeningHpBefore, berserk.survive(user.field, Math.max(0, awakeningHpBefore - damage), Date.now()));
    if (user.hp !== Math.max(0, awakeningHpBefore - damage)) damage = Math.max(0, awakeningHpBefore - user.hp);
    return { damage, avoided };
}

function resolveBlackCurtainDamageRetaliation(user, boss, result, lines) {
    if (!isBlackCurtainBoss(boss) || !user || !user.field || user.field.name != boss.name || Number(result && result.dealt || 0) <= 0 || Number(result.after || 0) <= 0) return 0;
    // 간접 피해는 기여도에만 집계하고, 반격 누적량과 발동에는 관여하지 않는다.
    if (!result.canTriggerBlackCurtainRetaliation) return 0;
    const pattern = ensureBlackCurtainPatternState(user);
    // 연격/추가 피해를 합산한 행동 결과당 한 번만 판정한다 (초과분은 다음 직접 행동으로 이월).
    pattern.damageSinceIcham += Number(result.dealt || 0);
    if (pattern.damageSinceIcham < 5000) return 0;
    pattern.damageSinceIcham -= 5000;
    const damage = applyBlackCurtainFixedDamage(user, 3000);
    if (lines) lines.push('❗ 피해 누적 반격 · 흑막의 일참! ' + combatAmounts.exact(damage) + ' 고정 피해를 입었습니다!');
    return damage;
}

function defeatWorldBossPlayer(user, boss, lines) {
    if (!user || Number(user.hp || 0) > 0) return false;
    clearWorldBossSkillTimer(user.name);
    user.field = null;
    user.hp = 1;
    if (lines) lines.push('', '💀 ' + boss.name + '에게 패배하고 필드에서 퇴장했습니다.');
    return true;
}

function pushBlackCurtainTickEvent(userName, bossName, event) {
    const list = fieldTickEvents[userName] || (fieldTickEvents[userName] = []);
    list.push(Object.assign({ at: Date.now(), fieldName: bossName, source: '흑막', action: 'boss' }, event || {}));
    if (list.length > 30) list.splice(0, list.length - 30);
}

async function processBlackCurtainDueAttacks(user, boss, now) {
    if (!isBlackCurtainBoss(boss) || !user || !user.field || user.field.name != boss.name || user.field.skillSelecting) return [];
    const pattern = ensureBlackCurtainPatternState(user);
    const due = [];
    let guard = 0;
    while (pattern.nextDarkPulseAt <= now && guard++ < 80) { due.push({ at: pattern.nextDarkPulseAt, type: 'darkPulse', priority: 1 }); pattern.nextDarkPulseAt += 2500; }
    while (pattern.nextPercentSlashAt <= now && guard++ < 80) { due.push({ at: pattern.nextPercentSlashAt, type: 'percentSlash', priority: 3 }); pattern.nextPercentSlashAt += 40000; }
    if (!pattern.curseApplied && pattern.curseAt <= now) due.push({ at: pattern.curseAt, type: 'curse', priority: 4 });
    due.sort((a, b) => a.at - b.at || a.priority - b.priority);
    const events = [];
    for (const attack of due) {
        if (!user.field || user.field.name != boss.name || Number(getWorldBossState(boss.name).hp || 0) <= 0) break;
        if (attack.type == 'curse') {
            pattern.curseApplied = true;
            const event = { bossAction: 'curse', curseApplied: true, message: '흑막의 저주가 내려 회복할 수 없게 되었습니다.' };
            events.push(event); pushBlackCurtainTickEvent(user.name, boss.name, event);
            continue;
        }
        if (user.field.bossSkipNext) {
            user.field.bossSkipNext = false;
            const event = { bossAction: attack.type, skipped: true, message: '흑막이 얼어붙어 공격하지 못했습니다.' };
            events.push(event); pushBlackCurtainTickEvent(user.name, boss.name, event);
            continue;
        }
        const buffs = getFieldBuffs(user);
        const counter = buffs.counterReady && Number(buffs.counterReady.expired_at || 0) > now ? buffs.counterReady : null;
        const counterReduction = counter && attack.type != 'percentSlash' ? Number(counter.reduceRate || 0) : 0;
        const lines = [];
        const hits = [];
        let actionName = '';
        if (attack.type == 'darkPulse') {
            pattern.darkPulseUseCount++;
            const hit = applyBlackCurtainIncomingHit(user, boss, 1500 * pattern.darkPulseUseCount, { counterReduction }, lines);
            hits.push(hit.damage); actionName = '암흑 파동';
        } else {
            const maxHp = Number(calculateUserStats(user).hp || 0);
            hits.push(applyBlackCurtainIncomingHit(user, boss, maxHp * .40, { fixed: true }, lines).damage);
            actionName = '일참 · 생명 절단';
        }
        let counterDamage = 0;
        if (counter && attack.type != 'percentSlash' && user.field) {
            const stats = calculateUserStats(user);
            const counterResult = dealDamageToWorldBoss(user, boss, Math.round(Number(counter.flat || 0) + Number(stats.atk || 0) * Number(counter.mul || 0)), { disableBlackCurtainRetaliation: true });
            counterDamage = Number(counterResult.damage || 0);
            delete buffs.counterReady;
            grantWorldBossThresholdRewards(user, boss, getWorldBossState(boss.name), lines, '[ 월드보스 딜량 달성 보상 ]');
            if (Number(counterResult.after || 0) <= 0) await finalizeWorldBossDefeat(user, boss, lines);
        }
        const total = hits.reduce((sum, damage) => sum + Number(damage || 0), 0);
        if (user.field) {
            const userStats = calculateUserStats(user);
            applyDamageTakenSlotRecovery(user, Number(userStats.hp || 0), total, calculateCardSlotEffects(user), userStats, lines);
            user.field.karmaStack = Number(user.field.karmaStack || 0) + total * .30;
        }
        const event = {
            bossAction: attack.type,
            message: actionName + '! ' + hits.map(damage => combatAmounts.exact(damage)).join(' + ') + ' 피해를 입었습니다.',
            received: total,
            receivedHits: hits.map(damage => ({ damage, critical: false, destiny: attack.type == 'percentSlash', label: actionName })),
            counterDamage,
            bossDefeated: Number(getWorldBossState(boss.name).hp || 0) <= 0,
            defeated: Number(user.hp || 0) <= 0
        };
        events.push(event); pushBlackCurtainTickEvent(user.name, boss.name, event);
        if (defeatWorldBossPlayer(user, boss, lines)) break;
        tryLowHpEquipmentEffects(user, Number(calculateUserStats(user).hp || 0), lines);
    }
    return events;
}

function getNextWorldBossSkillDelay(user, boss, now) {
    if (isBlackCurtainBoss(boss) && user && user.field) {
        const state = ensureBlackCurtainPatternState(user);
        const due = [state.nextDarkPulseAt, state.nextPercentSlashAt];
        if (!state.curseApplied) due.push(state.curseAt);
        return Math.max(0, Math.min.apply(null, due) - now);
    }
    const skillIds = getWorldBossSkillIds(boss);
    if (skillIds.length == 0 || !user.field) return null;
    if (!user.field.bossSkillCooldowns) user.field.bossSkillCooldowns = {};
    skillIds.forEach(id => {
        if (typeof user.field.bossSkillCooldowns[id] == 'undefined') {
            const skill = getExtraSkillById(id);
            user.field.bossSkillCooldowns[id] = now + Number(skill.cooltime || WORLD_BOSS_SKILL_INTERVAL);
        }
    });
    const nextAt = Math.min.apply(null, skillIds.map(id => Number(user.field.bossSkillCooldowns[id] || 0)));
    return Math.max(0, nextAt - now);
}

function scheduleNextWorldBossSkillTimer(user, boss) {
    const delay = getNextWorldBossSkillDelay(user, boss, Date.now());
    if (delay === null) return;
    const userName = user.name;
    const bossName = boss.name;
    if (worldBossSkillTimers[userName]) clearTimeout(worldBossSkillTimers[userName]);
    worldBossSkillTimers[userName] = setTimeout(() => enqueueFieldTick(userName, () => runWorldBossSkillTick(userName, bossName)).catch(e => console.error('[worldboss tick]', e.message)), delay);
}

function clearWorldBossSkillTimer(name) {
    if (worldBossSkillTimers[name]) {
        clearTimeout(worldBossSkillTimers[name]);
        delete worldBossSkillTimers[name];
    }
    delete worldBossChannels[name];
}

async function runWorldBossSkillTick(userName, bossName) {
    const channel = worldBossChannels[userName];
    const latest = await getRPGUserByName(userName);
    if (!latest) { clearWorldBossSkillTimer(userName); return; }
    if (!latest.field || !latest.field.worldBoss || latest.field.name != bossName || latest.field.skillSelecting) {
        clearWorldBossSkillTimer(userName);
        return;
    }
    const boss = findWorldBossByName(bossName);
    if (!boss) { clearWorldBossSkillTimer(userName); return; }
    forceDefeatExpiredWorldBoss(boss);
    const state = getWorldBossState(bossName);
    if (Number(state.hp || 0) <= 0) {
        clearWorldBossSkillTimer(userName);
        latest.field = null;
        await latest.save();
        return;
    }
    if (isBlackCurtainBoss(boss)) {
        const lines = [];
        const events = await processBlackCurtainDueAttacks(latest, boss, Date.now());
        events.forEach(event => { if (event && event.message) lines.push(event.message); });
        if (latest.field && latest.field.worldBoss) scheduleNextWorldBossSkillTimer(latest, boss);
        await latest.save();
        if (channel && lines.length > 0) channel.sendChat(lines.join('\n'));
        return;
    }
    const skillIds = getWorldBossSkillIds(boss);
    if (skillIds.length == 0) return;
    const now = Date.now();
    if (!latest.field.bossSkillCooldowns) latest.field.bossSkillCooldowns = {};
    skillIds.forEach(id => {
        if (typeof latest.field.bossSkillCooldowns[id] == 'undefined') {
            const data = getExtraSkillById(id);
            latest.field.bossSkillCooldowns[id] = now + Number(data.cooltime || WORLD_BOSS_SKILL_INTERVAL);
        }
    });
    const ready = skillIds.filter(id => Number(latest.field.bossSkillCooldowns[id] || 0) <= now);
    if (ready.length == 0) {
        scheduleNextWorldBossSkillTimer(latest, boss);
        await latest.save();
        return;
    }
    const skillId = ready[randomInt(0, ready.length - 1)];
    const skill = getExtraSkillById(skillId);
    latest.field.bossSkillCooldowns[skillId] = now + Number(skill.cooltime || WORLD_BOSS_SKILL_INTERVAL);
    if (latest.field.bossSkipNext) {
        latest.field.bossSkipNext = false;
        await latest.save();
        scheduleNextWorldBossSkillTimer(latest, boss);
        if (channel) channel.sendChat('❄️ ' + boss.name + '이(가) 얼어붙어 공격하지 못했습니다.');
        return;
    }
    const userStats = calculateUserStats(latest);
    applyPetRegen(latest, userStats, null);
    const slotEffects = calculateCardSlotEffects(latest);
    const flat = getSkillValue(skill, 0, 0);
    const mul = getSkillValue(skill, 1, 0);
    const baseDamage = Number(flat || 0) + Number(userStats.atk || 0) * 0;
    if (!latest.field.bossSkillUseCounts) latest.field.bossSkillUseCounts = {};
    const bossSkillUseCount = Number(latest.field.bossSkillUseCounts[skill.name] || 0);
    const rawDamageMultiplier = skill.name == '정권' ? 1 + bossSkillUseCount * 0.15 : 1;
    latest.field.bossSkillUseCounts[skill.name] = bossSkillUseCount + 1;
    const rawDamage = (Number(flat || 0) + Number(boss.atk || 0) * Number(mul || 0)) * rawDamageMultiplier;
    let receivedReduction = Number(latest.field.passiveDamageReduction || 0) + Number(slotEffects.hpDamageReduction || 0);
    receivedReduction = Math.max(0, Math.min(0.95, receivedReduction));
    // 일반 몬스터 반격(calculateMonsterAttackHitResult + applyTranscendPreAttack)·파티 피격과 동일한 방어 보정을 적용한다:
    // 받는 피해 증가/감소%(takenDamage), 회피(avd), 초월 장비 방어 효과(피의 흐름·최후통첩 아머), 건력/필드 버프 감소
    const beforeHp = typeof latest.hp == 'undefined' ? Number(userStats.hp || 0) : Number(latest.hp || 0);
    const userHpRatio = beforeHp / Math.max(1, Number(userStats.hp || 1));
    const bossHpRatio = Number(state.hp || 0) / Math.max(1, Number(boss.hp || 1));
    let equipmentReduction = 0;
    if (userHpRatio <= .50) equipmentReduction += Number(userStats.bloodFlowReduction || 0) * (userHpRatio <= .30 ? 2 : 1);
    const ultimatumArmor = bossHpRatio <= .50 ? getEquippedNamed(latest, '최후통첩 아머') : null;
    if (ultimatumArmor) equipmentReduction += .10 + .04 * Math.max(0, getTranscendStage(ultimatumArmor.ref.equip, ultimatumArmor.data) - 1);
    const activeReceivedReduction = Math.max(0, Math.min(0.95, getActiveFieldDamageReduction(latest) + equipmentReduction));
    const activeReceivedMultiplier = getActiveFieldDamageMultiplier(latest) * Math.max(0, 1 + Number(userStats.takenDamage || 0));
    const buffs = getFieldBuffs(latest);
    const counterBuff = buffs.counterReady;
    const counterActive = counterBuff && Number(counterBuff.expired_at || 0) > now;
    const counterReduction = counterActive ? Number(counterBuff.reduceRate || 0) : 0;
    const reducedDamage = rawDamage * activeReceivedMultiplier * (1 - receivedReduction) * (1 - activeReceivedReduction) * (1 - counterReduction);
    // 보스 스킬/보스가 속성을 가지면 플레이어 속성 저항 적용 (방어 연산 뒤, 맨 마지막)
    const bossAttackElement = (skill && skill.element) || boss.element;
    const bossElementMul = getElementDamageMultiplier(bossAttackElement, boss, userStats);
    const avoided = Number(userStats.avd || 0) > 0 && Math.random() < Number(userStats.avd);
    let finalDamage = avoided ? 0 : Math.max(0, Math.round(getDamageAfterDefense(reducedDamage, userStats.def, boss.pnt) * bossElementMul));
    const tickLines = [];
    if (avoided) tickLines.push('💨 ' + boss.name + '의 ' + skill.name + '을(를) 회피했습니다!');
    if (latest.field.iktaeBot && latest.field.iktaeBot.hp > 0 && Date.now() < latest.field.iktaeBot.expired_at) {
        const absorb = Math.round(finalDamage * 0.3);
        finalDamage -= absorb;
        latest.field.iktaeBot.hp -= absorb;
        tickLines.push('🤖 익테봇이 피해를 대신 받았습니다!\n- 익테봇 체력: ' + comma(latest.field.iktaeBot.hp) + '(-' + comma(absorb) + ')');
        if (latest.field.iktaeBot.hp <= 0) {
            latest.field.iktaeBot = null;
            tickLines.push('💥 익테봇이 파괴되었습니다!');
            clearFieldIktaeBot(userName);
        }
    }
    finalDamage = consumeNextDamageReduction(latest, finalDamage);
    if (isAwakeningInvincible(latest.name, userStats)) finalDamage = 0;
    finalDamage = applyFieldShieldAbsorption(latest, finalDamage, tickLines);
    latest.hp = resolveAwakeningHp(latest.name, userStats, beforeHp, berserk.survive(latest.field, Math.max(0, beforeHp - finalDamage), Date.now()));
    if (latest.hp !== Math.max(0, beforeHp - finalDamage)) finalDamage = Math.max(0, beforeHp - latest.hp);
    tickLines.unshift('💥 ' + boss.name + '의 ' + skill.name + '! ' + combatAmounts.exact(finalDamage) + ' 피해를 입었습니다!');
    applyDamageTakenSlotRecovery(latest, Number(userStats.hp || 0), finalDamage, slotEffects, userStats, tickLines);
    latest.field.karmaStack = Number(latest.field.karmaStack || 0) + finalDamage * 0.30;
    if (finalDamage > 0) {
        const thornsReflect = getThornsReflect(latest, userStats);
        if (thornsReflect > 0) {
            tcgEquipment.record(getEquipmentCombatState(latest), '가시');
            if (latest.hp > 0) tcgEquipment.outsideAttack(getEquipmentCombatState(latest), extra => activateFieldTcg(latest, extra));
            const thornsRes = dealDamageToWorldBoss(latest, boss, thornsReflect, { trueDamage: true });
            formatWorldBossDamageLines(boss, thornsRes, '💥 가시 반사로 ').forEach(l => tickLines.push(l));
            grantWorldBossThresholdRewards(latest, boss, getWorldBossState(boss.name), tickLines, '[ 월드보스 딜량 달성 보상 ]');
            if (Number(thornsRes.after) <= 0) {
                await finalizeWorldBossDefeat(latest, boss, tickLines);
                await latest.save();
                if (channel) channel.sendChat(tickLines.join('\n'));
                return;
            }
        }
    }
    if (counterActive) {
        const counterRaw = Math.round(Number(counterBuff.flat || 0) + Number(userStats.atk || 0) * Number(counterBuff.mul || 0));
        const counterResult = dealDamageToWorldBoss(latest, boss, counterRaw, {});
        delete buffs.counterReady;
        formatWorldBossDamageLines(boss, counterResult, '🛡️ 카운터! ').forEach(l => tickLines.push(l));
        grantWorldBossThresholdRewards(latest, boss, getWorldBossState(boss.name), tickLines, '[ 월드보스 딜량 달성 보상 ]');
        if (Number(counterResult.after) <= 0) {
            await finalizeWorldBossDefeat(latest, boss, tickLines);
            await latest.save();
            if (channel) channel.sendChat(tickLines.join('\n'));
            return;
        }
    }
    tickLines.push('- ' + boss.name + ' HP ' + comma(Math.max(0, Number(state.hp || 0))) + '/' + comma(Number(boss.hp || 0)));
    if (latest.hp <= 0) {
        clearWorldBossSkillTimer(userName);
        latest.field = null;
        latest.hp = 1;
        tickLines.push('- 남은 체력: 1/' + comma(Number(userStats.hp || 0)));
        tickLines.push('', '💀 ' + boss.name + '에게 패배하고 필드에서 퇴장했습니다.');
    } else {
        tryLowHpEquipmentEffects(latest, Number(userStats.hp || 0), tickLines);
        applyAutoPotion(latest, userStats, tickLines);
        tickLines.push('- 남은 체력: ' + comma(latest.hp) + '/' + comma(Number(userStats.hp || 0)));
    }
    if (latest.field && latest.field.worldBoss) scheduleNextWorldBossSkillTimer(latest, boss);
    await latest.save();
    if (channel) channel.sendChat(tickLines.join('\n'));
}

async function claimWorldBossRewards(user) {
    const bosses = getWorldBossList();
    if (bosses.length == 0) return '❌ 월드보스 데이터가 없습니다.';
    const lines = [];
    let totalRewards = 0;
    for (const boss of bosses) {
        forceDefeatExpiredWorldBoss(boss);
        const state = getWorldBossState(boss.name);
        if (Number(state.hp || 0) > 0) continue;
        const contributed = Number(state.contributions && state.contributions[user.name] || 0);
        if (contributed <= 0) continue;
        // 딜량(threshold) 보상
        totalRewards += grantWorldBossThresholdRewards(user, boss, state, lines, '[ ' + boss.name + ' 딜량 보상 ]');
        // 딜기여 랭킹 보상 — 개인별 클레임
        if (!state.rankRewards) state.rankRewards = {};
        if (state.rankRewards[user.name]) {
            const r = state.rankRewards[user.name];
            lines.push('[ ' + boss.name + ' 딜기여 랭킹 보상 ]');
            lines.push('- ' + r.rank + '위 / 피해 ' + comma(r.damage) + ' (이미 수령함)');
        } else {
            const rankings = Object.entries(state.contributions || {})
                .map(([name, value]) => ({ name, value: Number(value || 0) }))
                .filter(e => e.value > 0)
                .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'ko-KR'));
            const myIdx = rankings.findIndex(e => e.name == user.name);
            if (myIdx >= 0) {
                const rank = myIdx + 1;
                const rewards = getWorldBossRankRewardForRank(boss, rank);
                if (rewards.length > 0) {
                    const rewardLines = [];
                    let granted = 0;
                    rewards.forEach(reward => { granted += grantWorldBossRewardItems(user, reward.items || [], rewardLines); });
                    if (granted > 0) {
                        state.rankRewards[user.name] = { rank, damage: Math.round(rankings[myIdx].value), claimedAt: Date.now() };
                        persistWorldBossState();
                        lines.push('[ ' + boss.name + ' 딜기여 랭킹 보상 ]');
                        lines.push('- 순위: ' + rank + '위 / 피해: ' + comma(rankings[myIdx].value));
                        rewardLines.forEach(l => lines.push(l));
                        totalRewards++;
                    }
                }
            }
        }
    }
    if (totalRewards == 0) return lines.length > 0 ? '❌ 새로 수령할 보상이 없습니다.\n' + lines.join('\n') : '❌ 수령할 수 있는 월드보스 보상이 없습니다.';
    return '✅ 월드보스 보상을 수령했습니다.\n' + lines.join('\n');
}

function formatDescription(name) {
    const items = getDataCache('Item', []);
    const packs = getDataCache('Pack', []);
    const bundles = getDataCache('Bundle', []);

    const item = items.find(data => data.name == name);
    if (item) {
        const lines = ['《 ' + formatNameWithTrade(item) + ' 》 [' + item.type + ']', '- ' + item.desc];
        if (typeof item.sellPrice != 'undefined' && Number(item.sellPrice) > 0) lines.push('- 판매가: 🪙 ' + comma(Number(item.sellPrice)));
        if (item.type == '가챠' && typeof item.pack == 'number' && packs[item.pack]) lines.push(VIEWMORE, formatPack(packs[item.pack]));
        if (item.type == '번들' && typeof item.pack == 'number' && bundles[item.pack]) lines.push(VIEWMORE, formatBundle(bundles[item.pack]));
        return lines.join('\n');
    }

    const characterCard = findCharacterCardByName(name);
    if (characterCard) {
        return ['《 ' + characterCard.card.name + ' 》 [캐릭터 카드]', VIEWMORE, formatCharacterCardDetail(characterCard.card)].join('\n');
    }

    const equipment = findEquipmentByName(name);
    if (equipment) {
        const lines = ['《 ' + formatNameWithTrade(equipment.equipment) + ' 》 [' + equipment.equipment.rarity + ' ' + getEquipmentTypeLabel(equipment.type) + ']', '- ' + equipment.equipment.desc, VIEWMORE, formatEquipmentBaseStatLines(equipment.equipment, 0)];
        if (equipment.equipment.set && equipment.equipment.setEffects) {
            lines.push('', '[ ' + equipment.equipment.set + ' 세트 ]');
            Object.keys(equipment.equipment.setEffects).sort((a, b) => Number(a) - Number(b)).forEach(tier => lines.push('- ' + tier + '세트: ' + equipment.equipment.setEffects[tier]));
        }
        return lines.join('\n');
    }

    const pet = findPetByName(name);
    if (pet) {
        return ['《 ' + pet.pet.name + ' 》 [' + pet.pet.rarity + ' 펫]', '- ' + (pet.pet.desc || ''), VIEWMORE, formatPetStatLines(pet.pet)].join('\n');
    }

    const title = getTitleDefs().find(t => t.name == name);
    if (title) {
        const lines = ['《 ' + title.name + ' 》 [칭호]', '- 획득 조건: ' + (title.description || '')];
        const statLines = formatTitleStatLines(title);
        if (statLines) lines.push(VIEWMORE, statLines);
        return lines.join('\n');
    }

    return null;
}

function formatInventory(user) {
    const items = getDataCache('Item', []);
    const lines = [
        '[ ' + user.name + '님의 인벤토리 ]',
        '🪙 ' + comma(user.gold),
        '💠 ' + comma(user.garnet),
        '💰 ' + comma(user.point) + 'P | Ⓜ️ ' + comma(user.mileage)
    ];
    const inventoryItems = (user.inventory.item || [])
        .map(inv => ({ data: items[inv.id], count: Number(inv.count || 0) }))
        .filter(inv => inv.data && inv.count > 0);

    if (inventoryItems.length == 0) {
        lines.push('', '인벤토리가 비어있습니다.');
        return lines.join('\n');
    }

    lines.push(VIEWMORE);
    ITEM_TYPE_ORDER.forEach(type => {
        const typeItems = inventoryItems
            .filter(inv => inv.data.type == type)
            .sort((a, b) => a.data.name.localeCompare(b.data.name, 'ko-KR'));
        if (typeItems.length > 0) {
            lines.push('', '《 ' + type + ' 》');
            typeItems.forEach(inv => lines.push('- ' + inv.data.name + ' x' + comma(inv.count)));
        }
    });
    return lines.join('\n');
}

function formatCharacterInventory(user) {
    const characterCards = readJson(CHARACTER_CARDS_PATH, []);
    const cards = user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card : [];
    const lines = ['[ ' + user.name + '님의 보유 캐릭터 카드 ]'];
    if (cards.length == 0) {
        lines.push('', '캐릭터 카드가 없습니다.');
        return lines.join('\n');
    }

    lines.push(VIEWMORE);
    cards.forEach((card, index) => {
        const data = characterCards[card.id];
        if (data) lines.push('[' + (index + 1) + '] ' + formatUserCard(card));
    });
    return lines.join('\n');
}

const SUPPORT_STAT_LABELS = {
    atk: '공격력', def: '방어력', hp: '체력', mp: 'MP', mental: '최대 정신력', pnt: '방어 관통력', pntPercent: '방어력 감소율', plusGold: '처치 당 골드',
    crit: '치명타 확률', critMul: '치명타 피해량', critDef: '치명타 피해 감소율',
    cmb: '연격 확률', maxCmb: '추가 공격 횟수',
    skillCooldown: '스킬 쿨타임', skillTrueDmg: '스킬 사용 시 추가 고정 피해',
    cardStarAtk: '카드 1성당 공격력', level9Atk: '레벨 9당 공격력',
    atkPerMillionGold: '보유 골드 100만 당 공격력',
    fireAtk: '[화]속성 강화', waterAtk: '[수]속성 강화', lightAtk: '[명]속성 강화', darkAtk: '[암]속성 강화',
    fireRes: '[화]속성 저항', waterRes: '[수]속성 저항', lightRes: '[명]속성 저항', darkRes: '[암]속성 저항',
    allElementAtk: '모든 속성 강화', allElementRes: '모든 속성 저항',
    attackBuffEfficiency: '공격력 증가 효과 효율', shieldEfficiency: '보호막 효율',
    ultimateCooldownFlat: '궁극기 쿨타임 감소', burnDurationFlat: '화상 지속시간',
    critLightBonus: '치명타 시 명속성 추가 피해', nonCritLightBonus: '비치명타 시 명속성 추가 피해',
    manaAmplifierFinalAtk: 'MP 20% 초과 시 공격력', equipmentEffectDurationFlat: '장비 효과 지속시간',
    partyAllElementAtk: '파티원 모든 속성 강화', comboCritMul: '연격 추가 타격 치명타 피해',
    comboDamage: '연격 추가 타격 피해', comboLastCrit: '최대 연격 마지막 타격 치명타 확정',
    comboLastCritMul: '최대 연격 마지막 타격 치명타 피해',
    atkDefReduce: '공격 시 5초간 방어력 감소'
};

const SUPPORT_PLUS_STAT_LABELS = {
    wonyoddiShieldChance: '각성 패시브 보호막 획득 확률',
    atk: '최종 공격력', def: '최종 방어력', hp: '최종 체력', mp: '최종 MP',
    pnt: '방어력 관통',
    gold: '골드 획득량', potion: '물약 효율', recoveryEfficiency: '회복 효율', afterBasic: '일반 공격 피해',
    avd: '회피 확률', afterSkill: '스킬 공격 피해',
    '000': '공격 시 10/100/1000 추가 피해 확률', exp: '경험치 획득량',
    finalAtk: '최종 공격력', eliteDmg: '엘리트 몬스터 대상 추가 피해', mpReduce: 'MP 소모량',
    itemDropChance: '아이템 획득 확률', crit: '치명타 확률',
    critMul: '치명타 피해량', critDef: '치명타 피해 감소율', cmb: '연격 확률',
    maxCmb: '추가 공격 횟수', skillCooldown: '스킬 쿨타임',
    skillTrueDmg: '스킬 사용 시 추가 고정 피해',
    takenDamage: '받는 피해 증가', damageBonus: '일반 몬스터에게 주는 피해 증가',
    finalDamage: '최종 피해', extraDamage: '추가 피해', nonElementDamage: '[무]속성 공격 피해',
    ultimateDamage: '궁극기 스킬 피해', elementalExtraDamage: '속성 공격 추가 피해',
    burnDamage: '화상 피해', lightFinalDamage: '명속성 공격 최종 피해',
    bossDmg: '보스 몬스터에게 주는 피해 증가',
    summonDuration: '소환 지속시간', cooldown: '쿨타임 감소',
    dotDamage: '지속 피해', waldolandDmg: "'월도랜드' 필드 공격 시 추가 피해",
    butagamePartyQuestDmg: "'부타게임' 파티 퀘스트 내 추가 피해"
};

function formatEquippedEquipmentDetail(label, type, equip, user) {
    const title = formatEquippedEquipment(label, type, equip);
    if (!equip || typeof equip.id == 'undefined') return title;
    const data = getEquipmentData(type, equip.id);
    if (!data) return title;
    const level = Number(equip.level || 0);
    const statLines = formatCurrentEquipmentStatLines(data, level, equip && equip.rolled, { soul: equip && equip.soul, transcendStage: equip && equip.transcendStage });
    let out = title + (statLines ? '\n' + statLines : '');
    if (data.desc) out += '\n- 고유 옵션: ' + data.desc;
    if (data.set && data.setEffects) {
        out += '\n[ ' + data.set + ' 세트 ]';
        Object.keys(data.setEffects).sort((a, b) => Number(a) - Number(b)).forEach(tier => { out += '\n- ' + tier + '세트: ' + data.setEffects[tier]; });
    }
    const soulRemaining = formatSoulRemainingText(equip && equip.soul);
    if (soulRemaining) out += '\n' + soulRemaining;
    const orbLines = formatOrbLines(equip && equip.orb);
    if (orbLines.length > 0) out += '\n' + orbLines.join('\n');
    const potentialLines = formatPotentialLines(equip && equip.potential);
    if (potentialLines.length > 0) out += '\n' + potentialLines.join('\n');
    if (type == 'support' && user && user.main_card) {
        const star = Number(user.main_card.star || 0);
        const dyn = getEquipmentDynamicBonusAtLevel(data, level);
        const entry = dyn[String(star)];
        if (entry) {
            const bonusLines = [];
            Object.keys(entry.stat || {}).forEach(k => {
                if (Number(entry.stat[k] || 0) == 0) return;
                bonusLines.push('- ' + (SUPPORT_STAT_LABELS[k] || k) + ' ' + formatStatValue(k, entry.stat[k]));
            });
            Object.keys(entry.plusStat || {}).forEach(k => {
                if (Number(entry.plusStat[k] || 0) == 0) return;
                bonusLines.push('- ' + (SUPPORT_PLUS_STAT_LABELS[k] || k) + ' ' + formatPlusStatValue(k, entry.plusStat[k]));
            });
            if (bonusLines.length > 0) out += '\n[ ' + (star + 1) + '성 보너스 ]\n' + bonusLines.join('\n');
        }
    }
    return out;
}

function formatEquipmentInfo(user) {
    const characterCards = readJson(CHARACTER_CARDS_PATH, []);
    const skills = readJson(SKILLS_PATH, []);
    const mainCard = user.main_card;
    const cardData = mainCard && characterCards[mainCard.id];
    const star = Number(mainCard && mainCard.star || 0);
    const stats = calculateUserStats(user);
    const lines = [
        '[ ' + user.name + '님의 장착 정보 ]',
        VIEWMORE,
        '〈 캐릭터 카드 〉',
        '- ' + formatUserCard(mainCard)
    ];

    const fashion = getCardStatFashion(mainCard);
    if (fashion && star >= Number(fashion.requireStar || 0)) {
        const fashionStatLines = formatEquipmentStatLines(fashion.option || {});
        if (fashionStatLines) lines.push('', '〈 패션 카드 효과 〉', fashionStatLines);
    }

    lines.push('', '〈 스킬 〉');

    if (cardData && Array.isArray(cardData.skills) && cardData.skills.length > 0) {
        cardData.skills.forEach(skillIndex => {
            const skill = skills[skillIndex];
            if (!skill) return;
            const cooltime = Math.max(0, (Number(skill.cooltime || 0) + Number(stats.skillCooldown || 0)) * getSkillCooldownRate(stats));
            const kino = Number(mainCard.id) === randoCharacters.KINO_ID;
            const cost = stats.ehyu ? ehyu.cost(stats, skill, paradise.getResources(user).hp) : kino ? randoCharacters.mentalCost(stats, skill) : Number(skill.mp_cost || 0);
            lines.push('- ' + skill.name + ' [ ' + cost + ' ' + (stats.ehyu ? 'HP' : kino ? '정신력' : 'MP') + ' ] 쿨타임 ' + formatCooltime(cooltime));
            formatCurrentSkillDesc(skill, star).split('\n').forEach(desc => lines.push(' ㄴ ' + desc));
        });
    } else {
        lines.push('- 없음');
    }

    lines.push('', '〈 장비 〉');
    lines.push(formatEquippedEquipmentDetail('무기', 'weapon', user.equipments && user.equipments.weapon, user));
    [['모자', 'hat'], ['갑옷', 'armor'], ['하의', 'pants'], ['신발', 'shoes']].forEach(([label, type]) => {
        lines.push('', formatEquippedEquipmentDetail(label, type, user.equipments && user.equipments[type], user));
    });

    const accessories = user.equipments && user.equipments.accessory || {};
    const accessoryKeys = Object.keys(accessories).filter(key => accessories[key] && typeof accessories[key].id != 'undefined');
    if (accessoryKeys.length == 0) {
        lines.push('', '[장신구] 없음');
    } else {
        accessoryKeys.forEach(key => {
            lines.push('');
            lines.push(formatEquippedEquipmentDetail('장신구', 'accessory', accessories[key], user));
        });
    }

    lines.push('');
    lines.push(formatEquippedEquipmentDetail('보조', 'support', user.equipments && user.equipments.support, user));

    const equippedPets = getEquippedPets(user);
    const petSets = getActivePetSetEffects(user);
    if (equippedPets.length > 0 || petSets.length > 0) {
        lines.push('', '〈 펫 〉');
        if (equippedPets.length == 0) {
            lines.push('- 없음');
        } else {
            equippedPets.forEach(pet => {
                const d = getPetData(pet.id);
                const expired = isPetExpired(pet);
                lines.push('- <' + (d ? d.rarity : '?') + '> ' + (d ? d.name : '알 수 없는 펫') + (d && d.set ? ' [' + d.set + ']' : '') + (expired ? ' (기한만료)' : ''));
            });
        }
        petSets.forEach(set => {
            lines.push('', '《 ' + set.name + ' 세트 (' + set.count + '/' + set.total + ') 》');
            set.applied.forEach(a => {
                const inline = formatPetSetEffectLines(a.effect).map(l => l.replace(/^-\s*/, '')).join(', ');
                lines.push('- ' + a.tier + '세트: ' + (inline || '효과 없음'));
            });
        });
    }

    return lines.join('\n');
}

function getEquippedEquipmentRefs(user) {
    const refs = [];
    EQUIPMENT_SINGLE_SLOTS.filter(type => type != 'support').forEach(type => {
        const equip = user.equipments && user.equipments[type];
        if (equip && typeof equip.id != 'undefined') refs.push({ type, equip: bindEquipmentToUser(equip, user) });
    });
    const accessories = user.equipments && user.equipments.accessory || {};
    Object.keys(accessories).forEach(key => {
        if (accessories[key] && typeof accessories[key].id != 'undefined') refs.push({ type: 'accessory', equip: bindEquipmentToUser(accessories[key], user), slotKey: key });
    });
    if (user.equipments && user.equipments.support && typeof user.equipments.support.id != 'undefined') refs.push({ type: 'support', equip: bindEquipmentToUser(user.equipments.support, user) });
    return refs;
}

function getAllUserEquipments(user) {
    const list = [];
    (user.inventory && Array.isArray(user.inventory.equipment) ? user.inventory.equipment : []).forEach((equip, index) => list.push({ source: 'inventory', index, equip }));
    getEquippedEquipmentRefs(user).forEach(ref => list.push(Object.assign({ source: 'equipped' }, ref)));
    return list;
}

function removeSelectedEquipment(user, selected) {
    if (selected.source == 'inventory') {
        user.inventory.equipment.splice(selected.index, 1);
        return true;
    }
    if (selected.source == 'equipped' && EQUIPMENT_SINGLE_SLOTS.includes(selected.type) && selected.type != 'support') {
        user.equipments[selected.type] = null;
        return true;
    }
    if (selected.source == 'equipped' && selected.type == 'accessory' && typeof selected.slotKey != 'undefined') {
        delete user.equipments.accessory[selected.slotKey];
        return true;
    }
    if (selected.source == 'equipped' && selected.type == 'support') {
        user.equipments.support = null;
        return true;
    }
    return false;
}

function getEquipmentTypeLabel(type) {
    return EQUIPMENT_TYPE_LABELS[type] || type;
}

const EQUIPMENT_TRADE_MAX_COUNT = 5;
const EQUIPMENT_BINDING_ENABLED = true;
const EQUIPMENT_TRADE_RARITY_ORDER = ['일반', '고급', '레어', '희귀', '에픽', '유니크', '영웅', '레전더리', '전설', '초월', '신화', '고유'];

function isEquipmentTradeCountLimited(rarity) {
    const index = EQUIPMENT_TRADE_RARITY_ORDER.indexOf(String(rarity || ''));
    const uniqueIndex = EQUIPMENT_TRADE_RARITY_ORDER.indexOf('유니크');
    return index >= uniqueIndex && uniqueIndex >= 0;
}

function getEquipmentTradeMax(data) {
    if (!data) return 0;
    if (data.artifact || data.rarity == '초월' || data.rarity == '신화') return 1;
    if (data.no_trade) return 0;
    return isEquipmentTradeCountLimited(data.rarity) ? EQUIPMENT_TRADE_MAX_COUNT : null;
}

function consumesEquipmentTradeOnEquip(data) {
    return !!data && (data.artifact || data.rarity == '초월' || data.rarity == '신화');
}

function markEquipmentEquipped(equip, fallbackType) {
    if (!equip) return equip;
    const type = equip.type || fallbackType;
    const data = getEquipmentData(type, equip.id);
    if (consumesEquipmentTradeOnEquip(data)) {
        equip.tradeCount = Math.max(Number(equip.tradeCount || 0), Number(getEquipmentTradeMax(data) || 0));
    }
    return equip;
}

function isEquipmentBindingEnabled() {
    return EQUIPMENT_BINDING_ENABLED === true;
}

function cloneEquipmentInstance(equip, fallbackType) {
    const entry = clonePlain(equip || {}) || {};
    entry.type = equip.type || fallbackType;
    entry.id = Number(equip.id);
    entry.level = Number(equip.level || 0);
    if (typeof equip.transcendStage != 'undefined') entry.transcendStage = Math.max(1, Math.min(3, Number(equip.transcendStage || 1)));
    if (entry.soul && isSoulExpired(entry.soul)) delete entry.soul;
    if (entry.boundOwner) markEquipmentEquipped(entry, fallbackType);
    return entry;
}

function getEquipmentTradeBlockReason(equip, ownerName) {
    const type = equip && equip.type;
    const data = getEquipmentData(type, equip && equip.id);
    if (!data) return '잘못된 장비 데이터입니다.';
    if (data.rarity === '초월') return '초월 장비는 거래할 수 없습니다. 장비 전송기로 같은 계정의 캐릭터에게 이전할 수 있습니다.';
    if (data.no_trade && data.rarity != '신화') return '거래 불가 장비입니다.';
    const tradeLimit = getEquipmentTradeLimitInfo(equip);
    if (tradeLimit && tradeLimit.remaining <= 0) return '거래 횟수가 ' + tradeLimit.max + '회에 도달한 장비입니다.';
    if (isEquipmentBindingEnabled() && equip.boundOwner) return '귀속된 장비입니다. 귀속 해제의 주문서로 귀속을 해제해야 거래할 수 있습니다.';
    return null;
}

function markEquipmentTraded(equip) {
    const data = getEquipmentData(equip && equip.type, equip && equip.id);
    if (data && getEquipmentTradeMax(data) != null) equip.tradeCount = Number(equip.tradeCount || 0) + 1;
    delete equip.boundOwner;
    return equip;
}

function getEquipmentTradeLimitInfo(equip) {
    const data = getEquipmentData(equip && equip.type, equip && equip.id);
    const max = getEquipmentTradeMax(data);
    if (!data || max == null) return null;
    let count = Math.max(0, Number(equip.tradeCount || 0));
    if (consumesEquipmentTradeOnEquip(data) && equip.boundOwner) count = Math.max(count, max);
    return { count, max, remaining: Math.max(0, max - count) };
}

function bindEquipmentToUser(equip, user) {
    markEquipmentEquipped(equip);
    if (!isEquipmentBindingEnabled()) return equip;
    if (equip && user && user.name && !equip.boundOwner) equip.boundOwner = user.name;
    return equip;
}

function getBoundEquipmentScissorTargets(user) {
    if (!isEquipmentBindingEnabled()) return [];
    return getAllUserEquipments(user)
        .map((entry, index) => {
            const equip = entry.equip;
            if (!equip || !equip.boundOwner) return null;
            const type = equip.type || entry.type;
            const equipment = getEquipmentData(type, equip.id);
            if (!equipment) return null;
            const tradeLimit = getEquipmentTradeLimitInfo(Object.assign({ type }, equip));
            if (tradeLimit && Number(tradeLimit.remaining || 0) <= 0) return null;
            return { number: index + 1, entry, equipment };
        })
        .filter(Boolean);
}

function formatBoundEquipmentScissorList(targets) {
    const lines = ['[ 귀속 해제 대상 ]', VIEWMORE];
    targets.forEach(target => {
        const equip = target.entry.equip;
        const lvl = Number(equip.level || 0);
        const equippedMark = target.entry.source == 'equipped' ? ' (장착)' : '';
        const tradeLimit = getEquipmentTradeLimitInfo(Object.assign({ type: equip.type || target.entry.type }, equip));
        const tradeText = tradeLimit ? ' · 거래 ' + comma(tradeLimit.count) + '/' + comma(tradeLimit.max) + '회' : '';
        lines.push('[' + target.number + '] <' + target.equipment.rarity + '> ' + getEquipmentDisplayName(target.equipment, equip) + (lvl > 0 ? ' +' + lvl : '') + equippedMark + ' · 귀속: ' + equip.boundOwner + tradeText);
    });
    return lines.join('\n');
}

function releaseBoundEquipment(user, numberArg) {
    if (!isEquipmentBindingEnabled()) return '❌ 현재 장비 귀속 시스템이 비활성화되어 있습니다.';
    const pending = user.pendingAction;
    if (!pending || pending.type != '귀속해제') return '❌ 진행 중인 귀속 해제가 없습니다.';
    const number = Number(numberArg);
    if (!Number.isInteger(number) || number < 1) return '❌ /RPGenius 선택 [장비번호]';
    const selected = getAllUserEquipments(user)[number - 1];
    if (!selected || !selected.equip || !selected.equip.boundOwner) return '❌ 귀속된 장비 번호가 아닙니다.';
    const type = selected.equip.type || selected.type;
    const equipment = getEquipmentData(type, selected.equip.id);
    if (!equipment) return '❌ 잘못된 장비 데이터입니다.';
    const tradeLimit = getEquipmentTradeLimitInfo(Object.assign({ type }, selected.equip));
    if (tradeLimit && Number(tradeLimit.remaining || 0) <= 0) return '❌ 남은 거래 가능 횟수가 0인 장비는 귀속을 해제할 수 없습니다.';
    delete selected.equip.boundOwner;
    user.pendingAction = null;
    const lvl = Number(selected.equip.level || 0);
    return '✅ 장비 귀속을 해제했습니다.\n- <' + equipment.rarity + '> ' + getEquipmentDisplayName(equipment, selected.equip) + (lvl > 0 ? ' +' + lvl : '');
}

function formatEquipmentInventoryLine(number, entry) {
    const data = getEquipmentData(entry.equip.type || entry.type, entry.equip.id);
    if (!data) return null;
    const level = Number(entry.equip.level || 0);
    const lockMark = entry.equip.locked ? ' 🔒' : '';
    return '[' + number + '] <' + getEquipmentRarityLabel(data, entry.equip) + '> ' + getEquipmentDisplayName(data, entry.equip) + (level > 0 ? ' +' + level : '') + (entry.source == 'equipped' ? ' (장착)' : '') + lockMark;
}

function formatEquipmentInventory(user) {
    const lines = ['[ ' + user.name + '님의 보유 장비 ]', VIEWMORE];
    const all = getAllUserEquipments(user);
    const types = Object.keys(EQUIPMENT_TYPE_LABELS).map(key => [key, EQUIPMENT_TYPE_LABELS[key]]);
    let hasEquipment = false;
    types.forEach(type => {
        const filtered = all
            .map((entry, index) => Object.assign({ number: index + 1 }, entry))
            .filter(entry => (entry.equip.type || entry.type) == type[0]);
        if (filtered.length == 0) return;
        hasEquipment = true;
        lines.push('', '《 ' + type[1] + ' 》');
        filtered.forEach(entry => {
            const line = formatEquipmentInventoryLine(entry.number, entry);
            if (line) lines.push(line);
        });
    });
    if (!hasEquipment) lines.push('', '보유 중인 장비가 없습니다.');
    return lines.join('\n');
}

function formatShopItem(shopItem) {
    const items = getDataCache('Item', []);
    const characterCards = readJson(CHARACTER_CARDS_PATH, []);
    const gear = shopCatalog.equipmentProduct(shopItem, getDataCache('Equipment', {}));
    if (gear) return gear.data ? '<' + gear.data.rarity + '> ' + gear.data.name + ' x' + comma(shopItem.count ?? 1) : '등록되지 않은 ' + shopItem.type;
    if (shopItem.type == '아이템') {
        const item = items[shopItem.item_id];
        const itemName = item ? item.name : '알 수 없는 아이템';
        return itemName + ' x' + comma(shopItem.count);
    }
    if (shopItem.type == '캐릭터카드') {
        const card = buildCharacterCardReward(shopItem);
        if (!card) return '알 수 없는 캐릭터카드';
        const data = characterCards[card.id];
        return (data ? data.name : '알 수 없는 캐릭터카드') + ' ' + formatStar(card.star) + ' x' + comma(shopItem.count || 1);
    }
    if (shopItem.type == '아바타') {
        const grade = getAvatarGradeByName(shopItem.fashion);
        return '아바타: ' + String(shopItem.fashion || '?') + (grade && grade != '일반' ? ' [' + grade + ']' : '');
    }
    if (shopItem.type == '가넷') return '💠 ' + comma(shopItem.count);
    if (shopItem.type == '골드') return '🪙 ' + comma(shopItem.count);
    if (shopItem.type == '마일리지') return 'Ⓜ️ ' + comma(shopItem.count);
    return shopItem.type;
}

function formatPrice(price) {
    const items = getDataCache('Item', []);
    if (price.goods == 'gold') return '🪙 ' + comma(price.amount);
    if (price.goods == 'garnet') return '💠 ' + comma(price.amount);
    if (price.goods == 'point') return '💰 ' + comma(price.amount) + 'P';
    if (price.goods == 'mileage') return 'Ⓜ️ ' + comma(price.amount);
    if (price.goods == 'item') {
        const item = items[price.item_id];
        return (item ? item.name : '알 수 없는 아이템') + ' x' + comma(price.amount);
    }
    return comma(price.amount);
}

function isClosedEventProduct(product) {
    if (product.type !== '아이템') return false;
    const name = getDataCache('Item', [])[product.item_id]?.name;
    return name === '곡괭이 상자 열쇠' || product.contentKey === '2026-pepero-package' || /^26빼빼로데이\d패키지$/.test(name);
}

function formatShop(shopType, user) {
    const shops = getDataCache('Shop', {});
    const shop = shops[shopType];
    if (!shop || !Array.isArray(shop)) return null;
    
    const lines = ['[ ' + shopType + ' 상점 ]', VIEWMORE];
    shop.forEach((item, index) => {
        if (isClosedEventProduct(item)) return;
        const limitSuffix = user ? formatShopLimitSuffix(user, shopType, index, item) : '';
        lines.push('│ [' + (index + 1) + '] 〈 ' + formatShopItem(item) + ' 〉' + limitSuffix);
        lines.push('│ 가격: ' + formatPrice(item.price));
        lines.push('');
    });
    return lines.join('\n').trim();
}

const GOODS_FIELD = { gold: 'gold', garnet: 'garnet', point: 'point', mileage: 'mileage' };

function cleanupInventoryItems(user) {
    if (user.inventory && Array.isArray(user.inventory.item)) {
        user.inventory.item = user.inventory.item.filter(inv => Number(inv.count || 0) > 0);
    }
}

function addInventoryItem(user, itemId, count) {
    if (!user.inventory) user.inventory = { card: [], item: [] };
    if (!Array.isArray(user.inventory.item)) user.inventory.item = [];
    const existing = user.inventory.item.find(inv => inv.id == itemId);
    if (existing) existing.count = Number(existing.count || 0) + count;
    else user.inventory.item.push({ id: itemId, count: count });
    cleanupInventoryItems(user);
}

// 카드 전용 팩/상자는 운영 구성 그대로 즉시 개봉한다. 일반 꾸러미는 사용 시 구성품을 지급한다.
function isCardPackItem(itemId, visiting = new Set()) {
    const item = getDataCache('Item', [])[itemId];
    if (!item || visiting.has(Number(itemId))) return false;
    if (item.type == '가챠' && ['캐릭터 카드팩', '전직 캐릭터 카드팩'].includes(item.pack && item.pack.type)) return true;
    if (!['가챠', '번들'].includes(item.type) || typeof item.pack != 'number') return false;
    const entries = getDataCache(item.type == '번들' ? 'Bundle' : 'Pack', [])[item.pack];
    if (!Array.isArray(entries) || entries.length == 0) return false;
    visiting.add(Number(itemId));
    const result = entries.every(entry => entry.type == '캐릭터카드'
        || entry.type == '아이템' && isCardPackItem(entry.item_id, visiting));
    visiting.delete(Number(itemId));
    return result;
}

function grantCharacterCardReward(user, card, summary) {
    if (!card) return;
    if (getRemainingCardInventorySpace(user) < 1) {
        addRewardSummary(summary, 'discardedCard', '카드 인벤토리 공간 부족으로 버려진 캐릭터 카드', 1);
        return;
    }
    if (card.skin) unlockAvatar(user, card.skin, 0);
    user.inventory.card.push(card);
    addRewardSummary(summary, 'card:' + card.id + ':' + card.star + ':' + (card.type || '일반') + ':' + (card.skin || ''), formatUserCard(card), 1);
}

// 신규 수령에 사용한다. 취소·환불은 addInventoryItem으로 원래 아이템을 복원한다.
function grantItemReward(user, itemId, count, summary, options = {}) {
    const item = getDataCache('Item', [])[itemId];
    const received = {};
    const cardStart = (user.inventory && user.inventory.card || []).length;
    const converted = isCardPackItem(itemId);
    if (!converted) {
        addInventoryItem(user, itemId, count);
        addRewardSummary(received, 'item:' + itemId, item ? item.name : '알 수 없는 아이템', count);
    } else {
        const rewards = rollItemPackRewards(item, count);
        if (options.requireCardSpace && getRemainingCardInventorySpace(user) < rewards.filter(reward => reward.card).length) {
            return { error: '캐릭터 카드 인벤토리 공간이 부족합니다.' };
        }
        grantRolledPackRewards(user, rewards, received);
    }
    if (summary) Object.keys(received).forEach(key => addRewardSummary(summary, key, received[key].label, received[key].count));
    const cards = (user.inventory && user.inventory.card || []).slice(cardStart).map(card => ({ ...card }));
    const discarded = Number(received.discardedCard && received.discardedCard.count || 0);
    return {
        kind: converted ? 'card' : 'item', itemId: Number(itemId), converted,
        name: !converted ? (item ? item.name : '알 수 없는 아이템')
            : cards.length == 1 && !discarded ? formatUserCard(cards[0]) : '랜덤 캐릭터 카드' + (discarded ? ' (' + comma(discarded) + '장 버림)' : ''),
        count: converted ? cards.length + discarded : count,
        cards, discarded, summary: received
    };
}

function formatItemReward(result) {
    return Object.keys(result.summary).map(key => formatRewardSummaryEntry(key, result.summary[key]));
}

function getInventoryItemCount(user, itemId) {
    if (!user.inventory || !Array.isArray(user.inventory.item)) return 0;
    const item = user.inventory.item.find(inv => inv.id == itemId);
    return item ? Number(item.count || 0) : 0;
}

function removeInventoryItem(user, itemId, count) {
    if (!user.inventory || !Array.isArray(user.inventory.item)) return false;
    const item = user.inventory.item.find(inv => inv.id == itemId);
    if (!item || Number(item.count || 0) < count) return false;
    item.count = Number(item.count || 0) - count;
    cleanupInventoryItems(user);
    return true;
}

// ===== 귀속 아이템 (개인 획득분 거래 불가. 예: 보주 선택 상자로 얻은 보주) =====
// 스택({id,count})에는 인스턴스 구분이 없으므로 유저별 귀속 수량을 따로 센다.
// 사용 등으로 총 보유량이 귀속 수량보다 줄면 귀속 수량은 보유량으로 클램프된다
// (= 남은 것부터 귀속으로 취급하는 보수적 규칙).
function getBoundItemCount(user, itemId) {
    const bound = user.boundItems ? Number(user.boundItems[itemId] || 0) : 0;
    if (bound <= 0) return 0;
    return Math.min(bound, getInventoryItemCount(user, itemId));
}

function addBoundItemCount(user, itemId, count) {
    if (!user.boundItems || typeof user.boundItems != 'object') user.boundItems = {};
    user.boundItems[itemId] = Number(user.boundItems[itemId] || 0) + count;
}

// 거래(1:1 거래/선물/경매/삽니다)에 내놓을 수 있는 수량
function getTradableItemCount(user, itemId) {
    return getInventoryItemCount(user, itemId) - getBoundItemCount(user, itemId);
}

// 재료, 귀속 수량, 결과 영수증을 함께 조건부 저장하여 재전송과 동시 합성의 중복 소모를 막는다.
async function fuseOrbs(user, body) {
    const { requestId, revision, materialIds } = body || {};
    const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
    if (typeof requestId !== 'string' || !/^[a-zA-Z0-9-]{16,80}$/.test(requestId) || !Number.isSafeInteger(revision) || revision < 0) fail('보주 합성 화면을 다시 열어주세요.');
    const previousReceipt = user.orbFusionReceipt;
    if (previousReceipt?.requestId === requestId) {
        if (previousReceipt.revision !== revision + 1 || JSON.stringify(previousReceipt.materialIds) !== JSON.stringify(materialIds)) fail('같은 요청으로 합성 재료를 변경할 수 없습니다.', 409);
        return previousReceipt;
    }
    if (revision !== Number(previousReceipt?.revision || 0)) fail('다른 합성이 처리되었습니다. 다시 불러와주세요.', 409);
    const blocked = getWebGameActionBlock(user);
    if (blocked) fail(blocked, 409);
    const prepared = require('./orb_fusion').prepareFusion(user, getDataCache('Item', []), materialIds);
    const receipt = { requestId, revision: revision + 1, materialIds, resultId: prepared.resultId };
    const changes = { inventory: prepared.inventory, boundItems: prepared.boundItems, orbFusionReceipt: receipt };
    if (user.accountId) {
        Object.assign(user, changes);
        await getCharacterStore().commit([user], { keys: Object.keys(changes) });
        return user.orbFusionReceipt;
    }
    const flushed = await flushCachedUser(user.id);
    if (!flushed.success) throw flushed.result[0];
    const names = {}, values = {}, conditions = ['attribute_exists(id)'];
    for (const key of Object.keys(changes)) {
        names['#' + key] = key; values[':new_' + key] = changes[key];
        if (user.__loaded[key] === undefined) conditions.push('attribute_not_exists(#' + key + ')');
        else { values[':old_' + key] = JSON.parse(user.__loaded[key]); conditions.push('#' + key + ' = :old_' + key); }
    }
    let saved = changes;
    try {
        await docClient.send(new UpdateCommand({ TableName: TABLE_NAME, Key: { id: user.id },
            UpdateExpression: 'SET ' + Object.keys(changes).map(key => '#' + key + ' = :new_' + key).join(', '),
            ConditionExpression: conditions.join(' AND '), ExpressionAttributeNames: names, ExpressionAttributeValues: values }));
    } catch (error) {
        const fresh = (await docClient.send(new GetCommand({ TableName: TABLE_NAME, Key: { id: user.id }, ConsistentRead: true }))).Item;
        if (fresh) putUserCacheEntry(fresh);
        const confirmed = fresh?.orbFusionReceipt;
        if (confirmed?.requestId !== requestId || confirmed.revision !== revision + 1 || JSON.stringify(confirmed.materialIds) !== JSON.stringify(materialIds)) {
            if (error.name === 'ConditionalCheckFailedException') fail('보유 아이템이 변경되었습니다. 다시 불러와주세요.', 409);
            throw error;
        }
        saved = Object.fromEntries(Object.keys(changes).map(key => [key, fresh[key]]));
    }
    applyDirectDbWriteToCache(user.id, saved);
    for (const [key, value] of Object.entries(saved)) { user[key] = cloneUserRaw(value); user.__loaded[key] = JSON.stringify(value); }
    return user.orbFusionReceipt;
}

function getIceCount(ices, size) {
    const entry = ices && ices[size];
    if (entry && typeof entry == 'object' && typeof entry.N != 'undefined') return Number(entry.N || 0);
    return Number(entry || 0);
}

function setIceCount(ices, size, count) {
    if (ices[size] && typeof ices[size] == 'object' && typeof ices[size].N != 'undefined') ices[size].N = String(count);
    else ices[size] = count;
}

function formatRemainingIces(ices) {
    return ['[ 남은 얼음 ]']
        .concat(Object.keys(ICE_SUMMON_REWARDS).map(size => '🧊 ' + size + ': ' + comma(getIceCount(ices, size))))
        .join('\n');
}

// ===================== PET SYSTEM =====================
const PET_SLOT_MAX = 3;
const PET_DURATION_MS = 30 * 24 * 60 * 60 * 1000;

function getPetData(id) {
    const pets = getDataCache('Pet', []);
    return Array.isArray(pets) ? pets[id] : undefined;
}

function findPetByName(name) {
    const pets = getDataCache('Pet', []);
    if (!Array.isArray(pets)) return null;
    const id = pets.findIndex(p => p && p.name == name);
    if (id == -1) return null;
    return { id, pet: pets[id] };
}

function normalizeSpecialObject(src) {
    const out = {};
    if (!src) return out;
    const arr = Array.isArray(src) ? src : [src];
    arr.forEach(o => { if (o && typeof o == 'object') Object.keys(o).forEach(k => { out[k] = o[k]; }); });
    return out;
}

function normalizePetSpecial(petData) {
    return normalizeSpecialObject(petData && petData.special);
}

// 펫의 기본 special + 현재 강화 레벨까지의 강화 단계 special 목록 (각각 별도 소스로 누적)
function collectPetSpecialObjects(petData, level) {
    const list = [];
    const base = normalizePetSpecial(petData);
    if (Object.keys(base).length) list.push(base);
    const max = Math.min(Number(level || 0), Array.isArray(petData && petData.upgrade) ? petData.upgrade.length : 0);
    for (let i = 0; i < max; i++) {
        const sp = normalizeSpecialObject(petData.upgrade[i] && petData.upgrade[i].special);
        if (Object.keys(sp).length) list.push(sp);
    }
    return list;
}

function accumulatePetSpecial(result, sp) {
    result.cardCombineBonus += Number(sp.cardCombineBonus || 0);
    if (sp.autoPotion) result.autoPotion = true;
    result.fishingSpeed += Number(sp.fishingSpeed || 0);
    result.fishBasket += Number(sp.fishBasket || 0);
    result.autoFragment += Number(sp.autoFragment || 0);
    result.canShortcut += Number(sp.canShortcut || 0);
    if (Number(sp.hpRegen || 0) > 0) result.hpRegenRate += 0.01 / Number(sp.hpRegen);
    if (Number(sp.mpRegen || 0) > 0) result.mpRegenRate += 0.01 / Number(sp.mpRegen);
    if (sp.autoAttend) result.autoAttend = true;
}

// 세트 효과 단계의 효과 라인 (능력치 + special) — 각 라인은 '- ' 접두사 포함
function formatPetSetEffectLines(effect) {
    const lines = [];
    String(formatEquipmentStatLines(effect || {}) || '').split('\n').filter(Boolean).forEach(l => lines.push(l));
    formatPetSpecialLines(normalizeSpecialObject(effect && effect.special)).forEach(l => lines.push(l));
    return lines;
}

function clonePetInstance(pet) {
    const entry = { id: Number(pet.id), level: Number(pet.level || 0), tradeCount: Number(pet.tradeCount || 0) };
    if (typeof pet.expireAt != 'undefined') entry.expireAt = Number(pet.expireAt);
    if (pet.shortcuts && typeof pet.shortcuts == 'object') entry.shortcuts = clonePlain(pet.shortcuts);
    return entry;
}

function isPetExpired(pet) {
    return !!(pet && pet.expireAt && Date.now() >= Number(pet.expireAt));
}

function isPetTradable(pet) {
    return !!pet && Number(pet.tradeCount || 0) > 0;
}

function markPetTraded(pet) {
    if (pet) {
        pet.tradeCount = Math.max(0, Number(pet.tradeCount || 0) - 1);
        delete pet.shortcuts;
    }
    return pet;
}

function isPetEffectActive(pet) {
    return !!pet && !isPetExpired(pet);
}

function getEquippedPets(user) {
    if (!user.equipments || !Array.isArray(user.equipments.pet)) return [];
    return user.equipments.pet.filter(pet => pet && typeof pet.id != 'undefined');
}

function getAllUserPets(user) {
    const list = [];
    (user.inventory && Array.isArray(user.inventory.pet) ? user.inventory.pet : []).forEach((pet, index) => list.push({ source: 'inventory', index, pet }));
    getEquippedPets(user).forEach(pet => list.push({ source: 'equipped', pet }));
    return list;
}

const PET_TRADE_DEFAULT_COUNT = 1;

function addPetInventory(user, id) {
    if (!user.inventory) user.inventory = { card: [], item: [], equipment: [], pet: [] };
    if (!Array.isArray(user.inventory.pet)) user.inventory.pet = [];
    user.inventory.pet.push({ id: Number(id), level: 0, tradeCount: PET_TRADE_DEFAULT_COUNT });
}

function getInventoryPetCount(user, id) {
    if (!user.inventory || !Array.isArray(user.inventory.pet)) return 0;
    return user.inventory.pet.filter(p => p && Number(p.id) == Number(id)).length;
}

function removeInventoryPet(user, id, count) {
    if (!user.inventory || !Array.isArray(user.inventory.pet)) return false;
    if (getInventoryPetCount(user, id) < count) return false;
    let remain = count;
    for (let i = user.inventory.pet.length - 1; i >= 0 && remain > 0; i--) {
        if (Number(user.inventory.pet[i].id) == Number(id)) { user.inventory.pet.splice(i, 1); remain--; }
    }
    return remain == 0;
}

function grantRandomPetByRarity(user, rarity, count, summary) {
    const pets = getDataCache('Pet', []);
    const target = String(rarity || '').trim();
    const candidates = [];
    (Array.isArray(pets) ? pets : []).forEach((pet, id) => { if (pet && pet.rarity == target) candidates.push({ id, pet }); });
    if (candidates.length == 0) return false;
    for (let i = 0; i < Math.max(1, Number(count || 1)); i++) {
        const selected = candidates[randomInt(0, candidates.length - 1)];
        addPetInventory(user, selected.id);
        addRewardSummary(summary, 'pet:' + selected.id, '<' + selected.pet.rarity + '> ' + selected.pet.name + ' (펫)', 1);
    }
    return true;
}

function getPetSetData() {
    const data = readJson(PETSET_PATH, {});
    return data && typeof data == 'object' ? data : {};
}

// 장착 중인(만료되지 않은) 펫들을 set 이름별로 집계
function getActivePetSetCounts(user) {
    const counts = {};
    getEquippedPets(user).forEach(pet => {
        if (!isPetEffectActive(pet)) return;
        const data = getPetData(pet.id);
        if (!data || !data.set) return;
        const name = String(data.set);
        counts[name] = (counts[name] || 0) + 1;
    });
    return counts;
}

// 활성화된 세트 효과 목록. PetSet.json 인덱스 0 = 1개 장착 효과, 1 = 2개 장착 효과 ...
// N개 장착 시 인덱스 0..N-1 의 효과가 누적 적용된다.
function getActivePetSetEffects(user) {
    const sets = getPetSetData();
    const counts = getActivePetSetCounts(user);
    const result = [];
    Object.keys(counts).forEach(name => {
        const tiers = sets[name];
        if (!Array.isArray(tiers)) return;
        const count = counts[name];
        const applied = [];
        for (let i = 0; i < Math.min(count, tiers.length); i++) {
            if (tiers[i] && typeof tiers[i] == 'object') applied.push({ tier: i + 1, effect: tiers[i] });
        }
        if (applied.length) {
            result.push({ name, count, total: tiers.length, applied });
            // 2024올스타 칭호: 2024 베스티스 3세트 효과 발동
            if (name === '2024 베스티스' && count >= 3 && user && !getUnlockedTitles(user).includes('allStar2024')) {
                getTitleProgress(user).allStarTriggered = 1;
                checkAndUnlockTitles(user);
            }
        }
    });
    return result;
}

function getActivePetSpecials(user) {
    const result = { fishingSpeed: 0, fishBasket: 0, autoFragment: 0, hpRegenRate: 0, mpRegenRate: 0, autoAttend: false, canShortcut: 0, cardCombineBonus: 0, autoPotion: false };
    getEquippedPets(user).forEach(pet => {
        if (!isPetEffectActive(pet)) return;
        const data = getPetData(pet.id);
        if (!data) return;
        collectPetSpecialObjects(data, pet.level).forEach(sp => accumulatePetSpecial(result, sp));
    });
    getActivePetSetEffects(user).forEach(set => {
        set.applied.forEach(a => {
            const sp = normalizeSpecialObject(a.effect && a.effect.special);
            if (Object.keys(sp).length) accumulatePetSpecial(result, sp);
        });
    });
    return result;
}

function getActivePetShortcutMap(user) {
    const map = {};
    getEquippedPets(user).forEach(pet => {
        if (!isPetEffectActive(pet)) return;
        if (pet.shortcuts && typeof pet.shortcuts == 'object') {
            Object.keys(pet.shortcuts).forEach(k => { if (typeof map[k] == 'undefined') map[k] = pet.shortcuts[k]; });
        }
    });
    return map;
}

function getEffectiveFishingNetLimit(user) {
    const base = Number(user.fishingNetLimit || 200);
    return base + Math.max(0, Math.round(getActivePetSpecials(user).fishBasket));
}

const petAutoPotion = require('./pet_auto_potion');
function getAutoPotionState(user) {
    const items = getDataCache('Item', []);
    return { available: getActivePetSpecials(user).autoPotion, settings: petAutoPotion.settings(user.autoPotion),
        potions: items.flatMap((item, id) => {
            const resources = ['hp', 'mp'].filter(key => petAutoPotion.supports(item, key));
            return resources.length ? [{ id, name: item.name, count: getInventoryItemCount(user, id), resources }] : [];
        }) };
}
function setAutoPotionSettings(user, value) {
    if (!getActivePetSpecials(user).autoPotion) return '자동 물약 기능이 있는 유효한 펫을 장착해주세요.';
    const error = petAutoPotion.validate(value, getDataCache('Item', []));
    if (error) return error;
    user.autoPotion = Object.fromEntries(['hp', 'mp'].map(key => [key, { enabled: value[key].enabled, threshold: value[key].threshold, itemId: value[key].itemId ?? null }]));
    return null;
}
function applyAutoPotion(user, stats, lines) {
    if (paradise.heavenActive(user)) return false;
    const resources = paradise.getResources(user);
    if (!user.field || user.field.training || Number(resources.hp ?? stats.hp) <= 0 || Date.now() < Number(user.autoPotionAt || 0) || !getActivePetSpecials(user).autoPotion) return false;
    if (paradise.active(user) && user.paradise.effects.noHealing || isBlackCurtainHealingBlocked(user)) return false;
    const selected = petAutoPotion.select(user.autoPotion, { hp: Number(resources.hp ?? stats.hp), mp: Number(resources.mp ?? stats.mp), hpMax: stats.hp, mpMax: stats.mp },
        getDataCache('Item', []), id => getInventoryItemCount(user, id) > 0, { mp: !stats.kino && !stats.ehyu });
    if (!selected || !removeInventoryItem(user, selected.id, 1)) return false;
    const result = [];
    for (const func of selected.item.use_func) applyUseFunc(user, func, 1, result);
    if (stats.cocktailEquipped && cocktail.drink(user, 1)) result.push('[취함] 15초');
    user.autoPotionAt = Date.now() + 3000;
    if (lines) lines.push('🐾 자동 물약: ' + selected.item.name, ...result);
    return true;
}

function applyPetRegen(user, stats, lines) {
    if (paradise.heavenActive(user)) return;
    applyAutoPotion(user, stats, lines);
    const resources = paradise.getResources(user);
    if (!user.field) return;
    if (paradise.active(user) && user.paradise.effects.noHealing) return;
    const specials = getActivePetSpecials(user);
    if (specials.hpRegenRate <= 0 && specials.mpRegenRate <= 0) return;
    const now = Date.now();
    if (typeof user.field.petRegenAt == 'undefined') { user.field.petRegenAt = now; return; }
    const elapsedSec = Math.max(0, (now - Number(user.field.petRegenAt)) / 1000);
    if (elapsedSec <= 0) return;
    const maxHp = Number(stats.hp || 0);
    const maxMp = Number(stats.mp || 0);
    const beforeHp = typeof resources.hp == 'undefined' ? maxHp : Number(resources.hp || 0);
    const beforeMp = typeof resources.mp == 'undefined' ? maxMp : Number(resources.mp || 0);
    const hpHeal = (specials.hpRegenRate > 0 && beforeHp < maxHp) ? Math.floor(maxHp * specials.hpRegenRate * elapsedSec) : 0;
    const mpHeal = (specials.mpRegenRate > 0 && beforeMp < maxMp) ? Math.floor(maxMp * specials.mpRegenRate * elapsedSec) : 0;
    if (hpHeal <= 0 && mpHeal <= 0) return;
    user.field.petRegenAt = now;
    if (hpHeal > 0 && !isBlackCurtainHealingBlocked(user)) {
        resources.hp = Math.min(maxHp, beforeHp + hpHeal);
        if (lines) lines.push('🐾 펫 회복: HP +' + comma(resources.hp - beforeHp));
    }
    if (mpHeal > 0) {
        resources.mp = Math.min(maxMp, beforeMp + mpHeal);
        if (lines) lines.push('🐾 펫 회복: MP +' + comma(resources.mp - beforeMp));
    }
}

function formatPetExpiry(pet) {
    if (!pet || !pet.expireAt) return '미장착';
    const diff = Number(pet.expireAt) - Date.now();
    if (diff <= 0) return '기한 만료';
    const days = Math.floor(diff / 86400000);
    const hours = Math.floor((diff % 86400000) / 3600000);
    if (days > 0) return '잔여 ' + days + '일 ' + hours + '시간';
    if (hours > 0) return '잔여 ' + hours + '시간';
    return '잔여 1시간 미만';
}

function formatPetSpecialLines(sp) {
    const pct = v => (Math.round(Number(v) * 1000) / 10) + '%';
    const lines = [];
    if (Number(sp.fishingSpeed || 0)) lines.push('- 낚시 속도 +' + pct(sp.fishingSpeed));
    if (Number(sp.fishBasket || 0)) lines.push('- 살림망 크기 +' + comma(Number(sp.fishBasket)));
    if (Number(sp.autoFragment || 0)) lines.push('- 편린 자동 사용 확률 ' + pct(sp.autoFragment));
    if (Number(sp.hpRegen || 0)) lines.push('- ' + Number(sp.hpRegen) + '초마다 최대 체력 1% 회복');
    if (Number(sp.mpRegen || 0)) lines.push('- ' + Number(sp.mpRegen) + '초마다 최대 MP 1% 회복');
    if (sp.autoAttend) lines.push('- 자동 출석체크');
    if (sp.autoPotion) lines.push('- 자동 물약 사용 가능 (HP/MP 기준 비율 설정)');
    if (Number(sp.cardCombineBonus || 0)) lines.push('- 카드 조합 성공 확률 +' + pct(sp.cardCombineBonus) + 'p (럭키 카드 적용 후 합산)');
    if (Number(sp.canShortcut || 0)) lines.push('- 단축키 저장 슬롯 ' + comma(Number(sp.canShortcut)) + '개');
    return lines;
}

function formatPetStatLines(petData) {
    const parts = [];
    const baseStats = formatEquipmentBaseStatLines(petData, 0);
    if (baseStats) parts.push(baseStats);
    const specialLines = formatPetSpecialLines(normalizePetSpecial(petData));
    if (specialLines.length) parts.push('[ 특수 효과 ]\n' + specialLines.join('\n'));
    return parts.join('\n');
}

function formatPetInventory(user) {
    const lines = ['[ ' + user.name + '님의 보유 펫 ]', VIEWMORE];
    const all = getAllUserPets(user);
    let shown = 0;
    all.forEach((entry, index) => {
        const data = getPetData(entry.pet.id);
        if (!data) return;
        shown++;
        const lvl = Number(entry.pet.level || 0);
        let suffix = '';
        if (entry.source == 'equipped') suffix = isPetExpired(entry.pet) ? ' (장착·기한만료)' : ' (장착)';
        const remain = entry.pet.expireAt ? ' · ' + formatPetExpiry(entry.pet) : '';
        lines.push('[' + (index + 1) + '] <' + data.rarity + '> ' + data.name + (lvl > 0 ? ' +' + lvl : '') + suffix + remain);
    });
    if (shown == 0) lines.push('', '보유 중인 펫이 없습니다.');
    return lines.join('\n');
}

function equipPetByNumber(user, numberArg) {
    const number = Number(numberArg);
    if (!Number.isInteger(number) || number < 1) return '❌ 펫 번호는 1 이상의 정수여야 합니다.';
    if (!user.inventory) user.inventory = { card: [], item: [], equipment: [], pet: [] };
    if (!Array.isArray(user.inventory.pet)) user.inventory.pet = [];
    if (!user.equipments) user.equipments = { weapon: null, hat: null, armor: null, pants: null, shoes: null, accessory: {}, support: null, artifact: null, pet: [] };
    if (!Array.isArray(user.equipments.pet)) user.equipments.pet = [];
    const all = getAllUserPets(user);
    const selected = all[number - 1];
    if (!selected) return '❌ 존재하지 않는 펫 번호입니다.';
    if (selected.source == 'equipped') return '❌ 이미 장착 중인 펫입니다.';
    const target = user.inventory.pet[selected.index];
    const data = getPetData(target.id);
    if (!data) return '❌ 잘못된 펫 데이터입니다.';
    const userLevel = Number(user.level || 1);
    if (typeof data.requireLevel != 'undefined' && userLevel < Number(data.requireLevel)) return '❌ 장착 필요 레벨이 부족합니다. (Lv. ' + Number(data.requireLevel) + ' 이상)';
    if (getEquippedPets(user).some(pet => Number(pet.id) == Number(target.id))) return '❌ 같은 종류의 펫은 중복 장착할 수 없습니다.';
    if (getEquippedPets(user).length >= PET_SLOT_MAX) return '❌ 펫 슬롯이 가득 찼습니다. (최대 ' + PET_SLOT_MAX + '마리) 먼저 다른 펫을 해제해주세요.';
    const entry = clonePetInstance(target);
    if (typeof entry.expireAt == 'undefined') entry.expireAt = Date.now() + PET_DURATION_MS;
    entry.tradeCount = 0;
    if (!entry.shortcuts) entry.shortcuts = {};
    user.equipments.pet.push(entry);
    user.inventory.pet.splice(selected.index, 1);
    return '✅ 펫을 장착했습니다.\n<' + data.rarity + '> ' + data.name + '\n- ' + formatPetExpiry(entry);
}

function unequipPetByNumber(user, numberArg) {
    const resources = paradise.getResources(user);
    const number = Number(numberArg);
    if (!Number.isInteger(number) || number < 1) return '❌ 펫 번호를 올바르게 입력해주세요.';
    const all = getAllUserPets(user);
    const selected = all[number - 1];
    if (!selected) return '❌ 존재하지 않는 펫 번호입니다.';
    if (selected.source != 'equipped') return '❌ 장착 중인 펫이 아닙니다.';
    const data = getPetData(selected.pet.id);
    if (!user.inventory) user.inventory = { card: [], item: [], equipment: [], pet: [] };
    if (!Array.isArray(user.inventory.pet)) user.inventory.pet = [];
    const idx = user.equipments.pet.indexOf(selected.pet);
    if (idx == -1) return '❌ 장착 중인 펫이 아닙니다.';
    user.equipments.pet.splice(idx, 1);
    user.inventory.pet.push(clonePetInstance(selected.pet));
    const stats = calculateUserStats(user);
    resources.hp = Math.min(typeof resources.hp == 'undefined' ? Number(stats.hp || 0) : Number(resources.hp || 0), Number(stats.hp || 0));
    resources.mp = Math.min(typeof resources.mp == 'undefined' ? Number(stats.mp || 0) : Number(resources.mp || 0), Number(stats.mp || 0));
    return '✅ 펫을 해제했습니다.\n<' + (data ? data.rarity : '?') + '> ' + (data ? data.name : '알 수 없는 펫');
}

const PET_EXTRACT_ITEM_ID = 155; // 2024올스타즈 생명체 숨결
const PET_EXTRACT_YIELD = { '레어': 15, '유니크': 35, '레전더리': 80 };

function extractPetsByNumbers(user, numberArgs) {
    if (!Array.isArray(numberArgs) || numberArgs.length == 0) return '❌ /RPGenius 추출 [펫 번호1] [펫 번호2] ...';
    if (!user.inventory) user.inventory = { card: [], item: [], equipment: [], pet: [] };
    if (!Array.isArray(user.inventory.pet)) user.inventory.pet = [];
    const all = getAllUserPets(user);
    const items = getDataCache('Item', []);
    const seen = new Set();
    const targets = [];
    for (const arg of numberArgs) {
        const number = Number(arg);
        if (!Number.isInteger(number) || number < 1) return '❌ 펫 번호는 1 이상의 정수여야 합니다: ' + arg;
        if (seen.has(number)) return '❌ 중복된 펫 번호입니다: ' + number;
        seen.add(number);
        const selected = all[number - 1];
        if (!selected) return '❌ 존재하지 않는 펫 번호입니다: ' + number;
        if (selected.source != 'inventory') return '❌ 장착 중인 펫은 추출할 수 없습니다. 먼저 장착 해제해주세요: ' + number;
        const data = getPetData(selected.pet.id);
        if (!data) return '❌ 잘못된 펫 데이터입니다: ' + number;
        const amount = PET_EXTRACT_YIELD[data.rarity];
        if (!amount) return '❌ 추출할 수 없는 등급입니다: <' + data.rarity + '> ' + data.name;
        const itemId = data.set === '유의게임X' ? items.findIndex(item => item?.name === '지나의 축복') : PET_EXTRACT_ITEM_ID;
        if (itemId < 0) return '❌ 추출 보상 아이템을 찾을 수 없습니다: 지나의 축복';
        const itemName = items[itemId]?.name || '2024올스타즈 생명체 숨결';
        targets.push({ invIndex: selected.index, data, amount, itemId, itemName });
    }
    targets.slice().sort((a, b) => b.invIndex - a.invIndex).forEach(t => user.inventory.pet.splice(t.invIndex, 1));
    const totals = new Map();
    for (const target of targets) totals.set(target.itemId, (totals.get(target.itemId) || 0) + target.amount);
    for (const [itemId, amount] of totals) addInventoryItem(user, itemId, amount);
    const lines = ['✅ 펫 추출 완료 (' + targets.length + '마리)'];
    targets.forEach(t => lines.push('- <' + t.data.rarity + '> ' + t.data.name + ' → ' + t.itemName + ' x' + comma(t.amount)));
    lines.push('', '[ 획득 결과 ]' + Array.from(totals, ([itemId, amount]) => targets.find(t => t.itemId === itemId).itemName + ' x' + comma(amount)).join('\n'));
    return lines.join('\n');
}

function setPetShortcut(user, key, phrase) {
    if (!key) return '❌ /RPGenius 단축키설정 [단축키] [문구]';
    if (!/^[0-9A-Za-zㄱ-ㅎ가-힣]+$/.test(key)) return '❌ 단축키는 공백 없이 한글/영어/숫자로만 입력해주세요.';
    if (!phrase) return '❌ /RPGenius 단축키설정 [단축키] [문구]';
    const equipped = getEquippedPets(user).filter(isPetEffectActive);
    if (equipped.length == 0) return '❌ 단축키를 저장할 수 있는 펫이 없습니다. (단축키 슬롯이 있는 펫을 장착하세요)';
    if (equipped.some(pet => pet.shortcuts && typeof pet.shortcuts[key] != 'undefined')) return '❌ 이미 사용 중인 단축키입니다. (단축키는 변경할 수 없습니다)';
    let target = null;
    for (const pet of equipped) {
        const cap = Number(normalizePetSpecial(getPetData(pet.id)).canShortcut || 0);
        if (cap <= 0) continue;
        if (!pet.shortcuts || typeof pet.shortcuts != 'object') pet.shortcuts = {};
        if (Object.keys(pet.shortcuts).length < cap) { target = pet; break; }
    }
    if (!target) return '❌ 단축키 저장 슬롯이 남아있는 펫이 없습니다.';
    target.shortcuts[key] = phrase;
    const data = getPetData(target.id);
    return '✅ 단축키를 저장했습니다. (변경 불가)\n- ' + key + ' → ' + phrase + '\n- 귀속: <' + (data ? data.rarity : '?') + '> ' + (data ? data.name : '');
}

function formatPetShortcuts(user) {
    const equipped = getEquippedPets(user);
    const lines = ['[ ' + user.name + '님의 단축키 ]'];
    let any = false;
    equipped.forEach(pet => {
        const data = getPetData(pet.id);
        const cap = Number(normalizePetSpecial(data).canShortcut || 0);
        const sc = (pet.shortcuts && typeof pet.shortcuts == 'object') ? pet.shortcuts : {};
        const keys = Object.keys(sc);
        if (cap <= 0 && keys.length == 0) return;
        any = true;
        const expiredMark = isPetEffectActive(pet) ? '' : ' (기한만료·비활성)';
        lines.push('', '〈 <' + (data ? data.rarity : '?') + '> ' + (data ? data.name : '?') + ' 〉 (' + keys.length + '/' + cap + ')' + expiredMark);
        if (keys.length == 0) lines.push('- (등록된 단축키 없음)');
        else keys.forEach(k => lines.push('- ' + k + ' → ' + sc[k]));
    });
    if (!any) {
        lines.push('', '등록된 단축키가 없습니다.');
        lines.push('단축키 슬롯이 있는 펫을 장착한 뒤 /RPGenius 단축키설정 [단축키] [문구]');
    }
    return lines.join('\n');
}

function extendPetExpiry(user, numberArg) {
    const pending = user.pendingAction;
    if (!pending || pending.type != '생명수') return '❌ 진행 중인 생명수 사용이 없습니다.';
    const number = Number(numberArg);
    const all = getAllUserPets(user);
    if (!Number.isInteger(number) || number < 1 || number > all.length) return '❌ 존재하지 않는 펫 번호입니다.\n/RPGenius 선택 [번호]';
    const target = all[number - 1].pet;
    const data = getPetData(target.id);
    if (!data) return '❌ 잘못된 펫 데이터입니다.';
    target.expireAt = Math.max(Number(target.expireAt || 0), Date.now()) + PET_DURATION_MS;
    user.pendingAction = null;
    return '✅ ' + data.name + ' 펫의 기한을 30일 연장했습니다.\n- ' + formatPetExpiry(target);
}

async function voteCandidate(user, candidateArg, countArg) {
    const candidateIdx = parseInt(candidateArg);
    if (![1, 2, 3].includes(candidateIdx)) {
        return '❌ /RPGenius 투표 [1/2/3] (횟수)\n1번 후보: 오치원생\n2번 후보: 루이킴\n3번 후보: 부랑도';
    }

    let count = typeof countArg === 'undefined' ? 1 : parseInt(countArg);
    if (isNaN(count) || count < 1) {
        return '❌ 투표 횟수는 1 이상의 숫자여야 합니다.';
    }

    const candidates = ['오치원생', '루이킴', '부랑도'];
    const candidateName = candidates[candidateIdx - 1];

    const items = getDataCache('Item', []);
    const paperId = items.findIndex(item => item.name == '투표 용지');
    const paperCount = paperId == -1 ? 0 : getInventoryItemCount(user, paperId);
    if (paperCount < 1) {
        return '❌ 투표 용지가 부족합니다.';
    }
    if (paperCount < count) count = paperCount;

    removeInventoryItem(user, paperId, count);

    await loadRpgeniusDataEntry('VoteState');
    let votes = getDataCache('VoteState', {});
    if (!votes || typeof votes !== 'object') votes = {};
    for (const name of candidates) {
        if (typeof votes[name] === 'undefined') votes[name] = 0;
    }

    votes[candidateName] += count;
    await saveRpgeniusDataEntry('VoteState', votes);

    const lines = [];
    lines.push(`🗳️ ${candidateName} 후보를 ${comma(count)}표 투표했습니다.`);
    lines.push('');
    lines.push('[ 투표 현황 ]');
    for (let i = 0; i < candidates.length; i++) {
        const name = candidates[i];
        lines.push(`${i + 1}️⃣ ${name}: ${comma(votes[name] || 0)}표`);
    }
    lines.push('');
    lines.push('[ 투표 보너스 ]');

    // open pack 20
    const packId = 20;
    const packs = getDataCache('Pack', []);
    const pack = packs[packId];
    if (!Array.isArray(pack)) {
        lines.push('- (설정 오류: 투표 보상 팩을 찾을 수 없습니다)');
    } else {
        const summary = {};
        for (let i = 0; i < count; i++) {
            grantPackReward(user, pickPackEntry(pack), summary);
        }
        Object.keys(summary).forEach(key => lines.push(formatRewardSummaryEntry(key, summary[key])));
    }

    return lines.join('\n');
}

function getRecipeEquipmentType(material) {
    if (material.type == '무기') return 'weapon';
    if (material.type == '갑옷') return 'armor';
    if (material.type == '장신구') return 'accessory';
    if (material.type == '아티팩트') return 'artifact';
    if (material.type == '보조' || material.type == '보조무기') return 'support';
    return null;
}

function getRecipeEquipmentId(material) {
    if (material.type == '무기') return material.weapon_id;
    if (material.type == '갑옷') return material.armor_id;
    if (material.type == '장신구') return material.accessory_id;
    if (material.type == '아티팩트') return material.artifact_id;
    if (material.type == '보조' || material.type == '보조무기') return material.support_id;
    return null;
}

function getInventoryEquipmentCount(user, material) {
    const type = getRecipeEquipmentType(material);
    const id = getRecipeEquipmentId(material);
    if (!type || typeof id == 'undefined' || !user.inventory || !Array.isArray(user.inventory.equipment)) return 0;
    return user.inventory.equipment.filter(equip => equip.type == type && Number(equip.id) == Number(id)).length;
}

function removeInventoryEquipment(user, material, count) {
    const type = getRecipeEquipmentType(material);
    const id = getRecipeEquipmentId(material);
    if (!type || typeof id == 'undefined' || !user.inventory || !Array.isArray(user.inventory.equipment)) return false;
    if (getInventoryEquipmentCount(user, material) < count) return false;
    let remain = count;
    for (let i = user.inventory.equipment.length - 1; i >= 0 && remain > 0; i--) {
        const equip = user.inventory.equipment[i];
        if (equip.type == type && Number(equip.id) == Number(id)) {
            user.inventory.equipment.splice(i, 1);
            remain--;
        }
    }
    return remain == 0;
}

function getKoreanDateKey(date) {
    const koreaTime = new Date(date.getTime() + 9 * 60 * 60 * 1000);
    return koreaTime.toISOString().slice(0, 10);
}

function getKoreanWeekKey(date) {
    const kst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
    const tmp = new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate()));
    const day = tmp.getUTCDay() || 7;
    tmp.setUTCDate(tmp.getUTCDate() + 4 - day);
    const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((tmp - yearStart) / 86400000) + 1) / 7);
    return tmp.getUTCFullYear() + '-W' + String(weekNo).padStart(2, '0');
}

function getKoreanMonthKey(date) {
    const kst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
    return kst.toISOString().slice(0, 7);
}

const SHOP_LIMIT_KEYS = ['max', 'daily', 'weekly', 'monthly', 'global'];

function getShopLimits(shopItem) {
    const out = {};
    const src = shopItem && shopItem.limits;
    if (src && typeof src == 'object') {
        SHOP_LIMIT_KEYS.forEach(k => {
            const v = Number(src[k]);
            if (Number.isFinite(v) && v > 0) out[k] = Math.floor(v);
        });
    }
    return out;
}

function normalizeShopPurchaseRecord(rec, now) {
    const dateKey = getKoreanDateKey(now);
    const weekKey = getKoreanWeekKey(now);
    const monthKey = getKoreanMonthKey(now);
    if (!rec || typeof rec != 'object') rec = {};
    if (typeof rec.max != 'number') rec.max = Number(rec.max || 0);
    if (rec.dailyKey != dateKey) { rec.dailyKey = dateKey; rec.daily = 0; }
    if (rec.weeklyKey != weekKey) { rec.weeklyKey = weekKey; rec.weekly = 0; }
    if (rec.monthlyKey != monthKey) { rec.monthlyKey = monthKey; rec.monthly = 0; }
    rec.daily = Number(rec.daily || 0);
    rec.weekly = Number(rec.weekly || 0);
    rec.monthly = Number(rec.monthly || 0);
    return rec;
}

function getUserShopRecord(user, shopId, now, shopItem) {
    const field = user.accountId && shopCatalog.purchaseScope(shopItem, getDataCache('Item', [])) === 'character' ? 'characterShopPurchases' : 'shopPurchases';
    if (!user[field] || typeof user[field] != 'object') user[field] = {};
    const { group, key } = shopCatalog.shopRecordAddress(shopId);
    if (!Object.hasOwn(user[field], group)) user[field][group] = {};
    user[field][group][key] = normalizeShopPurchaseRecord(user[field][group][key], now || new Date());
    return user[field][group][key];
}

function getShopGlobalCount(shopId) {
    const state = getDataCache('ShopState', {}) || {};
    const { group, key } = shopCatalog.shopRecordAddress(shopId);
    const t = Object.hasOwn(state, group) ? state[group] : null;
    if (!t) return 0;
    const r = t[key];
    if (!r) return 0;
    return Number(r.global || 0);
}

async function addShopGlobalCount(shopId, delta) {
    let state = getDataCache('ShopState', {});
    if (!state || typeof state != 'object') state = {};
    const { group, key } = shopCatalog.shopRecordAddress(shopId);
    if (!Object.hasOwn(state, group)) state[group] = {};
    if (!state[group][key] || typeof state[group][key] != 'object') state[group][key] = { global: 0 };
    state[group][key].global = Number(state[group][key].global || 0) + Number(delta || 0);
    await saveRpgeniusDataEntry('ShopState', state);
}

function getShopRemainingLimits(user, shopType, index, shopItem, now) {
    const limits = getShopLimits(shopItem);
    const shopId = shopItem.shopId || shopCatalog.legacyShopItemId(shopType, index);
    const rec = getUserShopRecord(user, shopId, now, shopItem);
    const globalCount = getShopGlobalCount(shopId);
    const out = {};
    if (typeof limits.max == 'number') out.max = Math.max(0, limits.max - rec.max);
    if (typeof limits.daily == 'number') out.daily = Math.max(0, limits.daily - rec.daily);
    if (typeof limits.weekly == 'number') out.weekly = Math.max(0, limits.weekly - rec.weekly);
    if (typeof limits.monthly == 'number') out.monthly = Math.max(0, limits.monthly - rec.monthly);
    if (typeof limits.global == 'number') out.global = Math.max(0, limits.global - globalCount);
    return { limits, rec, globalCount, remaining: out };
}

function formatShopLimitSuffix(user, shopType, index, shopItem) {
    const { limits, rec, globalCount } = getShopRemainingLimits(user, shopType, index, shopItem, new Date());
    const parts = [];
    if (typeof limits.max == 'number') parts.push('전체 ' + comma(rec.max) + '/' + comma(limits.max));
    if (typeof limits.daily == 'number') parts.push('일일 ' + comma(rec.daily) + '/' + comma(limits.daily));
    if (typeof limits.weekly == 'number') parts.push('주간 ' + comma(rec.weekly) + '/' + comma(limits.weekly));
    if (typeof limits.monthly == 'number') parts.push('월간 ' + comma(rec.monthly) + '/' + comma(limits.monthly));
    if (typeof limits.global == 'number') parts.push('선착순 ' + comma(globalCount) + '/' + comma(limits.global));
    if (parts.length == 0) return '';
    return '\n│ 구매 제한\n├ ' + parts.join('\n├ ');
}

function grantAttendanceBlessingItem(user, name, count, lines) {
    const itemId = getItemIdByName(name);
    if (itemId < 0) {
        console.error('[blessing] 출석 보상 아이템을 찾을 수 없습니다: ' + name);
        return;
    }
    lines.push(...formatItemReward(grantItemReward(user, itemId, count)));
}

function checkAttendance(user) {
    const now = Date.now();
    const today = getKoreanDateKey(new Date(now));
    if (user.lastAttendanceDate == today) return '❌ 오늘은 이미 출석체크를 완료했습니다.';
    user.lastAttendanceDate = today;
    addInventoryItem(user, ATTENDANCE_STAMP_ITEM_ID, 1);
    const items = getDataCache('Item', []);
    const stamp = items[ATTENDANCE_STAMP_ITEM_ID];
    const lines = ['✅ 출석체크 완료!', '', '[ 획득 물품 ]', '- ' + (stamp ? stamp.name : '출석 도장') + ' x1'];
    if (isBlessingActive(user, 'yusaeng', now)) {
        lines.push('', '《 유생의 축복 》');
        grantAttendanceBlessingItem(user, '헬 초대장', 30, lines);
        grantAttendanceBlessingItem(user, '쥬얼', 5, lines);
        user.garnet = Number(user.garnet || 0) + 50;
        lines.push('- 가넷 x50');
    }
    if (isBlessingActive(user, 'divine', now)) {
        lines.push('', '《 신성한 유생의 축복 》');
        grantAttendanceBlessingItem(user, '지니어스의 열쇠', 3, lines);
        grantAttendanceBlessingItem(user, '헬 초대장', 30, lines);
        grantAttendanceBlessingItem(user, '화이트 쥬얼', 5, lines);
        user.garnet = Number(user.garnet || 0) + 50;
        lines.push('- 가넷 x50');
        grantAttendanceBlessingItem(user, '상급 강화석', 10, lines);
    }
    return lines.join('\n');
}

function getRecipeByName(name) {
    const recipes = getDataCache('Recipe', []);
    return recipes.find(recipe => recipe.name == name);
}

function getRecipeEntryCount(entry) {
    if (typeof entry.count == 'object') return Number(entry.count.min || 0);
    return Number(entry.count || 1);
}

function getCraftMaterialStatus(user, material) {
    const need = getRecipeEntryCount(material);
    if (material.type == '아이템') {
        const have = getInventoryItemCount(user, material.item_id);
        return { have, need, ok: have >= need };
    }
    if (material.type == '골드') {
        const have = Number(user.gold || 0);
        return { have, need, ok: have >= need };
    }
    if (material.type == '가넷') {
        const have = Number(user.garnet || 0);
        return { have, need, ok: have >= need };
    }
    if (['무기', '갑옷', '장신구', '보조', '보조무기', '아티팩트'].includes(material.type)) {
        const have = getInventoryEquipmentCount(user, material);
        return { have, need, ok: have >= need };
    }
    if (material.type == '펫') {
        const have = getInventoryPetCount(user, material.pet_id);
        return { have, need, ok: have >= need };
    }
    return { have: 0, need, ok: false };
}

function consumeCraftMaterial(user, material) {
    const count = getRecipeEntryCount(material);
    if (material.type == '아이템') return removeInventoryItem(user, material.item_id, count);
    if (material.type == '골드') {
        if (Number(user.gold || 0) < count) return false;
        user.gold = Number(user.gold || 0) - count;
        return true;
    }
    if (material.type == '가넷') {
        if (Number(user.garnet || 0) < count) return false;
        user.garnet = Number(user.garnet || 0) - count;
        return true;
    }
    if (['무기', '갑옷', '장신구', '보조', '보조무기', '아티팩트'].includes(material.type)) return removeInventoryEquipment(user, material, count);
    if (material.type == '펫') return removeInventoryPet(user, material.pet_id, count);
    return false;
}

function canConsumeCraftMaterials(user, materials) {
    const clone = JSON.parse(JSON.stringify({
        gold: Number(user.gold || 0),
        garnet: Number(user.garnet || 0),
        inventory: user.inventory || {}
    }));
    return (materials || []).every(material => consumeCraftMaterial(clone, material));
}

function formatCraftMaterial(material, need) {
    const text = formatPackEntry(material);
    if (['무기', '갑옷', '장신구', '보조', '보조무기', '아티팩트', '펫'].includes(material.type)) return text + ' x' + comma(need);
    return text.replace(/x[\d,]+(?:~[\d,]+)?$/, 'x' + comma(need));
}

function grantCraftEntry(user, entry) {
    const count = getRecipeEntryCount(entry);
    if (entry.type == '아이템') {
        grantItemReward(user, entry.item_id, count);
        return;
    }
    if (entry.type == '아티팩트') {
        for (let i = 0; i < count; i++) addEquipmentInventory(user, 'artifact', entry.artifact_id);
        return;
    }
    if (entry.type == '무기') {
        for (let i = 0; i < count; i++) addEquipmentInventory(user, 'weapon', entry.weapon_id);
        return;
    }
    if (entry.type == '갑옷') {
        for (let i = 0; i < count; i++) addEquipmentInventory(user, 'armor', entry.armor_id);
        return;
    }
    if (entry.type == '장신구') {
        for (let i = 0; i < count; i++) addEquipmentInventory(user, 'accessory', entry.accessory_id);
        return;
    }
    if (entry.type == '보조') {
        for (let i = 0; i < count; i++) addEquipmentInventory(user, 'support', entry.support_id);
        return;
    }
    if (entry.type == '펫') {
        for (let i = 0; i < count; i++) addPetInventory(user, entry.pet_id);
    }
}

function formatCraftedEntryWithTotal(entry, total) {
    const text = formatPackEntry(entry);
    if (['무기', '갑옷', '장신구', '보조', '캐릭터카드', '펫'].includes(entry.type)) {
        if (Number(total) <= 1) return text;
        return text + ' x' + comma(total);
    }
    if (/x[\d,]+(?:~[\d,]+)?$/.test(text)) return text.replace(/x[\d,]+(?:~[\d,]+)?$/, 'x' + comma(total));
    return text + ' x' + comma(total);
}

function formatCraftPreview(user, name, times) {
    const recipe = getRecipeByName(name);
    if (!recipe) return '❌ 존재하지 않는 제작 레시피입니다.';
    const count = Math.max(1, Math.floor(Number(times) || 1));
    const header = '⚒️ ' + recipe.name + ' 제작' + (count > 1 ? ' x' + comma(count) : '');
    const lines = [header, '', '- 필요한 재료:'];
    (recipe.materials || []).forEach(material => {
        const status = getCraftMaterialStatus(user, material);
        const totalNeed = status.need * count;
        const ok = status.have >= totalNeed;
        lines.push((ok ? '✅ ' : '❌ ') + formatCraftMaterial(material, totalNeed) + ' (' + comma(status.have) + '/' + comma(totalNeed) + ')');
    });
    lines.push('', '- 제작 시 획득 물품:');
    (recipe.crafted || []).forEach(entry => {
        const total = getRecipeEntryCount(entry) * count;
        lines.push(' ㄴ ' + formatCraftedEntryWithTotal(entry, total));
    });
    if (!canConsumeCraftMaterialsTimes(user, recipe.materials || [], count)) {
        user.pendingAction = null;
        lines.push('', '❌ 재료가 부족합니다.');
    } else {
        user.pendingAction = { type: '제작', name: recipe.name, times: count };
        lines.push('', '제작하시겠습니까?', '/RPGenius 제작');
    }
    return lines.join('\n');
}

function canConsumeCraftMaterialsTimes(user, materials, times) {
    const clone = JSON.parse(JSON.stringify({
        gold: Number(user.gold || 0),
        garnet: Number(user.garnet || 0),
        inventory: user.inventory || {}
    }));
    for (let i = 0; i < times; i++) {
        if (!(materials || []).every(material => consumeCraftMaterial(clone, material))) return false;
    }
    return true;
}

function getCraftMaterialKey(material) {
    if (material.type == '아이템') return 'item:' + Number(material.item_id);
    if (material.type == '골드' || material.type == '가넷') return material.type;
    if (['무기', '갑옷', '장신구', '보조', '보조무기', '아티팩트'].includes(material.type)) {
        return 'equipment:' + getRecipeEquipmentType(material) + ':' + Number(getRecipeEquipmentId(material));
    }
    if (material.type == '펫') return 'pet:' + Number(material.pet_id);
    return null;
}

function getMaxCraftableCount(user, materials) {
    const totals = new Map();
    for (const material of (materials || [])) {
        const key = getCraftMaterialKey(material);
        const status = getCraftMaterialStatus(user, material);
        if (!key || status.need <= 0) return 0;
        const current = totals.get(key) || { have: status.have, need: 0 };
        current.need += status.need;
        totals.set(key, current);
    }
    if (!totals.size) return 0;
    return Math.max(0, Math.min(...Array.from(totals.values(), entry => Math.floor(entry.have / entry.need))));
}

function getCraftRecipeStatus(user, name, times) {
    const recipe = getRecipeByName(name);
    if (!recipe) return null;
    const count = Math.max(1, Math.floor(Number(times) || 1));
    const maxCraftable = getMaxCraftableCount(user, recipe.materials || []);
    return {
        name: recipe.name,
        times: count,
        craftable: maxCraftable >= count,
        maxCraftable,
        materials: (recipe.materials || []).map(material => {
            const status = getCraftMaterialStatus(user, material);
            const need = status.need * count;
            return Object.assign({}, material, { have: status.have, need, ok: status.have >= need });
        }),
        crafted: (recipe.crafted || []).map(entry => Object.assign({}, entry))
    };
}

function craftRecipeByName(user, name, times) {
    const recipe = getRecipeByName(name);
    if (!recipe) return '❌ 존재하지 않는 제작 레시피입니다.';
    const count = Math.max(1, Math.floor(Number(times) || 1));
    if (!canConsumeCraftMaterialsTimes(user, recipe.materials || [], count)) return '❌ 재료가 부족합니다.';
    for (let i = 0; i < count; i++) {
        if (!(recipe.materials || []).every(material => consumeCraftMaterial(user, material))) return '❌ 재료 차감 중 오류가 발생했습니다.';
        (recipe.crafted || []).forEach(entry => grantCraftEntry(user, entry));
    }
    recordQuestEvent(user, 'craft', { count: count, recipe: recipe.name });
    const header = '✅ \'' + recipe.name + '\' 제작에 성공했습니다.' + (count > 1 ? ' (x' + comma(count) + ')' : '');
    const lines = [header, '', '[ 획득 물품 ]'];
    (recipe.crafted || []).forEach(entry => {
        const total = getRecipeEntryCount(entry) * count;
        lines.push('- ' + formatCraftedEntryWithTotal(entry, total));
    });
    return lines.join('\n');
}

function runCraft(user) {
    const pending = user.pendingAction;
    if (!pending || pending.type != '제작') return '❌ 진행 중인 제작이 없습니다.';
    const name = pending.name;
    const times = Math.max(1, Math.floor(Number(pending.times) || 1));
    user.pendingAction = null;
    return craftRecipeByName(user, name, times);
}

function parseItemSaleArgs(args) {
    if (!Array.isArray(args) || args.length == 0) return { error: '❌ /RPGenius 아이템판매 [아이템명] <갯수>' };
    const last = args[args.length - 1];
    const hasCount = args.length > 1 && /^\d+$/.test(last);
    const count = hasCount ? Number(last) : 1;
    const name = (hasCount ? args.slice(0, -1) : args).join(' ').trim();
    if (!name) return { error: '❌ 아이템명이 비어 있습니다.' };
    if (!Number.isInteger(count) || count < 1) return { error: '❌ 갯수는 1 이상의 정수여야 합니다.' };
    return { name, count };
}

function sellItemByName(user, args) {
    const parsed = parseItemSaleArgs(args);
    if (parsed.error) return parsed.error;
    const items = getDataCache('Item', []);
    const itemId = items.findIndex(item => item.name == parsed.name);
    if (itemId == -1) return '❌ 존재하지 않는 아이템입니다.';
    const item = items[itemId];
    if (!item || typeof item.sellPrice == 'undefined') return '❌ 판매할 수 없는 아이템입니다.';
    const unitPrice = Number(item.sellPrice || 0);
    if (unitPrice <= 0) return '❌ 판매할 수 없는 아이템입니다.';
    if (getInventoryItemCount(user, itemId) < parsed.count) return '❌ 보유한 아이템이 부족합니다.';
    if (!removeInventoryItem(user, itemId, parsed.count)) return '❌ 아이템 판매에 실패했습니다.';
    cleanupInventoryItems(user);
    const total = unitPrice * parsed.count;
    user.gold = Number(user.gold || 0) + total;
    return '✅ ' + item.name + ' x' + comma(parsed.count) + '을(를) 판매했습니다.\n- 🪙 +' + comma(total);
}

function consumeFragment(user) {
    if (!user.pendingFragment) return '❌ 사용 가능한 편린이 없습니다.';
    const tier = String(user.pendingFragment);
    const cfg = FRAGMENT_TIERS[tier];
    if (!cfg) { user.pendingFragment = null; return '❌ 알 수 없는 편린입니다. 데이터를 초기화했습니다.'; }
    if (!user.fragmentCounts || typeof user.fragmentCounts != 'object') user.fragmentCounts = {};
    if (!Array.isArray(user.fragmentCounts[tier])) user.fragmentCounts[tier] = [];
    const counts = user.fragmentCounts[tier];
    while (counts.length < cfg.rewards.length) counts.push(0);
    const computeEffective = () => cfg.rewards.map((r, i) => Math.max(0, Number(r.weight || 0) - Number(counts[i] || 0)));
    let effective = computeEffective();
    let totalWeight = effective.reduce((a, b) => a + b, 0);
    if (totalWeight <= 0) {
        for (let i = 0; i < counts.length; i++) counts[i] = 0;
        effective = computeEffective();
        totalWeight = effective.reduce((a, b) => a + b, 0);
    }
    if (totalWeight <= 0) { user.pendingFragment = null; return '❌ 편린 보상 데이터가 잘못되었습니다.'; }
    let roll = Math.random() * totalWeight;
    let chosenIdx = effective.length - 1;
    for (let i = 0; i < effective.length; i++) {
        roll -= effective[i];
        if (roll < 0) { chosenIdx = i; break; }
    }
    const chosen = cfg.rewards[chosenIdx];
    const lines = ['✨ ' + cfg.name + '을(를) 사용했습니다.', '', '[ 획득 보상 ]'];
    if (chosen.type == 'gold') {
        const amount = Number(chosen.amount || 0);
        user.gold = Number(user.gold || 0) + amount;
        lines.push('- 🪙 +' + comma(amount));
    } else if (chosen.type === 'card') {
        const card = buildCharacterCardReward(chosen);
        const summary = {};
        grantCharacterCardReward(user, card, summary);
        lines.push(...Object.entries(summary).map(([key, entry]) => formatRewardSummaryEntry(key, entry)));
    } else if (chosen.type == 'item') {
        const items = getDataCache('Item', []);
        const itemId = items.findIndex(it => it?.name == chosen.name);
        if (itemId == -1) {
            return '❌ 보상 아이템 \'' + chosen.name + '\'을(를) 찾을 수 없습니다.';
        }
        const count = Number(chosen.count || 1);
        lines.push(...formatItemReward(grantItemReward(user, itemId, count)));
    } else {
        user.pendingFragment = null;
        return '❌ 알 수 없는 보상 형식입니다.';
    }
    counts[chosenIdx] = Number(counts[chosenIdx] || 0) + 1;
    if (totalWeight === 1) counts.fill(0);
    user.pendingFragment = null;
    return lines.join('\n');
}

function getPendingFragmentInfo(user) {
    if (!user || !user.pendingFragment) return null;
    const tier = String(user.pendingFragment);
    const cfg = FRAGMENT_TIERS[tier];
    return { tier, name: cfg ? cfg.name : '편린' };
}

function getPendingFragmentBlockMessage(user) {
    const pending = getPendingFragmentInfo(user);
    return pending ? '❌ ' + pending.name + '을(를) 먼저 사용해야 합니다.\n/RPGenius 편린' : null;
}

function findItemByName(name) {
    const items = getDataCache('Item', []);
    const index = items.findIndex(item => item.name == name);
    if (index == -1) return null;
    return { index, item: items[index] };
}

const fishingTimers = {};
const fishingChannels = {};
const DEFAULT_BAIT_NAME = '일반 떡밥';

function getBaitData() {
    const cached = getDataCache('Bait', null);
    if (Array.isArray(cached)) return cached;
    return readJson(BAIT_PATH, []);
}

function getBaitDefinition(name) {
    const list = getBaitData();
    if (!Array.isArray(list)) return null;
    return list.find(b => b && b.name == name) || null;
}

function getCurrentBaitName(user) {
    const name = user && user.bait ? String(user.bait) : '';
    if (name && getBaitDefinition(name)) return name;
    return DEFAULT_BAIT_NAME;
}

function getCurrentBaitItemId(user) {
    const items = getDataCache('Item', []);
    const name = getCurrentBaitName(user);
    const id = items.findIndex(item => item && item.name == name);
    if (id != -1) return id;
    return items.findIndex(item => item && item.name == DEFAULT_BAIT_NAME);
}

function pickBaitReward(user) {
    const def = getBaitDefinition(getCurrentBaitName(user)) || getBaitDefinition(DEFAULT_BAIT_NAME);
    const rewards = (def && Array.isArray(def.rewards)) ? def.rewards : [];
    const total = rewards.reduce((s, r) => s + Number(r.rate || 0), 0);
    if (total <= 0) return null;
    const roll = Math.random() * total;
    let acc = 0;
    for (const r of rewards) {
        acc += Number(r.rate || 0);
        if (roll < acc) return r.card ? buildCharacterCardReward({ ...r.card, card_type: r.card.type }) : Number(r.id);
    }
    return rewards[0].card ? buildCharacterCardReward({ ...rewards[0].card, card_type: rewards[0].card.type }) : Number(rewards[0].id);
}

function normalizeFishingData(user) {
    if (!Array.isArray(user.fishingCards)) user.fishingCards = [];
    if (!user.fishingNet || typeof user.fishingNet != 'object') user.fishingNet = {};
    Object.keys(user.fishingNet).forEach(itemId => {
        user.fishingNet[itemId] = Number(user.fishingNet[itemId] || 0);
        if (user.fishingNet[itemId] <= 0) delete user.fishingNet[itemId];
    });
    if (!user.fishingNetLimit) user.fishingNetLimit = 200;
    if (typeof user.fishing == 'undefined') user.fishing = false;
    if (!user.bait || !getBaitDefinition(String(user.bait))) user.bait = DEFAULT_BAIT_NAME;
}

function getFishingNetCount(user) {
    normalizeFishingData(user);
    return user.fishingCards.length + Object.keys(user.fishingNet).reduce((sum, itemId) => sum + Number(user.fishingNet[itemId] || 0), 0);
}

function addFishingNetItem(user, itemId, count) {
    normalizeFishingData(user);
    user.fishingNet[itemId] = Number(user.fishingNet[itemId] || 0) + Number(count || 0);
}

function addFishingReward(user, reward) {
    if (reward == null) return;
    normalizeFishingData(user);
    if (typeof reward === 'object') {
        if (getRemainingCardInventorySpace(user) > 0) user.inventory.card.push(reward);
        else user.fishingCards.push(reward);
    } else if (isCardPackItem(reward)) grantItemReward(user, reward, 1);
    else addFishingNetItem(user, reward, 1);
}

function formatFishingNet(user) {
    normalizeFishingData(user);
    const items = getDataCache('Item', []);
    const current = getFishingNetCount(user);
    const lines = ['🪣 ' + user.name + '님의 살림망 (' + comma(current) + '/' + comma(getEffectiveFishingNetLimit(user)) + ')'];
    Object.keys(user.fishingNet).forEach(itemId => {
        const data = items[itemId];
        const count = Number(user.fishingNet[itemId] || 0);
        if (data && count > 0) lines.push('- ' + data.name + ' x' + comma(count));
    });
    user.fishingCards.forEach(card => lines.push('- ' + formatUserCard(card)));
    if (lines.length == 1) lines.push('- 비어있음');
    return lines.join('\n');
}

function clearFishingTimer(name) {
    if (fishingTimers[name]) {
        clearTimeout(fishingTimers[name]);
        delete fishingTimers[name];
    }
}

async function stopFishingByName(name, message) {
    clearFishingTimer(name);
    const user = await getRPGUserByName(name);
    if (!user) return;
    normalizeFishingData(user);
    user.fishing = false;
    await user.save();
    const channel = fishingChannels[name];
    delete fishingChannels[name];
    if (channel && message) channel.sendChat(message(user));
}

function scheduleFishing(user, channel) {
    clearFishingTimer(user.name);
    if (channel) fishingChannels[user.name] = channel;
    fishingTimers[user.name] = setTimeout(() => enqueueFieldAction(user, async () => {
        const latest = await getRPGUserByName(user.name);
        if (!latest) {
            clearFishingTimer(user.name);
            delete fishingChannels[user.name];
            return;
        }
        normalizeFishingData(latest);
        if (!latest.fishing) {
            clearFishingTimer(latest.name);
            delete fishingChannels[latest.name];
            return;
        }
        if (getFishingNetCount(latest) >= getEffectiveFishingNetLimit(latest)) {
            await stopFishingByName(latest.name, stoppedUser => '🪣 ' + stoppedUser.name + '님의 살림망이 가득 찼습니다!\n- 현재 살림망: ' + comma(getFishingNetCount(stoppedUser)) + '/' + comma(getEffectiveFishingNetLimit(stoppedUser)));
            return;
        }
        const baitId = getCurrentBaitItemId(latest);
        if (baitId == -1 || getInventoryItemCount(latest, baitId) < 1) {
            await stopFishingByName(latest.name, stoppedUser => '🪱 ' + stoppedUser.name + '님의 ' + getCurrentBaitName(stoppedUser) + '이(가) 모두 소모되었습니다!\n- 현재 살림망: ' + comma(getFishingNetCount(stoppedUser)) + '/' + comma(getEffectiveFishingNetLimit(stoppedUser)));
            return;
        }
        removeInventoryItem(latest, baitId, 1);
        addFishingReward(latest, pickBaitReward(latest));
        await latest.save({ defer: true });
        if (getFishingNetCount(latest) >= getEffectiveFishingNetLimit(latest)) {
            await stopFishingByName(latest.name, stoppedUser => '🪣 ' + stoppedUser.name + '님의 살림망이 가득 찼습니다!\n- 현재 살림망: ' + comma(getFishingNetCount(stoppedUser)) + '/' + comma(getEffectiveFishingNetLimit(stoppedUser)));
            return;
        }
        const remainBaitId = getCurrentBaitItemId(latest);
        if (remainBaitId == -1 || getInventoryItemCount(latest, remainBaitId) < 1) {
            await stopFishingByName(latest.name, stoppedUser => '🪱 ' + stoppedUser.name + '님의 ' + getCurrentBaitName(stoppedUser) + '이(가) 모두 소모되었습니다!\n- 현재 살림망: ' + comma(getFishingNetCount(stoppedUser)) + '/' + comma(getEffectiveFishingNetLimit(stoppedUser)));
            return;
        }
        scheduleFishing(latest, channel);
    }).catch(e => console.error('[fishing tick]', e.message)), getFishingInterval(user));
}

function getFishingInterval(user) {
    const speed = Math.min(0.9, Math.max(0, getActivePetSpecials(user).fishingSpeed));
    return Math.round(randomInt(30000, 60000) * (1 - speed));
}

async function toggleFishing(user, channel) {
    normalizeFishingData(user);
    if (user.fishing) {
        clearFishingTimer(user.name);
        delete fishingChannels[user.name];
        user.fishing = false;
        await user.save();
        return '✅ 낚시를 중단합니다.\n- 현재 살림망: ' + comma(getFishingNetCount(user)) + '/' + comma(getEffectiveFishingNetLimit(user));
    }
    if (getFishingNetCount(user) >= getEffectiveFishingNetLimit(user)) return '❌ 살림망이 가득 찼습니다.\n/RPGenius 살림망비우기';
    const baitId = getCurrentBaitItemId(user);
    if (baitId == -1 || getInventoryItemCount(user, baitId) < 1) return '❌ ' + getCurrentBaitName(user) + '이(가) 없습니다.';
    user.fishing = true;
    if (channel && channel.channelId) user.fishingChannelId = String(channel.channelId);
    await user.save();
    scheduleFishing(user, channel);
    return '🎣 낚시를 시작합니다..\n- 현재 살림망: ' + comma(getFishingNetCount(user)) + '/' + comma(getEffectiveFishingNetLimit(user));
}

async function resumeAllFishing(getChannelById) {
    try {
        const users = await getAllRPGUsers();
        let resumed = 0;
        for (const user of users) {
            if (!user || !user.fishing) continue;
            const channelId = user.fishingChannelId ? String(user.fishingChannelId) : null;
            const channel = channelId && typeof getChannelById == 'function' ? getChannelById(channelId) : null;
            scheduleFishing(user, channel);
            resumed++;
        }
        if (resumed > 0) console.log('[rpgenius] Resumed fishing for ' + resumed + ' user(s).');
    } catch (e) {
        console.error('[rpgenius] resumeAllFishing error:', e);
    }
}

async function stopFishingForCommand(user) {
    normalizeFishingData(user);
    if (!user.fishing) return false;
    clearFishingTimer(user.name);
    delete fishingChannels[user.name];
    user.fishing = false;
    await user.save();
    return true;
}

async function clearFishingNet(user) {
    normalizeFishingData(user);
    const lines = ['✅ ' + user.name + '님이 살림망을 비웠습니다.', '[ 획득 결과 ]'];
    let hasItem = false;
    Object.keys(user.fishingNet).forEach(itemId => {
        const count = Number(user.fishingNet[itemId] || 0);
        if (count <= 0) return;
        lines.push(...formatItemReward(grantItemReward(user, Number(itemId), count)));
        hasItem = true;
    });
    const caughtCards = user.fishingCards.splice(0, getRemainingCardInventorySpace(user));
    caughtCards.forEach(card => { user.inventory.card.push(card); lines.push('- ' + formatUserCard(card)); });
    if (!hasItem && !caughtCards.length) lines.push('- 없음');
    if (user.fishingCards.length) lines.push('- 카드 인벤토리 공간 부족: 카드 ' + user.fishingCards.length + '장은 살림망에 남아 있습니다.');
    user.fishingNet = {};
    user.fishing = false;
    clearFishingTimer(user.name);
    delete fishingChannels[user.name];
    await user.save();
    return lines.join('\n');
}

async function handleAdminCommand(command, adminUser) {
    const adminCommands = ['골드지급', '골드차감', '가넷지급', '가넷차감', '포인트지급', '포인트차감', '아이템지급', '아이템제거'];
    if (!adminCommands.includes(command.args[0])) return null;
    if (!adminUser.isAdmin) return '❌ 관리자 전용 명령어입니다.';

    const targetName = command.args[1];
    if (!targetName) return '❌ 대상 닉네임을 입력해주세요.';
    const targetUser = await getRPGUserByName(targetName);
    if (!targetUser) return '❌ 존재하지 않는 사용자입니다.';

    if (['골드지급', '골드차감', '가넷지급', '가넷차감', '포인트지급', '포인트차감'].includes(command.args[0])) {
        const amount = Number(command.args[2]);
        if (!Number.isInteger(amount) || amount < 1) return '❌ 금액은 1 이상의 정수여야 합니다.';
        const field = command.args[0].startsWith('골드') ? 'gold' : command.args[0].startsWith('가넷') ? 'garnet' : 'point';
        const sign = command.args[0].endsWith('지급') ? 1 : -1;
        targetUser[field] = Math.max(0, Number(targetUser[field] || 0) + amount * sign);
        if (field == 'point') {
            targetUser.total_point += amount * sign;
            if (sign < 0) pointUsage.record(targetUser, { amount: Number(JSON.parse(targetUser.__loaded.point || '0')) - targetUser.point, kind: 'adjustment', category: 'admin', action: 'deduct', productName: '관리자 포인트 회수', details: { admin: adminUser.name, requestedAmount: amount } });
        }
        await targetUser.save();
        const goodsName = field == 'gold' ? '골드' : field == 'garnet' ? '가넷' : '포인트';
        return `✅ ${targetUser.name}님${sign > 0 ? `에게 ${comma(amount)} ${goodsName}${goodsName == "가넷" ? "을" : "를"} 지급했습니다.` : `의 ${goodsName}${goodsName == "가넷" ? "을" : "를"} ${comma(amount)} 차감했습니다.`}`;
    }

    const restText = command.raw.substr(command.prefixLength + 1 + command.args[0].length + 1 + targetName.length + 1).trim();
    if (!restText) return '❌ /RPGenius ' + command.args[0] + ' [닉네임] [아이템] [갯수]';
    const restArgs = restText.split(' ');
    const countArg = restArgs.pop();
    const count = Number(countArg);
    if (!Number.isInteger(count) || count < 1 || restArgs.length == 0) return '❌ /RPGenius ' + command.args[0] + ' [닉네임] [아이템] [갯수]';
    const itemName = restArgs.join(' ');
    const items = getDataCache('Item', []);
    const itemId = items.findIndex(item => item.name == itemName);
    if (itemId == -1) return '❌ 존재하지 않는 아이템입니다.';

    if (command.args[0] == '아이템지급') {
        grantItemReward(targetUser, itemId, count);
    } else {
        if (getInventoryItemCount(targetUser, itemId) < count) return '❌ 대상 사용자의 아이템 수량이 부족합니다.';
        removeInventoryItem(targetUser, itemId, count);
    }
    cleanupInventoryItems(targetUser);
    await targetUser.save();
    return '✅ ' + targetUser.name + '님에게' + (command.args[0] == '아이템지급' ? '' : '서') + ' 아이템을 ' + (command.args[0] == '아이템지급' ? '지급' : '제거') + '했습니다.\n- ' + itemName + ' x' + comma(count);
}

function rollSupportEquipmentStats(data) {
    const rolled = { stat: {}, plusStat: {} };
    const collect = (src, target) => {
        Object.keys(src || {}).forEach(k => { if (!(k in target)) target[k] = Math.round(Math.random() * 10000) / 10000; });
    };
    collect(data && data.statRange, rolled.stat);
    collect(data && data.plusStatRange, rolled.plusStat);
    (data && Array.isArray(data.upgrade) ? data.upgrade : []).forEach(u => {
        collect(u && u.statRange, rolled.stat);
        collect(u && u.plusStatRange, rolled.plusStat);
    });
    return rolled;
}

function addEquipmentInventory(user, type, id) {
    if (!user.inventory) user.inventory = { card: [], item: [] };
    if (!user.inventory.equipment) user.inventory.equipment = [];
    const equipmentData = getEquipmentData(type, id);
    const entry = type === 'artifact' ? artifacts.create(equipmentData.rarity, id, readJson(CHARACTER_CARDS_PATH, [])) : { type: type, id: id, level: 0 };
    if (equipmentData && equipmentData.rarity == '초월') entry.transcendStage = 1;
    if (type == 'support') {
        const data = equipmentData;
        if (data) entry.rolled = rollSupportEquipmentStats(data);
    }
    user.inventory.equipment.push(entry);
    return entry;
}

function grantArtifact(user, rarity) {
    const list = getDataCache('Equipment', {}).artifact || [];
    const id = list.findIndex(data => data && data.rarity === rarity && data.artifact);
    if (id < 0) throw new Error(rarity + ' 아티팩트 운영 정의가 없습니다.');
    addEquipmentInventory(user, 'artifact', id);
    return user.inventory.equipment[user.inventory.equipment.length - 1];
}

function getArtifactView(user, equip) {
    const data = equip && getEquipmentData('artifact', equip.id);
    return data && equip.artifact ? artifacts.view(equip, data.rarity, { ...user, card_slot: getCharacterSlotCards(user) }, calculateUserStats(user), getEquipmentData, readJson(CHARACTER_CARDS_PATH, [])) : null;
}

// 신규 재화·최초 지급 처리는 변경한 필드와 원래 값이 함께 맞을 때만 저장한다.
async function commitProtectedUserChange(user, keys) {
    if (user.accountId) {
        try {
            return await getCharacterStore().commit([user], { keys });
        } catch (error) {
            for (const key of keys) {
                if (user.__loaded[key] === undefined) delete user[key];
                else user[key] = JSON.parse(user.__loaded[key]);
            }
            if (keys.includes('point')) pointUsage.clear(user);
            throw error;
        }
    }
    const flushed = await measureWork('protected_flush', () => flushCachedUser(user.id));
    if (!flushed.success) throw flushed.result[0];
    const usageEvents = keys.includes('point') ? pointUsage.pending(user, JSON.parse(user.__loaded?.point || '0')) : [];
    if (usageEvents.length) await waitFor('usage_wait', userCacheById.get(user.id)?.usageDelivery);
    const cacheEntry = userCacheById.get(user.id);
    if (usageEvents.length) {
        user[pointUsage.OUTBOX] = pointUsage.append(cacheEntry?.raw[pointUsage.OUTBOX], usageEvents);
        user.__loaded[pointUsage.OUTBOX] = cacheEntry?.dbSnap[pointUsage.OUTBOX];
        keys = [...keys, pointUsage.OUTBOX];
    }
    const names = {}, values = {}, conditions = [], sets = [], changes = {};
    keys.forEach((key, i) => {
        const previous = user.__loaded && user.__loaded[key];
        const next = JSON.stringify(user[key]);
        if (previous === next) return;
        names['#k' + i] = key;
        values[':v' + i] = cloneUserRaw(user[key]); changes[key] = cloneUserRaw(user[key]);
        sets.push('#k' + i + ' = :v' + i);
        if (previous === undefined) conditions.push('attribute_not_exists(#k' + i + ')');
        else { conditions.push('#k' + i + ' = :p' + i); values[':p' + i] = JSON.parse(previous); }
    });
    if (!sets.length) return true;
    try {
        await docClient.send(new UpdateCommand({ TableName: TABLE_NAME, Key: { id: user.id }, UpdateExpression: 'SET ' + sets.join(', '),
            ConditionExpression: 'attribute_exists(id) AND ' + conditions.join(' AND '), ExpressionAttributeNames: names, ExpressionAttributeValues: values }));
        applyDirectDbWriteToCache(user.id, changes);
        for (const key of Object.keys(changes)) user.__loaded[key] = JSON.stringify(changes[key]);
        pointUsage.clear(user);
        delete user[pointUsage.OUTBOX];
        schedulePointUsageDelivery(userCacheById.get(user.id));
        return true;
    } catch (error) {
        // A timeout may lose only the response. Verify the committed fields before rolling back the instance.
        if (usageEvents.length) {
            const latest = await docClient.send(new GetCommand({ TableName: TABLE_NAME, Key: { id: user.id }, ConsistentRead: true })).catch(() => ({}));
            if (latest.Item && Object.entries(changes).every(([key, value]) => isDeepStrictEqual(latest.Item[key], value))) {
                const fresh = putUserCacheEntry(latest.Item);
                for (const key of Object.keys(changes)) user.__loaded[key] = JSON.stringify(changes[key]);
                pointUsage.clear(user); delete user[pointUsage.OUTBOX]; schedulePointUsageDelivery(fresh);
                return true;
            }
        }
        for (const key of Object.keys(changes)) {
            if (user.__loaded[key] === undefined) delete user[key]; else user[key] = JSON.parse(user.__loaded[key]);
        }
        if (error.name === 'ConditionalCheckFailedException') {
            const latest = await docClient.send(new GetCommand({ TableName: TABLE_NAME, Key: { id: user.id }, ConsistentRead: true }));
            if (latest.Item) putUserCacheEntry(latest.Item);
        }
        pointUsage.clear(user);
        delete user[pointUsage.OUTBOX];
        throw error;
    }
}

const artifactRerollQueue = new Map();
async function rerollArtifactForUser(name, uid, locks) {
    const previous = artifactRerollQueue.get(name) || Promise.resolve();
    const work = previous.catch(() => {}).then(async () => {
        const user = await getRPGUserByName(name);
        if (!user) return { error: '유저를 찾을 수 없습니다.' };
        if (user.field || require('./partyquest').getRoomOf(name)?.state === 'inProgress') return { error: '전투 중에는 재설정할 수 없습니다.' };
        if (user.pendingAction?.type === '아티팩트옵션변경') return { error: '진행 중인 아티팩트 옵션 변경을 먼저 완료하거나 취소해주세요.' };
        const target = getAllUserEquipments(user).find(entry => entry.equip.type === 'artifact' && entry.equip.uid === uid);
        if (!target) return { error: '소유한 아티팩트를 찾을 수 없습니다.' };
        const result = artifacts.reroll(user, target.equip, locks, readJson(CHARACTER_CARDS_PATH, []));
        if (result.error) return result;
        try { await commitProtectedUserChange(user, ['gold', 'inventory', 'equipments']); }
        catch (error) { console.error('[artifact] reroll save:', error.name); return { error: '보유 정보가 변경되었거나 저장하지 못했습니다. 다시 불러와주세요.' }; }
        return { ...result, artifact: getArtifactView(user, target.equip), user };
    });
    artifactRerollQueue.set(name, work);
    try { return await work; } finally { if (artifactRerollQueue.get(name) === work) artifactRerollQueue.delete(name); }
}

function getArtifactOptionChangeTargets(user, pending) {
    const owned = getAllUserEquipments(user).filter(entry => entry.equip.type === 'artifact' && entry.equip.uid && entry.equip.artifact && !entry.equip.locked && artifacts.GRADES[getEquipmentData('artifact', entry.equip.id)?.rarity]);
    if (!pending) return owned;
    return (pending.targetUids || []).map((uid, index) => ({ number: index + 1, entry: owned.find(entry => entry.equip.uid === uid) })).filter(target => target.entry);
}

async function startArtifactOptionChange(user, itemId, webItemUse) {
    if (user.pendingAction) return '❌ 진행 중인 작업을 먼저 완료하거나 취소해주세요.';
    if (user.field || require('./partyquest').getRoomOf(user.name)?.state === 'inProgress') return '❌ 전투 중에는 옵션을 변경할 수 없습니다.';
    const targets = getArtifactOptionChangeTargets(user);
    if (!targets.length) return '❌ 옵션을 변경할 수 있는 잠금 해제된 아티팩트가 없습니다.';
    // 열쇠는 대상 적용 시 소모한다. 선택 취소나 저장 충돌로 아이템을 잃지 않는다.
    user.pendingAction = { type: '아티팩트옵션변경', itemId, targetUids: targets.map(entry => entry.equip.uid), webItemUse: webItemUse === true };
    try { await commitProtectedUserChange(user, ['pendingAction']); }
    catch (error) { console.error('[artifact] key selection:', error.name); return '❌ 보유 정보가 변경되었거나 저장하지 못했습니다. 다시 불러와주세요.'; }
    return ['✅ 옵션을 변경할 아티팩트를 선택해주세요.', '모든 옵션을 다시 뽑습니다. 재설정 사용 횟수는 유지됩니다.', '/RPGenius 선택 [번호]', '/RPGenius 사용취소', ...targets.flatMap((entry, index) => {
        const view = getArtifactView(user, entry.equip);
        return [(index + 1) + '. <' + view.rarity + '> 아티팩트 (' + (entry.source === 'equipped' ? '장착 중' : '인벤토리') + ', 재설정 ' + view.rerollsUsed + '/3)', ...view.options.map(option => '  ' + option.conditionLabel + ', ' + option.abilityLabel + ' +' + option.n + '%')];
    })].join('\n');
}

async function changeArtifactOptions(user, numberArg, cancel = false) {
    const pending = user.pendingAction;
    if (pending?.type !== '아티팩트옵션변경') return '❌ 진행 중인 아티팩트 옵션 변경이 없습니다.';
    if (!cancel) {
        if (user.field || require('./partyquest').getRoomOf(user.name)?.state === 'inProgress') return '❌ 전투 중에는 옵션을 변경할 수 없습니다.';
        const number = Number(numberArg);
        const target = getArtifactOptionChangeTargets(user, pending).find(target => target.number === number);
        if (!Number.isInteger(number) || !target) return '❌ 선택할 수 없는 아티팩트입니다. 대상과 장비 잠금을 확인해주세요.';
        const item = getDataCache('Item', [])[pending.itemId];
        if (item?.use !== '아티팩트옵션변경' || getInventoryItemCount(user, pending.itemId) < 1) return '❌ 아티팩트 옵션 변경열쇠가 부족합니다.';
        const equip = target.entry.equip;
        const rarity = getEquipmentData('artifact', equip.id).rarity;
        const next = artifacts.create(rarity, equip.id, readJson(CHARACTER_CARDS_PATH, []));
        equip.artifact.options = next.artifact.options;
        removeInventoryItem(user, pending.itemId, 1);
    }
    user.pendingAction = null;
    try { await commitProtectedUserChange(user, ['inventory', 'equipments', 'pendingAction']); }
    catch (error) { console.error('[artifact] key apply:', error.name); return '❌ 보유 정보가 변경되었거나 저장하지 못했습니다. 다시 불러와주세요.'; }
    if (cancel) return '✅ 아티팩트 옵션 변경을 취소했습니다. 열쇠는 소모되지 않았습니다.';
    const equip = getAllUserEquipments(user).find(entry => entry.equip.uid === pending.targetUids[Number(numberArg) - 1]).equip;
    const view = getArtifactView(user, equip);
    return ['✅ 아티팩트 옵션 변경 완료', '재설정 사용 횟수: ' + view.rerollsUsed + '/3', ...view.options.map(option => option.conditionLabel + ', ' + option.abilityLabel + ' +' + option.n + '%')].join('\n');
}

function autoUnequipInvalidSupport(user) {
    const sup = user.equipments && user.equipments.support;
    if (!sup || typeof sup.id == 'undefined') return null;
    const data = getEquipmentData('support', sup.id);
    if (!data) return null;
    if (Array.isArray(data.requireMainCard) && data.requireMainCard.length > 0) {
        const mainId = user.main_card && typeof user.main_card.id != 'undefined' ? Number(user.main_card.id) : null;
        if (mainId == null || !data.requireMainCard.map(Number).includes(mainId)) {
            if (!user.inventory) user.inventory = { card: [], item: [], equipment: [] };
            if (!Array.isArray(user.inventory.equipment)) user.inventory.equipment = [];
            const entry = cloneEquipmentInstance(sup, 'support');
            user.inventory.equipment.push(entry);
            user.equipments.support = null;
            return data;
        }
    }
    return null;
}

// 장비 변경으로 최대 체력/마나가 줄어 현재 수치보다 작아지면 현재 수치를 최대치로 맞춘다. (해제와 동일)
function clampHpToMaxStat(user) {
    const resources = paradise.getResources(user);
    const stats = calculateUserStats(user);
    const maxHp = Number(stats.hp || 0);
    const maxMp = Number(stats.mp || 0);
    if (typeof resources.hp != 'undefined' && Number(resources.hp || 0) > maxHp) resources.hp = maxHp;
    if (typeof resources.mp != 'undefined' && Number(resources.mp || 0) > maxMp) resources.mp = maxMp;
}

function equipItemByNumber(user, numberArg) {
    if (!user.inventory || !Array.isArray(user.inventory.equipment) || user.inventory.equipment.length == 0) {
        return '❌ 보유 중인 장비가 없습니다.';
    }
    const number = Number(numberArg);
    if (!Number.isInteger(number) || number < 1) return '❌ 장비 번호는 1 이상의 정수여야 합니다.';
    const all = getAllUserEquipments(user);
    const selected = all[number - 1];
    if (!selected) return '❌ 존재하지 않는 장비 번호입니다.';
    if (selected.source == 'equipped') return '❌ 이미 장착 중인 장비입니다.';

    const invIndex = selected.index;
    const target = user.inventory.equipment[invIndex];
    const data = getEquipmentData(target.type, target.id);
    if (!data) return '❌ 잘못된 장비 데이터입니다.';

    const userLevel = Number(user.level || 1);
    if (typeof data.requireLevel != 'undefined' && userLevel < Number(data.requireLevel)) {
        return '❌ 장착 필요 레벨이 부족합니다. (Lv. ' + Number(data.requireLevel) + ' 이상)';
    }
    if (typeof data.underLevel != 'undefined' && userLevel > Number(data.underLevel)) {
        return '❌ 장착 가능 최대 레벨을 초과했습니다. (Lv. ' + Number(data.underLevel) + ' 이하)';
    }

    if (Array.isArray(data.requireMainCard) && data.requireMainCard.length > 0) {
        const mainId = user.main_card && typeof user.main_card.id != 'undefined' ? Number(user.main_card.id) : null;
        if (mainId == null || !data.requireMainCard.map(Number).includes(mainId)) return '❌ 해당 장비 전용 캐릭터 카드만 장착할 수 있습니다.';
    }

    if (data.rarity == '신화') {
        const equippedMythic = getEquippedEquipmentRefs(user).some(ref => {
            const equippedData = getEquipmentData(ref.type, ref.equip.id);
            return equippedData && equippedData.rarity == '신화';
        });
        if (equippedMythic) return '❌ 신화 장비는 모든 부위를 통틀어 1개만 장착할 수 있습니다.';
    }

    if (!user.equipments) user.equipments = { weapon: null, hat: null, armor: null, pants: null, shoes: null, accessory: {}, support: null, artifact: null, pet: [] };

    if (target.type == 'support') {
        if (Array.isArray(data.requireMainCard) && data.requireMainCard.length > 0) {
            const mainId = user.main_card && typeof user.main_card.id != 'undefined' ? Number(user.main_card.id) : null;
            if (mainId == null || !data.requireMainCard.map(Number).includes(mainId)) {
                return '❌ 해당 보조 장비를 장착할 수 있는 캐릭터 카드가 아닙니다.';
            }
        }
        const prev = user.equipments.support;
        const equipEntry = bindEquipmentToUser(cloneEquipmentInstance(target, 'support'), user);
        user.equipments.support = equipEntry;
        user.inventory.equipment.splice(invIndex, 1);
        if (prev && typeof prev.id != 'undefined') {
            const back = cloneEquipmentInstance(prev, 'support');
            user.inventory.equipment.push(back);
        }
        clampHpToMaxStat(user);
        return '✅ 보조 장비를 장착했습니다.\n<' + getEquipmentRarityLabel(data, target) + '> ' + getEquipmentDisplayName(data, target) + (Number(target.level || 0) > 0 ? ' +' + target.level : '');
    }

    if (EQUIPMENT_SINGLE_SLOTS.includes(target.type) && target.type != 'support') {
        const prev = user.equipments[target.type];
        const equipEntry = bindEquipmentToUser(cloneEquipmentInstance(target, target.type), user);
        user.equipments[target.type] = equipEntry;
        user.inventory.equipment.splice(invIndex, 1);
        if (prev && typeof prev.id != 'undefined') {
            const back = cloneEquipmentInstance(prev, target.type);
            user.inventory.equipment.push(back);
        }
        clampHpToMaxStat(user);
        return '✅ ' + getEquipmentTypeLabel(target.type) + ' 장비를 장착했습니다.\n<' + getEquipmentRarityLabel(data, target) + '> ' + getEquipmentDisplayName(data, target) + (Number(target.level || 0) > 0 ? ' +' + target.level : '');
    }

    if (target.type == 'accessory') {
        if (!user.equipments.accessory || typeof user.equipments.accessory != 'object') user.equipments.accessory = {};
        const accessories = user.equipments.accessory;
        if (Object.keys(accessories).some(key => accessories[key] && Number(accessories[key].id) == Number(target.id))) return '❌ 같은 종류의 장신구는 중복 장착할 수 없습니다.';
        const category = typeof data.category != 'undefined' ? String(data.category).trim() : '';
        if (category && Object.keys(accessories).some(key => {
            const equipped = accessories[key];
            if (!equipped || typeof equipped.id == 'undefined') return false;
            const equippedData = getEquipmentData('accessory', equipped.id);
            return equippedData && typeof equippedData.category != 'undefined' && String(equippedData.category).trim() == category;
        })) return '❌ 같은 분류의 장신구는 중복 장착할 수 없습니다. (' + category + ')';
        const maxSlot = Number(user.maxAccessory || 3);
        let slotKey = null;
        for (let i = 0; i < maxSlot; i++) {
            const key = String(i);
            const equipped = accessories[key];
            if (!equipped || typeof equipped.id == 'undefined') {
                slotKey = key;
                break;
            }
        }
        if (slotKey == null) return '❌ 장신구 슬롯이 가득 찼습니다. 먼저 다른 장신구를 해제해주세요.';
        const equipEntry = bindEquipmentToUser(cloneEquipmentInstance(target, 'accessory'), user);
        accessories[slotKey] = equipEntry;
        user.inventory.equipment.splice(invIndex, 1);
        clampHpToMaxStat(user);
        return '✅ 장신구를 장착했습니다.\n<' + getEquipmentRarityLabel(data, target) + '> ' + getEquipmentDisplayName(data, target) + (Number(target.level || 0) > 0 ? ' +' + target.level : '');
    }

    return '❌ 알 수 없는 장비 타입입니다.';
}

function unequipSupport(user) {
    const resources = paradise.getResources(user);
    if (!user.equipments || !user.equipments.support || typeof user.equipments.support.id == 'undefined') return '❌ 장착 중인 보조 장비가 없습니다.';
    const sup = user.equipments.support;
    const data = getEquipmentData('support', sup.id);
    if (!data) {
        user.equipments.support = null;
        return '❌ 잘못된 보조 장비 데이터입니다.';
    }
    if (!user.inventory) user.inventory = { card: [], item: [], equipment: [] };
    if (!Array.isArray(user.inventory.equipment)) user.inventory.equipment = [];
    const entry = cloneEquipmentInstance(sup, 'support');
    user.inventory.equipment.push(entry);
    user.equipments.support = null;
    const stats = calculateUserStats(user);
    resources.hp = Math.min(typeof resources.hp == 'undefined' ? Number(stats.hp || 0) : Number(resources.hp || 0), Number(stats.hp || 0));
    resources.mp = Math.min(typeof resources.mp == 'undefined' ? Number(stats.mp || 0) : Number(resources.mp || 0), Number(stats.mp || 0));
    return '✅ 보조 장비를 해제했습니다.\n<' + data.rarity + '> ' + getEquipmentDisplayName(data, sup) + (Number(sup.level || 0) > 0 ? ' +' + sup.level : '');
}

function unequipAccessoryByNumber(user, numberArg) {
    const resources = paradise.getResources(user);
    const number = Number(numberArg);
    const maxSlot = Number(user.maxAccessory || 3);
    if (!Number.isInteger(number) || number < 1) return '❌ 장신구 번호를 올바르게 입력해주세요.';
    if (!user.equipments || !user.equipments.accessory || typeof user.equipments.accessory != 'object') return '❌ 장착 중인 장신구가 없습니다.';
    const slotKey = String(number - 1);
    const equipped = user.equipments.accessory[slotKey];
    if (!equipped || typeof equipped.id == 'undefined') return '❌ 해당 번호에 장착된 장신구가 없습니다.';
    const data = getEquipmentData('accessory', equipped.id);
    if (!data) return '❌ 잘못된 장신구 데이터입니다.';
    if (!user.inventory) user.inventory = { card: [], item: [], equipment: [] };
    if (!Array.isArray(user.inventory.equipment)) user.inventory.equipment = [];
    const entry = cloneEquipmentInstance(equipped, 'accessory');
    user.inventory.equipment.push(entry);
    delete user.equipments.accessory[slotKey];
    const stats = calculateUserStats(user);
    resources.hp = Math.min(typeof resources.hp == 'undefined' ? Number(stats.hp || 0) : Number(resources.hp || 0), Number(stats.hp || 0));
    resources.mp = Math.min(typeof resources.mp == 'undefined' ? Number(stats.mp || 0) : Number(resources.mp || 0), Number(stats.mp || 0));
    return '✅ 장신구를 해제했습니다.\n<' + data.rarity + '> ' + getEquipmentDisplayName(data, equipped) + (Number(equipped.level || 0) > 0 ? ' +' + equipped.level : '');
}

function unequipEquipmentByNumber(user, numberArg) {
    const resources = paradise.getResources(user);
    const number = Number(numberArg);
    if (!Number.isInteger(number) || number < 1) return '❌ 장비 번호를 올바르게 입력해주세요.';
    const selected = getAllUserEquipments(user)[number - 1];
    if (!selected || selected.source != 'equipped' || !selected.equip || typeof selected.equip.id == 'undefined') return '❌ 장착 중인 장비 번호가 아닙니다.';
    const type = selected.equip.type || selected.type;
    const data = getEquipmentData(type, selected.equip.id);
    if (!data) return '❌ 잘못된 장비 데이터입니다.';
    if (!user.inventory) user.inventory = { card: [], item: [], equipment: [] };
    if (!Array.isArray(user.inventory.equipment)) user.inventory.equipment = [];
    if (!EQUIPMENT_SINGLE_SLOTS.includes(type) && !(type == 'accessory' && typeof selected.slotKey != 'undefined')) return '❌ 알 수 없는 장비 타입입니다.';
    user.inventory.equipment.push(cloneEquipmentInstance(selected.equip, type));
    if (EQUIPMENT_SINGLE_SLOTS.includes(type)) user.equipments[type] = null;
    else if (type == 'accessory') delete user.equipments.accessory[selected.slotKey];
    const stats = calculateUserStats(user);
    resources.hp = Math.min(typeof resources.hp == 'undefined' ? Number(stats.hp || 0) : Number(resources.hp || 0), Number(stats.hp || 0));
    resources.mp = Math.min(typeof resources.mp == 'undefined' ? Number(stats.mp || 0) : Number(resources.mp || 0), Number(stats.mp || 0));
    return '✅ ' + getEquipmentTypeLabel(type) + ' 장비를 해제했습니다.\n<' + data.rarity + '> ' + getEquipmentDisplayName(data, selected.equip) + (Number(selected.equip.level || 0) > 0 ? ' +' + selected.equip.level : '');
}

// ===== 장착 프리셋 (장비/메인 카드/슬롯 카드 스냅샷) =====
const PRESET_SLOT_COUNT = 20;

// 장비 인스턴스에 영구 uid를 부여해 동일 종류 다른 장비와 혼동 없이 식별한다.
// cloneEquipmentInstance가 전체 필드를 복사하므로 장착/해제/거래 이동에도 uid는 유지되고,
// 분해·거래로 인스턴스가 사라지면 프리셋에서 자동 제거된다.
function ensureEquipmentUid(equip) {
    if (!equip.uid) equip.uid = 'eq' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    return equip.uid;
}

// 카드는 인스턴스 id가 없어 속성 시그니처로 식별한다. 동일 시그니처 카드는 상호 교환 가능.
function cardPresetSignature(card) {
    if (!card || typeof card.id == 'undefined') return null;
    return {
        id: Number(card.id),
        star: Number(card.star || 0),
        type: card.type || '일반',
        prestige: !!card.prestige,
        fashion: (typeof card.skin == 'string' && card.skin.trim()) || null,
        specter: card.specter || null,
        awakeningSpecter: card.awakeningSpecter || null,
        berserkSpecter: card.berserkSpecter || null
    };
}

function cardMatchesPresetSignature(card, sig, exact) {
    const cs = cardPresetSignature(card);
    if (!cs || !sig) return false;
    if (cs.id != Number(sig.id) || cs.star != Number(sig.star || 0) || cs.type != (sig.type || '일반') || cs.prestige != !!sig.prestige) return false;
    if ('specter' in sig && cs.specter !== (sig.specter || null)) return false;
    if ('berserkSpecter' in sig && cs.berserkSpecter !== (sig.berserkSpecter || null)) return false;
    if ('awakeningSpecter' in sig && cs.awakeningSpecter !== (sig.awakeningSpecter || null)) return false;
    return exact ? cs.fashion == (sig.fashion || null) : true;
}

// 인벤토리에서 시그니처와 일치하는 카드 번호(1-base). 패션까지 일치 우선, 없으면 동일 캐릭터/성급 폴백.
function findCardNumberBySignature(user, sig) {
    const cards = user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card : [];
    let idx = cards.findIndex(c => cardMatchesPresetSignature(c, sig, true));
    if (idx < 0) idx = cards.findIndex(c => cardMatchesPresetSignature(c, sig, false));
    return idx >= 0 ? idx + 1 : 0;
}

function getUserPresets(user) {
    if (!Array.isArray(user.presets)) user.presets = [];
    while (user.presets.length < PRESET_SLOT_COUNT) user.presets.push(null);
    return user.presets;
}

function getAllUserCardsForPreset(user) {
    const cards = user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card.slice() : [];
    if (user.main_card && typeof user.main_card.id != 'undefined') cards.push(user.main_card);
    if (!user.accountId) (Array.isArray(user.card_slot) ? user.card_slot : []).forEach(c => { if (c) cards.push(c); });
    return cards;
}

// 소실된 장비(uid 없음)/카드(시그니처 불일치)를 프리셋에서 제거. 변경 여부 반환.
function pruneUserPreset(user, preset) {
    if (!preset) return false;
    let changed = false;
    const uids = new Set();
    getAllUserEquipments(user).forEach(e => { if (e.equip && e.equip.uid) uids.add(e.equip.uid); });
    const eqBefore = (preset.equipment || []).length;
    preset.equipment = (preset.equipment || []).filter(e => e && e.uid && uids.has(e.uid));
    if (preset.equipment.length != eqBefore) changed = true;
    // 카드: 같은 카드를 두 시그니처가 중복 매칭하지 않도록 풀에서 하나씩 소거
    const pool = getAllUserCardsForPreset(user);
    const takeMatch = sig => {
        let i = pool.findIndex(c => cardMatchesPresetSignature(c, sig, true));
        if (i < 0) i = pool.findIndex(c => cardMatchesPresetSignature(c, sig, false));
        if (i < 0) return false;
        pool.splice(i, 1);
        return true;
    };
    if (preset.mainCard && !takeMatch(preset.mainCard)) { preset.mainCard = null; changed = true; }
    if (user.accountId) {
        if (preset.slotCards) { delete preset.slotCards; changed = true; }
        return changed;
    }
    const slotBefore = (preset.slotCards || []).length;
    const links = [];
    preset.slotCards = (preset.slotCards || []).filter((card, index) => {
        if (!takeMatch(card)) return false;
        links.push(preset.slotCharacterLinks?.[index] || null);
        return true;
    });
    preset.slotCharacterLinks = links;
    if (preset.slotCards.length != slotBefore) changed = true;
    return changed;
}

// 현재 장착 상태를 프리셋 슬롯에 저장
function saveUserPreset(user, slotIndex) {
    const presets = getUserPresets(user);
    const equipment = getEquippedEquipmentRefs(user).map(ref => {
        const entry = { type: ref.type, uid: ensureEquipmentUid(ref.equip) };
        if (typeof ref.slotKey != 'undefined') entry.slotKey = String(ref.slotKey);
        return entry;
    });
    const slotCards = (Array.isArray(user.card_slot) ? user.card_slot : []).map(cardPresetSignature).filter(Boolean);
    presets[slotIndex] = {
        savedAt: Date.now(),
        name: (presets[slotIndex] && presets[slotIndex].name) || null,  // 덮어쓰기 시 이름 유지
        equipment,
        mainCard: cardPresetSignature(user.main_card),
        ...(user.accountId ? {} : { slotCards }),
        slotCharacterLinks: Array.from({ length: 5 }, (_, index) => user.slotCharacterLinks?.[index] || null)
    };
    return presets[slotIndex];
}

// 프리셋 적용: 저장 시점의 장착 상태로 복원. 소실분은 자동 제거 후 경고로 알린다.
function applyUserPreset(user, slotIndex) {
    const presets = getUserPresets(user);
    const preset = presets[slotIndex];
    if (!preset) return { error: '저장된 프리셋이 없습니다.' };
    pruneUserPreset(user, preset);
    const warnings = [];

    // 1) 슬롯 카드 전부 해제 (해제분이 들어갈 카드 인벤토리 공간 필요)
    const slotCount = !user.accountId && Array.isArray(user.card_slot) ? user.card_slot.length : 0;
    if (slotCount > 0 && getRemainingCardInventorySpace(user) < slotCount) {
        return { error: '캐릭터 카드 인벤토리 공간이 부족하여 프리셋을 적용할 수 없습니다.' };
    }
    while (!user.accountId && Array.isArray(user.card_slot) && user.card_slot.length > 0) {
        const r = removeCharacterCardSlot(user, 1);
        if (String(r).startsWith('❌')) return { error: String(r).replace(/^❌\s*/, '') };
    }

    if (user.accountId) user.slotCharacterLinks = [];
    // 2) 메인 카드
    if (preset.mainCard && !cardMatchesPresetSignature(user.main_card, preset.mainCard, true)) {
        const num = findCardNumberBySignature(user, preset.mainCard);
        if (!num) warnings.push('메인 카드를 찾을 수 없어 건너뛰었습니다.');
        else {
            const r = equipMainCharacterCard(user, num);
            if (String(r).startsWith('❌')) warnings.push('메인 카드: ' + String(r).replace(/^❌\s*/, ''));
        }
    }

    // 3) 슬롯 카드
    if (user.accountId) {
        user.slotCharacterLinks = getCharacterSlots(user, preset.slotCharacterLinks || []).map(slot => {
            if (slot.error) warnings.push('슬롯 ' + (slot.index + 1) + ': ' + slot.error);
            return slot.member?.id || null;
        });
    }
    for (const [index, sig] of (user.accountId ? [] : preset.slotCards || []).entries()) {
        const num = findCardNumberBySignature(user, sig);
        if (!num) { warnings.push('슬롯 카드를 찾을 수 없어 건너뛰었습니다.'); continue; }
        const r = equipCharacterCardSlot(user, num);
        if (String(r).startsWith('❌')) warnings.push('슬롯 카드: ' + String(r).replace(/^❌\s*/, ''));
        else {
            const linkedId = preset.slotCharacterLinks?.[index];
            const linked = getCharacterStore().members(user).find(member => member.id === linkedId && member.id !== user.id && Number(member.main_card?.id) === Number(sig.id));
            user.slotCharacterLinks ||= [];
            user.slotCharacterLinks[user.card_slot.length - 1] = linked?.id || null;
        }
    }

    // 4) 장비 전부 해제 후 프리셋 장비 장착 (uid로 정확한 인스턴스 식별)
    for (let guard = 0; guard < 50; guard++) {
        const all = getAllUserEquipments(user);
        const idx = all.findIndex(e => e.source == 'equipped');
        if (idx < 0) break;
        const r = unequipEquipmentByNumber(user, idx + 1);
        if (String(r).startsWith('❌')) { warnings.push(String(r).replace(/^❌\s*/, '')); break; }
    }
    const entries = (preset.equipment || []).slice().sort((a, b) => String(a.slotKey || '').localeCompare(String(b.slotKey || '')));
    for (const entry of entries) {
        const all = getAllUserEquipments(user);
        const idx = all.findIndex(e => e.source == 'inventory' && e.equip && e.equip.uid == entry.uid);
        if (idx < 0) { warnings.push(getEquipmentTypeLabel(entry.type) + ' 장비를 찾을 수 없어 건너뛰었습니다.'); continue; }
        const r = equipItemByNumber(user, idx + 1);
        if (String(r).startsWith('❌')) warnings.push(getEquipmentTypeLabel(entry.type) + ': ' + String(r).replace(/^❌\s*/, ''));
    }
    clampHpToMaxStat(user);
    return { ok: true, warnings };
}

// 표시용: 프리셋 항목을 실제 보유 인스턴스로 해석 (소실분 제외, 저장은 하지 않음)
function resolvePresetForView(user, preset) {
    if (!preset) return null;
    const view = { savedAt: Number(preset.savedAt || 0), equipment: [], mainCard: null, slotCards: [] };
    const all = getAllUserEquipments(user);
    (preset.equipment || []).forEach(entry => {
        const found = all.find(e => e.equip && e.equip.uid == entry.uid);
        if (found) view.equipment.push({ type: entry.type, slotKey: entry.slotKey, equip: found.equip });
    });
    const pool = getAllUserCardsForPreset(user);
    const takeMatch = sig => {
        let i = pool.findIndex(c => cardMatchesPresetSignature(c, sig, true));
        if (i < 0) i = pool.findIndex(c => cardMatchesPresetSignature(c, sig, false));
        if (i < 0) return null;
        return pool.splice(i, 1)[0];
    };
    if (preset.mainCard) view.mainCard = takeMatch(preset.mainCard);
    if (user.accountId) view.slotCards = getCharacterSlots({ ...user, main_card: view.mainCard || user.main_card }, preset.slotCharacterLinks || []).flatMap(slot => slot.member ? [slot.member.main_card] : []);
    (user.accountId ? [] : preset.slotCards || []).forEach(sig => {
        const card = takeMatch(sig);
        if (card) view.slotCards.push(card);
    });
    return view;
}

const EQUIPMENT_STONE_ITEM_ID = 0;
const EQUIPMENT_UPGRADER_ITEM_ID = 2;
const EQUIPMENT_PROTECT_ITEM_ID = 3;
const EQUIPMENT_ADVANCED_PROTECT_ITEM_ID = 4;
const EQUIPMENT_BLESSED_PROTECT_ITEM_ID = 5;
const EQUIPMENT_UPGRADE_MAX = 15;
const EQUIPMENT_RARITY_CORRECTION = { '일반': 0.7, '레어': 0.9, '유니크': 1.1, '레전더리': 1.4 };
const EQUIPMENT_GOLD_RATE = { '일반': 1.0, '레어': 1.5, '유니크': 1.8, '레전더리': 2.1 };
const EQUIPMENT_DISASSEMBLE_REWARD = {
    '일반': { min: 120, max: 230 },
    '레어': { min: 270, max: 330 },
    '유니크': { min: 350, max: 430 },
    '레전더리': { min: 560, max: 650 },
    '초월': { min: 650, max: 700 },
    '고유': { min: 800, max: 950 }
};
const SUPPORT_DISASSEMBLE_BLACK_FIRE_REWARD = { '일반': 1, '레어': 2, '유니크': 5, '레전더리': 10 };
const EQUIPMENT_STONE_MULTIPLIERS = [1.0, 1.4, 1.9, 2.5, 3.2, 4.0, 5.0, 6.2, 7.6, 10.3, 13.9, 18.7, 25.2, 34.1, 46.0];
const ACCESSORY_UPGRADE_RATE_INDEX = [1, 3, 5, 8, 11];
const HIGH_GRADE_UPGRADE_COSTS = [
    [1, 100000], [2, 200000], [3, 300000], [4, 400000], [5, 500000],
    [6, 600000], [7, 700000], [8, 800000], [9, 1000000], [10, 1250000],
    [12, 1600000], [15, 1950000], [20, 2400000], [30, 2880000], [50, 3350000]
];

function getEquipmentMaxLevel(equipment) {
    return Array.isArray(equipment && equipment.upgrade) ? equipment.upgrade.length : 0;
}

function getEquipmentUpgradeRates(type, level) {
    if (type == 'accessory') {
        const idx = ACCESSORY_UPGRADE_RATE_INDEX[level];
        return EQUIPMENT_UPGRADE_RATES[typeof idx == 'number' ? idx : level];
    }
    return EQUIPMENT_UPGRADE_RATES[level];
}

const EQUIPMENT_UPGRADE_RATES = [
    { great: 0.10, success: 0.90, down: 0, reset: 0 },
    { great: 0.08, success: 0.91, down: 0.01, reset: 0 },
    { great: 0.06, success: 0.91, down: 0.03, reset: 0 },
    { great: 0.05, success: 0.85, down: 0.10, reset: 0 },
    { great: 0.04, success: 0.80, down: 0.16, reset: 0 },
    { great: 0.03, success: 0.75, down: 0.22, reset: 0 },
    { great: 0.02, success: 0.70, down: 0.28, reset: 0 },
    { great: 0.015, success: 0.60, down: 0.385, reset: 0 },
    { great: 0.012, success: 0.50, down: 0.388, reset: 0.10 },
    { great: 0.01, success: 0.30, down: 0.54, reset: 0.15 },
    { great: 0.005, success: 0.2, down: 0.495, reset: 0.30 },
    { great: 0, success: 0.15, down: 0.45, reset: 0.40 },
    { great: 0, success: 0.06, down: 0.44, reset: 0.50 },
    { great: 0, success: 0.03, down: 0.32, reset: 0.65 },
    { great: 0, success: 0.01, down: 0.19, reset: 0.80 }
];

function refundPendingActionItem(user, pending) {
    if (!pending || typeof pending.consumedItemId == 'undefined') return null;
    const count = Number(pending.consumedItemCount || 1);
    if (count <= 0) return null;
    addInventoryItem(user, pending.consumedItemId, count);
    const items = getDataCache('Item', []);
    const item = items[pending.consumedItemId];
    return (item ? item.name : '알 수 없는 아이템') + ' x' + comma(count);
}

function getAccessoryChoiceCandidates(rarity) {
    const equipments = getDataCache('Equipment', {});
    return (equipments.accessory || [])
        .map((equipment, id) => ({ id, equipment }))
        .filter(entry => entry.equipment && entry.equipment.rarity == rarity && entry.equipment.name != '초보자 경험치 메달');
}

function formatAccessoryChoiceList(candidates) {
    const lines = ['[ 장신구 선택 ]'];
    candidates.forEach((entry, index) => {
        lines.push((index + 1) + '. <' + entry.equipment.rarity + '> ' + entry.equipment.name);
    });
    return lines.join('\n');
}

function selectAccessoryChoice(user, numberArg) {
    const pending = user.pendingAction;
    if (!pending || pending.type != '장신구선택권') return '❌ 진행 중인 장신구 선택이 없습니다.';
    const candidates = getAccessoryChoiceCandidates(pending.rarity);
    if (candidates.length == 0) {
        const refund = refundPendingActionItem(user, pending);
        user.pendingAction = null;
        return '❌ 선택 가능한 장신구가 없습니다.' + (refund ? '\n[ 반환 ]\n- ' + refund : '');
    }
    const number = Number(numberArg);
    if (!Number.isInteger(number) || number < 1 || number > candidates.length) return '❌ 존재하지 않는 장신구 번호입니다.\n/RPGenius 선택 [번호]';
    const selected = candidates[number - 1];
    addEquipmentInventory(user, 'accessory', selected.id);
    user.pendingAction = null;
    return '✅ 장신구를 선택했습니다.\n[ 획득 결과 ]\n- <' + selected.equipment.rarity + '> ' + selected.equipment.name;
}

function getOrbChoiceIds() {
    const items = getDataCache('Item', []);
    return items.map((it, i) => (it && it.use == '보주' ? i : -1)).filter(i => i >= 0);
}

function formatOrbChoiceList(orbIds, items) {
    const lines = ['[ 보주 선택 ]', VIEWMORE];
    orbIds.forEach((id, index) => {
        lines.push((index + 1) + '. ' + items[id].name);
    });
    return lines.join('\n');
}

function selectOrbChoice(user, numberArg) {
    const pending = user.pendingAction;
    if (!pending || pending.type != '보주선택') return '❌ 진행 중인 보주 선택이 없습니다.';
    const orbIds = getOrbChoiceIds();
    if (orbIds.length == 0) {
        const refund = refundPendingActionItem(user, pending);
        user.pendingAction = null;
        return '❌ 선택 가능한 보주가 없습니다.' + (refund ? '\n[ 반환 ]\n- ' + refund : '');
    }
    const number = Number(numberArg);
    if (!Number.isInteger(number) || number < 1 || number > orbIds.length) return '❌ 존재하지 않는 보주 번호입니다.\n/RPGenius 선택 [번호]';
    const items = getDataCache('Item', []);
    const selectedId = orbIds[number - 1];
    addInventoryItem(user, selectedId, 1);
    addBoundItemCount(user, selectedId, 1);
    user.pendingAction = null;
    return '✅ 보주를 선택했습니다.\n[ 획득 결과 ]\n- ' + items[selectedId].name + ' x1\n* 선택 상자로 획득한 보주는 거래할 수 없습니다.';
}

// 초월상자와 초월 선택 상자가 같은 장비 목록을 사용한다.
function getTranscendChoiceCandidates() {
    const equipments = getDataCache('Equipment', {});
    const candidates = [];
    ['weapon', 'hat', 'armor', 'pants', 'shoes', 'accessory', 'support'].forEach(type => {
        (equipments[type] || []).forEach((data, id) => { if (data && data.rarity == '초월' && data.requireLevel !== 181) candidates.push({ type, id, data }); });
    });
    return candidates;
}

function formatTranscendChoiceList(candidates) {
    const lines = ['[ 초월 장비 선택 ]', VIEWMORE];
    candidates.forEach((c, index) => lines.push((index + 1) + '. [' + getEquipmentTypeLabel(c.type) + '] ' + c.data.name));
    return lines.join('\n');
}

function selectTranscendChoice(user, numberArg) {
    const pending = user.pendingAction;
    if (!pending || pending.type != '초월선택') return '❌ 진행 중인 초월 장비 선택이 없습니다.';
    const candidates = getTranscendChoiceCandidates();
    if (candidates.length == 0) {
        const refund = refundPendingActionItem(user, pending);
        user.pendingAction = null;
        return '❌ 선택 가능한 초월 장비가 없습니다.' + (refund ? '\n[ 반환 ]\n- ' + refund : '');
    }
    const number = Number(numberArg);
    if (!Number.isInteger(number) || number < 1 || number > candidates.length) return '❌ 존재하지 않는 장비 번호입니다.\n/RPGenius 선택 [번호]';
    const picked = candidates[number - 1];
    addEquipmentInventory(user, picked.type, picked.id);
    if (pending.tradeUsed) user.inventory.equipment[user.inventory.equipment.length - 1].tradeCount = Number(getEquipmentTradeMax(picked.data) || 0);
    user.pendingAction = null;
    return '✅ 초월 장비를 선택했습니다.\n[ 획득 결과 ]\n- <초월 1단계> ' + picked.data.name + (pending.tradeUsed ? '\n* 선택 상자로 획득한 장비는 거래할 수 없습니다.' : '');
}

// 아이템 선택권(소원의 돌 등): item.choices = [{ id, count }] 중 1개 교환
function getItemChoiceEntries(choices) {
    const items = getDataCache('Item', []);
    return (Array.isArray(choices) ? choices : [])
        .map(c => ({ id: Number(c.id), count: Math.max(1, Number(c.count || 1)) }))
        .filter(c => items[c.id]);
}

function formatItemChoiceList(entries, items) {
    const lines = ['[ 교환 목록 ]'];
    entries.forEach((c, index) => lines.push((index + 1) + '. ' + items[c.id].name + ' x' + comma(c.count)));
    return lines.join('\n');
}

function selectItemChoice(user, numberArg) {
    const pending = user.pendingAction;
    if (!pending || pending.type != '아이템선택') return '❌ 진행 중인 아이템 선택이 없습니다.';
    const entries = getItemChoiceEntries(pending.choices);
    if (entries.length == 0) {
        const refund = refundPendingActionItem(user, pending);
        user.pendingAction = null;
        return '❌ 교환 가능한 아이템이 없습니다.' + (refund ? '\n[ 반환 ]\n- ' + refund : '');
    }
    const number = Number(numberArg);
    if (!Number.isInteger(number) || number < 1 || number > entries.length) return '❌ 존재하지 않는 번호입니다.\n/RPGenius 선택 [번호]';
    const picked = entries[number - 1];
    const result = grantItemReward(user, picked.id, picked.count, undefined, { requireCardSpace: true });
    if (result.error) {
        const refund = refundPendingActionItem(user, pending);
        user.pendingAction = null;
        return '❌ ' + result.error + (refund ? '\n[ 반환 ]\n- ' + refund : '');
    }
    user.pendingAction = null;
    return ['✅ 아이템을 교환했습니다.', '[ 획득 결과 ]', ...formatItemReward(result)].join('\n');
}

function getSupportRerollTargets(user) {
    return getAllUserEquipments(user)
        .map((entry, index) => {
            const type = entry.equip.type || entry.type;
            if (type != 'support' || entry.equip.locked) return null;
            const equipment = getEquipmentData('support', entry.equip.id);
            if (!equipment) return null;
            return { number: index + 1, entry, equipment };
        })
        .filter(Boolean);
}

function formatSupportRerollList(targets) {
    const lines = ['[ 보조 장비 선택 ]', VIEWMORE];
    targets.forEach(target => {
        const lvl = Number(target.entry.equip.level || 0);
        const lockMark = target.entry.equip.locked ? ' 🔒' : '';
        const equippedMark = target.entry.source == 'equipped' ? ' (장착)' : '';
        lines.push('[' + target.number + '] <' + target.equipment.rarity + '> ' + getEquipmentDisplayName(target.equipment, target.entry.equip) + (lvl > 0 ? ' +' + lvl : '') + equippedMark + lockMark);
    });
    return lines.join('\n');
}

function rerollSupportEquipment(user, numberArg) {
    const pending = user.pendingAction;
    if (!pending || pending.type != '보조장비리롤') return '❌ 진행 중인 보조 장비 재설정이 없습니다.';
    const number = Number(numberArg);
    if (!Number.isInteger(number) || number < 1) return '❌ /RPGenius 선택 [장비번호]';
    const selected = getAllUserEquipments(user)[number - 1];
    if (!selected) return '❌ 존재하지 않는 장비 번호입니다.';
    const type = selected.equip.type || selected.type;
    if (type != 'support') return '❌ 보조 장비만 선택할 수 있습니다.';
    if (selected.equip.locked) return '❌ 잠긴 장비에는 검은 환생의 불꽃을 사용할 수 없습니다.';
    const equipment = getEquipmentData('support', selected.equip.id);
    if (!equipment) return '❌ 잘못된 보조 장비 데이터입니다.';
    selected.equip.rolled = rollSupportEquipmentStats(equipment);
    user.pendingAction = null;
    const lvl = Number(selected.equip.level || 0);
    return '✅ 보조 장비 스탯을 재설정했습니다.\n- <' + equipment.rarity + '> ' + getEquipmentDisplayName(equipment, selected.equip) + (lvl > 0 ? ' +' + lvl : '') + '\n' + formatCurrentEquipmentStatLines(equipment, lvl, selected.equip.rolled, { soul: selected.equip.soul, transcendStage: selected.equip.transcendStage });
}

function getEquipmentByNumber(user, numberArg) {
    const number = Number(numberArg);
    if (!Number.isInteger(number) || number < 1) return null;
    const all = getAllUserEquipments(user);
    return all[number - 1] || null;
}

function formatEquipmentName(type, id, level, equip) {
    const data = getEquipmentData(type, id);
    if (!data) return '알 수 없는 장비';
    return '<' + getEquipmentRarityLabel(data, equip) + '> ' + getEquipmentDisplayName(data, equip) + (Number(level || 0) > 0 ? ' +' + Number(level || 0) : '');
}

function getTranscendSynthesisSelection(user, numberArgs) {
    const numbers = numberArgs.map(Number);
    if (numbers.some(number => !Number.isInteger(number) || number < 1) || new Set(numbers).size != 2) return { error: '❌ 서로 다른 장비 번호 2개를 입력해주세요.' };
    const selected = numbers.map(number => getEquipmentByNumber(user, number));
    if (selected.some(entry => !entry)) return { error: '❌ 존재하지 않는 장비 번호가 있습니다.' };
    if (selected.some(entry => entry.source == 'equipped')) return { error: '❌ 장착 중인 장비는 합성할 수 없습니다.' };
    if (selected.some(entry => entry.equip.locked)) return { error: '❌ 잠긴 장비는 합성할 수 없습니다.' };
    const first = selected[0].equip;
    const second = selected[1].equip;
    const type = first.type || selected[0].type;
    const equipment = getEquipmentData(type, first.id);
    const secondData = getEquipmentData(second.type || selected[1].type, second.id);
    if (!equipment || !secondData || equipment.rarity != '초월' || secondData.rarity != '초월') return { error: '❌ 초월 장비 2개만 이 방식으로 합성할 수 있습니다.' };
    if (type != (second.type || selected[1].type) || equipment.name != secondData.name) return { error: '❌ 반드시 같은 이름의 초월 장비끼리만 합성할 수 있습니다.' };
    const firstStage = Math.max(1, Number(first.transcendStage || 1));
    const secondStage = Math.max(1, Number(second.transcendStage || 1));
    if (![1, 2].includes(firstStage) || secondStage != 1) return { error: '❌ 초월 1단계+1단계 또는 초월 2단계+1단계만 합성할 수 있습니다.' };
    return { mode: 'transcend', numbers, selected, type, id: Number(first.id), equipment, resultEquipment: equipment, resultStage: firstStage + 1 };
}

function getEquipmentSynthesisSelection(user, numberArgs) {
    if (Array.isArray(numberArgs) && numberArgs.length == 2) return getTranscendSynthesisSelection(user, numberArgs);
    if (!Array.isArray(numberArgs) || numberArgs.length != 3) return { error: '❌ /RPGenius 장비합성 [장비번호1] [장비번호2] [장비번호3]' };
    const numbers = numberArgs.map(arg => Number(arg));
    if (numbers.some(number => !Number.isInteger(number) || number < 1)) return { error: '❌ 장비 번호는 1 이상의 정수여야 합니다.' };
    if (new Set(numbers).size != 3) return { error: '❌ 같은 장비 번호를 중복 선택할 수 없습니다.' };
    const selected = numbers.map(number => getEquipmentByNumber(user, number));
    if (selected.some(entry => !entry)) return { error: '❌ 존재하지 않는 장비 번호가 있습니다.' };
    if (selected.some(entry => entry.source == 'equipped')) return { error: '❌ 장착 중인 장비는 합성할 수 없습니다.' };
    const first = selected[0].equip;
    const type = first.type || selected[0].type;
    const id = Number(first.id);
    if (selected.some(entry => (entry.equip.type || entry.type) != type || Number(entry.equip.id) != id)) return { error: '❌ 동일한 장비 3개만 합성할 수 있습니다.' };
    if (selected.some(entry => Number(entry.equip.level || 0) < 10)) return { error: '❌ 합성할 장비는 모두 10강 이상이어야 합니다.' };
    const equipment = getEquipmentData(type, id);
    if (!equipment) return { error: '❌ 잘못된 장비 데이터입니다.' };
    if (typeof equipment.evolution == 'undefined') return { error: '❌ 해당 장비는 합성 진화가 불가능합니다.' };
    const resultId = Number(equipment.evolution);
    const resultEquipment = getEquipmentData(type, resultId);
    if (!resultEquipment) return { error: '❌ 합성 결과 장비 데이터가 없습니다.' };
    return { numbers, selected, type, id, equipment, resultId, resultEquipment };
}

function formatEquipmentSynthesisPreview(user, numberArgs) {
    const selection = getEquipmentSynthesisSelection(user, numberArgs);
    if (selection.error) return selection.error;
    user.pendingAction = { type: '장비합성', numbers: selection.numbers };
    const lines = ['[ 장비 합성 ]'];
    selection.selected.forEach(entry => {
        lines.push('- ' + formatEquipmentName(selection.type, selection.id, entry.equip.level, entry.equip));
    });
    lines.push('', '[ 합성 결과 ]');
    lines.push('- <' + (selection.mode == 'transcend' ? '초월 ' + selection.resultStage + '단계' : selection.resultEquipment.rarity) + '> ' + selection.resultEquipment.name);
    lines.push('', '합성을 진행하시겠습니까?', '/RPGenius 합성');
    return lines.join('\n');
}

function runEquipmentSynthesis(user) {
    const pending = user.pendingAction;
    if (!pending || pending.type != '장비합성') return '❌ 진행 중인 장비 합성이 없습니다.';
    const selection = getEquipmentSynthesisSelection(user, pending.numbers);
    user.pendingAction = null;
    if (selection.error) return selection.error;
    if (selection.mode == 'transcend') {
        const result = cloneEquipmentInstance(selection.selected[0].equip, selection.type);
        result.transcendStage = selection.resultStage;
        selection.selected.slice().sort((a, b) => b.index - a.index).forEach(entry => user.inventory.equipment.splice(entry.index, 1));
        user.inventory.equipment.push(result);
        return '✅ 초월 장비 합성이 완료되었습니다.\n[ 합성 결과 ]\n- <초월 ' + selection.resultStage + '단계> ' + selection.resultEquipment.name;
    }
    selection.selected
        .slice()
        .sort((a, b) => b.index - a.index)
        .forEach(entry => user.inventory.equipment.splice(entry.index, 1));
    addEquipmentInventory(user, selection.type, selection.resultId);
    return '✅ 장비 합성이 완료되었습니다.\n[ 합성 결과 ]\n- <' + selection.resultEquipment.rarity + '> ' + selection.resultEquipment.name;
}

function getTranscendUpgradeKitTargets(user) {
    return getAllUserEquipments(user).map((entry, index) => {
        if (entry.source != 'inventory' || entry.equip.locked) return null;
        const type = entry.equip.type || entry.type;
        const data = getEquipmentData(type, entry.equip.id);
        const stage = Number(entry.equip.transcendStage || 1);
        if (!data || data.rarity != '초월' || stage >= 3) return null;
        return { number: index + 1, entry, data, stage };
    }).filter(Boolean);
}

function formatTranscendUpgradeKitTargets(targets) {
    const lines = ['[ 초월 업그레이드 대상 ]', VIEWMORE];
    targets.forEach(target => lines.push('[' + target.number + '] <초월 ' + target.stage + '단계> ' + target.data.name));
    return lines.join('\n');
}

function useTranscendUpgradeKit(user, numberArg) {
    const pending = user.pendingAction;
    if (!pending || pending.type != '초월업그레이드') return '❌ 진행 중인 초월 업그레이드가 없습니다.';
    const number = Number(numberArg);
    const target = getTranscendUpgradeKitTargets(user).find(entry => entry.number == number);
    if (!target) return '❌ 업그레이드 가능한 초월 장비 번호가 아닙니다.';
    target.entry.equip.transcendStage = target.stage + 1;
    user.pendingAction = null;
    return '✅ 초월 업그레이드가 완료되었습니다.\n- <초월 ' + (target.stage + 1) + '단계> ' + target.data.name;
}

function getEquipmentUpgradeCost(equipment, type, level) {
    if (equipment && (equipment.rarity == '초월' || equipment.rarity == '신화')) {
        const cost = HIGH_GRADE_UPGRADE_COSTS[Number(level || 0)];
        return { stone: cost[0], gold: cost[1], stoneItemId: getItemIdByName('상급 강화석'), stoneName: '상급 강화석' };
    }
    const targetLevel = Number(level || 0) + 1;
    const rarityCorrection = EQUIPMENT_RARITY_CORRECTION[equipment.rarity] || 1;
    const stoneMultiplier = EQUIPMENT_STONE_MULTIPLIERS[level] || 1;
    const armorMultiplier = type == 'armor' ? 0.85 : 1;
    const accessoryMultiplier = type == 'accessory' ? 6 : 1;
    const stone = Math.floor(((level + 10) * 3 * rarityCorrection) * stoneMultiplier * armorMultiplier * accessoryMultiplier);
    const goldRate = EQUIPMENT_GOLD_RATE[equipment.rarity] || 1;
    const gold = Math.floor(goldRate * ((Math.pow(targetLevel, 4) / 5) + 1)) * 8 * accessoryMultiplier;
    return { stone, gold, stoneItemId: EQUIPMENT_STONE_ITEM_ID, stoneName: '강화석' };
}

function getBlackFireItemId() {
    return getDataCache('Item', []).findIndex(item => item && item.name == '검은 불');
}

function getDisassembleStoneAmount(rewardRange, type) {
    const stone = randomInt(rewardRange.min, rewardRange.max);
    return type == 'support' ? Math.floor(stone * 0.5) : stone;
}

function getDisassembleRewardRange(rewardRange, type) {
    if (type != 'support') return rewardRange;
    return { min: Math.floor(rewardRange.min * 0.5), max: Math.floor(rewardRange.max * 0.5) };
}

function getTranscendDisassembleInfo(equip) {
    const stage = Math.max(1, Math.min(3, Number(equip && equip.transcendStage || 1)));
    return {
        stone: [{ min: 650, max: 700 }, { min: 750, max: 800 }, { min: 850, max: 1000 }][stage - 1],
        fragment: [{ min: 1, max: 5 }, { min: 2, max: 7 }, { min: 3, max: 10 }][stage - 1]
    };
}

function getSupportDisassembleBlackFireCount(equipment, type) {
    return type == 'support' ? Number(SUPPORT_DISASSEMBLE_BLACK_FIRE_REWARD[equipment.rarity] || 0) : 0;
}

function getDarkPieceDisassembleCount(equipment) {
    return equipment && String(equipment.category || '').trim() == '핏빛 분장' ? 1 : 0;
}

function pushLimitedEquipmentLines(lines, equipmentLines) {
    const visibleLines = equipmentLines.slice(0, 10);
    visibleLines.forEach(line => lines.push(line));
    if (equipmentLines.length > 10) lines.push('...(총 ' + comma(equipmentLines.length) + '개)');
}

function parseDisassembleSelection(user, numberArgs) {
    if (!Array.isArray(numberArgs) || numberArgs.length == 0) return { error: '❌ /RPGenius 분해 [장비번호1] [장비번호2]...' };
    const numbers = numberArgs.map(arg => Number(arg));
    if (numbers.some(n => !Number.isInteger(n) || n < 1)) return { error: '❌ 장비 번호는 1 이상의 정수여야 합니다.' };
    if (new Set(numbers).size != numbers.length) return { error: '❌ 같은 장비 번호를 중복 선택할 수 없습니다.' };
    const all = getAllUserEquipments(user);
    const entries = [];
    for (const number of numbers) {
        const entry = all[number - 1];
        if (!entry) return { error: '❌ 존재하지 않는 장비 번호가 있습니다: ' + number };
        if (entry.source == 'equipped') return { error: '❌ 장착 중인 장비는 분해할 수 없습니다: [' + number + ']' };
        if (entry.equip.locked) return { error: '❌ 잠긴 장비는 분해할 수 없습니다: [' + number + ']' };
        const type = entry.equip.type || entry.type;
        const equipment = getEquipmentData(type, entry.equip.id);
        if (!equipment) return { error: '❌ 잘못된 장비 데이터입니다: [' + number + ']' };
        const transcendReward = equipment.rarity == '초월' ? getTranscendDisassembleInfo(entry.equip) : null;
        const artifactRange = type === 'artifact' && artifacts.MATERIALS[equipment.rarity];
        const rewardRange = artifactRange ? { min: artifactRange[0], max: artifactRange[1] } : transcendReward ? transcendReward.stone : EQUIPMENT_DISASSEMBLE_REWARD[equipment.rarity];
        if (!rewardRange) return { error: '❌ 분해할 수 없는 등급(' + equipment.rarity + ')이 포함되어 있습니다: [' + number + ']' };
        entries.push({ number, entry, type, equipment, rewardRange, fragmentRange: transcendReward && transcendReward.fragment });
    }
    return { numbers, entries };
}

function getDisassemblePreviewData(user, numberArgs) {
    const parsed = parseDisassembleSelection(user, numberArgs);
    if (parsed.error) return { error: parsed.error };
    const rewards = new Map();
    const add = (name, min, max = min) => {
        if (!max) return;
        const current = rewards.get(name) || { name, min: 0, max: 0 };
        current.min += min; current.max += max;
        rewards.set(name, current);
    };
    parsed.entries.forEach(e => {
        const range = e.equipment.rarity === '초월' ? e.rewardRange : getDisassembleRewardRange(e.rewardRange, e.type);
        add(e.type === 'artifact' ? '아티팩트 재료' : '강화석', range.min, range.max);
        if (e.fragmentRange) add('초월 조각', e.fragmentRange.min, e.fragmentRange.max);
        add('검은 불', getSupportDisassembleBlackFireCount(e.equipment, e.type));
        add('어둠 조각', getDarkPieceDisassembleCount(e.equipment));
    });
    return { numbers: parsed.numbers, rewards: [...rewards.values()] };
}

function formatDisassemblePreview(user, numberArgs) {
    const parsed = parseDisassembleSelection(user, numberArgs);
    if (parsed.error) { user.pendingAction = null; return parsed.error; }
    user.pendingAction = { type: '장비분해', numbers: parsed.numbers };
    const lines = ['[ 장비 분해 ]'];
    let minTotal = 0;
    let maxTotal = 0;
    let blackFireTotal = 0;
    let darkPieceTotal = 0;
    let fragmentMinTotal = 0;
    let fragmentMaxTotal = 0;
    let artifactMin = 0, artifactMax = 0;
    const equipmentLines = [];
    parsed.entries.forEach(e => {
        const lvl = Number(e.entry.equip.level || 0);
        const range = e.equipment.rarity == '초월' ? e.rewardRange : getDisassembleRewardRange(e.rewardRange, e.type);
        const blackFire = getSupportDisassembleBlackFireCount(e.equipment, e.type);
        const darkPiece = getDarkPieceDisassembleCount(e.equipment);
        equipmentLines.push('- <' + getEquipmentRarityLabel(e.equipment, e.entry.equip) + '> ' + getEquipmentDisplayName(e.equipment, e.entry.equip) + (lvl > 0 ? ' +' + lvl : '') + ' (' + (e.type === 'artifact' ? '아티팩트 재료 ' : '강화석 ') + comma(range.min) + '~' + comma(range.max) + (e.fragmentRange ? ', 초월 조각 ' + comma(e.fragmentRange.min) + '~' + comma(e.fragmentRange.max) : '') + (blackFire > 0 ? ', 검은 불 ' + comma(blackFire) : '') + (darkPiece > 0 ? ', 어둠 조각 ' + comma(darkPiece) : '') + ')');
        if (e.type === 'artifact') { artifactMin += range.min; artifactMax += range.max; }
        else { minTotal += range.min; maxTotal += range.max; }
        blackFireTotal += blackFire;
        darkPieceTotal += darkPiece;
        if (e.fragmentRange) { fragmentMinTotal += e.fragmentRange.min; fragmentMaxTotal += e.fragmentRange.max; }
    });
    pushLimitedEquipmentLines(lines, equipmentLines);
    lines.push('', '[ 예상 획득 ]');
    if (maxTotal > 0) lines.push('- 강화석 ' + comma(minTotal) + ' ~ ' + comma(maxTotal));
    if (artifactMax > 0) lines.push('- 아티팩트 재료 ' + comma(artifactMin) + ' ~ ' + comma(artifactMax));
    if (fragmentMaxTotal > 0) lines.push('- 초월 조각 ' + comma(fragmentMinTotal) + ' ~ ' + comma(fragmentMaxTotal));
    if (blackFireTotal > 0) lines.push('- 검은 불 x' + comma(blackFireTotal));
    if (darkPieceTotal > 0) lines.push('- 어둠 조각 x' + comma(darkPieceTotal));
    lines.push('', '분해하시겠습니까?', '/RPGenius 분해확인');
    return lines.join('\n');
}

function runDisassemble(user) {
    const pending = user.pendingAction;
    if (!pending || pending.type != '장비분해') return '❌ 진행 중인 분해 작업이 없습니다.';
    user.pendingAction = null;
    const parsed = parseDisassembleSelection(user, pending.numbers);
    if (parsed.error) return parsed.error;
    const entries = parsed.entries.slice().sort((a, b) => b.entry.index - a.entry.index);
    const blackFireItemId = entries.some(e => getSupportDisassembleBlackFireCount(e.equipment, e.type) > 0) ? getBlackFireItemId() : -1;
    if (entries.some(e => getSupportDisassembleBlackFireCount(e.equipment, e.type) > 0) && blackFireItemId == -1) return '❌ 검은 불 아이템 데이터를 찾을 수 없습니다.';
    const darkPieceItemId = entries.some(e => getDarkPieceDisassembleCount(e.equipment) > 0) ? getItemIdByName('어둠 조각') : -1;
    if (entries.some(e => getDarkPieceDisassembleCount(e.equipment) > 0) && darkPieceItemId == -1) return '❌ 어둠 조각 아이템 데이터를 찾을 수 없습니다.';
    let totalStone = 0;
    let totalBlackFire = 0;
    let totalDarkPiece = 0;
    let totalTranscendFragment = 0;
    let totalArtifactMaterial = 0;
    const artifactMaterialId = entries.some(e => e.type === 'artifact') ? getItemIdByName('아티팩트 재료') : -1;
    if (entries.some(e => e.type === 'artifact') && artifactMaterialId < 0) return '❌ 아티팩트 재료 운영 정의가 없습니다.';
    const dismantledLines = [];
    entries.forEach(e => {
        const stone = e.equipment.rarity == '초월' ? randomInt(e.rewardRange.min, e.rewardRange.max) : getDisassembleStoneAmount(e.rewardRange, e.type);
        const blackFire = getSupportDisassembleBlackFireCount(e.equipment, e.type);
        const darkPiece = getDarkPieceDisassembleCount(e.equipment);
        if (e.type === 'artifact') totalArtifactMaterial += stone; else totalStone += stone;
        totalBlackFire += blackFire;
        totalDarkPiece += darkPiece;
        const transcendFragment = e.fragmentRange ? randomInt(e.fragmentRange.min, e.fragmentRange.max) : 0;
        totalTranscendFragment += transcendFragment;
        user.inventory.equipment.splice(e.entry.index, 1);
        const lvl = Number(e.entry.equip.level || 0);
        dismantledLines.push('- <' + getEquipmentRarityLabel(e.equipment, e.entry.equip) + '> ' + getEquipmentDisplayName(e.equipment, e.entry.equip) + (lvl > 0 ? ' +' + lvl : '') + ' → ' + (e.type === 'artifact' ? '아티팩트 재료 x' : '강화석 x') + comma(stone) + (transcendFragment > 0 ? ', 초월 조각 x' + comma(transcendFragment) : '') + (blackFire > 0 ? ', 검은 불 x' + comma(blackFire) : '') + (darkPiece > 0 ? ', 어둠 조각 x' + comma(darkPiece) : ''));
    });
    if (totalArtifactMaterial > 0) addInventoryItem(user, artifactMaterialId, totalArtifactMaterial);
    if (totalStone > 0) addInventoryItem(user, EQUIPMENT_STONE_ITEM_ID, totalStone);
    if (totalBlackFire > 0) addInventoryItem(user, blackFireItemId, totalBlackFire);
    if (totalDarkPiece > 0) addInventoryItem(user, darkPieceItemId, totalDarkPiece);
    if (totalTranscendFragment > 0) addInventoryItem(user, getItemIdByName('초월 조각'), totalTranscendFragment);
    const lines = ['✅ 장비 ' + comma(entries.length) + '개를 분해했습니다.', '', '[ 분해 장비 ]'];
    pushLimitedEquipmentLines(lines, dismantledLines);
    lines.push('', '[ 획득 결과 ]');
    if (totalStone > 0) lines.push('- 강화석 x' + comma(totalStone));
    if (totalArtifactMaterial > 0) lines.push('- 아티팩트 재료 x' + comma(totalArtifactMaterial));
    if (totalTranscendFragment > 0) lines.push('- 초월 조각 x' + comma(totalTranscendFragment));
    if (totalBlackFire > 0) lines.push('- 검은 불 x' + comma(totalBlackFire));
    if (totalDarkPiece > 0) lines.push('- 어둠 조각 x' + comma(totalDarkPiece));
    return lines.join('\n');
}

function formatBulkDisassemblePreview(user, rarityArg, countArg) {
    const rarity = String(rarityArg || '').trim();
    if (!rarity) return '❌ /RPGenius 일괄분해 [등급] <갯수>';
    if (!EQUIPMENT_DISASSEMBLE_REWARD[rarity]) return '❌ 분해할 수 없는 등급입니다: ' + rarity;
    let count = null;
    if (countArg != null && countArg !== '') {
        count = Number(countArg);
        if (!Number.isInteger(count) || count < 1) return '❌ 갯수는 1 이상의 정수여야 합니다.';
    }
    const all = getAllUserEquipments(user);
    const eligibleNumbers = [];
    all.forEach((entry, i) => {
        if (entry.source != 'inventory') return;
        if (entry.equip.locked) return;
        const type = entry.equip.type || entry.type;
        const equipment = getEquipmentData(type, entry.equip.id);
        if (!equipment || equipment.rarity != rarity) return;
        eligibleNumbers.push(i + 1);
    });
    if (eligibleNumbers.length == 0) return '❌ 분해 가능한 ' + rarity + ' 등급 장비가 없습니다.';
    const finalCount = count == null ? eligibleNumbers.length : Math.min(count, eligibleNumbers.length);
    return formatDisassemblePreview(user, eligibleNumbers.slice(0, finalCount));
}

function toggleEquipmentLock(user, numberArg) {
    const selected = getEquipmentByNumber(user, numberArg);
    if (!selected) return '❌ 존재하지 않는 장비 번호입니다.';
    const type = selected.equip.type || selected.type;
    const equipment = getEquipmentData(type, selected.equip.id);
    if (!equipment) return '❌ 잘못된 장비 데이터입니다.';
    selected.equip.locked = !selected.equip.locked;
    const lvl = Number(selected.equip.level || 0);
    const status = selected.equip.locked ? '🔒 잠금' : '🔓 잠금 해제';
    return '✅ <' + equipment.rarity + '> ' + getEquipmentDisplayName(equipment, selected.equip) + (lvl > 0 ? ' +' + lvl : '') + ' ' + status;
}

function formatUpgradeRatePercent(value) {
    return Math.round(Number(value || 0) * 1000) / 10 + '%';
}

function formatEquipmentUpgradePreview(user, numberArg, options) {
    const selected = getEquipmentByNumber(user, numberArg);
    if (!selected) return '❌ 존재하지 않는 장비 번호입니다.';
    if (selected.equip.locked) return '❌ 잠긴 장비는 강화할 수 없습니다. (/RPGenius 잠금 ' + numberArg + ')';
    const type = selected.equip.type || selected.type;
    const equipment = getEquipmentData(type, selected.equip.id);
    if (!equipment) return '❌ 잘못된 장비 데이터입니다.';
    if (!Array.isArray(equipment.upgrade) || equipment.upgrade.length == 0) return '❌ 강화할 수 없는 장비입니다.';
    const level = Number(selected.equip.level || 0);
    const maxLevel = getEquipmentMaxLevel(equipment);
    if (level >= maxLevel) return '❌ 이미 최대 강화 단계입니다.';

    const nextLevel = level + 1;
    const currentStats = getEquipmentStatsAtLevel(equipment, level);
    const nextStats = getEquipmentStatsAtLevel(equipment, nextLevel);
    const currentPlus = getEquipmentPlusStatsAtLevel(equipment, level);
    const nextPlus = getEquipmentPlusStatsAtLevel(equipment, nextLevel);
    const rolled = selected.equip && selected.equip.rolled;
    if (rolled) {
        const curResolved = resolveRolledStats(equipment, level, rolled);
        const nxtResolved = resolveRolledStats(equipment, nextLevel, rolled);
        addStats(currentStats, curResolved.stat);
        addStats(nextStats, nxtResolved.stat);
        addStats(currentPlus, curResolved.plusStat);
        addStats(nextPlus, nxtResolved.plusStat);
    }
    const statNames = {
        atk: '공격력', pnt: '방어 관통력', def: '방어력', hp: '체력', mp: 'MP', mental: '최대 정신력', plusGold: '처치 당 골드',
        crit: '치명타 확률', critMul: '치명타 피해량', critDef: '치명타 피해 감소율',
        cmb: '연격 확률', maxCmb: '추가 공격 횟수',
        skillCooldown: '스킬 쿨타임', skillTrueDmg: '스킬 사용 시 추가 고정 피해',
        fireAtk: '[화]속성 강화', waterAtk: '[수]속성 강화', lightAtk: '[명]속성 강화', darkAtk: '[암]속성 강화',
        fireRes: '[화]속성 저항', waterRes: '[수]속성 저항', lightRes: '[명]속성 저항', darkRes: '[암]속성 저항',
        allElementAtk: '모든 속성 강화', allElementRes: '모든 속성 저항',
        attackBuffEfficiency: '공격력 증가 효과 효율', shieldEfficiency: '보호막 효율',
        ultimateCooldownFlat: '궁극기 쿨타임 감소', burnDurationFlat: '화상 지속시간',
        critLightBonus: '치명타 시 명속성 추가 피해', nonCritLightBonus: '비치명타 시 명속성 추가 피해',
        manaAmplifierFinalAtk: 'MP 20% 초과 시 공격력', equipmentEffectDurationFlat: '장비 효과 지속시간',
        partyAllElementAtk: '파티원 모든 속성 강화', comboCritMul: '연격 추가 타격 치명타 피해',
        comboDamage: '연격 추가 타격 피해', comboLastCrit: '최대 연격 마지막 타격 치명타 확정',
        comboLastCritMul: '최대 연격 마지막 타격 치명타 피해',
        atkDefReduce: '공격 시 5초간 방어력 감소'
    };
    const plusStatNames = {
        wonyoddiShieldChance: '각성 패시브 보호막 획득 확률',
        atk: '최종 공격력', def: '최종 방어력', hp: '최종 체력', mp: '최종 MP',
        pnt: '방어력 관통',
        gold: '골드 획득량', potion: '물약 효율', recoveryEfficiency: '회복 효율', afterBasic: '일반 공격 피해',
        avd: '회피 확률', afterSkill: '스킬 공격 피해',
        '000': '공격 시 10/100/1000 추가 피해 확률', exp: '경험치 획득량',
        finalAtk: '최종 공격력', eliteDmg: '엘리트 몬스터 대상 추가 피해', mpReduce: 'MP 소모량',
        itemDropChance: '아이템 획득 확률', crit: '치명타 확률',
        critMul: '치명타 피해량', critDef: '치명타 피해 감소율', cmb: '연격 확률',
        maxCmb: '추가 공격 횟수', skillCooldown: '스킬 쿨타임',
        skillTrueDmg: '스킬 사용 시 추가 고정 피해',
        takenDamage: '받는 피해 증가', damageBonus: '일반 몬스터에게 주는 피해 증가',
        finalDamage: '최종 피해', extraDamage: '추가 피해', nonElementDamage: '[무]속성 공격 피해',
        ultimateDamage: '궁극기 스킬 피해', elementalExtraDamage: '속성 공격 추가 피해',
        burnDamage: '화상 피해', lightFinalDamage: '명속성 공격 최종 피해',
        cooldown: '쿨타임 감소',
        dotDamage: '지속 피해', waldolandDmg: "'월도랜드' 필드 공격 시 추가 피해",
        butagamePartyQuestDmg: "'부타게임' 파티 퀘스트 내 추가 피해"
    };
    const rates = getEquipmentUpgradeRates(type, level);
    const cost = applyBlessingEnhancementDiscount(user, getEquipmentUpgradeCost(equipment, type, level));
    const isFreeUpgrade = options && options.free;
    const stoneItemId = Number.isInteger(cost.stoneItemId) && cost.stoneItemId >= 0 ? cost.stoneItemId : EQUIPMENT_STONE_ITEM_ID;
    const stoneCount = getInventoryItemCount(user, stoneItemId);
    const hasStone = stoneCount >= cost.stone;
    const hasGold = Number(user.gold || 0) >= cost.gold;
    const lines = ['⚒️ ' + getEquipmentDisplayName(equipment, selected.equip) + ' +' + level + ' -> +' + nextLevel];
    Object.keys(statNames).forEach(key => {
        if (Number(currentStats[key] || 0) != Number(nextStats[key] || 0)) lines.push('- ' + statNames[key] + ' ' + formatStatValue(key, currentStats[key] || 0).replace(/^\+/, '') + ' -> ' + formatStatValue(key, nextStats[key] || 0).replace(/^\+/, ''));
    });
    Object.keys(plusStatNames).forEach(key => {
        if (Number(currentPlus[key] || 0) != Number(nextPlus[key] || 0)) lines.push('- ' + plusStatNames[key] + ' ' + formatPlusStatValue(key, currentPlus[key] || 0).replace(/^\+/, '') + ' -> ' + formatPlusStatValue(key, nextPlus[key] || 0).replace(/^\+/, ''));
    });
    if (type == 'support') {
        const curDyn = getEquipmentDynamicBonusAtLevel(equipment, level);
        const nextDyn = getEquipmentDynamicBonusAtLevel(equipment, nextLevel);
        const stars = new Set([...Object.keys(curDyn), ...Object.keys(nextDyn)]);
        Array.from(stars).sort((a, b) => Number(a) - Number(b)).forEach(starKey => {
            const cur = curDyn[starKey] || { stat: {}, plusStat: {} };
            const nxt = nextDyn[starKey] || { stat: {}, plusStat: {} };
            const statKeys = new Set([...Object.keys(cur.stat || {}), ...Object.keys(nxt.stat || {})]);
            statKeys.forEach(k => {
                const a = Number((cur.stat || {})[k] || 0);
                const b = Number((nxt.stat || {})[k] || 0);
                if (a != b) lines.push('- [' + (Number(starKey) + 1) + '성] ' + (SUPPORT_STAT_LABELS[k] || k) + ' ' + formatStatValue(k, a).replace(/^\+/, '') + ' -> ' + formatStatValue(k, b).replace(/^\+/, ''));
            });
            const plusKeys = new Set([...Object.keys(cur.plusStat || {}), ...Object.keys(nxt.plusStat || {})]);
            plusKeys.forEach(k => {
                const a = Number((cur.plusStat || {})[k] || 0);
                const b = Number((nxt.plusStat || {})[k] || 0);
                if (a != b) lines.push('- [' + (Number(starKey) + 1) + '성] ' + (SUPPORT_PLUS_STAT_LABELS[k] || k) + ' ' + formatPlusStatValue(k, a).replace(/^\+/, '') + ' -> ' + formatPlusStatValue(k, b).replace(/^\+/, ''));
            });
        });
    }
    lines.push('', '[ 강화 확률 ]');
    lines.push('⏫ 대성공 ' + formatUpgradeRatePercent(rates.great));
    lines.push('🔼 성공 ' + formatUpgradeRatePercent(rates.success));
    lines.push('🔽 하락 ' + formatUpgradeRatePercent(rates.down));
    lines.push('💥 파괴 ' + formatUpgradeRatePercent(rates.reset));
    if (isFreeUpgrade) {
        lines.push('', '✨ 유생의 강화기 효과가 적용됩니다.');
    } else {
        lines.push('', '[ 필요 재료 ]');
        if (cost.discountRate > 0) lines.push('- 축복 할인 ' + Math.round(cost.discountRate * 100) + '% 적용');
        lines.push((hasStone ? '✅ ' : '❌ ') + (cost.stoneName || '강화석') + ' x' + comma(cost.stone));
        lines.push((hasGold ? '✅ ' : '❌ ') + '🪙 ' + comma(cost.gold));
    }
    if (getInventoryItemCount(user, EQUIPMENT_BLESSED_PROTECT_ITEM_ID) > 0) lines.push('', '🛡️ 축복받은 장비 보호권 보유\n- 파괴/하락 시 유지');
    else if (getInventoryItemCount(user, EQUIPMENT_ADVANCED_PROTECT_ITEM_ID) > 0) lines.push('', '🛡️ 고급 장비 보호권 보유\n- 파괴 시 유지');
    else if (getInventoryItemCount(user, EQUIPMENT_PROTECT_ITEM_ID) > 0) lines.push('', '🛡️ 장비 보호권 보유\n- 파괴 시 0강 초기화');
    if (!isFreeUpgrade && (!hasStone || !hasGold)) {
        user.pendingAction = null;
        lines.push('', '❌ 재료가 부족합니다!');
    } else {
        const pending = {
            type: '장비강화',
            number: Number(numberArg),
            equipmentType: type,
            free: !!isFreeUpgrade
        };
        if (options && typeof options.consumedItemId != 'undefined') pending.consumedItemId = options.consumedItemId;
        if (options && typeof options.consumedItemCount != 'undefined') pending.consumedItemCount = options.consumedItemCount;
        user.pendingAction = pending;
        lines.push('', '/RPGenius 강화');
    }
    return lines.join('\n');
}

function runEquipmentUpgrade(user) {
    const resources = paradise.getResources(user);
    const pending = user.pendingAction;
    if (!pending || pending.type != '장비강화') return '❌ 진행 중인 장비 강화가 없습니다.';
    const selected = getEquipmentByNumber(user, pending.number);
    if (!selected) {
        user.pendingAction = null;
        return '❌ 강화할 장비를 찾을 수 없습니다.';
    }
    const type = selected.equip.type || selected.type;
    const equipment = getEquipmentData(type, selected.equip.id);
    const level = Number(selected.equip.level || 0);
    const maxLevel = getEquipmentMaxLevel(equipment);
    if (!equipment || maxLevel == 0 || level >= maxLevel) {
        user.pendingAction = null;
        return '❌ 강화할 수 없는 장비입니다.';
    }
    const cost = applyBlessingEnhancementDiscount(user, getEquipmentUpgradeCost(equipment, type, level));
    const isFreeUpgrade = !!pending.free;
    const stoneItemId = Number.isInteger(cost.stoneItemId) && cost.stoneItemId >= 0 ? cost.stoneItemId : EQUIPMENT_STONE_ITEM_ID;
    if (!isFreeUpgrade && (getInventoryItemCount(user, stoneItemId) < cost.stone || Number(user.gold || 0) < cost.gold)) {
        user.pendingAction = null;
        return '❌ 재료가 부족합니다!';
    }
    if (!isFreeUpgrade) {
        removeInventoryItem(user, stoneItemId, cost.stone);
        user.gold = Number(user.gold || 0) - cost.gold;
    }
    const rates = getEquipmentUpgradeRates(type, level);
    const roll = Math.random();
    let result = 'destroy';
    if (roll < rates.great) result = 'great';
    else if (roll < rates.great + rates.success) result = 'success';
    else if (roll < rates.great + rates.success + rates.down) result = 'down';
    const before = level;
    let protectedResult = null;
    if (result == 'great') selected.equip.level = Math.min(maxLevel, level + 2);
    if (result == 'success') selected.equip.level = Math.min(maxLevel, level + 1);
    if (result == 'great' || result == 'success') recordEnhanceSuccess(user, Number(selected.equip.level || 0));
    const protectLevel = pending.protectLevel; // 'none'|'basic'|'advanced'|'blessed'|undefined(auto)
    const tryUse = id => { if (getInventoryItemCount(user, id) > 0) { removeInventoryItem(user, id, 1); return true; } return false; };
    const wantLevel = lvl => !protectLevel || protectLevel === lvl; // auto or exact match
    if (result == 'down') {
        if (wantLevel('blessed') && tryUse(EQUIPMENT_BLESSED_PROTECT_ITEM_ID)) {
            selected.equip.level = level;
            protectedResult = 'blessedDown';
        } else {
            selected.equip.level = Math.max(0, level - 1);
        }
    }
    if (result == 'destroy') {
        let didProtect = false;
        if (!didProtect && wantLevel('blessed') && tryUse(EQUIPMENT_BLESSED_PROTECT_ITEM_ID)) {
            selected.equip.level = level; protectedResult = 'blessedDestroy'; didProtect = true;
        }
        if (!didProtect && wantLevel('advanced') && tryUse(EQUIPMENT_ADVANCED_PROTECT_ITEM_ID)) {
            selected.equip.level = level; protectedResult = 'advancedDestroy'; didProtect = true;
        }
        if (!didProtect && wantLevel('basic') && tryUse(EQUIPMENT_PROTECT_ITEM_ID)) {
            selected.equip.level = 0; protectedResult = 'protectDestroy'; didProtect = true;
        }
        if (!didProtect) {
            removeSelectedEquipment(user, selected);
            const stats = calculateUserStats(user);
            resources.hp = Math.min(Number(resources.hp || 0), Number(stats.hp || 0));
            resources.mp = Math.min(Number(resources.mp || 0), Number(stats.mp || 0));
        }
    }
    user.pendingAction = null;
    const messages = {
        great: '🌟 강화 대성공!!',
        success: '✨ 강화 성공!',
        down: '❌ 강화 실패..',
        destroy: '💥 장비가 파괴되었습니다.',
        blessedDown: '🛡️ 축복받은 장비 보호권으로 하락을 막았습니다.',
        blessedDestroy: '🔰 축복받은 장비 보호권으로 파괴를 막았습니다.',
        advancedDestroy: '🛡️ 고급 장비 보호권으로 파괴를 막았습니다.',
        protectDestroy: '🛡️ 장비 보호권으로 파괴를 막고 0강으로 초기화했습니다.'
    };
    const messageKey = protectedResult || result;
    if (result == 'destroy' && !protectedResult) return messages[messageKey] + '\n' + getEquipmentDisplayName(equipment, selected.equip) + ' +' + before + ' -> 파괴';
    return messages[messageKey] + '\n' + getEquipmentDisplayName(equipment, selected.equip) + ' +' + before + ' -> +' + Number(selected.equip.level || 0);
}

function addRewardSummary(summary, key, label, count) {
    if (!summary[key]) summary[key] = { label: label, count: 0 };
    summary[key].count += count;
}

// 보상 요약 1줄 포맷. 포인트는 'NP' 형식으로 표시(예: 100P).
function formatRewardSummaryEntry(key, entry) {
    if (key === 'point') return '- 💰 ' + comma(entry.count) + 'P';
    return '- ' + entry.label + ' x' + comma(entry.count);
}

function randomInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pickPackEntry(pack) {
    const roll = Math.random();
    let current = 0;
    for (const entry of pack) {
        current += Number(entry.roll || 0);
        if (roll <= current) return entry;
    }
    return pack[pack.length - 1];
}

function rollCount(count) {
    if (!count) return 1;
    if (typeof count == 'number') return count;
    return randomInt(Number(count.min || 1), Number(count.max || 1));
}

function grantPackReward(user, reward, summary) {
    const equipments = getDataCache('Equipment', {});
    const count = rollCount(reward.count);
    if (reward.type == '경험치') {
        addExperience(user, count);
        addRewardSummary(summary, 'exp', '경험치', count);
        return;
    }
    if (reward.type == '아이템') {
        grantItemReward(user, reward.item_id, count, summary);
        return;
    }
    if (reward.type == '캐릭터카드') {
        if (!user.inventory) user.inventory = { card: [], item: [], equipment: [] };
        if (!Array.isArray(user.inventory.card)) user.inventory.card = [];
        for (let i = 0; i < count; i++) {
            const card = buildCharacterCardReward(reward);
            if (!card) continue;
            grantCharacterCardReward(user, card, summary);
        }
        return;
    }
    if (reward.type == '아바타') {
        const avatarName = String(reward.fashion || '').trim();
        if (!getAvatarGradeByName(avatarName)) return;
        for (let i = 0; i < count; i++) unlockAvatar(user, avatarName, 0);
        addRewardSummary(summary, 'avatar:' + avatarName, '🧥 ' + avatarName + ' 아바타', count);
        return;
    }
    if (reward.type == '칭호') {
        const title = getTitleById(reward.title_id);
        unlockTitle(user, reward.title_id);
        addRewardSummary(summary, 'title:' + reward.title_id, '🏅 ' + (title ? title.name : '알 수 없는') + ' 칭호', 1);
        return;
    }
    if (reward.type == '골드') {
        user.gold = Number(user.gold || 0) + count;
        addRewardSummary(summary, 'gold', '🪙 골드', count);
        return;
    }
    if (reward.type == '가넷') {
        user.garnet = Number(user.garnet || 0) + count;
        addRewardSummary(summary, 'garnet', '💠 가넷', count);
        return;
    }
    if (reward.type == '마일리지') {
        user.mileage = Number(user.mileage || 0) + count;
        addRewardSummary(summary, 'mileage', 'Ⓜ️ 마일리지', count);
        return;
    }
    if (reward.type == '포인트') {
        user.point = Number(user.point || 0) + count;
        addRewardSummary(summary, 'point', '💰 포인트', count);
        return;
    }
    if (reward.type === '아티팩트') {
        const equipment = getEquipmentData('artifact', reward.artifact_id);
        if (!equipment?.artifact) throw new Error('아티팩트 운영 정의를 확인해주세요.');
        for (let i = 0; i < count; i++) addEquipmentInventory(user, 'artifact', reward.artifact_id);
        addRewardSummary(summary, 'artifact:' + reward.artifact_id, '<' + equipment.rarity + '> ' + equipment.name, count);
        return;
    }
    if (reward.type == '무기') {
        addEquipmentInventory(user, 'weapon', reward.weapon_id);
        const equipment = equipments.weapon && equipments.weapon[reward.weapon_id];
        addRewardSummary(summary, 'weapon:' + reward.weapon_id, equipment ? '<' + equipment.rarity + '> ' + equipment.name : '알 수 없는 무기', 1);
        return;
    }
    if (reward.type == '갑옷') {
        addEquipmentInventory(user, 'armor', reward.armor_id);
        const equipment = equipments.armor && equipments.armor[reward.armor_id];
        addRewardSummary(summary, 'armor:' + reward.armor_id, equipment ? '<' + equipment.rarity + '> ' + equipment.name : '알 수 없는 갑옷', 1);
        return;
    }
    if (reward.type == '장신구') {
        addEquipmentInventory(user, 'accessory', reward.accessory_id);
        const equipment = equipments.accessory && equipments.accessory[reward.accessory_id];
        addRewardSummary(summary, 'accessory:' + reward.accessory_id, equipment ? '<' + equipment.rarity + '> ' + equipment.name : '알 수 없는 장신구', 1);
        return;
    }
    if (reward.type == '보조') {
        addEquipmentInventory(user, 'support', reward.support_id);
        const equipment = equipments.support && equipments.support[reward.support_id];
        addRewardSummary(summary, 'support:' + reward.support_id, equipment ? '<' + equipment.rarity + '> ' + equipment.name : '알 수 없는 보조 장비', 1);
        return;
    }
    if (reward.type == '펫') {
        if (typeof reward.pet_id != 'undefined') {
            const pet = getPetData(reward.pet_id);
            addPetInventory(user, reward.pet_id);
            addRewardSummary(summary, 'pet:' + reward.pet_id, pet ? '<' + pet.rarity + '> ' + pet.name + ' (펫)' : '알 수 없는 펫', 1);
        } else {
            grantRandomPetByRarity(user, reward.rarity, 1, summary);
        }
    }
}

// 봉인된 자물쇠 데이터/팩 컨텍스트를 해석. 실패 시 { error }.
function getLockboxContext() {
    const items = getDataCache('Item', []);
    const itemId = items.findIndex(it => it && it.name === '봉인된 자물쇠');
    const item = items[itemId];
    if (!item || typeof item.pack != 'number') return { error: '봉인된 자물쇠 정보를 찾을 수 없습니다.' };
    const pack = (getDataCache('Pack', []) || [])[item.pack];
    if (!Array.isArray(pack)) return { error: '자물쇠 보상 정보를 찾을 수 없습니다.' };
    return { items, itemId, item, pack };
}

// 개봉 가능 여부 검증(소비 없음). 불가하면 사유 문자열, 가능하면 null 반환.
function getLockboxOpenError(user, count) {
    const opens = Math.max(1, Math.floor(Number(count) || 1));
    const ctx = getLockboxContext();
    if (ctx.error) return ctx.error;
    // 봉인된 자물쇠 아이템 자체는 웹 개봉 시 필요하지 않다 (require 조건만 검사).
    const requirements = Array.isArray(ctx.item.require) ? ctx.item.require : [];
    for (const req of requirements) {
        if (getInventoryItemCount(user, req.id) < Number(req.count || 0) * opens) {
            const reqItem = ctx.items[req.id];
            return (reqItem ? reqItem.name : '필요 아이템') + '가 부족합니다.';
        }
    }
    return null;
}

// 봉인된 자물쇠 개봉. useItem과 달리 개봉(open)·롤(roll) 단위로 결과를 분리해 반환한다. (메인=각 개봉의 첫 롤, 보너스=나머지 롤)
function openSealedLockbox(user, count) {
    const opens = Math.max(1, Math.floor(Number(count) || 1));
    const err = getLockboxOpenError(user, opens);
    if (err) return { error: err };
    const ctx = getLockboxContext();
    const { item, pack } = ctx;
    const requirements = Array.isArray(item.require) ? item.require : [];
    // 봉인된 자물쇠 아이템은 소모하지 않는다 (require 조건만 소모).
    requirements.forEach(req => removeInventoryItem(user, req.id, Number(req.count || 0) * opens));
    const num = Math.max(1, Math.floor(Number(item.num || 1)));
    const result = [];
    for (let o = 0; o < opens; o++) {
        const rollGroups = [];
        for (let r = 0; r < num; r++) {
            const s = {};
            grantPackReward(user, pickPackEntry(pack), s);
            rollGroups.push(Object.keys(s).map(k => ({ key: k, name: s[k].label, count: s[k].count })));
        }
        result.push({ main: rollGroups[0] || [], bonus: rollGroups.slice(1).reduce((a, g) => a.concat(g), []) });
    }
    return { opens: result };
}

function rollCharacterCardPack(pack, useCount) {
    const characterCards = readJson(CHARACTER_CARDS_PATH, []);
    const isJob = pack.type == '전직 캐릭터 카드팩';
    const candidateIds = characterCards.map((_, i) => i).filter(i => isJob ? hasJobClass(i) : true);
    if (candidateIds.length == 0) return [];
    const minStar = Number(pack.range && pack.range.min || 1);
    const maxStar = Number(pack.range && pack.range.max || minStar);
    const cards = [];
    for (let i = 0; i < useCount; i++) {
        const id = candidateIds[randomInt(0, candidateIds.length - 1)];
        const star = randomInt(minStar, maxStar) - 1;
        const card = { id: id, star: star, type: isJob ? '전직' : '일반' };
        applyPackSkinToCard(card, pack.skin);
        cards.push({ card });
    }
    return cards;
}

// 아이템 한 개의 결과를 먼저 확정해 카드 공간을 검사한다. 지급할 때는 다시 추첨하지 않는다.
function rollItemPackRewards(item, count) {
    if (item.pack && typeof item.pack == 'object') return rollCharacterCardPack(item.pack, count);
    const entries = getDataCache(item.type == '번들' ? 'Bundle' : 'Pack', [])[item.pack];
    const rewards = [];
    for (let i = 0; i < count; i++) {
        if (item.type == '번들') entries.forEach(entry => rewards.push(...rollPackReward(entry)));
        else for (let j = 0; j < Number(item.num || 1); j++) rewards.push(...rollPackReward(pickPackEntry(entries)));
    }
    return rewards;
}

function rollPackReward(reward) {
    const count = rollCount(reward.count);
    if (reward.type == '아이템' && isCardPackItem(reward.item_id)) {
        return rollItemPackRewards(getDataCache('Item', [])[reward.item_id], count);
    }
    if (reward.type == '캐릭터카드') {
        const cards = [];
        for (let i = 0; i < count; i++) {
            const card = buildCharacterCardReward(reward);
            if (card) cards.push({ card });
        }
        return cards;
    }
    return [{ reward: { ...reward, count } }];
}

function grantRolledPackRewards(user, rewards, summary) {
    rewards.forEach(reward => {
        if (reward.card) grantCharacterCardReward(user, reward.card, summary);
        else grantPackReward(user, reward.reward, summary);
    });
}

function grantEquipmentBox(user, pack, useCount, summary) {
    const equipments = getDataCache('Equipment', {});
    const rarity = String(pack && pack.rarity || '').trim();
    const candidates = [];
    [
        { type: 'weapon', key: 'weapon' },
        { type: 'hat', key: 'hat' },
        { type: 'armor', key: 'armor' },
        { type: 'pants', key: 'pants' },
        { type: 'shoes', key: 'shoes' },
        { type: 'accessory', key: 'accessory' }
    ].forEach(group => {
        (equipments[group.key] || []).forEach((equipment, id) => {
            if (['유니크', '레전더리'].includes(rarity) && equipment && equipment.isRaid === true) return;
            if (rarity === '초월' && equipment?.requireLevel === 181) return;
            if (equipment && equipment.rarity == rarity) candidates.push({ type: group.type, id, equipment });
        });
    });
    if (candidates.length == 0) return false;
    for (let i = 0; i < useCount; i++) {
        const selected = candidates[randomInt(0, candidates.length - 1)];
        addEquipmentInventory(user, selected.type, selected.id);
        addRewardSummary(summary, selected.type + ':' + selected.id, '<' + selected.equipment.rarity + '> ' + selected.equipment.name, 1);
    }
    return true;
}

function grantSupportEquipmentBox(user, pack, useCount, summary) {
    const equipments = getDataCache('Equipment', {});
    const rarity = String(pack && pack.rarity || '').trim();
    const candidates = [];
    (equipments.support || []).forEach((equipment, id) => {
        if (rarity === '초월' && equipment?.requireLevel === 181) return;
        if (equipment && equipment.rarity == rarity) candidates.push({ type: 'support', id, equipment });
    });
    if (candidates.length == 0) return false;
    for (let i = 0; i < useCount; i++) {
        const selected = candidates[randomInt(0, candidates.length - 1)];
        addEquipmentInventory(user, selected.type, selected.id);
        addRewardSummary(summary, selected.type + ':' + selected.id, '<' + selected.equipment.rarity + '> ' + selected.equipment.name, 1);
    }
    return true;
}

async function useCoupon(user, codeArg) {
    const code = String(codeArg || '').trim();
    if (!code) return '❌ /RPGenius 쿠폰 [코드]';
    const coupons = getDataCache('Coupon', []);
    const coupon = coupons.find(data => String(data.code || '').toUpperCase() == code.toUpperCase());
    if (!coupon) return '❌ 존재하지 않는 쿠폰입니다.';
    if (coupon.expired_At != null && Date.now() > Number(new Date(coupon.expired_At).getTime() || 0)) return '❌ 만료된 쿠폰입니다.';
    if (!Array.isArray(user.usedCoupons)) user.usedCoupons = [];
    if (user.usedCoupons.includes(coupon.code)) return '❌ 이미 사용한 쿠폰입니다.';
    const maxUse = Number(coupon.maxUse || 0);
    if (maxUse > 0 && Number(coupon.usedCount || 0) >= maxUse) return '❌ 사용 가능 횟수를 모두 소진한 쿠폰입니다.';
    const summary = {};
    (coupon.reward || []).forEach(reward => grantPackReward(user, reward, summary));
    user.usedCoupons.push(coupon.code);
    coupon.usedCount = Number(coupon.usedCount || 0) + 1;
    try {
        await saveRpgeniusDataEntry('Coupon', coupons);
    } catch (e) {
        console.error('쿠폰 사용 횟수 저장 실패:', e);
    }
    const lines = ['✅ 쿠폰 보상을 획득했습니다.', '[ 획득 결과 ]'];
    Object.keys(summary).forEach(key => lines.push(formatRewardSummaryEntry(key, summary[key])));
    return lines.join('\n');
}

function applyUseFunc(user, func, useCount, resultLines) {
    const resources = paradise.getResources(user);
    const stats = calculateUserStats(user);
    const potionMul = 1 + Number(stats.potion || 0);
    if (func.type == '체력회복') {
        const maxHp = Number(stats.hp || 0);
        const before = typeof resources.hp == 'undefined' ? maxHp : Number(resources.hp || 0);
        const amount = applyRecoveryEfficiency(Number(func.amount || 0) * potionMul, user, stats) * useCount;
        resources.hp = Math.min(maxHp, before + amount);
        resultLines.push('- HP +' + comma(resources.hp - before) + ' (' + comma(resources.hp) + '/' + comma(maxHp) + ')');
        return;
    }
    if (func.type == '마나회복') {
        const maxMp = Number(stats.mp || 0);
        const before = typeof resources.mp == 'undefined' ? maxMp : Number(resources.mp || 0);
        const amount = applyRecoveryEfficiency(Number(func.amount || 0) * potionMul, user, stats) * useCount;
        resources.mp = Math.min(maxMp, before + amount);
        resultLines.push('- MP +' + comma(resources.mp - before) + ' (' + comma(resources.mp) + '/' + comma(maxMp) + ')');
        return;
    }
    if (func.type == '체력회복%') {
        const maxHp = Number(stats.hp || 0);
        const before = typeof resources.hp == 'undefined' ? maxHp : Number(resources.hp || 0);
        const amount = applyRecoveryEfficiency(maxHp * Number(func.amount || 0) * potionMul, user, stats) * useCount;
        resources.hp = Math.min(maxHp, before + amount);
        resultLines.push('- HP +' + comma(resources.hp - before) + ' (' + comma(resources.hp) + '/' + comma(maxHp) + ')');
        return;
    }
    if (func.type == '마나회복%') {
        const maxMp = Number(stats.mp || 0);
        const before = typeof resources.mp == 'undefined' ? maxMp : Number(resources.mp || 0);
        const amount = applyRecoveryEfficiency(maxMp * Number(func.amount || 0) * potionMul, user, stats) * useCount;
        resources.mp = Math.min(maxMp, before + amount);
        resultLines.push('- MP +' + comma(resources.mp - before) + ' (' + comma(resources.mp) + '/' + comma(maxMp) + ')');
        return;
    }
    if (func.type == '경험치획득') {
        const amount = applyLowLevelExpBonus(user, applyPrestigeExpBonus(user, Number(func.amount || 0) * useCount));
        const levelUps = addExperience(user, amount);
        resultLines.push('- XP +' + comma(amount));
        if (levelUps > 0) resultLines.push('- 레벨업! Lv. ' + user.level);
        return;
    }
    if (func.type == '최종공격력비약') {
        applyPotionBuff(user, 'battleCryPotion', Number(func.amount || 0), Number(func.duration || 0), '공격력', resultLines);
        return;
    }
    if (func.type == '경험치비약') {
        applyPotionBuff(user, 'expPotion', Number(func.amount || 0), Number(func.duration || 0), '경험치 획득량', resultLines);
        return;
    }
    if (func.type == '골드비약') {
        applyPotionBuff(user, 'goldPotion', Number(func.amount || 0), Number(func.duration || 0), '골드 획득량', resultLines);
        return;
    }
}

const pendingSongpyeonSaves = new Map();
async function useSongpyeon(user, countArg) {
    const key = user.name;
    if (yutInventoryLocks.has(key)) return '❌ 윷 또는 송편을 처리하고 있습니다. 잠시 후 다시 시도해주세요.';
    yutInventoryLocks.add(key);
    try {
        const current = await getRPGUserByName(key);
        if (!current) return '❌ 유저 정보를 찾을 수 없습니다.';
        let message = pendingSongpyeonSaves.get(key);
        if (!message) {
            const count = countArg == null || countArg === '' ? 1 : Number(countArg);
            if (!Number.isSafeInteger(count) || count < 1) return '❌ 갯수는 1 이상의 정수여야 합니다.';
            const items = getDataCache('Item', []);
            const id = items.findIndex(item => item && item.name === '송편' && item.use === '송편');
            const item = items[id], guaranteed = item && item.guaranteed, choices = item && item.choices;
            const range = guaranteed && guaranteed.count;
            const yutId = guaranteed ? items.findIndex(it => it && it.name === guaranteed.name) : -1;
            const choiceIds = Array.isArray(choices) ? choices.map(choice => items.findIndex(it => it && it.name === choice?.name)) : [];
            if (yutId < 0 ||
                !range || !Number.isSafeInteger(range.min) || !Number.isSafeInteger(range.max) || range.min < 1 || range.max < range.min ||
                !Array.isArray(choices) || choices.length === 0 || choices.some((choice, i) => choiceIds[i] < 0 || !Number.isSafeInteger(choice.count) || choice.count < 1)) {
                return '❌ 송편 보상 정보가 올바르지 않습니다. 아이템은 소모되지 않았습니다.';
            }
            if (getInventoryItemCount(current, id) < count) return '❌ 아이템이 부족합니다.';
            const summary = {};
            removeInventoryItem(current, id, count);
            for (let i = 0; i < count; i++) {
                grantPackReward(current, { type: '아이템', item_id: yutId, count: range }, summary);
                const pick = randomInt(0, choices.length - 1);
                grantPackReward(current, { type: '아이템', item_id: choiceIds[pick], count: choices[pick].count }, summary);
            }
            message = ['✅ 송편 x' + comma(count) + ' 사용', '[ 획득 결과 ]', ...Object.keys(summary).map(k => formatRewardSummaryEntry(k, summary[k]))].join('\n');
            // 저장 재시도는 이미 뽑힌 결과를 저장하며 송편을 다시 소모하지 않는다.
            pendingSongpyeonSaves.set(key, message);
        }
        const saved = await current.save();
        user.inventory = current.inventory;
        if (user.__loaded) user.__loaded.inventory = JSON.stringify(current.inventory);
        if (!saved || !saved.success) return '❌ 송편 결과 저장을 확인하지 못했습니다. 다시 사용하면 추가 소모 없이 이전 결과의 저장을 확인합니다.';
        pendingSongpyeonSaves.delete(key);
        return message;
    } finally {
        yutInventoryLocks.delete(key);
    }
}

async function useItem(user, itemName, countArg, options = {}) {
    const items = getDataCache('Item', []);
    const itemId = items.findIndex(item => item.name == itemName);
    const item = items[itemId];
    if (!item) return '❌ 존재하지 않는 아이템입니다.';
    if (item.type === '소모품' && paradise.heavenActive(user)) return '❌ 천상 탐험 중에는 소모품을 사용할 수 없습니다. 탐험을 종료한 뒤 사용해주세요.';
    const resources = paradise.getResources(user);
    if (item.name === '송편' && item.use === '송편') return '❌ 윷놀이 이벤트가 종료되어 송편을 사용할 수 없습니다.';
    if (item.name === '곡괭이 상자 열쇠') return '❌ 포인트 광산 이벤트가 종료되었습니다.';
    if (item.use === '카드선택') return '❌ 웹 인벤토리에서 원하는 카드를 선택해주세요.\nhttps://rpgenius.kro.kr/?tab=inventory';
    if (item.use === '아바타선택') return '❌ 웹 인벤토리에서 원하는 아바타를 선택해주세요.\nhttps://rpgenius.kro.kr/?tab=inventory';
    if (item.name == '봉인된 자물쇠') return '❌ 봉인된 자물쇠는 웹버전에서 이용 가능합니다.\n\nhttps://rpgenius.kro.kr/sealed-lock';
    if (item.use === '바인드큐브') return '❌ 바인드 큐브는 웹 인벤토리의 합성창에서 아바타 2개와 함께 사용해주세요.\n\nhttps://rpgenius.kro.kr/';
    if (!['소모품', '가챠', '번들', '사용', '미끼'].includes(item.type)) return '❌ 사용할 수 없는 아이템입니다.';
    if (item.type == '소모품' && isBlackCurtainHealingBlocked(user) && (item.use_func || []).some(func => /회복/.test(String(func && func.type || '')))) {
        return '❌ 흑막의 저주로 회복할 수 없습니다.';
    }
    if (item.type == '미끼') {
        if (!getBaitDefinition(item.name)) return '❌ 등록되지 않은 미끼입니다.';
        if (user.bait == item.name) return '❌ 이미 사용 중인 미끼입니다.';
        user.bait = item.name;
        await user.save();
        return '✅ 낚시 미끼를 ' + item.name + '(으)로 변경했습니다.';
    }

    let useCount = countArg == null || countArg === '' ? 1 : Number(countArg);
    if (!Number.isInteger(useCount) || useCount < 1) return '❌ 갯수는 1 이상의 정수여야 합니다.';
    if (getInventoryItemCount(user, itemId) < useCount) return '❌ 아이템이 부족합니다.';

    const requestedCount = useCount;
    let rolledRewards = null;
    if (item.type == '번들' || item.type == '가챠' && !['초월상자', '보주상자'].includes(item.use)
        && (typeof item.pack == 'number' || ['캐릭터 카드팩', '전직 캐릭터 카드팩'].includes(item.pack && item.pack.type))) {
        if ((item.type == '번들' || typeof item.pack == 'number') && !Array.isArray(getDataCache(item.type == '번들' ? 'Bundle' : 'Pack', [])[item.pack])) {
            return '❌ 사용할 수 없는 ' + (item.type == '번들' ? '번들' : '가챠') + '입니다.';
        }
        rolledRewards = [];
        let space = getRemainingCardInventorySpace(user);
        useCount = 0;
        for (let i = 0; i < requestedCount; i++) {
            const rewards = rollItemPackRewards(item, 1);
            const cardCount = rewards.filter(reward => reward.card).length;
            if (cardCount > space) break;
            rolledRewards.push(...rewards);
            space -= cardCount;
            useCount++;
        }
        if (useCount == 0) return '❌ 캐릭터 카드 인벤토리 공간이 부족합니다. 아이템은 소모되지 않았습니다.';
    }

    const requirements = item.require || [];
    for (const require of requirements) {
        const requiredCount = Number(require.count || 0) * useCount;
        if (getInventoryItemCount(user, require.id) < requiredCount) {
            const requireItem = items[require.id];
            return '❌ 필요한 아이템이 부족합니다.\n- ' + (requireItem ? requireItem.name : '알 수 없는 아이템') + ' x' + comma(requiredCount);
        }
    }
    if (item.type == '사용') {
        if (item.use === '101레벨점핑' && useCount !== 1) return '❌ 점핑권은 한 번에 1개만 사용할 수 있습니다.';
        if (item.use == '축복사용권' && useCount != 1) return '❌ 한 번에 1개만 사용할 수 있습니다.';
        if (item.use == '축복사용권' && (!BLESSING_DEFINITIONS[item.blessing] || ![1, 7, 30].includes(Number(item.durationDays)))) return '❌ 축복 사용권 정보가 올바르지 않습니다.';
        if (item.use == '변환' && useCount != 1) return '❌ 한 번에 1개만 사용할 수 있습니다.';
        if (item.use == '캐릭터변환' && useCount != 1) return '❌ 한 번에 1개만 사용할 수 있습니다.';
        if (item.use == '만능캐릭터변환' && useCount != 1) return '❌ 한 번에 1개만 사용할 수 있습니다.';
        if (item.use == '전직캐릭터변환' && useCount != 1) return '❌ 한 번에 1개만 사용할 수 있습니다.';
        if (['각성캐릭터변환', '광폭캐릭터변환'].includes(item.use)) {
            const type = item.use.slice(0, 2);
            if (useCount !== 1) return '❌ 한 번에 1개만 사용할 수 있습니다.';
            if (!(user.inventory?.card || []).some(card => card.type === type && Number(card.star || 0) < advancedConvertStarLimit(type, item.can))) return '❌ 변환할 ' + type + ' 카드가 없습니다.';
        }
        if (item.use == '전직프레스티지' && useCount != 1) return '❌ 한 번에 1개만 사용할 수 있습니다.';
        if (itemId == EQUIPMENT_UPGRADER_ITEM_ID && useCount != 1) return '❌ 한 번에 1개만 사용할 수 있습니다.';
        if (item.name == '프레스티지 증표' && useCount != 1) return '❌ 한 번에 1개만 사용할 수 있습니다.';
        if (item.use == '스탯초기화' && useCount != 1) return '❌ 한 번에 1개만 사용할 수 있습니다.';
        if (item.use == '장신구선택권' && useCount != 1) return '❌ 한 번에 1개만 사용할 수 있습니다.';
        if (item.use == '보조장비리롤' && useCount != 1) return '❌ 한 번에 1개만 사용할 수 있습니다.';
        if (item.use == '아티팩트옵션변경' && useCount != 1) return '❌ 한 번에 1개만 사용할 수 있습니다.';
        if (item.use == '잠재능력부여' && useCount != 1) return '❌ 한 번에 1개만 사용할 수 있습니다.';
        if (item.use == '장비강화권' && useCount != 1) return '❌ 한 번에 1개만 사용할 수 있습니다.';
        if (item.use == '영혼석' && useCount != 1) return '❌ 한 번에 1개만 사용할 수 있습니다.';
        if (item.use == '보주' && useCount != 1) return '❌ 한 번에 1개만 사용할 수 있습니다.';
        if (item.use == '보주선택' && useCount != 1) return '❌ 한 번에 1개만 사용할 수 있습니다.';
        if (item.use == '스펙터' && useCount != 1) return '❌ 한 번에 1개만 사용할 수 있습니다.';
        if (item.use == '가위' && useCount != 1) return '❌ 한 번에 1개만 사용할 수 있습니다.';
        if (item.use == '생명수' && useCount != 1) return '❌ 한 번에 1개만 사용할 수 있습니다.';
        if (item.use == '초월업그레이드' && useCount != 1) return '❌ 한 번에 1개만 사용할 수 있습니다.';
        if (item.use == '초월선택' && useCount != 1) return '❌ 한 번에 1개만 사용할 수 있습니다.';
        if (item.use == '아이템선택' && useCount != 1) return '❌ 한 번에 1개만 사용할 수 있습니다.';
        if (item.use == '아이템선택' && getItemChoiceEntries(item.choices).length == 0) return '❌ 교환 목록 정보가 없습니다.';
        if (item.use == '장신구선택권' && !item.rarity) return '❌ 장신구 선택권 등급 정보가 없습니다.';
        if (item.use == '장비강화권' && (!item.ug || !Number(item.ug.level) || !Number(item.ug.roll))) return '❌ 장비 강화권 정보가 없습니다.';
        if (item.use == '영혼석' && (!item.soul || typeof item.soul != 'object')) return '❌ 영혼석 정보가 없습니다.';
        if (item.use == '변환') {
            const characterCards = readJson(CHARACTER_CARDS_PATH, []);
            const charId = Number(item.charId);
            if (!Number.isInteger(charId) || !characterCards[charId]) return '❌ 변환 대상 캐릭터 정보가 없습니다.';
            const cards = user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card : [];
            if (!cards.some(card => Number(card.id) != charId)) return '❌ 변환 가능한 캐릭터 카드가 없습니다.';
        }
        if (item.use != '101레벨점핑' && item.use != '축복사용권' && item.use != '변환' && item.use != '캐릭터변환' && item.use != '만능캐릭터변환' && item.use != '전직캐릭터변환' && item.use != '각성캐릭터변환' && item.use != '광폭캐릭터변환' && item.use != '전직프레스티지' && item.use != '스탯초기화' && item.use != '장신구선택권' && item.use != '보조장비리롤' && item.use != '아티팩트옵션변경' && item.use != '잠재능력부여' && item.use != '장비강화권' && item.use != '영혼석' && item.use != '보주' && item.use != '보주선택' && item.use != '스펙터' && item.use != '가위' && item.use != '생명수' && item.use != '초월업그레이드' && item.use != '초월선택' && item.use != '아이템선택' && itemId != EQUIPMENT_UPGRADER_ITEM_ID && item.name != '프레스티지 증표') return '❌ 사용할 수 없는 아이템입니다.';
    }
    if (item.type == '소모품') {
        for (const func of (item.use_func || [])) {
            if (func.type != '경험치비약' && func.type != '골드비약') continue;
            if (useCount != 1) return '❌ 비약은 한 번에 1개만 사용할 수 있습니다.';
            const field = func.type == '경험치비약' ? 'expPotion' : 'goldPotion';
            const cur = user[field];
            if (cur && Number(cur.expired_at || 0) > Date.now() && Number(func.amount || 0) < Number(cur.amount || 0)) {
                return '❌ 이미 더 높은 효과의 ' + (func.type == '경험치비약' ? '경험치' : '골드') + ' 획득 버프가 적용 중입니다.';
            }
        }
    }

    if (item.type === '사용' && item.use === '아티팩트옵션변경') return startArtifactOptionChange(user, itemId, options.webItemUse);
    removeInventoryItem(user, itemId, useCount);
    requirements.forEach(require => removeInventoryItem(user, require.id, Number(require.count || 0) * useCount));

    const lines = ['✅ ' + item.name + ' x' + comma(useCount) + ' 사용'];
    if (useCount < requestedCount) lines.push('- 카드 인벤토리 공간 부족으로 ' + item.name + ' x' + comma(requestedCount - useCount) + '은(는) 사용하지 않았습니다.');
    if (item.type == '소모품') {
        (item.use_func || []).forEach(func => applyUseFunc(user, func, useCount, lines));
        if (item.use_func?.some(func => cocktail.potionTypes.has(func.type)) && findEquipWithPassiveId(user, cocktail.passiveId) && cocktail.drink(user, useCount)) {
            lines.push('[취함] 15초');
        }
    }
    if (item.type == '가챠') {
        const summary = {};
        if (rolledRewards) {
            grantRolledPackRewards(user, rolledRewards, summary);
        } else if (item.use == '초월상자') {
            const candidates = getTranscendChoiceCandidates();
            if (candidates.length == 0) { addInventoryItem(user, itemId, useCount); return '❌ 초월 장비 데이터가 없어 상자를 반환했습니다.'; }
            for (let i = 0; i < useCount; i++) {
                const picked = candidates[randomInt(0, candidates.length - 1)];
                addEquipmentInventory(user, picked.type, picked.id);
                // item.tradeUsed: 지급 장비의 거래 가능 횟수를 소진 상태(잔여 0)로 만든다
                if (item.tradeUsed) user.inventory.equipment[user.inventory.equipment.length - 1].tradeCount = Number(getEquipmentTradeMax(picked.data) || 0);
                addRewardSummary(summary, picked.type + ':' + picked.id, '<초월 1단계> ' + picked.data.name, 1);
            }
        } else if (item.use == '보주상자') {
            // use:'보주' 아이템 중 균등 랜덤 1개 (파티퀘 '보주랜덤' 보상과 동일 규칙)
            const orbIds = items.map((it, i) => (it && it.use == '보주' ? i : -1)).filter(i => i >= 0);
            if (orbIds.length == 0) { addInventoryItem(user, itemId, useCount); return '❌ 보주 데이터가 없어 상자를 반환했습니다.'; }
            for (let i = 0; i < useCount; i++) {
                const id = orbIds[randomInt(0, orbIds.length - 1)];
                addInventoryItem(user, id, 1);
                addRewardSummary(summary, 'item:' + id, items[id].name, 1);
            }
        } else if (item.pack && item.pack.type == '장비 상자') {
            if (!grantEquipmentBox(user, item.pack, useCount, summary)) return '❌ 사용할 수 없는 장비 상자입니다.';
        } else if (item.pack && item.pack.type == '보조 장비 상자') {
            if (!grantSupportEquipmentBox(user, item.pack, useCount, summary)) return '❌ 사용할 수 없는 보조 장비 상자입니다.';
        } else if (item.pack && item.pack.type == '펫') {
            if (!grantRandomPetByRarity(user, item.pack.rarity, useCount, summary)) return '❌ 해당 등급의 펫이 없습니다.';
        } else {
            return '❌ 사용할 수 없는 가챠입니다.';
        }
        lines.push('[ 획득 결과 ]');
        Object.keys(summary).forEach(key => lines.push(formatRewardSummaryEntry(key, summary[key])));
    }
    if (item.type == '번들') {
        const summary = {};
        grantRolledPackRewards(user, rolledRewards, summary);
        lines.push('[ 획득 결과 ]');
        Object.keys(summary).forEach(key => lines.push(formatRewardSummaryEntry(key, summary[key])));
    }
    if (item.type == '사용') {
        if (item.use === '101레벨점핑') {
            if (user.level >= 101) {
                user.garnet = Number(user.garnet || 0) + 100;
                lines.push('- 100가넷 획득');
            } else {
                let needed = -Number(user.exp || 0);
                for (let level = user.level || 1; level < 101; level++) needed += getMaxExpForLevel(level);
                addExperience(user, needed);
                lines.push('- 101레벨 달성!');
            }
            await commitProtectedUserChange(user, ['inventory', 'level', 'exp', 'statPoint', 'equipments', 'hp', 'mp', 'paradise', 'garnet', 'titles', 'titleProgress']);
            return lines.join('\n');
        }
        if (item.use == '축복사용권') {
            const days = Number(item.durationDays);
            const applied = extendBlessing(user, item.blessing, days * BLESSING_DAY_MS);
            lines.push('- ' + applied.name + ' 이용 기간 +' + days + '일');
            lines.push('- 만료: ' + new Date(applied.expiresAt).toLocaleString('ko-KR'));
        }
        if (item.use == '변환') {
            const charId = Number(item.charId);
            user.pendingAction = { type: '지정캐릭터변환', charId, consumedItemId: itemId, consumedItemCount: useCount };
            lines.push('변환할 캐릭터 카드를 선택해주세요.');
            lines.push('/RPGenius 선택 [카드번호]');
            lines.push('/RPGenius 사용취소');
            lines.push('', formatCharacterInventory(user));
        }
        if (item.use == '캐릭터변환') {
            user.pendingAction = { type: '캐릭터변환', consumedItemId: itemId, consumedItemCount: useCount };
            if (item.can) user.pendingAction.can = item.can;
            lines.push('변환할 캐릭터 카드를 선택해주세요.');
            lines.push('/RPGenius 선택 [카드번호]');
            lines.push('/RPGenius 사용취소');
            lines.push('', formatCharacterInventory(user));
        }
        if (item.use == '만능캐릭터변환') {
            user.pendingAction = { type: '만능캐릭터변환', consumedItemId: itemId, consumedItemCount: useCount };
            lines.push('✨ 변환할 캐릭터 카드를 선택해주세요.');
            lines.push('/RPGenius 선택 [카드번호]');
            lines.push('/RPGenius 사용취소');
            lines.push('', formatCharacterInventory(user));
        }
        if (itemId == EQUIPMENT_UPGRADER_ITEM_ID) {
            user.pendingAction = { type: '무료장비강화', consumedItemId: itemId, consumedItemCount: useCount };
            lines.push('무료로 강화할 장비를 선택해주세요.');
            lines.push('/RPGenius 장비강화 [장비번호]');
            lines.push('', formatEquipmentInventory(user));
        }
        if (item.use == '스탯초기화') {
            normalizeStatPointData(user);
            let refunded = 0;
            Object.keys(user.statPointStats).forEach(key => {
                refunded += Number(user.statPointStats[key] || 0);
                user.statPointStats[key] = 0;
            });
            user.statPoint = Number(user.statPoint || 0) + refunded;
            const recalcStats = calculateUserStats(user);
            resources.hp = Math.min(typeof resources.hp == 'undefined' ? Number(recalcStats.hp || 0) : Number(resources.hp || 0), Number(recalcStats.hp || 0));
            resources.mp = Math.min(typeof resources.mp == 'undefined' ? Number(recalcStats.mp || 0) : Number(resources.mp || 0), Number(recalcStats.mp || 0));
            lines.push('- 스탯포인트를 초기화했습니다.');
            lines.push('- 잔여 스탯포인트: ' + comma(user.statPoint));
        }
        if (item.use == '장신구선택권') {
            const candidates = getAccessoryChoiceCandidates(item.rarity);
            if (candidates.length == 0) {
                addInventoryItem(user, itemId, useCount);
                lines.push('❌ 선택 가능한 장신구가 없어 아이템을 반환했습니다.');
            } else {
                user.pendingAction = { type: '장신구선택권', rarity: item.rarity, consumedItemId: itemId, consumedItemCount: useCount };
                lines.push('획득할 장신구를 선택해주세요.');
                lines.push('/RPGenius 선택 [번호]');
                lines.push('/RPGenius 사용취소');
                lines.push('', formatAccessoryChoiceList(candidates));
            }
        }
        if (item.use == '보조장비리롤') {
            const targets = getSupportRerollTargets(user);
            if (targets.length == 0) {
                addInventoryItem(user, itemId, useCount);
                lines.push('❌ 잠금 해제된 보조 장비가 없어 아이템을 반환했습니다.');
            } else {
                user.pendingAction = { type: '보조장비리롤', consumedItemId: itemId, consumedItemCount: useCount };
                lines.push('스탯을 재설정할 보조 장비를 선택해주세요.');
                lines.push('/RPGenius 선택 [장비번호]');
                lines.push('/RPGenius 사용취소');
                lines.push('', formatSupportRerollList(targets));
            }
        }
        if (item.use == '잠재능력부여') {
            const tierKey = item.tier ? getPotentialRarityKey(item.tier) : null;
            const targets = getPotentialAwakenTargets(user, tierKey);
            if (targets.length == 0) {
                addInventoryItem(user, itemId, useCount);
                lines.push('❌ 잠재능력을 부여할 수 있는 장비가 없어 아이템을 반환했습니다.');
            } else {
                user.pendingAction = { type: '잠재능력부여', tier: tierKey, consumedItemId: itemId, consumedItemCount: useCount };
                lines.push((tierKey ? getPotentialRarityLabel(tierKey) + ' ' : '') + '잠재능력을 부여할 장비를 선택해주세요.');
                lines.push('/RPGenius 선택 [장비번호]');
                lines.push('/RPGenius 사용취소');
                lines.push('', formatPotentialAwakenTargetList(targets));
            }
        }
        if (item.use == '장비강화권') {
            const ugLevel = Number(item.ug && item.ug.level || 0);
            const ugRoll = Number(item.ug && item.ug.roll || 0);
            const targets = getUpgradeTicketTargets(user, ugLevel);
            if (targets.length == 0) {
                addInventoryItem(user, itemId, useCount);
                lines.push('❌ +' + ugLevel + ' 강화 가능한 장비가 없어 아이템을 반환했습니다.');
            } else {
                user.pendingAction = { type: '장비강화권', ugLevel, ugRoll, consumedItemId: itemId, consumedItemCount: useCount };
                lines.push('+' + ugLevel + '으로 강화할 장비를 선택해주세요. (성공 확률 ' + (Math.round(ugRoll * 10000) / 100) + '%)');
                lines.push('/RPGenius 선택 [장비번호]');
                lines.push('/RPGenius 사용취소');
                lines.push('', formatUpgradeTicketTargetList(targets, ugLevel));
            }
        }
        if (item.use == '영혼석') {
            const targets = getSoulTargets(user);
            if (targets.length == 0) {
                addInventoryItem(user, itemId, useCount);
                lines.push('❌ 영혼을 깃들일 수 있는 무기/갑옷이 없어 아이템을 반환했습니다.');
            } else {
                user.pendingAction = { type: '영혼부여', soul: item.soul, consumedItemId: itemId, consumedItemCount: useCount };
                lines.push((item.soul && item.soul.name ? item.soul.name : '') + '의 영혼을 깃들일 장비를 선택해주세요.');
                lines.push('/RPGenius 선택 [장비번호]');
                lines.push('/RPGenius 사용취소');
                lines.push('', formatSoulTargetList(targets));
            }
        }
        if (item.use == '보주') {
            const orbData = findOrbByName(item.name);
            const targets = orbData ? getOrbTargets(user, orbData) : [];
            if (!orbData) {
                addInventoryItem(user, itemId, useCount);
                lines.push('❌ 보주 정보가 없어 아이템을 반환했습니다.');
            } else if (targets.length == 0) {
                addInventoryItem(user, itemId, useCount);
                lines.push('❌ ' + orbData.name + '을(를) 부여할 수 있는 장비가 없어 아이템을 반환했습니다.');
            } else {
                user.pendingAction = { type: '보주부여', orbName: orbData.name, consumedItemId: itemId, consumedItemCount: useCount };
                lines.push(orbData.name + '을(를) 부여할 장비를 선택해주세요.');
                lines.push('- 부여 가능 부위: ' + (orbData.parts || []).map(getEquipmentTypeLabel).join(', '));
                lines.push('/RPGenius 선택 [장비번호]');
                lines.push('/RPGenius 사용취소');
                lines.push('', formatOrbTargetList(targets));
            }
        }
        if (item.use == '스펙터') {
            const specterData = findSpecterByName(item.name);
            const targets = specterData ? getSpecterTargets(user, specterData) : [];
            if (!specterData) {
                addInventoryItem(user, itemId, useCount);
                lines.push('❌ 스펙터 정보가 없어 아이템을 반환했습니다.');
            } else if (targets.length == 0) {
                addInventoryItem(user, itemId, useCount);
                lines.push('❌ ' + specterData.name + '을(를) 부여할 수 있는 ' + getSpecterTargetTypes(specterData).join('·') + ' 카드가 없어 아이템을 반환했습니다.');
            } else {
                user.pendingAction = { type: '스펙터부여', specterName: specterData.name, consumedItemId: itemId, consumedItemCount: useCount };
                lines.push(specterData.name + '을(를) 부여할 카드를 선택해주세요.');
                lines.push('- 부여 대상: 인벤토리의 ' + getSpecterTargetTypes(specterData).join('·') + ' 캐릭터 카드');
                lines.push('/RPGenius 선택 [카드번호]');
                lines.push('/RPGenius 사용취소');
                lines.push('', formatSpecterTargetList(targets));
            }
        }
        if (item.use == '보주선택') {
            const orbIds = items.map((it, i) => (it && it.use == '보주' ? i : -1)).filter(i => i >= 0);
            if (orbIds.length == 0) {
                addInventoryItem(user, itemId, useCount);
                lines.push('❌ 보주 데이터가 없어 아이템을 반환했습니다.');
            } else {
                user.pendingAction = { type: '보주선택', consumedItemId: itemId, consumedItemCount: useCount };
                lines.push('획득할 보주를 선택해주세요.');
                lines.push('/RPGenius 선택 [번호]');
                lines.push('/RPGenius 사용취소');
                lines.push('', formatOrbChoiceList(orbIds, items));
            }
        }
        if (item.use == '초월선택') {
            const candidates = getTranscendChoiceCandidates();
            if (candidates.length == 0) {
                addInventoryItem(user, itemId, useCount);
                lines.push('❌ 초월 장비 데이터가 없어 아이템을 반환했습니다.');
            } else {
                user.pendingAction = { type: '초월선택', tradeUsed: !!item.tradeUsed, consumedItemId: itemId, consumedItemCount: useCount };
                lines.push('획득할 초월 장비를 선택해주세요.');
                lines.push('/RPGenius 선택 [번호]');
                lines.push('/RPGenius 사용취소');
                lines.push('', formatTranscendChoiceList(candidates));
            }
        }
        if (item.use == '아이템선택') {
            const entries = getItemChoiceEntries(item.choices);
            user.pendingAction = { type: '아이템선택', choices: entries, consumedItemId: itemId, consumedItemCount: useCount };
            lines.push('교환할 아이템을 선택해주세요.');
            lines.push('/RPGenius 선택 [번호]');
            lines.push('/RPGenius 사용취소');
            lines.push('', formatItemChoiceList(entries, items));
        }
        if (item.use == '가위') {
            const targets = getBoundEquipmentScissorTargets(user);
            if (targets.length == 0) {
                addInventoryItem(user, itemId, useCount);
                lines.push('❌ 귀속 해제할 장비가 없어 아이템을 반환했습니다.');
            } else {
                user.pendingAction = { type: '귀속해제', consumedItemId: itemId, consumedItemCount: useCount };
                lines.push('귀속을 해제할 장비를 선택해주세요.');
                lines.push('/RPGenius 선택 [장비번호]');
                lines.push('/RPGenius 사용취소');
                lines.push('', formatBoundEquipmentScissorList(targets));
            }
        }
        if (item.use == '생명수') {
            if (getAllUserPets(user).length == 0) {
                addInventoryItem(user, itemId, useCount);
                lines.push('❌ 기한을 연장할 펫이 없어 아이템을 반환했습니다.');
            } else {
                user.pendingAction = { type: '생명수', consumedItemId: itemId, consumedItemCount: useCount };
                lines.push('기한을 30일 연장할 펫을 선택해주세요.');
                lines.push('/RPGenius 선택 [번호]');
                lines.push('/RPGenius 사용취소');
                lines.push('', formatPetInventory(user));
            }
        }
        if (item.use == '초월업그레이드') {
            const targets = getTranscendUpgradeKitTargets(user);
            if (targets.length == 0) {
                addInventoryItem(user, itemId, useCount);
                lines.push('❌ 업그레이드 가능한 초월 장비가 없어 아이템을 반환했습니다.');
            } else {
                user.pendingAction = { type: '초월업그레이드', consumedItemId: itemId, consumedItemCount: useCount };
                lines.push('업그레이드할 초월 장비를 선택해주세요.');
                lines.push('/RPGenius 선택 [장비번호]');
                lines.push('/RPGenius 사용취소');
                lines.push('', formatTranscendUpgradeKitTargets(targets));
            }
        }
        if (item.name == '프레스티지 증표') {
            if (user.prestige === true) {
                user.mileage = Number(user.mileage || 0) + 20000;
                lines.push('- 이미 프레스티지가 적용되어 Ⓜ️ 20,000 마일리지를 획득했습니다.');
            } else {
                user.prestige = true;
                lines.push('✨ 프레스티지가 적용되었습니다.');
            }
        }
        if (item.use == '전직프레스티지') {
            if (user.jobPrestige === true) {
                user.mileage = Number(user.mileage || 0) + 20000;
                lines.push('- 이미 닉네임 색깔 변경 권한이 있어 Ⓜ️ 20,000 마일리지를 획득했습니다.');
            } else {
                user.jobPrestige = true;
                lines.push('✨ 닉네임 색깔 변경 권한을 획득했습니다.\n- 계정 메뉴에서 캐릭터마다 자유롭게 변경할 수 있습니다.\n- 골드 획득량 +5%');
            }
        }
        if (item.use == '전직캐릭터변환') {
            const jobMaxStar = CHARACTER_CONVERT_MAX_STAR[item.can] || 9;
            const jobCards = (user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card : []).filter(c => c.type === '전직' && Number(c.star || 0) < jobMaxStar);
            if (jobCards.length == 0) {
                addInventoryItem(user, itemId, useCount);
                lines.push('❌ 변환할 전직 카드가 없어 아이템을 반환했습니다.');
            } else {
                user.pendingAction = { type: '전직캐릭터변환', consumedItemId: itemId, consumedItemCount: useCount };
                if (item.can) user.pendingAction.can = item.can;
                lines.push('변환할 전직 캐릭터 카드를 선택해주세요.');
                lines.push('/RPGenius 선택 [카드번호]');
                lines.push('/RPGenius 사용취소');
                lines.push('', formatCharacterInventory(user));
            }
        }
        if (['각성캐릭터변환', '광폭캐릭터변환'].includes(item.use)) {
            const type = item.use.slice(0, 2);
            user.pendingAction = { type: item.use, consumedItemId: itemId, consumedItemCount: useCount };
            if (item.can) user.pendingAction.can = item.can;
            lines.push('변환할 ' + type + ' 캐릭터 카드를 선택해주세요.', '/RPGenius 선택 [카드번호]', '/RPGenius 사용취소', '', formatCharacterInventory(user));
        }
    }

    await user.save();
    return lines.join('\n');
}

function webItemCardOption(number, card) {
    const cards = readJson(CHARACTER_CARDS_PATH, []);
    const data = cards[Number(card && card.id)];
    return {
        value: number,
        kind: 'card',
        name: data ? data.name : '알 수 없는 캐릭터',
        meta: formatUserCard(card),
        card: { id: Number(card.id), star: Number(card.star || 0), type: card.type || '일반', skin: card.skin || '', specter: card.specter || '', awakeningSpecter: card.awakeningSpecter || '', berserkSpecter: card.berserkSpecter || '' }
    };
}

function webItemEquipmentOption(target) {
    const entry = target.entry;
    const equip = entry.equip;
    const type = equip.type || entry.type || target.type;
    const data = target.equipment || target.data || getEquipmentData(type, equip.id);
    const level = Number(equip.level || 0);
    return {
        value: target.number,
        kind: 'equipment',
        name: data ? data.name : '알 수 없는 장비',
        meta: (data ? '<' + data.rarity + '> ' : '') + (level > 0 ? '+' + level + ' · ' : '') + (entry.source == 'equipped' ? '장착 중' : '인벤토리'),
        equipmentType: type,
        equipmentId: Number(equip.id),
        rarity: data ? data.rarity : '',
        level
    };
}

function webItemPetOption(number, entry) {
    const data = getPetData(entry.pet.id);
    return {
        value: number,
        kind: 'pet',
        name: data ? data.name : '알 수 없는 펫',
        meta: (data ? '<' + data.rarity + '> · ' : '') + formatPetExpiry(entry.pet),
        petId: Number(entry.pet.id),
        rarity: data ? data.rarity : ''
    };
}

function getWebItemUsePending(user) {
    const pending = user && user.pendingAction;
    if (!pending) return null;
    const cards = user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card : [];
    const makeCardOptions = filter => cards.map((card, index) => ({ card, number: index + 1 })).filter(filter).map(entry => webItemCardOption(entry.number, entry.card));
    let title = '대상 선택';
    let description = '아이템을 적용할 대상을 선택해주세요.';
    let confirmOnly = false;
    let confirmLabel = '사용하기';
    let options = [];

    if (pending.type == '지정캐릭터변환') {
        title = '변환할 카드 선택';
        options = makeCardOptions(entry => Number(entry.card.id) != Number(pending.charId));
    } else if (pending.type == '캐릭터변환') {
        if (pending.cardNumber) {
            title = '패션 카드 변환 확인';
            description = '적용된 패션이 사라지고 일반 카드로 변환됩니다.';
            confirmOnly = true;
            confirmLabel = '패션을 제거하고 변환';
        } else {
            const maxStar = CHARACTER_CONVERT_MAX_STAR[pending.can] || 9;
            title = '변환할 카드 선택';
            options = makeCardOptions(entry => (entry.card.type || '일반') === '일반' && Number(entry.card.star || 0) < maxStar);
        }
    } else if (pending.type == '만능캐릭터변환') {
        if (pending.cardNumber) {
            title = '패션 카드 변환 확인';
            description = '적용된 패션이 사라지고 일반 카드로 변환됩니다.';
            confirmOnly = true;
            confirmLabel = '패션을 제거하고 변환';
        } else {
            title = '변환할 카드 선택';
            options = makeCardOptions(() => true);
        }
    } else if (['각성캐릭터변환', '광폭캐릭터변환'].includes(pending.type)) {
        const type = pending.type.slice(0, 2);
        title = '변환할 ' + type + ' 카드 선택';
        description = '등급과 ' + type + ' 상태를 유지하고 다른 ' + type + ' 캐릭터로 변환합니다. 적용된 아바타는 제거됩니다.';
        options = makeCardOptions(entry => entry.card.type === type && Number(entry.card.star || 0) < advancedConvertStarLimit(type, pending.can));
    } else if (pending.type == '전직캐릭터변환') {
        const jobMaxStar = CHARACTER_CONVERT_MAX_STAR[pending.can] || 9;
        title = '변환할 전직 카드 선택';
        options = makeCardOptions(entry => entry.card.type === '전직' && Number(entry.card.star || 0) < jobMaxStar);
    } else if (pending.type == '무료장비강화') {
        title = '무료 강화 장비 선택';
        description = '강화석과 골드 소모 없이 강화할 장비를 선택해주세요.';
        options = getAllUserEquipments(user).map((entry, index) => {
            const type = entry.equip.type || entry.type;
            const equipment = getEquipmentData(type, entry.equip.id);
            if (!equipment || Number(entry.equip.level || 0) >= getEquipmentMaxLevel(equipment)) return null;
            return webItemEquipmentOption({ number: index + 1, entry, type, equipment });
        }).filter(Boolean);
    } else if (pending.type == '장신구선택권') {
        title = '획득할 장신구 선택';
        description = '선택한 장신구를 즉시 획득합니다.';
        options = getAccessoryChoiceCandidates(pending.rarity).map((target, index) => webItemEquipmentOption({ number: index + 1, entry: { equip: { id: target.id, type: 'accessory' }, type: 'accessory', source: 'reward' }, equipment: target.equipment }));
    } else if (pending.type == '보주선택') {
        const items = getDataCache('Item', []);
        title = '획득할 보주 선택';
        options = getOrbChoiceIds().map((id, index) => ({ value: index + 1, kind: 'item', name: items[id] ? items[id].name : '알 수 없는 보주', meta: '보주', itemId: id }));
    } else if (pending.type == '초월선택') {
        title = '획득할 초월 장비 선택';
        description = '선택한 초월 1단계 장비를 즉시 획득합니다.' + (pending.tradeUsed ? ' 획득 장비는 거래할 수 없습니다.' : '');
        options = getTranscendChoiceCandidates().map((c, index) => webItemEquipmentOption({ number: index + 1, entry: { equip: { id: c.id, type: c.type }, type: c.type, source: 'reward' }, equipment: c.data }));
    } else if (pending.type == '아이템선택') {
        const items = getDataCache('Item', []);
        title = '교환할 아이템 선택';
        description = '선택한 아이템을 즉시 획득합니다.';
        options = getItemChoiceEntries(pending.choices).map((c, index) => ({ value: index + 1, kind: 'item', name: items[c.id].name, meta: 'x' + comma(c.count), itemId: c.id }));
    } else if (pending.type == '보조장비리롤') {
        title = '재설정할 보조 장비 선택';
        options = getSupportRerollTargets(user).map(webItemEquipmentOption);
    } else if (pending.type == '아티팩트옵션변경') {
        title = '옵션을 변경할 아티팩트 선택';
        description = '열쇠 1개를 소모해 모든 옵션을 다시 뽑습니다. 기존 옵션 종류도 다시 나올 수 있으며, 재설정 사용 횟수는 유지됩니다.';
        options = getArtifactOptionChangeTargets(user, pending).map(target => ({ ...webItemEquipmentOption(target), name: target.number + '. 아티팩트', artifact: getArtifactView(user, target.entry.equip) }));
    } else if (pending.type == '잠재능력부여') {
        title = '잠재능력을 부여할 장비 선택';
        description = pending.tier ? pending.tier + ' 등급 잠재능력을 부여합니다.' : '잠재능력이 없는 장비를 선택해주세요.';
        options = getPotentialAwakenTargets(user, pending.tier).map(webItemEquipmentOption);
    } else if (pending.type == '장비강화권') {
        title = '+' + pending.ugLevel + ' 강화 대상 선택';
        description = '성공 확률 ' + (Math.round(Number(pending.ugRoll || 0) * 10000) / 100) + '%';
        options = getUpgradeTicketTargets(user, pending.ugLevel).map(webItemEquipmentOption);
    } else if (pending.type == '영혼부여') {
        title = '영혼을 부여할 장비 선택';
        options = getSoulTargets(user).map(webItemEquipmentOption);
    } else if (pending.type == '보주부여') {
        if (pending.equipNumber) {
            title = '보주 교체 확인';
            description = '기존 보주는 사라지며 되돌릴 수 없습니다.';
            confirmOnly = true;
            confirmLabel = '기존 보주 교체';
        } else {
            const orb = findOrbByName(pending.orbName);
            title = pending.orbName + ' 부여 대상 선택';
            options = getOrbTargets(user, orb).map(webItemEquipmentOption);
        }
    } else if (pending.type == '스펙터부여') {
        if (pending.cardNumber) {
            title = '스펙터 교체 확인';
            description = '기존 스펙터는 사라지며 되돌릴 수 없습니다.';
            confirmOnly = true;
            confirmLabel = '기존 스펙터 교체';
        } else {
            title = pending.specterName + ' 부여 대상 선택';
            const specter = findSpecterByName(pending.specterName);
            description = '인벤토리의 ' + getSpecterTargetTypes(specter).join('·') + ' 캐릭터 카드에 부여할 수 있습니다.';
            options = getSpecterTargets(user, specter).map(target => {
                const option = webItemCardOption(target.number, target.card);
                if (target.card.specter) option.meta += ' · [' + target.card.specter + ']';
                if (target.card.berserkSpecter) option.meta += ' · [' + target.card.berserkSpecter + ']';
                if (target.card.awakeningSpecter) option.meta += ' · [' + target.card.awakeningSpecter + ']';
                return option;
            });
        }
    } else if (pending.type == '귀속해제') {
        title = '귀속을 해제할 장비 선택';
        options = getBoundEquipmentScissorTargets(user).map(webItemEquipmentOption);
    } else if (pending.type == '생명수') {
        title = '기한을 연장할 펫 선택';
        description = '선택한 펫의 사용 기한을 30일 연장합니다.';
        options = getAllUserPets(user).map((entry, index) => webItemPetOption(index + 1, entry));
    } else if (pending.type == '초월업그레이드') {
        title = '업그레이드할 초월 장비 선택';
        options = getTranscendUpgradeKitTargets(user).map(webItemEquipmentOption);
    } else if (pending.type == '장비강화') {
        title = '무료 강화 최종 확인';
        description = '표시된 강화 확률을 확인하고 진행해주세요.';
        confirmOnly = true;
        confirmLabel = '강화 진행';
    } else {
        return null;
    }
    return { type: pending.type, title, description, confirmOnly, confirmLabel, options };
}

function resolveWebItemUsePending(user, choice, confirmed) {
    const pending = user && user.pendingAction;
    if (!pending) return '❌ 진행 중인 아이템 사용이 없습니다.';
    if (pending.type == '지정캐릭터변환') return convertCharacterCardToTarget(user, choice);
    if (pending.type == '캐릭터변환') return convertCharacterCard(user, pending.cardNumber || choice, confirmed === true, pending.can);
    if (pending.type == '만능캐릭터변환') return convertCharacterCardUniversal(user, pending.cardNumber || choice, confirmed === true);
    if (pending.type == '전직캐릭터변환') return convertJobCharacterCard(user, choice, pending.can);
    if (['각성캐릭터변환', '광폭캐릭터변환'].includes(pending.type)) return convertAdvancedCharacterCard(user, choice, pending.can, pending.type.slice(0, 2));
    if (pending.type == '무료장비강화') {
        return formatEquipmentUpgradePreview(user, choice, { free: true, consumedItemId: pending.consumedItemId, consumedItemCount: pending.consumedItemCount });
    }
    if (pending.type == '장신구선택권') return selectAccessoryChoice(user, choice);
    if (pending.type == '보주선택') return selectOrbChoice(user, choice);
    if (pending.type == '초월선택') return selectTranscendChoice(user, choice);
    if (pending.type == '아이템선택') return selectItemChoice(user, choice);
    if (pending.type == '보조장비리롤') return rerollSupportEquipment(user, choice);
    if (pending.type == '아티팩트옵션변경') return changeArtifactOptions(user, choice);
    if (pending.type == '잠재능력부여') return awakenEquipmentPotential(user, choice);
    if (pending.type == '장비강화권') return applyUpgradeTicket(user, choice);
    if (pending.type == '영혼부여') return applySoulToEquipment(user, choice);
    if (pending.type == '보주부여') return applyOrbToEquipment(user, pending.equipNumber || choice, confirmed === true);
    if (pending.type == '스펙터부여') return applySpecterToCard(user, pending.cardNumber || choice, confirmed === true);
    if (pending.type == '귀속해제') return releaseBoundEquipment(user, choice);
    if (pending.type == '생명수') return extendPetExpiry(user, choice);
    if (pending.type == '초월업그레이드') return useTranscendUpgradeKit(user, choice);
    if (pending.type == '장비강화' && confirmed === true) return runEquipmentUpgrade(user);
    return '❌ 처리할 수 없는 아이템 사용 단계입니다.';
}

function cancelWebItemUsePending(user) {
    const pending = user && user.pendingAction;
    if (!pending) return '진행 중인 아이템 사용이 없습니다.';
    if (pending.type === '아티팩트옵션변경') return changeArtifactOptions(user, null, true);
    const refund = refundPendingActionItem(user, pending);
    user.pendingAction = null;
    return '아이템 사용을 취소했습니다.' + (refund ? '\n- 반환: ' + refund : '');
}

async function purchaseShopItem(user, shopType, indexArg, countArg, _out) {
    const shops = getDataCache('Shop', {});
    const shop = shops[shopType];
    if (!shop || !Array.isArray(shop)) return '❌ 존재하지 않는 상점입니다.';

    const byId = typeof indexArg == 'string' && /^(shop_|legacy\.)/.test(indexArg);
    const itemIndex = byId ? shop.findIndex(item => item.shopId == indexArg) : Number(indexArg) - 1;
    if (!Number.isInteger(itemIndex) || itemIndex < 0 || itemIndex >= shop.length) return '❌ 존재하지 않는 상품입니다. 상점을 다시 확인해주세요.';

    const count = countArg == null || countArg === '' ? 1 : Number(countArg);
    if (!Number.isInteger(count) || count < 1) return '❌ 갯수는 1 이상의 정수여야 합니다.';

    const shopItem = shop[itemIndex];
    if (isClosedEventProduct(shopItem)) return '❌ 종료된 이벤트 상품입니다.';
    const { limits, remaining, rec } = getShopRemainingLimits(user, shopType, itemIndex, shopItem, new Date());
    if (typeof limits.max == 'number' && remaining.max < count) return '❌ 누적 구매 제한을 초과합니다. (잔여 ' + comma(remaining.max) + '/' + comma(limits.max) + ')';
    if (typeof limits.daily == 'number' && remaining.daily < count) return '❌ 오늘의 구매 제한을 초과합니다. (잔여 ' + comma(remaining.daily) + '/' + comma(limits.daily) + ')';
    if (typeof limits.weekly == 'number' && remaining.weekly < count) return '❌ 이번 주 구매 제한을 초과합니다. (잔여 ' + comma(remaining.weekly) + '/' + comma(limits.weekly) + ')';
    if (typeof limits.monthly == 'number' && remaining.monthly < count) return '❌ 이번 달 구매 제한을 초과합니다. (잔여 ' + comma(remaining.monthly) + '/' + comma(limits.monthly) + ')';
    if (typeof limits.global == 'number' && remaining.global < count) return '❌ 전체 구매 제한을 초과합니다. (잔여 ' + comma(remaining.global) + '/' + comma(limits.global) + ')';
    const gear = shopCatalog.equipmentProduct(shopItem, getDataCache('Equipment', {}));
    if (gear && (!gear.data || !Number.isSafeInteger(shopItem.count ?? 1) || (shopItem.count ?? 1) < 1)) return '❌ 장비 상품과 지급 수량을 확인해주세요.';
    if (gear && (count > 999 || !Number.isSafeInteger((shopItem.count ?? 1) * count))) return '❌ 장비 구매 수량이 올바르지 않습니다.';
    if (shopItem.type === '아이템' && !getDataCache('Item', [])[shopItem.item_id]) return '❌ 상품에 등록된 아이템을 확인해주세요.';
    if (shopItem.type == '캐릭터카드') {
        const grantCount = Number(shopItem.count || 1) * count;
        if (!buildCharacterCardReward(shopItem)) return '❌ 처리할 수 없는 상품입니다.';
        if (getRemainingCardInventorySpace(user) < grantCount) return '❌ 캐릭터 카드 인벤토리 공간이 부족합니다. (필요 ' + comma(grantCount) + '칸)';
    }
    if (shopItem.type == '아바타') {
        const avatarName = String(shopItem.fashion || '').trim();
        if (!getAvatarGradeByName(avatarName)) return '❌ 처리할 수 없는 상품입니다.';
    }
    // '패키지' 상점의 '아이템'이 실제로는 번들인 경우, 번들 아이템을 지급하지 않고 구성품을 즉시 수령시킨다.
    let bundleData = null;
    const instantPacks = new Map();
    if (shopType == '패키지' && shopItem.type == '아이템') {
        const shopItems = getDataCache('Item', []);
        const itemData = shopItems[shopItem.item_id];
        if (!itemData) return '❌ 패키지 구성 정보를 불러올 수 없습니다. 상점을 다시 확인해주세요.';
        if (itemData && itemData.use == '아이템선택' && _out) {
            _out.choicePouch = { itemId: shopItem.item_id, purchasedCount: Number(shopItem.count) * count };
        }
        if (itemData && itemData.type == '번들') {
            const bundles = getDataCache('Bundle', []);
            bundleData = bundles[itemData.pack];
            if (!Array.isArray(bundleData)) return '❌ 처리할 수 없는 번들 상품입니다.';
            const packs = getDataCache('Pack', []);
            for (const reward of bundleData.filter(entry => entry.autoUse === true)) {
                const gacha = shopItems[reward.item_id];
                const pack = gacha?.type === '가챠' && typeof gacha.pack === 'number' ? packs[gacha.pack] : null;
                if (reward.type !== '아이템' || !Array.isArray(pack) || !pack.length || pack.some(entry => entry.type !== '아이템' || !shopItems[entry.item_id] || !(Number(entry.roll) > 0))) return '❌ 구매 즉시 추첨할 가챠 구성을 확인해주세요.';
                instantPacks.set(reward, { pack, num: Number(gacha.num || 1) });
            }
            const cardRewards = bundleData.filter(reward => reward.type === '캐릭터카드');
            if (shopItem.contentKey === 'xmas-2026' && (!bundleData.length || bundleData.some(reward =>
                (reward.type === '칭호' && !getTitleById(reward.title_id)) ||
                (reward.type === '펫' && !getPetData(reward.pet_id)) ||
                (reward.type === '아이템' && !shopItems[reward.item_id])))) return '❌ 패키지 구성품을 확인해주세요.';
            if (shopItem.contentKey === 'ehyu-release' && (!bundleData.length || bundleData.some(reward =>
                (reward.type === '아이템' && !shopItems[reward.item_id]) ||
                (reward.type === '무기' && !getEquipmentData('weapon', reward.weapon_id)) ||
                (reward.type === '보조' && !getEquipmentData('support', reward.support_id)) ||
                (reward.type === '아바타' && !getAvatarGradeByName(reward.fashion))))) return '❌ 패키지 구성품을 확인해주세요.';
            if (['winter-2026', 'xmas-2026', 'ehyu-release'].includes(shopItem.contentKey)) {
                const needed = cardRewards.reduce((sum, reward) => sum + Number(reward.count?.max ?? reward.count ?? 1), 0) * count * Number(shopItem.count || 1);
                if (getRemainingCardInventorySpace(user) < needed) return '❌ 캐릭터 카드 인벤토리 공간이 부족합니다. (필요 ' + comma(needed) + '칸)';
            }
            if (cardRewards.some(reward => !buildCharacterCardReward(reward))) return '❌ 처리할 수 없는 캐릭터 카드 보상입니다.';
        }
    }
    const totalPrice = Number(shopItem.price.amount) * count;
    const field = GOODS_FIELD[shopItem.price.goods];
    if (shopItem.price.goods == 'item') {
        if (typeof shopItem.price.item_id == 'undefined') return '❌ 가격 아이템 정보가 잘못되었습니다.';
        if (getInventoryItemCount(user, shopItem.price.item_id) < totalPrice) return '❌ 재화가 부족합니다. (필요: ' + formatPrice({ goods: shopItem.price.goods, item_id: shopItem.price.item_id, amount: totalPrice }) + ')';
        removeInventoryItem(user, shopItem.price.item_id, totalPrice);
    } else {
        if (!field) return '❌ 알 수 없는 화폐입니다.';
        const owned = Number(user[field] || 0);
        if (owned < totalPrice) return '❌ 재화가 부족합니다. (필요: ' + formatPrice({ goods: shopItem.price.goods, amount: totalPrice }) + ')';
        user[field] = owned - totalPrice;
    }
    const mileageEarned = shopItem.price.goods == 'point' ? addPointSpendMileage(user, totalPrice) : 0;
    if (shopItem.price.goods == 'point') pointUsage.record(user, {
        amount: totalPrice, category: 'shop', action: 'purchase', productId: shopItem.shopId || shopCatalog.legacyShopItemId(shopType, itemIndex),
        productName: shopItem.type === '아이템' ? getDataCache('Item', [])[shopItem.item_id]?.name || '아이템' : shopItem.fashion || formatShopItem({ ...shopItem, count: 1 }), quantity: count,
        details: { shopType, itemType: shopItem.type, itemId: shopItem.item_id ?? null, unitPrice: Number(shopItem.price.amount), rewardQuantity: Number(shopItem.count || 1) * count }
    });

    let bundleSummary = null;
    if (shopItem.type == '아이템') {
        if (bundleData) {
            bundleSummary = {};
            const cardStart = user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card.length : 0;
            const grantCount = Number(shopItem.count) * count;
            for (let i = 0; i < grantCount; i++) bundleData.forEach(reward => {
                const instant = instantPacks.get(reward);
                if (instant) {
                    for (let j = 0; j < rollCount(reward.count) * instant.num; j++) grantPackReward(user, pickPackEntry(instant.pack), bundleSummary);
                } else grantPackReward(user, reward, bundleSummary);
            });
            if (_out && typeof _out == 'object') _out.bundleGranted = bundleSummary;
            if (_out && typeof _out == 'object') _out.grantedCards = (user.inventory && user.inventory.card || []).slice(cardStart).map(card => ({ ...card }));
        } else {
            const result = grantItemReward(user, shopItem.item_id, Number(shopItem.count) * count);
            if (result.converted) {
                bundleSummary = result.summary;
                if (_out) { _out.bundleGranted = result.summary; _out.grantedCards = result.cards; }
            }
        }
    } else if (gear) {
        for (let i = 0; i < (shopItem.count ?? 1) * count; i++) addEquipmentInventory(user, gear.slot, gear.id);
    } else if (shopItem.type == '캐릭터카드') {
        if (!user.inventory) user.inventory = { card: [], item: [], equipment: [] };
        if (!Array.isArray(user.inventory.card)) user.inventory.card = [];
        const grantCount = Number(shopItem.count || 1) * count;
        for (let i = 0; i < grantCount; i++) {
            const card = buildCharacterCardReward(shopItem);
            if (!card) return '❌ 처리할 수 없는 상품입니다.';
            if (card.skin) unlockAvatar(user, card.skin, 0); // 스킨 지정 카드는 해당 아바타도 해금
            user.inventory.card.push(card);
        }
    } else if (shopItem.type == '아바타') {
        for (let i = 0; i < Number(shopItem.count || 1) * count; i++) unlockAvatar(user, String(shopItem.fashion || '').trim(), 0);
    } else if (shopItem.type == '가넷') {
        user.garnet = Number(user.garnet || 0) + Number(shopItem.count) * count;
    } else if (shopItem.type == '골드') {
        user.gold = Number(user.gold || 0) + Number(shopItem.count) * count;
    } else if (shopItem.type == '마일리지') {
        user.mileage = Number(user.mileage || 0) + Number(shopItem.count) * count;
    } else {
        return '❌ 처리할 수 없는 상품입니다.';
    }

    if (typeof limits.max == 'number') rec.max = Number(rec.max || 0) + count;
    if (typeof limits.daily == 'number') rec.daily = Number(rec.daily || 0) + count;
    if (typeof limits.weekly == 'number') rec.weekly = Number(rec.weekly || 0) + count;
    if (typeof limits.monthly == 'number') rec.monthly = Number(rec.monthly || 0) + count;

    if (shopType === '레이드' || ['artifact-package', 'rando-release-package', '2026-autumn-release-package', 'xmas-2026', 'winter-2026', 'ehyu-release'].includes(shopItem.contentKey)) {
        try { await commitProtectedUserChange(user, ['inventory', 'boundItems', 'gold', 'garnet', 'point', 'mileage', 'shopPurchases', 'characterShopPurchases', 'titles', ...(shopItem.contentKey === 'ehyu-release' ? ['avatars'] : [])]); }
        catch (error) { console.error('[raid shop] purchase:', error.name); return '❌ 보유 정보가 변경되었거나 저장하지 못했습니다. 상점을 다시 불러와주세요.'; }
    } else {
        const saved = await user.save();
        if ((gear || shopItem.price.goods === 'point') && !saved?.success) return '❌ 구매 저장을 확인하지 못했습니다. 상점을 다시 불러와주세요.';
    }
    if (typeof limits.global == 'number') {
        try { await addShopGlobalCount(shopItem.shopId, count); } catch (e) { console.error('[shop] global counter 저장 실패: ' + e.message); }
    }

    const rewardItem = Object.assign({}, shopItem, { count: Number(shopItem.count || 1) * count });
    const resultLines = ['✅ 구매 완료: ' + formatShopItem(rewardItem) + '\n- 사용: ' + formatPrice({ goods: shopItem.price.goods, item_id: shopItem.price.item_id, amount: totalPrice }) + (mileageEarned > 0 ? '\n- 적립: Ⓜ️ ' + comma(mileageEarned) + '마일리지' : '')];
    if (bundleSummary) {
        resultLines.push('[ 획득 결과 ]');
        Object.keys(bundleSummary).forEach(key => resultLines.push(formatRewardSummaryEntry(key, bundleSummary[key])));
    }
    return resultLines.join('\n');
}

function formatStar(star) {
    const displayStar = Number(star || 0) + 1;
    if (displayStar == 10) return '𝛧';
    if (displayStar == 11) return '𝛴';
    if (displayStar == 12) return '𝛀';
    return displayStar + '성';
}

async function putItem(table, item) {
    try {
        const command = new PutCommand({
            TableName: table,
            Item: item
        });
        const response = await docClient.send(command);
        return { success: true, result: [response] };
    } catch (error) {
        return { success: false, result: [error] };
    }
}

async function putNewItem(table, item) {
    try {
        const command = new PutCommand({
            TableName: table,
            Item: item,
            ConditionExpression: 'attribute_not_exists(id)'
        });
        const response = await docClient.send(command);
        return { success: true, result: [response] };
    } catch (error) {
        return { success: false, result: [error] };
    }
}

// ===== 유저 캐시 =====
// 단일 프로세스 전제. 부팅 시 rpgenius_user 전체를 메모리에 올리고,
// 조회는 캐시 원본(raw)에서 새 RPGUser 사본을 만들어 반환한다 → "로드-변이-미저장 = 폐기" 의미가 기존과 동일.
// save()는 인스턴스의 변경분(__loaded 대비)을 캐시 raw에 즉시 반영하고,
// DB 쓰기는 기본 즉시 flush / 핫패스(save({defer:true}))만 지연-합산(디바운스)한다.
// flush는 raw와 dbSnap(DB 반영분 스냅샷)의 diff만 SET/REMOVE로 기록한다.
// DB 반영 시 dbSnap 객체를 교체해, 값이 원래대로 돌아와도 진행 중 재조회가 변경을 감지한다.
const USER_FLUSH_DELAY_MS = 60 * 1000; // 지연 저장 합산 창 — 틱(2~5s)·낚시(30~60s)가 1회 쓰기로 묶인다. 크래시 시 최대 이만큼의 사냥 진행분 유실(정상 종료는 SIGTERM flush가 커버)
const USER_FLUSH_SWEEP_MS = 30 * 1000;
const USER_CACHE_MISS_RELOAD_INTERVAL_MS = 60 * 1000;
const userCacheById = new Map(); // id -> { raw, dbSnap, dirty, timer, flushChain }
const userIdByName = new Map();  // name -> id
let characterStore;
function getCharacterStore() {
    if (!characterStore) characterStore = require('./character_store').createStore({
        table: TABLE_NAME, client: docClient, entries: userCacheById, putEntry: putUserCacheEntry,
        flush: flushCachedUser, items: () => getDataCache('Item', []), shops: () => getDataCache('Shop', {}), usage: pointUsage, deliver: schedulePointUsageDelivery, schedule: scheduleUserFlush
    });
    return characterStore;
}
let userCacheLoadPromise = null;
let userCacheMissReloadAt = 0;

function cloneUserRaw(value) {
    return value == null ? value : JSON.parse(JSON.stringify(value));
}

function buildUserDbSnap(raw) {
    const snap = {};
    for (const k of Object.keys(raw)) {
        if (k === 'id') continue;
        try { snap[k] = JSON.stringify(raw[k]); } catch (_) { }
    }
    return snap;
}

// raw: DB에 저장돼 있는(또는 방금 그대로 저장한) 평문 객체. dbSnap은 raw 기준으로 초기화한다.
function putUserCacheEntry(rawItem) {
    const raw = cloneUserRaw(rawItem);
    const prev = userCacheById.get(raw.id);
    if (prev) {
        if (prev.timer) { clearTimeout(prev.timer); prev.timer = null; }
        if (prev.raw && prev.raw.name && prev.raw.name !== raw.name && userIdByName.get(prev.raw.name) === raw.id) userIdByName.delete(prev.raw.name);
    }
    const entry = { raw, dbSnap: buildUserDbSnap(raw), dirty: false, timer: null, flushChain: null, usageRetryAt: prev?.usageRetryAt || 0 };
    userCacheById.set(raw.id, entry);
    if (raw.name && raw.recordType !== 'account') userIdByName.set(raw.name, raw.id);
    for (const name of raw.formerNames || []) userIdByName.set(name, raw.id);
    return entry;
}

async function scanAllUserItems() {
    const items = [];
    let ExclusiveStartKey = undefined;
    do {
        const res = await docClient.send(new ScanCommand({ TableName: TABLE_NAME, ExclusiveStartKey, ConsistentRead: true }));
        (res.Items || []).forEach(item => { if (item && typeof item.id != 'undefined') items.push(item); });
        ExclusiveStartKey = res.LastEvaluatedKey;
    } while (ExclusiveStartKey);
    return items;
}

function initUserCache() {
    if (userCacheLoadPromise) return userCacheLoadPromise;
    userCacheLoadPromise = (async () => {
        const items = await scanAllUserItems();
        for (const item of items) if (!userCacheById.has(item.id)) putUserCacheEntry(item);
        console.log('[user-cache] 유저 ' + userCacheById.size + '명 로드 완료');
    })().catch(e => {
        console.error('[user-cache] 초기 로드 실패 (다음 조회에서 재시도):', e && e.message);
        userCacheLoadPromise = null;
        throw e;
    });
    return userCacheLoadPromise;
}

async function ensureUserCacheReady() {
    try { await initUserCache(); return true; } catch (_) { return false; }
}

async function isRuntimeReady() {
    await initRpgeniusData();
    return !userShutdownFlushStarted && RPGENIUS_DATA_KEYS.every(key => Object.hasOwn(rpgeniusDataCache, key)) && await ensureUserCacheReady();
}

// DB 전체를 다시 읽어 캐시를 갱신한다.
// force=false: 미반영(dirty) 로컬 변경이 있는 유저는 보존, 항목 삭제 없음 (외부 프로세스가 만든 유저 편입용)
// force=true: DB를 그대로 미러링 — 로컬 변경 폐기 (PITR 복원 등 "DB가 정답"일 때만)
async function reloadAllUsersFromDb(force) {
    const before = !force && new Map([...userCacheById].map(([id, entry]) => [id, { entry, dbSnap: entry.dbSnap }]));
    const items = await scanAllUserItems();
    if (force) {
        userCacheById.clear();
        userIdByName.clear();
    }
    const seen = new Set();
    for (const item of items) {
        seen.add(item.id);
        const cur = userCacheById.get(item.id);
        if (cur && !force) {
            const previous = before.get(item.id);
            // 스캔이 진행되는 동안 끝난 저장도 오래된 스캔 응답으로 되돌리지 않는다.
            if (cur.dirty || cur.flushChain || cur.usageDelivery || cur !== previous?.entry || cur.dbSnap !== previous.dbSnap) continue;
        }
        putUserCacheEntry(item);
    }
    if (force) for (const id of [...userCacheById.keys()]) { if (!seen.has(id)) userCacheById.delete(id); }
    return userCacheById.size;
}

// 캐시 미스 시 외부 프로세스 생성 유저 대비용 스로틀 재적재. 재적재를 수행했으면 true.
async function reloadUserCacheOnMiss() {
    const now = Date.now();
    if (now - userCacheMissReloadAt < USER_CACHE_MISS_RELOAD_INTERVAL_MS) return false;
    userCacheMissReloadAt = now;
    try { await reloadAllUsersFromDb(false); return true; } catch (e) { console.error('[user-cache] 미스 재적재 실패:', e && e.message); return false; }
}

function makeUserFromCacheEntry(entry) {
    if (entry.raw.recordType === 'account') {
        const selected = userCacheById.get(entry.raw.activeCharacterId);
        return selected ? makeUserFromCacheEntry(selected) : null;
    }
    const user = new RPGUser().load(getCharacterStore().hydrate(entry.raw));
    if (user.accountId) Object.defineProperty(user, 'accountName', { value: getCharacterStore().accountFor(user)?.name, configurable: true });
    return user;
}

// 인스턴스에서 직렬화 가능한 평문 객체를 만든다 (등록 직후 캐시 편입용 — PutCommand가 저장한 것과 동일 형태).
function serializeUserPlain(user) {
    return JSON.parse(JSON.stringify(user));
}

// save() 본체: 인스턴스의 __loaded 대비 변경분을 캐시 raw에 반영하고 flush를 예약/실행한다.
async function commitUserToCache(user, opts) {
    if (!user || typeof user.id == 'undefined') return { success: false, result: [new Error('유저 id 없음')] };
    if (user.accountId) {
        await getCharacterStore().commit([user], { defer: !!opts?.defer });
        return { success: true, result: ['updated'] };
    }
    await ensureUserCacheReady();
    let entry = userCacheById.get(user.id);
    if (entry?.raw.accountId) throw Object.assign(new Error('계정 데이터가 전환되었습니다. 다시 시도해주세요.'), { status: 409 });
    if (!entry) {
        // 캐시에 없는 유저(캐시 초기화 실패·외부 생성 직후 등): 전체를 새로 편입하고 전체 쓰기를 유도
        entry = putUserCacheEntry(serializeUserPlain(user));
        entry.dbSnap = {};
    }
    const loaded = user.__loaded || {};
    if (!user.__loaded) Object.defineProperty(user, '__loaded', { value: loaded, enumerable: false, writable: true, configurable: true });
    const previousPoint = Number(JSON.parse(loaded.point || '0'));
    const usageEvents = pointUsage.pending(user, previousPoint);
    if (loaded.point !== JSON.stringify(user.point) && previousPoint !== Number(entry.raw.point || 0) && entry.dbSnap.point !== undefined) {
        pointUsage.clear(user);
        throw new Error('포인트 잔액이 변경되었습니다. 새로고침 후 다시 시도해주세요.');
    }
    const usageOutbox = usageEvents.length ? pointUsage.append(entry.raw[pointUsage.OUTBOX], usageEvents) : null;
    let changed = false;
    for (const k of Object.keys(user)) {
        if (k === 'id' || k === pointUsage.OUTBOX) continue;
        const v = user[k];
        if (typeof v === 'undefined') continue;
        let s; try { s = JSON.stringify(v); } catch (_) { continue; }
        if (loaded[k] !== s) {
            entry.raw[k] = JSON.parse(s);
            loaded[k] = s;
            changed = true;
            if (k === 'name') userIdByName.set(v, user.id);
        }
    }
    for (const k of Object.keys(loaded)) {
        if (k === 'id' || k === pointUsage.OUTBOX) continue;
        if (!Object.prototype.hasOwnProperty.call(user, k) || typeof user[k] === 'undefined') {
            delete entry.raw[k];
            delete loaded[k];
            changed = true;
        }
    }
    if (usageOutbox) { entry.raw[pointUsage.OUTBOX] = usageOutbox; changed = true; }
    pointUsage.clear(user);
    if (!changed && !entry.dirty) return { success: true, result: ['noop'] };
    entry.dirty = true;
    if (opts && opts.defer && !usageEvents.length) {
        scheduleUserFlush(entry);
        return { success: true, result: ['deferred'] };
    }
    return flushUserEntry(entry);
}

function scheduleUserFlush(entry) {
    if (entry.timer) return;
    entry.timer = setTimeout(() => {
        entry.timer = null;
        flushUserEntry(entry).catch(() => { });
    }, USER_FLUSH_DELAY_MS);
    if (typeof entry.timer.unref == 'function') entry.timer.unref();
}

// 같은 유저의 flush를 직렬화한다 (즉시 저장과 지연 flush가 겹쳐도 순서 보장).
function flushUserEntry(entry) {
    if (entry.raw.accountId || entry.raw.recordType === 'account') return getCharacterStore().flushGroup(entry.raw.accountId || entry.raw.id);
    const previous = entry.flushChain, delivery = entry.usageDelivery;
    const next = measureWork('user_flush', async () => {
        try {
            await Promise.allSettled([waitFor('flush_previous', previous), waitFor('usage_wait', delivery)]);
            return await flushUserEntryNow(entry);
        } finally { if (entry.flushChain === next) entry.flushChain = null; }
    });
    entry.flushChain = next;
    return next;
}

async function flushUserEntryNow(entry) {
    if (!entry.dirty) return { success: true, result: ['noop'] };
    if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; }
    const setKeys = [];
    const removeKeys = [];
    const curStr = {};
    for (const k of Object.keys(entry.raw)) {
        if (k === 'id') continue;
        let s; try { s = JSON.stringify(entry.raw[k]); } catch (_) { continue; }
        curStr[k] = s;
        if (entry.dbSnap[k] !== s) setKeys.push(k);
    }
    for (const k of Object.keys(entry.dbSnap)) {
        if (!Object.prototype.hasOwnProperty.call(curStr, k)) removeKeys.push(k);
    }
    entry.dirty = false; // 낙관적 클리어 — 전송 중 새 변경이 오면 commit이 다시 세운다
    if (setKeys.length === 0 && removeKeys.length === 0) return { success: true, result: ['noop'] };
    try {
        const names = {};
        const values = {};
        const clauses = [];
        if (setKeys.length) {
            clauses.push('SET ' + setKeys.map(k => '#' + k + '=:v_' + k).join(','));
            setKeys.forEach(k => { names['#' + k] = k; values[':v_' + k] = JSON.parse(curStr[k]); });
        }
        if (removeKeys.length) {
            clauses.push('REMOVE ' + removeKeys.map(k => '#' + k).join(','));
            removeKeys.forEach(k => { names['#' + k] = k; });
        }
        const params = { TableName: TABLE_NAME, Key: { id: entry.raw.id }, UpdateExpression: clauses.join(' '), ExpressionAttributeNames: names };
        if (setKeys.includes('point')) {
            params.ConditionExpression = entry.dbSnap.point === undefined ? 'attribute_not_exists(#point)' : '#point = :expectedPoint';
            if (entry.dbSnap.point !== undefined) values[':expectedPoint'] = JSON.parse(entry.dbSnap.point);
        }
        if (Object.keys(values).length) params.ExpressionAttributeValues = values;
        await docClient.send(new UpdateCommand(params));
        entry.dbSnap = { ...entry.dbSnap };
        setKeys.forEach(k => { entry.dbSnap[k] = curStr[k]; });
        removeKeys.forEach(k => { delete entry.dbSnap[k]; });
        schedulePointUsageDelivery(entry);
        return { success: true, result: ['updated'] };
    } catch (error) {
        if (error.name === 'ConditionalCheckFailedException' && setKeys.includes('point')) {
            const latest = await docClient.send(new GetCommand({ TableName: TABLE_NAME, Key: { id: entry.raw.id }, ConsistentRead: true }));
            if (latest.Item) {
                const committed = setKeys.every(k => JSON.stringify(latest.Item[k]) === curStr[k]) && removeKeys.every(k => latest.Item[k] === undefined);
                const fresh = putUserCacheEntry(latest.Item);
                schedulePointUsageDelivery(fresh);
                return committed ? { success: true, result: ['updated'] } : { success: false, result: [error] };
            }
        }
        entry.dirty = true; // 스윕 타이머가 재시도
        console.error('[user-flush] 실패 (' + entry.raw.id + '):', error && error.message);
        return { success: false, result: [error] };
    }
}

// The queue is committed in the same wallet update; Supabase UUID conflicts make delivery retry-safe.
function schedulePointUsageDelivery(entry) {
    if (!entry || entry.usageDelivery || entry.usageRetryAt > Date.now() || !entry.dbSnap[pointUsage.OUTBOX]) return;
    const previous = entry.flushChain;
    const job = measureWork('usage_delivery', async () => {
        try {
            await waitFor('usage_flush', previous).catch(() => {});
            const events = Object.values(JSON.parse(entry.dbSnap[pointUsage.OUTBOX] || '{}')).slice(0, 100);
            if (!events.length) return;
            await measureWork('usage_publish', () => pointUsage.publish(events));
            const names = { '#outbox': pointUsage.OUTBOX };
            events.forEach((event, i) => { names['#event' + i] = event.id; });
            await docClient.send(new UpdateCommand({ TableName: TABLE_NAME, Key: { id: entry.raw.id },
                UpdateExpression: 'REMOVE ' + events.map((_, i) => '#outbox.#event' + i).join(', '), ExpressionAttributeNames: names }));
            const saved = JSON.parse(entry.dbSnap[pointUsage.OUTBOX] || '{}');
            for (const event of events) { delete saved[event.id]; if (entry.raw[pointUsage.OUTBOX]) delete entry.raw[pointUsage.OUTBOX][event.id]; }
            entry.dbSnap = { ...entry.dbSnap, [pointUsage.OUTBOX]: JSON.stringify(saved) };
            entry.usageRetryAt = 0;
        } catch (error) {
            entry.usageRetryAt = Date.now() + 15000;
            console.error('[point-usage] 전송 대기:', error.message);
        } finally { entry.usageDelivery = null; }
    });
    entry.usageDelivery = job;
}

async function flushPointUsageOutboxes() {
    for (const entry of userCacheById.values()) schedulePointUsageDelivery(entry);
    await Promise.all([...userCacheById.values()].map(entry => entry.usageDelivery).filter(Boolean));
}

function getPointUsageDeliveryStatus() {
    let pending = 0, oldest = null;
    for (const entry of userCacheById.values()) for (const event of Object.values(entry.raw[pointUsage.OUTBOX] || {})) {
        if (entry.raw.isAdmin || event.is_admin || event.category === 'mail' || event.kind === 'transfer') continue;
        pending++;
        if (!oldest || event.occurred_at < oldest) oldest = event.occurred_at;
    }
    return { pending, oldest };
}

// DB에 직접 쓴 변경(TransactWrite 등)을 캐시에도 반영한다. changes: { key: value } (value=undefined면 제거)
function applyDirectDbWriteToCache(id, changes) {
    const entry = userCacheById.get(id);
    if (!entry) return;
    entry.dbSnap = { ...entry.dbSnap };
    for (const k of Object.keys(changes)) {
        const v = changes[k];
        if (typeof v === 'undefined') {
            delete entry.raw[k];
            delete entry.dbSnap[k];
            continue;
        }
        let s; try { s = JSON.stringify(v); } catch (_) { continue; }
        entry.raw[k] = JSON.parse(s);
        entry.dbSnap[k] = s;
        if (k === 'name') userIdByName.set(v, id);
    }
}

// 특정 유저의 미반영 변경을 지금 DB에 기록한다 (조건부 트랜잭션 전 정렬용).
async function flushCachedUser(id) {
    let entry = userCacheById.get(id);
    // dirty는 전송 시작 때 해제되므로, 이미 전송 중인 저장의 결과도 확인한다.
    while (entry?.flushChain) {
        const flushed = await waitFor('flush_wait', entry.flushChain);
        if (!flushed.success) return flushed;
        entry = userCacheById.get(id);
    }
    if (!entry || !entry.dirty) return { success: true, result: ['noop'] };
    return flushUserEntry(entry);
}

async function flushAllDirtyUsers() {
    const jobs = [];
    for (const entry of userCacheById.values()) if (entry.dirty || entry.flushChain) jobs.push(flushCachedUser(entry.raw.id));
    if (jobs.length) await Promise.allSettled(jobs);
    return jobs.length;
}

// 실패한 flush 재시도용 스윕 (타이머가 이미 잡힌 항목은 그 타이머에 맡긴다)
const userFlushSweepTimer = setInterval(() => {
    for (const entry of userCacheById.values()) {
        if (entry.dirty && !entry.timer && !entry.flushChain) flushUserEntry(entry).catch(() => { });
        schedulePointUsageDelivery(entry);
    }
}, USER_FLUSH_SWEEP_MS);
if (typeof userFlushSweepTimer.unref == 'function') userFlushSweepTimer.unref();

// 종료 시 미반영 변경 flush. SIGTERM/SIGINT 기본 동작(즉시 종료)을 대체하므로 직접 exit한다.
let userShutdownFlushStarted = false;
function runUserShutdownFlush(tag, exitCode) {
    if (userShutdownFlushStarted) return;
    userShutdownFlushStarted = true;
    const finish = () => { if (typeof exitCode == 'number') process.exit(exitCode); };
    Promise.race([
        flushAllDirtyUsers().then(count => { if (count > 0) console.log('[user-cache] ' + tag + ' flush ' + count + '건 완료'); }),
        new Promise(resolve => setTimeout(resolve, 8000))
    ]).then(finish, finish);
}
process.on('SIGTERM', () => runUserShutdownFlush('SIGTERM', 0));
process.on('SIGINT', () => runUserShutdownFlush('SIGINT', 130));
process.on('uncaughtException', error => {
    console.error('[uncaughtException]', error);
    runUserShutdownFlush('crash', 1);
});
process.on('beforeExit', () => {
    // 자연 종료(테스트 등) 시 남은 변경 flush — 비동기 작업이 루프를 되살리므로 여기선 exit하지 않는다
    for (const entry of userCacheById.values()) {
        if (entry.dirty && !entry.flushChain) flushUserEntry(entry).catch(() => { });
    }
});

class RPGUser {
    constructor(name, id) {
        this._get = 1;
        this.id = id;
        this.name = name;
        this.isAdmin = false;
        this.code = getRandomString(10).toUpperCase();
        this.logged_in = [id];
        this.logged_in_agent = [];
        this.main_card = {};
        this.need_character_card_select = true;
        this.prestige = false;
        this.jobPrestige = false;
        this.level = 1;
        this.exp = 0;
        this.hp = 0;
        this.mp = 0;
        this.field = null;
        this.card_slot = [];
        this.equipments = {
            hat: null,
            armor: {
                id: 0,
                level: 0
            },
            weapon: {
                id: 0,
                level: 0
            },
            pants: null,
            shoes: null,
            accessory: {},
            support: null,
            artifact: null,
            pet: []
        };
        this.inventory = {
            card: [],
            item: [],
            equipment: [],
            pet: []
        };
        this.gold = 0;
        this.garnet = 0;
        this.point = 0;
        this.total_point = 0;
        this.mileage = 0;
        this.statPoint = 0;
        this.statPointStats = { atk: 0, hp: 0, mp: 0, def: 0, pnt: 0 };
        this.statPointBuyCount = 0;
        this.fishing = false;
        this.fishingNet = {};
        this.fishingNetLimit = 200;
        this.pendingAction = null;
        this.potentialAuto = null;
        this.pendingFragment = null;
        this.fragmentCounts = {};
        this.dailyDungeonDaily = null;
        this.eventDiceDropDaily = null;
        this.songpyeonDropDaily = null;
        this.expPotion = null;
        this.goldPotion = null;
        this.cardCombineCounts = {};
        this.cardPackCombineCounts = {};
        this.maxCardLimit = 52;
        this.maxAccessory = 3;
        this.mail = [];
        this.mailNotified = true; // 새 메일 도착 시 false → 다음 카톡 채팅에서 알림 후 true
        this.usedCoupons = [];
        this.shopPurchases = {};
        this.lastAttendanceDate = null;
        this.blessings = {};
        this.avatars = [];
        // load()는 Object.assign이므로 여기서 true로 두면 DB에 필드가 없는 기존 유저도 건너뛰게 된다.
        // 신규 유저도 첫 load()에서 no-op 마이그레이션 후 true로 저장된다.
        this.avatarMigrated = false;
    }

    load(data) {
        // 변경분만 저장(save())하기 위한 로드 시점 원본 스냅샷 (top-level 속성별 JSON 문자열).
        // Object.assign 이전에 떠야 이후 참조 공유 변형에 영향받지 않는다.
        const _snap = {};
        const _src = data || {};
        for (const k of Object.keys(_src)) { try { _snap[k] = JSON.stringify(_src[k]); } catch (_) { } }
        Object.defineProperty(this, '__loaded', { value: _snap, enumerable: false, writable: true, configurable: true });
        Object.assign(this, data);
        delete this[pointUsage.OUTBOX];
        if (!Array.isArray(this.logged_in)) this.logged_in = [];
        if (!Array.isArray(this.logged_in_agent)) this.logged_in_agent = [];
        // UA 원문이 무한 누적되지 않게 최근 10개만 유지 (오래된 기기는 코드/OTP로 재로그인)
        if (this.logged_in_agent.length > 10) this.logged_in_agent = this.logged_in_agent.slice(-10);
        if (!this.inventory) this.inventory = { card: [], item: [] };
        if (!Array.isArray(this.inventory.card)) this.inventory.card = [];
        if (!Array.isArray(this.inventory.item)) this.inventory.item = [];
        if (!Array.isArray(this.inventory.equipment)) this.inventory.equipment = [];
        if (!Array.isArray(this.inventory.pet)) this.inventory.pet = [];
        if (!this.equipments || typeof this.equipments != 'object') this.equipments = { weapon: null, hat: null, armor: null, pants: null, shoes: null, accessory: {}, support: null, artifact: null, pet: [] };
        EQUIPMENT_SINGLE_SLOTS.filter(type => type != 'support').forEach(type => {
            if (typeof this.equipments[type] == 'undefined') this.equipments[type] = null;
        });
        if (!this.equipments.accessory || typeof this.equipments.accessory != 'object') this.equipments.accessory = {};
        if (typeof this.equipments.support == 'undefined') this.equipments.support = null;
        if (!Array.isArray(this.equipments.pet)) this.equipments.pet = [];
        cleanupInventoryItems(this);
        if (!Array.isArray(this.mail)) this.mail = [];
        // 메일 엔트리 정규화: { id, read, readAt, claimed, createdAt, shared }
        // shared=true: 전체발송(공유 레코드) → 청소 시 본문 레코드는 삭제하지 않고 엔트리만 제거
        this.mail = this.mail.filter(m => m && m.id).map(m => ({
            id: String(m.id),
            read: !!m.read,
            readAt: m.readAt ? Number(m.readAt) : null,
            claimed: !!m.claimed,
            returned: !!m.returned,
            createdAt: m.createdAt ? Number(m.createdAt) : 0,
            shared: !!m.shared
        }));
        if (typeof this.mailNotified == 'undefined') this.mailNotified = true;
        if (!Array.isArray(this.usedCoupons)) this.usedCoupons = [];
        if (!this.shopPurchases || typeof this.shopPurchases != 'object') this.shopPurchases = {};
        // 만료된 기간(일/주/월) 구매 카운터 정리 — 누적(max) 카운터는 보존. 필드가 없으면 normalize가 0으로 재초기화한다.
        {
            const _now = new Date();
            const _dateKey = getKoreanDateKey(_now);
            const _weekKey = getKoreanWeekKey(_now);
            const _monthKey = getKoreanMonthKey(_now);
            Object.keys(this.shopPurchases).forEach(shopType => {
                const records = this.shopPurchases[shopType];
                if (!records || typeof records != 'object') { delete this.shopPurchases[shopType]; return; }
                Object.keys(records).forEach(key => {
                    const rec = records[key];
                    if (!rec || typeof rec != 'object') { delete records[key]; return; }
                    if (rec.dailyKey != _dateKey) { delete rec.daily; delete rec.dailyKey; }
                    if (rec.weeklyKey != _weekKey) { delete rec.weekly; delete rec.weeklyKey; }
                    if (rec.monthlyKey != _monthKey) { delete rec.monthly; delete rec.monthlyKey; }
                    if (!(Number(rec.max) > 0) && typeof rec.dailyKey == 'undefined' && typeof rec.weeklyKey == 'undefined' && typeof rec.monthlyKey == 'undefined') delete records[key];
                });
                if (Object.keys(records).length == 0) delete this.shopPurchases[shopType];
            });
        }
        if (typeof this.lastAttendanceDate == 'undefined') this.lastAttendanceDate = null;
        normalizeBlessings(this);
        if (typeof this.isAdmin == 'undefined') this.isAdmin = false;
        if (!this.level) this.level = 1;
        if (!this.exp) this.exp = 0;
        if (typeof this.field == 'undefined') this.field = null;
        if (typeof this.mileage == 'undefined') this.mileage = 0;
        normalizeStatPointData(this);
        normalizeFishingData(this);
        if (typeof this.pendingAction == 'undefined') this.pendingAction = null;
        if (typeof this.pendingFragment == 'undefined') this.pendingFragment = null;
        if (!this.fragmentCounts || typeof this.fragmentCounts != 'object') this.fragmentCounts = {};
        cleanupExpiredSouls(this);
        if (typeof this.dailyDungeonDaily == 'undefined') this.dailyDungeonDaily = null;
        if (typeof this.eventDiceDropDaily == 'undefined') this.eventDiceDropDaily = null;
        if (typeof this.songpyeonDropDaily == 'undefined') this.songpyeonDropDaily = null;
        normalizeCardCombineCounts(this);
        if (typeof this.need_character_card_select == 'undefined') this.need_character_card_select = !this.main_card || typeof this.main_card.id == 'undefined';
        if (typeof this.prestige == 'undefined') this.prestige = false;
        if (typeof this.jobPrestige == 'undefined') this.jobPrestige = false;
        if (!Array.isArray(this.claimedLevelRewards)) this.claimedLevelRewards = [];
        if (!Array.isArray(this.avatars)) this.avatars = [];
        migrateUserToAvatarSystem(this);
        if (!this.maxCardLimit) this.maxCardLimit = 52;
        if (!this.maxAccessory || Number(this.maxAccessory) < 3) this.maxAccessory = 3;
        autoUnequipOverLevelEquipment(this);
        return this;
    }

    toString() {
        return this.name;
    }

    // opts.defer=true: 캐시에만 반영하고 DB flush는 디바운스 (틱/연타 핫패스 전용)
    async save(opts) {
        return await commitUserToCache(this, opts);
    }

    async changeCode() {
        this.code = getRandomString(10).toUpperCase();
        await this.save();
    }
}

initUserCache();

const tradeRequests = Object.create(null);
const activeTrades = Object.create(null);
const tradeRequestTimers = Object.create(null);
const tradeResults = Object.create(null);
const TRADE_FEE_RATE = 0.05;
const TRADE_REQUEST_TTL_MS = 5 * 60 * 1000;

function getTradeTicketItemId() {
    const items = getDataCache('Item', []);
    return items.findIndex(item => item.name == '거래권');
}

function getCardTicketCost(card) {
    return Math.max(0, Number(card && card.star || 0) - 3);
}

function emptyTradeOffer() {
    return { gold: 0, garnet: 0, cards: [], equipments: [], items: {} };
}

function createTradeSession(aName, bName) {
    return {
        id: crypto.randomUUID(),
        revision: 0,
        processing: false,
        a: aName,
        b: bName,
        aOffer: emptyTradeOffer(),
        bOffer: emptyTradeOffer(),
        aConfirmed: false,
        bConfirmed: false
    };
}

function getTradeSessionForUser(name) {
    if (activeTrades[name]) return activeTrades[name];
    const user = userCacheById.get(userIdByName.get(name))?.raw;
    const escrow = user?.tradeEscrow;
    if (!escrow) return null;
    const partner = userCacheById.get(userIdByName.get(escrow.partner))?.raw;
    if (!partner?.tradeEscrow || partner.tradeEscrow.id !== escrow.id || partner.tradeEscrow.partner !== name) return null;
    const session = createTradeSession(name, partner.name);
    session.id = escrow.id;
    session.aOffer = cloneUserRaw(escrow.offer);
    session.bOffer = cloneUserRaw(partner.tradeEscrow.offer);
    session.revision = Number(escrow.revision || 0) + Number(partner.tradeEscrow.revision || 0);
    activeTrades[name] = activeTrades[partner.name] = session;
    return session;
}

function getDirectTradeState(name) {
    const session = getTradeSessionForUser(name), side = getMyTradeSide(session, name);
    if (side) return { status: 'active', session: {
        id: session.id, revision: session.revision, partnerName: side.partnerName,
        offer: cloneUserRaw(side.offer), partnerOffer: cloneUserRaw(side.partnerOffer),
        confirmed: side.isA ? session.aConfirmed : session.bConfirmed,
        partnerConfirmed: side.isA ? session.bConfirmed : session.aConfirmed, processing: session.processing
    } };
    const sender = tradeRequests[name] ? name : Object.keys(tradeRequests).find(key => tradeRequests[key]?.target === name);
    if (sender) return { status: sender === name ? 'outgoing' : 'incoming', request: {
        id: tradeRequests[sender].id, partnerName: sender === name ? tradeRequests[sender].target : sender,
        expiresAt: tradeRequests[sender].createdAt + TRADE_REQUEST_TTL_MS, processing: !!tradeRequests[sender].processing
    } };
    return { status: 'idle', result: cloneUserRaw(tradeResults[name] || null) };
}

function tradeVersionError(session, expected) {
    if (session.processing) return '❌ 거래를 처리 중입니다. 잠시 후 상태를 확인해주세요.';
    if (expected && (expected.sessionId !== session.id || expected.revision !== session.revision)) return '❌ 거래 품목이 변경되었습니다. 현재 내역을 확인하고 다시 진행해주세요.';
    return null;
}

// 보관 품목과 자산을 함께 저장한다. 거래 완료/취소는 양쪽 계정을 같은 트랜잭션으로 반영한다.
async function readBlackMarket() {
    const result = await docClient.send(new GetCommand({ TableName: DATA_TABLE_NAME, Key: { key: 'BlackMarket' }, ConsistentRead: true }));
    return result.Item?.data || null;
}

// 보관금/환불/보상 메일과 정산 진행 상태를 함께 기록한다. 재시작해도 이미 처리한 입찰은 남지 않는다.
async function commitBlackMarket(previous, next, user, mail) {
    const changes = {}, names = {}, values = {}, conditions = ['attribute_exists(id)'];
    if (user) {
        const flushed = await flushCachedUser(user.id);
        if (!flushed.success) throw flushed.result[0];
        for (const key of ['gold', 'garnet', 'mail', 'mailNotified', ...(!next ? ['inventory'] : [])]) {
            if (JSON.stringify(user[key]) === user.__loaded[key]) continue;
            changes[key] = structuredClone(user[key]);
            names['#' + key] = key;
            values[':new_' + key] = changes[key];
            if (user.__loaded[key] === undefined) conditions.push('attribute_not_exists(#' + key + ')');
            else {
                values[':old_' + key] = JSON.parse(user.__loaded[key]);
                conditions.push('#' + key + ' = :old_' + key);
            }
        }
    }
    const items = next ? [{ Put: { TableName: DATA_TABLE_NAME, Item: { key: 'BlackMarket', data: next },
        ConditionExpression: previous ? '#data = :previous' : 'attribute_not_exists(#key)',
        ExpressionAttributeNames: previous ? { '#data': 'data' } : { '#key': 'key' },
        ...(previous ? { ExpressionAttributeValues: { ':previous': previous } } : {}) } }] : [];
    if (user?.accountId) {
        if (mail) items.push({ Put: { TableName: MAIL_TABLE_NAME, Item: mail, ConditionExpression: 'attribute_not_exists(id)' } });
        return getCharacterStore().commit([user], { keys: ['gold', 'garnet', 'mail', 'mailNotified', ...(!next ? ['inventory', 'boundItems'] : [])], extras: items });
    }
    if (Object.keys(changes).length) items.push({ Update: { TableName: TABLE_NAME, Key: { id: user.id },
        UpdateExpression: 'SET ' + Object.keys(changes).map(key => '#' + key + ' = :new_' + key).join(', '),
        ConditionExpression: conditions.join(' AND '), ExpressionAttributeNames: names, ExpressionAttributeValues: values } });
    if (mail) items.push({ Put: { TableName: MAIL_TABLE_NAME, Item: mail, ConditionExpression: 'attribute_not_exists(id)' } });
    try {
        await docClient.send(new TransactWriteCommand({ ClientRequestToken: crypto.randomUUID(), TransactItems: items }));
    } catch (error) {
        // 네트워크 응답만 유실된 경우 DB에 저장된 결과를 확인한다.
        const stored = next ? await readBlackMarket() : null;
        let freshUser;
        if (user) {
            const fresh = await docClient.send(new GetCommand({ TableName: TABLE_NAME, Key: { id: user.id }, ConsistentRead: true }));
            freshUser = fresh.Item;
            if (fresh.Item) putUserCacheEntry(fresh.Item);
        }
        const committed = next ? JSON.stringify(stored) === JSON.stringify(next)
            : freshUser && Object.entries(changes).every(([key, value]) => JSON.stringify(freshUser[key]) === JSON.stringify(value));
        if (!committed) {
            if (error.name === 'TransactionCanceledException') throw Object.assign(new Error('입찰 또는 보유 재화가 변경되었습니다. 새로고침 후 다시 시도해주세요.'), { status: 409 });
            throw error;
        }
    }
    if (user) {
        applyDirectDbWriteToCache(user.id, changes);
        for (const key of Object.keys(changes)) user.__loaded[key] = JSON.stringify(changes[key]);
    }
}

async function commitTradeUsers(users) {
    if (users.some(user => user.accountId)) return getCharacterStore().commit(users, { keys: ['gold', 'garnet', 'inventory', 'tradeEscrow'] });
    const updates = users.map(user => {
        const names = {}, values = {}, conditions = ['attribute_exists(id)'], sets = [], removes = [], changes = {};
        for (const [i, key] of ['gold', 'garnet', 'inventory', 'tradeEscrow'].entries()) {
            const previous = user.__loaded[key], next = JSON.stringify(user[key]);
            if (previous === next) continue;
            names['#k' + i] = key; changes[key] = cloneUserRaw(user[key]);
            if (next === undefined) removes.push('#k' + i);
            else { sets.push('#k' + i + ' = :v' + i); values[':v' + i] = changes[key]; }
            if (previous === undefined) conditions.push('attribute_not_exists(#k' + i + ')');
            else { conditions.push('#k' + i + ' = :p' + i); values[':p' + i] = JSON.parse(previous); }
        }
        const clauses = [];
        if (sets.length) clauses.push('SET ' + sets.join(', '));
        if (removes.length) clauses.push('REMOVE ' + removes.join(', '));
        return { user, changes, input: clauses.length ? { TableName: TABLE_NAME, Key: { id: user.id },
            UpdateExpression: clauses.join(' '), ConditionExpression: conditions.join(' AND '),
            ExpressionAttributeNames: names, ExpressionAttributeValues: values } : null };
    }).filter(update => update.input);
    if (!updates.length) return;
    try {
        for (const user of users) {
            const flushed = await flushCachedUser(user.id);
            if (!flushed.success) throw flushed.result[0];
        }
        await docClient.send(new TransactWriteCommand({ ClientRequestToken: crypto.randomUUID(), TransactItems: updates.map(update => ({ Update: update.input })) }));
    } catch (error) {
        const latest = await Promise.all(updates.map(async update => {
            const result = await docClient.send(new GetCommand({ TableName: TABLE_NAME, Key: { id: update.user.id }, ConsistentRead: true }));
            if (result.Item) putUserCacheEntry(result.Item);
            return result.Item;
        }));
        // 응답만 유실된 경우 이미 반영한 거래를 중복 처리하지 않는다.
        const committed = updates.every((update, index) => latest[index] && Object.entries(update.changes).every(([key, value]) => JSON.stringify(latest[index][key]) === JSON.stringify(value)));
        if (!committed) {
            for (const { user, changes } of updates) for (const key of Object.keys(changes)) {
                if (user.__loaded[key] === undefined) delete user[key]; else user[key] = JSON.parse(user.__loaded[key]);
            }
            throw error;
        }
    }
    for (const { user, changes } of updates) {
        applyDirectDbWriteToCache(user.id, changes);
        for (const key of Object.keys(changes)) {
            if (changes[key] === undefined) delete user.__loaded[key]; else user.__loaded[key] = JSON.stringify(changes[key]);
        }
    }
}

function finishTradeSession(session, status, message, received) {
    for (const name of [session.a, session.b]) {
        tradeResults[name] = { id: session.id, status, message, at: Date.now(), receivedOffer: received ? cloneUserRaw(received[name]) : null };
        delete activeTrades[name];
    }
}

function getMyTradeSide(session, name) {
    if (!session) return null;
    if (session.a == name) return { offer: session.aOffer, partnerName: session.b, partnerOffer: session.bOffer, isA: true };
    if (session.b == name) return { offer: session.bOffer, partnerName: session.a, partnerOffer: session.aOffer, isA: false };
    return null;
}

function hasAnyTradeInvolvement(name) {
    if (getTradeSessionForUser(name)) return true;
    if (tradeRequests[name]) return true;
    return Object.keys(tradeRequests).some(key => tradeRequests[key] && tradeRequests[key].target == name);
}

function clearTradeRequestTimer(name) {
    if (tradeRequestTimers[name]) {
        clearTimeout(tradeRequestTimers[name]);
        delete tradeRequestTimers[name];
    }
}

function formatTradeOfferLines(offer) {
    const items = getDataCache('Item', []);
    const lines = [];
    if (Number(offer.gold || 0) > 0) lines.push('- 🪙 ' + comma(offer.gold));
    if (Number(offer.garnet || 0) > 0) lines.push('- 💠 ' + comma(offer.garnet));
    (offer.equipments || []).forEach(entry => {
        const data = getEquipmentData(entry.type, entry.id);
        if (!data) return;
        const level = Number(entry.level || 0);
        lines.push('- <' + data.rarity + '> ' + getEquipmentDisplayName(data, entry) + (level > 0 ? ' +' + level : ''));
    });
    (offer.cards || []).forEach(card => lines.push('- ' + formatUserCard(card)));
    Object.keys(offer.items || {}).forEach(itemId => {
        const count = Number(offer.items[itemId] || 0);
        if (count <= 0) return;
        const data = items[itemId];
        if (!data) return;
        lines.push('- ' + data.name + ' x' + comma(count));
    });
    return lines;
}

function formatTradeStatus(session) {
    const aLines = formatTradeOfferLines(session.aOffer);
    const bLines = formatTradeOfferLines(session.bOffer);
    const lines = [];
    lines.push('[ ' + session.a + '님의 등록 거래 품목 ]');
    if (aLines.length == 0) lines.push('- 없음');
    else lines.push(...aLines);
    lines.push('');
    lines.push('[ ' + session.b + '님의 등록 거래 품목 ]');
    if (bLines.length == 0) lines.push('- 없음');
    else lines.push(...bLines);
    lines.push('');
    lines.push('거래를 성사하시려면, 둘 다 아래 명령어를 입력해주세요.');
    lines.push('/RPGenius 거래성사');
    lines.push('/RPGenius 거래성사취소');
    lines.push('');
    lines.push('거래를 취소하시려면 아래 명령어를 입력해주세요.');
    lines.push('/RPGenius 거래취소');
    return lines.join('\n');
}

function resetTradeConfirmations(session) {
    session.revision++;
    session.aConfirmed = false;
    session.bConfirmed = false;
}

function refundOfferToUser(user, offer, receiveRewards = false) {
    if (Number(offer.gold || 0) > 0) user.gold = Number(user.gold || 0) + Number(offer.gold || 0);
    if (Number(offer.garnet || 0) > 0) user.garnet = Number(user.garnet || 0) + Number(offer.garnet || 0);
    if (!user.inventory) user.inventory = { card: [], item: [], equipment: [] };
    if (!Array.isArray(user.inventory.card)) user.inventory.card = [];
    if (!Array.isArray(user.inventory.equipment)) user.inventory.equipment = [];
    (offer.cards || []).forEach(card => user.inventory.card.push(card));
    (offer.equipments || []).forEach(equip => user.inventory.equipment.push(JSON.parse(JSON.stringify(equip))));
    const summary = {};
    Object.keys(offer.items || {}).forEach(itemId => {
        const count = Number(offer.items[itemId] || 0);
        if (count <= 0) return;
        if (receiveRewards) grantItemReward(user, Number(itemId), count, summary);
        else addInventoryItem(user, Number(itemId), count);
    });
    return summary;
}

async function cancelActiveTrade(session, reason, channel) {
    const aUser = await getRPGUserByName(session.a);
    const bUser = await getRPGUserByName(session.b);
    if (aUser) {
        refundOfferToUser(aUser, session.aOffer);
        delete aUser.tradeEscrow;
    }
    if (bUser) {
        refundOfferToUser(bUser, session.bOffer);
        delete bUser.tradeEscrow;
    }
    await commitTradeUsers([aUser, bUser].filter(Boolean));
    finishTradeSession(session, 'canceled', reason.replace(/^[⛔❌]\s*/, ''));
    if (channel && reason) channel.sendChat(reason);
}

function createTradeRequest(user, targetName, channel) {
    if (!targetName) return '❌ /RPGenius 거래신청 [닉네임]';
    if (targetName == user.name) return '❌ 자기 자신에게는 거래를 신청할 수 없습니다.';
    const target = userCacheById.get(userIdByName.get(targetName))?.raw;
    if (user.dispatch?.status === 'active' || target?.dispatch?.status === 'active') return '❌ 파견 중인 캐릭터와는 거래할 수 없습니다.';
    if (target && (target.accountId || target.id) === (user.accountId || user.id)) return '❌ 같은 계정의 캐릭터에게는 거래를 신청할 수 없습니다.';
    if (hasAnyTradeInvolvement(user.name)) return '❌ 이미 진행 중인 거래가 있습니다.';
    if (hasAnyTradeInvolvement(targetName)) return '❌ 상대방이 이미 다른 거래에 참여 중입니다.';
    tradeRequests[user.name] = { id: crypto.randomUUID(), target: targetName, createdAt: Date.now() };
    delete tradeResults[user.name]; delete tradeResults[targetName];
    clearTradeRequestTimer(user.name);
    tradeRequestTimers[user.name] = setTimeout(() => {
        if (tradeRequests[user.name] && tradeRequests[user.name].target == targetName) {
            delete tradeRequests[user.name];
            delete tradeRequestTimers[user.name];
            if (channel) channel.sendChat('⌛ ' + user.name + '님이 ' + targetName + '님에게 보낸 거래 신청이 자동으로 취소되었습니다.');
        }
    }, TRADE_REQUEST_TTL_MS);
    return '✅ ' + targetName + '님에게 거래를 신청했습니다.\n5분 안에 상대방이 /RPGenius 거래수락을 입력하지 않으면 자동으로 취소됩니다.';
}

function cancelTradeRequest(user, expected) {
    if (!tradeRequests[user.name]) return '❌ 진행 중인 거래 신청이 없습니다.';
    if (tradeRequests[user.name].processing || expected && expected !== tradeRequests[user.name].id) return '❌ 거래 신청이 변경되었습니다. 현재 상태를 확인해주세요.';
    const targetName = tradeRequests[user.name].target;
    delete tradeRequests[user.name];
    clearTradeRequestTimer(user.name);
    return '✅ ' + targetName + '님에 대한 거래 신청을 취소했습니다.';
}

async function acceptTradeRequest(user, expected) {
    const senderName = Object.keys(tradeRequests).find(key => tradeRequests[key] && tradeRequests[key].target == user.name);
    if (!senderName) return '❌ 수락할 거래 신청이 없습니다.';
    if (getTradeSessionForUser(user.name)) return '❌ 이미 진행 중인 거래가 있습니다.';
    const request = tradeRequests[senderName];
    if (request.processing || expected && expected !== request.id) return '❌ 거래 신청이 변경되었습니다. 현재 상태를 확인해주세요.';
    request.processing = true;
    const sender = await getRPGUserByName(senderName);
    if (!sender) { request.processing = false; return '❌ 거래 대상을 찾을 수 없습니다.'; }
    if ((sender.accountId || sender.id) === (user.accountId || user.id)) { request.processing = false; return '❌ 같은 계정의 캐릭터와는 거래할 수 없습니다.'; }
    const session = createTradeSession(senderName, user.name);
    session.processing = true;
    activeTrades[senderName] = session;
    activeTrades[user.name] = session;
    try {
        sender.tradeEscrow = { id: session.id, partner: user.name, offer: cloneUserRaw(session.aOffer), revision: 0 };
        user.tradeEscrow = { id: session.id, partner: senderName, offer: cloneUserRaw(session.bOffer), revision: 0 };
        await commitTradeUsers([sender, user]);
        delete tradeRequests[senderName]; clearTradeRequestTimer(senderName);
    } catch (error) {
        delete activeTrades[senderName]; delete activeTrades[user.name]; request.processing = false;
        throw error;
    } finally { session.processing = false; }
    return '✅ ' + senderName + '님과 ' + user.name + '님의 거래가 시작되었습니다.\n\n' + formatTradeStatus(session);
}

function parseTradeRegisterArgs(args) {
    const kind = args[1];
    if (!kind) return { error: '❌ /RPGenius 거래등록 [골드/가넷/카드/장비/아이템] ...' };
    if (kind == '골드' || kind == '가넷') {
        const amount = Number(args[2]);
        if (!Number.isSafeInteger(amount) || amount < 1) return { error: '❌ 금액은 1 이상의 정수여야 합니다.' };
        return { kind, amount };
    }
    if (kind == '카드' || kind == '장비') {
        const number = Number(args[2]);
        if (!Number.isInteger(number) || number < 1) return { error: '❌ 번호는 1 이상의 정수여야 합니다.' };
        return { kind, number };
    }
    if (kind == '아이템') {
        const rest = args.slice(2);
        if (rest.length == 0) return { error: '❌ /RPGenius 거래등록 아이템 [아이템명] <갯수>' };
        const last = rest[rest.length - 1];
        const hasCount = rest.length > 1 && /^\d+$/.test(last);
        const count = hasCount ? Number(last) : 1;
        const itemName = (hasCount ? rest.slice(0, -1) : rest).join(' ');
        if (!Number.isSafeInteger(count) || count < 1) return { error: '❌ 갯수는 1 이상의 정수여야 합니다.' };
        return { kind, itemName, count };
    }
    return { error: '❌ 지원하지 않는 거래 항목입니다.' };
}

async function registerTradeOffer(user, args, expected) {
    const session = getTradeSessionForUser(user.name);
    if (!session) return '❌ 진행 중인 거래가 없습니다.';
    const error = tradeVersionError(session, expected);
    if (error) return error;
    const before = cloneUserRaw(session);
    session.processing = true;
    try {
        const message = applyTradeOffer(user, args);
        if (message.startsWith('❌')) return message;
        const side = getMyTradeSide(session, user.name);
        user.tradeEscrow = { id: session.id, partner: side.partnerName, offer: cloneUserRaw(side.offer), revision: Number(user.tradeEscrow?.revision || 0) + 1 };
        await commitTradeUsers([user]);
        return message;
    } catch (error) { Object.assign(session, before); throw error; }
    finally { session.processing = false; }
}

function applyTradeOffer(user, args) {
    const session = getTradeSessionForUser(user.name);
    if (!session) return '❌ 진행 중인 거래가 없습니다.';
    const side = getMyTradeSide(session, user.name);
    if (!side) return '❌ 거래 세션 오류입니다.';
    const parsed = parseTradeRegisterArgs(args);
    if (parsed.error) return parsed.error;

    if (parsed.kind == '골드') {
        if (Number(user.gold || 0) < parsed.amount) return '❌ 골드가 부족합니다.';
        if (!Number.isSafeInteger(Number(side.offer.gold || 0) + parsed.amount)) return '❌ 등록할 수 있는 금액을 초과했습니다.';
        user.gold = Number(user.gold || 0) - parsed.amount;
        side.offer.gold = Number(side.offer.gold || 0) + parsed.amount;
        resetTradeConfirmations(session);
        return '✅ ' + comma(parsed.amount) + ' 골드를 등록했습니다.\n\n' + formatTradeStatus(session);
    }
    if (parsed.kind == '가넷') {
        if (Number(user.garnet || 0) < parsed.amount) return '❌ 가넷이 부족합니다.';
        if (!Number.isSafeInteger(Number(side.offer.garnet || 0) + parsed.amount)) return '❌ 등록할 수 있는 금액을 초과했습니다.';
        user.garnet = Number(user.garnet || 0) - parsed.amount;
        side.offer.garnet = Number(side.offer.garnet || 0) + parsed.amount;
        resetTradeConfirmations(session);
        return '✅ ' + comma(parsed.amount) + ' 가넷을 등록했습니다.\n\n' + formatTradeStatus(session);
    }
    if (parsed.kind == '카드') {
        if (!user.inventory || !Array.isArray(user.inventory.card)) return '❌ 인벤토리가 비어있습니다.';
        const card = user.inventory.card[parsed.number - 1];
        if (!card) return '❌ 존재하지 않는 카드 번호입니다.';
        user.inventory.card.splice(parsed.number - 1, 1);
        delete card.skin; // 아바타는 계정 해금 자산이라 카드 이동 시 해제된다
        delete card.statSkin;
        side.offer.cards.push(card);
        resetTradeConfirmations(session);
        return '✅ ' + formatUserCard(card) + ' 캐릭터 카드를 등록했습니다.\n\n' + formatTradeStatus(session);
    }
    if (parsed.kind == '장비') {
        const selected = getEquipmentByNumber(user, parsed.number);
        if (!selected) return '❌ 존재하지 않는 장비 번호입니다.';
        if (selected.source == 'equipped') return '❌ 장착 중인 장비는 거래할 수 없습니다.';
        const data = getEquipmentData(selected.equip.type || selected.type, selected.equip.id);
        if (!data) return '❌ 잘못된 장비 데이터입니다.';
        const tradeBlockReason = getEquipmentTradeBlockReason(selected.equip, user.name);
        if (tradeBlockReason) return '❌ ' + tradeBlockReason;
        const idx = user.inventory.equipment.indexOf(selected.equip);
        if (idx < 0) return '❌ 장비를 찾을 수 없습니다.';
        const equipCopy = cloneEquipmentInstance(selected.equip, selected.type);
        user.inventory.equipment.splice(idx, 1);
        side.offer.equipments.push(equipCopy);
        resetTradeConfirmations(session);
        return '✅ <' + getEquipmentRarityLabel(data, equipCopy) + '> ' + getEquipmentDisplayName(data, selected.equip) + (equipCopy.level > 0 ? ' +' + equipCopy.level : '') + ' 장비를 등록했습니다.\n\n' + formatTradeStatus(session);
    }
    if (parsed.kind == '아이템') {
        const items = getDataCache('Item', []);
        const itemId = items.findIndex(item => item.name == parsed.itemName);
        if (itemId == -1) return '❌ 존재하지 않는 아이템입니다.';
        const itemData = items[itemId];
        if (itemData.no_trade) return '❌ 거래 불가 아이템입니다.';
        if (getInventoryItemCount(user, itemId) < parsed.count) return '❌ 보유한 아이템이 부족합니다.';
        if (getTradableItemCount(user, itemId) < parsed.count) return '❌ 귀속 아이템은 거래할 수 없습니다. (거래 가능 ' + comma(getTradableItemCount(user, itemId)) + '개)';
        removeInventoryItem(user, itemId, parsed.count);
        side.offer.items[itemId] = Number(side.offer.items[itemId] || 0) + parsed.count;
        resetTradeConfirmations(session);
        return '✅ ' + itemData.name + ' 아이템을 ' + comma(parsed.count) + '개 등록했습니다.\n\n' + formatTradeStatus(session);
    }
    return '❌ 지원하지 않는 거래 항목입니다.';
}

function buildTradeGainLines(receivedOffer, itemSummary) {
    const items = getDataCache('Item', []);
    const lines = [];
    (receivedOffer.equipments || []).forEach(entry => {
        const data = getEquipmentData(entry.type, entry.id);
        if (!data) return;
        const level = Number(entry.level || 0);
        lines.push('- <' + getEquipmentRarityLabel(data, entry) + '> ' + data.name + (level > 0 ? ' +' + level : ''));
    });
    (receivedOffer.cards || []).forEach(card => {
        const cost = getCardTicketCost(card);
        lines.push('- ' + formatUserCard(card) + (cost > 0 ? ' (거래권 ' + comma(cost) + '장 소모)' : ''));
    });
    if (itemSummary) lines.push(...Object.keys(itemSummary).map(key => formatRewardSummaryEntry(key, itemSummary[key])));
    else Object.keys(receivedOffer.items || {}).forEach(itemId => {
        const count = Number(receivedOffer.items[itemId] || 0);
        if (count <= 0) return;
        const data = items[itemId];
        if (!data) return;
        lines.push('- ' + data.name + ' x' + comma(count));
    });
    if (Number(receivedOffer.gold || 0) > 0) {
        const fee = Math.round(receivedOffer.gold * TRADE_FEE_RATE);
        lines.push('- 🪙 ' + comma(receivedOffer.gold - fee) + ' (수수료 ' + Math.round(TRADE_FEE_RATE * 100) + '% 제외)');
    }
    if (Number(receivedOffer.garnet || 0) > 0) {
        const fee = Math.round(receivedOffer.garnet * TRADE_FEE_RATE);
        lines.push('- 💠 ' + comma(receivedOffer.garnet - fee) + ' (수수료 ' + Math.round(TRADE_FEE_RATE * 100) + '% 제외)');
    }
    return lines;
}

async function finalizeTrade(session, channel) {
    const aUser = await getRPGUserByName(session.a);
    const bUser = await getRPGUserByName(session.b);
    if (!aUser || !bUser) {
        await cancelActiveTrade(session, '❌ 거래 대상을 찾을 수 없어 거래가 취소되었습니다.', channel);
        return;
    }
    if ([...(session.aOffer.equipments || []), ...(session.bOffer.equipments || [])].some(equip => getEquipmentData(equip.type, equip.id)?.rarity === '초월')) {
        await cancelActiveTrade(session, '❌ 초월 장비는 거래할 수 없어 보관 품목을 돌려드렸습니다. 같은 계정의 장비 전송기를 이용해주세요.', channel);
        return;
    }
    const ticketId = getTradeTicketItemId();
    const aReceivesCards = session.bOffer.cards || [];
    const bReceivesCards = session.aOffer.cards || [];
    const aTicketsNeeded = aReceivesCards.reduce((sum, card) => sum + getCardTicketCost(card), 0);
    const bTicketsNeeded = bReceivesCards.reduce((sum, card) => sum + getCardTicketCost(card), 0);
    const aHasTickets = ticketId == -1 ? aTicketsNeeded == 0 : getInventoryItemCount(aUser, ticketId) >= aTicketsNeeded;
    const bHasTickets = ticketId == -1 ? bTicketsNeeded == 0 : getInventoryItemCount(bUser, ticketId) >= bTicketsNeeded;
    if (!aHasTickets || !bHasTickets) {
        const fail = !aHasTickets ? aUser.name : bUser.name;
        await cancelActiveTrade(session, '❌ ' + fail + '님의 거래권이 부족하여 거래가 성사되지 못했습니다.', channel);
        return;
    }
    const aCardSpace = getRemainingCardInventorySpace(aUser);
    const bCardSpace = getRemainingCardInventorySpace(bUser);
    if (aCardSpace < aReceivesCards.length || bCardSpace < bReceivesCards.length) {
        const fail = aCardSpace < aReceivesCards.length ? aUser.name : bUser.name;
        await cancelActiveTrade(session, '❌ ' + fail + '님의 캐릭터 카드 인벤토리가 가득 차서 거래가 성사되지 못했습니다.', channel);
        return;
    }

    if (aTicketsNeeded > 0) removeInventoryItem(aUser, ticketId, aTicketsNeeded);
    if (bTicketsNeeded > 0) removeInventoryItem(bUser, ticketId, bTicketsNeeded);

    const aReceive = {
        gold: session.bOffer.gold ? session.bOffer.gold - Math.round(session.bOffer.gold * TRADE_FEE_RATE) : 0,
        garnet: session.bOffer.garnet ? session.bOffer.garnet - Math.round(session.bOffer.garnet * TRADE_FEE_RATE) : 0,
        cards: session.bOffer.cards,
        equipments: (session.bOffer.equipments || []).map(equip => markEquipmentTraded(equip)),
        items: session.bOffer.items
    };
    const bReceive = {
        gold: session.aOffer.gold ? session.aOffer.gold - Math.round(session.aOffer.gold * TRADE_FEE_RATE) : 0,
        garnet: session.aOffer.garnet ? session.aOffer.garnet - Math.round(session.aOffer.garnet * TRADE_FEE_RATE) : 0,
        cards: session.aOffer.cards,
        equipments: (session.aOffer.equipments || []).map(equip => markEquipmentTraded(equip)),
        items: session.aOffer.items
    };
    const aItemSummary = refundOfferToUser(aUser, aReceive, true);
    const bItemSummary = refundOfferToUser(bUser, bReceive, true);

    delete aUser.tradeEscrow; delete bUser.tradeEscrow;
    await commitTradeUsers([aUser, bUser]);
    finishTradeSession(session, 'completed', '거래가 완료되었습니다.', { [session.a]: aReceive, [session.b]: bReceive });

    const lines = ['✅ 거래가 성사되었습니다!', ''];
    const aGain = buildTradeGainLines(session.bOffer, aItemSummary);
    const bGain = buildTradeGainLines(session.aOffer, bItemSummary);
    lines.push('[ ' + aUser.name + '님 획득 결과 ]');
    if (aGain.length == 0) lines.push('- 없음'); else lines.push(...aGain);
    lines.push('');
    lines.push('[ ' + bUser.name + '님 획득 결과 ]');
    if (bGain.length == 0) lines.push('- 없음'); else lines.push(...bGain);
    if (channel) channel.sendChat(lines.join('\n'));
}

async function confirmTrade(user, channel, expected) {
    const session = getTradeSessionForUser(user.name);
    if (!session) return '❌ 진행 중인 거래가 없습니다.';
    const error = tradeVersionError(session, expected);
    if (error) return error;
    const side = getMyTradeSide(session, user.name);
    if (!side) return '❌ 거래 세션 오류입니다.';
    if (side.isA) session.aConfirmed = true;
    else session.bConfirmed = true;
    if (session.aConfirmed && session.bConfirmed) {
        session.processing = true;
        try { await finalizeTrade(session, channel); }
        catch (error) { session.aConfirmed = false; session.bConfirmed = false; throw error; }
        finally { session.processing = false; }
        return null;
    }
    return '✅ ' + user.name + '님이 거래를 성사시키고자 합니다.';
}

function unconfirmTrade(user, expected) {
    const session = getTradeSessionForUser(user.name);
    if (!session) return '❌ 진행 중인 거래가 없습니다.';
    const error = tradeVersionError(session, expected);
    if (error) return error;
    const side = getMyTradeSide(session, user.name);
    if (!side) return '❌ 거래 세션 오류입니다.';
    if (side.isA) session.aConfirmed = false;
    else session.bConfirmed = false;
    return '🛑 ' + user.name + '님이 거래 성사 요청을 취소했습니다.';
}

async function cancelTradeByUser(user, channel, expected) {
    const session = getTradeSessionForUser(user.name);
    if (!session) return '❌ 진행 중인 거래가 없습니다.';
    const error = tradeVersionError(session, expected);
    if (error) return error;
    session.processing = true;
    try { await cancelActiveTrade(session, '⛔ ' + user.name + '님이 거래를 취소했습니다.', channel); }
    finally { session.processing = false; }
    return null;
}

// 기본키(id)로 유저 조회 — 캐시 우선, 미스 시 점 조회 폴백(외부 프로세스 생성 대비) 후 캐시 편입
async function getUserByPrimaryId(id) {
    await ensureUserCacheReady();
    const entry = userCacheById.get(id);
    if (entry) return makeUserFromCacheEntry(entry);
    try {
        const res = await docClient.send(new GetCommand({ TableName: TABLE_NAME, Key: { id: id } }));
        if (res && res.Item) return makeUserFromCacheEntry(putUserCacheEntry(res.Item));
        return null;
    } catch (e) {
        console.log('getUserByPrimaryId error:', e);
        return null;
    }
}

// ===== senderId → accountId 매핑 (rpgenius_sid) =====
async function getAccountIdBySid(senderId) {
    try {
        const res = await docClient.send(new GetCommand({ TableName: SID_TABLE_NAME, Key: { senderId: senderId } }));
        return res && res.Item && typeof res.Item.accountId != 'undefined' ? res.Item.accountId : null;
    } catch (e) {
        console.log('getAccountIdBySid error:', e);
        return null;
    }
}

async function putSidMapping(senderId, accountId) {
    try {
        await docClient.send(new PutCommand({ TableName: SID_TABLE_NAME, Item: { senderId: senderId, accountId: accountId } }));
    } catch (e) {
        console.error('[sid] put 실패 (' + senderId + '):', e.message);
    }
}

async function deleteSidMapping(senderId) {
    try {
        await docClient.send(new DeleteCommand({ TableName: SID_TABLE_NAME, Key: { senderId: senderId } }));
    } catch (e) {
        console.error('[sid] delete 실패 (' + senderId + '):', e.message);
    }
}

// ===== 메일함 (rpgenius_mail) =====
// 메일 본문/선물은 rpgenius_mail 테이블(키 id)에 1건=1아이템으로 저장.
// 수신자의 user.mail에는 { id, read, readAt, claimed }만 보관.
function genMailId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

async function getMailRecord(id) {
    try {
        const res = await docClient.send(new GetCommand({ TableName: MAIL_TABLE_NAME, Key: { id: String(id) } }));
        return res && res.Item ? res.Item : null;
    } catch (e) {
        console.error('[mail] get 실패 (' + id + '):', e.message);
        return null;
    }
}

async function putMailRecord(record) {
    await docClient.send(new PutCommand({ TableName: MAIL_TABLE_NAME, Item: record }));
}

async function deleteMailRecord(id) {
    try {
        await docClient.send(new DeleteCommand({ TableName: MAIL_TABLE_NAME, Key: { id: String(id) } }));
    } catch (e) {
        console.error('[mail] delete 실패 (' + id + '):', e.message);
    }
}

function mailGoldFee(amount, recipient, nowArg) {
    return Math.max(MAIL_GOLD_FEE_MIN, Math.floor(Number(amount || 0) * getMailFeeRate(recipient, nowArg)));
}

// 선물 1개를 표시용 객체로 변환. 아이콘 URL은 server.js가 후처리로 채운다(이 모듈엔 이미지 헬퍼가 없음).
function describeMailGift(gift) {
    if (!gift || !gift.type) return null;
    if (gift.type == 'gold') return { type: 'gold', amount: Number(gift.amount || 0), name: '골드', label: comma(gift.amount) + ' 골드' };
    if (gift.type == 'garnet') return { type: 'garnet', amount: Number(gift.amount || 0), name: '가넷', label: comma(gift.amount) + ' 가넷' };
    if (gift.type == 'point') return { type: 'point', amount: Number(gift.amount || 0), name: '포인트', label: comma(gift.amount) + 'P' };
    if (gift.type == 'equipment') {
        const eq = gift.equip || {};
        const data = getEquipmentData(eq.type, eq.id);
        const name = data ? getEquipmentDisplayName(data, eq) : '장비';
        const lvl = Number(eq.level || 0);
        return { type: 'equipment', equipType: eq.type, equipId: Number(eq.id), rarity: data ? data.rarity : '', level: lvl, name, label: name + (lvl > 0 ? ' +' + lvl : ''), payload: eq };
    }
    if (gift.type == 'pet') {
        const p = gift.pet || {};
        const data = getPetData(p.id);
        const lvl = Number(p.level || 0);
        const name = data ? data.name : '펫';
        return { type: 'pet', petId: Number(p.id), level: lvl, name, label: name + (lvl > 0 ? ' +' + lvl : ''), payload: p };
    }
    if (gift.type == 'item') {
        const items = getDataCache('Item', []);
        const data = items[Number(gift.id)];
        const name = data ? data.name : '아이템';
        return { type: 'item', id: Number(gift.id), count: Number(gift.count || 0), name, label: name + ' x' + comma(gift.count) };
    }
    if (gift.type == 'card') {
        const c = gift.card || {};
        let label;
        try { label = formatUserCard({ id: Number(c.id), star: Number(c.star || 0), type: c.type || '일반' }); }
        catch (_) { label = '캐릭터 카드'; }
        return { type: 'card', cardId: Number(c.id), star: Number(c.star || 0), cardType: c.type || '일반', name: label, label };
    }
    if (gift.type == 'title') {
        const t = getTitleById(gift.titleId);
        const name = t ? t.name : '알 수 없는 칭호';
        return { type: 'title', titleId: gift.titleId, name, label: '🏅 칭호 「' + name + '」' };
    }
    if (gift.type == 'avatar') {
        const key = avatarKey(gift);
        const name = getFashionData().find(f => f && avatarKey(f) === key)?.name || gift.name || '알 수 없는 아바타';
        const grade = getAvatarGradeByName(key);
        return { type: 'avatar', avatarName: key, grade: grade || '일반', name: name + ' 아바타', label: '🧥 ' + name + ' 아바타' + (grade && grade != '일반' ? ' [' + grade + ']' : '') };
    }
    return null;
}

function serializeMail(record, entry) {
    const gifts = Array.isArray(record.gifts) ? record.gifts : [];
    const hasGifts = gifts.length > 0;
    return {
        id: record.id,
        from: record.fromName || (record.gm ? 'GM' : '시스템'),
        gm: !!record.gm,
        subject: record.subject || '(제목 없음)',
        body: record.body || '',
        createdAt: Number(record.createdAt || 0),
        read: !!entry.read,
        hasGifts,
        claimed: hasGifts ? !!entry.claimed : true,
        returned: !!entry.returned,
        returnable: !entry.claimed && !!record.fromId && !record.gm && !record.returned && gifts.some(gift => gift.type === 'card'),
        cardTickets: !record.fromId || record.gm || record.returned ? 0 : gifts.filter(gift => gift.type === 'card').reduce((sum, gift) => sum + getCardTicketCost(gift.card), 0),
        gifts: gifts.map(describeMailGift).filter(Boolean)
    };
}

const MAIL_PAGE_SIZE = 20;

// 현재 페이지(최대 100키)만 BatchGet으로 본문 조회
async function batchGetMailRecords(ids) {
    const map = {};
    let keys = [...new Set(ids.map(String))].map(id => ({ id }));
    if (!keys.length) return map;
    try {
        // BatchGet은 한 번에 최대 100키. 페이지 크기(20)면 단일 요청이지만 UnprocessedKeys는 재시도.
        while (keys.length) {
            const res = await docClient.send(new BatchGetCommand({ RequestItems: { [MAIL_TABLE_NAME]: { Keys: keys } } }));
            (res.Responses && res.Responses[MAIL_TABLE_NAME] || []).forEach(item => { map[item.id] = item; });
            const un = res.UnprocessedKeys && res.UnprocessedKeys[MAIL_TABLE_NAME] && res.UnprocessedKeys[MAIL_TABLE_NAME].Keys;
            keys = un && un.length ? un : [];
        }
    } catch (e) {
        console.error('[mail] batchGet 실패:', e.message);
    }
    return map;
}

// 수신자 메일함 조회(서버 페이지네이션, 페이지당 20). 3일 지난(읽음+선물수령) 메일 lazy 청소.
async function getMailbox(user, page) {
    page = Math.max(1, Number(page) || 1);
    const now = Date.now();
    // 1) 청소: 읽음 + 3일 경과 + 수령완료 → 본문 삭제 (레코드 조회 없이 엔트리 필드만으로 판단)
    const kept = [];
    let changed = false;
    for (const e of (Array.isArray(user.mail) ? user.mail : [])) {
        if (e.read && e.readAt && (now - e.readAt) >= MAIL_READ_TTL_MS && e.claimed) {
            if (!e.shared) await deleteMailRecord(e.id); // 공유(전체발송) 레코드는 다른 유저가 참조하므로 본문 삭제 금지
            changed = true;
            continue;
        }
        kept.push(e);
    }
    // 2) 최신순 정렬한 사본으로 페이지 산정 (저장 배열 순서는 유지)
    const sorted = kept.slice().sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
    const unread = sorted.filter(e => !e.read).length;
    const total = sorted.length;
    const totalPages = Math.max(1, Math.ceil(total / MAIL_PAGE_SIZE));
    if (page > totalPages) page = totalPages;
    const start = (page - 1) * MAIL_PAGE_SIZE;
    const pageEntries = sorted.slice(start, start + MAIL_PAGE_SIZE);
    // 3) 현재 페이지 본문만 BatchGet
    const recordMap = await batchGetMailRecords(pageEntries.map(e => e.id));
    const mails = [];
    const goneIds = new Set();
    pageEntries.forEach(e => {
        const rec = recordMap[e.id];
        if (!rec) { goneIds.add(e.id); changed = true; return; } // 본문 사라진 고아 엔트리 제거
        mails.push(serializeMail(rec, e));
    });
    if (changed) { user.mail = kept.filter(e => !goneIds.has(e.id)); await user.save(); }
    return { mails, unread, page, totalPages, total };
}

function countUnreadMail(user) {
    return (Array.isArray(user.mail) ? user.mail : []).filter(m => !m.read).length;
}

function markMailRead(user, id) {
    const e = (user.mail || []).find(m => m.id == id);
    if (!e || e.read) return false;
    e.read = true;
    e.readAt = Date.now();
    return true;
}

// 선물 수령: 메일의 선물을 수신자 인벤토리/재화로 지급
async function claimMailGifts(user, id) {
    const e = (user.mail || []).find(m => m.id == id);
    if (!e) return { error: '메일을 찾을 수 없습니다.' };
    if (e.claimed) return { error: '이미 선물을 수령했습니다.' };
    const rec = await getMailRecord(id);
    if (!rec) return { error: '메일 정보를 불러올 수 없습니다.' };
    const gifts = Array.isArray(rec.gifts) ? rec.gifts : [];
    const cards = gifts.filter(gift => gift.type === 'card' && gift.card);
    if (getRemainingCardInventorySpace(user) < cards.length) return { error: '카드 가방의 공간이 부족합니다.' };
    const ticketCost = !rec.fromId || rec.gm || rec.returned ? 0 : cards.reduce((sum, gift) => sum + getCardTicketCost(gift.card), 0);
    const ticketId = getTradeTicketItemId();
    if (ticketCost > 0 && (ticketId < 0 || getInventoryItemCount(user, ticketId) < ticketCost)) return { error: '거래권 ' + ticketCost + '장이 필요합니다. 수령하지 않고 반송할 수도 있습니다.' };
    if (ticketCost > 0) removeInventoryItem(user, ticketId, ticketCost);
    if (!user.inventory) user.inventory = { card: [], item: [], equipment: [], pet: [] };
    if (!Array.isArray(user.inventory.card)) user.inventory.card = [];
    if (!Array.isArray(user.inventory.equipment)) user.inventory.equipment = [];
    if (!Array.isArray(user.inventory.pet)) user.inventory.pet = [];
    const lines = [];
    gifts.forEach(g => {
        if (g.type == 'gold') { user.gold = Number(user.gold || 0) + Number(g.amount || 0); lines.push('🪙 ' + comma(g.amount) + ' 골드'); }
        else if (g.type == 'garnet') { user.garnet = Number(user.garnet || 0) + Number(g.amount || 0); lines.push('💠 ' + comma(g.amount) + ' 가넷'); }
        else if (g.type == 'point') { user.point = Number(user.point || 0) + Number(g.amount || 0); lines.push('💰 ' + comma(g.amount) + 'P'); }
        else if (g.type == 'equipment' && g.equip) { user.inventory.equipment.push(JSON.parse(JSON.stringify(g.equip))); const d = describeMailGift(g); lines.push(d ? d.label : '장비'); }
        else if (g.type == 'pet' && g.pet) { user.inventory.pet.push(clonePetInstance(g.pet)); const d = describeMailGift(g); lines.push(d ? d.label : '펫'); }
        else if (g.type == 'card' && g.card) { user.inventory.card.push(structuredClone(g.card)); const d = describeMailGift(g); lines.push(d ? d.label : '캐릭터 카드'); }
        else if (g.type == 'item') { lines.push(...formatItemReward(grantItemReward(user, Number(g.id), Number(g.count || 0)))); }
        else if (g.type == 'title') { const t = getTitleById(g.titleId); const first = unlockTitle(user, g.titleId); lines.push('🏅 칭호 「' + (t ? t.name : g.titleId) + '」' + (first ? '' : ' (이미 보유)')); }
        else if (g.type == 'avatar') { unlockAvatar(user, avatarKey(g), Number(g.trades || 0), g); lines.push('🧥 ' + describeMailGift(g).name); }
    });
    e.claimed = true;
    if (!e.read) { e.read = true; e.readAt = Date.now(); }
    if (id.startsWith('black-market:')) await commitBlackMarket(null, null, user);
    else await user.save();
    return { ok: true, lines };
}

async function returnMailGifts(user, id) {
    const entry = (user.mail || []).find(mail => mail.id === id);
    if (!entry || entry.claimed) return { error: '아직 수령하지 않은 우편만 반송할 수 있습니다.' };
    const record = await getMailRecord(id);
    if (!record?.fromId || record.gm || record.returned || !(record.gifts || []).some(gift => gift.type === 'card')) return { error: '반송할 수 없는 우편입니다.' };
    const sender = record.fromId ? await getUserByPrimaryId(record.fromId) : await getRPGUserByName(record.fromName);
    if (!sender) return { error: '발신 캐릭터를 찾을 수 없습니다.' };
    const returned = { ...record, id: 'return:' + id, fromName: user.name, fromId: user.id, toName: sender.name,
        toId: sender.id, subject: '[반송] ' + record.subject, returned: true, createdAt: Date.now() };
    entry.claimed = true; entry.returned = true; entry.read = true; entry.readAt = Date.now();
    sender.mail.push({ id: returned.id, read: false, claimed: false, createdAt: returned.createdAt });
    sender.mailNotified = false;
    await getCharacterStore().commit([user, sender], { keys: ['mail', 'mailNotified'], extras: [{ Put: {
        TableName: MAIL_TABLE_NAME, Item: returned, ConditionExpression: 'attribute_not_exists(id)'
    } }] });
    return { ok: true };
}

// 메일 발송(플레이어 간). giftSpecs: 웹에서 전달된 선물 지정 배열.
//   {type:'gold'|'garnet'|'point', amount} | {type:'equipment', number} | {type:'pet', index} | {type:'item', id, count}
async function sendMail(sender, recipientName, subject, body, giftSpecs) {
    const toName = String(recipientName || '').trim();
    if (!toName) return { error: '받는 사람을 입력해주세요.' };
    if (toName == sender.name) return { error: '자신에게는 메일을 보낼 수 없습니다.' };
    const recipient = await getRPGUserByName(toName);
    if (!recipient) return { error: '존재하지 않는 닉네임입니다.' };
    if (recipient.id === sender.id) return { error: '자신에게는 메일을 보낼 수 없습니다.' };
    subject = String(subject || '').trim().slice(0, 50) || '(제목 없음)';
    body = String(body || '').trim().slice(0, 1000);
    const specs = Array.isArray(giftSpecs) ? giftSpecs : [];
    if (specs.length > MAIL_GIFT_MAX) return { error: '선물은 최대 ' + MAIL_GIFT_MAX + '개까지 담을 수 있습니다.' };

    // 1차: 비변형 검증 + 대상 수집 (중복 선택은 인덱스 꼬임/복제 위험 → 거부)
    const resolved = [];
    let feeTotal = 0;
    const usedEquip = new Set();
    const usedPet = new Set();
    const usedCards = new Set();
    const usedAvatar = new Set();
    const itemReq = {};
    const currencyReq = { gold: 0, garnet: 0, point: 0 };
    for (const spec of specs) {
        if (spec.type == 'gold' || spec.type == 'garnet' || spec.type == 'point') {
            if ((sender.accountId || sender.id) === (recipient.accountId || recipient.id)) return { error: '같은 계정의 공용 재화는 우편으로 보낼 필요가 없습니다.' };
            const currencyName = spec.type == 'gold' ? '골드' : spec.type == 'garnet' ? '가넷' : '포인트';
            const amount = Math.floor(Number(spec.amount || 0));
            if (!(amount > 0)) return { error: currencyName + ' 수량이 올바르지 않습니다.' };
            currencyReq[spec.type] += amount;
            const balance = Number(sender[spec.type] || 0);
            if (balance < currencyReq[spec.type]) return { error: currencyName + '가 부족합니다.' };
            const fee = spec.type == 'point' ? 0 : mailGoldFee(amount, recipient);
            const recv = amount - fee;
            if (recv < 1) return { error: currencyName + ' 선물은 수수료(' + comma(fee) + ') 이상이어야 합니다.' };
            feeTotal += fee;
            resolved.push({ kind: spec.type, amount, recv });
        } else if (spec.type == 'card') {
            const index = Number(spec.index), card = sender.inventory.card?.[index];
            if (!Number.isInteger(index) || index < 0 || !card || card.locked || usedCards.has(index)) return { error: '카드가 없거나 잠겨 있거나 중복 선택되었습니다.' };
            usedCards.add(index);
            resolved.push({ kind: 'card', index, card });
        } else if (spec.type == 'equipment') {
            const number = Number(spec.number);
            if (usedEquip.has(number)) return { error: '같은 장비를 중복으로 담을 수 없습니다.' };
            usedEquip.add(number);
            const selected = getEquipmentByNumber(sender, number);
            if (!selected) return { error: '존재하지 않는 장비입니다.' };
            if (selected.source == 'equipped') return { error: '장착 중인 장비는 보낼 수 없습니다.' };
            const reason = getEquipmentTradeBlockReason(selected.equip, sender.name);
            if (reason) return { error: reason };
            resolved.push({ kind: 'equipment', selected });
        } else if (spec.type == 'pet') {
            const index = Number(spec.index);
            if (usedPet.has(index)) return { error: '같은 펫을 중복으로 담을 수 없습니다.' };
            usedPet.add(index);
            const pet = sender.inventory && Array.isArray(sender.inventory.pet) ? sender.inventory.pet[index] : null;
            if (!pet) return { error: '존재하지 않는 펫입니다.' };
            if (!isPetTradable(pet)) return { error: '거래 가능 횟수가 없는 펫입니다.' };
            resolved.push({ kind: 'pet', index, pet });
        } else if (spec.type == 'item') {
            const items = getDataCache('Item', []);
            const id = Number(spec.id);
            const data = items[id];
            if (!data) return { error: '존재하지 않는 아이템입니다.' };
            if (data.no_trade) return { error: '거래 불가 아이템입니다: ' + data.name };
            const count = Math.floor(Number(spec.count || 0));
            if (!(count > 0)) return { error: '아이템 수량이 올바르지 않습니다.' };
            itemReq[id] = (itemReq[id] || 0) + count; // 같은 아이템 여러 슬롯 누적 검증
            if (getInventoryItemCount(sender, id) < itemReq[id]) return { error: '보유한 아이템이 부족합니다: ' + data.name };
            if (getTradableItemCount(sender, id) < itemReq[id]) return { error: '귀속 아이템은 선물할 수 없습니다: ' + data.name + ' (거래 가능 ' + comma(getTradableItemCount(sender, id)) + '개)' };
            resolved.push({ kind: 'item', id, count });
        } else if (spec.type == 'avatar') {
            const avatarName = String(spec.name || '').trim();
            const selected = findUserAvatar(sender, avatarName, spec.avatarId);
            if (!selected) return { error: '보유하지 않은 아바타입니다.' };
            if (usedAvatar.has(selected.id)) return { error: '같은 아바타를 중복으로 담을 수 없습니다.' };
            usedAvatar.add(selected.id);
            const blockReason = getAvatarTradeBlockReason(sender, avatarName, selected.id);
            if (blockReason) return { error: blockReason };
            resolved.push({ kind: 'avatar', name: avatarName, avatarId: selected.id });
        } else {
            return { error: '지원하지 않는 선물 종류입니다.' };
        }
    }

    // 2차: 실제 차감 + 선물 객체 생성 (역순 splice로 인덱스 안정)
    const senderBefore = {
        gold: Number(sender.gold || 0),
        garnet: Number(sender.garnet || 0),
        point: Number(sender.point || 0),
        inventory: JSON.parse(JSON.stringify(sender.inventory || { card: [], item: [], equipment: [], pet: [] })),
        avatars: JSON.parse(JSON.stringify(getUserAvatars(sender))),
        main_card: JSON.parse(JSON.stringify(sender.main_card || {})),
        card_slot: JSON.parse(JSON.stringify(sender.card_slot || []))
    };
    const gifts = [];
    const equipIndices = [];
    const petIndices = [];
    const cardIndices = [];
    resolved.forEach(r => {
        if (r.kind == 'gold') { sender.gold = Number(sender.gold || 0) - r.amount; gifts.push({ type: 'gold', amount: r.recv }); }
        else if (r.kind == 'garnet') { sender.garnet = Number(sender.garnet || 0) - r.amount; gifts.push({ type: 'garnet', amount: r.recv }); }
        else if (r.kind == 'point') { sender.point = Number(sender.point || 0) - r.amount; gifts.push({ type: 'point', amount: r.recv }); }
        else if (r.kind == 'card') {
            const copy = structuredClone(r.card);
            for (const key of ['skin', 'statSkin', 'avatarId', 'statAvatarId']) delete copy[key];
            cardIndices.push(r.index);
            gifts.push({ type: 'card', card: copy });
        }
        else if (r.kind == 'equipment') {
            const idx = sender.inventory.equipment.indexOf(r.selected.equip);
            const copy = cloneEquipmentInstance(r.selected.equip, r.selected.type);
            markEquipmentTraded(copy);
            if (idx >= 0) equipIndices.push(idx);
            gifts.push({ type: 'equipment', equip: copy });
        } else if (r.kind == 'pet') {
            const copy = clonePetInstance(r.pet);
            markPetTraded(copy);
            petIndices.push(r.index);
            gifts.push({ type: 'pet', pet: copy });
        } else if (r.kind == 'item') {
            removeInventoryItem(sender, r.id, r.count);
            gifts.push({ type: 'item', id: r.id, count: r.count });
        } else if (r.kind == 'avatar') {
            const removed = removeUserAvatar(sender, r.name, r.avatarId);
            gifts.push({ ...removed, type: 'avatar', trades: Number(removed.trades || 0) + 1 });
        }
    });
    equipIndices.sort((a, b) => b - a).forEach(i => sender.inventory.equipment.splice(i, 1));
    petIndices.sort((a, b) => b - a).forEach(i => sender.inventory.pet.splice(i, 1));
    cardIndices.sort((a, b) => b - a).forEach(i => sender.inventory.card.splice(i, 1));

    const record = {
        id: genMailId(),
        fromName: sender.name,
        fromId: sender.id,
        toName: recipient.name,
        toId: recipient.id,
        subject,
        body,
        gifts,
        createdAt: Date.now()
    };
    const mailEntry = { id: record.id, read: false, readAt: null, claimed: gifts.length === 0, createdAt: record.createdAt };
    const senderChanges = {};
    const senderExpected = {};
    ['gold', 'garnet', 'point'].forEach(key => {
        if (currencyReq[key] > 0) {
            senderChanges[key] = Number(sender[key] || 0);
            senderExpected[key] = senderBefore[key];
        }
    });
    if (resolved.some(r => ['card', 'equipment', 'pet', 'item'].includes(r.kind))) {
        senderChanges.inventory = sender.inventory;
        senderExpected.inventory = senderBefore.inventory;
    }
    if (resolved.some(r => r.kind == 'avatar')) {
        senderChanges.avatars = getUserAvatars(sender);
        senderExpected.avatars = senderBefore.avatars;
        // 아바타 해제로 카드 스킨이 바뀌었을 수 있으므로 카드 상태도 함께 커밋 (expected는 변형 전 스냅샷)
        if (!senderChanges.inventory) {
            senderChanges.inventory = sender.inventory;
            senderExpected.inventory = senderBefore.inventory;
        }
        senderChanges.main_card = sender.main_card;
        senderExpected.main_card = senderBefore.main_card;
        senderChanges.card_slot = sender.card_slot;
        senderExpected.card_slot = senderBefore.card_slot;
    }

    if (sender.accountId || recipient.accountId) {
        recipient.mail.push(mailEntry);
        recipient.mailNotified = false;
        if (currencyReq.point > 0) pointUsage.record(sender, { amount: currencyReq.point, kind: 'transfer', category: 'mail', action: 'send', productName: '포인트 우편 발송', details: { recipient: recipient.name } });
        try {
            await getCharacterStore().commit([sender, recipient], { extras: [{ Put: {
                TableName: MAIL_TABLE_NAME, Item: record, ConditionExpression: 'attribute_not_exists(id)'
            } }] });
        } catch (error) {
            Object.assign(sender, senderBefore);
            return { error: '보유 정보가 변경되었거나 메일 저장에 실패했습니다. 다시 시도해주세요.' };
        }
        return { ok: true, mailId: record.id, fee: feeTotal };
    }

    const transactItems = [];
    const changedKeys = Object.keys(senderChanges);
    if (changedKeys.length > 0) {
        const names = {};
        const values = {};
        changedKeys.forEach(key => {
            names['#' + key] = key;
            values[':new_' + key] = senderChanges[key];
            values[':old_' + key] = senderExpected[key];
        });
        transactItems.push({ Update: {
            TableName: TABLE_NAME,
            Key: { id: sender.id },
            UpdateExpression: 'SET ' + changedKeys.map(key => '#' + key + '=:new_' + key).join(','),
            ConditionExpression: 'attribute_exists(id) AND ' + changedKeys.map(key => '#' + key + '=:old_' + key).join(' AND '),
            ExpressionAttributeNames: names,
            ExpressionAttributeValues: values
        } });
    }
    transactItems.push({ Put: {
        TableName: MAIL_TABLE_NAME,
        Item: record,
        ConditionExpression: 'attribute_not_exists(id)'
    } });
    transactItems.push({ Update: {
        TableName: TABLE_NAME,
        Key: { id: recipient.id },
        UpdateExpression: 'SET #mail=list_append(if_not_exists(#mail,:empty),:entries),#mailNotified=:notified',
        ConditionExpression: 'attribute_exists(id)',
        ExpressionAttributeNames: { '#mail': 'mail', '#mailNotified': 'mailNotified' },
        ExpressionAttributeValues: { ':empty': [], ':entries': [mailEntry], ':notified': false }
    } });

    try {
        // 지연 flush로 DB가 캐시보다 뒤처져 있으면 조건 검사가 어긋나므로, 트랜잭션 전에 두 유저를 DB에 정렬한다
        await flushCachedUser(sender.id);
        await flushCachedUser(recipient.id);
        await docClient.send(new TransactWriteCommand({ TransactItems: transactItems }));
    } catch (e) {
        sender.gold = senderBefore.gold;
        sender.garnet = senderBefore.garnet;
        sender.point = senderBefore.point;
        sender.inventory = senderBefore.inventory;
        sender.avatars = senderBefore.avatars;
        sender.main_card = senderBefore.main_card;
        sender.card_slot = senderBefore.card_slot;
        console.error('[mail] send transaction 실패 (' + sender.name + ' → ' + recipient.name + '):', e.message);
        return { error: '보유 정보가 변경되었거나 메일 저장에 실패했습니다. 다시 시도해주세요.' };
    }
    if (sender.__loaded) changedKeys.forEach(key => { sender.__loaded[key] = JSON.stringify(senderChanges[key]); });
    // DB에 직접 기록된 변경을 캐시에도 반영 (발신자 차감분 + 수신자 메일 엔트리)
    applyDirectDbWriteToCache(sender.id, senderChanges);
    const recipientEntry = userCacheById.get(recipient.id);
    const recipientMail = recipientEntry && Array.isArray(recipientEntry.raw.mail) ? recipientEntry.raw.mail : [];
    applyDirectDbWriteToCache(recipient.id, { mail: recipientMail.concat([mailEntry]), mailNotified: false });
    return { ok: true, mailId: record.id, fee: feeTotal };
}

const BROADCAST_GIFT_MAX = 10;

// 관리자 전체 발송: 선물을 합성(인벤토리 무소모·수수료 없음)해 단일 공유 레코드로 만들고 모든 유저에게 배포.
// giftSpecs:
//   {type:'gold'|'garnet', amount}
//   {type:'item', id, count}                 // 거래불가 아이템도 가능
//   {type:'card', cardId, star, jobType}     // 일반/전직/각성
//   {type:'equipment', equipType, id, level, advanced:{potential,rolled,soul,locked}}
//   {type:'pet', id, level}
//   {type:'avatar', name}                     // 아바타 해금 지급 (이미 보유자는 수령 시 '(이미 보유)')
// 관리자 발송 선물 스펙(specs)을 검증해 최종 gifts 배열로 변환. 실패 시 {error}.
function buildGmMailGifts(specs) {
    if (specs.length > BROADCAST_GIFT_MAX) return { error: '선물은 최대 ' + BROADCAST_GIFT_MAX + '개까지 담을 수 있습니다.' };

    const characterCards = readJson(CHARACTER_CARDS_PATH, []);
    const items = getDataCache('Item', []);
    const gifts = [];
    for (const spec of specs) {
        if (spec.type == 'gold' || spec.type == 'garnet' || spec.type == 'point') {
            const amount = Math.floor(Number(spec.amount || 0));
            if (!(amount > 0)) return { error: (spec.type == 'gold' ? '골드' : spec.type == 'garnet' ? '가넷' : '포인트') + ' 수량이 올바르지 않습니다.' };
            gifts.push({ type: spec.type, amount });
        } else if (spec.type == 'item') {
            const id = Number(spec.id);
            if (!items[id]) return { error: '존재하지 않는 아이템입니다. (id ' + spec.id + ')' };
            const count = Math.floor(Number(spec.count || 0));
            if (!(count > 0)) return { error: '아이템 수량이 올바르지 않습니다.' };
            gifts.push({ type: 'item', id, count });
        } else if (spec.type == 'card') {
            const id = Number(spec.cardId);
            const data = characterCards[id];
            if (!data) return { error: '존재하지 않는 캐릭터 카드입니다. (id ' + spec.cardId + ')' };
            const cardType = ['전직', '각성', '광폭'].includes(spec.jobType) ? spec.jobType : '일반';
            if (cardType !== '일반' && !data.class) return { error: data.name + ' 카드는 전직이 없습니다.' };
            const star = Math.max(0, Math.min(11, Math.floor(Number(spec.star || 0))));
            if (['각성', '광폭'].includes(cardType) && star < 4) return { error: cardType + ' 카드는 5성 이상이어야 합니다.' };
            gifts.push({ type: 'card', card: { id, star, type: cardType } });
        } else if (spec.type == 'equipment') {
            const equipType = String(spec.equipType || '');
            const id = Number(spec.id);
            if (!getEquipmentData(equipType, id)) return { error: '존재하지 않는 장비입니다.' };
            const equip = equipType === 'artifact' ? artifacts.create(getEquipmentData(equipType, id).rarity, id, readJson(CHARACTER_CARDS_PATH, [])) : { type: equipType, id, level: Math.max(0, Math.floor(Number(spec.level || 0))) };
            if (spec.advanced && typeof spec.advanced == 'object') {
                ['potential', 'rolled', 'soul', 'locked'].forEach(k => { if (typeof spec.advanced[k] != 'undefined') equip[k] = spec.advanced[k]; });
            }
            gifts.push({ type: 'equipment', equip });
        } else if (spec.type == 'pet') {
            const id = Number(spec.id);
            if (!getPetData(id)) return { error: '존재하지 않는 펫입니다.' };
            gifts.push({ type: 'pet', pet: { id, level: Math.max(0, Math.floor(Number(spec.level || 0))), tradeCount: PET_TRADE_DEFAULT_COUNT } });
        } else if (spec.type == 'title') {
            const title = getTitleById(String(spec.titleId || ''));
            if (!title) return { error: '존재하지 않는 칭호입니다. (id ' + spec.titleId + ')' };
            gifts.push({ type: 'title', titleId: title.id });
        } else if (spec.type == 'avatar') {
            const avatarName = String(spec.name || '').trim();
            if (!getAvatarGradeByName(avatarName)) return { error: '존재하지 않는 아바타입니다: ' + avatarName };
            gifts.push({ type: 'avatar', name: avatarName, trades: 0 });
        } else {
            return { error: '지원하지 않는 선물 종류입니다.' };
        }
    }
    return { gifts };
}

async function sendBroadcastMail(opts) {
    opts = opts || {};
    const subject = String(opts.subject || '').trim().slice(0, 50) || '(제목 없음)';
    const body = String(opts.body || '').trim().slice(0, 1000);
    const gmName = String(opts.gmName || '').trim().slice(0, 20) || '운영자';
    const built = buildGmMailGifts(Array.isArray(opts.gifts) ? opts.gifts : []);
    if (built.error) return built;
    const gifts = built.gifts;

    const record = { id: genMailId(), gm: true, fromName: gmName, subject, body, gifts, createdAt: Date.now(), broadcast: true };
    await putMailRecord(record);

    const users = await getAllRPGUsers();
    const recipients = new Map(users.map(user => [user.accountId || user.id, user]));
    let count = 0;
    for (const ownerId of recipients.keys()) {
        const u = await getUserByPrimaryId(ownerId);
        if (!Array.isArray(u.mail)) u.mail = [];
        u.mail.push({ id: record.id, read: false, readAt: null, claimed: gifts.length === 0, createdAt: record.createdAt, shared: true });
        u.mailNotified = false;
        try { await u.save(); count++; } catch (e) { console.error('[mail] broadcast 저장 실패 (' + u.name + '):', e.message); }
    }
    return { ok: true, recipients: count, mailId: record.id };
}

// 시스템(운영자)이 특정 유저 1명에게 선물 메일을 발송한다. 인벤토리 무소모·수수료 없음.
// gifts: sendBroadcastMail과 동일한 최종 형태({type:'item', id, count} 등)를 그대로 받는다.
async function sendSystemMailToUser(userName, opts) {
    opts = opts || {};
    if (opts.deliveryKey) {
        const initial = opts.recipientId ? await getUserByPrimaryId(opts.recipientId) : await getRPGUserByName(userName);
        if (!initial) return { error: '수신자를 찾을 수 없습니다.' };
        return enqueueFieldAction(initial, async () => {
            const recipient = await getUserByPrimaryId(initial.id);
            if (recipient.systemMailDeliveries?.[opts.deliveryKey]) return { ok: true, duplicate: true };
            const gifts = Array.isArray(opts.gifts) ? opts.gifts : [];
            const record = { id: 'system-' + crypto.createHash('sha256').update(initial.id + ':' + opts.deliveryKey).digest('hex'), gm: true,
                fromName: opts.gmName || '운영자', toName: recipient.name, subject: String(opts.subject || '').slice(0, 50), body: String(opts.body || '').slice(0, 1000), gifts, createdAt: Date.now() };
            await putMailRecord(record);
            recipient.mail ||= [];
            recipient.mail.push({ id: record.id, read: false, readAt: null, claimed: gifts.length === 0, createdAt: record.createdAt });
            recipient.systemMailDeliveries = { ...recipient.systemMailDeliveries, [opts.deliveryKey]: record.id };
            recipient.mailNotified = false;
            await commitProtectedUserChange(recipient, ['mail', 'mailNotified', 'systemMailDeliveries']);
            return { ok: true, mailId: record.id };
        });
    }
    const recipient = await getRPGUserByName(userName);
    if (!recipient) return { error: '수신자를 찾을 수 없습니다.' };
    const gifts = Array.isArray(opts.gifts) ? opts.gifts : [];
    const record = {
        id: genMailId(),
        gm: true,
        fromName: String(opts.gmName || '운영자').trim().slice(0, 20) || '운영자',
        toName: recipient.name,
        subject: String(opts.subject || '(제목 없음)').trim().slice(0, 50) || '(제목 없음)',
        body: String(opts.body || '').trim().slice(0, 1000),
        gifts,
        createdAt: Date.now()
    };
    await putMailRecord(record);
    if (!Array.isArray(recipient.mail)) recipient.mail = [];
    recipient.mail.push({ id: record.id, read: false, readAt: null, claimed: gifts.length === 0, createdAt: record.createdAt });
    recipient.mailNotified = false;
    await recipient.save();
    return { ok: true, mailId: record.id };
}

// 관리자 개인 발송: 전체 발송과 동일한 선물 스펙을 검증해 특정 유저 1명에게 발송.
async function sendGmMailToUser(userName, opts) {
    opts = opts || {};
    const built = buildGmMailGifts(Array.isArray(opts.gifts) ? opts.gifts : []);
    if (built.error) return built;
    return sendSystemMailToUser(userName, { subject: opts.subject, body: opts.body, gmName: opts.gmName, gifts: built.gifts });
}

// 카톡 채팅 시 미알림 메일이 있으면 1회 알림
async function maybeNotifyMail(user, reply) {
    if (!user || user.mailNotified) return;
    const unread = countUnreadMail(user);
    if (unread > 0) {
        reply('✉️ ' + user.name + '님에게 메일이 ' + unread + '건 도착했습니다!\n\n웹버전에서 확인해주세요.\nhttps://rpgenius.kro.kr/mail');
    }
    user.mailNotified = true;
    await user.save();
}

// senderId로 유저 조회.
// 진실의 원천은 user.logged_in(배열). 매핑(senderId→accountId)을 우선 사용하고,
// 매핑이 아직 없는 senderId는 캐시 전체를 뒤져 찾은 뒤 매핑을 자가 백필한다. (GSI 미사용)
async function getRPGUserById(id) {
    // 1) 매핑 우선 (정상 경로, O(1))
    const accountId = await getAccountIdBySid(id);
    if (accountId != null) {
        const mapped = await getUserByPrimaryId(accountId);
        if (mapped && Array.isArray(mapped.logged_in) && mapped.logged_in.includes(id)) {
            const account = getCharacterStore().accountFor(mapped);
            return account ? getUserByPrimaryId(account.activeCharacterId) : mapped;
        }
        // 매핑이 stale(계정 삭제/로그아웃 누락) → 정리 후 캐시로 재확인
        await deleteSidMapping(id);
    }
    // 2) 폴백: 캐시에서 logged_in 포함 계정 검색 후 매핑 백필
    await ensureUserCacheReady();
    const findEntry = () => {
        for (const entry of userCacheById.values()) {
            if (Array.isArray(entry.raw.logged_in) && entry.raw.logged_in.includes(id)) return entry;
        }
        return null;
    };
    let entry = findEntry();
    if (!entry && await reloadUserCacheOnMiss()) entry = findEntry();
    if (!entry) return null;
    const user = makeUserFromCacheEntry(entry);
    if (user && typeof user.id != 'undefined') await putSidMapping(id, user.accountId || user.id); // 백필
    return user;
}

async function getRPGUserByName(name) {
    await ensureUserCacheReady();
    const findUser = () => {
        const id = userIdByName.get(name);
        if (typeof id == 'undefined') return null;
        const entry = userCacheById.get(id);
        return entry ? makeUserFromCacheEntry(entry) : null;
    };
    const hit = findUser();
    if (hit) return hit;
    if (await reloadUserCacheOnMiss()) return findUser();
    return null;
}

async function getAccountUserByLogin(name) {
    await initUserCache();
    for (const entry of userCacheById.values()) {
        if (entry.raw.recordType === 'account' && entry.raw.name === name) return makeUserFromCacheEntry(entry);
    }
    const entry = userCacheById.get(userIdByName.get(name));
    const legacy = entry ? makeUserFromCacheEntry(entry) : null;
    return legacy?.accountId ? null : legacy;
}

async function isCharacterNameTaken(name) {
    // Registration/name validation must not turn arbitrary misses into repeated whole-table scans.
    await initUserCache();
    if (userIdByName.has(name)) return true;
    return [...userCacheById.values()].some(entry => entry.raw.recordType === 'account' && entry.raw.name === name);
}

async function ensureCharacterAccount(user) {
    await initRpgeniusData();
    return enqueueFieldAction(user, async () => {
        await getCharacterStore().migrate(user);
        return getUserByPrimaryId(user.id);
    });
}

function getNicknameColors() {
    const colors = Object.create(null);
    for (const { raw } of userCacheById.values()) {
        if (raw.recordType === 'account' || !/^#[0-9a-f]{6}$/i.test(raw.nicknameColor || '')) continue;
        const owner = raw.accountId ? userCacheById.get(raw.accountId)?.raw : raw;
        if (owner?.jobPrestige === true) colors[raw.name] = raw.nicknameColor.toUpperCase();
    }
    return colors;
}

function getAccountGoldState(user) {
    const level = Math.max(Number(user.level || 1), ...getCharacterStore().members(user).map(member => Number(member.level || 1)));
    const date = getKoreanDateKey(new Date());
    const used = user.huntingGold?.date === date ? Math.round(Number(user.huntingGold.used || 0)) : 0;
    const limit = characterAccounts.goldLimit(level);
    return { level, limit, used, remaining: Math.max(0, limit - used), date };
}

function capHuntingGold(user, base, boosted) {
    if (!user.accountId) return boosted;
    const state = getAccountGoldState(user);
    const roundedBase = Math.max(0, Math.round(base));
    const earned = Math.min(state.remaining, roundedBase);
    user.huntingGold = { date: state.date, used: state.used + earned };
    return roundedBase > 0 ? Math.round(boosted * earned / roundedBase) : 0;
}

async function getRPGUserByCode(code) {
    await ensureUserCacheReady();
    const findUser = () => {
        for (const entry of userCacheById.values()) {
            if (entry.raw.code === code) return makeUserFromCacheEntry(entry);
        }
        return null;
    };
    const hit = findUser();
    if (hit) return hit;
    if (await reloadUserCacheOnMiss()) return findUser();
    return null;
}

async function getAllRPGUsers() {
    const ready = await ensureUserCacheReady();
    if (!ready && userCacheById.size === 0) {
        // 캐시 초기화 실패 폴백: 직접 스캔해 편입
        try {
            const items = await scanAllUserItems();
            items.forEach(item => { if (!userCacheById.has(item.id)) putUserCacheEntry(item); });
        } catch (e) {
            console.log('getAllRPGUsers error:', e);
        }
    }
    const users = [];
    for (const entry of userCacheById.values()) if (entry.raw.recordType !== 'account') users.push(makeUserFromCacheEntry(entry));
    return users;
}

// 랭킹 조회에는 가방, 장비, 탐험 전체를 로드하지 않고 필요한 기록만 복제한다.
async function getParadiseWeeklyRecords() {
    const ready = await ensureUserCacheReady();
    const users = !ready && userCacheById.size === 0 ? await getAllRPGUsers() : Array.from(userCacheById.values(), entry => entry.raw);
    return users.filter(user => user.recordType !== 'account').map(user => ({ name: user.name, paradiseWeekly: user.paradiseWeekly ? { ...user.paradiseWeekly } : null }));
}

// The dispatch clock reads only cached deadlines, never full inventories or DynamoDB scans.
async function getActiveDispatches() {
    await initUserCache();
    return Array.from(userCacheById.values(), entry => entry.raw)
        .filter(user => user.dispatch?.status === 'active')
        .map(user => ({ id: user.id, endsAt: user.dispatch.endsAt }));
}

// 웹 회원가입. /RPGenius 등록과 동일한 검증 + 같은 UA로 로그인된 계정이 있으면 등록 불가.
async function registerNamedUser(user) {
    try {
        await docClient.send(new TransactWriteCommand({ TransactItems: [
            { Put: { TableName: TABLE_NAME, Item: serializeUserPlain(user), ConditionExpression: 'attribute_not_exists(id)' } },
            { Put: { TableName: SID_TABLE_NAME, Item: { senderId: 'character-name:' + user.name, characterId: user.id }, ConditionExpression: 'attribute_not_exists(senderId)' } }
        ] }));
        return { success: true };
    } catch (error) {
        if (error.CancellationReasons?.some(reason => reason.Code === 'ConditionalCheckFailed')) error.name = 'ConditionalCheckFailedException';
        return { success: false, result: [error] };
    }
}

async function webRegisterRPGUser(nickname, ua, password) {
    const name = String(nickname || '').trim();
    if (await isCharacterNameTaken(name)) return { error: '이미 존재하는 이름입니다.' };
    if (name.match(/[^가-힣ㄱ-ㅎa-zA-Z0-9\s]/) || name.length == 0) return { error: '닉네임은 한글, 영어, 숫자 및 공백만 들어갈 수 있습니다.' };
    if (name.length > 10) return { error: '닉네임은 최대 10글자로 설정하셔야 합니다.' };
    const agent = String(ua || '').trim();
    if (agent) {
        const users = await getAllRPGUsers();
        if (users.some(u => Array.isArray(u.logged_in_agent) && u.logged_in_agent.includes(agent))) {
            return { error: '이미 이 기기(브라우저)로 로그인된 계정이 있어 등록할 수 없습니다.' };
        }
    }
    const user = new RPGUser(name, 'web_' + getRandomString(16));
    if (password) user.webPasswordHash = await require('./web_password').hash(password);
    if (agent) user.logged_in_agent.push(agent);
    const res = await registerNamedUser(user);
    if (!res.success) {
        const errorName = res.result && res.result[0] && res.result[0].name;
        if (errorName == 'ConditionalCheckFailedException') return { error: '이미 등록된 계정이 있습니다.' };
        return { error: '등록 과정에서 오류가 발생했습니다.' };
    }
    putUserCacheEntry(serializeUserPlain(user));
    return { user };
}

async function formatCombatPowerRanking(currentUser) {
    const users = await getAllRPGUsers();
    if (users.length == 0) return '❌ 랭킹 데이터를 불러올 수 없습니다.';
    const ranked = users
        .map(u => ({ name: u.name, level: Number(u.level || 1), cp: calculateTownCombatPower(u).total }))
        .sort((a, b) => b.cp - a.cp || b.level - a.level || a.name.localeCompare(b.name));

    const myIndex = ranked.findIndex(entry => entry.name == (currentUser && currentUser.name));
    const myRank = myIndex >= 0 ? myIndex + 1 : null;
    const myEntry = myIndex >= 0 ? ranked[myIndex] : null;

    const formatLine = (rank, entry) => {
        const medal = rank == 1 ? '🥇' : rank == 2 ? '🥈' : rank == 3 ? '🥉' : rank + '위';
        return medal + ' ' + entry.name + ' (Lv.' + comma(entry.level) + ') - ⚔️ ' + comma(entry.cp);
    };

    const lines = ['[ 전투력 랭킹 ]'];
    if (myEntry) lines.push('〈 내 순위 〉 ' + comma(myRank) + '위 / ' + comma(ranked.length) + '명', formatLine(myRank, myEntry));
    else lines.push('〈 내 순위 〉 순위 없음');
    lines.push('');
    lines.push('〈 TOP 3 〉');
    for (let i = 0; i < Math.min(3, ranked.length); i++) lines.push(formatLine(i + 1, ranked[i]));

    if (ranked.length > 3) {
        lines.push(VIEWMORE);
        lines.push('〈 4위 ~ 10위 〉');
        for (let i = 3; i < Math.min(10, ranked.length); i++) lines.push(formatLine(i + 1, ranked[i]));
    }
    return lines.join('\n');
}

function getCommandBlockMessage(senderId) {
    const now = Date.now();
    const state = commandSpamStates[senderId] || { times: [], blockedUntil: 0, notifiedUntil: 0 };
    if (Number(state.blockedUntil || 0) > now) {
        commandSpamStates[senderId] = state;
        if (Number(state.notifiedUntil || 0) <= now) {
            state.notifiedUntil = now + 5000;
            const remainSeconds = Math.ceil((state.blockedUntil - now) / 1000);
            return '❌ 명령어 도배로 RPG 관련 명령어 사용이 차단되었습니다.\n- 남은 시간: ' + Math.ceil(remainSeconds / 60) + '분';
        }
        return null;
    }
    state.times = (state.times || []).filter(time => now - time < COMMAND_SPAM_WINDOW_MS);
    state.times.push(now);
    if (state.times.length >= COMMAND_SPAM_LIMIT) {
        state.times = [];
        state.blockedUntil = now + COMMAND_SPAM_BLOCK_MS;
        state.notifiedUntil = now + 5000;
        commandSpamStates[senderId] = state;
        return '❌ 1초에 ' + COMMAND_SPAM_LIMIT + '회 이상 RPG 명령어를 입력하여 10분동안 사용이 차단됩니다.';
    }
    commandSpamStates[senderId] = state;
    return false;
}

function enqueueUserCommand(senderId, task) {
    const activeContext = userCommandContext.getStore();
    if (activeContext?.active && activeContext.key === senderId) return Promise.resolve().then(task);
    const previous = commandQueues[senderId] || Promise.resolve();
    const next = previous
        .catch(() => {})
        .then(() => {
            const context = { key: senderId, active: true };
            return userCommandContext.run(context, async () => {
                try { return await task(); }
                finally { context.active = false; }
            });
        })
        .finally(() => {
            if (commandQueues[senderId] === next) delete commandQueues[senderId];
        });
    commandQueues[senderId] = next;
    return next;
}

function enqueueFieldAction(user, task) {
    if (!user || user.id == null || !user.name) return Promise.reject(new Error('필드 행동 유저 정보가 올바르지 않습니다.'));
    const queueKey = user.accountId || 'account:' + user.id;
    fieldQueueKeys[user.name] = queueKey;
    return enqueueUserCommand(queueKey, task);
}

async function resolveCommandQueueKey(senderId, context) {
    if (context && context.queueKey) return String(context.queueKey);
    const user = await getRPGUserById(senderId);
    return user && user.id != null ? user.accountId || 'account:' + user.id : 'sender:' + senderId;
}

function handleCommandQueueError(error, channel, context, label) {
    console.log(label + ':', error);
    if (context && context.isWeb && channel && typeof channel.sendChat == 'function') {
        try {
            Promise.resolve(channel.sendChat('명령을 처리하는 중 오류가 발생했습니다.')).catch(sendError => console.log('RPG web error reply failed:', sendError));
        } catch (sendError) {
            console.log('RPG web error reply failed:', sendError);
        }
    }
}

function isRPGChannel(channel) {
    const channelId = channel && channel.channelId + '';
    return !!channel && (TARGET_CHANNEL_IDS.includes(channelId) || channelId.startsWith('web-chat:'));
}

async function handleRPGCommand(data, channel, context = {}) {
    if (!isRPGChannel(channel)) return false;
    const msg = (data.text || '').trim();
    if (!msg.startsWith('/')) return false;
    const cmd = msg.substr(1).trim();
    if (!(cmd.toLowerCase().startsWith('rpg') || cmd.toLowerCase().startsWith('rpgenius'))) return false;

    const sender = data.getSenderInfo(channel) || data._chat?.sender;
    if (!sender || !sender.userId) return true;
    const senderId = sender.userId + '';
    const args = cmd.substr(cmd.split(' ')[0].length + 1).split(' ');
    const reply = text => channel.sendChat(text);
    const getPlayer = async () => {
        const user = await (context.getUser ? context.getUser() : getRPGUserById(senderId));
        return user && !user.accountId ? ensureCharacterAccount(user) : user;
    };

    if (gear181.isWord(args.join(' '))) {
        const seed = await getPlayer();
        if (seed) await enqueueFieldAction(seed, async () => {
            const user = await getUserByPrimaryId(seed.id);
            if (!user) return;
            let activated = [];
            if (user.pvp?.battle && user.pvp.battle.phase !== 'ended') activated = require('./pvp').activateGearWord(user, args.join(' '));
            else if (user.field) {
                const state = getEquipmentCombatState(user);
                activated = gear181.chat(args.join(' '), calculateUserStats(user), state, paradise.getResources(user));
                if (state.tcgSources?.length) tcgEquipment.outsideAttack(state, extra => activateFieldTcg(user, extra));
            }
            if (activated.length) { await user.save(); reply(activated.join(' · ') + ' 발동'); }
        });
        return true;
    }
    if (args[0] == '질문') {
        const question = args.slice(1).join(' ').trim();
        if (!question) {
            reply('❌ 질문을 입력해주세요.\n예) /rpg 질문 전직 조합은 어떻게 하나요?');
            return true;
        }
        try {
            const answer = await ragbot.askRag(question);
            reply('🤖 챗봇 답변:\n' + answer);
        } catch (e) {
            reply('❌ 답변 생성에 실패했습니다: ' + (e && e.message || e));
        }
        return true;
    }

    // 로그인된 유저가 채팅하면 미알림 메일 1회 알림
    try {
        const mailUser = await getPlayer();
        if (mailUser) await maybeNotifyMail(mailUser, reply);
    } catch (_) { }

    if (args[0] == '등록') {
        const nickname = cmd.substr(cmd.split(' ')[0].length + 4).trim();
        const existingById = await getPlayer();
        if (existingById) {
            reply('❌ 이미 로그인된 상태입니다.\n- ' + existingById.name);
        } else {
            const existsByName = await isCharacterNameTaken(nickname);
            if (existsByName) {
                reply('❌ 이미 존재하는 이름입니다.');
            } else if (nickname.match(/[^가-힣ㄱ-ㅎa-zA-Z0-9\s]/) || nickname.length == 0) {
                reply('❌ 닉네임은 한글, 영어, 숫자 및 공백만 들어갈 수 있습니다.');
            } else if (nickname.length > 10) {
                reply('❌ 닉네임은 최대 10글자로 설정하셔야 합니다.');
            } else {
                pendingChecks[senderId] = {
                    type: 'rpg등록',
                    arg: { name: nickname }
                };
                reply('닉네임: [ ' + nickname + ' ]\n정말 등록하시겠습니까?\n\n[ /RPGenius 확인 ]');
            }
        }
        return true;
    }

    if (args[0] == '로그인') {
        const existingById = await getPlayer();
        if (existingById) {
            reply('❌ 이미 로그인된 상태입니다.\n- ' + existingById.name);
            return true;
        }
        const code = args[1];
        const loginUser = await getRPGUserByCode(code);
        if (loginUser) {
            if (!Array.isArray(loginUser.logged_in)) loginUser.logged_in = [];
            if (!loginUser.logged_in.includes(senderId)) loginUser.logged_in.push(senderId);
            loginUser.code = getRandomString(10).toUpperCase();
            await loginUser.save();
            await putSidMapping(senderId, loginUser.id); // 추가 연결 기기 매핑
            reply('✅ ' + loginUser + ' 계정으로 로그인했습니다.');
        } else {
            reply('❌ 잘못된 코드입니다.');
        }
        return true;
    }

    if (pendingChecks[senderId] && args[0] == '확인') {
        if (pendingChecks[senderId].type == 'rpg등록') {
            const nickname = pendingChecks[senderId].arg.name;
            const existingById = await getPlayer();
            if (existingById) {
                reply('❌ 이미 등록된 계정이 있습니다.\n- ' + existingById.name);
                delete pendingChecks[senderId];
                return true;
            }
            const existsByName = await getRPGUserByName(nickname);
            if (existsByName) {
                reply('❌ 이미 존재하는 이름입니다.');
                delete pendingChecks[senderId];
                return true;
            }
            const user = new RPGUser(nickname, senderId);
            const res = await registerNamedUser(user);
            if (res.success) {
                putUserCacheEntry(serializeUserPlain(user));
                await putSidMapping(senderId, user.id); // 가입 기기 매핑 (user.id == senderId)
                reply('✅ 성공적으로 등록되셨습니다!\n환영합니다, ' + user.name + '님!\n캐릭터 카드를 선택해주세요.');
                reply(formatCharacterCardList());
            } else {
                const errorName = res.result && res.result[0] && res.result[0].name;
                if (errorName == 'ConditionalCheckFailedException') reply('❌ 이미 등록된 계정이 있습니다.');
                else reply('❌ 등록 과정에서 오류가 발생했습니다.\n' + VIEWMORE + '\n' + (res.result && res.result[0] && (res.result[0].message || res.result[0].Message) || 'Unknown Error'));
            }
        }
        delete pendingChecks[senderId];
        return true;
    }

    if (args[0] == '캐릭터카드' && args[1] == '선택') {
        const cardName = cmd.substr(cmd.split(' ')[0].length + 1 + args[0].length + 1 + args[1].length + 1).trim();
        const user = await getPlayer();
        if (!user) {
            reply('❌ 등록되지 않은 사용자입니다.\n/RPGenius 등록 [닉네임]');
        } else {
            const result = selectStarterCard(user, cardName);
            if (!result.startsWith('❌')) await user.save();
            reply(result + (result === '❌ 존재하지 않는 캐릭터 카드입니다.' ? '\n' + formatCharacterCardList()
                : result.startsWith('❌') ? '' : '\n/RPGenius 사용 초보자 키트'));
        }
        return true;
    }

    const user = await getPlayer();
    if (!user) {
        reply('❌ 등록되지 않은 사용자입니다.\n/RPGenius 등록 [닉네임]');
        return true;
    }
    if (user.dispatch?.status === 'active') {
        reply('❌ 파견 중인 캐릭터입니다. 웹에서 다른 캐릭터로 전환해주세요.');
        return true;
    }
    // 봇/보스 타이머 틱이 이 유저의 명령과 같은 큐(senderId)에서 직렬화되도록 매핑 기록.
    fieldQueueKeys[user.name] = context.queueKey || 'sender:' + senderId;

    petShortcutCache[senderId] = getActivePetShortcutMap(user);

    if (!user.need_character_card_select && getActivePetSpecials(user).autoAttend) {
        const today = getKoreanDateKey(new Date());
        if (user.lastAttendanceDate != today) {
            const attendResult = checkAttendance(user);
            await user.save();
            reply('🐾 ' + attendResult);
        }
    }

    if (args[0] == '파티퀘스트') {
        if (canUsePartyQuest(user)) {
            reply('✅ 71레벨부터 레이드를 자동으로 이용할 수 있습니다.\nhttps://rpgenius.kro.kr/party');
        } else {
            reply('❌ 해당 기능은 71레벨 이상부터 활성화됩니다.');
        }
        return true;
    }

    const pendingFragmentBlock = getPendingFragmentBlockMessage(user);
    if (pendingFragmentBlock) {
        if (args[0] == '편린') {
            const result = consumeFragment(user);
            await user.save();
            reply(result);
            return true;
        }
        reply(pendingFragmentBlock);
        return true;
    }

    if (args[0] == '편린') {
        reply('❌ 사용 가능한 편린이 없습니다.');
        return true;
    }

    if (user.pendingAction && user.pendingAction.type == '지정캐릭터변환') {
        if (args[0] == '사용취소') {
            const refund = refundPendingActionItem(user, user.pendingAction);
            user.pendingAction = null;
            await user.save();
            reply('✅ 캐릭터 변환 아이템 사용을 취소했습니다.' + (refund ? '\n[ 반환 ]\n- ' + refund : ''));
            return true;
        }
        if (args[0] != '선택') {
            reply('❌ 변환할 캐릭터 카드를 먼저 선택해야 합니다.\n/RPGenius 선택 [카드번호]\n/RPGenius 사용취소');
            return true;
        }
        const result = convertCharacterCardToTarget(user, args[1]);
        await user.save();
        reply(result);
        return true;
    }

    if (user.pendingAction && user.pendingAction.type == '캐릭터변환') {
        if (args[0] == '사용취소') {
            const refund = refundPendingActionItem(user, user.pendingAction);
            user.pendingAction = null;
            await user.save();
            reply('✅ 캐릭터 변환석 사용을 취소했습니다.' + (refund ? '\n[ 반환 ]\n- ' + refund : ''));
            return true;
        }
        if (args[0] == '확인') {
            if (!user.pendingAction.cardNumber) {
                reply('❌ 캐릭터 변환할 카드를 먼저 선택해야 합니다.\n/RPGenius 선택 [카드번호]\n/RPGenius 사용취소');
                return true;
            }
            const result = convertCharacterCard(user, user.pendingAction.cardNumber, true, user.pendingAction.can);
            await user.save();
            reply(result);
            return true;
        }
        if (args[0] != '선택') {
            reply('❌ 캐릭터 변환할 카드를 먼저 선택해야 합니다.\n/RPGenius 선택 [카드번호]\n/RPGenius 사용취소');
            return true;
        }
        const result = convertCharacterCard(user, args[1], false, user.pendingAction.can);
        await user.save();
        reply(result);
        return true;
    }

    if (user.pendingAction && user.pendingAction.type == '만능캐릭터변환') {
        if (args[0] == '사용취소') {
            const refund = refundPendingActionItem(user, user.pendingAction);
            user.pendingAction = null;
            await user.save();
            reply('✅ 만능 캐릭터 변환석 사용을 취소했습니다.' + (refund ? '\n[ 반환 ]\n- ' + refund : ''));
            return true;
        }
        if (args[0] == '확인') {
            if (!user.pendingAction.cardNumber) {
                reply('❌ 변환할 카드를 먼저 선택해야 합니다.\n/RPGenius 선택 [카드번호]\n/RPGenius 사용취소');
                return true;
            }
            const result = convertCharacterCardUniversal(user, user.pendingAction.cardNumber, true);
            await user.save();
            reply(result);
            return true;
        }
        if (args[0] != '선택') {
            reply('❌ 변환할 카드를 먼저 선택해야 합니다.\n/RPGenius 선택 [카드번호]\n/RPGenius 사용취소');
            return true;
        }
        const result = convertCharacterCardUniversal(user, args[1], false);
        await user.save();
        reply(result);
        return true;
    }

    if (user.pendingAction && ['전직캐릭터변환', '각성캐릭터변환', '광폭캐릭터변환'].includes(user.pendingAction.type)) {
        const cardType = user.pendingAction.type.slice(0, 2);
        if (args[0] == '사용취소') {
            const refund = refundPendingActionItem(user, user.pendingAction);
            user.pendingAction = null;
            await user.save();
            reply('✅ ' + cardType + ' 변환석 사용을 취소했습니다.' + (refund ? '\n[ 반환 ]\n- ' + refund : ''));
            return true;
        }
        if (args[0] != '선택') {
            reply('❌ 변환할 ' + cardType + ' 카드를 먼저 선택해야 합니다.\n/RPGenius 선택 [카드번호]\n/RPGenius 사용취소');
            return true;
        }
        const result = cardType !== '전직' ? convertAdvancedCharacterCard(user, args[1], user.pendingAction.can, cardType) : convertJobCharacterCard(user, args[1], user.pendingAction.can);
        await user.save();
        reply(result);
        return true;
    }

    if (user.pendingAction && user.pendingAction.type == '무료장비강화') {
        if (args[0] == '사용취소') {
            const refund = refundPendingActionItem(user, user.pendingAction);
            user.pendingAction = null;
            await user.save();
            reply('✅ 유생의 강화기 사용을 취소했습니다.' + (refund ? '\n[ 반환 ]\n- ' + refund : ''));
            return true;
        }
        if (args[0] != '장비강화') {
            reply('❌ 무료로 강화할 장비를 먼저 선택해야 합니다.\n/RPGenius 장비강화 [장비번호]\n/RPGenius 사용취소');
            return true;
        }
        if (!args[1]) {
            reply('❌ /RPGenius 장비강화 [장비번호]\n/RPGenius 사용취소');
            return true;
        }
        const result = formatEquipmentUpgradePreview(user, args[1], {
            free: true,
            consumedItemId: user.pendingAction.consumedItemId,
            consumedItemCount: user.pendingAction.consumedItemCount
        });
        await user.save();
        reply(result);
        return true;
    }

    if (user.pendingAction && user.pendingAction.type == '장신구선택권') {
        if (args[0] == '사용취소') {
            const refund = refundPendingActionItem(user, user.pendingAction);
            user.pendingAction = null;
            await user.save();
            reply('✅ 장신구 선택권 사용을 취소했습니다.' + (refund ? '\n[ 반환 ]\n- ' + refund : ''));
            return true;
        }
        if (args[0] != '선택') {
            reply('❌ 획득할 장신구를 먼저 선택해야 합니다.\n/RPGenius 선택 [번호]\n/RPGenius 사용취소');
            return true;
        }
        const result = selectAccessoryChoice(user, args[1]);
        await user.save();
        reply(result);
        return true;
    }

    if (user.pendingAction && user.pendingAction.type == '보주선택') {
        if (args[0] == '사용취소') {
            const refund = refundPendingActionItem(user, user.pendingAction);
            user.pendingAction = null;
            await user.save();
            reply('✅ 보주 선택 상자 사용을 취소했습니다.' + (refund ? '\n[ 반환 ]\n- ' + refund : ''));
            return true;
        }
        if (args[0] != '선택') {
            reply('❌ 획득할 보주를 먼저 선택해야 합니다.\n/RPGenius 선택 [번호]\n/RPGenius 사용취소');
            return true;
        }
        const result = selectOrbChoice(user, args[1]);
        await user.save();
        reply(result);
        return true;
    }

    if (user.pendingAction && (user.pendingAction.type == '초월선택' || user.pendingAction.type == '아이템선택')) {
        const isTranscend = user.pendingAction.type == '초월선택';
        if (args[0] == '사용취소') {
            const refund = refundPendingActionItem(user, user.pendingAction);
            user.pendingAction = null;
            await user.save();
            reply('✅ ' + (isTranscend ? '초월 장비 선택' : '아이템 교환') + '을 취소했습니다.' + (refund ? '\n[ 반환 ]\n- ' + refund : ''));
            return true;
        }
        if (args[0] != '선택') {
            reply('❌ ' + (isTranscend ? '획득할 초월 장비를' : '교환할 아이템을') + ' 먼저 선택해야 합니다.\n/RPGenius 선택 [번호]\n/RPGenius 사용취소');
            return true;
        }
        const result = isTranscend ? selectTranscendChoice(user, args[1]) : selectItemChoice(user, args[1]);
        await user.save();
        reply(result);
        return true;
    }

    if (user.pendingAction && user.pendingAction.type === '아티팩트옵션변경') {
        if (args[0] === '사용취소') reply(await changeArtifactOptions(user, null, true));
        else if (args[0] === '선택') reply(await changeArtifactOptions(user, args[1]));
        else reply('❌ 옵션을 변경할 아티팩트를 먼저 선택해주세요.\n/RPGenius 선택 [번호]\n/RPGenius 사용취소');
        return true;
    }

    if (user.pendingAction && user.pendingAction.type == '보조장비리롤') {
        if (args[0] == '사용취소') {
            const refund = refundPendingActionItem(user, user.pendingAction);
            user.pendingAction = null;
            await user.save();
            reply('✅ 보조 장비 스탯 재설정을 취소했습니다.' + (refund ? '\n[ 반환 ]\n- ' + refund : ''));
            return true;
        }
        if (args[0] != '선택') {
            reply('❌ 스탯을 재설정할 보조 장비를 먼저 선택해야 합니다.\n/RPGenius 선택 [장비번호]\n/RPGenius 사용취소');
            return true;
        }
        const result = rerollSupportEquipment(user, args[1]);
        await user.save();
        reply(result);
        return true;
    }

    if (user.pendingAction && user.pendingAction.type == '잠재능력부여') {
        if (args[0] == '사용취소') {
            const refund = refundPendingActionItem(user, user.pendingAction);
            user.pendingAction = null;
            await user.save();
            reply('✅ 잠재능력 부여를 취소했습니다.' + (refund ? '\n[ 반환 ]\n- ' + refund : ''));
            return true;
        }
        if (args[0] != '선택') {
            reply('❌ 잠재능력을 부여할 장비를 먼저 선택해야 합니다.\n/RPGenius 선택 [장비번호]\n/RPGenius 사용취소');
            return true;
        }
        const result = awakenEquipmentPotential(user, args[1]);
        await user.save();
        reply(result);
        return true;
    }

    if (user.pendingAction && user.pendingAction.type == '장비강화권') {
        if (args[0] == '사용취소') {
            const refund = refundPendingActionItem(user, user.pendingAction);
            user.pendingAction = null;
            await user.save();
            reply('✅ 장비 강화권 사용을 취소했습니다.' + (refund ? '\n[ 반환 ]\n- ' + refund : ''));
            return true;
        }
        if (args[0] != '선택') {
            reply('❌ 강화할 장비를 먼저 선택해야 합니다.\n/RPGenius 선택 [장비번호]\n/RPGenius 사용취소');
            return true;
        }
        const result = applyUpgradeTicket(user, args[1]);
        await user.save();
        reply(result);
        return true;
    }

    if (user.pendingAction && user.pendingAction.type == '영혼부여') {
        if (args[0] == '사용취소') {
            const refund = refundPendingActionItem(user, user.pendingAction);
            user.pendingAction = null;
            await user.save();
            reply('✅ 영혼석 사용을 취소했습니다.' + (refund ? '\n[ 반환 ]\n- ' + refund : ''));
            return true;
        }
        if (args[0] != '선택') {
            reply('❌ 영혼을 깃들일 장비를 먼저 선택해야 합니다.\n/RPGenius 선택 [장비번호]\n/RPGenius 사용취소');
            return true;
        }
        const result = applySoulToEquipment(user, args[1]);
        await user.save();
        reply(result);
        return true;
    }

    if (user.pendingAction && user.pendingAction.type == '보주부여') {
        if (args[0] == '사용취소') {
            const refund = refundPendingActionItem(user, user.pendingAction);
            user.pendingAction = null;
            await user.save();
            reply('✅ 보주 사용을 취소했습니다.' + (refund ? '\n[ 반환 ]\n- ' + refund : ''));
            return true;
        }
        if (args[0] == '확인') {
            if (!user.pendingAction.equipNumber) {
                reply('❌ 보주를 부여할 장비를 먼저 선택해야 합니다.\n/RPGenius 선택 [장비번호]\n/RPGenius 사용취소');
                return true;
            }
            const result = applyOrbToEquipment(user, user.pendingAction.equipNumber, true);
            await user.save();
            reply(result);
            return true;
        }
        if (args[0] != '선택') {
            reply('❌ 보주를 부여할 장비를 먼저 선택해야 합니다.\n/RPGenius 선택 [장비번호]\n/RPGenius 사용취소');
            return true;
        }
        const result = applyOrbToEquipment(user, args[1], false);
        await user.save();
        reply(result);
        return true;
    }

    if (user.pendingAction && user.pendingAction.type == '스펙터부여') {
        if (args[0] == '사용취소') {
            const refund = refundPendingActionItem(user, user.pendingAction);
            user.pendingAction = null;
            await user.save();
            reply('✅ 스펙터 사용을 취소했습니다.' + (refund ? '\n[ 반환 ]\n- ' + refund : ''));
            return true;
        }
        if (args[0] == '확인') {
            if (!user.pendingAction.cardNumber) {
                reply('❌ 스펙터를 부여할 카드를 먼저 선택해야 합니다.\n/RPGenius 선택 [카드번호]\n/RPGenius 사용취소');
                return true;
            }
            const result = applySpecterToCard(user, user.pendingAction.cardNumber, true);
            await user.save();
            reply(result);
            return true;
        }
        if (args[0] != '선택') {
            reply('❌ 스펙터를 부여할 카드를 먼저 선택해야 합니다.\n/RPGenius 선택 [카드번호]\n/RPGenius 사용취소');
            return true;
        }
        const result = applySpecterToCard(user, args[1], false);
        await user.save();
        reply(result);
        return true;
    }

    if (user.pendingAction && user.pendingAction.type == '귀속해제') {
        if (args[0] == '사용취소') {
            const refund = refundPendingActionItem(user, user.pendingAction);
            user.pendingAction = null;
            await user.save();
            reply('✅ 귀속 해제를 취소했습니다.' + (refund ? '\n[ 반환 ]\n- ' + refund : ''));
            return true;
        }
        if (args[0] != '선택') {
            reply('❌ 귀속을 해제할 장비를 먼저 선택해야 합니다.\n/RPGenius 선택 [장비번호]\n/RPGenius 사용취소');
            return true;
        }
        const result = releaseBoundEquipment(user, args[1]);
        await user.save();
        reply(result);
        return true;
    }

    if (user.pendingAction && user.pendingAction.type == '생명수') {
        if (args[0] == '사용취소') {
            const refund = refundPendingActionItem(user, user.pendingAction);
            user.pendingAction = null;
            await user.save();
            reply('✅ 생명수 사용을 취소했습니다.' + (refund ? '\n[ 반환 ]\n- ' + refund : ''));
            return true;
        }
        if (args[0] != '선택') {
            reply('❌ 기한을 연장할 펫을 먼저 선택해야 합니다.\n/RPGenius 선택 [번호]\n/RPGenius 사용취소');
            return true;
        }
        const result = extendPetExpiry(user, args[1]);
        await user.save();
        reply(result);
        return true;
    }

    if (user.pendingAction && user.pendingAction.type == '초월업그레이드') {
        if (args[0] == '사용취소') {
            const refund = refundPendingActionItem(user, user.pendingAction);
            user.pendingAction = null;
            await user.save();
            reply('✅ 초월 업그레이드를 취소했습니다.' + (refund ? '\n[ 반환 ]\n- ' + refund : ''));
            return true;
        }
        if (args[0] == '선택') {
            const result = useTranscendUpgradeKit(user, args[1]);
            await user.save();
            reply(result);
            return true;
        }
        reply('❌ 업그레이드할 초월 장비를 선택해주세요.\n/RPGenius 선택 [장비번호]\n/RPGenius 사용취소');
        return true;
    }

    if (user.pendingAction && user.pendingAction.type == '장비강화') {
        if (args[0] == '강화') {
            const result = runEquipmentUpgrade(user);
            await user.save();
            reply(result);
            return true;
        }
        const refund = refundPendingActionItem(user, user.pendingAction);
        user.pendingAction = null;
        await user.save();
        reply('❌ 장비 강화가 취소되었습니다.' + (refund ? '\n[ 반환 ]\n- ' + refund : ''));
    }

    if (user.pendingAction && user.pendingAction.type == '장비합성') {
        if (args[0] == '합성') {
            const result = runEquipmentSynthesis(user);
            await user.save();
            reply(result);
            return true;
        }
        user.pendingAction = null;
        await user.save();
        reply('❌ 장비 합성이 취소되었습니다.');
    }

    if (user.pendingAction && user.pendingAction.type == '카드조합') {
        if (args[0] == '보호카드사용') {
            const result = setCardCombineProtection(user, args[1]);
            await user.save();
            reply(result);
            return true;
        }
        if (args[0] == '럭키카드사용') {
            const result = setCardCombineLucky(user, args[1]);
            await user.save();
            reply(result);
            return true;
        }
        if (args[0] == '조합') {
            const result = runCardCombine(user);
            await user.save();
            reply(result);
            return true;
        }
        user.pendingAction = null;
        await user.save();
        reply('❌ 카드조합이 취소되었습니다.');
    }

    if (user.pendingAction && user.pendingAction.type == '장비분해') {
        if (args[0] == '분해확인') {
            const result = runDisassemble(user);
            await user.save();
            reply(result);
            return true;
        }
        user.pendingAction = null;
        await user.save();
        reply('❌ 장비 분해가 취소되었습니다.');
    }

    if (user.pendingAction && user.pendingAction.type == '카드판매') {
        if (args[0] == '판매') {
            const result = runCardSale(user);
            await user.save();
            reply(result);
            return true;
        }
        user.pendingAction = null;
        await user.save();
        reply('❌ 카드판매가 취소되었습니다.');
    }

    if (user.pendingAction && user.pendingAction.type == '제작') {
        if (args[0] == '제작') {
            const result = runCraft(user);
            await user.save();
            reply(result);
            return true;
        }
        user.pendingAction = null;
        await user.save();
        reply('❌ 제작이 취소되었습니다.');
    }

    const adminResult = await handleAdminCommand({ raw: cmd, args: args, prefixLength: cmd.split(' ')[0].length }, user);
    if (adminResult !== null) {
        reply(adminResult);
        return true;
    }

    if (user.need_character_card_select) {
        reply('❌ 먼저 캐릭터 카드를 선택해야 합니다.\n/RPGenius 캐릭터카드 선택 [캐릭터카드 이름]');
        reply(formatCharacterCardList());
        return true;
    }

    if (args[0] == '낚시') {
        const result = await toggleFishing(user, channel);
        reply(result);
        return true;
    }

    if (user.fishing && await stopFishingForCommand(user)) reply('🎣 낚시를 중단합니다.');

    if (args[0] == '살림망') {
        reply(formatFishingNet(user));
        return true;
    }

    if (args[0] == '살림망비우기') {
        const result = await clearFishingNet(user);
        reply(result);
        return true;
    }

    if (args[0] == '거래신청') {
        const targetName = cmd.substr(cmd.split(' ')[0].length + 1 + args[0].length + 1).trim();
        reply(createTradeRequest(user, targetName, channel));
        return true;
    }

    if (args[0] == '거래신청취소') {
        reply(cancelTradeRequest(user));
        return true;
    }

    if (args[0] == '거래수락') {
        reply(await acceptTradeRequest(user));
        return true;
    }

    if (args[0] == '거래등록') {
        const result = await registerTradeOffer(user, args);
        reply(result);
        return true;
    }

    if (args[0] == '거래성사') {
        const result = await confirmTrade(user, channel);
        if (result) reply(result);
        return true;
    }

    if (args[0] == '거래성사취소') {
        reply(unconfirmTrade(user));
        return true;
    }

    if (args[0] == '거래취소') {
        const result = await cancelTradeByUser(user, channel);
        if (result) reply(result);
        return true;
    }

    if (getTradeSessionForUser(user.name) && !['내정보', '장착정보', '설명', '인벤토리', '인벤', 'i', '캐릭인벤', 'ci', '장비인벤', 'ei', '스탯'].includes(args[0])) {
        reply('❌ 거래 진행 중에는 사용할 수 없는 명령어입니다.\n/RPGenius 거래취소');
        return true;
    }

    if (user.field && user.field.name && !['필드퇴장', '공격', '스킬', '내정보', '장착정보', '설명', '사용', '월드보스선택'].includes(args[0])) {
        reply('❌ 필드에서 사용할 수 없습니다.\n/RPGenius 필드퇴장');
        return true;
    }

    if (args[0] == '투표') {
        reply('❌ 알피짓 반장선거가 종료되었습니다.\n당선인: 루이킴');
        return true;
        const result = await voteCandidate(user, args[1], args[2]);
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '필드') {
        reply(formatFieldList(user));
        return true;
    }

    if (args[0] == '일일던전') {
        if (!args[1]) {
            reply(formatDailyDungeonList(user));
            return true;
        }
        if (args[1] != '입장') {
            reply('❌ /RPGenius 일일던전 입장 [던전이름]');
            return true;
        }
        const dungeonName = args.slice(2).join(' ').trim();
        if (!dungeonName) {
            reply('❌ /RPGenius 일일던전 입장 [던전이름]');
            return true;
        }
        const result = await enterDailyDungeon(user, dungeonName, channel);
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '필드입장') {
        const fieldName = cmd.substr(cmd.split(' ')[0].length + 1 + args[0].length + 1).trim();
        if (!fieldName) {
            reply('❌ /RPGenius 필드입장 [필드명]');
            return true;
        }
        const result = await enterField(user, fieldName, null, channel);
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '입장확인') {
        if (!user.pendingAction || user.pendingAction.type != '필드입장확인') {
            reply('❌ 진행 중인 필드 입장이 없습니다.');
            return true;
        }
        const fieldName = user.pendingAction.name;
        user.pendingAction = null;
        const result = await enterField(user, fieldName, { confirmed: true }, channel);
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '입장취소') {
        if (!user.pendingAction || user.pendingAction.type != '필드입장확인') {
            reply('❌ 진행 중인 필드 입장이 없습니다.');
            return true;
        }
        user.pendingAction = null;
        await user.save();
        reply('✅ 필드 입장을 취소했습니다.');
        return true;
    }

    if (args[0] == '월드보스선택') {
        const result = confirmWorldBossSkill(user, args[1], channel);
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '월드보스보상') {
        const result = await claimWorldBossRewards(user);
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '필드퇴장') {
        const result = leaveField(user);
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '공격') {
        const result = await useBasicAttackInField(user, channel);
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '스킬') {
        const skillName = cmd.substr(cmd.split(' ')[0].length + 1 + args[0].length + 1).trim();
        if (!skillName && !(user.field && user.field.worldBoss)) {
            reply('❌ /RPGenius 스킬 [스킬명]');
            return true;
        }
        const result = await useSkillInField(user, skillName, channel);
        await user.save();
        reply(result);
        return true;
    }

    if (['인벤토리', '인벤', 'i'].includes(args[0])) {
        reply(formatInventory(user));
        return true;
    }

    if (['캐릭인벤', 'ci'].includes(args[0])) {
        reply(formatCharacterInventory(user));
        return true;
    }

    if (['장비인벤', 'ei'].includes(args[0])) {
        reply(formatEquipmentInventory(user));
        return true;
    }

    if (args[0] == '스탯') {
        reply(formatStatPointStatus(user));
        return true;
    }

    if (args[0] == '스탯포인트') {
        if (!args[1]) {
            reply('❌ /RPGenius 스탯포인트 [공격력|체력|MP|방어력|방어 관통력] <숫자>\n❌ /RPGenius 스탯포인트 구매 <숫자>');
            return true;
        }
        if (args[1] == '구매') {
            const countArg = typeof args[2] == 'undefined' ? 1 : args[2];
            const result = buyStatPoint(user, countArg);
            await user.save();
            reply(result);
            return true;
        }
        const statName = args[1] == '방어' && args[2] == '관통력' ? '방어 관통력' : args[1];
        const countArg = statName == '방어 관통력' ? args[3] : args[2];
        const result = investStatPoint(user, statName, countArg);
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '캐릭터카드' && args[1] == '장착') {
        if (!args[2]) {
            reply('❌ /RPGenius 캐릭터카드 장착 [번호]');
            return true;
        }
        const result = equipMainCharacterCard(user, args[2]);
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '캐릭터카드' && args[1] == '슬롯' && args[2] == '장착') {
        if (!args[3]) {
            reply('❌ /RPGenius 캐릭터카드 슬롯 장착 [번호]');
            return true;
        }
        const result = equipCharacterCardSlot(user, args[3]);
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '캐릭터카드' && args[1] == '슬롯' && args[2] == '제거') {
        if (!args[3]) {
            reply('❌ /RPGenius 캐릭터카드 슬롯 제거 [슬롯번호]');
            return true;
        }
        const result = removeCharacterCardSlot(user, args[3]);
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '카드조합') {
        const result = formatCardCombinePreview(user, args.slice(1, 4));
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '카드팩조합') {
        const result = combineCardPacks(user, args[1], args[2]);
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '랜덤카드조합') {
        if (!args[1]) {
            reply('❌ /RPGenius 랜덤카드조합 [등급]');
            return true;
        }
        const selected = getRandomCardCombineNumbers(user, args[1]);
        const result = selected.error ? selected.error : formatCardCombinePreview(user, selected.numbers);
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '카드판매') {
        const result = formatCardSalePreview(user, args.slice(1));
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '아이템판매') {
        const result = sellItemByName(user, args.slice(1));
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '카드일괄판매') {
        if (!args[1]) {
            reply('❌ /RPGenius 카드일괄판매 [등급] <갯수>');
            return true;
        }
        const selected = getRandomCardSaleNumbers(user, args[1], args[2]);
        const result = selected.error ? selected.error : formatCardSalePreview(user, selected.numbers);
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '내정보') {
        reply(formatMyInfo(user));
        return true;
    }

    if (args[0] == '장착정보') {
        reply(formatEquipmentInfo(user));
        return true;
    }

    if (args[0] == '전투력랭킹') {
        reply(await formatCombatPowerRanking(user));
        return true;
    }

    if (args[0] == '설명') {
        const name = cmd.substr(cmd.split(' ')[0].length + 1 + args[0].length + 1).trim();
        const description = formatDescription(name);
        reply(description || '❌ 존재하지 않는 이름입니다.');
        return true;
    }

    if (args[0] == '펫') {
        if (args[1] == '장착') {
            if (!args[2]) { reply('❌ /RPGenius 펫 장착 [번호]'); return true; }
            const result = equipPetByNumber(user, args[2]);
            await user.save();
            petShortcutCache[senderId] = getActivePetShortcutMap(user);
            reply(result);
            return true;
        }
        if (args[1] == '장착해제') {
            if (!args[2]) { reply('❌ /RPGenius 펫 장착해제 [번호]'); return true; }
            const result = unequipPetByNumber(user, args[2]);
            await user.save();
            petShortcutCache[senderId] = getActivePetShortcutMap(user);
            reply(result);
            return true;
        }
        reply(formatPetInventory(user));
        return true;
    }

    if (args[0] == '추출') {
        const result = extractPetsByNumbers(user, args.slice(1));
        if (!result.startsWith('❌')) await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '칭호') {
        reply(formatTitleList(user));
        return true;
    }

    if (args[0] == '칭호장착') {
        const name = cmd.substr(cmd.split(' ')[0].length + 1 + args[0].length + 1).trim();
        if (!name) { reply('❌ /RPGenius 칭호장착 [칭호명] (해제: 칭호장착 해제)'); return true; }
        const result = equipTitleByName(user, name);
        if (!result.startsWith('❌')) await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '단축키목록') {
        reply(formatPetShortcuts(user));
        return true;
    }

    if (args[0] == '단축키설정') {
        const key = args[1];
        const phrase = key ? cmd.substr(cmd.split(' ')[0].length + 1 + args[0].length + 1 + key.length + 1).trim() : '';
        const result = setPetShortcut(user, key, phrase);
        await user.save();
        petShortcutCache[senderId] = getActivePetShortcutMap(user);
        reply(result);
        return true;
    }

    if (args[0] == '상점') {
        const shopType = args[1] || '일반';
        const shopDisplay = formatShop(shopType, user);
        reply(shopDisplay || '❌ 존재하지 않는 상점입니다.');
        return true;
    }

    if (args[0] == '출석체크') {
        const result = checkAttendance(user);
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '제작') {
        const craftText = cmd.substr(cmd.split(' ')[0].length + 1 + args[0].length + 1).trim();
        if (!craftText) {
            reply('❌ /RPGenius 제작 [이름] <갯수>');
            return true;
        }
        const craftArgs = craftText.split(' ');
        const lastArg = craftArgs[craftArgs.length - 1];
        const hasCount = /^\d+$/.test(lastArg) && craftArgs.length > 1;
        const craftName = hasCount ? craftArgs.slice(0, -1).join(' ') : craftText;
        const craftCount = hasCount ? Math.max(1, parseInt(lastArg, 10)) : 1;
        const result = formatCraftPreview(user, craftName, craftCount);
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '구매') {
        if (!args[1] || !args[2]) {
            reply('❌ /RPGenius 구매 [상점] [번호] [갯수]');
            return true;
        }
        const result = await purchaseShopItem(user, args[1], args[2], args[3]);
        reply(result);
        return true;
    }

    if (args[0] == '사용') {
        const useText = cmd.substr(cmd.split(' ')[0].length + 1 + args[0].length + 1).trim();
        if (!useText) {
            reply('❌ /RPGenius 사용 [아이템] <갯수>');
            return true;
        }
        const useArgs = useText.split(' ');
        const lastArg = useArgs[useArgs.length - 1];
        const useCount = /^\d+$/.test(lastArg) && useArgs.length > 1 ? lastArg : null;
        const itemName = useCount ? useArgs.slice(0, -1).join(' ') : useText;
        if (user.field && user.field.worldBoss) {
            reply('❌ 월드보스 전투 중에는 아이템을 사용할 수 없습니다.');
            return true;
        }
        if (user.field && user.field.name) {
            const items = getDataCache('Item', []);
            const targetItem = items.find(item => item.name == itemName);
            if (targetItem && targetItem.type != '소모품' && targetItem.type != '미끼') {
                reply('❌ 필드에서는 소모품/미끼만 사용할 수 있습니다.');
                return true;
            }
        }
        const result = await useItem(user, itemName, useCount);
        reply(result);
        return true;
    }

    if (args[0] == '쿠폰') {
        if (!args[1]) {
            reply('❌ /RPGenius 쿠폰 [코드]');
            return true;
        }
        const result = await useCoupon(user, args[1]);
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '장착') {
        if (!args[1]) {
            reply('❌ /RPGenius 장착 [장비번호]');
            return true;
        }
        const result = equipItemByNumber(user, args[1]);
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '잠재능력' && args[1] == '재설정') {
        if (user.pendingAction && user.pendingAction.type == '잠재능력재설정확인') {
            const result = cancelPotentialReroll(user, false);
            await user.save();
            reply(result);
            return true;
        }
        if (!args[2]) {
            reply('❌ /RPGenius 잠재능력 재설정 [장비번호]');
            return true;
        }
        const result = rerollEquipmentPotential(user, args[2]);
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '재설정확인') {
        const result = confirmPotentialReroll(user);
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '재설정포기') {
        const result = cancelPotentialReroll(user, false);
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '재설정포기확정') {
        const result = cancelPotentialReroll(user, true);
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '장착해제') {
        if (!args[1]) {
            reply('❌ /RPGenius 장착해제 [장신구번호]');
            return true;
        }
        const result = unequipAccessoryByNumber(user, args[1]);
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '보조해제') {
        const result = unequipSupport(user);
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '장비강화') {
        if (!args[1]) {
            reply('❌ /RPGenius 장비강화 [장비번호]');
            return true;
        }
        const result = formatEquipmentUpgradePreview(user, args[1]);
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '장비합성') {
        const result = formatEquipmentSynthesisPreview(user, args.slice(1));
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '아티팩트재설정') {
        const target = getAllUserEquipments(user)[Number(args[1]) - 1];
        if (!target || target.equip.type !== 'artifact') { reply('❌ 아티팩트 장비 번호를 입력하세요.'); return; }
        const result = await rerollArtifactForUser(user.name, target.equip.uid, args.slice(2));
        reply(result.error || ('✅ 아티팩트 재설정 완료\n소모: ' + comma(result.cost) + '골드\n남은 횟수 ' + (3 - result.artifact.rerollsUsed)));
        return;
    }
    if (args[0] == '분해') {
        const result = formatDisassemblePreview(user, args.slice(1));
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '일괄분해') {
        const result = formatBulkDisassemblePreview(user, args[1], args[2]);
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '잠금') {
        if (!args[1]) {
            reply('❌ /RPGenius 잠금 [장비번호]');
            return true;
        }
        const result = toggleEquipmentLock(user, args[1]);
        await user.save();
        reply(result);
        return true;
    }

    if (args[0] == '코드') {
        reply(user.code);
        return true;
    }

    if (args[0] == '로그아웃') {
        if (context.isWeb) {
            reply('ℹ️ 웹 채팅은 현재 웹 로그인 계정으로 이용합니다. 웹 로그아웃은 화면 상단의 로그아웃 버튼을 사용해주세요.');
            return true;
        }
        user.logged_in = user.logged_in.filter(id => id != senderId);
        await user.save();
        await deleteSidMapping(senderId); // 매핑 제거
        reply('✅ ' + user + ' 계정에서 로그아웃했습니다.');
        return true;
    }

    return true;
}

function expandPetShortcut(rawText, senderId) {
    if (!rawText || rawText.length > 200) return null;
    const map = petShortcutCache[senderId];
    if (!map || Object.keys(map).length == 0) return null;
    const tokens = rawText.split(/\s+/);
    if (tokens.length == 0 || typeof map[tokens[0]] == 'undefined') return null; // 단축키로 시작할 때만 치환
    const parts = [];
    let i = 0;
    while (i < tokens.length && typeof map[tokens[i]] != 'undefined') parts.push(map[tokens[i++]]);
    for (; i < tokens.length; i++) parts.push(tokens[i]);
    return parts.join(' ');
}

async function onChat(data, channel, context = {}) {
    if (!isRPGChannel(channel)) return false;
    const rawMsg = (data.text || '').trim();
    let workingText = gear181.isWord(rawMsg) ? '/rpg ' + rawMsg : data.text;
    if (!workingText.startsWith('/')) {
        const sender = data.getSenderInfo(channel) || data._chat?.sender;
        if (!sender || !sender.userId) return false;
        const senderId = sender.userId + '';
        const expanded = expandPetShortcut(rawMsg, senderId);
        if (expanded == null && context.getUser && !Object.prototype.hasOwnProperty.call(petShortcutCache, senderId)) {
            const commandQueueKey = context.queueKey || 'sender:' + senderId;
            enqueueUserCommand(commandQueueKey, async () => {
                const user = await context.getUser();
                if (!user) return;
                petShortcutCache[senderId] = getActivePetShortcutMap(user);
                const queuedExpanded = expandPetShortcut(rawMsg, senderId);
                if (queuedExpanded == null) return;
                const blockMessage = getCommandBlockMessage(senderId);
                if (blockMessage === null) return;
                if (blockMessage) return channel.sendChat(blockMessage);
                const queuedData = { text: queuedExpanded, getSenderInfo: c => data.getSenderInfo(c), _chat: data._chat };
                return handleRPGCommand(queuedData, channel, Object.assign({}, context, { queueKey: commandQueueKey }));
            }).catch(error => handleCommandQueueError(error, channel, context, 'RPG shortcut queue error'));
            return true;
        }
        if (expanded == null) return false;
        workingText = expanded;
    }
    const msg = (workingText || '').trim();
    if (!msg.startsWith('/')) return false;
    const cmd = msg.substr(1).trim();
    if (!(cmd.toLowerCase().startsWith('rpg') || cmd.toLowerCase().startsWith('rpgenius'))) return false;
    const sender = data.getSenderInfo(channel) || data._chat?.sender;
    if (!sender || !sender.userId) return true;
    const senderId = sender.userId + '';
    const blockMessage = getCommandBlockMessage(senderId);
    if (blockMessage === null) return true;
    if (blockMessage) {
        channel.sendChat(blockMessage);
        return true;
    }
    const finalData = workingText === data.text ? data : { text: workingText, getSenderInfo: c => data.getSenderInfo(c), _chat: data._chat };
    const commandQueueKey = await resolveCommandQueueKey(senderId, context);
    const commandContext = context.queueKey === commandQueueKey ? context : Object.assign({}, context, { queueKey: commandQueueKey });
    enqueueUserCommand(commandQueueKey, () => handleRPGCommand(finalData, channel, commandContext)).catch(error => handleCommandQueueError(error, channel, context, 'RPG command queue error'));
    return true;
}

// ============================================================================
// 퀘스트 (웹 게시판) — 정의는 rpgenius_data 'Quest'(관리자 편집), 진행도는 user.quests
// def: { id, name, desc, categories[], minLevel, maxLevel, skippable, epicOrder,
//        objectives:[{type,...,count}], rewards:[팩 보상 entry | {type:'경험치',count}],
//        unlock:{type:'always'|'quest'|'item',...}, enabled }
// user.quests[id] = { period, counters:{목표index:진행수}, claimed, claimedAt }
// ============================================================================
const QUEST_CATEGORIES = ['에픽', '일일', '주간', '일반', '이벤트'];
const QUEST_CATEGORY_ORDER = { '에픽': 0, '일일': 1, '주간': 2, '일반': 3, '이벤트': 4 };

function getQuestDefs() {
    const defs = getDataCache('Quest', []);
    return Array.isArray(defs) ? defs.filter(def => def && typeof def.id != 'undefined') : [];
}

function getQuestCategoryList(def) {
    return Array.isArray(def.categories) ? def.categories.filter(category => QUEST_CATEGORIES.includes(category)) : [];
}

// 리셋 주기: 일일 > 주간 > 1회성 (범주 복수 선택 시 우선순위)
function getQuestPeriodKey(def, date) {
    if (isWisdomQuest(def)) return getKoreanDateKey(date || new Date());
    const categories = getQuestCategoryList(def);
    if (categories.includes('일일')) return getKoreanDateKey(date || new Date());
    if (categories.includes('주간')) return getKoreanWeekKey(date || new Date());
    return 'once';
}

function getUserQuestEntry(user, def) {
    if (!user.quests || typeof user.quests != 'object') user.quests = {};
    const period = getQuestPeriodKey(def);
    let entry = user.quests[def.id];
    if (!entry || entry.period != period) {
        entry = { period: period, counters: {}, claimed: false };
        user.quests[def.id] = entry;
    }
    return entry;
}

function isQuestCleared(user, def) {
    if (!def) return false;
    const entry = user.quests && user.quests[def.id];
    return !!(entry && entry.claimed && entry.period == getQuestPeriodKey(def));
}

// 노출 조건(즉시/선행 퀘스트 클리어/아이템 보유). 미충족 시 사유 문자열 반환.
function getQuestUnlockError(user, def, defs) {
    const unlock = def.unlock || { type: 'always' };
    if (unlock.type == 'quest') {
        const target = defs.find(d => Number(d.id) == Number(unlock.quest_id));
        if (!target || !isQuestCleared(user, target)) return target ? '[' + target.name + '] 클리어 필요' : '선행 퀘스트 필요';
    }
    if (unlock.type == 'item') {
        const need = Math.max(1, Number(unlock.count || 1));
        if (getInventoryItemCount(user, Number(unlock.item_id)) < need) return '아이템 획득 필요';
    }
    return null;
}

// 에픽 체인: 내 번호보다 낮은 번호 중 가장 높은 에픽 퀘스트가 클리어되어야 노출
function getEpicChainBlocker(user, def, defs) {
    if (!getQuestCategoryList(def).includes('에픽')) return null;
    const myOrder = Number(def.epicOrder || 0);
    let prev = null;
    defs.forEach(d => {
        if (d === def || d.enabled === false || !getQuestCategoryList(d).includes('에픽')) return;
        const order = Number(d.epicOrder || 0);
        if (order < myOrder && (!prev || order > Number(prev.epicOrder || 0))) prev = d;
    });
    return prev && !isQuestCleared(user, prev) ? prev : null;
}

function isQuestVisible(user, def, defs) {
    if (def.enabled === false) return false;
    if (Number(user.level || 1) < Number(def.minLevel || 1)) return false;
    if (getEpicChainBlocker(user, def, defs)) return false;
    const entry = user.quests && user.quests[def.id];
    const active = !!(entry && entry.period == getQuestPeriodKey(def));
    // 1회성(에픽/일반/이벤트) 완료 퀘스트는 목록에서 제외
    if (active && entry.claimed && entry.period == 'once') return false;
    // 이미 진행/완료한 퀘스트는 노출 조건을 다시 검사하지 않음 (아이템 소모 등으로 사라지지 않게)
    const started = active && (entry.claimed || entry.wisdom || Object.keys(entry.counters || {}).length > 0);
    if (!started && getQuestUnlockError(user, def, defs)) return false;
    return true;
}

function getQuestObjectiveTarget(objective) {
    if (objective && objective.type == wisdomPuzzle.OBJECTIVE_TYPE) return 1;
    return Math.max(1, Math.floor(Number(objective && objective.count || 1)));
}

const PARTY_QUEST_CLEAR_GROUPS = [
    { name: '흑화 호두 (난이도 상관 없이)', ids: ['blackHodu', 'blackHoduExtreme'] },
    { name: '부타게임 (난이도 상관 없이)', ids: ['butaGame', 'butaGameHard'] },
    { name: 'E세계대저택 (난이도 상관 없이)', ids: ['mansionNormal', 'mansionHard', 'mansionNightmare'] }
];
// 목표 타입 → 발생 이벤트 (기본은 type == event, 파티 클리어 인원 조건 변형만 별도 매핑)
const QUEST_OBJECTIVE_EVENT_MAP = { partyClearMin: 'partyClear', partyClearMax: 'partyClear' };

// 이벤트 → 목표 매칭. 새 판정 타입은 이 함수 + 라벨 + 발생 지점 훅만 추가하면 된다.
function questObjectiveMatchesEvent(objective, event, meta) {
    if (!objective) return false;
    if (objective.type == wisdomPuzzle.OBJECTIVE_TYPE) return false; // 답안 검증으로만 달성
    if ((QUEST_OBJECTIVE_EVENT_MAP[objective.type] || objective.type) != event) return false;
    if (objective.type == 'kill' || objective.type == 'eliteKill') {
        return !objective.field || String(meta && meta.field || '').includes(String(objective.field));
    }
    if (objective.type == 'worldboss') return !objective.boss || String(meta && meta.boss || '') == String(objective.boss);
    if (objective.type == 'pvp') return !objective.winOnly || !!(meta && meta.win);
    if (objective.type == 'craft') return !objective.recipe || String(meta && meta.recipe || '') == String(objective.recipe);
    if (objective.type == 'partyJoin' || objective.type == 'partyClear' || objective.type == 'partyClearMin' || objective.type == 'partyClearMax') {
        const group = objective.type == 'partyClear' && PARTY_QUEST_CLEAR_GROUPS.find(group => group.name === objective.quest);
        if (group) return group.ids.includes(meta && meta.questId);
        if (objective.quest && String(meta && meta.quest || '') != String(objective.quest)) return false;
        if (objective.type == 'partyClearMin') return Number(meta && meta.members || 0) >= Math.max(1, Number(objective.members || 1));
        if (objective.type == 'partyClearMax') return Number(meta && meta.members || 0) <= Math.max(1, Number(objective.members || 1));
        return true;
    }
    return true;
}

function formatQuestObjectiveLabel(objective) {
    const type = objective && objective.type;
    if (type == wisdomPuzzle.OBJECTIVE_TYPE) return '오늘의 지혜 퍼즐 풀기';
    const questSuffix = objective && objective.quest ? ' — ' + objective.quest : '';
    if (type == 'kill') return '몬스터 처치' + (objective.field ? ' — ' + objective.field : '');
    if (type == 'eliteKill') return '엘리트 몬스터 처치' + (objective.field ? ' — ' + objective.field : '');
    if (type == 'worldboss') return '월드보스 공격' + (objective.boss ? ' — ' + objective.boss : '');
    if (type == 'pvp') return objective.winOnly ? 'PVP 승리' : 'PVP 전투';
    if (type == 'craft') return '아이템 제작' + (objective.recipe ? ' — ' + objective.recipe : '');
    if (type == 'enhance') return '장비 강화 성공';
    if (type == 'partyJoin') return '파티 퀘스트 참여' + questSuffix;
    if (type == 'partyClear') return '파티 퀘스트 클리어' + questSuffix;
    if (type == 'partyClearMin') return '파티 퀘스트 ' + Math.max(1, Number(objective.members || 1)) + '인 이상 클리어' + questSuffix;
    if (type == 'partyClearMax') return '파티 퀘스트 ' + Math.max(1, Number(objective.members || 1)) + '인 이하 클리어' + questSuffix;
    if (type == 'deliver') {
        const items = getDataCache('Item', []);
        const item = items[Number(objective.item_id)];
        return (item ? item.name : '아이템') + ' 납품';
    }
    return '목표';
}

// 납품(deliver)은 보유량으로, 나머지는 누적 카운터로 진행도 계산
function getQuestObjectiveCurrent(user, entry, index, objective) {
    const target = getQuestObjectiveTarget(objective);
    if (objective.type == wisdomPuzzle.OBJECTIVE_TYPE) return entry.wisdom && entry.wisdom.solved ? 1 : 0;
    if (objective.type == 'deliver') return Math.min(target, getInventoryItemCount(user, Number(objective.item_id)));
    return Math.min(target, Number(entry.counters && entry.counters[index] || 0));
}

// 게임 행동 훅 → 진행 중인 퀘스트 목표 카운터 증가 (호출부의 user.save 흐름으로 저장)
// 반환값: 하나라도 진행도가 변했는지 (저장이 필요한지 판단용)
function recordQuestEvent(user, event, meta) {
    if (!user) return false;
    const defs = getQuestDefs();
    if (defs.length == 0) return false;
    const count = Math.max(1, Math.floor(Number(meta && meta.count || 1)));
    let changed = false;
    defs.forEach(def => {
        const objectives = Array.isArray(def.objectives) ? def.objectives : [];
        if (!objectives.some(objective => objective && (QUEST_OBJECTIVE_EVENT_MAP[objective.type] || objective.type) == event)) return;
        if (!isQuestVisible(user, def, defs)) return;
        const entry = getUserQuestEntry(user, def);
        if (entry.claimed) return;
        objectives.forEach((objective, index) => {
            if (!questObjectiveMatchesEvent(objective, event, meta)) return;
            if (!entry.counters) entry.counters = {};
            const next = Math.min(getQuestObjectiveTarget(objective), Number(entry.counters[index] || 0) + count);
            if (next != Number(entry.counters[index] || 0)) {
                entry.counters[index] = next;
                changed = true;
            }
        });
    });
    return changed;
}

function getQuestBadgeCategory(def) {
    const categories = getQuestCategoryList(def);
    return QUEST_CATEGORIES.find(category => categories.includes(category)) || '일반';
}

function canSkipQuest(user, def) {
    return !isWisdomQuest(def) && def.skippable === true && Number(user.level || 1) >= Number(def.minLevel || 1) + 30;
}

function isWisdomQuest(def) {
    return Array.isArray(def.objectives) && def.objectives.some(objective => objective.type == wisdomPuzzle.OBJECTIVE_TYPE);
}

function getWisdomPuzzleView(user, def, entry) {
    const { publicPuzzle } = wisdomPuzzle.getPuzzle(entry.period, user.id, def.id);
    const state = entry.wisdom || {};
    return Object.assign({}, publicPuzzle, { solved: !!state.solved, attempts: Number(state.attempts || 0) });
}

function submitWisdomAnswer(user, questId, input) {
    const defs = getQuestDefs();
    const def = defs.find(d => Number(d.id) == Number(questId));
    if (!def || !isWisdomQuest(def) || !isQuestVisible(user, def, defs)) return { error: '수행할 수 없는 퍼즐 퀘스트입니다.' };
    const entry = getUserQuestEntry(user, def);
    if (!input || input.period !== entry.period) return { error: '날짜가 바뀌었습니다. 게시판을 새로고침해 오늘의 문제를 받아주세요.' };
    if (entry.claimed) return { error: '오늘의 보상을 이미 수령했습니다.' };
    const puzzle = wisdomPuzzle.getPuzzle(entry.period, user.id, def.id);
    if (input.puzzleId !== puzzle.publicPuzzle.id) return { error: '문제가 변경되었습니다. 게시판을 새로고침해주세요.' };
    const state = entry.wisdom || { attempts: 0, solved: false, lastAttemptAt: 0 };
    if (state.solved) return { ok: true, correct: true, message: '이미 정답을 맞혔습니다. 보상을 받아주세요.' };
    if (Date.now() < state.lastAttemptAt + wisdomPuzzle.RETRY_MS) return { error: '답안을 확인 중입니다. 5초 간격으로 다시 제출할 수 있습니다.' };
    const result = wisdomPuzzle.checkAnswer(puzzle, input.answer);
    if (result.error) return result;
    state.attempts++;
    state.lastAttemptAt = Date.now();
    state.solved = result.correct;
    entry.wisdom = state;
    return { ok: true, correct: result.correct, message: result.correct ? '정답입니다! 보상 받기를 눌러주세요.' : '아직 정답이 아닙니다. 모든 단서를 다시 확인해주세요. 다시 도전할 수 있습니다.' };
}

function formatQuestRewardLabel(reward) {
    if (reward.type == '경험치') return 'XP ' + formatCount(reward.count).slice(1);
    if (reward.type == '레이드해금') return getRaidRewardName(reward.raid_id) + ' 해금';
    return formatPackEntry(reward);
}

function getRaidRewardName(raidId) {
    const data = readJson(path.join(__dirname, 'DB', 'RPGenius', 'PartyQuest.json'), {});
    const raid = (data.quests || []).find(raid => raid.id === raidId);
    return raid ? raid.name : '알 수 없는 레이드';
}

function getRaidUnlockError(user, raidId) {
    const definitions = getDataCache('Quest', null);
    if (!Array.isArray(definitions)) return '퀘스트 해금 정보를 불러오지 못했습니다. 다시 시도해주세요.';
    const required = definitions.filter(def => def && (def.rewards || []).some(reward => reward && reward.type == '레이드해금' && reward.raid_id === raidId));
    if (user && Array.isArray(user.unlockedRaids) && user.unlockedRaids.includes(raidId)) return null;
    const raid = (readJson(path.join(__dirname, 'DB', 'RPGenius', 'PartyQuest.json'), {}).quests || []).find(raid => raid.id === raidId);
    if (!required.length) return raid && raid.requiresUnlock ? '퀘스트 보상으로 해금해야 합니다.' : null;
    return required.map(def => '[' + def.name + ']').join(' 또는 ') + ' 퀘스트 보상으로 해금해야 합니다.';
}

function buildQuestBoard(user) {
    const defs = getQuestDefs();
    const list = defs.filter(def => isQuestVisible(user, def, defs)).map(def => {
        const entry = getUserQuestEntry(user, def);
        const objectives = (Array.isArray(def.objectives) ? def.objectives : []).map((objective, index) => {
            const target = getQuestObjectiveTarget(objective);
            const current = entry.claimed ? target : getQuestObjectiveCurrent(user, entry, index, objective);
            const subject = ['kill', 'eliteKill'].includes(objective.type) ? objective.field
                : objective.type == 'worldboss' ? objective.boss
                : objective.type == 'craft' ? objective.recipe
                : ['partyJoin', 'partyClear', 'partyClearMin', 'partyClearMax'].includes(objective.type) ? objective.quest
                : objective.type == 'deliver' ? (getDataCache('Item', [])[Number(objective.item_id)]?.name || '아이템') : '';
            const actionLabel = objective.type == 'deliver' ? '아이템 납품'
                : formatQuestObjectiveLabel(Object.assign({}, objective, { field: '', boss: '', recipe: '', quest: '' }));
            return {
                type: objective.type,
                label: formatQuestObjectiveLabel(objective),
                actionLabel: actionLabel,
                subject: String(subject || ''),
                itemId: objective.type == 'deliver' ? Number(objective.item_id) : null,
                current: current,
                target: target,
                done: current >= target
            };
        });
        const complete = objectives.length > 0 && objectives.every(objective => objective.done);
        const categories = getQuestCategoryList(def);
        return {
            id: Number(def.id),
            name: String(def.name || '이름 없는 퀘스트'),
            desc: String(def.desc || ''),
            categories: categories,
            badge: getQuestBadgeCategory(def),
            minLevel: Number(def.minLevel || 1),
            maxLevel: Number(def.maxLevel || 1),
            epicOrder: categories.includes('에픽') ? Number(def.epicOrder || 0) : null,
            resetType: categories.includes('일일') ? '일일' : (categories.includes('주간') ? '주간' : null),
            period: entry.period,
            puzzle: isWisdomQuest(def) ? getWisdomPuzzleView(user, def, entry) : null,
            objectives: objectives,
            rewards: (Array.isArray(def.rewards) ? def.rewards : []).filter(reward => reward && reward.type).map(reward => {
                const label = formatQuestRewardLabel(reward);
                const counted = ['아이템', '경험치', '골드', '가넷', '마일리지', '포인트', '아티팩트', '캐릭터카드'].includes(reward.type);
                const name = reward.type == '아이템' ? (getDataCache('Item', [])[Number(reward.item_id)]?.name || '알 수 없는 아이템')
                    : ['경험치', '골드', '가넷', '마일리지', '포인트'].includes(reward.type) ? reward.type
                    : ['아티팩트', '캐릭터카드'].includes(reward.type) ? label.replace(/\s+x[\d,~]+$/, '')
                    : reward.type == '칭호' ? label.replace(/^🏅\s*/u, '') : label;
                const card = reward.type == '캐릭터카드' && getCharacterCardRewardId(reward) >= 0
                    && typeof reward.star != 'object' && !reward.range
                    ? { id: getCharacterCardRewardId(reward), star: getCharacterCardRewardStar(reward), type: reward.card_type || reward.cardType || '일반' } : null;
                return {
                    type: reward.type,
                    label: label,
                    name: name,
                    amountText: counted ? formatCount(reward.count).slice(1) : '',
                    card: card,
                    itemId: reward.type == '아이템' ? Number(reward.item_id) : null
                };
            }),
            claimed: !!entry.claimed,
            complete: complete && !entry.claimed,
            canSkip: !entry.claimed && !complete && canSkipQuest(user, def)
        };
    });
    list.sort((a, b) => (QUEST_CATEGORY_ORDER[a.badge] - QUEST_CATEGORY_ORDER[b.badge]) || (Number(a.epicOrder || 0) - Number(b.epicOrder || 0)) || (a.id - b.id));
    return list;
}

// 보상 수령(완료) / 스킵. 스킵은 납품 차감 없이 보상 지급.
function claimQuestReward(user, questId, options) {
    const skip = !!(options && options.skip);
    const defs = getQuestDefs();
    const def = defs.find(d => Number(d.id) == Number(questId));
    if (!def) return { error: '존재하지 않는 퀘스트입니다.' };
    const entry = getUserQuestEntry(user, def);
    if (isWisdomQuest(def) && (!options || options.period !== entry.period)) return { error: '게시판을 새로고침해 오늘의 퀘스트를 확인해주세요.' };
    if (options && options.replay && options.period === entry.period && entry.claimed && entry.claimResult) return entry.claimResult;
    if (!isQuestVisible(user, def, defs)) return { error: '수행할 수 없는 퀘스트입니다.' };
    if (entry.claimed) return { error: '이미 보상을 수령한 퀘스트입니다.' };
    const objectives = Array.isArray(def.objectives) ? def.objectives : [];
    const raidRewards = (def.rewards || []).filter(reward => reward && reward.type == '레이드해금');
    if (raidRewards.some(reward => getRaidRewardName(reward.raid_id) == '알 수 없는 레이드')) return { error: '해금할 레이드 설정을 확인해주세요.' };
    if (isWisdomQuest(def) && (def.rewards || []).some(reward => reward.type == '아이템' && !getDataCache('Item', [])[reward.item_id])) return { error: '보상 아이템 정보를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.' };
    if (skip) {
        if (isWisdomQuest(def) || def.skippable !== true) return { error: '스킵할 수 없는 퀘스트입니다.' };
        if (Number(user.level || 1) < Number(def.minLevel || 1) + 30) return { error: '스킵은 퀘스트 최소 레벨(Lv.' + Number(def.minLevel || 1) + ')보다 30레벨 이상 높아야 가능합니다.' };
    } else {
        for (let i = 0; i < objectives.length; i++) {
            if (getQuestObjectiveCurrent(user, entry, i, objectives[i]) < getQuestObjectiveTarget(objectives[i])) return { error: '아직 완료하지 않은 목표가 있습니다.' };
        }
        // 납품 목표: 아이템별 필요 수량 합산 검증 후 일괄 차감
        const deliverNeeds = {};
        objectives.filter(objective => objective && objective.type == 'deliver').forEach(objective => {
            const itemId = Number(objective.item_id);
            deliverNeeds[itemId] = Number(deliverNeeds[itemId] || 0) + getQuestObjectiveTarget(objective);
        });
        for (const itemId of Object.keys(deliverNeeds)) {
            if (getInventoryItemCount(user, Number(itemId)) < deliverNeeds[itemId]) return { error: '납품할 아이템이 부족합니다.' };
        }
        for (const itemId of Object.keys(deliverNeeds)) removeInventoryItem(user, Number(itemId), deliverNeeds[itemId]);
    }
    const rewards = (Array.isArray(def.rewards) ? def.rewards : []).filter(reward => reward && reward.type);
    const cardRewardCount = rewards.filter(reward => reward.type == '캐릭터카드')
        .reduce((sum, reward) => sum + (reward.count && typeof reward.count == 'object' ? Number(reward.count.max || 1) : Number(reward.count || 1)), 0);
    if (cardRewardCount > 0 && getRemainingCardInventorySpace(user) < cardRewardCount) return { error: '캐릭터 카드 인벤토리 공간이 부족합니다.' };
    const summary = {};
    let totalExp = 0;
    let levelUps = 0;
    rewards.forEach(reward => {
        if (reward.type == '경험치') {
            const amount = rollCount(reward.count);
            totalExp += amount;
            levelUps += addExperience(user, amount);
            return;
        }
        if (reward.type == '레이드해금') {
            if (!Array.isArray(user.unlockedRaids)) user.unlockedRaids = [];
            if (!user.unlockedRaids.includes(reward.raid_id)) user.unlockedRaids.push(reward.raid_id);
            addRewardSummary(summary, 'raid:' + reward.raid_id, getRaidRewardName(reward.raid_id) + ' 해금', 1);
            return;
        }
        grantPackReward(user, reward, summary);
    });
    entry.claimed = true;
    entry.claimedAt = Date.now();
    const lines = [];
    if (totalExp > 0) lines.push('- XP ' + comma(totalExp));
    Object.keys(summary).forEach(key => lines.push(formatRewardSummaryEntry(key, summary[key])));
    if (levelUps > 0) lines.push('- 레벨업! Lv. ' + user.level);
    const rewardSummary = totalExp > 0 ? { exp: { label: '경험치', count: totalExp }, ...summary } : summary;
    const result = { ok: true, name: def.name, skipped: skip, lines: lines, rewardSummary: rewardSummary };
    entry.claimResult = result; // 저장 실패/응답 유실 재시도 시 보상은 다시 지급하지 않는다.
    return result;
}

// 테스트 전용: Quest 정의 캐시 주입 (DB를 거치지 않음)
function __setQuestDefs(defs) {
    rpgeniusDataCache.Quest = normalizeQuestData(defs);
}

module.exports = {
    getActiveDispatches, grantHellRewards, getHellExtraEquipmentChance, getTranscendChoiceCandidates, getField181Skills,
    returnMailGifts,
    getLinkedCharacterLevelSum, getCharacterSlots, getCharacterSlotCards, getCardSlotEffectDefinitions, getCardSlotGradeBonus,
    isCharacterNameTaken, calculateTownCombatPower,
    getCharacterStore, ensureCharacterAccount, getAccountUserByLogin, getAccountGoldState, getNicknameColors,
    flushPointUsageOutboxes, getPointUsageDeliveryStatus,
    isRuntimeReady,
    getEquippedEquipmentData,
    isEquipmentEffectActive,
    PARTY_QUEST_CLEAR_GROUPS,
    getDailyDungeons,
    clearFieldRuntimeTimers,
    getDungeonConfigurationError,
    buildCharacterCardReward,
    getRaidUnlockError,
    addEquipmentInventory, getArtifactView, grantArtifact, rerollArtifactForUser, commitProtectedUserChange,
    tickTrainingCombat,
    getCardSaleSelection,
    getDisassemblePreviewData,
    selectStarterCard,
    canUsePartyQuest,
    getWebGameActionBlock,
    TRADE_FEE_RATE, getDirectTradeState, createTradeRequest, cancelTradeRequest, acceptTradeRequest,
    registerTradeOffer, confirmTrade, unconfirmTrade, cancelTradeByUser,
    refreshPetShortcuts,
    getRandomCardCombineNumbers,
    getCardSalePrice,
    formatCardSalePreview,
    runCardSale,
    sellItemByName,
    toggleEquipmentLock,
    equipPetByNumber,
    unequipPetByNumber,
    extractPetsByNumbers,
    PET_EXTRACT_YIELD,
    useCoupon,
    toggleFishing,
    stopFishingForCommand,
    clearFishingNet,
    getFishingNetCount,
    pickBaitReward, addFishingReward,
    getEffectiveFishingNetLimit,
    getCurrentBaitName,
    getCurrentBaitItemId,
    getItemChoiceEntries,
    TARGET_CHANNEL_IDS,
    WILL_ACCESSIBLE_FIELDS,
    WILL_COST_SETTINGS,
    WILL_STAT_COST_CONFIG,
    resolveWillExecutionCost,
    RPGUser,
    BLESSING_DEFINITIONS,
    BLESSING_DAY_MS,
    BLESSING_DURATION_MS,
    normalizeBlessings,
    getBlessingStates,
    getBlessingExpiresAt,
    isBlessingActive,
    extendBlessing,
    purchaseBlessing,
    addPointSpendMileage,
    getBlessingEnhancementDiscount,
    applyBlessingEnhancementDiscount,
    getBlessingFeeDiscount,
    getMailFeeRate,
    getRPGUserById,
    getRPGUserByName,
    getRPGUserByCode,
    webRegisterRPGUser,
    equipMainCharacterCard,
    equipCharacterCardSlot,
    removeCharacterCardSlot,
    getMailbox,
    countUnreadMail,
    markMailRead,
    claimMailGifts,
    sendMail,
    sendBroadcastMail,
    sendSystemMailToUser,
    sendGmMailToUser,
    MAIL_GIFT_MAX,
    MAIL_GOLD_FEE_RATE,
    MAIL_GOLD_FEE_MIN,
    mailGoldFee,
    checkAttendance,
    getAllRPGUsers,
    getParadiseWeeklyRecords,
    getMaxExpForLevel,
    addExperience,
    onChat,
    initRpgeniusData,
    resumeAllFishing,
    loadRpgeniusDataEntry,
    saveRpgeniusDataEntry,
    migrateBlackCurtainContent,
    getDataCache,
    RPGENIUS_DATA_KEYS,
    openSealedLockbox,
    getLockboxOpenError,
    calculateUserStats,
    calculateCombatPower,
    computeCombatPowerFromStats,
    getAdvancedEquipmentCombatPowerModifiers,
    getEquippedPets,
    getPetData,
    isPetEffectActive,
    isPetExpired,
    getActivePetSpecials,
    formatPetExpiry,
    normalizePetSpecial,
    formatPetSpecialLines,
    getPetSetData,
    getActivePetSetEffects,
    formatEquipmentStatLines,
    formatPetSetEffectLines,
    normalizeSpecialObject,
    collectPetSpecialObjects,
    applyPetRegen,
    applyAutoPotion,
    getAutoPotionState,
    setAutoPotionSettings,
    clonePetInstance,
    addPetInventory,
    isPetTradable,
    markPetTraded,
    formatUserCard,
    getFashionData,
    avatarKey,
    getCardFashion,
    getUserAvatars,
    findUserAvatar,
    hasAvatar,
    unlockAvatar,
    removeUserAvatar,
    getAvatarGradeByName,
    getAvatarTradeBlockReason,
    getAvatarOptionsForCard,
    equipAvatarOnCard,
    applyAvatarStatsOnCard,
    getCardStatFashion,
    getUniqueAvatarCutscene,
    stripAvatarFromUserCards,
    formatEquipmentInfo,
    formatInventory,
    formatCharacterInventory,
    formatEquipmentInventory,
    formatEquipmentBaseStatLines,
    formatStatValue,
    formatValue,
    getStatPointInfo,
    formatStatPointStatus,
    getGoldPotionBonus,
    buyStatPoint,
    investStatPoint,
    STAT_POINT_BUY_MAX,
    formatCurrentEquipmentStatLines,
    formatPotentialLines,
    formatPotentialOptionEntries,
    equipmentTypeSupportsPotential,
    webAwakenPotential,
    getPotentialRerollInfo,
    webRerollPotential,
    getPotentialRerollResult,
    getPotentialAutoView, startPotentialAuto, stepPotentialAuto, stopPotentialAuto, finishPotentialAuto,
    confirmPotentialReroll,
    cancelPotentialReroll,
    getPotentialRarityKey,
    getPotentialRarityLabel,
    getEquipmentDisplayName,
    isSoulExpired,
    formatOrbLines,
    getOrbData,
    getSpecterData,
    getSpecterTargetTypes,
    formatSpecterLines,
    findSpecterByName,
    getSpecterSkill,
    addOrbStats,
    getSlotEffectValueAtStar,
    formatSlotEffectProgression,
    addInventoryItem,
    isCardPackItem,
    grantItemReward,
    formatItemReward,
    removeInventoryItem,
    getInventoryItemCount,
    getBoundItemCount,
    getTradableItemCount,
    fuseOrbs,
    cleanupInventoryItems,
    PRESET_SLOT_COUNT,
    cardPresetSignature,
    cardMatchesPresetSignature,
    getAllUserCardsForPreset,
    getUserPresets,
    saveUserPreset,
    applyUserPreset,
    resolvePresetForView,
    runCardCombine,
    getCardCombineSelection,
    getCardCombineInfo,
    hasJobClass,
    getJobCombineSelection,
    runJobCombine,
    getProtectItemIdForCardStar,
    getLuckyCardItems,
    getBestLuckyCardItem,
    getLuckyItemIdForRate,
    setCardCombineLucky,
    getCardCombineCount,
    getCardCombineGuaranteeCount,
    getRemainingCardInventorySpace,
    getCardInventoryState,
    getBulkCardCombineSelection,
    getBulkCardCombineFilters,
    runBulkCardCombine,
    getTradeTicketItemId,
    getCardTicketCost,
    cloneEquipmentInstance,
    equipItemByNumber,
    unequipEquipmentByNumber,
    getEquipmentTradeBlockReason,
    markEquipmentTraded,
    getEquipmentTradeLimitInfo,
    getAccessibleDailyDungeons,
    findDailyDungeonByName,
    getDailyDungeonCombatData,
    formatDailyDungeonList,
    getDailyDungeonDailyState,
    enterDailyDungeon,
    getRegularFieldDungeons,
    getLevelExpMultiplier,
    getParadiseFieldTemplates,
    formatDungeonLevelRange,
    getDungeonRecommendedCP,
    getDungeonCPStatus,
    getHellDungeon, getEncounterDungeon,
    HELL_PILLAR_MAX_HP,
    HELL_INVITATION_COST,
    enterField,
    leaveField,
    enqueueFieldAction,
    advanceParadiseMirror,
    advanceParadiseCombat,
    getFieldShieldView,
    readBlackMarket,
    commitBlackMarket,
    getUserByPrimaryId,
    useBasicAttackInField,
    useSkillInField,
    getPendingFragmentInfo,
    getPendingFragmentBlockMessage,
    consumeFragment,
    getFieldCombatContext,
    buildHuntResult,
    getActiveDailyDungeonEffect,
    getActiveDailyDungeonEffects,
    tryActivateDailyDungeonEffect,
    applyDailyDungeonEffectToAttack,
    getFieldActionCooldownMs,
    rollDailyDungeonClearReward,
    grantDailyDungeonClearReward,
    DAILY_DUNGEON_KILL_TARGET,
    DAILY_DUNGEON_STAT_DIVISOR,
    isEquipmentBindingEnabled,
    formatSkillDescWithIncrease,
    formatCurrentSkillDesc,
    formatCooltime,
    getWorldBossList,
    findWorldBossByName,
    getWorldBossState,
    getWorldBossRespawnTimestamp,
    getWorldBossDailyState,
    ensureWorldBossRevived,
    confirmWorldBossSkill,
    claimWorldBossRewards,
    ensureWorldBossSkillTimer,
    forceLeaveWorldBoss,
    processBlackCurtainDueAttacks,
    isBlackCurtainHealingBlocked,
    getWorldBossContributionRanking,
    calculateCardSlotEffects,
    isClosedEventProduct, getShopRemainingLimits,
    saveShopPackage,
    purchaseShopItem,
    grantPackReward,
    formatEquipmentUpgradePreview,
    runEquipmentUpgrade,
    getEquipmentSynthesisSelection,
    formatEquipmentSynthesisPreview,
    runEquipmentSynthesis,
    formatDisassemblePreview,
    runDisassemble,
    getCraftRecipeStatus,
    getMaxCraftableCount, getCraftMaterialStatus,
    craftRecipeByName,
    getEquipmentUpgradeRates,
    getEquipmentUpgradeCost,
    getEquipmentMaxLevel,
    getEquipmentStatsAtLevel,
    getEquipmentPlusStatsAtLevel,
    getEquipmentByNumber,
    getAllUserEquipments,
    getEquipmentData,
    getEquipmentRarityLabel,
    EQUIPMENT_STONE_ITEM_ID,
    EQUIPMENT_PROTECT_ITEM_ID,
    EQUIPMENT_ADVANCED_PROTECT_ITEM_ID,
    EQUIPMENT_BLESSED_PROTECT_ITEM_ID,
    getTitleDefs,
    getTitleById,
    getKoreanDateKey,
    getKoreanWeekKey,
    recordQuestEvent,
    buildQuestBoard,
    submitWisdomAnswer,
    claimQuestReward,
    __setQuestDefs,
    getTitleProgress,
    getUnlockedTitles,
    unlockTitle,
    checkAndUnlockTitles,
    getEquippedTitleDef,
    getTitleStatsDef,
    equipTitle,
    getTitleImageUrl,
    formatTitleStatLines,
    TITLE_IMAGE_PATH,
    getEquipmentPassives,
    getEquippedPassiveIds,
    tryHellfireRage,
    drainFieldTickEvents,
    drainFieldActionEffectIds, drainFieldActionEffects,
    getManaResonanceBonus,
    getWeaponAttackElement, getAttackElement, resolveAttackElement,
    getTranscendEquipmentSnapshot,
    getEquipmentAttackOrderPreview,
    grantButagameFieldBonusDrops,
    useTranscendUpgradeKit,
    getElementDamageMultiplier,
    getComboHitCount,
    getDamageAfterReducedDefense,
    getTotalDefenseReductionRate,
    getDamageAfterDestinyDefense,
    applyCriticalDamage,
    getParadiseBorrowedSkillView,
    runFieldEquipmentDotTick,
    applyDamageVariance,
    calculateAttackHitResult,
    calculateMonsterAttackHitResult,
    getCombatStats,
    getSkillValue,
    getMainCardSkills,
    getUltimateSkills,
    isUltimateSkillForUser,
    ensureFieldEquipmentDotTimer,
    berserk,
    cardAwakening,
    getCardAwakeningSpecter,
    resolveAwakeningHp,
    isAwakeningInvincible,
    getAwakeningMaterials,
    getAwakeningCombineSelection,
    runAwakeningCombine,
    getBerserkMaterials,
    getBerserkCombineSelection,
    runBerserkCombine,
    BERSERK_CRYSTAL_NAME,
    BERSERK_FRAGMENT_NAME,
    BERSERK_COMBINE_CRYSTALS,
    BERSERK_FRAGMENT_DROP_CHANCE,
    rollAwakeningGemDrop,
    getSkillCooldownRate,
    prepareTranscendSkillEffects,
    applyTranscendPreAttack,
    executeSelfDestructInField,
    buildPotentialDex,
    ELEMENT_ATK_KEYS,
    ELEMENT_RES_KEYS,
    useItem,
    getWebItemUsePending,
    resolveWebItemUsePending,
    cancelWebItemUsePending,
    reloadAllUsersFromDb,
    flushAllDirtyUsers
};
