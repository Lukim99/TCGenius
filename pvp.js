// PVP — 비동기 대전 모듈.
// 상대는 방어 덱(카드 + AI 규칙)만 스냅샷으로 복제해 공격자 레코드 위에서 순수하게 시뮬레이션한다.
// 상대 레코드는 전투 중에는 절대 건드리지 않고, 종료 시 레이팅/전적만 상대 계정 큐로 반영한다.
const fs = require('fs');
const tcgEquipment = require('./tcg_equipment_effects');
const armorExpansion = require('./armor_expansion');
const transcendEquipment = require('./transcend_equipment');
const gear181 = require('./equipment_181');
const path = require('path');
const rpgenius = require('./rpgenius.js');
const berserk = require('./berserk');
const specterEcho = require('./specter_echo');
const cardAwakening = require('./card_awakening');
const ilionCards = require('./ilion_cards');
const randoCharacters = require('./rando_characters');
const ehyu = require('./ehyu');
const combatShields = require('./combat_shields');
const combatEffects = require('./public/combat-effects.js');

const SKILLS_PATH = path.join(__dirname, 'DB', 'RPGenius', 'Skills.json');

const RATING_START = 1000;
const ELO_K = 32;
const DAILY_BATTLE_MAX = 5;
const DAILY_REFRESH_MAX = 2;
const COUNTDOWN_MS = 3000;
const BATTLE_LIMIT_MS = 120000;
const EVENT_KEEP = 60;
const HISTORY_MAX = 20;
const RULE_MAX = 8;
const LADDER_TTL_MS = 60000;
const SIVALON_BASIC_COOLDOWN_MS = 500;
const ACTION_COOLDOWN_MAX_MS = 3000;   // 행동 쿨 2~3초의 상한 (전투 시작 시 초기 쿨로 사용)
const DEFEND_DURATION_MS = 4000;       // 방어 지속 시간
const DEFEND_COOLDOWN_MS = 10000;      // 방어 재사용 대기
const START_COOLDOWN_CAP_MS = 60000;   // 전투 시작 시 스킬 초기 쿨 상한
const SUMMON_TICK_MS = { '익테봇': 4000, '수나타': 5000 }; // 솔로 타이머 간격과 동일
const MARK_TICK_MS = 2000;
const EQUIPMENT_DOT_TICK_MS = 2000;
const ADVANCE_STEP_LIMIT = 400;
const OPPONENT_KINDS = ['near', 'near', 'near', 'higher', 'random'];
const EXTRA_PLAY_MAX = 2;      // 하루 유료 추가 플레이 횟수
const EXTRA_PLAY_COST = 10;    // 1회당 가넷
// 플레이 보상 (승패 무관, 전투 1회 종료마다 1개): 확률 합 1
const PLAY_REWARD_TABLE = [
    { chance: .40, label: '카드팩 상자', pick: items => items.filter(item => item && item.name == '카드팩 상자') },
    { chance: .40, label: '랜덤 지렁이', pick: items => items.filter(item => item && item.type == '미끼' && String(item.name).includes('지렁이')) },
    { chance: .10, label: '랜덤 쥬얼', pick: items => items.filter(item => item && item.type == '티켓' && String(item.name).includes('쥬얼')) },
    { chance: .10, label: '지니어스의 열쇠', pick: items => items.filter(item => item && item.name == '지니어스의 열쇠') }
];

// ===== 상태 / 초기화 =====

let clock = () => Date.now();

// 테스트에서 시간을 앞으로 감기 위한 주입 훅
function __setNow(fn) {
    clock = typeof fn == 'function' ? fn : () => Date.now();
}

function now() {
    return Number(clock());
}

let injected = { serializeCard: null, getCharacterSprite: null, getItemAssets: null };

function configure(deps) {
    injected = {
        serializeCard: deps && deps.serializeCard || null,
        getCharacterSprite: deps && deps.getCharacterSprite || null,
        getItemAssets: deps && deps.getItemAssets || null
    };
}

function randomInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

function comma(value) {
    return String(Math.round(Number(value || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

let skillsCache = null;

function readSkills() {
    if (!skillsCache) {
        try {
            skillsCache = JSON.parse(fs.readFileSync(SKILLS_PATH, 'utf8'));
        } catch (e) {
            skillsCache = [];
        }
    }
    return skillsCache;
}

function ensurePvpState(user) {
    if (!user.pvp || typeof user.pvp != 'object') user.pvp = {};
    const state = user.pvp;
    if (typeof state.rating != 'number') state.rating = RATING_START;
    if (typeof state.wins != 'number') state.wins = 0;
    if (typeof state.losses != 'number') state.losses = 0;
    if (typeof state.defense == 'undefined') state.defense = null;
    if (typeof state.battle == 'undefined') state.battle = null;
    if (!Array.isArray(state.history)) state.history = [];
    const today = rpgenius.getKoreanDateKey(new Date(now()));
    if (!state.daily || state.daily.date != today) state.daily = { date: today, refreshUsed: 0, extraUsed: 0, opponents: [] };
    if (!Array.isArray(state.daily.opponents)) state.daily.opponents = [];
    if (typeof state.daily.extraUsed != 'number') state.daily.extraUsed = 0;
    return state;
}

function readRating(user) {
    return Number(user && user.pvp && user.pvp.rating != null ? user.pvp.rating : RATING_START);
}

function pushHistory(user, entry) {
    const state = ensurePvpState(user);
    state.history.unshift(entry);
    if (state.history.length > HISTORY_MAX) state.history.length = HISTORY_MAX;
}

// ===== 방어 덱 =====

const DEFAULT_RULES = [
    { cond: 'hpBelow', value: 30, action: 'defend', skill: null },
    { cond: 'skillReady', value: null, action: 'skill', skill: null },
    { cond: 'always', value: null, action: 'attack', skill: null }
];

const RULE_CONDS = ['always', 'hpBelow', 'hpAbove', 'enemyHpBelow', 'enemyHpAbove', 'mpBelow', 'skillReady', 'enemyDefending'];
const RULE_VALUE_CONDS = ['hpBelow', 'hpAbove', 'enemyHpBelow', 'enemyHpAbove', 'mpBelow'];
const RULE_ACTIONS = ['attack', 'skill', 'defend'];

// 프리셋과 동일하게 시그니처로 물리 카드를 하나씩 소거하며 매칭한다 (패션 일치 우선).
function makeCardTaker(user) {
    const pool = rpgenius.getAllUserCardsForPreset(user);
    return sig => {
        if (!sig) return null;
        let index = pool.findIndex(card => rpgenius.cardMatchesPresetSignature(card, sig, true));
        if (index < 0) index = pool.findIndex(card => rpgenius.cardMatchesPresetSignature(card, sig, false));
        if (index < 0) return null;
        return pool.splice(index, 1)[0];
    };
}

function equippedDeck(user) {
    return { mainCard: user.main_card || null, cardSlot: rpgenius.getCharacterSlotCards(user).slice(),
        slotCharacterLinks: user.accountId ? rpgenius.getCharacterSlots(user).map(slot => slot.member?.id || null) : [] };
}

// 저장된 방어 덱을 실제 카드로 해석한다. 메인 카드를 못 찾으면 장착 덱으로 대체하고 valid=false.
function resolveDefenseDeck(user) {
    const defense = user.pvp && user.pvp.defense;
    const rules = defense && Array.isArray(defense.rules) && defense.rules.length > 0 ? defense.rules : DEFAULT_RULES;
    const equipped = equippedDeck(user);
    if (!defense || !defense.mainCard) return { ...equipped, rules, useEquipped: true, valid: true };
    const take = makeCardTaker(user);
    const mainCard = take(defense.mainCard);
    if (!mainCard) return { ...equipped, rules, useEquipped: false, valid: false };
    if (user.accountId) {
        const slots = rpgenius.getCharacterSlots({ ...user, main_card: mainCard }, defense.slotCharacterLinks || user.slotCharacterLinks || []);
        return { mainCard, cardSlot: slots.flatMap(slot => slot.member ? [slot.member.main_card] : []),
            slotCharacterLinks: slots.map(slot => slot.member?.id || null), rules, useEquipped: false, valid: true };
    }
    const maxSlots = Number(user.maxCardSlot || 5);
    const seen = new Set();
    const cardSlot = (Array.isArray(defense.slotCards) ? defense.slotCards : []).map(take).filter(card => {
        if (!card || Number(card.star || 0) < 4 || seen.has(Number(card.id)) || Number(card.id) === Number(mainCard.id) && (card.type || '일반') === (mainCard.type || '일반')) return false;
        seen.add(Number(card.id));
        return true;
    }).slice(0, maxSlots);
    return { mainCard, cardSlot, rules, useEquipped: false, valid: true };
}

function validateRules(user, mainCard, rawRules) {
    if (!Array.isArray(rawRules)) return { error: '규칙 형식이 올바르지 않습니다.' };
    if (rawRules.length > RULE_MAX) return { error: '규칙은 최대 ' + RULE_MAX + '개까지 등록할 수 있습니다.' };
    const skillNames = new Set(rpgenius.getMainCardSkills({ main_card: mainCard }).map(entry => entry.skill.name));
    const rules = [];
    for (const raw of rawRules) {
        const cond = String(raw && raw.cond || '');
        const action = String(raw && raw.action || '');
        if (RULE_CONDS.indexOf(cond) < 0) return { error: '알 수 없는 조건입니다.' };
        if (RULE_ACTIONS.indexOf(action) < 0) return { error: '알 수 없는 행동입니다.' };
        let value = null;
        if (RULE_VALUE_CONDS.indexOf(cond) >= 0) {
            value = Number(raw && raw.value);
            if (!Number.isInteger(value) || value < 1 || value > 99) return { error: '조건 수치는 1~99 사이의 정수여야 합니다.' };
        }
        let skill = null;
        if (action == 'skill' && raw && raw.skill) {
            skill = String(raw.skill);
            if (!skillNames.has(skill)) return { error: '방어 덱 메인 카드의 스킬이 아닙니다.' };
        }
        rules.push({ cond, value, action, skill });
    }
    return { rules };
}

// 방어 덱 저장 검증. 카드 슬롯 규칙은 equipCharacterCardSlot과 동일하게 맞춘다.
function validateDefensePayload(user, payload) {
    const maxSlots = Number(user.maxCardSlot || 5);
    const useEquipped = !!(payload && payload.useEquipped);
    const rawSlots = Array.isArray(payload && payload.slotCards) ? payload.slotCards.filter(Boolean) : [];
    if (useEquipped) {
        const rules = validateRules(user, user.main_card, Array.isArray(payload && payload.rules) ? payload.rules : DEFAULT_RULES);
        if (rules.error) return rules;
        return { defense: { mainCard: null, slotCards: [], rules: rules.rules } };
    }
    if (!payload || !payload.mainCard) return { error: '방어 덱 메인 카드를 선택해주세요.' };
    if (rawSlots.length > maxSlots) return { error: '카드 슬롯은 최대 ' + maxSlots + '개까지 등록할 수 있습니다.' };
    const take = makeCardTaker(user);
    const mainCard = take(payload.mainCard);
    if (!mainCard) return { error: '메인 카드를 보유하고 있지 않습니다.' };
    if (user.accountId) {
        const links = payload.slotCharacterLinks;
        if (rawSlots.length) return { error: '슬롯에는 인벤토리 카드 대신 부캐를 지정해주세요.' };
        if (!Array.isArray(links) || links.length > 5 || links.some(id => id != null && typeof id !== 'string')) return { error: '슬롯에 지정할 부캐는 최대 5명입니다.' };
        const slots = rpgenius.getCharacterSlots({ ...user, main_card: mainCard }, links);
        const invalid = slots.find(slot => slot.error);
        if (invalid) return { error: invalid.error };
        const rules = validateRules(user, mainCard, Array.isArray(payload.rules) ? payload.rules : DEFAULT_RULES);
        if (rules.error) return rules;
        return { defense: { mainCard: rpgenius.cardPresetSignature(mainCard), slotCharacterLinks: slots.map(slot => slot.member?.id || null), rules: rules.rules } };
    }
    const cardKey = card => Number(card.id) + ':' + (card.type || '일반');
    const keys = new Set();
    const slotCards = [];
    for (const sig of rawSlots) {
        const card = take(sig);
        if (!card) return { error: '카드 슬롯에 넣을 카드를 보유하고 있지 않습니다.' };
        if (Number(card.star || 0) < 4) return { error: '카드 슬롯에는 5성 이상 카드만 등록할 수 있습니다.' };
        if (cardKey(card) === cardKey(mainCard)) return { error: '메인과 같은 타입의 동일 캐릭터는 등록할 수 없습니다.' };
        if (keys.has(Number(card.id))) return { error: '슬롯끼리는 타입과 관계없이 동일 캐릭터를 중복 등록할 수 없습니다.' };
        keys.add(Number(card.id));
        slotCards.push(card);
    }
    const rules = validateRules(user, mainCard, Array.isArray(payload.rules) ? payload.rules : DEFAULT_RULES);
    if (rules.error) return rules;
    return {
        defense: {
            mainCard: rpgenius.cardPresetSignature(mainCard),
            slotCards: slotCards.map(rpgenius.cardPresetSignature),
            rules: rules.rules
        }
    };
}

function saveDefense(user, payload) {
    ensurePvpState(user);
    const result = validateDefensePayload(user, payload);
    if (result.error) return { ok: false, message: result.error };
    user.pvp.defense = result.defense;
    return { ok: true, message: '방어 덱을 저장했습니다.', defense: buildDefenseView(user) };
}

// ===== 전투 스냅샷 =====

function buildDisplay(mainCard, user, skillEntries) {
    const serialize = injected.serializeCard;
    const card = serialize ? serialize(mainCard, user) : null;
    const metaByName = {};
    if (card) {
        const classSkills = card.classInfo && Array.isArray(card.classInfo.skills) ? card.classInfo.skills : [];
        [].concat(card.skills || [], classSkills).forEach(meta => {
            if (meta && meta.name && !metaByName[meta.name]) metaByName[meta.name] = meta;
        });
    }
    return {
        cardName: card && card.name || '',
        cardFormatted: card && card.formatted || '',
        cardImageUrl: card && card.imageUrl || null,
        cardIconUrl: card && card.iconUrl || null,
        cardStar: card ? Number(card.star || 0) : 0,
        cardType: card && card.type || '일반',
        cardSkin: card && card.skin || '',
        spriteUrl: injected.getCharacterSprite ? injected.getCharacterSprite(card) : null,
        skillsMeta: skillEntries.map(entry => {
            const meta = metaByName[entry.skill.name] || {};
            return {
                name: entry.skill.name,
                mpCost: Number(meta.mpCost || 0),
                cooltimeText: meta.cooltimeText || '',
                descLines: Array.isArray(meta.descLines) ? meta.descLines : []
            };
        })
    };
}

// 카드만 바꾼 플레인 클론으로 전투 수치를 뽑는다 (DB 기록 없음).
function buildSideSnapshot(user, deck) {
    const clone = Object.assign({}, user, { main_card: deck.mainCard, card_slot: deck.cardSlot,
        slotCharacterLinks: deck.slotCharacterLinks || user.slotCharacterLinks, field: null, mp: undefined, hp: undefined });
    const skills = rpgenius.getMainCardSkills(clone);
    const stats = rpgenius.calculateUserStats(clone);
    return {
        stats,
        slotEffects: rpgenius.calculateCardSlotEffects(clone),
        cardId: deck.mainCard?.id, ultimateNames: rpgenius.getUltimateSkills(clone).map(entry => entry.skill.name),
        skillIndexes: skills.filter(entry => entry.index !== 'berserk').map(entry => Number(entry.index)),
        elementChain: { weapon: rpgenius.getWeaponAttackElement(clone) },
        equipment: rpgenius.getTranscendEquipmentSnapshot(clone, { includeAllActive: true }),
        passiveIds: Array.from(rpgenius.getEquippedPassiveIds(clone)),
        uniqueCutscene: rpgenius.getUniqueAvatarCutscene(clone),
        star: Number(deck.mainCard && deck.mainCard.star || 0),
        display: buildDisplay(deck.mainCard, clone, skills)
    };
}

// PVP 전용 체력 보정: 전투가 한두 방에 끝나지 않도록 최대 HP를 배수 적용
const PVP_HP_SCALE = 5;

function makeSide(user, snapshot, rules) {
    const maxHp = Math.max(1, Math.round(Number(snapshot.stats.hp || 0) * PVP_HP_SCALE));
    const maxMp = Math.max(0, Math.round(Number(snapshot.stats.mp || 0)));
    return {
        name: user.name,
        level: Number(user.level || 1),
        rating: readRating(user),
        userId: user.id != null ? user.id : null,
        snapshot,
        rules: rules || null,
        hp: maxHp,
        maxHp,
        mp: maxMp,
        maxMp,
        shield: null,
        defendUntil: 0,        // 방어 상태 종료 시각 (4초 지속)
        defendCooldownEnd: 0,  // 방어 재사용 가능 시각
        nextActionAt: 0,
        skillCooldowns: {},
        attackCount: 0,
        enteredAt: 0,
        runtime: { buffs: {}, nmmStacks: 0, sivalonCharge: 0, sivalon: null, gunryeok: null, summon: null, mark: null, equipment: {} }
    };
}

function sideSkills(side) {
    const skills = readSkills();
    const learned = (side.snapshot.skillIndexes || []).map(index => skills[index]).filter(Boolean);
    const rage = berserk.definition(side.snapshot.stats?.berserkCard);
    const temporary = gear181.bonusSkills(side.snapshot.stats?.equipment181, side.runtime?.equipment);
    const list = [...temporary.map(entry => entry.skill).filter(skill => !learned.some(other => other.name === skill.name)), ...learned];
    // 광폭 스킬은 세 번째 칸에 둔다.
    if (rage) list.splice(Math.min(2, list.length), 0, rage);
    return list;
}

function findSideSkill(side, skillName) {
    return sideSkills(side).find(skill => skill.name == skillName) || null;
}

// ===== 방어 AI 규칙 =====

function skillMpCost(side, skill, t = now()) {
    const stats = side.snapshot.stats;
    const slotEffects = side.snapshot.slotEffects;
    if (skill === berserk.definition(stats.berserkCard)) return skill.name === '정신붕괴' ? randoCharacters.mentalState(stats, side.runtime, t).value * .60 : 0;
    if (stats.kino) return randoCharacters.mentalCost(stats, skill);
    return Math.max(0, Math.round(Number(skill.mp_cost || 0) * (1 - Math.min(1, Number(slotEffects.mpCostReduction || 0))) * (1 + Number(stats.mpReduce || 0)) * ilionCards.mpMultiplier(stats, side.runtime, skill.name, t)));
}

function skillCooldownMs(side, skill, t = now()) {
    const stats = getLiveEquipmentStats(side, t);
    return Math.max(0, (Number(skill.cooltime || 0) + Number(stats.skillCooldown || 0)) * rpgenius.getSkillCooldownRate(stats, !side.snapshot.ultimateNames?.includes(skill.name)) * randoCharacters.cooldownMultiplier(stats, skill.name));
}

function isDefending(side, t) {
    return Number(side.defendUntil || 0) > t;
}

function defendUsable(side, t) {
    return Number(side.defendCooldownEnd || 0) <= t;
}

function minimumSkillMpCost(side, skill, t) {
    if (side.snapshot.stats.kino) return skillMpCost(side, skill, t);
    if (equipmentStage(side, '불량 배터리')) return 0;
    const state = side.runtime && side.runtime.equipment || {};
    let multiplier = 1;
    if (equipmentStage(side, '썩어버린 물')) multiplier *= 1 + .06 * Math.min(3, Number(state.rottenWaterStacks || 0));
    if (equipmentSetCount(side, '딜레이') >= 4 && t - Number(state.lastSkillAt || side.enteredAt || t) >= 15000) multiplier *= 1.25;
    if (equipmentSetCount(side, '복선 회수') >= 4) {
        const nextOrder = equipmentStage(side, '리턴즈파겜') ? ((Number(state.attackCount || 0) + 1) % 3) + 1 : (Number(state.attackCount || 0) % 3) + 1;
        if (nextOrder == 1) multiplier *= .80;
    }
    return Math.max(0, Math.round(skillMpCost(side, skill, t) * multiplier));
}

function skillUsable(side, skill, t) {
    if (skill === berserk.definition(side.snapshot.stats.berserkCard) && berserk.castError(side.snapshot.stats, side.runtime, side.enteredAt, t, side.runtime.summon?.until > t)) return false;
    if (skill !== berserk.definition(side.snapshot.stats.berserkCard) && Number(side.skillCooldowns[skill.name] || 0) > t) return false;
    const hpCost = ehyu.cost(side.snapshot.stats, skill, side.maxHp);
    if (hpCost != null) {
        if (side.hp <= hpCost) return false;
    } else if (side.snapshot.stats.kino) {
        getLiveEquipmentStats(side, t);
        if (side.runtime.kino.exhausted || side.runtime.kino.value < minimumSkillMpCost(side, skill, t)) return false;
    } else if (side.mp < minimumSkillMpCost(side, skill, t)) return false;
    if (skill.name == '시벌론' && Number(side.runtime.sivalonCharge || 0) < 5) return false;
    return true;
}

// 이름 지정이 없으면 궁극기 쪽(뒤)부터 사용 가능한 스킬을 고른다.
function pickAiSkill(side, skillName, t) {
    const skills = sideSkills(side);
    if (skillName) {
        const skill = skills.find(entry => entry.name == skillName);
        return skill && skillUsable(side, skill, t) ? skill.name : null;
    }
    for (let i = skills.length - 1; i >= 0; i--) {
        if (skillUsable(side, skills[i], t)) return skills[i].name;
    }
    return null;
}

function ruleConditionHolds(rule, actor, enemy, t) {
    const percent = Number(rule.value || 0);
    if (rule.cond == 'always') return true;
    if (rule.cond == 'hpBelow') return actor.hp / Math.max(1, actor.maxHp) * 100 <= percent;
    if (rule.cond == 'hpAbove') return actor.hp / Math.max(1, actor.maxHp) * 100 >= percent;
    if (rule.cond == 'enemyHpBelow') return enemy.hp / Math.max(1, enemy.maxHp) * 100 <= percent;
    if (rule.cond == 'enemyHpAbove') return enemy.hp / Math.max(1, enemy.maxHp) * 100 >= percent;
    if (rule.cond == 'mpBelow') return actor.mp / Math.max(1, actor.maxMp) * 100 <= percent;
    if (rule.cond == 'skillReady') return sideSkills(actor).some(skill => skillUsable(actor, skill, t));
    if (rule.cond == 'enemyDefending') return isDefending(enemy, t);
    return false;
}

function evaluateRules(actor, enemy, t) {
    const rules = Array.isArray(actor.rules) && actor.rules.length > 0 ? actor.rules : DEFAULT_RULES;
    for (const rule of rules) {
        if (!ruleConditionHolds(rule, actor, enemy, t)) continue;
        if (rule.action == 'skill') {
            const skillName = pickAiSkill(actor, rule.skill, t);
            if (!skillName) continue;
            return { action: 'skill', skillName };
        }
        if (rule.action == 'defend' && !defendUsable(actor, t)) continue; // 방어 쿨타임 중이면 다음 규칙으로
        return { action: rule.action, skillName: null };
    }
    return { action: 'attack', skillName: null };
}

// ===== 전투 엔진 =====

function pushEvent(battle, event) {
    const scene = battle[event.actor]?.snapshot?.uniqueCutscene;
    if (event.action === 'skill' && scene?.skillName === event.skillName) event.uniqueCutscene = scene;
    battle.seq += 1;
    battle.events.push(combatEffects.annotateEvent(Object.assign({ seq: battle.seq, damage: 0, criticalCount: 0, hitCount: 0, dodged: false, absorbed: 0 }, event)));
    if (battle.events.length > EVENT_KEEP) battle.events.splice(0, battle.events.length - EVENT_KEEP);
}

function actionCooldownMs(side, isBasic, t) {
    if (isBasic && side.runtime.sivalon && Number(side.runtime.sivalon.until || 0) > t) return SIVALON_BASIC_COOLDOWN_MS;
    return Math.max(500, randomInt(2000, 3000) - ilionCards.actionReduction(side.snapshot.stats, side.runtime, t) - Number(side.snapshot.slotEffects.actionCooldownFlat || 0) * 1000) * berserk.actionRate(side.runtime, t);
}

// 만료 처리는 지연 평가한다. 항상 처리 시각 t를 넘겨 캐치업 순서가 어긋나지 않게 한다.
function expireSide(side, t) {
    const runtime = side.runtime;
    Object.keys(runtime.buffs).forEach(key => {
        const buff = runtime.buffs[key];
        if (buff && buff.until != null && Number(buff.until) <= t) delete runtime.buffs[key];
    });
    if (runtime.sivalon && Number(runtime.sivalon.until || 0) <= t) runtime.sivalon = null;
    if (runtime.gunryeok && Number(runtime.gunryeok.until || 0) <= t) clearGunryeok(side);
    // 소환수/표식은 만료 시각과 같은 시점의 마지막 틱까지 살려둔다 (틱 처리 직전 만료로 사라지지 않도록)
    if (runtime.summon && Number(runtime.summon.until || 0) < t) runtime.summon = null;
    if (runtime.mark && Number(runtime.mark.until || 0) < t) runtime.mark = null;
    refreshShield(side, t);
}

function expireStates(battle, t) {
    expireSide(battle.me, t);
    expireSide(battle.opp, t);
}

function clearGunryeok(side) {
    const state = side.runtime.gunryeok;
    if (!state) return;
    side.maxHp = Number(state.maxHpBefore || side.maxHp);
    side.hp = Math.min(side.hp, side.maxHp);
    side.runtime.gunryeok = null;
}

function receivedDamageReduction(side, attacker) {
    const buff = side.runtime.buffs.receivedDamageReduction;
    const gunryeok = side.runtime.gunryeok;
    const stats = side.snapshot.stats || {};
    const hpRatio = side.hp / Math.max(1, side.maxHp);
    const targetHpRatio = attacker ? attacker.hp / Math.max(1, attacker.maxHp) : 1;
    const bloodFlow = hpRatio <= .50 ? Number(stats.bloodFlowReduction || 0) * (hpRatio <= .30 ? 2 : 1) : 0;
    const ultimatumArmor = targetHpRatio <= .50 && equipmentStage(side, '최후통첩 아머')
        ? equipmentStep(side, '최후통첩 아머', .10, .04)
        : 0;
    return Number(buff && buff.value || 0) + Number(gunryeok && gunryeok.dmgReduce || 0) + bloodFlow + ultimatumArmor;
}

function receivedDamageMul(side) {
    const buff = side.runtime.buffs.receivedDamageMul;
    return buff ? Math.max(0, Number(buff.value || 1)) : 1;
}

function equipmentRuntime(side) {
    if (!side.runtime.equipment || typeof side.runtime.equipment != 'object') side.runtime.equipment = {};
    return side.runtime.equipment;
}

function equipmentStage(side, name) {
    const entries = side.snapshot.equipment && Array.isArray(side.snapshot.equipment.entries) ? side.snapshot.equipment.entries : [];
    const found = entries.find(entry => entry && entry.name == name);
    return found ? Math.max(1, Number(found.stage || 1)) : 0;
}

function hasEquipmentPassive(side, passiveId) {
    return Array.isArray(side.snapshot.passiveIds) && side.snapshot.passiveIds.includes(Number(passiveId));
}

function isUltimateSkill(side, skill) {
    const skills = sideSkills(side);
    return !!(skill && skills.length > 0 && skills[skills.length - 1].name == skill.name);
}

function equipmentSetCount(side, setName) {
    return Number(side.snapshot.equipment && side.snapshot.equipment.setCounts && side.snapshot.equipment.setCounts[setName] || 0);
}

function equipmentStep(side, name, base, perStage) {
    return Number(base || 0) + Number(perStage || 0) * Math.max(0, equipmentStage(side, name) - 1);
}

function equipmentCooldownMs(side, seconds) {
    return Math.max(0, Number(seconds || 0) - Number(side.snapshot.stats.equipmentEffectCooldownFlat || 0)) * 1000;
}

function equipmentDurationMs(side, seconds) {
    return (Number(seconds || 0) + Number(side.snapshot.stats.equipmentEffectDurationFlat || 0)) * 1000;
}

function markTriggeredEffect(extra, kind, name) {
    if (!extra || !name) return;
    if (!Array.isArray(extra.triggeredEffectIds)) extra.triggeredEffectIds = [];
    const effectId = combatEffects.id(kind, name);
    if (!extra.triggeredEffectIds.includes(effectId)) extra.triggeredEffectIds.push(effectId);
}

// 필드는 매 행동/틱마다 calculateUserStats를 다시 호출해 이미 활성 중인 장비 버프를 스탯에 합산한다.
// PVP는 스냅샷을 유지하므로 같은 동적 스탯만 현재 시각 기준으로 복원한다.
const attackStats = require('./attack_stats');

function getLiveEquipmentStats(side, t) {
    const stats = attackStats.applyAllElements({ ...side.snapshot.stats });
    require('./reggiero').applyBlackWhite(stats, side.enteredAt, t);
    if (stats.cocktailEquipped) require('./cocktail').applyStats(stats, stats.cocktailUntil, t);
    const state = side.runtime && side.runtime.equipment || {};
    const active = key => state[key] && Number(state[key].until || 0) > t ? state[key] : null;
    const manaAttack = active('manaBurnAttackBuff');
    const manaElement = active('manaBurnElementBuff');
    const manaCrit = active('manaBurnCritBuff');
    const manaExtra = active('manaBurnExtraBuff');
    const coin = active('coinBuff');
    const encore = active('encoreBuff');
    const bloodHat = active('bloodHatBuff');
    const liberation = active('liberationBuff');
    const dynamicAtkPlus = Number(manaAttack && manaAttack.value || 0)
        + Number(encore && encore.attack || 0)
        + Number(bloodHat && bloodHat.value || 0) + armorExpansion.attackBonus(state, t);
    if (dynamicAtkPlus != 0) {
        attackStats.addPercent(stats, dynamicAtkPlus);
    }
    if (manaElement) attackStats.applyAllElements(stats, Number(manaElement.value || 0));
    if (manaCrit) stats.crit = Number(stats.crit || 0) + Number(manaCrit.value || 0);
    if (manaExtra) stats.extraDamage = Number(stats.extraDamage || 0) + Number(manaExtra.value || 0);
    if (coin && coin.type == 'water') stats.waterAtk = Number(stats.waterAtk || 0) + Number(coin.value || 0);
    if (coin && coin.type == 'crit') stats.crit = Number(stats.crit || 0) + Number(coin.value || 0);
    if (encore) stats.critMul = Number(stats.critMul || 0) + Number(encore.critMul || 0);
    if (liberation && (liberation.choices || []).includes('element')) attackStats.applyAllElements(stats, Number(liberation.elementValue || 0));
    if (liberation && (liberation.choices || []).includes('resist')) attackStats.applyAllElements(stats, 0, Number(liberation.resistValue || 0));
    ilionCards.applyStats(stats, side.runtime, side.snapshot.slotEffects, t);
    randoCharacters.tickMental(stats, side.runtime, side.snapshot.slotEffects, t);
    if (stats.equipment181) {
        stats.block181Recovery = state.ignoreHealingUntil > t;
        refreshShield(side, t);
        gear181.shieldCycle(stats, equipmentRuntime(side), side, side.enteredAt, t, side.maxHp);
    }
    const shield = refreshShield(side, t);
    gear181.liveStats(stats, state, shield?.amount, t);
    berserk.liveStats(stats, side.runtime, t);
    randoCharacters.applyStats(stats, side.runtime, side.snapshot.slotEffects, shield && shield.amount || 0, t, side.enteredAt);
    ehyu.applySword(stats, side.runtime, t);
    require('./slot_runtime').applyMissingHp(stats, side.snapshot.slotEffects, side.hp, side.maxHp);
    return transcendEquipment.capPrisonKeyCritical(armorExpansion.applyConditionalStats(stats));
}

function activatePvpTcg(actor, target, extra, t) {
    const state = equipmentRuntime(actor);
    const equipment = actor.snapshot.equipment || {};
    if (!state.tcgSources?.length || Number(equipment.setCounts?.['TCG의 유산'] || 0) < 4) { delete state.tcgSources; return []; }
    const stats = getLiveEquipmentStats(actor, t);
    return tcgEquipment.activate(tcgEquipment.context({
        mode: 'pvp', state, runtime: actor.runtime, actor, stats, now: t, extra,
        cardId: actor.snapshot.cardId, isUltimate: key => actor.snapshot.ultimateNames?.includes(key),
        entries: equipment.entries, setCount: equipment.setCounts?.['TCG의 유산'] || 0,
        maxHp: actor.maxHp, maxMp: actor.maxMp, cooldowns: actor.skillCooldowns,
        heal: amount => { if (actor.hp > 0 && t >= Number(state.ignoreHealingUntil || 0)) actor.hp = Math.min(actor.maxHp, actor.hp + amount); },
        shield: (amount, until, name) => setShield(actor, amount * (1 + Number(stats.shieldEfficiency || 0)), until - t, t, 'equipment:' + name),
        gold: () => {}, // PvP never awards combat gold.
        element: element => rpgenius.getElementDamageMultiplier(element, stats, target ? getLiveEquipmentStats(target, t) : {}),
        startTimer: () => {}, ally: () => {},
        defense: (value, milliseconds) => { state.kingmakerDefenseDebuff = { value, until: t + milliseconds }; extra.defReductionBonus = Number(extra.defReductionBonus || 0) + value; },
        culprit: (takenFinalDamage, defReduction, milliseconds) => { state.culprit = { takenFinalDamage, defReduction, until: t + milliseconds }; },
        prisonKey: until => { actor.runtime.buffs.receivedDamageMul = { value: 1.5, until: Math.max(until, Number(actor.runtime.buffs.receivedDamageMul?.until || 0)) }; extra.critChanceBonus = Number(extra.critChanceBonus || 0) + .10; extra.damageBonusMul = Number(extra.damageBonusMul || 0) + .30; }
    }));
}

function prepareEquipmentAttack(actor, target, extra, t) {
    if (extra.summonAttack || extra.dotAttack || extra.disableEquipmentBonusDamage) return;
    const state = equipmentRuntime(actor);
    const markEquipment = name => { markTriggeredEffect(extra, 'equipment', name); tcgEquipment.recordInstant(state, name); };
    const tcgBefore = tcgEquipment.capture(state);
    tcgEquipment.consumeAttack(state, extra);
    extra.onEquipmentProc = name => tcgEquipment.record(state, name);
    const stats = extra.combatStats || getLiveEquipmentStats(actor, t);
    const skill = extra.skill || null;
    const actionType = extra.isSkill ? 'skill' : 'basic';
    if (stats.equipment181) {
        gear181.prepareAttack(stats, state, actor, actor.skillCooldowns, actor.snapshot.cardId, extra, t);
        if (extra.moonCombo) extra.attackUnitCount = 3;
    }
    const weapon = actor.snapshot.elementChain?.weapon;
    const attackElement = extra.auroraElements?.[0] || extra.attackElement || rpgenius.resolveAttackElement(weapon, skill?.element, stats,
        weapon === '모든' ? getLiveEquipmentStats(target, t) : null);
    extra.attackElement = attackElement;
    const targetHpRatio = target.hp / Math.max(1, target.maxHp);
    const hpRatio = actor.hp / Math.max(1, actor.maxHp);
    const mpRatio = actor.mp / Math.max(1, actor.maxMp);
    const active = key => !!(state[key] && Number(state[key].until || 0) > t);
    const add = (key, value) => { extra[key] = Number(extra[key] || 0) + Number(value || 0); };
    const includedAtStart = {
        manaBurnAttackBuff: active('manaBurnAttackBuff'),
        manaBurnElementBuff: active('manaBurnElementBuff'),
        manaBurnCritBuff: active('manaBurnCritBuff'),
        manaBurnExtraBuff: active('manaBurnExtraBuff'),
        coinBuff: active('coinBuff'),
        encoreBuff: active('encoreBuff'),
        bloodHatBuff: active('bloodHatBuff'),
        liberationBuff: active('liberationBuff')
    };
    [
        ['manaBurnAttackBuff', '마나번 햇'], ['manaBurnElementBuff', equipmentStage(actor, '현자의 마나번 로브') ? '현자의 마나번 로브' : '마나번 로브'],
        ['manaBurnCritBuff', '마나번 트라우저'], ['manaBurnExtraBuff', '마나번 슈즈'],
        ['coinBuff', '일레이나 전용 동전'], ['encoreBuff', '앵콜'], ['bloodHatBuff', '핏빛 모자'], ['liberationBuff', '해방의 열쇠']
    ].forEach(([key, name]) => { if (includedAtStart[key]) markEquipment(name); });

    if (active('culprit')) { add('finalDamageBonus', state.culprit.takenFinalDamage); add('defReductionBonus', state.culprit.defReduction); markEquipment('피의 서약'); }
    if (active('fortuneExtraDamage')) { add('extraDamageBonus', state.fortuneExtraDamage.value); markEquipment('행운의 복주머니'); }
    if (active('ultimatumHatBuff')) { add('attackPercentBonus', Number(state.ultimatumHatBuff.value || 0) * (1 + Number(stats.attackBuffEfficiency || 0))); markEquipment('최후통첩 모자'); }
    if (active('deepWaterAttackBuff') && attackElement == '수') { add('finalDamageBonus', state.deepWaterAttackBuff.value); markEquipment('심해의 모자'); }
    if (active('darkAttackBuff') && attackElement == '암') { add('finalDamageBonus', state.darkAttackBuff.value); markEquipment('심연의 신발'); }
    if (active('blackEchoShoesBuff') && attackElement == '암') { add('extraDamageBonus', state.blackEchoShoesBuff.value); markEquipment('검은 잔향 신발'); }
    const attackBuffEfficiency = 1 + Number(stats.attackBuffEfficiency || 0);
    if (actor.runtime.summon && Number(actor.runtime.summon.until || 0) > t && Number(actor.runtime.summon.buff || 0) != 0) { add('attackPercentBonus', Number(actor.runtime.summon.buff) * attackBuffEfficiency); markTriggeredEffect(extra, 'summon', '수나타 강화'); }
    if (actor.runtime.gunryeok && Number(actor.runtime.gunryeok.until || 0) > t && Number(actor.runtime.gunryeok.atkBuff || 0) != 0) { add('attackPercentBonus', Number(actor.runtime.gunryeok.atkBuff) * attackBuffEfficiency); markTriggeredEffect(extra, 'skill', '건력'); }
    if (hasEquipmentPassive(actor, 4) && mpRatio >= .75) { add('finalDamageBonus', .05); markEquipment('마력 감응'); }
    if (Number(state.beomStacksUntil || 0) > t && Number(state.beomStacks || 0) > 0 && attackElement == '명') { add('finalDamageBonus', Math.min(7, Number(state.beomStacks)) * .02); markEquipment('범부의 대나무'); }
    if (state.trueBeom) {
        add('attackPercentBonus', equipmentStep(actor, '범부의 대나무', .30, .10) * (1 + Number(stats.attackBuffEfficiency || 0)));
        if (actionType == 'skill') add('extraDamageBonus', equipmentStep(actor, '범부의 대나무', .30, .10));
        markEquipment('범부의 대나무');
    }

    if (actionType == 'skill' && isUltimateSkill(actor, skill)) add('damageBonusMul', Number(stats.ultimateDamage || 0));
    if (actionType == 'skill' && skill && skill.name == '끝판왕' && equipmentStage(actor, 'Lv1 초보')) {
        add('damageBonusMul', equipmentStep(actor, 'Lv1 초보', 1.30, .40));
        if (hpRatio <= .30) add('finalDamageBonus', equipmentStep(actor, 'Lv1 초보', .40, .15));
        markEquipment('Lv1 초보');
    }
    if (actionType == 'skill' && skill && skill.name == '청정수 투척' && equipmentStage(actor, '정수 필터망')) {
        add('pntBonus', equipmentStep(actor, '정수 필터망', 25, 10));
        state.cleanWaterBuff = { value: equipmentStep(actor, '정수 필터망', .15, .05), until: t + equipmentDurationMs(actor, 15) };
        markEquipment('정수 필터망');
    }
    if (active('cleanWaterBuff') && attackElement == '수') { add('extraDamageBonus', state.cleanWaterBuff.value); markEquipment('정수 필터망'); }
    if (actionType == 'skill' && skill && skill.name == '댄져' && equipmentStage(actor, '썩어버린 물')) {
        if (Math.min(3, Number(state.rottenWaterStacks || 0)) >= 3) add('extraDamageBonus', .20);
        state.rottenWaterStacks = 0;
        markEquipment('썩어버린 물');
    }
    if (actionType == 'skill' && skill && skill.name == '비리' && equipmentStage(actor, '치명적인 매력')) {
        add('critChanceBonus', -Math.max(0, Number(stats.crit || 0)));
        add('critMulBonus', Math.max(0, Number(stats.crit || 0)) * equipmentStep(actor, '치명적인 매력', .70, .15));
        markEquipment('치명적인 매력');
    }
    if (actionType == 'skill' && skill && skill.name == '비리' && equipmentStage(actor, '비리의 맛')) {
        state.bribeNextBasic = { damage: equipmentStep(actor, '비리의 맛', .40, .12), darkBonus: equipmentStep(actor, '비리의 맛', .65, .15) };
        markEquipment('비리의 맛');
    }
    if (actionType == 'basic' && state.bribeNextBasic) {
        extra.rawDamageMultiplier = 1 + Number(state.bribeNextBasic.damage || 0);
        extra.bribeDarkBonus = Number(state.bribeNextBasic.darkBonus || 0);
        state.bribeNextBasic = null;
        markEquipment('비리의 맛');
    }
    if (actionType == 'skill' && active('burn')) {
        const mythicBurnShoes = equipmentStage(actor, '종말을 걷는 장송곡');
        const emberShoes = equipmentStage(actor, '잿불 신발');
        const readyKey = mythicBurnShoes ? 'mythicBurnShoesReadyAt' : 'emberShoesReadyAt';
        const cooldown = mythicBurnShoes ? 8 : 10;
        if ((mythicBurnShoes || emberShoes) && t >= Number(state[readyKey] || 0)) {
            const nextTickAt = Math.max(t, Number(state.burn.nextTickAt || t));
            const remainingTicks = Math.max(0, Math.floor((Number(state.burn.until || 0) - nextTickAt) / EQUIPMENT_DOT_TICK_MS) + 1);
            const detonationRate = mythicBurnShoes ? 1 : equipmentStep(actor, '잿불 신발', .60, .10);
            extra.oneTimeFinalDamage = Number(extra.oneTimeFinalDamage || 0) + Math.round(Number(state.burn.tickDamage || 0) * remainingTicks * detonationRate);
            extra.oneTimeFinalDamageLabel = mythicBurnShoes ? '종말 화상 폭발' : '화상 폭발';
            markTriggeredEffect(extra, 'equipment', mythicBurnShoes ? '종말을 걷는 장송곡' : '잿불 신발');
            state.burn = null;
            state[readyKey] = t + equipmentCooldownMs(actor, cooldown);
            if (mythicBurnShoes) {
                state.hellfire = { tickDamage: Math.max(1, Math.round(Number(stats.atk || 0) * .50 * (1 + Number(stats.dotDamage || 0)))), nextTickAt: t + EQUIPMENT_DOT_TICK_MS, until: t + 6000 };
                markTriggeredEffect(extra, 'combat', '겁화 부여');
            }
        }
    }
    if (equipmentStage(actor, '진사이') && hpRatio <= .20) { add('finalDamageBonus', equipmentStep(actor, '진사이', .30, .05)); markEquipment('진사이'); }
    if (hpRatio <= .50) {
        add('extraDamageBonus', Number(stats.bloodyShoesExtraDamage || 0) + Number(stats.vladimirExtraDamage || 0));
        if (Number(stats.bloodyShoesExtraDamage || 0) > 0) markEquipment('블러디 슈즈');
        if (Number(stats.vladimirExtraDamage || 0) > 0) markEquipment('블라디미르');
    }
    if (actionType == 'skill' && hpRatio <= .80 && Number(stats.blackEchoSkillDamage || 0) > 0) {
        const currentSkillMul = Math.max(.01, 1 + Number(stats.afterSkill || 0));
        extra.rawDamageMultiplier = Number(extra.rawDamageMultiplier || 1) * ((currentSkillMul + Number(stats.blackEchoSkillDamage)) / currentSkillMul);
        markEquipment('검은 잔향 하의');
    }
    if (actor.shield && Number(actor.shield.amount || 0) > 0 && equipmentStage(actor, '강릉함씨 32대손')) { add('attackPercentBonus', equipmentStep(actor, '강릉함씨 32대손', .18, .05)); markEquipment('강릉함씨 32대손'); }
    if (equipmentSetCount(actor, '최후 통첩') >= 4) {
        if (targetHpRatio >= .70) add('finalDamageBonus', .10);
        if (targetHpRatio <= .30) add('finalDamageBonus', .18);
        if (targetHpRatio >= .70 || targetHpRatio <= .30) markTriggeredEffect(extra, 'set', '최후 통첩');
    }
    if (targetHpRatio <= .60 && equipmentStage(actor, '정복자의 최후통첩')) { add('finalDamageBonus', .20); markEquipment('정복자의 최후통첩'); }
    if (targetHpRatio <= .30 && equipmentStage(actor, '최후통첩 트라우저')) { add('pntBonus', equipmentStep(actor, '최후통첩 트라우저', 150, 40)); markEquipment('최후통첩 트라우저'); }
    if (targetHpRatio <= .30 && equipmentStage(actor, '최후통첩 슈즈')) { add('extraDamageBonus', equipmentStep(actor, '최후통첩 슈즈', .20, .05)); markEquipment('최후통첩 슈즈'); }
    if (targetHpRatio <= .50 && equipmentStage(actor, '최후통첩 모자') && t >= Number(state.ultimatumHatReadyAt || 0)) {
        state.ultimatumHatBuff = { value: equipmentStep(actor, '최후통첩 모자', .15, .04), until: t + equipmentDurationMs(actor, 8) };
        state.ultimatumHatReadyAt = t + equipmentCooldownMs(actor, 12);
        add('attackPercentBonus', Number(state.ultimatumHatBuff.value || 0) * (1 + Number(stats.attackBuffEfficiency || 0)));
        markEquipment('최후통첩 모자');
    }
    if (equipmentStage(actor, '과소평가')) {
        const elapsed = t - Number(actor.enteredAt || t);
        add('damageBonusMul', elapsed < 10000 ? -.15 : equipmentStep(actor, '과소평가', .25, .08));
        if (elapsed >= 10000) add('critMulBonus', equipmentStep(actor, '과소평가', .20, .06));
        markEquipment('과소평가');
    }
    if (equipmentStage(actor, '마나 증폭 장치')) {
        if (mpRatio > .20) add('attackPercentBonus', Number(stats.manaAmplifierFinalAtk || equipmentStep(actor, '마나 증폭 장치', .10, .06)));
        if (mpRatio >= .50) add('extraDamageBonus', equipmentStep(actor, '마나 증폭 장치', .08, .04));
        if (mpRatio > .20) markEquipment('마나 증폭 장치');
    }
    if (equipmentStage(actor, '포상 정산 반지')) {
        const diff = Math.abs(hpRatio - mpRatio);
        if (diff >= .30) add('attackPercentBonus', equipmentStep(actor, '포상 정산 반지', .12, .04));
        if (diff >= .50) add('finalDamageBonus', equipmentStep(actor, '포상 정산 반지', .16, .04));
        if (diff >= .30) markEquipment('포상 정산 반지');
        if (!state.settlementRecoveryAt) state.settlementRecoveryAt = Number(actor.enteredAt || t) + 4000;
        if (t >= Number(state.settlementRecoveryAt || 0)) {
            const ticks = Math.floor((t - Number(state.settlementRecoveryAt)) / 4000) + 1;
            if (hpRatio < mpRatio) actor.hp = Math.min(actor.maxHp, actor.hp + Math.max(1, Math.round(actor.maxHp * .01 * ticks * (1 + Number(stats.recoveryEfficiency || 0)))));
            else if (mpRatio < hpRatio) actor.mp = Math.min(actor.maxMp, actor.mp + Math.max(1, Math.round(actor.maxMp * .01 * ticks)));
            if (hpRatio !== mpRatio) tcgEquipment.record(state, '포상 정산 반지');
            state.settlementRecoveryAt += ticks * 4000;
            markEquipment('포상 정산 반지');
        }
    }
    if (equipmentStage(actor, '심연의 신발') && hpRatio <= .50 && active('abyssBuff')) { add('damageBonusMul', .08); markEquipment('심연의 신발'); }
    if (actionType == 'basic' && Number(state.deepNextBasic || 0) > 0) { extra.deepWaterBonus = Number(state.deepNextBasic); state.deepNextBasic = 0; markEquipment('심해의 모자'); }
    if (actionType == 'basic' && equipmentStage(actor, '쿨다운 목걸이')) {
        const skills = sideSkills(actor);
        if (skills.length > 0 && skills.every(entry => Number(actor.skillCooldowns[entry.name] || 0) > t)) {
            add('attackPercentBonus', equipmentStep(actor, '쿨다운 목걸이', .12, .03));
            extra.rawDamageMultiplier = Number(extra.rawDamageMultiplier || 1) * (1 + equipmentStep(actor, '쿨다운 목걸이', .35, .10));
            actor.hp = Math.min(actor.maxHp, actor.hp + Math.max(1, Math.round(actor.maxHp * .001 * Math.max(1, Number(extra.attackUnitCount || 1)) * (1 + Number(stats.recoveryEfficiency || 0)))));
            markEquipment('쿨다운 목걸이');
            markTriggeredEffect(extra, 'combat', 'HP 회복');
        }
    }
    const manaBurn = [
        ['마나번 햇', 'manaBurnAttackBuff', .02, 'attackPercentBonus', equipmentStep(actor, '마나번 햇', .15, .03) * (1 + Number(stats.attackBuffEfficiency || 0))],
        ['마나번 로브', 'manaBurnElementBuff', .02, 'allElementAtk', equipmentStep(actor, '마나번 로브', 60, 10)],
        ['마나번 트라우저', 'manaBurnCritBuff', .02, 'critChanceBonus', equipmentStep(actor, '마나번 트라우저', .10, .02)],
        ['마나번 슈즈', 'manaBurnExtraBuff', .02, 'extraDamageBonus', equipmentStep(actor, '마나번 슈즈', .10, .03)],
        ['현자의 마나번 로브', 'manaBurnElementBuff', .01, 'allElementAtk', 100]
    ];
    for (const [name, buffKey, costRate, modifierKey, value] of manaBurn) {
        if (!equipmentStage(actor, name)) continue;
        const readyKey = buffKey + 'ReadyAt';
        if (t >= Number(state[readyKey] || 0)) {
            const cost = Math.max(1, Math.round(Number(actor.maxMp || 0) * costRate));
            if (actor.mp >= cost) {
                actor.mp -= cost;
                state[buffKey] = { value, until: t + equipmentDurationMs(actor, 60) };
                state[readyKey] = t + equipmentCooldownMs(actor, 60);
                markEquipment(name);
                markTriggeredEffect(extra, 'set', '마나번');
                markTriggeredEffect(extra, 'combat', 'MP 소모');
            }
        }
        const buff = state[buffKey];
        if (!includedAtStart[buffKey] && buff && Number(buff.until || 0) > t) {
            if (modifierKey == 'allElementAtk') extra.equipmentAllElementAtk = Number(extra.equipmentAllElementAtk || 0) + Number(buff.value || 0);
            else extra[modifierKey] = Number(extra[modifierKey] || 0) + Number(buff.value || 0);
            markEquipment(name);
        }
    }
    const attackUnitCount = Math.max(1, Number(extra.attackUnitCount || 1));
    if (attackUnitCount > 1) {
        if (equipmentStage(actor, '유랄 목걸이')) markEquipment('유랄 목걸이');
        if (equipmentStage(actor, '유랄 장갑')) markEquipment('유랄 장갑');
        if (equipmentStage(actor, '유생의 개지랄')) markEquipment('유생의 개지랄');
        if (equipmentSetCount(actor, '유랄') >= 2) markTriggeredEffect(extra, 'set', '유랄');
    }
    const perAttackUnitExtras = Array.from({ length: attackUnitCount }, () => ({}));
    const addUnit = (unit, key, value) => { perAttackUnitExtras[unit][key] = Number(perAttackUnitExtras[unit][key] || 0) + Number(value || 0); };
    let rainbowTriggeredUnit = -1;
    for (let unit = 0; unit < attackUnitCount; unit++) {
        if (Number(state.flowingBloodNext || 0) > 0) { addUnit(unit, 'finalDamageBonus', state.flowingBloodNext); state.flowingBloodNext = 0; markEquipment('흐르는 피'); }
        if (equipmentStage(actor, '핏빛 모자') && t >= Number(state.bloodHatReadyAt || 0)) {
            const cost = Math.max(1, Math.floor(actor.hp * .03));
            actor.hp = Math.max(1, actor.hp - cost);
            state.bloodHatBuff = { value: equipmentStep(actor, '핏빛 모자', .24, .05) * (1 + Number(stats.attackBuffEfficiency || 0)), until: t + equipmentDurationMs(actor, 15) };
            state.bloodHatReadyAt = t + equipmentCooldownMs(actor, 15);
            if (equipmentStage(actor, '흐르는 피')) { state.flowingBloodNext = equipmentStep(actor, '흐르는 피', .12, .04); tcgEquipment.record(state, '흐르는 피'); }
            markEquipment('핏빛 모자');
            markTriggeredEffect(extra, 'combat', '자해');
            if (equipmentStage(actor, '흐르는 피')) markEquipment('흐르는 피');
        }
        if (!includedAtStart.bloodHatBuff && active('bloodHatBuff')) addUnit(unit, 'attackPercentBonus', state.bloodHatBuff.value);
        if (equipmentStage(actor, '일레이나 전용 동전') && t >= Number(state.coinReadyAt || 0)) {
            state.coinBuff = Math.random() < .5
                ? { type: 'water', value: equipmentStep(actor, '일레이나 전용 동전', 250, 50), until: t + equipmentDurationMs(actor, 300) }
                : { type: 'crit', value: equipmentStep(actor, '일레이나 전용 동전', .20, .05), until: t + equipmentDurationMs(actor, 300) };
            state.coinReadyAt = t + equipmentCooldownMs(actor, 300);
            markEquipment('일레이나 전용 동전');
        }
        if (!includedAtStart.coinBuff && state.coinBuff && Number(state.coinBuff.until || 0) > t) {
            if (state.coinBuff.type == 'water') addUnit(unit, 'waterAtk', state.coinBuff.value);
            else addUnit(unit, 'critChanceBonus', state.coinBuff.value);
        }
        if (equipmentStage(actor, '메가카운트 추첨기')) {
            // 골드 결과는 전투 경제에 반영하지 않되, 원본 4종 추첨 확률은 유지한다.
            const pool = ['extra', 'final', 'mp', 'gold'];
            const picked = [];
            const count = 1;
            while (picked.length < count) {
                const choice = pool[randomInt(0, pool.length - 1)];
                if (!picked.includes(choice)) picked.push(choice);
            }
            picked.forEach(choice => {
                if (choice == 'extra') addUnit(unit, 'extraDamageBonus', equipmentStep(actor, '메가카운트 추첨기', .25, .07));
                if (choice == 'final') addUnit(unit, 'finalDamageBonus', equipmentStep(actor, '메가카운트 추첨기', .25, .07));
                if (choice == 'mp') actor.mp = Math.min(actor.maxMp, actor.mp + Math.max(1, Math.round(actor.maxMp * equipmentStep(actor, '메가카운트 추첨기', .005, .005))));
                if (choice == 'gold' && equipmentStage(actor, '행운의 복주머니')) state.fortuneExtraDamage = { value: equipmentStep(actor, '행운의 복주머니', .15, .07), until: t + equipmentDurationMs(actor, 10) };
            });
            markEquipment('메가카운트 추첨기');
        }
        if (equipmentStage(actor, '해방의 열쇠') && t >= Number(state.liberationReadyAt || 0)) {
            const pool = ['element', 'attack', 'resist'];
            const choices = [];
            const count = 1;
            while (choices.length < count) { const choice = pool[randomInt(0, pool.length - 1)]; if (!choices.includes(choice)) choices.push(choice); }
            state.liberationBuff = { choices, elementValue: equipmentStep(actor, '해방의 열쇠', 70, 20), resistValue: equipmentStep(actor, '해방의 열쇠', 80, 20), until: t + equipmentDurationMs(actor, 10) };
            state.liberationReadyAt = t + equipmentCooldownMs(actor, 15);
            markEquipment('해방의 열쇠');
        }
        if (state.liberationBuff && Number(state.liberationBuff.until || 0) > t) {
            const choices = state.liberationBuff.choices || [];
            if (choices.includes('attack')) addUnit(unit, 'attackPercentBonus', equipmentStep(actor, '해방의 열쇠', .15, .05) * (1 + Number(stats.attackBuffEfficiency || 0)));
            if (!includedAtStart.liberationBuff && choices.includes('element')) addUnit(unit, 'allElementAtk', state.liberationBuff.elementValue);
        }
        if (equipmentStage(actor, '킹메이커 팔찌')) {
            state.kingmakerDefenseDebuff = { value: equipmentStep(actor, '킹메이커 팔찌', .10, .02), until: t + equipmentDurationMs(actor, 5) };
            markEquipment('킹메이커 팔찌');
            markTriggeredEffect(extra, 'combat', '방어력 감소');
        }
        if (active('kingmakerDefenseDebuff')) addUnit(unit, 'defReductionBonus', state.kingmakerDefenseDebuff.value);
        const unitElementBonus = Number(perAttackUnitExtras[unit].allElementAtk || 0) * 4 + Number(perAttackUnitExtras[unit].waterAtk || 0);
        const totalElement = ['fireAtk', 'waterAtk', 'lightAtk', 'darkAtk'].reduce((sum, key) => sum + Number(stats[key] || 0) + Number(stats.allElementAtk || 0), 0)
            + Number(extra.equipmentAllElementAtk || 0) * 4 + Number(extra.equipmentWaterAtk || 0) + unitElementBonus;
        if (equipmentStage(actor, '레인보우 프리즘') && totalElement >= 1000) {
            addUnit(unit, 'finalDamageBonus', equipmentStep(actor, '레인보우 프리즘', .12, .04));
            if (rainbowTriggeredUnit < 0 && t >= Number(state.rainbowReadyAt || 0)) {
                addUnit(unit, 'rainbowAttackRatio', equipmentStep(actor, '레인보우 프리즘', 1.4, .4));
                rainbowTriggeredUnit = unit;
                markEquipment('레인보우 프리즘');
                markTriggeredEffect(extra, 'combat', '프리즘 추가 공격');
            }
        }
        state.attackCount = Number(state.attackCount || 0) + 1;
        if (equipmentStage(actor, '예고편')) { addUnit(unit, 'finalDamageBonus', -.04 + Number(state.previewNextFinal || 0)); state.previewNextFinal = equipmentStep(actor, '예고편', .06, .02); markEquipment('예고편'); }
        if (equipmentStage(actor, '예고의 예고') && state.attackCount % 2 == 0) { addUnit(unit, 'extraDamageBonus', equipmentStep(actor, '예고의 예고', .15, .05)); markEquipment('예고의 예고'); }
        if (equipmentStage(actor, '예고의 예고의 예고') && state.attackCount % 3 == 0) { addUnit(unit, 'critChanceBonus', equipmentStep(actor, '예고의 예고의 예고', .10, .05)); markEquipment('예고의 예고의 예고'); }
        if (equipmentSetCount(actor, '복선 회수') >= 4) {
            const cycle = equipmentStage(actor, '리턴즈파겜') ? ((state.attackCount % 3) + 1) : (((state.attackCount - 1) % 3) + 1);
            if (cycle == 1) addUnit(unit, 'finalDamageBonus', -.08);
            if (cycle == 2) { addUnit(unit, 'critChanceBonus', .20); addUnit(unit, 'critMulBonus', .20); }
            if (cycle == 3) { addUnit(unit, 'finalDamageBonus', .25); addUnit(unit, 'pntBonus', 120); }
            markTriggeredEffect(extra, 'set', '복선 회수');
            if (equipmentStage(actor, '리턴즈파겜')) markEquipment('리턴즈파겜');
            else if (equipmentStage(actor, '판테온 레거시')) markEquipment('판테온 레거시');
        }
    }
    extra.perAttackUnitExtras = perAttackUnitExtras;
    if (equipmentSetCount(actor, '천공의 심판') >= 4 && !state.judgment && t >= Number(state.judgmentReadyAt || 0)) {
        state.judgment = { damage: 0, until: t + equipmentDurationMs(actor, 8) };
        state.judgmentReadyAt = t + equipmentCooldownMs(actor, 15);
        markTriggeredEffect(extra, 'set', '천공의 심판');
        markTriggeredEffect(extra, 'combat', '심판 표식');
    }
    const previousBeforeAttack = extra.beforeAttackUnit;
    extra.beforeAttackUnit = args => {
        if (typeof previousBeforeAttack == 'function') previousBeforeAttack(args);
        if (rainbowTriggeredUnit >= 0 && args.unitIndex == rainbowTriggeredUnit) {
            state.rainbowReadyAt = t + equipmentCooldownMs(actor, 5);
            rainbowTriggeredUnit = -1;
        }
        if (!includedAtStart.encoreBuff && active('encoreBuff')) {
            args.hitExtra.attackPercentBonus = Number(args.hitExtra.attackPercentBonus || 0) + Number(state.encoreBuff.attack || 0);
            args.hitExtra.critMulBonus = Number(args.hitExtra.critMulBonus || 0) + Number(state.encoreBuff.critMul || 0);
        }
        if (equipmentSetCount(actor, '잿불의 장송곡') >= 4 && state.burn && Number(state.burn.until || 0) > t) {
            args.hitExtra.finalDamageBonus = Number(args.hitExtra.finalDamageBonus || 0) + .10;
            markTriggeredEffect(extra, 'set', '잿불의 장송곡');
        }
        if (equipmentStage(actor, '왓 타임 이즈 잇 나우') && Number(state.dropoutStacks || 0) > 0) {
            args.hitExtra.critMulBonus = Number(args.hitExtra.critMulBonus || 0) + Math.min(4, Number(state.dropoutStacks || 0)) * equipmentStep(actor, '왓 타임 이즈 잇 나우', .08, .03);
            markEquipment('왓 타임 이즈 잇 나우');
        }
    };
    extra.afterAttackUnit = ({ isCritical }) => {
        const tcgHitBefore = tcgEquipment.capture(state);
        let additionalDamage = 0;
        let label = null;
        if (equipmentStage(actor, '앵콜') && isCritical) { state.encoreBuff = { attack: equipmentStep(actor, '앵콜', .12, .03) * (1 + Number(stats.attackBuffEfficiency || 0)), critMul: .20, until: t + equipmentDurationMs(actor, 6) }; markEquipment('앵콜'); }
        if (equipmentStage(actor, '왓 타임 이즈 잇 나우')) {
            const stacks = Math.min(4, Number(state.dropoutStacks || 0));
            if (isCritical) {
                if (stacks > 0) { additionalDamage = Math.round(Number(stats.atk || 0) * equipmentStep(actor, '왓 타임 이즈 잇 나우', .50, .05) * stacks * rpgenius.getElementDamageMultiplier(attackElement, stats, getLiveEquipmentStats(target, t))); label = '중퇴 추가 피해'; markEquipment('왓 타임 이즈 잇 나우'); }
                state.dropoutStacks = 0;
            } else state.dropoutStacks = Math.min(4, stacks + 1);
        }
        if (equipmentStage(actor, '진사이') && Math.random() < .05) { actor.hp = Math.min(actor.maxHp, actor.hp + Math.round(200 * (1 + Number(stats.recoveryEfficiency || 0)))); markEquipment('진사이'); markTriggeredEffect(extra, 'combat', 'HP 회복'); tcgEquipment.record(state, '진사이'); }
        if (equipmentStage(actor, '잿불 모자') && t >= Number(state.burnReadyAt || 0)) {
            const duration = 8 + Number(stats.burnDurationFlat || 0) + (equipmentStage(actor, '행운의 복주머니') ? 3 : 0);
            const tickDamage = Math.max(1, Math.round(Number(stats.atk || 0) * equipmentStep(actor, '잿불 모자', .30, .05)
                * (1 + Number(stats.dotDamage || 0) + Number(stats.burnDamage || 0) + (equipmentSetCount(actor, '잿불의 장송곡') >= 4 ? .35 : 0))));
            state.burn = { tickDamage, nextTickAt: t + EQUIPMENT_DOT_TICK_MS, until: t + duration * 1000 };
            state.burnReadyAt = t + equipmentCooldownMs(actor, 6);
            markEquipment('잿불 모자');
            markTriggeredEffect(extra, 'combat', '화상 부여');
        }
        additionalDamage += tcgEquipment.finishHit(state, tcgHitBefore, extra, post => activatePvpTcg(actor, target, post, t));
        return { additionalDamage, label };
    };
    tcgEquipment.collect(state, tcgBefore);
    activatePvpTcg(actor, target, extra, t);
}

function finishEquipmentAttack(actor, hit, t) {
    const state = equipmentRuntime(actor);
    if (state.judgment && Number(state.judgment.until || 0) > t && Number(hit.damage || 0) > 0) {
        state.judgment.damage = Number(state.judgment.damage || 0) + Number(hit.judgmentDamage != null ? hit.judgmentDamage : hit.damage || 0);
    }
    delete hit.judgmentDamage;
}

function refreshShield(side, t) {
    combatShields.layers(side, side.shield && { amount: side.shield.amount, expiresAt: side.shield.until });
    combatShields.expire(side, t);
    const shield = combatShields.summary(side, t);
    side.shield = shield.amount > 0 ? { amount: shield.amount, until: shield.expiresAt } : null;
    return side.shield;
}

function setShield(side, amount, durationMs, t, source) {
    if (side.snapshot.stats.disableShield) return 0;
    const value = Math.max(0, Math.round(amount));
    refreshShield(side, t);
    combatShields.grant(side, { source, caster: side.name, amount: value, expiresAt: t + durationMs });
    refreshShield(side, t);
    return value;
}

// 피해 계산 — 양방향 동일. 솔로 buildHuntResult + calculateMonsterAttackHitResult 순서를 그대로 따른다.
function dealDamage(attacker, defender, rawDamage, extra, t) {
    const aStats = Object.assign({}, extra.combatStats || getLiveEquipmentStats(attacker, t));
    const dStats = getLiveEquipmentStats(defender, t);
    const kind = extra.isSkill ? (attacker.snapshot.ultimateNames?.includes(extra.skillName || extra.skill?.name) ? 'ultimate' : 'skill') : extra.isBasic ? 'basic' : null;
    rawDamage *= berserk.ignite(attacker.runtime, kind, extra, t);
    ilionCards.prepareAttack(aStats, attacker.runtime, attacker.snapshot.slotEffects,
        'pvp:' + defender.name, false, extra, t);
    if (Math.random() < Number(dStats.avd || 0)) return {
        damage: 0, criticalCount: 0, hitCount: 0, absorbed: 0, dodged: true,
        effectElement: extra.attackElement || rpgenius.resolveAttackElement(attacker.snapshot.elementChain?.weapon, extra.skill?.element, aStats, dStats),
        triggeredEffectIds: combatEffects.unique(extra.triggeredEffectIds || [])
    };
    const isDirectAttack = !(extra.summonAttack || extra.dotAttack);
    if (extra.skill) extra.skillName = extra.skill.name;
    randoCharacters.prepareAttack(aStats, attacker.runtime, extra);
    if (Number(extra.equipmentAllElementAtk || 0) > 0) attackStats.applyAllElements(aStats, Number(extra.equipmentAllElementAtk));
    if (Number(extra.equipmentWaterAtk || 0) > 0) aStats.waterAtk = Number(aStats.waterAtk || 0) + Number(extra.equipmentWaterAtk);
    const aSlot = attacker.snapshot.slotEffects;
    const dSlot = defender.snapshot.slotEffects;
    const defenderEffectIds = [];
    const defenderHpRatio = defender.hp / Math.max(1, defender.maxHp);
    const attackerHpRatio = attacker.hp / Math.max(1, attacker.maxHp);
    if (defenderHpRatio <= .50 && Number(dStats.bloodFlowReduction || 0) > 0) defenderEffectIds.push(combatEffects.id('equipment', '피의 흐름'));
    if (attackerHpRatio <= .50 && equipmentStage(defender, '최후통첩 아머')) defenderEffectIds.push(combatEffects.id('equipment', '최후통첩 아머'));
    if (isDefending(defender, t)) defenderEffectIds.push(combatEffects.id('combat', '방어'));
    let base = Number(rawDamage || 0) * Number(extra.rawDamageMultiplier || 1);
    const awakeningReduction = Number(aSlot.hpDamageReduction || 0) + receivedDamageReduction(attacker, defender) - Number(aStats.takenDamage || 0) + 1 - receivedDamageMul(attacker)
        + Number(attacker.runtime.buffs.nextDamageReduction && attacker.runtime.buffs.nextDamageReduction.value || 0) + (isDefending(attacker, t) ? .5 : 0);
    const awakeningAttack = cardAwakening.runtimeAttackChange(aStats, attacker.maxHp, attacker.maxMp, awakeningReduction, Number(extra.awakeningStacks ?? attacker.runtime.nmmStacks ?? 0));
    extra.attackPercentBonus = Number(extra.attackPercentBonus || 0) + awakeningAttack.percent;
    extra.attackFlatBonus = Number(extra.attackFlatBonus || 0) + awakeningAttack.flat;
    const invincible = defender.corridorMirror
        ? dStats.awakening?.effect === 'lastStand' && t < Number(defender.runtime.awakeningSurvival?.invincibleUntil || 0)
        : rpgenius.isAwakeningInvincible(defender.name, dStats, t);
    const incomingDamageMul = (invincible ? 0 : 1) * Math.max(0, 1 + Number(dStats.takenDamage || 0))
        * (1 - Math.min(1, Number(dSlot.hpDamageReduction || 0)))
        * (1 - Math.min(1, receivedDamageReduction(defender, attacker)))
        * receivedDamageMul(defender) * berserk.incoming(defender.runtime, t);
    // 솔로 buildHuntResult의 damageWithSlotBonus (피해 증가 스탯/슬롯효과)
    if (!extra.precalculatedDamage) base = base * (1 + Number(aSlot.damageBonus || 0)) * (1 + Number(aStats.damageBonus || 0));
    if (!extra.attackElement) extra.attackElement = rpgenius.resolveAttackElement(attacker.snapshot.elementChain?.weapon, extra.skill?.element, aStats, dStats);
    cardAwakening.prepareAttack(aStats, attacker.runtime, defender.runtime, extra, extra.awakeningAttackKind || (extra.isBasic ? 'basic' : 'skill'), t);
    delete extra.combatStats;
    delete extra.skill;
    if (!extra.attackElement && Number(aSlot.nonElementFinalDamage || 0) > 0) {
        extra.finalDamageBonus = Number(extra.finalDamageBonus || 0) + Number(aSlot.nonElementFinalDamage || 0);
    }
    // 보호막 공격 시 최종 피해 증가 (전직 흠시원 슬롯 효과)
    if (isDirectAttack && Number(aSlot.tenthHitFinalAtk || 0) > 0) {
        extra.tenthAtkBonus = Number(aSlot.tenthHitFinalAtk || 0);
        extra.tenthAtkStart = Number(attacker.attackCount || 0);
    }
    if (isDirectAttack && defender.runtime.mark) extra.defReductionBonus = Number(extra.defReductionBonus || 0) + Number(defender.runtime.mark.defReduce || 0);
    const pntBuff = attacker.runtime.buffs.pntBuff;
    let pntBonus = isDirectAttack ? Number(pntBuff && pntBuff.value || 0) : 0;
    if (isDirectAttack && extra.isBasic && attacker.runtime.buffs.nextFinalDamageBonus) {
        extra.finalDamageBonus = Number(extra.finalDamageBonus || 0) + Number(attacker.runtime.buffs.nextFinalDamageBonus.value || 0);
        delete attacker.runtime.buffs.nextFinalDamageBonus;
    }
    const penetration = (extra.pnt != null ? Number(extra.pnt) : Number(aStats.pnt || 0)) + pntBonus + Number(extra.pntBonus || 0);
    const defense = Math.max(0, Number(dStats.def || 0) - Number(aStats.atkDefReduce || 0));
    const result = rpgenius.calculateAttackHitResult(base, defense, penetration, aStats, aSlot, extra, dStats);
    let components = (Array.isArray(result.damageComponents) && result.damageComponents.length > 0
        ? result.damageComponents
        : result.hitDetails || []).map(component => ({
            damage: Math.max(0, Math.round(Number(component && component.damage || 0) * incomingDamageMul)),
            critical: !!(component && (component.isCritical || component.critical)),
            destiny: !!(component && (component.isDestinyDamage || component.destiny)),
            type: component && component.type || 'hit',
            fixed: !!component.fixed,
            label: component && component.label || null,
            hitIndex: component && component.hitIndex != null ? Number(component.hitIndex) : null,
            isComboHit: !!(component && component.isComboHit),
            isComboLastCrit: !!(component && component.isComboLastCrit),
            isAbyssExtraHit: !!(component && component.isAbyssExtraHit),
            effectIds: combatEffects.unique([].concat(component && component.effectIds || [], defenderEffectIds))
        }));
    if (components.length == 0 && Number(result.finalDamage || 0) > 0) components = [{ damage: Math.round(Number(result.finalDamage) * incomingDamageMul), critical: false, destiny: false, type: 'hit', label: null }];
    const nextReduction = defender.runtime.buffs.nextDamageReduction;
    if (nextReduction) {
        const multiplier = 1 - Number(nextReduction.value || 0);
        components.forEach(component => { component.damage = Math.max(0, Math.round(component.damage * multiplier)); });
        delete defender.runtime.buffs.nextDamageReduction;
    }
    if (isDefending(defender, t)) components.forEach(component => { component.damage = Math.max(0, Math.round(component.damage * 0.5)); });
    const summon = defender.runtime.summon;
    const summonComponents = [];
    if (summon && summon.hp != null && Number(summon.hp) > 0) {
        let summonAbsorbed = 0;
        components.forEach(component => {
            const absorb = Math.round(component.damage * 0.3);
            component.damage -= absorb;
            summonAbsorbed += absorb;
            if (absorb > 0) summonComponents.push({ damage: absorb, critical: false, destiny: false, type: 'summonAbsorbed', label: summon.name + ' 피해 대행' });
        });
        summon.hp = Number(summon.hp) - summonAbsorbed;
        if (summon.hp <= 0) defender.runtime.summon = null;
    }
    let absorbed = 0;
    const shieldComponents = [];
    if (defender.shield && Number(defender.shield.amount || 0) > 0) {
        components.forEach(component => {
            const result = combatShields.absorb(defender, component.damage), amount = result.absorbed;
            if (result.broken.length && dStats.equipment181?.['금 간 새벽'] >= 3) equipmentRuntime(defender).dawnBrokenUntil = t + gear181.duration(dStats, 4);
            component.damage -= amount;
            absorbed += amount;
            if (amount > 0) shieldComponents.push({ damage: amount, critical: false, destiny: false, type: 'absorbed', label: component.label ? '보호막 흡수 · ' + component.label : '보호막 흡수' });
        });
        if (!refreshShield(defender, t)) {
            if (shieldComponents.length > 0) shieldComponents[shieldComponents.length - 1].shieldBroken = true;
        }
    }
    components = components.filter(component => component.damage > 0);
    let damage = components.reduce((sum, component) => sum + Number(component.damage || 0), 0);
    const judgmentDamage = damage;
    // 실제 처리 순서(소환수 피해 대행 → 남은 피해를 보호막 흡수)와 같은 순서로 표시한다.
    components.push(...summonComponents, ...shieldComponents);
    const awakeningHpBefore = defender.hp;
    if (defender.corridorReceiveDamage) {
        damage = defender.corridorReceiveDamage(damage, Number(result.hitCount || 1), t, extra);
    } else defender.hp = resolveSideHp(defender, dStats, Math.max(0, defender.hp - damage), t);
    if (defender.hp !== Math.max(0, awakeningHpBefore - damage)) {
        damage = Math.max(0, awakeningHpBefore - defender.hp);
    }
    if (damage !== judgmentDamage) {
        let remaining = damage;
        components.forEach(component => {
            if (component.type === 'absorbed' || component.type === 'summonAbsorbed') return;
            component.damage = Math.min(component.damage, remaining);
            remaining -= component.damage;
        });
    }
    if (defender.corridorReceiveDamage && extra.shieldAbsorbed > 0) components.push({ damage: extra.shieldAbsorbed, type: 'absorbed', label: '보호막 흡수' });
    if (isDirectAttack && defender.hp > 0 && defender.hp / Math.max(1, defender.maxHp) < .05 && equipmentStage(attacker, '징수의 총')) {
        const beforeExecute = defender.hp;
        if (defender.corridorReceiveDamage) defender.corridorReceiveDamage(beforeExecute, 1, t);
        else defender.hp = resolveSideHp(defender, dStats, 0, t);
        const executeDamage = beforeExecute - defender.hp;
        damage += executeDamage;
        components.push({ damage: executeDamage, critical: false, destiny: false, type: 'additional', label: '징수의 총 처형' });
    }
    const units = Math.max(1, Number(result.attackUnitCount || 1));
    if (isDirectAttack) {
        attacker.attackCount = Number(attacker.attackCount || 0) + units;
        if (extra.buildNmmStack) attacker.runtime.nmmStacks = Math.min(9, Number(attacker.runtime.nmmStacks || 0) + units * (extra.isBasic && berserk.active(attacker.runtime, '악몽', t) ? 3 : 1));
        if (Number(aStats.manaBurnAttackRecovery || 0) > 0) {
            attacker.mp = Math.min(attacker.maxMp, attacker.mp + Math.max(1, Math.round(attacker.maxMp * Number(aStats.manaBurnAttackRecovery))) * units);
                if (equipmentSetCount(attacker, '마나번') >= 2) markTriggeredEffect(extra, 'set', '마나번');
            markTriggeredEffect(extra, 'combat', 'MP 회복');
        }
    }
    let heal = 0;
    let mpRecovery = 0;
    if (isDirectAttack && Math.random() < .10 && Number(aStats.attackHpRecovery || 0) > 0) {
        const before = attacker.hp;
        attacker.hp = Math.min(attacker.maxHp, attacker.hp + Math.round(Number(aStats.attackHpRecovery) * (1 + Number(aStats.recoveryEfficiency || 0))));
        heal = attacker.hp - before;
    }
    if (isDirectAttack && Math.random() < .10 && Number(aStats.attackMpRecovery || 0) > 0) {
        const before = attacker.mp;
        attacker.mp = Math.min(attacker.maxMp, attacker.mp + Math.round(Number(aStats.attackMpRecovery) * (1 + Number(aStats.recoveryEfficiency || 0))));
        mpRecovery = attacker.mp - before;
    }
    let targetHeal = 0;
    if (!defender.corridorReceiveDamage && damage > 0 && Number(dSlot.killRecoveryChance || 0) > 0 && Math.random() < Number(dSlot.killRecoveryChance)) {
        const before = defender.hp;
        defender.hp = Math.min(defender.maxHp, defender.hp + Math.round(damage * .20 * (1 + Number(dStats.recoveryEfficiency || 0))));
        targetHeal = defender.hp - before;
    }
    const reflectedHits = [];
    let reflectedDamage = 0;
    if (isDirectAttack && damage > 0 && hasEquipmentPassive(defender, 5) && attacker.hp > 0) {
        const reflectCount = Math.max(1, Number(result.hitCount || 1));
        for (let i = 0; i < reflectCount && attacker.hp > 0; i++) {
            let reflected = Math.max(0, Math.round(Number(dStats.def || 0) * .25 * (randomInt(98, 102) / 100)));
            if (reflected <= 0) continue;
            const beforeReflect = attacker.hp;
            attacker.hp = resolveSideHp(attacker, aStats, Math.max(0, beforeReflect - reflected), t);
            if (attacker.hp !== Math.max(0, beforeReflect - reflected)) reflected = beforeReflect - attacker.hp;
            reflectedHits.push({ damage: reflected, label: '가시 반사' });
            reflectedDamage += reflected;
        }
    }
    const defenderState = equipmentRuntime(defender);
    if (damage > 0 && armorExpansion.triggerHellfire(dStats, defenderState, defender.hp, defender.maxHp, t)) {
        tcgEquipment.record(defenderState, '불멸하는 업화의 하의');
        defenderEffectIds.push(combatEffects.id('combat', '공격력 강화'));
    }
    if (defender.hp > 0 && defender.hp / Math.max(1, defender.maxHp) <= .20 && hasEquipmentPassive(defender, 3) && t >= Number(defenderState.dragonRegenReadyAt || 0)) {
        defenderState.dragonRegen = { ticksLeft: 5, nextTickAt: t + 1000 };
        defenderState.dragonRegenReadyAt = t + equipmentCooldownMs(defender, 65);
        tcgEquipment.record(defenderState, '불굴');
        defenderEffectIds.push(combatEffects.id('equipment', '불굴'));
    }
    if (reflectedHits.length) tcgEquipment.record(defenderState, '가시');
    if (defender.hp > 0) tcgEquipment.outsideAttack(defenderState, proc => activatePvpTcg(defender, attacker, proc, t));
    berserk.onHit(attacker.runtime, extra, damage, result.criticalCount, defender.name, attacker.skillCooldowns, t);
    randoCharacters.onHit(aStats, attacker.runtime, result.hitCount, extra, defender.hp <= 0 ? 1 : 0, t);
    const hit = { damage, hits: components, criticalCount: Number(result.criticalCount || 0), hitCount: Number(result.hitCount || 1), absorbed, dodged: false, heal, mpRecovery, targetHeal, reflectedDamage, reflectedHits, selfDamage: reflectedDamage, effectElement: extra.attackElement || null, triggeredEffectIds: combatEffects.unique(extra.triggeredEffectIds || []) };
    if (judgmentDamage != damage) hit.judgmentDamage = judgmentDamage;
    return hit;
}

function damageText(label, hit) {
    if (hit.dodged) return label + ' — 회피';
    const parts = Array.isArray(hit.hits) ? hit.hits.filter(entry => entry.type != 'absorbed' && Number(entry.damage || 0) > 0) : [];
    if (parts.length > 0) return label + ' — ' + parts.map(entry => comma(entry.damage) + (entry.label ? ' ' + entry.label : '')).join(' / ') + ' 피해';
    return label + ' — ' + (hit.criticalCount > 0 ? '치명타 ' : '') + comma(hit.damage) + ' 피해';
}

function hasSkill(side, skillName) {
    return sideSkills(side).some(skill => skill.name == skillName);
}

function prepareEquipmentSkill(side, skill, t, combatStats) {
    const state = JSON.parse(JSON.stringify(equipmentRuntime(side)));
    const markEquipment = name => { markTriggeredEffect(result.extra, 'equipment', name); tcgEquipment.recordInstant(state, name); };
    const tcgBefore = tcgEquipment.capture(state);
    const stats = combatStats || getLiveEquipmentStats(side, t);
    const result = { mpCostMul: 1, extra: {}, cooldownFlatReduction: 0, cooldownOverride: null, ultimateCooldownReduction: 0, state };
    let virtualHp = side.hp;
    const sinceSkill = t - Number(state.lastSkillAt || side.enteredAt || t);
    const markHpCost = () => { if (equipmentStage(side, '흐르는 피')) { state.flowingBloodNext = equipmentStep(side, '흐르는 피', .12, .04); tcgEquipment.record(state, '흐르는 피'); } };
    const spendHp = rate => { const cost = Math.max(1, Math.floor(virtualHp * rate)); virtualHp = Math.max(1, virtualHp - cost); result.hpAfter = virtualHp; markHpCost(); return cost; };
    const add = (key, value) => { result.extra[key] = Number(result.extra[key] || 0) + Number(value || 0); };
    if (equipmentStage(side, '불량 배터리') && Math.random() < .20) { result.noMp = true; add('damageBonusMul', -.12); markEquipment('불량 배터리'); }
    if (equipmentStage(side, '썩어버린 물')) {
        const stacks = Math.min(3, Number(state.rottenWaterStacks || 0));
        result.mpCostMul *= 1 + .06 * stacks;
        add('damageBonusMul', stacks * equipmentStep(side, '썩어버린 물', .05, .02));
        if (skill.name == '청정수 투척') { state.rottenWaterStacks = Math.min(3, stacks + 1); markEquipment('썩어버린 물'); }
    }
    if (equipmentStage(side, '모노레일 타이머') && sinceSkill >= 15000) { add('critMulBonus', equipmentStep(side, '모노레일 타이머', .40, .08)); markEquipment('모노레일 타이머'); }
    if (equipmentStage(side, '결합 타이머') && sinceSkill >= 10000) { add('extraDamageBonus', equipmentStep(side, '결합 타이머', .20, .07)); markEquipment('결합 타이머'); }
    if (equipmentStage(side, '십결모 타이머') && sinceSkill >= 10000) { add('damageBonusMul', .30); add('critChanceBonus', .25); markEquipment('십결모 타이머'); }
    if (equipmentSetCount(side, '딜레이') >= 4 && sinceSkill >= 15000) { add('finalDamageBonus', .25); add('pntBonus', 100); result.mpCostMul *= 1.25; markTriggeredEffect(result.extra, 'set', '딜레이'); }
    if (equipmentSetCount(side, '복선 회수') >= 4) {
        const nextOrder = equipmentStage(side, '리턴즈파겜') ? ((Number(state.attackCount || 0) + 1) % 3) + 1 : (Number(state.attackCount || 0) % 3) + 1;
        if (nextOrder == 1) result.mpCostMul *= .80;
    }
    if (equipmentStage(side, 'DMC 마이크')) { state.dmcSkillCount = Number(state.dmcSkillCount || 0) + 1; if (state.dmcSkillCount % 3 == 0) { add('finalDamageBonus', equipmentStep(side, 'DMC 마이크', .40, .10)); markEquipment('DMC 마이크'); } }
    if (skill.name == '백억이요' && equipmentStage(side, '범부의 대나무')) {
        if (t >= Number(state.beomStacksUntil || 0)) state.beomStacks = 0;
        state.beomStacks = Math.min(7, Number(state.beomStacks || 0) + 1);
        state.beomStacksUntil = t + equipmentDurationMs(side, 120);
        if (state.beomStacks >= 7) state.trueBeom = true;
        markEquipment('범부의 대나무');
    }
    if (skill.name == '초특급한탕') {
        result.superJackpot = Math.random() < .10;
        if (!result.superJackpot && equipmentStage(side, '교촌 주머니')) {
            result.cooldownFlatReduction += 30000;
            if (equipmentStage(side, '행운의 복주머니')) state.fortuneExtraDamage = { value: equipmentStep(side, '행운의 복주머니', .15, .07), until: t + equipmentDurationMs(side, 10) };
            markEquipment('교촌 주머니');
        }
    }
    if (equipmentStage(side, '운명의 주사위') && t >= Number(state.destinyDiceReadyAt || 0)) {
        const types = [Math.random() < .5 ? 'crit' : 'critMul'];
        state.destinyDiceBuff = { types, until: t + equipmentDurationMs(side, 8) };
        state.destinyDiceReadyAt = t + equipmentCooldownMs(side, 15);
        markEquipment('운명의 주사위');
    }
    if (state.destinyDiceBuff && Number(state.destinyDiceBuff.until || 0) > t) {
        if ((state.destinyDiceBuff.types || []).includes('crit')) add('critChanceBonus', equipmentStep(side, '운명의 주사위', .15, .04));
        if ((state.destinyDiceBuff.types || []).includes('critMul')) add('critMulBonus', equipmentStep(side, '운명의 주사위', .30, .08));
        markEquipment('운명의 주사위');
    }
    if (equipmentStage(side, '심판의 주사위') && t >= Number(state.judgeDiceReadyAt || 0)) {
        const types = [Math.random() < .5 ? 'crit' : 'critMul'];
        state.judgeDiceBuff = { types, until: t + equipmentDurationMs(side, 10) };
        state.judgeDiceReadyAt = t + equipmentCooldownMs(side, 14);
        markEquipment('심판의 주사위');
    }
    if (state.judgeDiceBuff && Number(state.judgeDiceBuff.until || 0) > t) {
        if ((state.judgeDiceBuff.types || []).includes('crit')) add('critChanceBonus', .30);
        if ((state.judgeDiceBuff.types || []).includes('critMul')) add('critMulBonus', .50);
        markEquipment('심판의 주사위');
    }
    if (skill.name == '자인' && equipmentStage(side, '궁택토')) { result.cooldownOverride = 0; markEquipment('궁택토'); }
    if (isUltimateSkill(side, skill)) result.cooldownFlatReduction += Number(stats.ultimateCooldownFlat || 0);
    if (equipmentSetCount(side, '심해의 순환') >= 4 && t >= Number(state.deepSetReadyAt || 0)) { result.ultimateCooldownReduction = 3000; state.deepSetReadyAt = t + equipmentCooldownMs(side, 4); markTriggeredEffect(result.extra, 'set', '심해의 순환'); }
    if (equipmentStage(side, '심해의 신발')) { result.selfCooldownRate = equipmentStep(side, '심해의 신발', .04, .01); result.selfCooldownCap = 3000; markEquipment('심해의 신발'); }
    if (equipmentStage(side, '심해의 갑옷') && !stats.disableShield) { result.shield = Math.round(side.maxHp * equipmentStep(side, '심해의 갑옷', .05, .01) * (1 + Number(stats.shieldEfficiency || 0))); markEquipment('심해의 갑옷'); }
    if (equipmentStage(side, '심해의 모자')) { state.deepNextBasic = equipmentStep(side, '심해의 모자', .90, .20); state.deepWaterAttackBuff = { value: .08, until: t + equipmentDurationMs(side, 6) }; markEquipment('심해의 모자'); }
    if (equipmentStage(side, '검은 잔향 신발') && t >= Number(state.blackEchoShoesReadyAt || 0)) { state.blackEchoShoesBuff = { value: equipmentStep(side, '검은 잔향 신발', .12, .04), until: t + equipmentDurationMs(side, 60) }; state.blackEchoShoesReadyAt = t + equipmentCooldownMs(side, 60); markEquipment('검은 잔향 신발'); }
    if (equipmentSetCount(side, '검은 잔향') >= 4 && t >= Number(state.blackEchoSetReadyAt || 0)) { spendHp(.02); result.shadowDamageRate = virtualHp / Math.max(1, side.maxHp) <= .50 ? .50 : .35; state.blackEchoSetReadyAt = t + equipmentCooldownMs(side, 4); markTriggeredEffect(result.extra, 'set', '검은 잔향'); }
    if (equipmentStage(side, '심연의 신발')) { if (virtualHp / Math.max(1, side.maxHp) > .50) spendHp(.02); state.darkAttackBuff = { value: .25, until: t + equipmentDurationMs(side, 12) }; state.abyssBuff = { until: t + equipmentDurationMs(side, 12) }; markEquipment('심연의 신발'); }
    state.lastSkillAt = t;
    if (skill.name === '불사조' && equipmentStage(side, '감옥열쇠')) tcgEquipment.record(state, '감옥열쇠');
    if (skill.name === '느억맘' && equipmentStage(side, '어머니의 마음')) tcgEquipment.record(state, '어머니의 마음');
    if (skill.name === '감사합니다 친구야' && equipmentStage(side, '강릉함씨 32대손')) tcgEquipment.record(state, '강릉함씨 32대손');
    if (skill.name === '범인은 이 안에' && equipmentStage(side, '피의 서약')) tcgEquipment.record(state, '피의 서약');
    if (result.shield) tcgEquipment.record(state, '심해의 갑옷');
    if (skill.name === '청정수 투척' && equipmentStage(side, '썩어버린 물')) tcgEquipment.record(state, '썩어버린 물');
    tcgEquipment.collect(state, tcgBefore);
    tcgEquipment.consumeSkill(state, result, false);
    return result;
}

function commitEquipmentSkillCooldown(side, skill, equipmentSkill, t) {
    const base = equipmentSkill.cooldownOverride != null ? Number(equipmentSkill.cooldownOverride) : skillCooldownMs(side, skill, t);
    let duration = Math.max(0, base - Number(equipmentSkill.cooldownFlatReduction || 0));
    if (Number(equipmentSkill.selfCooldownRate || 0) > 0) duration -= Math.min(Number(equipmentSkill.selfCooldownCap || 0), duration * Number(equipmentSkill.selfCooldownRate));
    side.skillCooldowns[skill.name] = Math.max(t, t + duration);
    if (Number(equipmentSkill.ultimateCooldownReduction || 0) > 0) {
        const skills = sideSkills(side);
        const ultimate = skills.length > 0 ? skills[skills.length - 1] : null;
        if (ultimate) side.skillCooldowns[ultimate.name] = Math.max(t, Number(side.skillCooldowns[ultimate.name] || t) - Number(equipmentSkill.ultimateCooldownReduction));
    }
}

function doBasicAttack(battle, actorKey, t) {
    const actor = battle[actorKey];
    const target = battle[actorKey == 'me' ? 'opp' : 'me'];
    const stats = getLiveEquipmentStats(actor, t);
    const slotEffects = actor.snapshot.slotEffects;
    if (stats.kino && actor.runtime.kino.exhausted) {
        actor.nextActionAt = t + 200;
        return { ok: false, message: '정신력이 30까지 회복될 때까지 전투불능 상태입니다.' };
    }
    if (stats.wonyoddi && t < Number(actor.runtime.basicUntil || 0)) {
        actor.nextActionAt = Math.max(actor.nextActionAt, Math.min(actor.runtime.basicUntil, t + 200));
        return { ok: false, message: '일반 공격 쿨타임입니다.' };
    }
    if (stats.wonyoddi) actor.runtime.basicUntil = t + randoCharacters.basicCooldown(stats, actor.runtime, slotEffects, actionCooldownMs(actor, true, t));
    const nextBasic = actor.runtime.buffs.nextBasicDamageBonus;
    const nextBasicBonus = Number(nextBasic && nextBasic.value || 0);
    if (nextBasic) delete actor.runtime.buffs.nextBasicDamageBonus;
    const sivalonActive = !!(actor.runtime.sivalon && Number(actor.runtime.sivalon.until || 0) > t);
    if (!sivalonActive && hasSkill(actor, '시벌론')) actor.runtime.sivalonCharge = Math.min(5, Number(actor.runtime.sivalonCharge || 0) + 1);
    const rawDamage = Math.round(Number(stats.atk || 0) * (1 + Number(stats.afterBasic || 0) + Number(slotEffects.basicDamageBonus || 0) + nextBasicBonus));
    const extra = { isBasic: true, buildNmmStack: hasSkill(actor, '나인 멘스 모리스'), combatStats: stats };
    extra.comboHitCount = rpgenius.getComboHitCount(stats);
    extra.attackUnitCount = extra.comboHitCount;
    prepareEquipmentAttack(actor, target, extra, t);
    berserk.gauge(stats, actor.runtime, actor.enteredAt, t, 3);
    const hit = dealDamage(actor, target, rawDamage, extra, t);
    finishEquipmentAttack(actor, hit, t);
    pushEvent(battle, Object.assign({ at: t, actor: actorKey, action: 'attack', text: damageText(actor.name + ' 공격', hit) }, hit));
    actor.nextActionAt = t + actionCooldownMs(actor, true, t);
}

function doDefend(battle, actorKey, t) {
    const actor = battle[actorKey];
    actor.defendUntil = t + DEFEND_DURATION_MS;
    actor.defendCooldownEnd = t + DEFEND_COOLDOWN_MS;
    pushEvent(battle, { at: t, actor: actorKey, action: 'defend', text: actor.name + ' 방어 태세 (' + (DEFEND_DURATION_MS / 1000) + '초)' });
    actor.nextActionAt = t + actionCooldownMs(actor, false, t);
}

// ===== 스킬 효과 매핑 (솔로 executeMainCardSkillInField 미러) =====

function applyPvpWillMark(actor, target, skill, stats, t) {
    const value = index => rpgenius.getSkillValue(skill, index, actor.snapshot.star);
    const emoticonStage = equipmentStage(actor, '흐음티콘');
    const defReduce = value(0) + (emoticonStage ? equipmentStep(actor, '흐음티콘', .12, .04) : 0);
    const dotMul = 1 + Number(stats.dotDamage || 0) + (emoticonStage ? equipmentStep(actor, '흐음티콘', .30, .10) : 0);
    const dot = Math.max(1, Math.round(Number(stats.atk || 0) * value(1) * dotMul));
    target.runtime.mark = { defReduce, dot, until: t + 10000, nextTickAt: t + MARK_TICK_MS };
    return emoticonStage;
}

function doSkill(battle, actorKey, skill, t) {
    const actor = battle[actorKey];
    const targetKey = actorKey == 'me' ? 'opp' : 'me';
    const target = battle[targetKey];
    const stats = getLiveEquipmentStats(actor, t);
    const slotEffects = actor.snapshot.slotEffects;
    const star = Number(actor.snapshot.star || 0);
    const value = (index) => rpgenius.getSkillValue(skill, index, star);
    const name = skill.name;
    if (skill === berserk.definition(stats.berserkCard)) {
        const r = actor.runtime, summons = Number(r.summon?.until > t);
        const error = berserk.castError(stats, r, actor.enteredAt, t, summons);
        if (error) return { ok: false, message: error };
        const ally = { runtime: r, resources: actor, maxHp: actor.maxHp, maxMp: actor.maxMp, kino: stats.kino,
            shield(amount, until) { if (stats.disableShield) return false; setShield(actor, amount, until - t, t, 'skill:' + name); } };
        const hits = berserk.cast({ stats, runtime: r, resources: actor, cooldowns: actor.skillCooldowns, slots: slotEffects, now: t, target: target.name, allies: [ally], summons,
            deckStage: equipmentStage(actor, '무한홀덤덱'), motherStage: equipmentStage(actor, '어머니의 마음'),
            mark() {
                applyPvpWillMark(actor, target, findSideSkill(actor, '유서새김'), stats, t);
            } });
        delete actor.skillCooldowns[name];
        actor.nextActionAt = t + actionCooldownMs(actor, false, t);
        // 시전의 타격은 스킬 사건 하나에 담는다. 전투 화면이 컷씬 뒤의 장면이 닿는 순간에 맞춰 수치를 낸다.
        const dealt = hits.map(effect => dealDamage(actor, target, Math.round(effect.rawDamage), { ...effect.extra, rageHit: true, isSkill: true, hitCount: 1, attackElement: effect.element, skillName: name }, t));
        const scene = berserk.scene(stats.berserkCard, name, r);
        if (!dealt.length) pushEvent(battle, { at: t, actor: actorKey, action: 'skill', skillName: name, text: name + ' 발동', berserkCutscene: scene });
        else {
            const sum = key => dealt.reduce((total, hit) => total + Number(hit[key] || 0), 0), hit = dealt.length === 1 ? dealt[0] : { ...dealt[0], damage: sum('damage'), hits: dealt.flatMap(part => part.hits || []), criticalCount: sum('criticalCount'), hitCount: sum('hitCount'), absorbed: sum('absorbed'), dodged: dealt.every(part => part.dodged),
                heal: sum('heal'), mpRecovery: sum('mpRecovery'), targetHeal: sum('targetHeal'), reflectedDamage: sum('reflectedDamage'), reflectedHits: dealt.flatMap(part => part.reflectedHits || []), selfDamage: sum('selfDamage'), triggeredEffectIds: combatEffects.unique(dealt.flatMap(part => part.triggeredEffectIds || [])) };
            pushEvent(battle, Object.assign({ at: t, actor: actorKey, action: 'skill', skillName: name, text: damageText(name, hit), berserkCutscene: scene }, hit));
        }
        return { ok: true };
    }
    const equipmentSkill = prepareEquipmentSkill(actor, skill, t, stats);
    const hpCost = ehyu.cost(stats, skill, actor.maxHp);
    const mpCost = hpCost != null ? 0 : stats.kino ? skillMpCost(actor, skill, t) : equipmentSkill.noMp ? 0 : Math.max(0, Math.round(skillMpCost(actor, skill, t) * Number(equipmentSkill.mpCostMul || 1)));
    if (hpCost != null) {
        if (!ehyu.spend(stats, actor.runtime, actor, hpCost, t, equipmentSkill.hpAfter, actor.maxHp)) return { ok: false, message: ehyu.insufficient };
    } else if (stats.kino) {
        if (!randoCharacters.spendMental(stats, actor.runtime, mpCost, t)) return { ok: false, message: actor.runtime.kino.exhausted ? '정신력이 30까지 회복될 때까지 전투불능 상태입니다.' : '정신력이 부족합니다.' };
    } else if (actor.mp < mpCost) return { ok: false, message: 'MP가 부족합니다.' };
    actor.runtime.equipment = equipmentSkill.state;
    if (hpCost == null && typeof equipmentSkill.hpAfter != 'undefined') actor.hp = Math.max(1, Number(equipmentSkill.hpAfter));
    actor.mp = stats.kino ? 0 : Math.max(0, actor.mp - mpCost);
    if (stats.kino || hpCost != null) Object.assign(stats, getLiveEquipmentStats(actor, t));
    if (name === '느억맘' && equipmentStage(actor, '어머니의 마음')) equipmentSkill.cooldownFlatReduction = Number(equipmentSkill.cooldownFlatReduction || 0) + equipmentStep(actor, '어머니의 마음', 10000, 5000);
    commitEquipmentSkillCooldown(actor, skill, equipmentSkill, t);
    berserk.gauge(stats, actor.runtime, actor.enteredAt, t, actor.snapshot.ultimateNames?.includes(name) ? 8 : 3);
    berserk.spendMp(actor.runtime, stats.kino ? 0 : mpCost, t);
    berserk.onSkill(actor.runtime, name, t);
    actor.skillCooldowns[name] = berserk.cooldown(actor.runtime, name, actor.skillCooldowns[name], t);
    gear181.skillUsed(stats, actor.runtime.equipment, actor, actor.skillCooldowns, name, key => actor.snapshot.ultimateNames?.includes(key), equipmentSkill.extra, t);
    actor.nextActionAt = t + actionCooldownMs(actor, false, t);
    // 건력 상태에서 다른 스킬을 쓰면 해제된다
    if (name != '건력' && actor.runtime.gunryeok) clearGunryeok(actor);

    let multiplier = value(0);
    const extra = Object.assign({ isSkill: true, skill, skillName: name, mpCost, combatStats: stats }, equipmentSkill.extra || {});
    activatePvpTcg(actor, target, extra, t);
    if (stats.wonyoddi && ['모드 전환', '원영적사고 모드 전환'].includes(name)) {
        if (equipmentSkill.shield) setShield(actor, equipmentSkill.shield, equipmentDurationMs(actor, 5), t, 'equipment:심해의 갑옷');
        const mode = randoCharacters.switchMode(stats, actor.runtime, actor.skillCooldowns, name, t);
        if (!stats.randoEquipment['존버의 미학']) {
            actor.nextActionAt = t + (actor.nextActionAt - t) * .70;
            if (actor.defendCooldownEnd > t) actor.defendCooldownEnd = t + (actor.defendCooldownEnd - t) * .70;
        }
        if (mode.shield) setShield(actor, mode.shield * (actor.corridorMirror ? 1 : PVP_HP_SCALE), 7000, t, 'awakening:워뇨띠');
        Object.assign(stats, getLiveEquipmentStats(actor, t));
        extra.modeSwitchDamage = true;
        extra.modeFixedDamage = mode.fixed;
        extra.skillName = name;
        markTriggeredEffect(extra, 'skill', name);
        if (mode.skillRate) markTriggeredEffect(extra, 'equipment', '가면 스위처');
        activatePvpTcg(actor, target, extra, t);
        if (stats.randoEquipment['존버의 미학']) markTriggeredEffect(extra, 'equipment', '존버의 미학');
        const raw = Math.round(stats.atk * mode.skillRate * (1 + Number(stats.afterSkill || 0) + Number(slotEffects.skillDamageBonus || 0)));
        const hit = raw || mode.fixed ? dealDamage(actor, target, raw, extra, t) : { damage: 0, triggeredEffectIds: extra.triggeredEffectIds };
        pushEvent(battle, Object.assign({ at: t, actor: actorKey, action: 'skill', skillName: name, text: mode.mode + ' 모드로 전환' + (hit.damage ? ' / 피해 ' + comma(hit.damage) : '') }, hit));
        return { ok: true };
    }
    if (name === '카스 살포') {
        multiplier *= randoCharacters.sprayDamageMultiplier(stats);
        randoCharacters.startSpray(stats, actor.runtime, value(1), 'pvp:' + target.name, t);
        if (stats.randoEquipment['박카스 스프레이']) markTriggeredEffect(extra, 'equipment', '박카스 스프레이');
    }
    if (name === '느억맘' && equipmentStage(actor, '어머니의 마음')) {
        ilionCards.excludeAll(actor.runtime, actor.skillCooldowns, equipmentStage(actor, '어머니의 마음'), t);
        Object.assign(stats, getLiveEquipmentStats(actor, t));
        extra.damageBonusMul = Number(extra.damageBonusMul || 0) + equipmentStep(actor, '어머니의 마음', .60, .20);
        markTriggeredEffect(extra, 'equipment', '어머니의 마음');
    }
    if (name === '헤즈업') {
        const drawn = ilionCards.draw(actor.runtime, actor.skillCooldowns, equipmentStage(actor, '무한홀덤덱'), equipmentStage(actor, '어머니의 마음'), t, undefined, slotEffects);
        Object.assign(stats, getLiveEquipmentStats(actor, t));
        const raw = stats.awakening?.effect === 'headsUpDamage' ? Math.round(stats.atk * stats.awakening.value * (1 + Number(stats.afterSkill || 0) + Number(slotEffects.skillDamageBonus || 0))) : 0;
        if (!raw) { extra.cardDamage = true; extra.dotAttack = true; }
        actor.nextActionAt = t + actionCooldownMs(actor, false, t);
        const hit = raw > 0 || actor.runtime.ilion.balanceHits > 0 ? dealDamage(actor, target, raw, extra, t) : { damage: 0 };
        pushEvent(battle, Object.assign({ at: t, actor: actorKey, action: 'skill', skillName: name, text: drawn.text + (hit.damage ? ' / 피해 ' + comma(hit.damage) : '') }, hit));
        return { ok: true };
    }
    extra.awakeningAttackKind = isUltimateSkill(actor, skill) ? 'ultimate' : 'skill';
    const skillEffectMeta = () => ({
        effectElement: extra.attackElement || rpgenius.resolveAttackElement(actor.snapshot.elementChain?.weapon, skill.element, stats, getLiveEquipmentStats(target, t)),
        triggeredEffectIds: combatEffects.unique(extra.triggeredEffectIds || [])
    });
    if (Number(equipmentSkill.shadowDamageRate || 0) > 0) extra.shadowDamageRate = Number(equipmentSkill.shadowDamageRate);
    if (Number(equipmentSkill.shield || 0) > 0) {
        const amount = setShield(actor, equipmentSkill.shield, equipmentDurationMs(actor, 5), t, 'equipment:심해의 갑옷');
        if (amount > 0) pushEvent(battle, Object.assign({ at: t, actor: actorKey, action: 'shield', skillName: name, shield: amount, text: '심해의 갑옷 — 보호막 ' + comma(amount) }, skillEffectMeta()));
    }

    if (name == '시벌론') {
        actor.runtime.sivalon = { until: t + Math.round(value(0) * 1000) };
        actor.runtime.sivalonCharge = 0;
        actor.nextActionAt = t; // 사용 즉시 일반 공격 가능
        pushEvent(battle, Object.assign({ at: t, actor: actorKey, action: 'skill', skillName: name, text: name + ' — 일반 공격 쿨타임 단축' }, skillEffectMeta()));
        return { ok: true };
    }
    if (name == '건력') {
        if (actor.runtime.gunryeok) {
            clearGunryeok(actor);
            pushEvent(battle, Object.assign({ at: t, actor: actorKey, action: 'skill', skillName: name, text: name + ' — 상태 해제' }, skillEffectMeta()));
            return { ok: true };
        }
        // 솔로와 동일: 최대 HP를 70% 봉인(실질 30%)하고 현재 HP를 그 위로 잘라낸다
        const sealed = Math.max(1, Math.round(actor.maxHp * 0.3));
        actor.runtime.gunryeok = { until: t + 60000, dmgReduce: value(0), atkBuff: value(1), maxHpBefore: actor.maxHp };
        actor.maxHp = sealed;
        actor.hp = Math.min(actor.hp, sealed);
        pushEvent(battle, Object.assign({ at: t, actor: actorKey, action: 'skill', skillName: name, text: name + ' — 상태 진입' }, skillEffectMeta()));
        return { ok: true };
    }
    if (name == '익테봇 소환') {
        actor.runtime.summon = {
            name: '익테봇',
            atkMul: value(1) * cardAwakening.summonMultiplier(stats),
            hp: Math.round(actor.maxHp * value(0) * cardAwakening.summonMultiplier(stats)),
            buff: 0,
            until: t + Math.round(20000 * (1 + Number(stats.summonDuration || 0))),
            nextAttackAt: t + SUMMON_TICK_MS['익테봇']
        };
        pushEvent(battle, Object.assign({ at: t, actor: actorKey, action: 'skill', skillName: name, text: name + ' — 소환 완료' }, skillEffectMeta()));
        return { ok: true };
    }
    if (name == '수나타 소환') {
        actor.runtime.summon = {
            name: '수나타',
            atkMul: value(0) * cardAwakening.summonMultiplier(stats),
            hp: null,
            buff: value(1),
            until: t + Math.round(45000 * (1 + Number(stats.summonDuration || 0))),
            nextAttackAt: t + SUMMON_TICK_MS['수나타']
        };
        pushEvent(battle, Object.assign({ at: t, actor: actorKey, action: 'skill', skillName: name, text: name + ' — 소환 완료' }, skillEffectMeta()));
        return { ok: true };
    }
    if (name == '유서새김') {
        const emoticonStage = applyPvpWillMark(actor, target, skill, stats, t);
        if (emoticonStage) markTriggeredEffect(extra, 'equipment', '흐음티콘');
        pushEvent(battle, Object.assign({ at: t, actor: actorKey, action: 'skill', skillName: name, text: name + ' — 표식 부여' }, skillEffectMeta()));
        return { ok: true };
    }
    if (name == '범인은 이 안에') {
        const hpCost = Math.floor(actor.hp * 0.1);
        actor.hp = Math.max(1, actor.hp - hpCost);
        const bloodOathStage = equipmentStage(actor, '피의 서약');
        if (bloodOathStage) equipmentRuntime(actor).culprit = {
            takenFinalDamage: equipmentStep(actor, '피의 서약', .12, .04),
            defReduction: equipmentStep(actor, '피의 서약', .15, .05),
            until: t + 10000
        };
        else actor.runtime.buffs.pntBuff = { value: value(0), until: t + 10000 };
        if (bloodOathStage) markTriggeredEffect(extra, 'equipment', '피의 서약');
        actor.runtime.buffs.nextFinalDamageBonus = { value: value(1), until: null };
        pushEvent(battle, Object.assign({ at: t, actor: actorKey, action: 'skill', skillName: name, selfDamage: hpCost, text: name + ' — 방어 관통 강화' }, skillEffectMeta()));
        return { ok: true };
    }

    if (name == '나인 멘스 모리스') {
        const stacks = Math.min(9, Number(actor.runtime.nmmStacks || 0));
        extra.awakeningStacks = stacks;
        const roseKnifeStage = equipmentStage(actor, '장미칼');
        const perStack = value(1) + (roseKnifeStage ? equipmentStep(actor, '장미칼', .06, .02) : 0);
        multiplier = value(0) * (1 + perStack * stacks);
        if (stacks >= 9) extra.defReductionBonus = Number(extra.defReductionBonus || 0) + 0.5;
        actor.runtime.nmmStacks = roseKnifeStage && stacks >= 9 ? 3 : 0;
        if (roseKnifeStage && stacks >= 9) markTriggeredEffect(extra, 'equipment', '장미칼');
    }
    if (name == '포커 못 하시네') {
        extra.hitCount = 9;
        extra.basicAttackSkill = true;
        extra.separateBasicAttackHits = true;
    }
    if (name == '비리') {
        extra.forceCritical = true;
        extra.basicAttackSkill = true;
    }
    if (name == '54버스트') extra.forceCritical = true;
    if (name == 'SUPER EASY' || name == 'KICK BACK') {
        extra.critChanceMul = stats.awakening && stats.awakening.effect === 'skillCritPenalty' ? 1 - stats.awakening.value : 0.5;
        extra.critMulBonus = value(1);
    }
    if (name == '청정수 투척' || name == '댄져') extra.pnt = Number(stats.pnt || 0) + value(1);
    if (name == '초특급한탕' && equipmentSkill.superJackpot) multiplier = value(1);
    if (name == '불사조') {
        extra.damageBonusMul = Number(extra.damageBonusMul || 0) + Number(stats.crit || 0) * 0.5;
        const prisonKey = equipmentStage(actor, '감옥열쇠');
        if (prisonKey) {
            extra.critChanceBonus = Number(extra.critChanceBonus || 0) + .10;
            extra.damageBonusMul = Number(extra.damageBonusMul || 0) + .30;
            markTriggeredEffect(extra, 'equipment', '감옥열쇠');
            if (equipmentStage(actor, '행운의 복주머니')) markTriggeredEffect(extra, 'equipment', '행운의 복주머니');
        }
        const until = t + (prisonKey ? (equipmentStage(actor, '행운의 복주머니') ? 11000 : 8000) : 6000);
        actor.runtime.buffs.receivedDamageMul = { value: 1.5, until: Math.max(until, Number(actor.runtime.buffs.receivedDamageMul?.until || 0)) };
    }
    if (name == '처형박수') {
        extra.damageBonusMul = Number(extra.damageBonusMul || 0) + Number(stats.crit || 0) * .5;
        actor.runtime.buffs.receivedDamageMul = { value: 1.5, until: Math.max(t + 12000, Number(actor.runtime.buffs.receivedDamageMul?.until || 0)) };
    }
    if (name == '수업끝') {
        extra.disableCritical = true;
        actor.runtime.buffs.receivedDamageReduction = { value: 0.3, until: t + 3000 };
    }
    if (name == '자인' && !equipmentStage(actor, '궁택토')) {
        actor.runtime.buffs.nextBasicDamageBonus = {
            value: value(1) + (equipmentStage(actor, '쿠루미의 힘이 깃든 지팡이') ? equipmentStep(actor, '쿠루미의 힘이 깃든 지팡이', .75, .25) : 0),
            until: null
        };
        if (equipmentStage(actor, '쿠루미의 힘이 깃든 지팡이')) markTriggeredEffect(extra, 'equipment', '쿠루미의 힘이 깃든 지팡이');
    }
    if (name == '유드 알레프') actor.runtime.buffs.nextSkillDamageBonus = { value: 0.10, until: null };
    if (name == '안면강타') actor.runtime.sivalonCharge = 5;

    let shieldAmount = 0;
    if (name == '글버지') shieldAmount = setShield(actor, actor.maxHp * value(1) * (1 + Number(stats.shieldEfficiency || 0)), 8000, t, 'skill:' + name);
    if (name == '피아스트') shieldAmount = setShield(actor, actor.maxMp * value(1) * (1 + Number(stats.shieldEfficiency || 0)), 8000, t, 'skill:' + name);
    if (name == '핫식스의정력') shieldAmount = setShield(actor, actor.maxHp * value(1) * (1 + Number(stats.shieldEfficiency || 0)), 12000, t, 'skill:' + name);
    if (name == '이어브피') shieldAmount = setShield(actor, actor.maxMp * value(1) * (1 + Number(stats.shieldEfficiency || 0)), 12000, t, 'skill:' + name);
    if (name == '감사합니다 친구야') {
        extra.disableCritical = true;
        actor.runtime.buffs.receivedDamageReduction = { value: 0.3, until: t + 10000 };
    }
    if (shieldAmount > 0) pushEvent(battle, Object.assign({ at: t, actor: actorKey, action: 'shield', skillName: name, shield: shieldAmount, text: name + ' — 보호막 ' + comma(shieldAmount) }, skillEffectMeta()));

    let nextSkillBonus = 0;
    if (!extra.basicAttackSkill && actor.runtime.buffs.nextSkillDamageBonus && name != '유드 알레프') {
        nextSkillBonus = Number(actor.runtime.buffs.nextSkillDamageBonus.value || 0);
        delete actor.runtime.buffs.nextSkillDamageBonus;
    }
    if (Number(stats.skillTrueDmg || 0) > 0) extra.skillTrueDmg = Number(stats.skillTrueDmg);
    const rawDamage = extra.basicAttackSkill
        ? Math.round(Number(stats.atk || 0) * multiplier * (1 + Number(stats.afterBasic || 0) + Number(slotEffects.basicDamageBonus || 0)))
        : Math.round(Number(stats.atk || 0) * multiplier * (1 + Number(stats.afterSkill || 0) + Number(slotEffects.skillDamageBonus || 0) + nextSkillBonus));
    if (name === '종말 유예') specterEcho.schedule(actor.runtime, target.name, rawDamage, t);
    if (extra.basicAttackSkill && hasSkill(actor, '나인 멘스 모리스')) extra.buildNmmStack = true;
    if (!extra.hitCount) extra.comboHitCount = rpgenius.getComboHitCount(stats);
    extra.attackUnitCount = extra.hitCount ? 1 : Math.max(1, Number(extra.comboHitCount || 1));
    prepareEquipmentAttack(actor, target, extra, t);
    const hit = dealDamage(actor, target, rawDamage, extra, t);
    finishEquipmentAttack(actor, hit, t);
    if (!hit.dodged && Number(extra.shadowDamageRate || 0) > 0 && Number(hit.damage || 0) > 0) {
        const state = equipmentRuntime(actor);
        if (!Array.isArray(state.shadowQueue)) state.shadowQueue = [];
        state.shadowQueue.push({ dueAt: t + 2000, damage: Math.max(1, Math.round(Number(hit.damage) * Number(extra.shadowDamageRate))) });
    }
    if (!hit.dodged && equipmentStage(actor, '해류를 거스르는 신발')) {
        const state = equipmentRuntime(actor);
        if (t >= Number(state.currentShoesReadyAt || 0)) {
            const cooldownEnd = Number(actor.skillCooldowns[name] || t);
            const reduction = Math.min(5000, Math.max(0, cooldownEnd - t) * .08);
            actor.skillCooldowns[name] = Math.max(t, cooldownEnd - reduction);
            const mpBeforeRecovery = actor.mp;
            actor.mp = Math.min(actor.maxMp, actor.mp + Math.max(1, Math.round(actor.maxMp * .03)));
            state.currentShoesReadyAt = t + equipmentCooldownMs(actor, 8);
            tcgEquipment.record(state, '해류를 거스르는 신발');
            tcgEquipment.outsideAttack(state, proc => activatePvpTcg(actor, target, proc, t));
            hit.mpRecovery = Number(hit.mpRecovery || 0) + Math.max(0, actor.mp - mpBeforeRecovery);
            hit.triggeredEffectIds = combatEffects.unique([].concat(hit.triggeredEffectIds || [], [
                combatEffects.id('equipment', '해류를 거스르는 신발'),
                combatEffects.id('combat', '쿨타임 감소'),
                combatEffects.id('combat', 'MP 회복')
            ]));
        }
    }
    pushEvent(battle, Object.assign({ at: t, actor: actorKey, action: 'skill', skillName: name, text: damageText(name, hit) }, hit));
    return { ok: true };
}

function applyPvpBerserkHits(battle, actorKey, hits, t) {
    const actor = battle[actorKey], target = battle[actorKey === 'me' ? 'opp' : 'me'];
    for (const effect of hits) {
        const hit = dealDamage(actor, target, Math.round(effect.rawDamage), { ...effect.extra, rageHit: true, isSkill: true, hitCount: 1, attackElement: effect.element, skillName: effect.label }, t);
        // 후속 타격은 시전자가 움직이지 않는 사건(tick)으로 보낸다. 이름('<스킬명> <cue>')으로 전투 화면이 장면을 찾는다.
        pushEvent(battle, { ...hit, at: t, actor: actorKey, action: 'tick', skillName: berserk.cueName(effect), text: damageText(berserk.cueName(effect), hit) });
    }
}

function doSummonTick(battle, actorKey, t) {
    const actor = battle[actorKey];
    const target = battle[actorKey == 'me' ? 'opp' : 'me'];
    const summon = actor.runtime.summon;
    summon.nextAttackAt = t + (SUMMON_TICK_MS[summon.name] || 5000);
    // 솔로 소환수 틱과 동일: 단일 타격, 장비 추가 피해 제외
    const raw = Math.max(1, Math.round(Number(getLiveEquipmentStats(actor, t).atk || 0) * Number(summon.atkMul || 0)));
    const extra = { isSkill: true, summonAttack: true, disableEquipmentBonusDamage: true, hitCount: 1 };
    const hit = dealDamage(actor, target, raw, extra, t);
    pushEvent(battle, Object.assign({ at: t, actor: actorKey, action: 'summon', skillName: summon.name, text: damageText(summon.name, hit) }, hit));
}

function doMarkTick(battle, markedKey, t) {
    const marked = battle[markedKey];
    const attackerKey = markedKey == 'me' ? 'opp' : 'me';
    const attacker = battle[attackerKey];
    const mark = marked.runtime.mark;
    mark.nextTickAt = t + MARK_TICK_MS;
    const extra = { dotAttack: true, summonAttack: true, disableEquipmentBonusDamage: true, hitCount: 1 };
    const hit = dealDamage(attacker, marked, Math.max(1, Number(mark.dot || 0)), extra, t);
    pushEvent(battle, Object.assign({ at: t, actor: attackerKey, action: 'dot', skillName: '유서새김', text: damageText('유서새김', hit) }, hit));
}

function doEquipmentBurnTick(battle, actorKey, t) {
    const actor = battle[actorKey];
    const target = battle[actorKey == 'me' ? 'opp' : 'me'];
    const state = equipmentRuntime(actor);
    const burn = state.burn;
    if (!burn) return;
    burn.nextTickAt = t + EQUIPMENT_DOT_TICK_MS;
    const extra = { dotAttack: true, disableCritical: true, disableEquipmentBonusDamage: true, hitCount: 1, attackElement: '화' };
    const hit = dealDamage(actor, target, Math.max(1, Number(burn.tickDamage || 0)), extra, t);
    pushEvent(battle, Object.assign({ at: t, actor: actorKey, action: 'dot', skillName: '화상', text: damageText('화상', hit) }, hit));
}

function doEquipmentBurnExpire(battle, actorKey, t) {
    const actor = battle[actorKey];
    const target = battle[actorKey == 'me' ? 'opp' : 'me'];
    const state = equipmentRuntime(actor);
    if (!state.burn || Number(state.burn.nextTickAt || 0) <= Number(state.burn.until || 0)) return;
    state.burn = null;
    if (target.hp <= 0 || equipmentSetCount(actor, '잿불의 장송곡') < 4) return;
    const raw = Math.max(1, Number(getLiveEquipmentStats(actor, t).atk || 0));
    const extra = { dotAttack: true, summonAttack: true, disableCritical: true, disableEquipmentBonusDamage: true, hitCount: 1, attackElement: '화' };
    const hit = dealDamage(actor, target, raw, extra, t);
    pushEvent(battle, Object.assign({ at: t, actor: actorKey, action: 'dot', skillName: '장송곡 폭발', text: damageText('장송곡 폭발', hit) }, hit));
}

function doEquipmentHellfireTick(battle, actorKey, t) {
    const actor = battle[actorKey];
    const target = battle[actorKey == 'me' ? 'opp' : 'me'];
    const state = equipmentRuntime(actor);
    const hellfire = state.hellfire;
    if (!hellfire) return;
    hellfire.nextTickAt = t + EQUIPMENT_DOT_TICK_MS;
    const hit = dealDamage(actor, target, Math.max(1, Number(hellfire.tickDamage || 0)), { dotAttack: true, disableCritical: true, disableEquipmentBonusDamage: true, hitCount: 1, attackElement: '화' }, t);
    pushEvent(battle, Object.assign({ at: t, actor: actorKey, action: 'dot', skillName: '겁화', text: damageText('겁화', hit) }, hit));
    if (t >= Number(hellfire.until || 0) || hellfire.nextTickAt > Number(hellfire.until || 0)) state.hellfire = null;
}

function doEquipmentShadowTick(battle, actorKey, t) {
    const actor = battle[actorKey];
    const target = battle[actorKey == 'me' ? 'opp' : 'me'];
    const state = equipmentRuntime(actor);
    const queue = Array.isArray(state.shadowQueue) ? state.shadowQueue : [];
    const index = queue.findIndex(entry => Number(entry && entry.dueAt || 0) <= t);
    if (index < 0) return;
    const shadow = queue.splice(index, 1)[0];
    const hit = dealDamage(actor, target, Math.max(1, Number(shadow.damage || 0)), { precalculatedDamage: true, dotAttack: true, disableEquipmentBonusDamage: true, hitCount: 1, attackElement: '암' }, t);
    pushEvent(battle, Object.assign({ at: t, actor: actorKey, action: 'dot', skillName: '그림자 공격', text: damageText('그림자 공격', hit) }, hit));
}

function doDragonRegenTick(battle, actorKey, t) {
    const actor = battle[actorKey];
    const state = equipmentRuntime(actor);
    const regen = state.dragonRegen;
    if (!regen) return;
    if (actor.hp <= 0) { state.dragonRegen = null; return; }
    const before = actor.hp;
    actor.hp = Math.min(actor.maxHp, actor.hp + Math.max(1, Math.round(actor.maxHp * .03 * (1 + Number(actor.snapshot.stats.recoveryEfficiency || 0)))));
    regen.ticksLeft = Number(regen.ticksLeft || 0) - 1;
    regen.nextTickAt = t + 1000;
    const healed = actor.hp - before;
    pushEvent(battle, { at: t, actor: actorKey, action: 'heal', heal: healed, text: '불굴 — HP +' + comma(healed) });
    if (regen.ticksLeft <= 0) state.dragonRegen = null;
}

function doEquipmentJudgment(battle, actorKey, t) {
    const actor = battle[actorKey];
    const target = battle[actorKey == 'me' ? 'opp' : 'me'];
    const state = equipmentRuntime(actor);
    const judgment = state.judgment;
    state.judgment = null;
    if (!judgment || Number(judgment.damage || 0) <= 0) return;
    const lightMultiplier = rpgenius.getElementDamageMultiplier('명', getLiveEquipmentStats(actor, t), getLiveEquipmentStats(target, t));
    const raw = Math.max(1, Math.round(Number(judgment.damage || 0) * .05 * lightMultiplier));
    const hit = dealDamage(actor, target, raw, { precalculatedDamage: true, dotAttack: true, disableEquipmentBonusDamage: true, hitCount: 1, attackElement: '명' }, t);
    pushEvent(battle, Object.assign({ at: t, actor: actorKey, action: 'dot', skillName: '천공 폭발', text: damageText('천공 폭발', hit) }, hit));
}

function doAiAction(battle, t) {
    const opp = battle.opp;
    if (getLiveEquipmentStats(opp, t).kino && opp.runtime.kino.exhausted) { opp.nextActionAt = t + 200; return; }
    const decision = evaluateRules(opp, battle.me, t);
    if (decision.action == 'defend') return doDefend(battle, 'opp', t);
    if (decision.action == 'skill') {
        const skill = findSideSkill(opp, decision.skillName);
        if (skill) {
            const result = doSkill(battle, 'opp', skill, t);
            if (!result || result.ok !== false) return result;
        }
    }
    return doBasicAttack(battle, 'opp', t);
}

// 시간순으로 처리해야 할 가장 이른 항목. 동시각 예약 효과는 양측 모두 해석한 뒤 KO를 판정하며,
// 예약 효과가 AI 행동과 같은 ms에 걸리면 플레이어 행동과 동일하게 기존 틱을 먼저 처리한다.
function nextDueItem(battle, limit) {
    const items = [];
    if (battle.opp.nextActionAt <= limit) items.push({ kind: 'action', side: 'opp', t: battle.opp.nextActionAt, order: 5 });
    ['me', 'opp'].forEach(key => {
        const rage = battle[key].runtime.rage;
        if (rage?.name) {
            const due = Math.min(rage.until, rage.nextTick || Infinity, rage.pending?.length ? rage.pendingAt : Infinity);
            if (due <= limit) items.push({ kind: 'berserk', side: key, t: due, order: 2 });
        }
        const echo = battle[key].runtime.specterEchoes?.[0];
        if (echo && echo.due <= limit) items.push({ kind: 'specterEcho', side: key, t: echo.due, order: 2 });
        const spray = battle[key].runtime.kino?.dot;
        if (spray && spray.nextAt <= limit) items.push({ kind: 'kinoSpray', side: key, t: spray.nextAt, order: 2 });
        if (battle[key].snapshot.stats.ilion) {
            const drawAt = ilionCards.autoDrawAt(battle[key].runtime, equipmentStage(battle[key], '무한홀덤덱'), battle[key].enteredAt);
            if (drawAt != null && drawAt <= limit) items.push({ kind: 'ilionDraw', side: key, t: drawAt, order: 0 });
        }
        const summon = battle[key].runtime.summon;
        if (summon && summon.nextAttackAt <= limit && summon.nextAttackAt <= Number(summon.until || 0)) {
            items.push({ kind: 'summon', side: key, t: summon.nextAttackAt, order: 1 });
        }
        const mark = battle[key].runtime.mark;
        if (mark && mark.nextTickAt <= limit && mark.nextTickAt <= Number(mark.until || 0)) {
            items.push({ kind: 'mark', side: key, t: mark.nextTickAt, order: 2 });
        }
        const equipment = equipmentRuntime(battle[key]);
        const burn = equipment.burn;
        if (burn && burn.nextTickAt <= limit && burn.nextTickAt <= Number(burn.until || 0)) {
            items.push({ kind: 'burn', side: key, t: burn.nextTickAt, order: 3 });
        } else if (burn && Number(burn.nextTickAt || 0) > Number(burn.until || 0) && Number(burn.until || 0) <= limit) {
            items.push({ kind: 'burnExpire', side: key, t: Number(burn.until || 0), order: 3 });
        }
        const hellfire = equipment.hellfire;
        if (hellfire && hellfire.nextTickAt <= limit && hellfire.nextTickAt <= Number(hellfire.until || 0)) {
            items.push({ kind: 'hellfire', side: key, t: hellfire.nextTickAt, order: 3 });
        }
        const shadow = Array.isArray(equipment.shadowQueue)
            ? equipment.shadowQueue.reduce((found, entry) => !found || Number(entry.dueAt || 0) < Number(found.dueAt || 0) ? entry : found, null)
            : null;
        if (shadow && Number(shadow.dueAt || 0) <= limit) items.push({ kind: 'shadow', side: key, t: Number(shadow.dueAt), order: 3 });
        const dragonRegen = equipment.dragonRegen;
        if (dragonRegen && Number(dragonRegen.ticksLeft || 0) > 0 && Number(dragonRegen.nextTickAt || 0) <= limit) {
            items.push({ kind: 'dragonRegen', side: key, t: Number(dragonRegen.nextTickAt), order: 0 });
        }
        const judgment = equipment.judgment;
        if (judgment && Number(judgment.until || 0) <= limit) {
            items.push({ kind: 'judgment', side: key, t: Number(judgment.until || 0), order: 4 });
        }
    });
    if (items.length == 0) return null;
    items.sort((a, b) => a.t - b.t || a.order - b.order);
    return items[0];
}

function doKinoSprayTick(battle, actorKey, t) {
    const actor = battle[actorKey], target = battle[actorKey === 'me' ? 'opp' : 'me'];
    const stats = getLiveEquipmentStats(actor, t), rate = actor.runtime.kino.dot.rate;
    const ticks = randoCharacters.sprayTicks(stats, actor.runtime, 'pvp:' + target.name, t);
    for (let i = 0; i < ticks; i++) {
        const extra = { hitCount: 1, dotAttack: true, summonAttack: true, disableCritical: true, disableEquipmentBonusDamage: true, triggeredEffectIds: ['skill:카스 살포'] };
        const hit = dealDamage(actor, target, Math.round(stats.atk * rate * (1 + Number(stats.dotDamage || 0))), extra, t);
        pushEvent(battle, Object.assign({ at: t, actor: actorKey, action: 'dot', skillName: '카스 살포', text: damageText('카스 살포 지속 피해', hit) }, hit));
    }
}

function doIlionDrawTick(battle, actorKey, t) {
    const actor = battle[actorKey], target = battle[actorKey === 'me' ? 'opp' : 'me'];
    const drawn = ilionCards.tick(actor.runtime, actor.skillCooldowns, equipmentStage(actor, '무한홀덤덱'),
        equipmentStage(actor, '어머니의 마음'), actor.enteredAt, t, undefined, actor.snapshot.slotEffects);
    if (!drawn) return;
    const equipmentState = equipmentRuntime(actor);
    tcgEquipment.record(equipmentState, '무한홀덤덱');
    tcgEquipment.outsideAttack(equipmentState, extra => activatePvpTcg(actor, target, extra, t));
    const extra = { cardDamage: true, dotAttack: true, disableEquipmentBonusDamage: true, triggeredEffectIds: ['equipment:무한홀덤덱'] };
    const hit = actor.runtime.ilion.balanceHits > 0 ? dealDamage(actor, target, 0, extra, t) : { damage: 0, triggeredEffectIds: extra.triggeredEffectIds };
    pushEvent(battle, Object.assign({ at: t, actor: actorKey, action: 'skill', skillName: '헤즈업', text: '[무한홀덤덱] ' + drawn.text + (hit.damage ? ' / 균형 피해 ' + comma(hit.damage) : '') }, hit));
}

function checkKo(user, battle, t) {
    if (battle.me.hp <= 0) {
        pushEvent(battle, { at: t, actor: 'me', action: 'ko', text: battle.me.name + ' 전투 불능' });
        finishBattle(user, battle, 'lose', 'ko', t);
        return true;
    }
    if (battle.opp.hp <= 0) {
        pushEvent(battle, { at: t, actor: 'opp', action: 'ko', text: battle.opp.name + ' 전투 불능' });
        finishBattle(user, battle, 'win', 'ko', t);
        return true;
    }
    return false;
}

function resolveTimeout(user, battle) {
    const t = battle.endsAt;
    const myRatio = battle.me.hp / Math.max(1, battle.me.maxHp);
    const oppRatio = battle.opp.hp / Math.max(1, battle.opp.maxHp);
    const outcome = myRatio > oppRatio ? 'win' : 'lose';
    const winner = outcome == 'win' ? battle.me.name : battle.opp.name;
    pushEvent(battle, { at: t, actor: outcome == 'win' ? 'me' : 'opp', action: 'timeout', text: '제한 시간 종료 — ' + winner + ' 판정승' });
    finishBattle(user, battle, outcome, 'timeout', t);
}

// 전투 읽기/행동 전에 항상 호출. 밀린 시간을 결정적으로 따라잡는다.
function advanceBattle(user, nowMs) {
    const state = ensurePvpState(user);
    const battle = state.battle;
    if (!battle) return null;
    const t0 = Number(nowMs != null ? nowMs : now());
    if (battle.phase == 'ended') {
        battle.lastAdvancedAt = t0;
        return battle;
    }
    if (battle.phase == 'countdown') {
        if (t0 < battle.startedAt) {
            battle.lastAdvancedAt = t0;
            return battle;
        }
        battle.phase = 'fight';
        pushEvent(battle, { at: battle.startedAt, actor: 'me', action: 'start', text: '전투 시작' });
    }
    let steps = 0;
    while (battle.phase == 'fight' && steps++ < ADVANCE_STEP_LIMIT) {
        const item = nextDueItem(battle, t0);
        if (!item || item.t >= battle.endsAt) break;
        expireStates(battle, item.t);
        if (item.kind === 'berserk') {
            const side = battle[item.side], target = battle[item.side === 'me' ? 'opp' : 'me'];
            applyPvpBerserkHits(battle, item.side, berserk.ticks(getLiveEquipmentStats(side, item.t), side.runtime, target.name, item.t), item.t);
        }
        if (item.kind === 'ilionDraw') doIlionDrawTick(battle, item.side, item.t);
        else if (item.kind === 'specterEcho') {
            const actor = battle[item.side], target = battle[item.side === 'me' ? 'opp' : 'me'];
            applyPvpBerserkHits(battle, item.side, specterEcho.take(actor.runtime, target.name, item.t), item.t);
        }
        else if (item.kind === 'kinoSpray') doKinoSprayTick(battle, item.side, item.t);
        else if (item.kind == 'action') doAiAction(battle, item.t);
        else if (item.kind == 'summon') doSummonTick(battle, item.side, item.t);
        else if (item.kind == 'mark') doMarkTick(battle, item.side, item.t);
        else if (item.kind == 'burn') doEquipmentBurnTick(battle, item.side, item.t);
        else if (item.kind == 'burnExpire') doEquipmentBurnExpire(battle, item.side, item.t);
        else if (item.kind == 'hellfire') doEquipmentHellfireTick(battle, item.side, item.t);
        else if (item.kind == 'shadow') doEquipmentShadowTick(battle, item.side, item.t);
        else if (item.kind == 'dragonRegen') doDragonRegenTick(battle, item.side, item.t);
        else doEquipmentJudgment(battle, item.side, item.t);
        const nextAtSameTime = item.kind == 'action' ? null : nextDueItem(battle, t0);
        const deferKoForSimultaneousEffect = !!(nextAtSameTime && nextAtSameTime.kind != 'action' && nextAtSameTime.t == item.t);
        if (!deferKoForSimultaneousEffect && checkKo(user, battle, item.t)) {
            battle.lastAdvancedAt = t0;
            return battle;
        }
    }
    if (battle.phase == 'fight') {
        expireStates(battle, Math.min(t0, battle.endsAt));
        if (t0 >= battle.endsAt) resolveTimeout(user, battle);
    }
    battle.lastAdvancedAt = t0;
    return battle;
}

function playerActionGuard(user, t) {
    const battle = user.pvp.battle;
    if (!battle || battle.phase == 'ended') return { error: '진행 중인 전투가 없습니다.' };
    if (battle.phase == 'countdown') return { error: '전투 시작 전입니다.' };
    if (getLiveEquipmentStats(battle.me, t).kino && battle.me.runtime.kino.exhausted) return { error: '정신력이 30까지 회복될 때까지 전투불능 상태입니다.' };
    if (t < battle.me.nextActionAt) return { error: '아직 행동할 수 없습니다.' };
    return { battle };
}

function playerAttack(user) {
    const t = now();
    advanceBattle(user, t);
    const guard = playerActionGuard(user, t);
    if (guard.error) return { ok: false, message: guard.error, battle: buildBattleView(user, -1) };
    const battle = guard.battle;
    expireStates(battle, t);
    const result = doBasicAttack(battle, 'me', t);
    if (result?.ok === false) return { ok: false, message: result.message, battle: buildBattleView(user, -1) };
    checkKo(user, battle, t);
    return { ok: true, message: '', battle: buildBattleView(user, -1) };
}

function activateGearWord(user, word) {
    const t = now(), battle = advanceBattle(user, t);
    if (battle?.phase !== 'fight' || battle.me.hp <= 0) return [];
    const side = battle.me;
    const state = equipmentRuntime(side);
    const activated = gear181.chat(word, getLiveEquipmentStats(side, t), state, side, t);
    if (state.tcgSources?.length) tcgEquipment.outsideAttack(state, extra => activatePvpTcg(side, battle.opp, extra, t));
    return activated;
}

function playerSkill(user, skillName) {
    const t = now();
    advanceBattle(user, t);
    const guard = playerActionGuard(user, t);
    if (guard.error) return { ok: false, message: guard.error, battle: buildBattleView(user, -1) };
    const battle = guard.battle;
    expireStates(battle, t);
    const skill = findSideSkill(battle.me, skillName);
    if (!skill) return { ok: false, message: '사용할 수 없는 스킬입니다.', battle: buildBattleView(user, -1) };
    if (skill !== berserk.definition(battle.me.snapshot.stats.berserkCard) && Number(battle.me.skillCooldowns[skill.name] || 0) > t) return { ok: false, message: '스킬 쿨타임입니다.', battle: buildBattleView(user, -1) };
    if (skill.name == '시벌론' && Number(battle.me.runtime.sivalonCharge || 0) < 5) {
        return { ok: false, message: '일반 공격을 5회 사용해야 시벌론을 사용할 수 있습니다.', battle: buildBattleView(user, -1) };
    }
    const skillResult = doSkill(battle, 'me', skill, t);
    if (skillResult && skillResult.ok === false) return { ok: false, message: skillResult.message, battle: buildBattleView(user, -1) };
    checkKo(user, battle, t);
    return { ok: true, message: '', battle: buildBattleView(user, -1) };
}

function playerDefend(user) {
    const t = now();
    advanceBattle(user, t);
    const guard = playerActionGuard(user, t);
    if (guard.error) return { ok: false, message: guard.error, battle: buildBattleView(user, -1) };
    if (!defendUsable(guard.battle.me, t)) return { ok: false, message: '방어 쿨타임입니다.', battle: buildBattleView(user, -1) };
    doDefend(guard.battle, 'me', t);
    return { ok: true, message: '', battle: buildBattleView(user, -1) };
}

function forfeit(user) {
    const t = now();
    advanceBattle(user, t);
    const battle = user.pvp.battle;
    if (!battle) return { ok: false, message: '진행 중인 전투가 없습니다.', battle: null };
    if (battle.phase == 'ended') return { ok: true, battle: buildBattleView(user, -1) };
    pushEvent(battle, { at: t, actor: 'me', action: 'forfeit', text: battle.me.name + ' 전투 포기' });
    finishBattle(user, battle, 'lose', 'forfeit', t);
    return { ok: true, battle: buildBattleView(user, -1) };
}

function closeBattle(user) {
    const state = ensurePvpState(user);
    if (state.battle && state.battle.phase == 'ended') state.battle = null;
    return { ok: true };
}

// ===== 레이팅 =====

function eloDelta(winnerRating, loserRating) {
    const expected = 1 / (1 + Math.pow(10, (Number(loserRating) - Number(winnerRating)) / 400));
    return Math.max(1, Math.round(ELO_K * (1 - expected)));
}

function cachedRating(name, fallback) {
    const entry = ladderCache.entries.find(item => item.name == name);
    return entry ? Number(entry.rating) : Number(fallback);
}

// 같은 이름의 슬롯이 여럿일 수 있으므로(추가 플레이 재대결) 아직 대결하지 않은 슬롯을 우선 찾는다
function findOpenSlot(state, opponentName) {
    return (state.daily.opponents || []).find(entry => entry && entry.name == opponentName && !entry.result) || null;
}

// 플레이 보상: 승패 무관하게 전투 1회 종료마다 표에서 1개 지급. 아이템 데이터가 없으면 지급하지 않는다.
function grantPlayReward(user) {
    const items = rpgenius.getDataCache('Item', []);
    const roll = Math.random();
    let sum = 0;
    let entry = PLAY_REWARD_TABLE[PLAY_REWARD_TABLE.length - 1];
    for (const candidate of PLAY_REWARD_TABLE) {
        sum += candidate.chance;
        if (roll < sum) { entry = candidate; break; }
    }
    const pool = entry.pick(items);
    if (pool.length == 0) return null;
    const item = pool[randomInt(0, pool.length - 1)];
    const itemId = items.indexOf(item);
    if (itemId < 0) return null;
    const reward = rpgenius.grantItemReward(user, itemId, 1);
    const assets = injected.getItemAssets ? injected.getItemAssets(item) : {};
    return { ...reward, name: reward.converted ? reward.name : item.name, iconUrl: assets && assets.iconUrl || null, frameUrl: assets && assets.frameUrl || null };
}

function finishBattle(user, battle, outcome, reason, t) {
    if (battle.phase === 'ended') return;
    const state = ensurePvpState(user);
    battle.phase = 'ended';
    const myRating = Number(state.rating || RATING_START);
    const oppRating = cachedRating(battle.opponent, battle.opp.rating);
    const delta = outcome == 'win' ? eloDelta(myRating, oppRating) : eloDelta(oppRating, myRating);
    const myDelta = outcome == 'win' ? delta : -delta;
    const oppDelta = -myDelta;
    const ratingAfter = Math.max(0, myRating + myDelta);
    state.rating = ratingAfter;
    if (outcome == 'win') state.wins = Number(state.wins || 0) + 1;
    else state.losses = Number(state.losses || 0) + 1;
    // 퀘스트: PVP 전투/승리 목표 진행 (finishBattle 이후 호출부의 user.save 흐름으로 저장)
    if (typeof rpgenius.recordQuestEvent == 'function') rpgenius.recordQuestEvent(user, 'pvp', { win: outcome == 'win' });
    const oppRatingAfter = Math.max(0, oppRating + oppDelta);
    battle.result = {
        outcome, reason,
        ratingBefore: myRating,
        ratingAfter,
        ratingDelta: ratingAfter - myRating,
        oppRatingBefore: oppRating,
        oppRatingAfter,
        oppRatingDelta: oppRatingAfter - oppRating,
        endedAt: t,
        reward: null
    };
    const slot = findOpenSlot(state, battle.opponent);
    if (slot) {
        slot.result = outcome;
        slot.ratingDelta = battle.result.ratingDelta;
        slot.rating = oppRatingAfter; // 방어측 레이팅 변화를 상대 목록에도 바로 반영
        slot.foughtAt = t;
    }
    const reward = grantPlayReward(user);
    battle.result.reward = reward;
    const fightingGem = rpgenius.rollAwakeningGemDrop(user, '투지의 보석', 0.05);
    if (fightingGem) {
        const item = rpgenius.getDataCache('Item', [])[fightingGem.itemId];
        const assets = injected.getItemAssets ? injected.getItemAssets(item) : {};
        battle.result.bonusReward = { ...fightingGem, ...assets };
    }
    if (slot) slot.reward = reward ? reward.name : null;
    pushHistory(user, { at: t, opponent: battle.opponent, role: 'attack', result: outcome, ratingDelta: battle.result.ratingDelta, reason, reward: reward ? reward.name : null });
    patchLadderEntry(user.name, state);
    // 방어측(상대) 레이팅/전적은 상대 계정 큐에서 갱신한다 (서로의 큐를 기다리며 교착되지 않도록 대기하지 않는다).
    propagateOpponentResult(battle, t).catch(e => console.error('pvp 방어측 레이팅 반영 실패 (' + battle.opponent + '):', e && e.message || e));
}

// 방어측 레이팅 반영: 상대 레코드를 새로 읽어 ∓Δ 적용 + 방어 전적 기록 + 저장
async function propagateOpponentResult(battle, t) {
    const oppName = battle.opponent;
    const delta = Number(battle.result.oppRatingDelta || 0);
    const result = battle.result.outcome == 'win' ? 'lose' : 'win';
    const applyToOpponent = async () => {
        const target = await rpgenius.getRPGUserByName(oppName);
        if (!target) throw new Error('상대 유저를 찾을 수 없습니다.');
        const state = ensurePvpState(target);
        state.rating = Math.max(0, Number(state.rating || RATING_START) + delta);
        if (result == 'win') state.wins = Number(state.wins || 0) + 1;
        else state.losses = Number(state.losses || 0) + 1;
        pushHistory(target, { at: t, opponent: battle.me.name, role: 'defense', result, ratingDelta: delta, reason: battle.result.reason });
        await target.save();
        patchLadderEntry(oppName, state);
    };
    const seed = battle.opp.userId != null ? { id: battle.opp.userId, name: oppName } : await rpgenius.getRPGUserByName(oppName);
    if (!seed) throw new Error('상대 유저를 찾을 수 없습니다.');
    await rpgenius.enqueueFieldAction(seed, applyToOpponent);
}

// ===== 매칭 / 랭킹 캐시 =====

let ladderCache = { at: 0, entries: [] };
let ladderLoading = null; // 동시 요청이 getAllRPGUsers를 중복 호출하지 않도록 진행 중인 빌드를 공유

function patchLadderEntry(name, state) {
    const entry = ladderCache.entries.find(item => item.name == name);
    if (!entry) return;
    entry.rating = Number(state.rating || RATING_START);
    entry.wins = Number(state.wins || 0);
    entry.losses = Number(state.losses || 0);
}

function ladderDisplay(user) {
    const deck = resolveDefenseDeck(user);
    const card = injected.serializeCard ? injected.serializeCard(deck.mainCard, user) : null;
    return {
        cardName: card && card.name || '',
        cardFormatted: card && card.formatted || '',
        cardImageUrl: card && card.imageUrl || null,
        cardIconUrl: card && card.iconUrl || null,
        cardStar: card ? Number(card.star || 0) : 0,
        cardType: card && card.type || '일반',
        cardSkin: card && card.skin || '',
        spriteUrl: injected.getCharacterSprite ? injected.getCharacterSprite(card) : null
    };
}

async function getLadder(force) {
    if (!force && ladderCache.entries.length > 0 && now() - ladderCache.at < LADDER_TTL_MS) return ladderCache.entries;
    if (ladderLoading) return ladderLoading;
    ladderLoading = (async () => {
        const users = await rpgenius.getAllRPGUsers();
        const entries = users
            .filter(user => user && user.name && user.main_card && typeof user.main_card.id != 'undefined')
            .map(user => Object.assign({
                name: user.name,
                accountId: user.accountId || user.id,
                level: Number(user.level || 1),
                rating: readRating(user),
                wins: Number(user.pvp && user.pvp.wins || 0),
                losses: Number(user.pvp && user.pvp.losses || 0)
            }, ladderDisplay(user)));
        ladderCache = { at: now(), entries };
        return entries;
    })();
    try {
        return await ladderLoading;
    } finally {
        ladderLoading = null;
    }
}

function getRanking(ladder) {
    return ladder.slice()
        .sort((a, b) => b.rating - a.rating || b.wins - a.wins || a.name.localeCompare(b.name, 'ko-KR'))
        .slice(0, 3)
        .map((entry, index) => ({
            rank: index + 1,
            name: entry.name,
            level: entry.level,
            rating: entry.rating,
            wins: entry.wins,
            losses: entry.losses,
            cardName: entry.cardName,
            cardImageUrl: entry.cardImageUrl
        }));
}

function opponentSlot(entry, kind) {
    return {
        name: entry.name,
        level: entry.level,
        rating: entry.rating,
        cardName: entry.cardName,
        cardFormatted: entry.cardFormatted,
        cardImageUrl: entry.cardImageUrl,
        cardIconUrl: entry.cardIconUrl,
        cardStar: entry.cardStar,
        cardType: entry.cardType,
        cardSkin: entry.cardSkin,
        spriteUrl: entry.spriteUrl || null,
        kind,
        result: null,
        ratingDelta: 0,
        foughtAt: null
    };
}

// kinds 순서대로 상대를 뽑는다. 풀이 작으면 뽑히는 수가 줄어들 뿐 중복은 없다.
function pickOpponents(user, ladder, kinds, excludeNames) {
    const myRating = readRating(user);
    const exclude = new Set(excludeNames);
    exclude.add(user.name);
    const pool = ladder.filter(entry => !exclude.has(entry.name) && entry.accountId !== (user.accountId || user.id));
    const picked = [];
    const remaining = () => pool.filter(entry => picked.indexOf(entry) < 0);
    const nearPool = pool.slice().sort((a, b) =>
        Math.abs(a.rating - myRating) - Math.abs(b.rating - myRating) || a.name.localeCompare(b.name, 'ko-KR')).slice(0, 10);
    const result = [];
    kinds.forEach(kind => {
        let candidates;
        if (kind == 'near') candidates = nearPool.filter(entry => picked.indexOf(entry) < 0);
        else if (kind == 'higher') candidates = remaining().filter(entry => entry.rating > myRating);
        else candidates = remaining();
        if (kind == 'higher' && candidates.length == 0) {
            candidates = remaining().sort((a, b) => b.rating - a.rating).slice(0, 1);
        }
        if (candidates.length == 0) return;
        const entry = candidates[randomInt(0, candidates.length - 1)];
        picked.push(entry);
        result.push(opponentSlot(entry, kind));
    });
    return result;
}

function generateOpponents(user, ladder, keepSlots) {
    const fought = (user.pvp.daily.opponents || []).filter(slot => slot && slot.result).map(slot => slot.name);
    const kept = (keepSlots || []).filter(Boolean).map(slot => slot.name);
    return pickOpponents(user, ladder, OPPONENT_KINDS, fought.concat(kept));
}

// 오늘 자 상태 보정 (필요할 때만 상대 목록 생성). 저장이 필요하면 true를 돌려준다.
async function ensureDaily(user) {
    const hadState = !!(user.pvp && user.pvp.daily);
    const previousDate = user.pvp && user.pvp.daily && user.pvp.daily.date;
    const state = ensurePvpState(user);
    let changed = !hadState || previousDate != state.daily.date;
    if (state.daily.opponents.length == 0) {
        const rolled = generateOpponents(user, await getLadder(false), []);
        if (rolled.length > 0) {
            state.daily.opponents = rolled;
            changed = true;
        }
    }
    return changed;
}

async function refreshOpponents(user) {
    const state = ensurePvpState(user);
    if (Number(state.daily.refreshUsed || 0) >= DAILY_REFRESH_MAX) return { ok: false, message: '새로고침 횟수를 모두 사용했습니다.' };
    const slots = state.daily.opponents || [];
    const keep = slots.filter(slot => slot && slot.result);
    if (slots.length == 0 || keep.length == slots.length) return { ok: false, message: '새로고침할 상대가 없습니다.' };
    const kinds = slots.filter(slot => !slot || !slot.result).map(slot => slot.kind || 'random');
    const rolled = pickOpponents(user, await getLadder(false), kinds, keep.map(slot => slot.name));
    let index = 0;
    state.daily.opponents = slots.map(slot => (slot && slot.result) ? slot : (rolled[index++] || null)).filter(Boolean);
    state.daily.refreshUsed = Number(state.daily.refreshUsed || 0) + 1;
    return { ok: true, message: '오늘의 상대를 새로 뽑았습니다.', daily: buildDailyView(user) };
}

function getExtraPlayCost(user) {
    return rpgenius.isBlessingActive(user, 'divine', now()) ? 0 : EXTRA_PLAY_COST;
}

// 추가 플레이: 신성한 유생의 축복이 없으면 가넷을 내고 상대 슬롯 1개를 추가한다.
async function buyExtraPlay(user) {
    const state = ensurePvpState(user);
    const cost = getExtraPlayCost(user);
    if (Number(state.daily.extraUsed || 0) >= EXTRA_PLAY_MAX) return { ok: false, message: '오늘의 추가 플레이 횟수를 모두 사용했습니다.' };
    if (Number(user.garnet || 0) < cost) return { ok: false, message: '가넷이 부족합니다. (' + cost + '가넷 필요)' };
    const open = (state.daily.opponents || []).filter(slot => slot && !slot.result).map(slot => slot.name);
    const rolled = pickOpponents(user, await getLadder(false), ['near'], open);
    if (rolled.length == 0) return { ok: false, message: '추가로 매칭할 상대가 없습니다.' };
    rolled[0].kind = 'extra';
    user.garnet = Number(user.garnet || 0) - cost;
    state.daily.opponents.push(rolled[0]);
    state.daily.extraUsed = Number(state.daily.extraUsed || 0) + 1;
    return { ok: true, message: cost > 0 ? '추가 상대가 매칭되었습니다. (가넷 -' + cost + ')' : '추가 상대가 매칭되었습니다. (축복 무료)', daily: buildDailyView(user), garnet: Number(user.garnet || 0) };
}

// ===== 전투 시작 =====

async function startBattle(user, opponentName) {
    if (user.field?.paradise) return { ok: false, message: '낙원 탐험을 마친 후 이용해주세요.' };
    const state = ensurePvpState(user);
    await ensureDaily(user);
    advanceBattle(user); // 방치된 전투는 시간 초과로 먼저 정리한다
    if (state.battle && state.battle.phase != 'ended') return { ok: false, message: '이미 진행 중인 전투가 있습니다.' };
    const listed = (state.daily.opponents || []).some(entry => entry && entry.name == opponentName);
    if (!listed) return { ok: false, message: '오늘의 상대 목록에 없는 상대입니다.' };
    if (!findOpenSlot(state, opponentName)) return { ok: false, message: '이미 대결한 상대입니다.' };
    if (!user.main_card || typeof user.main_card.id == 'undefined') return { ok: false, message: '메인 카드를 먼저 장착해주세요.' };
    const opponent = await rpgenius.getRPGUserByName(opponentName);
    if (!opponent) return { ok: false, message: '상대를 찾을 수 없습니다.' };
    if ((opponent.accountId || opponent.id) === (user.accountId || user.id)) return { ok: false, message: '같은 계정의 캐릭터와는 대결할 수 없습니다.' };
    const oppDeck = resolveDefenseDeck(opponent);
    if (!oppDeck.mainCard || typeof oppDeck.mainCard.id == 'undefined') return { ok: false, message: '상대의 방어 덱이 준비되지 않았습니다.' };
    const t = now();
    const me = makeSide(user, buildSideSnapshot(user, equippedDeck(user)), null);
    const opp = makeSide(opponent, buildSideSnapshot(opponent, oppDeck), oppDeck.rules);
    const startedAt = t + COUNTDOWN_MS;
    // 시작 시 모든 행동을 최대 쿨타임 상태로 둔다: 일반 행동 3초, 방어 10초, 스킬은 각자 쿨타임(최대 60초)
    [me, opp].forEach(side => {
        side.enteredAt = startedAt;
        side.nextActionAt = startedAt + ACTION_COOLDOWN_MAX_MS;
        side.defendCooldownEnd = startedAt + DEFEND_COOLDOWN_MS;
        sideSkills(side).forEach(skill => {
            side.skillCooldowns[skill.name] = startedAt + Math.min(START_COOLDOWN_CAP_MS, Math.round(skillCooldownMs(side, skill)));
        });
    });
    state.battle = {
        id: 'pvp' + t.toString(36) + Math.random().toString(36).slice(2, 8),
        opponent: opponentName,
        createdAt: t,
        startedAt,
        endsAt: startedAt + BATTLE_LIMIT_MS,
        phase: 'countdown',
        seq: 0,
        lastAdvancedAt: t,
        me,
        opp,
        events: [],
        result: null
    };
    return { ok: true, message: '', battle: buildBattleView(user, -1) };
}

// ===== 뷰 =====

function buffViews(side) {
    const labels = {
        receivedDamageReduction: '피해 감소',
        receivedDamageMul: '받는 피해 증가',
        pntBuff: '방어 관통',
        nextBasicDamageBonus: '다음 일반 공격 강화',
        nextSkillDamageBonus: '다음 스킬 강화',
        nextDamageReduction: '다음 피해 감소',
        nextFinalDamageBonus: '다음 공격 최종 피해'
    };
    const views = Object.keys(side.runtime.buffs).map(key => ({ name: labels[key] || key, until: Number(side.runtime.buffs[key].until || 0) }));
    if (side.runtime.gunryeok) views.push({ name: '건력', until: Number(side.runtime.gunryeok.until || 0) });
    if (side.runtime.sivalon) views.push({ name: '시벌론', until: Number(side.runtime.sivalon.until || 0) });
    const equipment = equipmentRuntime(side);
    const equipmentLabels = {
        manaBurnAttackBuff: '마나번 · 공격', manaBurnElementBuff: '마나번 · 속성',
        manaBurnCritBuff: '마나번 · 치명타', manaBurnExtraBuff: '마나번 · 추가 피해',
        encoreBuff: '앵콜', bloodHatBuff: '핏빛 모자', coinBuff: '일레이나의 동전',
        liberationBuff: '해방의 열쇠', ultimatumHatBuff: '최후통첩 모자',
        destinyDiceBuff: '운명의 주사위', judgeDiceBuff: '심판의 주사위',
        cleanWaterBuff: '정수 필터망', deepWaterAttackBuff: '심해 수속성 강화',
        darkAttackBuff: '심연 암속성 강화', blackEchoShoesBuff: '검은 잔향',
        fortuneExtraDamage: '행운의 복주머니', culprit: '피의 서약', abyssBuff: '심연', hellfireRage: '업화'
    };
    Object.keys(equipmentLabels).forEach(key => {
        const buff = equipment[key];
        if (buff && Number(buff.until || 0) > now()) views.push({ name: equipmentLabels[key], until: Number(buff.until) });
    });
    if (equipment.judgment) views.push({ name: '천공의 심판', until: Number(equipment.judgment.until || 0) });
    if (equipment.burn) views.push({ name: '상대 화상', until: Number(equipment.burn.until || 0) });
    if (equipment.hellfire) views.push({ name: '상대 겁화', until: Number(equipment.hellfire.until || 0) });
    if (Number(equipment.deepNextBasic || 0) > 0) views.push({ name: '다음 일반 공격 · 심해', until: 0 });
    if (Number(equipment.dropoutStacks || 0) > 0) views.push({ name: '중퇴 ' + Math.min(4, Number(equipment.dropoutStacks)) + '중첩', until: 0 });
    if (equipment.trueBeom) views.push({ name: '진정한 범부', until: 0 });
    if (Array.isArray(equipment.shadowQueue) && equipment.shadowQueue.length > 0) views.push({ name: '그림자 공격 대기', until: Number(equipment.shadowQueue[0].dueAt || 0) });
    if ((equipmentStage(side, '판테온 레거시') || equipmentStage(side, '리턴즈파겜')) && Number(equipment.attackCount || 0) >= 0) {
        const order = equipmentStage(side, '리턴즈파겜') ? ((Number(equipment.attackCount || 0) + 1) % 3) + 1 : (Number(equipment.attackCount || 0) % 3) + 1;
        views.push({ name: '다음 공격 순서 ' + order, until: 0 });
    }
    views.push(...ilionCards.views(side.runtime, now()).map(card => ({ name: card.label, until: card.active ? card.until : 0 })));
    return views;
}

function buildSideView(side) {
    const display = side.snapshot.display || {};
    const meta = {};
    (display.skillsMeta || []).forEach(entry => { meta[entry.name] = entry; });
    return {
        ...randoCharacters.view(getLiveEquipmentStats(side, now()), side.runtime),
        name: side.name,
        level: side.level,
        rating: side.rating,
        attackOrder: equipmentStage(side, '판테온 레거시') || equipmentStage(side, '리턴즈파겜') ? ((Number(equipmentRuntime(side).attackCount || 0) + (equipmentStage(side, '리턴즈파겜') ? 1 : 0)) % 3) + 1 : null,
        hp: side.hp,
        maxHp: side.maxHp,
        mp: side.mp,
        maxMp: side.maxMp,
        shield: Number(side.shield && side.shield.amount || 0),
        defending: isDefending(side, now()),
        defendUntil: Number(side.defendUntil || 0),
        defendCooldownEnd: Number(side.defendCooldownEnd || 0),
        nextActionAt: Number(side.nextActionAt || 0),
        cardName: display.cardName || '',
        cardFormatted: display.cardFormatted || '',
        cardImageUrl: display.cardImageUrl || null,
        cardIconUrl: display.cardIconUrl || null,
        cardStar: Number(display.cardStar || 0),
        cardType: display.cardType || '일반',
        cardSkin: display.cardSkin || '',
        spriteUrl: display.spriteUrl || null,
        skills: sideSkills(side).map(skill => ({
            name: skill.name,
            element: skill.element || null,
            mpCost: ehyu.cost(side.snapshot.stats, skill, side.maxHp) ?? skillMpCost(side, skill),
            resourceLabel: side.snapshot.stats.ehyu || skill.hp_rate ? 'HP' : side.snapshot.stats.kino ? '정신력' : 'MP',
            ...(skill === berserk.definition(side.snapshot.stats.berserkCard) ? { rage: berserk.gauge(side.snapshot.stats, side.runtime, side.enteredAt, now()) } : {}),
            cooldownEnd: Number(side.skillCooldowns[skill.name] || 0),
            cooltimeText: meta[skill.name] && meta[skill.name].cooltimeText || '',
            descLines: meta[skill.name] && meta[skill.name].descLines || []
        })),
        buffs: buffViews(side),
        summon: side.runtime.summon ? { name: side.runtime.summon.name, until: Number(side.runtime.summon.until || 0), hp: side.runtime.summon.hp } : null,
        mark: side.runtime.mark ? { until: Number(side.runtime.mark.until || 0) } : null
    };
}

function buildBattleView(user, since) {
    const battle = user.pvp && user.pvp.battle;
    if (!battle) return { ok: true, serverNow: now(), active: false, battle: null };
    const from = Number.isFinite(Number(since)) ? Number(since) : -1;
    return {
        ok: true,
        serverNow: now(),
        active: true,
        phase: battle.phase,
        id: battle.id,
        startedAt: battle.startedAt,
        endsAt: battle.endsAt,
        seq: battle.seq,
        me: buildSideView(battle.me),
        opp: buildSideView(battle.opp),
        events: battle.events.filter(event => event.seq > from),
        result: battle.result ? {
            outcome: battle.result.outcome,
            reason: battle.result.reason,
            ratingBefore: battle.result.ratingBefore,
            ratingAfter: battle.result.ratingAfter,
            ratingDelta: battle.result.ratingDelta,
            oppRatingBefore: battle.result.oppRatingBefore,
            oppRatingAfter: battle.result.oppRatingAfter,
            oppRatingDelta: battle.result.oppRatingDelta,
            reward: battle.result.reward || null,
            bonusReward: battle.result.bonusReward || null
        } : null
    };
}

function buildDailyView(user) {
    const daily = user.pvp.daily;
    const battlesUsed = (daily.opponents || []).filter(slot => slot && slot.result).length;
    const refreshUsed = Number(daily.refreshUsed || 0);
    const extraUsed = Number(daily.extraUsed || 0);
    const extraCost = getExtraPlayCost(user);
    return {
        date: daily.date,
        battlesUsed,
        battlesMax: DAILY_BATTLE_MAX + extraUsed,
        refreshUsed,
        refreshMax: DAILY_REFRESH_MAX,
        canRefresh: refreshUsed < DAILY_REFRESH_MAX && (daily.opponents || []).some(slot => slot && !slot.result),
        extraUsed,
        extraMax: EXTRA_PLAY_MAX,
        extraCost,
        extraFree: extraCost === 0,
        canBuyExtra: extraUsed < EXTRA_PLAY_MAX,
        opponents: (daily.opponents || []).map(slot => ({
            name: slot.name,
            level: slot.level,
            rating: slot.rating,
            cardName: slot.cardName,
            cardFormatted: slot.cardFormatted,
            cardImageUrl: slot.cardImageUrl,
            cardIconUrl: slot.cardIconUrl,
            cardStar: slot.cardStar,
            cardType: slot.cardType,
            spriteUrl: slot.spriteUrl || null,
            kind: slot.kind,
            result: slot.result,
            ratingDelta: Number(slot.ratingDelta || 0),
            reward: slot.reward || null
        }))
    };
}

function cardView(card, user) {
    if (!card) return null;
    const serialized = injected.serializeCard ? injected.serializeCard(card, user) : null;
    if (!serialized) return null;
    return Object.assign({}, serialized, { sig: rpgenius.cardPresetSignature(card) });
}

function buildDefenseView(user) {
    const deck = resolveDefenseDeck(user);
    const maxSlots = user.accountId ? 5 : Number(user.maxCardSlot || 5);
    const slotCards = [];
    const slots = user.accountId ? rpgenius.getCharacterSlots({ ...user, main_card: deck.mainCard }, deck.slotCharacterLinks) : null;
    for (let i = 0; i < maxSlots; i++) {
        const member = slots?.[i]?.member;
        slotCards.push(slots ? member ? { ...cardView(member.main_card, rpgenius.getCharacterStore().hydrate(member)),
            slotCharacterId: member.id, slotCharacterName: member.name, slotCharacterLevel: member.level } : null : cardView(deck.cardSlot[i] || null, user));
    }
    return {
        useEquipped: deck.useEquipped,
        valid: deck.valid,
        maxSlots,
        mainCard: cardView(deck.mainCard, user),
        slotCards,
        characterSlots: !!user.accountId,
        rules: deck.rules,
        skills: rpgenius.getMainCardSkills({ main_card: deck.mainCard }).map(entry => ({ name: entry.skill.name }))
    };
}

function buildCardList(user) {
    const cards = [];
    if (user.main_card && typeof user.main_card.id != 'undefined') {
        const view = cardView(user.main_card, user);
        if (view) cards.push(Object.assign(view, { location: 'main' }));
    }
    (user.accountId ? [] : Array.isArray(user.card_slot) ? user.card_slot : []).forEach(card => {
        const view = cardView(card, user);
        if (view) cards.push(Object.assign(view, { location: 'slot' }));
    });
    (user.inventory && Array.isArray(user.inventory.card) ? user.inventory.card : []).forEach(card => {
        const view = cardView(card, user);
        if (view) cards.push(Object.assign(view, { location: 'inventory' }));
    });
    if (user.accountId) for (const member of rpgenius.getCharacterStore().members(user)) {
        if (member.id === user.id || member.need_character_card_select || !member.main_card) continue;
        const view = cardView(member.main_card, rpgenius.getCharacterStore().hydrate(member));
        if (view) cards.push({ ...view, location: 'characterSlot', slotCharacterId: member.id,
            slotCharacterName: member.name, slotCharacterLevel: member.level });
    }
    return cards;
}

async function buildPvpOverview(user) {
    const state = ensurePvpState(user);
    await ensureDaily(user);
    const ladder = await getLadder(false);
    const ranking = getRanking(ladder);
    const myRank = ranking.find(entry => entry.name == user.name);
    const mainCard = injected.serializeCard ? injected.serializeCard(user.main_card, user) : null;
    const battle = state.battle;
    return {
        ok: true,
        serverNow: now(),
        me: {
            name: user.name,
            level: Number(user.level || 1),
            rating: Number(state.rating || RATING_START),
            wins: Number(state.wins || 0),
            losses: Number(state.losses || 0),
            rank: myRank ? myRank.rank : null,
            garnet: Number(user.garnet || 0),
            mainCard: mainCard ? {
                name: mainCard.name,
                formatted: mainCard.formatted,
                imageUrl: mainCard.imageUrl,
                iconUrl: mainCard.iconUrl,
                star: Number(mainCard.star || 0),
                type: mainCard.type,
                spriteUrl: injected.getCharacterSprite ? injected.getCharacterSprite(mainCard) : null
            } : null
        },
        daily: buildDailyView(user),
        defense: buildDefenseView(user),
        cards: buildCardList(user),
        ranking,
        history: (state.history || []).map(entry => ({
            at: Number(entry.at || 0),
            opponent: entry.opponent,
            role: entry.role,
            result: entry.result,
            ratingDelta: Number(entry.ratingDelta || 0),
            reason: entry.reason,
            reward: entry.reward || null
        })),
        battle: battle ? {
            active: battle.phase != 'ended',
            phase: battle.phase,
            opponent: battle.opponent,
            opponentCardImageUrl: battle.opp.snapshot.display && battle.opp.snapshot.display.cardImageUrl || null
        } : null
    };
}

// 회랑의 거울은 PVP의 스킬·패시브 AI를 재사용한다. 랭킹·일일 횟수·PVP 보상은 생성하지 않는다.
function resolveSideHp(side, stats, nextHp, t) {
    nextHp = berserk.survive(side.runtime, nextHp, t);
    if (!side.corridorMirror) return rpgenius.resolveAwakeningHp(side.name, stats, side.hp, nextHp, t);
    const survival = side.runtime.awakeningSurvival || (side.runtime.awakeningSurvival = {});
    return cardAwakening.resolveSurvival(stats.awakening, survival, side.hp, nextHp, t, false);
}
function createCorridorMirror(user) {
    const corridor = require('./paradise');
    const side = makeSide(user, buildSideSnapshot(user, equippedDeck(user)), DEFAULT_RULES);
    side.name = '거울 속의 ' + user.name;
    side.maxHp = side.hp = Number(side.snapshot.stats.hp);
    side.enteredAt = Date.now();
    side.nextActionAt = side.enteredAt + corridor.enemyAttackInterval('mirror');
    for (const { skill } of rpgenius.getUltimateSkills(user)) side.skillCooldowns[skill.name] = side.enteredAt + corridor.ULTIMATE_START_COOLDOWN_MS;
    side.corridorMirror = true;
    return side;
}
function getCorridorMirrorStats(side) { return getLiveEquipmentStats(side, Date.now()); }
function corridorMirrorReflection(side, damage, t = Date.now()) {
    const stats = getLiveEquipmentStats(side, t);
    side.hp = resolveSideHp(side, stats, Math.max(0, side.hp - damage), t);
    return side.hp;
}
function corridorMirrorHit(side, user, damage, extra) {
    const resources = require('./paradise').getResources(user);
    const t = Date.now(); expireSide(side, t);
    // 방어/보호막/피해 반사 등은 기존 PVP 방어 파이프라인으로 처리한다. 공격은 솔로 엔진이 이미 계산했다.
    const actor = makeSide(user, { stats: { hp: Number(resources.hp), mp: 0, atk: 0 }, slotEffects: {}, skillIndexes: [], equipment: { entries: [], setCounts: {} }, passiveIds: [], elementChain: {} }, null);
    actor.hp = actor.maxHp = Number(resources.hp); actor.enteredAt = t;
    const result = dealDamage(actor, side, damage, { precalculatedDamage: true, disableEquipmentBonusDamage: true, summonAttack: !!extra.summonAttack, dotAttack: !!extra.dotAttack }, t);
    return { ...result, hp: side.hp, reflectedDamage: Math.max(0, Number(resources.hp) - actor.hp) };
}
function corridorMirrorTurn(side, user, stats, hp, receiveDamage, t = Date.now()) {
    const resources = require('./paradise').getResources(user);
    const before = JSON.stringify(side);
    side.corridorMirror = true;
    // 이전 저장 형식의 0 타이머를 실제 전투 시작 시각으로 옮긴다.
    if (!side.nextActionAt) side.nextActionAt = side.enteredAt || t;
    const target = makeSide(user, buildSideSnapshot(user, equippedDeck(user)), null);
    target.snapshot.stats = structuredClone(stats);
    const beforeHp = Number(resources.hp);
    target.maxHp = stats.hp; target.hp = beforeHp; target.maxMp = stats.mp; target.mp = Number(resources.mp);
    // 플레이어의 보호막·가시·회랑 부활은 필드 엔진이 타격마다 처리한다.
    target.snapshot.passiveIds = [];
    if (receiveDamage) target.corridorReceiveDamage = (damage, count, at, extra) => {
        const received = receiveDamage(damage, count, at, extra);
        target.hp = Number(resources.hp); target.mp = Number(resources.mp);
        return received;
    };
    target.enteredAt = t;
    if (side.corridorTargetRuntime) target.runtime = side.corridorTargetRuntime;
    side.hp = hp;
    const battle = { me: target, opp: side, seq: 0, events: [] };
    for (let step = 0; step < ADVANCE_STEP_LIMIT && target.hp > 0 && side.hp > 0; step++) {
        const item = nextDueItem(battle, t);
        if (!item) break;
        expireStates(battle, item.t);
        if (item.kind === 'berserk') {
            const side = battle[item.side], target = battle[item.side === 'me' ? 'opp' : 'me'];
            applyPvpBerserkHits(battle, item.side, berserk.ticks(getLiveEquipmentStats(side, item.t), side.runtime, target.name, item.t), item.t);
        }
        if (item.kind === 'ilionDraw') doIlionDrawTick(battle, item.side, item.t);
        else if (item.kind === 'specterEcho') {
            const actor = battle[item.side], target = battle[item.side === 'me' ? 'opp' : 'me'];
            applyPvpBerserkHits(battle, item.side, specterEcho.take(actor.runtime, target.name, item.t), item.t);
        }
        else if (item.kind === 'kinoSpray') doKinoSprayTick(battle, item.side, item.t);
        else if (item.kind === 'action') {
            doAiAction(battle, item.t);
            side.nextActionAt = item.t + require('./paradise').enemyAttackInterval('mirror');
        }
        else if (item.kind === 'summon') doSummonTick(battle, item.side, item.t);
        else if (item.kind === 'mark') doMarkTick(battle, item.side, item.t);
        else if (item.kind === 'burn') doEquipmentBurnTick(battle, item.side, item.t);
        else if (item.kind === 'burnExpire') doEquipmentBurnExpire(battle, item.side, item.t);
        else if (item.kind === 'hellfire') doEquipmentHellfireTick(battle, item.side, item.t);
        else if (item.kind === 'shadow') doEquipmentShadowTick(battle, item.side, item.t);
        else if (item.kind === 'dragonRegen') doDragonRegenTick(battle, item.side, item.t);
        else if (item.kind === 'judgment') doEquipmentJudgment(battle, item.side, item.t);
    }
    expireStates(battle, t);
    side.corridorTargetRuntime = target.runtime;
    return { changed: battle.events.length > 0 || before !== JSON.stringify(side), events: battle.events,
        damage: Math.max(0, beforeHp - target.hp), hp: side.hp, maxHp: side.maxHp, mp: side.mp, maxMp: side.maxMp,
        messages: battle.events.filter(e => e.actor === 'opp').map(e => e.text).filter(Boolean) };
}

module.exports = {
    createCorridorMirror, corridorMirrorTurn, getCorridorMirrorStats, corridorMirrorHit, corridorMirrorReflection,
    configure,
    ensurePvpState,
    ensureDaily,
    resolveDefenseDeck,
    validateDefensePayload,
    saveDefense,
    buildSideSnapshot,
    evaluateRules,
    startBattle,
    advanceBattle,
    playerAttack,
    playerSkill, activateGearWord,
    playerDefend,
    forfeit,
    closeBattle,
    finishBattle,
    eloDelta,
    getLadder,
    generateOpponents,
    refreshOpponents,
    getExtraPlayCost,
    buyExtraPlay,
    buildBattleView,
    buildPvpOverview,
    DEFAULT_RULES,
    __setNow
};
