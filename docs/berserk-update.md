# RPGENIUS 광폭 업데이트

## 2026년 11월 1일~12월 2일 대화에서 정리한 내용

| 날짜 | 대화에서 확인한 사항 | 적용 기준 |
| --- | --- | --- |
| 11월 19일 | 란도랜드2 이후 작업 목록에 광폭 제작을 올렸다. | 이번 작업 범위는 광폭과 최상급 편린이다. |
| 11월 23일 | 메인 캐릭터와 서브 하나는 서로 다른 타입으로 겹칠 수 있고, 서브끼리는 같은 캐릭터가 겹칠 수 없다. 광폭 켄시 슬롯은 치명타 확률 +10%로 합의했다. 캐릭터 표지에는 일반·전직·각성·광폭 전환을 요청했다. | 기존 슬롯 규칙과 캐릭터별 광폭 슬롯 데이터를 사용한다. 캐릭터 선택 미리보기와 도감에서 광폭 표지를 볼 수 있다. |
| 11월 26일 | 100% 충전 후 시전하는 방식을 논의했다. 장비의 차징력 +50%는 충전량의 1.5배를 뜻한다. | 평타·일반 스킬의 초기 제안 수치는 12월 1일 전달한 스킬 문서로 갱신했다. |
| 11월 30일 | 카드와 필드 이미지를 전달했다. 아티팩트의 카드 종류 조건과 광폭 변환석을 추가 대상으로 언급했다. | 신규 아티팩트와 옵션 재설정에 광폭 조건이 등장한다. 광폭 변환석은 카드 성급을 유지한다. |
| 12월 1일 | 17종의 스킬 문서를 전달했다. 광폭 승급 시 2%를 더 높이자는 의견이 있었다. | 기존 전직·각성의 기본 능력치 보정 +2%에 2%p를 더해 광폭은 +4%를 적용한다. 대상은 공격력·방어력·HP·MP·방어 관통력이다. |
| 12월 2일 | 정사각형 아이콘·프레임과 애니메이션을 전달하고, 광폭 시전 시 왼쪽 아래에 컷씬을 요청했다. 부타게임부터 최상급 편린을 주도록 보상표도 전달했다. | 캐릭터별 컷씬은 전투 화면 왼쪽 아래에 재생한다. 동작 줄이기 설정에서는 정지 이미지를 표시한다. |

## 전투와 획득

광폭 카드는 기본 스킬, 전직 궁극기, 각성 패시브를 이어받고 고유 광폭 스킬을 추가한다. 평타 1회는 3%, 일반 스킬 1회는 8%, 궁극기 1회는 40%를 충전한다. 전투 중 자연 충전량은 초당 1%다. 완충과 스킬별 재사용 시간이 모두 충족되어야 시전할 수 있다. 지속 효과가 활성화된 동안 충전이 멈춘다.

캐릭터별 스킬명, 계수 설명, 재사용 시간은 [광폭 스킬 표](../DB/RPGenius/Berserk.json)에 있다. [181제 장비 효과](equipment-181-berserk.md)에는 광폭 피해·충전 보너스를 정리했다.

| 캐릭터 | 광폭 스킬 | 재사용 | 주요 효과 |
| --- | --- | ---: | --- |
| 빵귤 | 유드 베트 | 60초 | 8초간 교차 공격의 피해를 최대 6회 저장한 뒤 잔상을 방출한다. |
| 뭔마 | 수성못박기 | 60초 | 연격 없는 일반 공격으로 타격한다. 시벌론의 남은 시간을 최대 6초 소모해 위력을 높인다. |
| 글렌첵 | 구국의 결단 | 100초 | 8초간 파티에 보호막을 준다. 보호막이 있는 대상은 치명적 피해를 한 번 견디고 회복한다. 전멸 기믹은 그대로 적용된다. |
| 오버라이드 | 불사조 : 임계점 | 60초 | 불사조의 재사용 시간을 초기화한다. 8초간 불사조의 재사용 시간이 4초로 고정되고 화속성 폭발과 최대 6중첩의 피해 증감 효과가 붙는다. |
| 일레이나 | 남아있는 온기 | 100초 | 파티 MP를 회복한다. 이후 8초간 실제로 소모한 MP의 일부를 모아 2초마다 수속성 피해를 준다. |
| 진필규 | 햄이다 | 80초 | 치명타가 없는 공격을 가한다. 6초간 파티가 받는 피해를 줄이고 다른 파티원이 받을 피해의 15%를 대신 받는다. |
| 켄시 | 클라이맥스 | 60초 | 확정 치명타로 한 번 공격한다. |
| 제우스 | 11수 | 60초 | 11초간 낙인을 건다. 낙인 대상에게 치명타가 적중하면 최대 4회 번개가 발생하고, 종료 시 명속성 폭발이 일어난다. |
| 타이란트 | 윌리더키드 암살 | 60초 | 잃은 HP 비율에 따라 위력이 증가하고 건력 상태에서는 한 번 더 타격한다. |
| 마쉐비 | 청정해역 | 60초 | 10초간 적중 시 초당 한 번 청정수를 던진다. 종료 시 방어 관통이 더 높은 파도가 발생한다. |
| 딜러장 | 이중인격 | 60초 | 일반 공격과 스킬 공격 중 높은 피해 보정을 적용해 암속성 확정 치명타를 낸다. |
| 이익태 | 상트페테르부르크 역설 | 75초 | 소환 중인 익테봇·수나타가 각각 공격한다. 동전 던지기에 연속 성공하면 위력이 최대 4배가 된다. |
| 안성재 | 악몽 | 60초 | 10초간 행동 재사용 시간이 줄고 일반 공격으로 얻는 중첩이 3배가 된다. |
| 흠시원 | 의미있는 도전 | 80초 | 유서새김을 발동한다. 15초 안에 같은 적을 직접 4회 타격하면 스킬 재사용 시간을 초기화하고 20초간 지속 피해를 높인다. |
| 일리온 | 샷 업 | 100초 | 빈칸을 채운 덱을 고정하고 임시 조커 한 칸을 연다. 조커를 교체하면 제외 효과가 발동하고, 지속시간 종료로 조커가 사라질 때는 발동하지 않는다. |
| 워뇨띠 | 나이트피버 | 120초 | 12초 안에 쓰는 첫 평타에 직전 모드의 고유 공격 효과를 일부 더한다. |
| 키노 | 정신붕괴 | 60초 | 현재 정신력의 60%를 소모해 타격한다. 이후 10초간 2초마다 지속 피해를 주고 소모한 정신력 일부를 회복한다. |

세로 카드에는 제공된 광폭 일러스트와 등급별 광폭 배경·테두리를 사용한다. 정사각형 아이콘은 첨부된 전용 광폭 프레임을 사용한다.

운영 아이템 목록에 변환석을 등록할 때는 `node scripts/register_character_items.js --berserk-stone`으로 추가될 항목을 확인할 수 있다. 변환석은 네 가지다. 광폭 캐릭터 변환석은 제타 미만, 제타·시그마·오메가 광폭 캐릭터 변환석은 각각 그 등급 이하의 광폭 카드에 쓴다. `--apply`를 함께 지정하면 누락된 변환석만 등록한다. 이미 등록된 동명 아이템의 설정은 보존한다.

## 광폭 조합 (2026-12-03)

같은 캐릭터의 일반, 전직, 각성 카드를 한 장씩(세 장 모두 같은 등급) 올리고 광폭의 결정 1개를 쓰면 그 캐릭터의 광폭 카드 한 장이 된다. 골드는 들지 않고 실패하지 않는다. 재료 세 장과 결정 1개가 사라진다.

| 아이템 | 얻는 길 | 거래 |
| --- | --- | --- |
| 광폭의 결정 조각 | 일반 사냥에서 몬스터를 잡을 때 0.5%. 다른 사냥 드랍과 같이 아이템 드랍률 증가와 레벨 차 보정(0.7~1.2배)을 곱한다. | 가능 |
| 광폭의 결정 | 조각 100개로 1개 제작(제작식 `광폭의 결정`). 조합 화면의 `결정 제작` 단추나 인벤토리 제작에서 만든다. | 가능 |

- 서버: `GET /api/berserkcombine/cards`(쓸 수 있는 카드, 결정과 조각 수, 제작 가능 여부, revision), `POST /api/berserkcombine { numbers, revision, requestId }`. 판정과 재료 차감은 `rpgenius.js`의 `runBerserkCombine`이 한다. 같은 `requestId`를 다시 보내면 재료를 더 쓰지 않고 처음 결과를 돌려준다.
- 드랍: `BERSERK_FRAGMENT_DROP_CHANCE`(0.005) × 아이템 드랍률 × 레벨 차 보정. 이름과 수치(`BERSERK_CRYSTAL_NAME`, `BERSERK_FRAGMENT_NAME`, `BERSERK_COMBINE_CRYSTALS`)는 `rpgenius.js` 위쪽에 있다.
- 운영 등록: 조각과 결정, 제작식은 운영 데이터(DynamoDB `rpgenius_data`의 Item, Recipe)에 있어야 한다. `node scripts/register_character_items.js --berserk-crystal`은 추가될 두 아이템과 제작식 하나를 보여 주기만 하고, `--apply`를 함께 주면 없는 것만 등록한다. 이미 있는 같은 이름의 설정은 건드리지 않는다.
- 아이콘: `public/assets/berserk/items/광폭의 결정.png`, `광폭의 결정 조각.png`. 기존 영혼석 아이콘과 같은 여백(그림이 칸의 72%쯤)으로 맞췄다.
- 화면: 조합 무대의 광폭 탭. 구조는 [전투 연출 문서](combat-fx.md)의 "조합 무대"에 있다.
- 검증: `node --test tests/berserk.test.js`(드랍 확률과 드랍률 보정, 제작, 조합 규칙).

아이콘 생성 프롬프트(Codex CLI의 imagegen, 투명 배경 1024x1024):

```
Fantasy RPG inventory item icon, one single isolated subject on a genuinely transparent background. Painterly high-end dark-fantasy game item art with crisp bold silhouette, rich saturated color, strong rim light, glossy faceted mineral surfaces and a soft inner glow, the same art family as ornate soul-stone gem icons in a Korean mobile RPG. Subject: Berserk Crystal, a single large jagged crystal of pure rage. A dark obsidian-black outer shell with sharp fang-like spikes, split open by three parallel glowing claw-slash fissures across its front that reveal a white-hot molten crimson and ember-orange core. Thin red lightning-like veins crawl over the facets and a few tiny glowing ember sparks hover close to the surface. Upright, compact, slightly taller than wide, aggressive and powerful. Centered, the subject fills about 72 percent of the canvas with an even margin on all sides, nothing cropped, readable when shrunk to 64 pixels. No text, letters, numerals, runes, frame, border, pedestal, background, floor, scenery, smoke cloud, and no drop shadow.
```

```
Fantasy RPG inventory item icon, one single isolated subject on a genuinely transparent background. Painterly high-end dark-fantasy game item art with crisp bold silhouette, rich saturated color, strong rim light, glossy faceted mineral surfaces and a soft inner glow, the same art family as ornate soul-stone gem icons in a Korean mobile RPG. Subject: Berserk Crystal Fragments, a small loose cluster of five broken jagged shards chipped off a crystal of rage. Dark obsidian-black shards with glowing molten crimson and ember-orange cracks and cores, one larger central shard and four smaller splinters floating close around it at different angles, thin red veins, a few tiny ember sparks. Clearly separate broken pieces, not one whole crystal. Centered, the subject fills about 72 percent of the canvas with an even margin on all sides, nothing cropped, readable when shrunk to 64 pixels. No text, letters, numerals, runes, frame, border, pedestal, background, floor, scenery, smoke cloud, and no drop shadow.
```

## 웹 전투 화면 (2026-12-03)

- **스킬 칸**: 광폭 스킬은 세 번째 칸에 둔다. 스킬이 둘보다 적으면 맨 끝이다. 그 뒤의 스킬(궁극기 등)은 한 칸씩 밀린다. 카카오톡의 스킬 목록, 웹 필드, PVP, 월드보스, 레이드가 모두 같다. 이름 앞에 붙던 불 그림 글자는 뺐다.
- **충전 표시**: 버튼 안의 원형 계기로 보인다. 충전 중에는 호가 차오르며 퍼센트를 보이고, 다 차면 `발동`과 함께 맥박이 뛴다. 충전은 끝났는데 재사용 시간이 남으면 남은 초를, 발동 중에는 남은 지속 시간을 보인다.
- **연출**: 시전하면 왼쪽 아래의 컷인이 먼저 나오고, 컷인 길이의 60% 시점에 스킬 장면이 시작한다. 공통 행동 대기시간이 끝나면 연출 중에도 다음 행동을 할 수 있다. 피해 수치는 장면의 타격 순간에 표시된다. 지속 중에 뒤따르는 피해(잔상, 폭발, 번개, 청정수, 파도, 물결, 잔향)에도 짧은 장면이 붙는다. 장면의 구성과 서버와의 약속은 [전투 연출 문서](combat-fx.md)의 "광폭"에 있다.
- **지속 시간**: 지속 효과의 시간은 서버 기준으로 흐른다. 컷인과 장면이 도는 약 4초도 지속 시간에 포함된다.

## 최상급 편린

141레벨 부타게임부터 일반 필드의 편린을 최상급으로 전환한다. 181레벨 이후 추가되는 일반 필드에도 같은 규칙이 적용된다. 등장률은 기존 0.2%를 유지한다. 보상은 기존 편린과 같은 비복원 방식으로 뽑는다. 보상 1,000회가 한 주기이며, 받을 때마다 해당 보상의 남은 횟수가 한 번 줄어든다.

| 보상 | 수량과 한 주기 내 비율 |
| --- | --- |
| 골드 | 100만 33%, 300만 15%, 500만 6.5%, 1,000만 1.5% |
| 상급 강화석 | 30개 11%, 50개 6%, 100개 2% |
| 캐릭터 카드 | 8성 일반 5.5%, 8성 전직 1.5%, 9성 일반 2%, 9성 전직 0.5% |
| 헬 초대장 | 100장 5%, 300장 2.2%, 500장 1%, 1,000장 0.3% |
| 헬 도전장 | 50장 4%, 150장 1.8%, 250장 0.8%, 500장 0.2% |
| 초월 상자 | 1개 0.2% |
