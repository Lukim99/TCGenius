# 전투 연출 (combat fx)

필드, 일일 던전, 훈련장, 부타게임 [H], 월드보스, PVP의 전투 이펙트를 그리는 계층이다.
이펙트 그림(`DB/RPGenius/ui/필드/이펙트/`, 512×512 PNG 224장, S3 자산)은 그대로 쓰고,
그 그림을 조각내고 입자로 풀고 흐르게 해서 시전자와 대상 사이의 장면으로 재생한다.
판정과 수치는 다루지 않는다. 서버가 보낸 사건을 보이는 것으로 옮길 뿐이다.

## 파일

| 파일 | 역할 |
| --- | --- |
| `public/combat-effects.js` | 사건에서 이펙트 id를 뽑는 기존 카탈로그. 바뀌지 않았다. |
| `public/combat-fx.js` | 엔진. 전투 캔버스 위에 WebGL 캔버스를 한 장 얹고 장면을 그린다. 화면 흔들림, 타격 정지, 효과음 재생도 맡는다. |
| `public/combat-fx-kit.js` | 재료집. 그림 없이 실시간으로 계산하는 재료(불, 구체, 광선, 충격파, 마법진, 결정, 번개, 참격 궤적, 화면 렌즈)의 셰이더와 그것을 부르는 도우미(`CombatFX.kit`). 엔진 다음, 장면집보다 먼저 싣는다. |
| `public/combat-fx-scenes.js` | 장면집. 전투 공통·속성·장비·세트 이펙트의 장면, 예전 그대로 두는 스킬(처형박수, 익테봇 소환, 자폭), 동행 소환수(익테봇, 수나타)가 여기 있다. |
| `public/combat-fx-skills.js` | 스킬 장면집. 나머지 스킬 42개의 장면. 재료집의 재료로 스킬마다 한 편의 장면을 짠다. 장면집 다음에 싣는다. |
| `public/combat-fx-berserk.js` | 광폭 장면집. 광폭 스킬 17종의 시전 장면과 후속 타격 8종, 컷인이 도는 동안의 점화 장면. 그림 파일 없이 셰이더, 렌즈, 리본, 입자로만 그린다. 스킬 장면집(천상에서는 증강 장면집) 다음에 싣는다. |
| `public/fusion-fx.js` | 조합 장면집. 조합 무대(`public/fusion-stage.js`)의 연출 15편. 전투 장면집 없이 엔진과 재료집만 있으면 돈다. 아래 "조합 무대" 참고. |
| `public/assets/combat-fx/sfx/` | 효과음 88개. 출처와 가공 내용은 같은 폴더의 `CREDITS.md`. |
| `scripts/combat-fx-lab/` | 실험실. 게임 서버 없이 모든 장면을 재생해 본다. |
| `tests/combat_fx_scenes.test.js` | 모든 그림에 장면이 있는지, 장면이 부르는 소리와 조각이 실재하는지 확인한다. |

## 그림을 움직이는 방법

- **드러내기**: 그림을 한 방향(발사체, 참격), 중심에서 바깥(폭발), 아래에서 위(분출), 각도 순서(부채꼴 카드)로 그려 나가고 같은 순서로 지운다. 앞선 가장자리는 그림의 색으로 빛난다.
- **흐름**: 그림의 밝은 부분(불, 물, 기운)만 노이즈로 일렁이게 한다. 왕관이나 단두대 같은 단단한 부분은 덜 움직인다.
- **조각**: `F.parts(id, { 이름: { poly, pivot } })`로 그림 위의 다각형을 잘라 따로 움직인다. 처형박수의 불타는 두 손, 익테봇의 몸통과 날개 넷이 이렇게 나온다. `'~rest'`는 조각을 뺀 나머지 그림이다.
- **화소 입자**: 그림의 화소를 뽑아 입자로 쓴다. 그림이 제 색의 입자에서 모이고(`gather`), 맞은 자리에서 터지고(`shatter`), 대상에서 시전자로 흘러가고(`stream`), 위로 흩어진다(`rise`).
- **직접 그린 도형**: `F.paint(id, 너비, 높이, draw)`로 캔버스에 그린 실루엣을 텍스처로 쓴다. 처형박수의 박수 줄(검은 합장 손, 흰 테두리)과 검은 십자가가 이렇게 나온다.
- 고리, 섬광, 번개, 집중선, 육각 방벽 같은 보조 빛은 그림 없이 셰이더로 그린다. 색은 그림에서 가장 눈에 띄는 빛의 색을 뽑아 쓴다(`S.color()`).

## 실시간 재료 (2026-11-12)

그림을 옮기거나 키우는 것만으로는 정적으로 보인다. 스킬 장면은 아래 재료로 짜고, 원본 그림은 타격 순간의 빛깔(화소 입자)이나 짧은 강조로만 쓴다.

- **입자** `S.burst({...})`: 불티, 불씨, 연기, 파편, 물방울, 별, 동전, 카드, 음표, 0과 1. 태어날 때 한 번만 버퍼에 쓰고 그 뒤의 운동(속도, 감쇠, 중력, 흔들림, 크기와 색의 변화)은 정점 셰이더가 계산한다. 2048개짜리 버퍼 하나를 돌려 쓰고 그리기는 두 번(그림 뒤, 그림 앞)이다.
- **리본** `S.trail(종류, { path, head, tail, ... })`: 경로를 따라 그리는 띠. 참격(`slash`), 기운(`energy`), 번개(`bolt`), 물줄기(`water`), 사슬(`chain`), 먹(`ink`). `path(s, t)`가 시간을 받으므로 날갯짓처럼 스스로 움직이는 모양도 된다.
- **절차 셰이더 면** `S.field(이름, {...})`: `flame`, `orb`, `beam`, `shock`, `vortex`, `hole`, `circle`, `crack`, `smoke`, `rays`, `aura`, `crystal`, `comet`. `CombatFX.shader(이름, 본문)`으로 등록하고 처음 쓰일 때 컴파일한다(한가한 틈에 미리 만들어 둔다). 노이즈는 256² 텍스처에서 읽는다.
- **화면 렌즈** `S.lens(이름, {...})`: 전투 화면(호스트 캔버스)을 찍어 일그러뜨린다. 굴절하는 충격파(`ripple`), 화면 절단(`slice`), 유리처럼 깨짐(`shatter`), 빨려 듦(`pinch`), 무채색(`mono`), 지직거림(`glitch`), 방사형 번짐(`zoom`), 서리(`frost`). 찍힌 그림이 비어 있으면(호스트가 그리기 전) 그 렌즈는 그리지 않는다.
- **몸짓** `S.pose('a' | 't', {...})`: 시전자와 대상의 캐릭터 그림을 장면이 직접 움직인다(돌진, 도약, 회전, 사라짐, 넉백, 떨림, 번쩍임). 호스트가 `fx.pose(이름)`으로 읽어 반영한다. `dx`, `dy`는 픽셀, `sx`, `sy`는 발 기준 배율, `rot`은 몸 가운데 기준 기울기다. 끝날 때는 제자리로 돌려놓는다.
- 재료집의 도우미(`K.slash`, `K.dart`, `K.bolt`, `K.fire`, `K.impact` 등)가 위의 것들을 한 줄로 부른다.

## 장면 쓰기

모든 장면은 왼쪽의 시전자(`S.A`)가 오른쪽의 대상(`S.T`)을 치는 방향으로 쓴다. 상대가 쓰는 스킬처럼 방향이 반대이면 엔진이 뒤집어 그린다. 좌표는 화면 픽셀, 크기 단위는 `S.U`(화면 높이 기준)다.

```js
def(skill('정권'), { impact: .18, sounds: ['air_puff', 'punch_a'] }, S => {
    S.sfx('air_puff', 0, { vol: .55 }); S.sfx('punch_a', .18, { vol: .95 });
    sweep(S, { size: .58, t: .18, head: [.84, .52], native: 0, power: 1, zoom: .045 });
});
```

- `impact`는 장면이 대상에 닿는 시각(초)이다. 호스트는 이 시각에 피해 수치, 피격 반응, 타격음, 체력 표시를 낸다. 스킬은 시전하는 동안 전투가 멈추므로 늦어도 된다(일반 스킬 0.3~0.75초, 궁극기 1~1.5초). 전투 공통 이펙트는 0.6초를 넘기지 않는다.
- `hits`는 여러 번 때리는 스킬의 타수별 시각이다(포커 못 하시네의 아홉 장). 첫 값은 `impact`와 같다. `cast`는 장면이 끝나 전투를 다시 흘려도 되는 시각이다.
- 전투 공통·속성 이펙트(기본 공격, 치명타, 화상, 표식, 보호막, 회복, 강화와 약화 등)도 같은 재료로 짠다. 자주 나오므로 0.6초 안에 닿고, 전투를 멈추지 않으며, 화면 렌즈는 쓰지 않는다. 색은 그 이펙트의 그림에서 뽑아 채도를 올려 쓴다(`tint`). 맞은 쪽은 `hit`이 살짝 밀고 번쩍이게 한다.
- 장비와 세트의 발동은 `proc`이 그린다: 문장이 주인 어깨 위의 작은 진에서 맺히고, 공격이면 그 빛이 0.12초에 대상에게 꽂히고, 아니면 띠가 되어 주인에게 감겨 든다. 따로 적지 않은 장비와 세트도 이것으로 자동 재생되므로, 새 그림을 넣으면 코드 없이 나온다. 그림 원형은 익테봇 자폭이 쓰는 `pop`만 남아 있다.
- 스킬 장면은 호스트가 시전자 쪽 사건으로 불렀든 대상 쪽 사건으로 불렀든 같은 무대를 쓴다. 한 사건에서 스킬 id가 두 번 와도 한 번만 재생한다.
- 한 사건에 이펙트가 여럿이면 가장 무게 있는 것이 주 장면이고, 나머지(치명타, 속성, 장비 발동)는 작은 곁장면으로 주 장면의 타격 순간에 맞춰 터진다.
- 소리는 `S.sfx(이름, 시각)`으로 그 시각에 틀거나, `S.hit(이름, 시각)`으로 음원의 타격점이 그 시각에 오도록 앞당겨 튼다. 음원은 CC0로 배포된 녹음과 사용자가 직접 준 음원(처형박수)만 쓴다. 코드로 소리를 합성하지 않는다.

## 동행 소환수

서버가 `player.summons`(필드, 월드보스)와 `side.summon`(PVP)으로 유지 중인 소환수를 내려보내면, 호스트가 `CombatFX.companions(fx, 쪽, 목록, { src, dst })`를 부른다.
소환수는 주인 곁에 떠 있다가 `summon:익테봇 공격`, `summon:수나타 공격` 사건이 오면 직접 쏘고, `summon:익테봇 피해대행`이 오면 주인 앞으로 끼어들어 방벽으로 받는다. `자폭`은 곁의 소환수가 대상에게 날아가 터진다. 목록에서 빠지면 흩어져 사라진다.

## 호스트 연결

`public/hfield.js`, `public/pvp.js`, `public/worldboss.js`가 `CombatFX.create({ scene, muted })`로 엔진을 만든다. 엔진을 만들 수 없으면(WebGL 불가) 기존의 정적 그림 표시가 그대로 동작한다.
`fx.play(ids, { role, src, dst, event, hit, after, tags })`는 `{ delay, sound, count, hits, cast }`를 돌려준다. `delay`(ms) 뒤에 수치와 피격 반응을 내고, `hits`가 있으면 타수마다 그 시각에 낸다. `cast`(ms) 동안은 전투를 멈춘다. `tags: { a, t }`는 장면의 몸짓을 받을 캐릭터의 이름이다(`me`, `foe`, `opp`).

### 시전 중 일시 정지와 타격 순간의 반영

- 필드(`hfield.js`): 일반 스킬과 궁극기는 `cast`가 끝날 때까지 입력, 훈련장 자동 공격, 틱 갱신(폴링)을 쉰다. 대상의 체력 표시는 타격 순간까지 맞기 전 값으로 붙들어 둔다(`hud.holdTarget`).
- PVP(`pvp.js`): 사건을 큐에 넣어 한 번에 하나씩 보인다. 스킬 사건은 `cast`만큼 다음 사건(상대의 반격, 소환수, 지속 피해)을 기다리게 한다. 서버의 전투는 계속 흐르므로 멈추는 것은 보여 주는 순서다. 밀린 사건이 여섯 개를 넘으면 기다림을 줄인다. 결과 화면은 남은 사건을 다 보인 뒤에 띄운다.
- 월드보스(`worldboss.js`): 일반 스킬과 궁극기는 `cast` 동안 입력과 갱신을 쉰다. 보스의 체력 표시도 타격 순간까지 붙든다.
- 천상과 지옥: 수치를 타격 순간에 띄우고, 잠금 시간에 `cast`를 반영한다.
- 기본 공격은 멈추지 않는다.

천상과 지옥(`paradise_web.js`, `FIELD_MODE=paradise`)은 `hfield.js`를 내장해 쓰므로 그 페이지도 `hfield.js`보다 먼저 엔진과 장면집을 싣는다. 연출 캔버스는 `#paBattle` 안의 `hfCanvas` 바로 뒤에 붙어 전투 화면과 함께 숨고 나타난다. 효과음은 낙원의 소리 끄기(`ParadiseAudio.muted`)를 따른다. 천상의 돌 던지기는 엔진을 쓰지 않고 기존의 자체 비행 연출(`flight`)을 그대로 쓴다.

### 궁극기 컷씬과의 순서

궁극기는 **컷씬이 먼저 나오고, 컷씬이 접힌 뒤에 장면이 시작한다**(사용자 지정 2026-11-12. 같은 날 앞서 정한 '함께 시작'에서 바뀌었다).

- 전투 화면은 컷씬을 `UltimateCutscene.create({ fold: .64 })`로 만든다. 클립을 길이의 64%만 보이고(1.8초 클립이면 1.15초) 띠를 0.15초에 위아래로 접는다. `play()`가 돌려주는 값이 접히기 시작하는 시각이다. 레이드는 이 옵션을 쓰지 않아 예전 길이 그대로다.
- 호스트는 그 값에서 70ms를 뺀 만큼을 `fx.play`의 `after`로 넘긴다. 엔진은 그만큼 뒤에 장면을 시작하고, `delay`, `hits`, `cast`에 그 시간을 더해 돌려준다.
- 스킬 장면은 타수마다 다시 요청되지만 장면이 끝날 때까지 다시 시작하지 않는다. 이 시간은 `after`와 장면의 길이(마지막 타격 + 0.7초)를 더한 것이다. 예전에 장면만 미루고 이 시간을 그대로 둬서 처형박수가 두 번 나온 적이 있다(`tests/combat_fx_replay.test.js`).
- 주 장면이 닿기 전에 오는 같은 사건의 곁장면(치명타, 속성, 장비 발동)은 그 타격 순간에 맞춰 터진다.

## 전투 수치 (`public/damage-numbers.js`, 2026-11-19)

필드(H필드, 일일 던전 포함), 천상, PVP, 월드보스의 피해, 회복, 처치 수치는 모두 공용 `DamageNumbers`가 그린다. 화면은 기준점과 뜻만 넘기고, 글꼴, 색, 움직임, 겹침 피하기, 그림 캐시는 이 모듈이 정한다.

- 쓰는 법: `this.pops = DamageNumbers.create({ reducedMotion })`, `this.pops.add({ x, y, start 또는 delay, amount, kind, critical, destiny, received, dot, minor, fixed, shield, label, ratio, chain, text })`, 그리는 곳은 `damageLayer(w,h){this.pops.draw(this.ctx,w,h);}`. `x, y`는 화면 비율, `kind`는 기본 피해 외에 heal, mana, guard, kill, miss, proxy, absorb, reflect.
- 모양: Black Han Sans 굵은 숫자(오기 전에는 Pretendard 900으로 그리고, 오면 다시 그림)에 두꺼운 외곽선과 세로 그라데이션(`TONES`). 크게 내리찍고 살짝 눌렸다가 느려지며 떠오른다. 치명타는 더 크고 붉게, 섬광과 베임 줄, 짧은 떨림. `치명타`, `운명`은 숫자 위의 기울어진 꼬리표(가운뎃점 없음). 대상 최대 HP에 견준 피해(`ratio`)가 클수록 최대 1.32배.
- 연타 합계: 3타 이상인 행동은 머리 위에 `N연타`와 합계가 타마다 올라가고 마지막 타에서 한 번 뛴다(받은 피해, 지속 피해, 소환수, 막힌 타격은 세지 않음).
- 겹침: 새 수치는 다른 수치의 지금 자리와 머물 자리를 피해 빈자리를 고른다. 천상 검무의 계단 배치는 그대로 두고 겹칠 때만 밀린다.
- 성능: 수치 하나(꼬리표, 숫자, 이름)를 한 장으로 미리 그려 두고 프레임마다 그 그림만 찍는다. 움직임 줄이기 설정이면 떨림, 내리찍기, 섬광 없이 페이드와 짧은 상승만.
- 페이지: `server.js`의 필드, H필드, 월드보스, PVP 페이지와 `paradise_web.js`, 실험실(`scripts/augment-lab/stage.html`, `scripts/combat-fx-lab/`)이 `combat-effects.js` 앞에 싣는다.
- 검수 화면: `tmp/damage-numbers-check/harness.html`(`node tmp/damage-numbers-check/shot.js [mobile] [reduced]`). `tmp/`는 git 밖이다.

## 실험실

```
node scripts/combat-fx-lab/server.js
```

- `http://localhost:4173/` 이펙트 목록에서 골라 재생. 좌우 반전, 소환수, 전체 재생.
- `/lab/field`, `/lab/pvp`, `/lab/worldboss` 실제 클라이언트 코드를 가짜 전투 API로 돌리는 모의 화면. 운영 데이터에 닿지 않는다.
- `/lab/fusion?mode=combine|job|awaken|berserk` 조합 무대를 가짜 조합 API로 돌린다(`scripts/combat-fx-lab/fusion.js`). `reset=1`은 모의 보유 카드를 처음으로, `win=0`은 카드조합을 항상 실패로, `slow=밀리초`는 조합 응답만 늦춘다.
- 이미지 자산은 git 밖에 있다. 다른 작업 사본에서 돌릴 때는 `RPG_UI_DIR`로 자산 폴더를, `RPG_UI_FALLBACK`(경로 목록)으로 그 폴더에 없는 자산(예: 궁극기 컷씬)을 찾을 폴더를 가리킨다. `PORT`로 포트를 바꾼다.
- 콘솔에서 `lab.sheet([[id, 초], ...], 열)`은 각 순간을 멈춰 한 화면에 타일로 모은다. 모의 화면에서는 `window.__freezeOn = { id, t }`로 그 이펙트가 재생된 t초 뒤에 멈춘다.

## 천상 증강 (2026-11-18)

천상 증강 30종의 전투 연출은 `public/combat-fx-augments.js`가 맡는다(스킬 장면집 다음에 싣는다). 서버가 보내는 신호와 상태의 모양은 `docs/paradise-augment-fx.md`가 정한다.

- **발동 장면** `augment:<id>[.<variant>]` 45개. 이펙트 그림이 없으므로 모두 `images: []`로 등록해 엔진이 `/rpg-ui`에서 없는 그림을 찾지 않게 한다. 공격에 얹히는 것은 0.6초 안에 닿고 전투를 멈추지 않는다. 드문 순간(천사 강림, 마지막 기회, 죽을 각오, 되감기, 처형)만 렌즈와 어둠을 쓴다.
- **증강이 준 스킬** `skill:운명`, `skill:명계의 부름`, `skill:검무`(8타, `hits`), `skill:변속`, `skill:간파`.
- **주인과 적**: 천상에서는 플레이어가 늘 왼쪽이다. 적의 사건으로 불린 장면은 엔진이 뒤집어 그리므로, 장면은 `side(S)`가 돌려주는 주인(`O`), 적(`E`), 방향(`d`), 몸짓 대상(`o`, `e`)으로 쓴다. `O`와 `E`에는 몸의 실제 범위(`top`, `bot`, `w`, `h`)가 들어 있다.
- **지속 상태** `CombatFX.augmentAuras(fx, state.augmentAuras, { clock, fig })`. 호스트가 매 프레임 불러도 된다: 목록(배열 참조)과 화면 배치가 그대로이면 바로 돌아온다. 증강마다 계속 남는 노드 한두 개가 `tick`에서 상태를 따라가고, 값이 바뀐 순간(중첩 획득, 꽃 한 송이, 영혼 하나)에는 작은 빛이 튄다. 서른 개를 다 가져도 노드는 90개 안쪽이다. `fig()`는 플레이어와 적의 몸이 차지하는 범위(화면 비율)를 돌려준다. 창 크기나 적이 바뀌면 다시 세운다.
- **글자가 필요한 표시** `CombatFX.augmentHud(fx, ctx, w, h, time)`: 읽어 낸 살의의 예정 피해를 HUD 캔버스에 그린다(눈 아래의 겹글자, 주사선, 눈금). 눈과 궤적은 연출 캔버스가 그린다.
- **그림**: 생성한 그림은 `public/assets/combat-fx/augments/`에 있고, 그 증강을 가졌을 때만 받는다. 엔진의 그림 표는 `/rpg-ui` 경로만 알기 때문에, 받은 뒤 `F.paint`로 등록해 쓴다. 받기 전에는 빛으로만 그린다(`pic(name)`이 null).

### 호스트 연결 (`public/hfield.js`, 천상 내장 경로만)

- `syncFx`가 지속 상태를 동기화한다. `augmentFigures()`가 몸의 범위를 계산한다.
- `action: 'augment'` 사건은 `augmentCue`가 장면만 낸다(돌진, 수치, 타격음 없음). `defeated`가 있으면 전투 종료 배너를 띄운다.
- 한 사건의 증강 장면은 한 번만 재생한다(`freshAugments`). `annotateEvent`가 타수마다 같은 신호를 실어 주기 때문이다. 증강 신호가 여럿이면 곁장면을 그만큼(최대 3개) 더 허락한다.
- 타격에 실리지 못한 증강 신호(피해 없는 사건, 간파나 천사가 막아 낸 공격)는 `augmentRest`가 재생한다.
- 맞공격(`counter: true`)은 같은 응답에 함께 오므로 플레이어의 타격이 닿은 뒤로 미룬다.
- 가시 갑옷의 `reflectedHits`는 적의 몸 위에 고정 피해 수치로 띄운다.
- 마지막 기회(`transcendDeath.until`이 지금보다 뒤) 동안에는 플레이어의 HP를 0으로 보인다.
- 연출 엔진이 있을 때 적의 피격 번쩍임은 타격 순간부터 시작하고(예전에는 사건 시작부터 하얗게 떴다) 조금 약하다(.65 → .42). 장면이 하얗게 가려지지 않게 하려는 것이다.

### 그림과 생성 프롬프트

codex CLI(0.158)의 내장 이미지 생성으로 만들고(`codex exec --sandbox workspace-write`), 알파 경계로 잘라 줄인 뒤 WebP(품질 84)로 저장했다. S3에는 올리지 않았다.

| 파일 | 크기 | 쓰는 곳 |
| --- | --- | --- |
| `angel.webp` | 628×640, 135KB | 천사강림: 내려와 주인 앞에서 싸우는 천사(날개 없는 몸) |
| `wing.webp` | 560×372, 46KB | 천사의 날개 한 짝. 뒤집어 두 짝으로 쓰고, 등의 뿌리를 축으로 따로 퍼덕인다 |
| `reaper.webp` | 640×585, 112KB | 명계의 부름: 땅의 문에서 솟는 사신 |
| `cavalry.webp` | 720×360, 104KB | 정복자의 기병: 곁에 서 있다가 돌격한다 |
| `sword.webp` | 114×520, 14KB | 이기어검술의 떠다니는 검, 검무 |

모든 프롬프트 앞에 붙인 지시: `Use your built-in image generation tool (imagegen) exactly once to create ONE image with a genuinely transparent (alpha) background, then copy the resulting PNG file into the current working directory as <name>.png. Do not draw it with code, do not post-process it, do not generate anything else.`

천사:

```text
Use case: concept-character. Production fantasy RPG ally combat sprite, transparent full-body isolated cutout. 'Seraph of the Last Stair', a guardian angel who descends to fight in place of a dying hero inside an endless celestial tower. A serene, formidable warrior-maiden in layered ivory silk and burnished antique-gold filigree armor with cathedral engraving, long pale hair and thin ribbon sashes lifted as if weightless, calm face with softly glowing closed eyes, a thin fragmented golden halo ring floating behind her head. She hovers (toes pointed down, not standing), body in three-quarter view facing toward the RIGHT, her right arm thrusting a long slender golden lance of light forward to the RIGHT, left hand open in a gesture of protection. IMPORTANT: she has NO WINGS in this image, her back and shoulders are clean because wings are composited separately. High-end painterly Korean fantasy game illustration, precise readable silhouette, warm ivory and gold palette with restrained pale-blue shadow tones, detailed precious metal and fabric. Entire figure, lance tip and hair fully visible with about 8 percent empty margin on all sides. Single character on a genuinely transparent alpha background. No wings, no floor, no scenery, no clouds, no large aura or bloom, no lettering, no border.
```

날개:

```text
Use case: game asset. ONE single large feathered angel wing, isolated transparent cutout, to be attached to a character's shoulder in a 2D game. The wing joint (root) sits at the LOWER-LEFT of the canvas and the wing spreads open toward the UPPER-RIGHT, fully extended and majestic: short dense covert feathers near the root, three layered rows, long elegant primary feathers fanning out at the tip. Ivory-white feathers with warm antique-gold rims and faint pale-blue shadow between layers, softly luminous as if lit from within, a few gold filigree clasps near the root. High-end painterly Korean fantasy game illustration, crisp readable silhouette with individually defined feathers. The whole wing visible with about 6 percent margin. Exactly one wing, no body, no second wing, no loose floating feathers, no glow cloud, no background, genuinely transparent alpha background, no text, no border.
```

사신:

```text
Use case: concept-character. Production fantasy RPG summon sprite, transparent isolated cutout. 'The Reaper answering the Call of the Underworld'. A towering hooded death spirit in a tattered black and deep-violet cloak; the lower body has no legs and tapers into long ragged cloth tatters as if rising out of the ground. Inside the hollow hood only darkness with two cold pale-cyan eye glints. Long skeletal armored hands grip an enormous crescent scythe held high behind its shoulder, wound up and ready to sweep down toward the RIGHT; the scythe has a pale bone-and-tarnished-silver shaft and a huge engraved blade with a thin cold cyan edge light. Small chains with tiny soul lanterns hang from its belt. Three-quarter view facing toward the RIGHT, dynamic leaning-forward pose. Dark high-end painterly Korean fantasy game illustration, strong readable silhouette, black, violet and tarnished silver with restrained cyan highlights. Entire figure and entire scythe blade visible with about 8 percent empty margin. Single figure on a genuinely transparent alpha background. No floor, no scenery, no smoke clouds, no large aura, no text, no border.
```

기병:

```text
Use case: concept-character. Production fantasy RPG summon sprite, transparent isolated cutout. 'The Conqueror's Cavalry': one heavily armored imperial lancer riding a barded warhorse at full gallop, strict side view charging toward the RIGHT. The knight leans forward with a long lance couched and pointing to the RIGHT, plumed closed helm, a long torn crimson-and-gold war banner cape streaming back to the left. The horse is mid-gallop with front legs reaching forward, armored chamfron and flowing mane and tail. Rendered as a phantom of conquest: the whole rider and horse are painted in a limited palette of molten gold, amber and deep bronze with dark burnt-umber armor edges and bright white-gold highlights, as if forged from living golden light, but fully opaque and crisply detailed. High-end painterly Korean fantasy game illustration, powerful readable silhouette, sense of speed. Entire horse, rider, lance tip and cape visible with about 6 percent empty margin. Single mounted figure on a genuinely transparent alpha background. No ground, no dust, no scenery, no glow cloud, no text, no border.
```

검:

```text
Use case: game asset. ONE single ornate flying spirit sword, isolated transparent cutout for a 2D game effect. The sword is perfectly vertical and centered with the tip pointing straight UP and the pommel at the bottom. Slender straight double-edged blade of pale polished steel with a luminous cyan-white engraved fuller running along its center, a compact antique-gold crossguard shaped like two small swept wings, a dark indigo wrapped grip, a small gold ring pommel with a short pale tassel. Elegant East-Asian immortal-cultivator flying sword mixed with celestial knight styling. High-end painterly Korean fantasy game illustration, crisp clean edges, symmetrical, highly detailed metal. The whole sword visible with about 6 percent margin, tall portrait composition. Exactly one sword, no hand, no scabbard, no duplicate swords, no glow cloud, no background, genuinely transparent alpha background, no text, no border.
```

### 효과음

기존 음원을 다시 배치하고, 전용 음원 다섯 개(말 울음, 말발굽, 칼 뽑는 소리, 합창, 테이프 되감기)를 더했다. 모두 Freesound의 CC0 녹음이며 출처는 `public/assets/combat-fx/CREDITS.md`의 "천상 증강 음원"에 있다.

### 검증

- `node tests/combat_fx_augments.test.js`: 계약서의 모든 신호에 장면이 있는지, 흉내 낸 WebGL에서 모든 장면과 지속 상태 연출이 오류 없이 도는지, 호스트 연결이 남아 있는지 본다.
- 실험실 `http://localhost:4173/lab/paradise`: 실제 `hfield.js`를 천상 내장 방식으로 돌리고, 서버가 보낼 사건과 `augmentAuras`를 버튼과 슬라이더로 넣는다. `?ui=0&mute=1`로 패널과 소리를 끈다. 콘솔에서 `plab.play(이름)`, `plab.aura(id, 상태)`, `plab.sheet(이름, [[사건, [초, ...], 준비 함수], ...], 영역, 열)`(`?shots=<PNG를 받을 주소>`가 있을 때 그 순간들을 한 장으로 보낸다).
- 실제 낙원 화면은 `node scripts/paradise-lab/server.js`(4175)의 `/lab?scenario=combat&augments=...`로 본다.

## 광폭 (2026-12-03)

광폭 스킬의 연출은 `public/combat-fx-berserk.js`가 맡는다. 판정은 서버의 `berserk.js`가 하고, 이 파일은 서버가 보낸 결과를 장면으로 옮긴다.

### 순서

1. **컷인과 점화.** 광폭 컷인(`berserkCutscene`)은 화면 왼쪽 아래에 뜨는 투명 배경 클립이라 띠처럼 접지 않는다. `UltimateCutscene.play()`는 클립 길이의 60%(`BERSERK_LEAD = .6`)를 돌려주고, 클립은 끝까지 재생되며 스스로 흐려진다. 컷인이 도는 동안 호스트는 `berserk:ignite`를 시전자에게 재생한다(`event.cutMs`에 컷인 길이를 넣는다). 화면 가장자리가 캐릭터의 빛깔(`F.berserk.tones`)로 죄어들고 스킬명이 뜬다.
2. **시전 장면** `skill:<스킬명>`. `after = 컷인 값 - 70ms`에 시작해 2.1~2.45초 동안 시전 장면을 재생한다(`cast`). 때리는 스킬은 장면이 시작한 지 1.3~1.5초에 수치가 들어간다(`impact`, 암살과 역설은 `hits` 두 번). 자신에게 거는 스킬은 `impact: 0`이다.
3. **후속 타격** `berserk:<스킬명> <신호>`. 광폭이 켜진 동안 뒤따르는 피해(잔상, 폭발, 번개, 청정수, 파도, 물결, 잔향)는 0.6초 안에 닿고 전투를 멈추지 않으며 렌즈를 쓰지 않는다.

### 서버와의 약속

- **후속 타격의 이름**: `berserk.js`가 타격을 쌓을 때 신호(`cue`)를 붙이고, `berserk.cueName(hit)`이 `'<스킬명> <신호>'`를 만든다. 필드는 틱 사건의 `source`로, 천상은 `skillName`으로, PVP는 `action: 'tick'` 사건의 `skillName`으로 보낸다. `combat-effects.js`의 `BERSERK_FOLLOWUPS`가 그 이름을 `berserk:` 장면으로 잇는다. 신호를 더하면 세 곳(엔진, 표, 장면)을 함께 고친다. `tests/combat_fx_berserk.test.js`가 빠진 곳을 잡는다.
- **시전의 세부값**: `berserk.scene(card, name, runtime)`이 컷인 정보와 함께 `detail`을 싣는다. `strikes`(타수), `factor`(역설의 배수), `used`(수성못박기가 쓴 시벌론 시간, ms), `lost`(암살의 잃은 체력 비율). 장면은 `S.event.berserkCutscene.detail`로 읽어 동전의 결과, 물마루의 수, 총성의 유무를 서버가 굴린 그대로 보인다.
- **PVP**: 시전의 여러 타격을 스킬 사건 하나로 합쳐 보낸다. 장면의 `hits`가 타수의 시각이다.
- 필드와 월드보스에서는 광폭 컷씬과 이펙트가 재생되는 동안에도 공통 행동 대기시간이 끝나면 다음 행동을 입력할 수 있다. PvP에서도 서버의 행동 대기시간을 따르며, 사건의 시각 연출은 순서대로 재생한다.

### 장면

| 스킬 | 장면 |
| --- | --- |
| 유드 베트 | 대상 둘레의 문자반, 열두 장의 거울로 접히는 세계(`lens:kalei`), 두 바늘이 맞물리며 세로로 벤다. |
| 수성못박기 | 호랑이 줄무늬 파문, 발밑의 못(연못), 달궈진 대못을 주먹으로 내리친다. 쓴 시벌론 시간만큼 물마루가 거듭 번진다. |
| 구국의 결단 | 교지가 펼쳐지고 인장이 찍히면 글이 다섯 빛깔 띠가 되어 귀갑 방벽을 쌓는다. |
| 불사조 : 임계점 | 임계 눈금과 아지랑이(`lens:haze`), 한 점으로 꺼져 든 뒤 푸른 날개. |
| 남아있는 온기 | 김 서린 유리창(`lens:fog`)을 손끝이 동그랗게 닦는다. 물방울이 마나가 된다. |
| 햄이다 | 꺼진 구장, 조명탑, 잔상만 남는 공, 전광판의 구속(일곱 조각 숫자판), 홈플레이트 방벽. |
| 클라이맥스 | 차오르는 파형과 소리의 기둥, 한 박자의 정적, 가로로 베는 드롭. |
| 11수 | 바둑판에 흑백 열 수, 열한 번째 수는 벼락. |
| 윌리더키드 암살 | 흑백 필름(`lens:noir`)과 닫히는 조리개, 붉은 칼자국 하나, 건력이면 총성, 타들어 가는 필름. |
| 청정해역 | 차오르는 바닷물(`lens:tide`), 햇살과 물고기 떼, 물길이 조였다가 빠진다. |
| 이중인격 | 거울 속의 색이 뒤집힌 나(`lens:twin`), 깨진 뒤 두 길로 달려들어 한 점에서 엇갈린다. |
| 상트페테르부르크 역설 | 동전 던지기와 배수 표시, 앞면마다 갈라지는 포대, 일제 사격. |
| 악몽 | 어둠 속에서 뜨는 눈들, 붉은 달의 시계, 칼자국 셋. |
| 의미있는 도전 | 붉은 실 네 가닥, 먹으로 쓰는 유서 석 획과 인장, 매듭 넷. |
| 샷 업 | 도는 패 아홉 장이 허공에서 멎고 서리가 번진다. 조커 한 장이 끼어든다. |
| 나이트피버 | 미러볼과 춤판, 네 박자의 줄무늬, 두 모드의 빛이 겹치는 마지막 포즈. |
| 정신붕괴 | 정신력 눈금이 초록 구체로 뭉치고, 터진 자리의 화면이 녹아 흐른다(`lens:melt`). |

### 쓰면서 정한 것

- **릴**: 렌즈가 비추는 화면(`live.snap`)은 렌즈 노드가 처음 그려질 때 한 번 찍힌다. `live`로 매 프레임 다시 찍으면 캔버스를 통째로 올리므로 무겁다. 암살의 필름은 장면이 바뀌는 세 순간(시전자가 지워진 뒤, 벤 뒤, 타들어 갈 때)에만 렌즈 노드를 새로 만들어 화면을 다시 찍는다.
- **번쩍임**: 화면 전체 섬광은 알파 0.2를 넘기지 않고, 공용 타격(`K.impact`)의 섬광은 끈다.
- **뒤집힌 무대**: 시전자가 오른쪽이면 엔진이 장면을 뒤집는다. 글자, 숫자판, 시계처럼 방향이 있는 면은 폭을 되돌려 바로 읽히게 한다.
- **그림**: 받는 그림 파일은 없다. 코드로 그려 등록한 `paint:` 세 장(조명 원뿔, 패 뒷면, 조커)만 쓴다. 나머지는 면 셰이더 스무 개와 렌즈 일곱 개로 그린다.

### 충전 계기

광폭 스킬 버튼은 세 번째 칸에 두고(사용자 지정 2026-12-03) 원형 계기로 그린다. 서버의 `berserk.gauge()`가 `{ name, charge, rate, activeFrom, activeUntil, readyAt }`를 내려보내고, 화면은 그 값으로 충전을 매 프레임 이어 그린다.

- 캔버스 화면(필드, PVP, 월드보스): `CombatEffects.drawRageDial(ctx, x, y, r, rage, now, { wait, dim })`가 홈, 차오르는 호, 호 끝의 불빛, 열 칸 눈금을 그리고 상태를 돌려준다. 안쪽 글자는 `rageDialText(state)`: 충전 중에는 퍼센트, 다 차면 `발동`, 충전은 끝났는데 재사용 시간이 남으면 그 초, 발동 중에는 남은 지속 시간. 다 차면 맥박이 뛰고 빛이 호를 돈다.
- 레이드(DOM): `.pq-skill-btn .rage-dial`. `--p`에 채움을 넣는 `conic-gradient`다.

### 효과음

실제 녹음 20개를 더했다(호랑이 포효, 망치질, 두루마리, 영사기, 격철, 파도, 물속, 동전, 차단기, 관중 등). 모두 Freesound의 CC0이며 출처는 `CREDITS.md`의 "광폭 음원"에 있다. 사람이 들어 보고 고른 것이 아니라 길이, 음량, 정점 위치를 재서 골랐다.

### 검증

- `node tests/combat_fx_berserk.test.js`: 스킬 표의 17종과 `berserk.js`의 신호마다 장면이 있는지, 흉내 낸 WebGL에서 양쪽 방향으로 오류 없이 도는지, 컷인 뒤의 타격 시각, 계기의 상태 계산, 호스트 연결(점화, 계기, 세 번째 칸, 장면집 태그)을 본다.
- 실험실 목록의 "광폭" 묶음에서 장면을 하나씩 재생한다. `/lab/field?rage=<스킬명>`은 광폭 스킬을 세 번째 칸에 둔 모의 필드다(충전은 초당 5%, 시전 7초 뒤에 후속 타격). 실제 컷인 파일을 쓴다.
- 브라우저 창이 가려져 있으면 `requestAnimationFrame`이 초당 한 번으로 떨어져 타이밍과 렌즈 캡처가 틀린 것처럼 보인다. 창을 보이게 한 뒤에 잰다.
- 화면으로 확인한 것은 실험실의 장면 재생과 모의 필드까지다. PVP와 월드보스의 광폭 흐름, 레이드의 계기는 실제 화면으로 돌려 보지 않았다.

## 조합 무대 (2026-12-03)

카드조합, 전직조합, 각성조합, 광폭조합은 한 전체 화면(`public/fusion-stage.js`, `fusion-stage.css`)을 같이 쓴다. 대시보드의 네 조합 페이지는 빈 자리이고, 그 페이지에 들어가면 `app.js`가 `FusionStageUI.mount({ mode, api, postApi, alert, onProfile, onClose, onMode, bulk })`를 부른다. 다른 페이지로 가면 `unmount()`한다. 판정은 모두 서버가 하고, 무대는 받은 결과를 보여 줄 뿐이다.

### 화면

- 왼쪽(세로 화면은 위)이 제단, 오른쪽(아래)이 카드 목록이다. 제단은 배경 그림 한 장(2D 캔버스) 위에 재료 칸과 보석 자리(DOM), 그 위에 엔진 캔버스 순으로 쌓인다. 위쪽 띠에서 네 조합을 오간다.
- 배경은 조합마다 한 장이다: `public/assets/fusion-stage/sanctum.webp`(카드), `oath.webp`(전직), `observatory.webp`(각성), `pit.webp`(광폭). 받침의 위치는 그림마다 달라서 `MODES[].dais`에 비율로 적어 두었고, 그 받침에 재료 칸을 맞춘다.
- 계기에는 상태와 숫자만 둔다(카드 수, 확률, 확정까지, 골드, 보석과 결정과 조각의 수). 설명 문구는 두지 않는다. 등급은 서버가 준 기호(`𝛧` `𝛴` `𝛀`)를 그대로 쓰고, 자동 선택을 서버에 물을 때만 한글 등급 이름을 보낸다.
- 화면 안에 소리 단추는 없다. 소리 크기는 계정 메뉴의 전체 효과음이 정한다(아래 "소리 설정").

### 순서

1. 조합을 누르면 달아오르는 장면(`fusion:forge:<mode>`)을 `fx.persist`로 틀고, 동시에 서버에 요청한다.
2. 장면은 `meta.impact`(1.9~2.75초)에 재료가 한 점으로 모여 알이 되고, 답이 올 때까지 그 자리에서 뛴다. 답이 먼저 와도 맺음까지는 기다린다.
3. 답이 오면 결과 그림을 받아 둔 뒤 결과 장면(`fusion:reveal:<mode>`, 카드조합 실패는 `fusion:fail`)을 틀고 달아오르는 장면을 멈춘다. 결과 장면의 `meta.dur`(1.15~1.5초)이 지나면 엔진의 카드를 DOM 결과 카드와 이름표로 바꾼다.
4. 답이 온 뒤에 제단을 누르면 남은 연출을 건너뛴다. 움직임 줄이기 설정이면 엔진을 쓰지 않고 결과만 보인다.

고르는 동안의 작은 장면은 `fusion:place`(칸에 올림), `fusion:lift`(내림), `fusion:deal`(자동 선택), `fusion:assist`(보호와 럭키 카드), `fusion:seat`(보석과 결정이 자리에 앉음), `fusion:craft`(조각이 결정이 됨)이다. 받침 위의 진과 떠오르는 불티는 `CombatFX.fusion.ambient(fx, layout, mode)`가 상시로 그린다.

### 장면집과의 약속

- 좌표는 제단 캔버스의 픽셀이다. 무대가 `{ dais, core, slots: [{ x, y, w, h, url }], sockets: [{ x, y, r, url }], result }`를 `event.layout`으로 넘긴다.
- 카드와 보석 그림은 `'img:' + 주소`를 그림 id로 쓴다. 엔진을 만들 때 준 `assetUrl`이 그것을 주소로 푼다. 엔진은 그림을 정사각 512로 다루므로 카드는 `size`에 높이를, `sx`에 폭과 높이의 비를 준다.
- 효과음은 전투 효과음 폴더의 녹음만 다시 쓴다(35종). 새로 받은 음원은 없다.

### 배경 생성 프롬프트

Codex CLI의 imagegen으로 1536x1024를 만들어 webp로 줄였다. 네 장이 같은 구도 문장을 쓰고 앞의 묘사만 다르다.

- 공통(뒤에 붙인다): `Game background painting for a full-screen card fusion screen in a Korean dark-fantasy mobile RPG, painterly high-end concept art, rich color, dramatic volumetric light, deep contrast. Symmetric front view from a slightly raised camera looking into a grand interior. In the lower middle of the frame stands one wide, low, round stone dais seen in gentle perspective as a flat ellipse; the center of the top surface of the dais sits exactly at the horizontal center of the image and about 64 percent down from the top edge. The top of the dais is an empty flat disc with a faintly engraved circular pattern, softly lit from within. The space above the dais is open, empty air with soft light and drifting motes, kept clear for interface elements. The left and right thirds are darker architecture framing the scene; the top edge and all four corners fall into deep shadow with a strong vignette. Absolutely no characters, no creatures, no cards, no floating objects above the dais, no weapons in the foreground, no text, no letters, no numerals, no runes that read as writing, no user interface, no frame, no border, no watermark.`
- sanctum: `An arcane fusion sanctum carved into ancient stone: tall dark pillars and broken arches recede into mist, cold sapphire and teal light spills from cracks and from crystal lanterns set into the pillars, thin streams of pale blue energy rise from the floor. Palette: deep navy, steel blue, teal glow, small warm amber accents from distant braziers. Mood: calm, mysterious, powerful.`
- oath: `A solemn hall of oaths in a great fortress cathedral: towering stone columns hung with long heavy crimson and gold banners without emblems, tall narrow windows high above letting broad shafts of warm golden light fall through dust onto the dais, polished dark marble floor with gold inlay, braziers with steady flames along the sides. Palette: warm gold, bronze, deep burgundy, dark umber shadows. Mood: ceremonial, dignified, triumphant.`
- observatory: `A celestial awakening shrine at the top of a ruined star observatory: a vast circular oculus in the domed ceiling opens onto a deep violet and indigo night sky full of stars and a luminous nebula, moonlight and starlight pour down in a soft column onto the dais, slender white marble columns wrapped in silver filigree, fine glowing constellation lines inlaid into the floor radiate from the dais. Palette: indigo, violet, silver white, touches of pale gold and magenta. Mood: sacred, ethereal, awe.`
- pit: `A sealed pit of rage deep under a volcano: jagged black basalt walls split by glowing crimson fissures, clusters of sharp blood-red crystals grow from the walls and floor edges, massive iron chains hang slack from the darkness above and run along the walls anchored to iron rings in the rock at the far left and right, embers and ash drift upward, the dais is cracked black obsidian with molten red light bleeding through the cracks. Palette: black, charcoal, deep crimson, ember orange highlights. Mood: violent, oppressive, barely contained fury.`

### 검증

- `node tests/fusion_stage.test.js`: 장면 15편이 흉내 낸 WebGL에서 오류 없이 돌고 끝나면 노드가 남지 않는지, 장면이 부르는 소리와 셰이더가 실재하는지, 대시보드의 스크립트 순서와 페이지 연결, 무대가 부르는 API 라우트를 본다.
- 실험실 `/lab/fusion`에서 네 조합의 고르기, 달아오름, 결과, 카드조합 실패와 보호 발동, 결정 제작을 화면으로 확인했다. 실제 서버에 연결한 대시보드에서는 돌려 보지 않았다. 소리는 아무도 듣지 않았다.

## 소리 설정 (2026-12-03)

게임의 소리 크기는 계정 메뉴(대시보드 오른쪽 위, `public/account-gameplay.js`)의 `전체 효과음`, `전체 배경음` 두 슬라이더로만 정한다. 화면마다 따로 있던 소리 켜고 끄기 단추는 없앴다.

- `public/sound-settings.js`가 값을 `localStorage`의 `sound-settings`(`{ sfx, bgm }`, 0~1)에 두고, 페이지의 모든 소리에 곱한다. 소리를 내는 코드를 하나하나 고치지 않고 출구 두 곳을 감싼다: Web Audio는 컨텍스트의 `destination`을 볼륨 노드로 바꿔 주고(효과음), `<audio>`는 `volume`과 `muted`를 감싸 코드가 정한 값에 설정값을 곱한다(되풀이하는 곡은 배경음, 나머지는 효과음). 슬라이더 값은 제곱해서 곱한다.
- 그래서 소리를 내는 다른 스크립트보다 먼저 실려야 한다. 로그인한 모든 페이지는 `server.js`의 응답 훅이 `<head>` 끝에 넣고, 로그인과 캐릭터 선택 화면은 `account_screens.js`의 `head()`가 넣는다.
- 새 코드에서는 `SoundSettings.muted('sfx')`가 참이면 소리를 아예 만들지 않는다. 크기는 따로 곱할 필요가 없다.
- 남겨 둔 예외 두 곳: 로그인과 캐릭터 선택 화면의 소리 단추(그 화면에는 계정 메뉴가 없다), 레이드 페이지의 음량 슬라이더(`pqSound`, 레이드 자체의 배경음과 효과음 비율). 둘 다 전체 설정이 그 위에 곱해진다.
- 검증: `node --test tests/sound_settings.test.js`(값 저장과 알림, 흉내 낸 AudioContext와 `<audio>`에 적용되는지, 화면별 소리 단추가 남지 않았는지). 실제로 들리는 크기는 확인하지 않았다.
