'use strict'

const { createHash } = require('node:crypto')
const { setImmediate: yieldTurn } = require('node:timers/promises')
const path = require('node:path')

function characterId(user) {
  return createHash('sha256').update(String(user.id)).digest('hex').slice(0, 24)
}

const SLOTS = { weapon: '무기', hat: '모자', armor: '갑옷', pants: '하의', shoes: '신발', support: '보조 장비', accessory: '장신구', artifact: '아티팩트' }
const NAMES = {
  atk: '공격력', hp: '체력', def: '방어력', mp: 'MP', pnt: '방어 관통력', crit: '치명타 확률', critMul: '치명타 피해',
  critDef: '치명타 저항', cmb: '연격 확률', maxCmb: '최대 추가 연격', avd: '회피율', gold: '골드 획득량',
  plusGold: '처치당 추가 골드', exp: '경험치 획득량', itemDropChance: '아이템 드롭률', potion: '포션 효과',
  finalDamage: '최종 피해', damageBonus: '피해량', extraDamage: '추가 피해', takenDamage: '받는 피해',
  afterBasic: '일반 공격 피해', afterSkill: '스킬 피해', eliteDmg: '엘리트 피해', bossDmg: '보스 피해',
  attackBuffEfficiency: '공격력 버프 효과', shieldEfficiency: '보호막 효과', recoveryEfficiency: '회복 효과',
  atkDefReduce: '공격 시 방어력 감소', skillTrueDmg: '스킬 고정 피해', mpReduce: 'MP 소모 감소',
  comboCritMul: '연격 치명타 피해', comboDamage: '연격 피해', comboLastCritMul: '마지막 연격 치명타 피해',
  allElementAtk: '모든 속성 강화', allElementRes: '모든 속성 저항', fireAtk: '화속성 강화', waterAtk: '수속성 강화',
  lightAtk: '명속성 강화', darkAtk: '암속성 강화', lightRes: '명속성 저항', darkRes: '암속성 저항',
  fireRes: '화속성 저항', waterRes: '수속성 저항', elementalExtraDamage: '속성 추가 피해', lightFinalDamage: '명속성 최종 피해',
  nonElementDamage: '무속성 피해', critLightBonus: '치명타 명속성 추가 피해', nonCritLightBonus: '비치명 명속성 추가 피해',
  ultimateDamage: '궁극기 피해', dotDamage: '지속 피해', waldolandDmg: '월도랜드 추가 피해', '000': '000 발동률',
  skillCooldown: '스킬 재사용 시간', cooldown: '재사용 시간 감소', mental: '정신력'
}
const FLAT = new Set(['atk', 'def', 'pnt', 'mp', 'hp', 'plusGold', 'atkDefReduce', 'maxCmb', 'skillTrueDmg',
  'allElementAtk', 'allElementRes', 'fireAtk', 'waterAtk', 'lightAtk', 'darkAtk', 'lightRes', 'darkRes', 'fireRes', 'waterRes',
  'mental', 'mentalRegen', 'mentalCostReduction', 'mentalMax', 'ilionDeckSize'])
const FORMS = { basic: '일반', job: '전직', awake: '각성', berserk: '광폭' }
const UNIQUE = { finalDamage: '최종 피해', crit: '치명타 확률', recovery: '회복 및 보호막 효과', defense: '받는 피해 감소', drop: '아이템 드롭률' }
const rounded = n => Math.round(n * 1e8) / 1e8
const pct = n => rounded(Number(n || 0) * 100)
const probability = n => Math.min(1, Math.max(0, Number(n || 0)))
const usable = u => !u.need_character_card_select && Number.isInteger(u.main_card?.id)
const gearId = (slot, id) => 'gear:' + slot + ':' + id

function field(id, name, raw, isPercent, max) {
  const key = id.split('.').at(-1)
  const ms = key === 'skillCooldown'
  const seconds = ms || ['actionCooldownFlat', 'ilionCardDuration'].includes(key)
  const value = seconds ? Number(raw) / (ms ? 1000 : 1) : isPercent ? pct(raw) : Number(raw)
  const upper = max ?? (isPercent ? 1000 : 1000000)
  return { id, name, value, unit: seconds ? '초' : isPercent ? '%' : '', step: isPercent || seconds ? 0.1 : 1,
    min: Math.min(value, ms ? -60 : 0), max: Math.max(value, upper) }
}

function statFields(data) {
  const fields = []
  for (const group of ['stat', 'plusStat']) {
    const stats = data?.[group] || {}
    const keys = group === 'stat' ? new Set([...Object.keys(stats), 'atk', 'hp', 'def']) : Object.keys(stats)
    for (const key of keys) {
      if (!Object.hasOwn(NAMES, key) || typeof (stats[key] ?? 0) !== 'number') continue
      const percent = group === 'plusStat' ? key !== 'maxCmb' : !FLAT.has(key)
      const name = group === 'plusStat' && key === 'pnt' ? '방어력 감소율'
        : NAMES[key] + (group === 'plusStat' && FLAT.has(key) && percent ? ' 보너스' : '')
      fields.push(field(group + '.' + key, name, stats[key] ?? 0, percent, key === 'maxCmb' ? 5 : undefined))
    }
  }
  return fields
}

function rateField(id, passives) {
  if (![0, 1].includes(id)) return []
  const passive = passives[id]
  return [field('passive.rate', passive.name + ' 발동률', passive.format[0].base, true, 100)]
}

function slotKey(card, effect) {
  const form = Object.keys(FORMS).find(k => FORMS[k] === card.type)
  return 'slot.' + (form && form !== 'basic' ? form + '.' : '') + effect.effect
}

function cardFields(rpg, id, baseStats) {
  const fields = ['atk', 'hp', 'def', 'mp', 'pnt', 'crit', 'critMul'].map(k => {
    const f = field('base.' + k, '기초 ' + NAMES[k] + ' 가산', 0, !FLAT.has(k))
    const lowest = Math.min(...baseStats.map(s => Number(s[k] || 0)))
    const floor = ['hp', 'atk', 'critMul'].includes(k) ? 1 : 0
    f.min = Math.min(0, FLAT.has(k) ? floor - lowest : pct(floor - lowest))
    return f
  })
  for (const type of Object.values(FORMS)) {
    const card = { id, type, star: 4 }
    for (const effect of rpg.getCardSlotEffectDefinitions(card)) {
      const key = slotKey(card, effect)
      if (fields.some(f => f.id === key)) continue
      const base = rpg.getSlotEffectValueAtStar(effect, 4)
      const title = [type, '5성', effect.name || NAMES[effect.effect] || effect.effect].join(' ')
      fields.push(field(key, title, base, !FLAT.has(effect.effect), effect.effect === 'maxCmb' ? 5 : undefined))
    }
  }
  return fields
}

function catalog({ rpg, defs, gameRoot }) {
  const passives = rpg.getEquipmentPassives()
  const options = require(path.join(gameRoot, 'unique_avatar.js')).OPTIONS
  const baseStats = defs.BaseStat || require(path.join(gameRoot, 'DB', 'RPGenius', 'BaseStat.json'))
  const objects = []
  for (const [slot, category] of Object.entries(SLOTS)) {
    ;(defs.Equipment[slot] || []).forEach((data, index) => {
      if (!data?.name) return
      const fields = statFields(data).concat(rateField(data.passive_id, passives))
      objects.push({ id: gearId(slot, index), kind: 'gear', name: data.name, category,
        description: String(data.desc || ''), fields, equipped: 0, owned: 0,
        canSwap: slot !== 'accessory' && slot !== 'artifact' })
    })
  }
  const fashionKeys = new Set()
  defs.Fashion.forEach((data, index) => {
    if (!data?.name) return
    // Cosmetic variants can have identical names and compatible cards.
    // getCardStatFashion selects the first matching definition.
    const key = JSON.stringify([data.name, data.primary_card])
    if (fashionKeys.has(key)) return
    fashionKeys.add(key)
    const fields = statFields(data.option)
    if (data.uniqueSeries === 1) {
      for (const o of options) fields.push(field('unique.' + o.id, '선택 ' + UNIQUE[o.id],
        Math.abs(Object.values(o.stats)[0]), true, 100))
    }
    objects.push({ id: 'avatar:' + index, kind: 'avatar', name: data.name,
      category: (data.uniqueSeries === 1 ? '유니크 ' : '') + '아바타', description: String(data.desc || ''),
      fields, equipped: 0, owned: 0, canSwap: true })
  })
  defs.CharacterCards.forEach((data, index) => {
    if (!data?.name) return
    objects.push({ id: 'card:' + index, kind: 'card', name: data.name, category: '캐릭터 카드',
      description: '기초 능력치는 성급별 기본값에 더합니다. 슬롯 수치는 5성 기준이며 상위 성급에도 같은 차이를 적용합니다.',
      fields: cardFields(rpg, index, baseStats), equipped: 0 })
  })
  for (const id of [0, 1]) {
    const p = passives[id]
    const description = p.desc.replace(/\$\{(\d+)\}/g, (_, n) => {
      const f = p.format[Number(n) - 1]
      return f.type === 'flat' ? f.base : pct(f.base) + '%'
    })
    objects.push({ id: 'passive:' + id, kind: 'passive', name: p.name,
      category: '장비 패시브', description, fields: rateField(id, passives), equipped: 0 })
  }
  return objects
}

function townOf(user) {
  // Same conditions as calculateTownCombatPower. Even a read may normalize the
  // character, grant a title locally or assign IDs to legacy avatar copies.
  return structuredClone({ ...user, field: null, paradise: null, pvp: null, battleCryPotion: null,
    cocktail: null, hp: undefined, mp: undefined })
}

function equipped(user) {
  const refs = []
  for (const slot of Object.keys(SLOTS)) {
    const value = user.equipments?.[slot]
    const entries = slot === 'accessory' ? Object.values(value || {}) : [value]
    for (const e of entries) if (e?.id != null) refs.push({ slot, equip: e })
  }
  return refs
}

function activeAvatar(rpg, town) {
  const card = town.main_card
  const data = rpg.getCardStatFashion(card)
  if (!data || Number(card.star || 0) < Number(data.requireStar || 0)) return null
  if (data.uniqueSeries === 1 && !rpg.hasAvatar(town, data.name)) return null
  return data
}

function activeCopy(rpg, town, name) {
  const card = town.main_card
  return rpg.findUserAvatar(town, name, card.statSkin ? card.statAvatarId : card.avatarId)
}

// getAllRPGUsers returns detached characters, but linked cards normally refer
// to other live accounts. Capture them before yielding to the game loop.
function roster(ctx) {
  return ctx.roster ??= ctx.users.map(user => ({
    user,
    links: {
      slotCards: structuredClone(ctx.rpg.getCharacterSlotCards(user)),
      linkedLevel: ctx.rpg.getLinkedCharacterLevelSum(user)
    }
  }))
}

function calculate(rpg, town, preview) {
  const slots = rpg.calculateCardSlotEffects(town, preview)
  const stats = rpg.calculateUserStats(town, undefined, { ...preview, slots })
  const cp = rpg.calculateCombatPower(town, stats, slots, preview)
  const summary = {
    power: cp.total, attack: stats.atk, hp: stats.hp, defense: stats.def, pen: stats.pnt,
    crit: pct(stats.crit), drop: pct((stats.itemDropChance || 0) + (slots.itemDropChance || 0)),
    finalDamage: pct(stats.finalDamage), mp: stats.mp, critDamage: pct(stats.critMul),
    damage: pct((1 + (stats.damageBonus || 0)) * (1 + (slots.damageBonus || 0)) - 1), combo: pct(stats.cmb),
    goldBonus: pct((stats.gold || 0) + (slots.goldBonus || 0) + (town.jobPrestige === true ? 0.05 : 0)),
    penetrationRate: pct((stats.pntPercent || 0) + (slots.defReduction || 0)),
    takenDamage: pct(stats.takenDamage), recovery: pct(stats.recoveryEfficiency), shield: pct(stats.shieldEfficiency)
  }
  return { stats, slots, summary }
}

async function snapshot(ctx) {
  const { rpg, defs } = ctx
  const objects = catalog(ctx)
  const byId = new Map(objects.map(o => [o.id, o]))
  const avatars = new Map(objects.filter(o => o.kind === 'avatar').map(o => [o.name, o.id]))
  const characters = []
  const digest = createHash('sha256')
  const count = (ids, key) => {
    for (const id of new Set(ids)) {
      const object = byId.get(id)
      if (object) object[key]++
    }
  }
  const members = roster(ctx).sort((a, b) => String(a.user.id).localeCompare(String(b.user.id)))
  for (const { user, links } of members) {
    if (characters.length && characters.length % 8 === 0) await yieldTurn()
    const town = townOf(user)
    const valid = usable(town)
    const main = town.main_card
    const avatar = valid && activeAvatar(rpg, town)
    const refs = equipped(town)
    const worn = refs.map(({slot, equip}) => gearId(slot, equip.id))
    const cards = valid ? [main, ...links.slotCards].filter(Boolean) : []
    count([...worn, avatars.get(avatar?.name), ...cards.map(card => 'card:' + card.id),
      ...Array.from(rpg.getEquippedPassiveIds(town), id => 'passive:' + id)], 'equipped')
    count([...worn, avatars.get(avatar?.name), ...(town.inventory?.equipment || []).filter(Boolean).map(e => gearId(e.type, e.id)),
      ...(town.avatars || []).map(a => avatars.get(a?.name))], 'owned')
    const id = characterId(user)
    const weapon = town.equipments?.weapon
    const char = { id, name: String(user.name || ''), level: Number(town.level || 1),
      card: valid ? String(defs.CharacterCards[main.id]?.name || '') : '', stars: valid ? Number(main.star || 0) + 1 : 0,
      form: valid ? main.type || '일반' : '', avatar: avatar?.name || '', gear: defs.Equipment.weapon[weapon?.id]?.name || '',
      gearLevel: Number(weapon?.level || 0), gearIds: worn, cardIds: cards.map(c => 'card:' + c.id),
      power: null, attack: null, hp: null, defense: null }
    if (valid) {
      const { stats, slots, summary } = calculate(rpg, town, links)
      Object.assign(char, summary)
      digest.update(JSON.stringify([id, cards, refs, town.avatars, stats, slots]))
    }
    characters.push(char)
  }
  return { objects, characters, revision: digest.digest('hex') }
}

function invalid(message) {
  throw Object.assign(new Error(message), { status: 400 })
}

function patchValues(item, patch) {
  if (!item) invalid('대상을 다시 선택해 주세요.')
  if (patch.mode !== 'edit' && !(patch.mode === 'swap' && item.canSwap)) invalid('이 대상에는 적용할 수 없는 방식입니다.')
  if (!patch.values || typeof patch.values !== 'object' || Array.isArray(patch.values)) invalid('변경할 값을 확인해 주세요.')
  const fields = new Map(item.fields.map(f => [f.id, f]))
  const changes = new Map()
  for (const [key, value] of Object.entries(patch.values)) {
    const field = fields.get(key)
    if (!field || !Number.isFinite(value) || value < field.min || value > field.max) invalid('변경할 항목과 허용 범위를 확인해 주세요.')
    if (field.value === value) continue
    if (key.endsWith('.maxCmb') && !Number.isInteger(value)) invalid('연격 횟수는 정수로 입력해 주세요.')
    const convert = n => key.endsWith('.skillCooldown') ? n * 1000 : field.unit === '%' ? n / 100 : n
    changes.set(key, { value: convert(value), delta: convert(value - field.value) })
  }
  if (patch.mode === 'edit' && changes.size === 0) invalid('현재와 다른 값을 한 개 이상 입력해 주세요.')
  return changes
}

function editStats(data, changes) {
  const edited = { ...data, stat: { ...data?.stat }, plusStat: { ...data?.plusStat } }
  for (const [key, { value }] of changes) {
    const [group, stat] = key.split('.')
    if (group === 'stat' || group === 'plusStat') edited[group][stat] = value
  }
  return edited
}

function rates(passiveId, changes) {
  const rate = changes.get('passive.rate')?.value
  if (rate == null) return {}
  return passiveId === 0 ? { destiny: rate } : { abyssChance: rate }
}

function gearPreview(ctx, slot, index, changes, swap, notes) {
  const { rpg, defs } = ctx
  const data = defs.Equipment[slot][index]
  const changed = editStats(data, changes)
  if (swap) notes.push('새 장비는 기존 강화 단계를 새 장비의 최대치까지 유지합니다. 다른 장비의 잠재 능력과 오브, 영혼, 초월 단계는 옮기지 않습니다.')
  if (swap && data.statRange && Object.keys(data.statRange).length) notes.push('새 보조 장비는 무작위 옵션을 제외했습니다.')
  const preview = {
    ...rates(data.passive_id, changes),
    getEquipment: (type, id) => type === slot && Number(id) === index ? changed : rpg.getEquipmentData(type, id)
  }
  return town => {
    const refs = equipped(town)
    const worn = refs.some(r => r.slot === slot && Number(r.equip.id) === index)
    if (!worn && !swap) return '미착용'
    if (swap && !worn) {
      if (town.level < data.requireLevel || town.level > data.underLevel) return '장착 레벨 제한'
      if (data.rarity === '신화' && refs.some(r => r.slot !== slot && rpg.getEquipmentData(r.slot, r.equip.id)?.rarity === '신화')) return '다른 부위에 신화 장비 착용'
      const level = Math.min(Number(town.equipments?.[slot]?.level || 0), data.upgrade?.length || 0)
      town.equipments ||= {}
      town.equipments[slot] = { type: slot, id: index, level }
    }
    return rpg.isEquipmentEffectActive(town, data) ? preview : '장비 효과 조건 불충족'
  }
}

function avatarPreview(ctx, index, changes, swap, notes) {
  const { rpg, defs } = ctx
  const data = defs.Fashion[index]
  const fashion = { ...data, option: editStats(data.option, changes) }
  const unique = require(path.join(ctx.gameRoot, 'unique_avatar.js'))
  const optionKeys = [...changes.keys()].filter(k => k.startsWith('unique.'))
  const fallback = optionKeys.length === 1 ? optionKeys[0].split('.')[1] : unique.OPTIONS[0].id
  notes.push('외형과 별도로 적용되는 능력치 아바타를 기준으로 계산합니다.')
  if (data.uniqueSeries === 1) {
    notes.push('유니크 옵션은 해당 옵션을 선택한 아바타에만 반영합니다.' +
      (swap ? ' 보유하지 않은 캐릭터는 ' + UNIQUE[fallback] + ' 옵션을 가정합니다.' : ''))
  }
  return town => {
    const card = town.main_card
    if (!data.primary_card?.some(id => Number(id) === card.id)) return '대상 캐릭터가 아님'
    if (Number(card.star || 0) < Number(data.requireStar || 0)) return '성급 부족'
    const current = activeAvatar(rpg, town)?.name === data.name
    if (!current && !swap) return '능력치 아바타 미적용'
    if (!current && swap) {
      card.statSkin = data.name
      if (data.uniqueSeries === 1) {
        let copy = rpg.findUserAvatar(town, data.name)
        if (!copy) {
          copy = { name: data.name, id: 'preview', option: fallback, trades: 0 }
          town.avatars.push(copy)
        }
        card.statAvatarId = copy.id
      }
    }
    const preview = { fashion }
    if (data.uniqueSeries === 1) {
      const copy = activeCopy(rpg, town, data.name)
      const option = copy && unique.option(copy.option)
      const change = option && changes.get('unique.' + option.id)
      if (change) {
        preview.uniqueStats = Object.fromEntries(Object.entries(option.stats).map(([k, v]) => [k, Math.sign(v) * change.value]))
      } else if (!swap && optionKeys.length === changes.size) return '선택 옵션이 다름'
    }
    return preview
  }
}

function cardPreview(ctx, index, changes, notes) {
  const base = {}
  for (const [key, change] of changes) if (key.startsWith('base.')) base[key.slice(5)] = change.value
  const hasBase = Object.keys(base).length > 0
  const slotBonus = (card, effect, star) => card.id === index && star >= 4 ? changes.get(slotKey(card, effect))?.delta || 0 : 0
  if (hasBase) notes.push('기초 능력치 가산은 주 캐릭터의 전직, 각성, 광폭 보정 전에 적용합니다.')
  if ([...changes.keys()].some(k => k.startsWith('slot.'))) {
    notes.push('슬롯 효과는 주 캐릭터와 연결된 카드를 모두 확인하고, 5성 기준의 변경 폭을 상위 성급에도 더합니다.')
  }
  return (town, links) => {
    const isMain = town.main_card.id === index
    const cards = [town.main_card, ...links.slotCards].filter(Boolean)
    const slotActive = cards.some(card => card.id === index && ctx.rpg.getCardSlotEffectDefinitions(card)
      .some(effect => slotBonus(card, effect, card === town.main_card ? 4 : Number(card.star || 0)) !== 0))
    if (!(isMain && hasBase) && !slotActive) return '해당 카드 효과 미적용'
    return { base: isMain ? base : undefined, slotBonus }
  }
}

function plan(ctx, patch, notes) {
  const item = catalog(ctx).find(o => o.id === patch?.id)
  const changes = patchValues(item, patch)
  const [, slot] = item.id.split(':')
  const index = Number(item.id.split(':').at(-1))
  const swap = patch.mode === 'swap'
  if (changes.has('passive.rate') && (item.kind === 'passive' ? index : ctx.defs.Equipment[slot][index].passive_id) === 1) {
    notes.push('심연은 전투력 공식과 일반 공격에서 다르게 계산됩니다. 일반 공격의 추가타는 한 번까지만 발생합니다.')
  }
  if (item.kind === 'gear') return gearPreview(ctx, slot, index, changes, swap, notes)
  if (item.kind === 'avatar') return avatarPreview(ctx, index, changes, swap, notes)
  if (item.kind === 'card') return cardPreview(ctx, index, changes, notes)
  return town => ctx.rpg.getEquippedPassiveIds(town).has(index) ? rates(index, changes) : '패시브 미적용'
}

// Keep fractional changes visible. Explicitly weight the game's branches
// in calculateAttackHitResult roll order, including the one-use abyss hit.
function outcomes(chance) {
  const p = probability(chance)
  return [[true, p], [false, 1 - p]].filter(([, weight]) => weight > 0)
}

function hitRolls(stats, abyssChance, used, finisher) {
  const force = stats.fixedCriticalChance == null && (stats.ilionForceCritical || finisher)
  const crit = stats.fixedCriticalChance ?? (force ? 1 : Math.min(stats.prisonKeyConversion ? 0.8 : 1,
    Number(stats.crit || 0) + Number(stats.prisonKeyOverflow || 0)))
  let events = []
  for (const [critical, p] of outcomes(crit)) {
    const abyssRoll = critical && stats.hasAbyssDoom && !used
    for (const [abyss, q] of outcomes(abyssRoll ? abyssChance : 0)) {
      for (const [destiny, r] of outcomes(stats.trueDamageChance)) {
        const rolls = []
        if (!force) rolls.push(critical ? 0 : 1 - Number.EPSILON)
        if (abyssRoll) rolls.push(abyss ? 0 : 1 - Number.EPSILON)
        if (stats.trueDamageChance > 0) rolls.push(destiny ? 0 : 1 - Number.EPSILON)
        events.push({ rolls, weight: p * q * r, abyss: used || abyss })
      }
    }
  }
  if (stats.awakening?.effect === 'basicDouble') {
    events = events.flatMap(e => outcomes(stats.awakening.value).map(([doubled, p]) => ({
      ...e, weight: e.weight * p, rolls: [doubled ? 0 : 1 - Number.EPSILON, ...e.rolls]
    })))
  }
  if (stats['000'] > 0) {
    const bonus = probability(stats['000'])
    events = events.flatMap(e => [
      { ...e, weight: e.weight * (1 - bonus), rolls: [...e.rolls, 1 - Number.EPSILON] },
      ...[1 / 6, 3 / 6, 5 / 6].map(n => ({ ...e, weight: e.weight * bonus / 3, rolls: [...e.rolls, 0, n] }))
    ]).filter(e => e.weight > 0)
  }
  return events
}

function attackBranches(stats, abyssChance, count, maximum) {
  let states = [{ rolls: [], weight: 1, abyss: false }]
  for (let i = 0; i <= count; i++) {
    const finisher = stats.comboLastCrit && count === maximum && i === count - 1
    const normal = hitRolls(stats, abyssChance, false, finisher)
    const triggered = stats.hasAbyssDoom && hitRolls(stats, abyssChance, true, finisher)
    const next = []
    for (const state of states) {
      if (i === count && !state.abyss) {
        next.push(state)
        continue
      }
      const options = state.abyss ? triggered : normal
      // Bound work for long chains. Keep exact weights through this prefix
      // and use identical stratified rolls for the rest on both sides.
      if (next.length + options.length > 64) return { states, samples: 4 }
      for (const o of options) {
        next.push({ rolls: state.rolls.concat(o.rolls), weight: state.weight * o.weight, abyss: o.abyss })
      }
    }
    states = next
    if (i === count - 1 && !stats.hasAbyssDoom) break
  }
  return { states, samples: 1 }
}

function hunt(rpg, town, result, field, preview) {
  if (!field) return
  const { dungeon, monster, recommended } = field
  const { stats: s, slots, summary } = result
  const raw = Math.round(s.atk * (1 + Number(s.afterBasic || 0) + slots.basicDamageBonus)) *
    (1 + slots.damageBonus) * (1 + Number(s.damageBonus || 0))
  const defense = Math.max(0, monster.def - Number(s.atkDefReduce || 0))
  const extra = {
    powerPreview: true, isBasic: true, abyssChance: preview?.abyssChance ?? 0.3,
    finalDamageBonus: rpg.getManaResonanceBonus(town, s),
    extraDamageBonus: /월도랜드/.test(dungeon.name) ? Number(s.waldolandDmg || 0) : 0
  }
  // basicDouble alone normally rolls Math.random outside the engine's
  // per-hit RNG. Use the game's per-unit multiplier with the paired roll.
  let hitStats = s
  if (s.awakening?.effect === 'basicDouble') {
    hitStats = { ...s, awakening: null }
    extra.beforeAttackUnit = ({ hitExtra }) => {
      if (hitExtra.random() < s.awakening.value) hitExtra.damageBonusMul = 1
    }
  }
  const cap = town.level - Number(dungeon.requireLevel || 1) >= 30 ? 50 : Infinity
  const combo = probability(s.cmb)
  const maximum = 2 + Math.max(0, Math.floor(Number(s.maxCmb || 0)))
  let kills = 0
  let damage = 0
  let killChance = 0
  for (let count = 1; count <= maximum; count++) {
    const chainChance = combo ** (count - 1) * (count === maximum ? 1 : 1 - combo)
    if (!chainChance) continue
    const { states, samples } = attackBranches(s, extra.abyssChance, count, maximum)
    if (samples > 1) summary.sampled = true
    for (const { rolls, weight } of states) {
      for (let i = 0; i < samples; i++) {
        let call = 0
        const random = () => {
          if (call < rolls.length) return rolls[call++]
          const k = call++ - rolls.length
          return (((2 * k + 1) * i + 7 * k) % samples + 0.5) / samples
        }
        const hit = rpg.calculateAttackHitResult(raw, defense, s.pnt, hitStats, slots, {
          ...extra, comboHitCount: count, random
        }, monster)
        const n = Math.min(cap, Math.floor(hit.finalDamage / monster.hp))
        const p = chainChance * weight / samples
        kills += n * p
        damage += hit.finalDamage * p
        if (n > 0) killChance += p
      }
    }
  }
  const gold = dungeon.reward.gold
  const average = (Number(gold.min) + Number(gold.max)) / 2 + Number(s.plusGold || 0)
  const multiplier = rpg.getLevelExpMultiplier(town.level, dungeon.requireLevel)
  Object.assign(summary, {
    field: dungeon.name, recommended, hits: rounded(kills), basicDamage: rounded(damage), killChance: pct(killChance),
    gold: rounded(100 * kills * average * multiplier * (1 + summary.goldBonus / 100))
  })
}

async function simulate(ctx, patch) {
  const { rpg } = ctx
  const notes = []
  const apply = plan(ctx, patch, notes)
  const fields = rpg.getRegularFieldDungeons()
    .filter(d => d.hp > 0 && d.reward?.gold)
    .sort((a, b) => Number(b.requireLevel || 1) - Number(a.requireLevel || 1))
    .map(dungeon => ({ dungeon, monster: rpg.getCombatStats(dungeon), recommended: rpg.getDungeonRecommendedCP(dungeon) }))
  const rows = []
  for (const { user, links } of roster(ctx)) {
    if (!usable(user)) continue
    if (rows.length && rows.length % 6 === 0) await yieldTurn()
    const id = characterId(user)
    const town = townOf(user)
    const field = fields.find(({ dungeon: d }) => town.level >= Number(d.requireLevel || 1) && !(town.level > d.maxLevel))
    const current = calculate(rpg, town, links)
    hunt(rpg, town, current, field)
    const before = current.summary
    const next = townOf(user)
    const preview = apply(next, links)
    if (typeof preview === 'string') {
      rows.push({ id, before, after: before, applied: false, reason: preview })
      continue
    }
    const updated = calculate(rpg, next, { ...links, ...preview })
    hunt(rpg, next, updated, field, preview)
    rows.push({ id, before, after: updated.summary, applied: true })
  }
  notes.push('마을 전투력과 레벨상 입장 가능한 최고 일반 사냥터를 기준으로 합니다. 권장 전투력은 입장 제한이 아닙니다.')
  notes.push('사냥은 피해 편차 없는 일반 공격을 가정합니다. 스킬과 전투 중 버프, 생존 시간은 제외합니다.')
  const sampled = rows.filter(row => row.before.sampled || row.after.sampled).length
  if (sampled) notes.push('연격과 추가 피해의 조합이 많은 ' + sampled + '명은 일부 후속 타격을 고정 표본으로 추정합니다.')
  notes.push('골드는 일반 공격 100회의 한도 적용 전 기댓값입니다. 포션과 엘리트 보상은 제외합니다.')
  return { rows, notes }
}

module.exports = { snapshot, simulate, characterId }
