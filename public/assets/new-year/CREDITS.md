# 신년 바다

하늘과 부두, 의자, 앉은 뒷모습은 내장 ImageGen으로 제작했다. `sun.svg`와 조작 아이콘은 직접 그렸다. 넥슨 워헤이븐은 [기존 게임 글꼴](../fonts/warhaven/LICENSE.txt)을 사용한다.

서 있을 때는 선택한 외형의 운영 전신을 표시한다. 고급 산타 딜러장의 운영 이미지는 상반신만 있어 신년 전용 전신 `santa.webp`를 그렸다. 보행은 `walk/`의 138가지 외형을 사용한다. 기본 18종과 운영 아바타 80종, 전직 18종, 각성 4종, 광폭 18종이다. 같은 이름이라도 캐릭터별로 구분한다. 장착한 외형을 따르며 능력치 전용 아바타는 무시한다.

보행 기준 영상은 Higgsfield에서 Seedance 2.6으로 한 편 생성했다. 초당 24장, 총 97장의 옆모습에서 가까운 팔다리와 먼 팔다리를 색으로 분리하고 어깨, 팔꿈치, 손목, 골반, 무릎, 발목과 신발 각도를 추적했다. 가려진 관절은 전후 자세를 바탕으로 추정했다. 0번부터 세면 먼 발은 16번과 57번, 가까운 발은 37번과 78번 부근에서 뒤꿈치가 닿는다.

각 외형의 기존 보행 원화에서 몸통과 팔다리, 머리카락과 옷자락을 나누고 관절 궤적을 체형에 맞춰 다시 적용했다. 양발이 16장 간격으로 번갈아 디디도록 맞추고 발바닥이 닿는 높이와 소품이 팔을 가리는 순서를 복장에 맞게 조정했다. 일부 큰 소품은 걷는 동안 내려놓는다. 각 WebP는 192×256 크기 32장을 8열 4행에 담는다. 기기에서는 이동 거리에 맞는 한 칸만 그린다.

`seated/`는 `walk/`와 같은 파일명으로 138종의 바다를 향한 뒷모습을 제공한다. 기본 복장 18종은 기존 뒷모습에서 분리했고 나머지 120종은 각 전신 이미지를 참고해 새로 그렸다. 각 256×352 WebP에서 위쪽 216픽셀은 상체, 아래쪽 136픽셀은 신발이나 옷자락이다. 뒷면이 없는 의상의 무늬와 재봉선은 앞모습을 바탕으로 재해석했다. 신발과 밑단은 복장에 어울리는 그림을 골라 조합했다. 맨발은 벡터로 그렸다. 착석 동작에는 장비나 손에 든 소품을 표시하지 않는다.

기본 복장 원화의 순서는 다음과 같다.

- 글렌첵, 딜러장, 마쉐비, 뭔마, 빵귤, 안성재
- 에휴에요, 오버라이드, 워뇨띠, 이익태, 일레이나, 일리온
- 제우스, 진필규, 켄시, 키노, 타이란트, 흠시원

소원등은 입체 육각형의 각 면을 투영해 24개 회전 각도로 그려 둔다. SVG 문양과 조작부는 Claude CLI의 Opus 5.6과 함께 설계했다.

`first-light.mp3`는 Suno로 만든 연주곡의 두 번째 버전을 게임에 맞게 편집한 〈첫 해가 뜨는 바다〉다. 마지막 잔향을 첫 소절에 겹쳐 약 152초마다 이어지도록 편집했다. `shore.mp3`는 Sound로 생성한 19초의 파도 소리다. 음악과 파도 소리의 크기는 게임의 전체 배경음 설정을 따른다. `wish.mp3`는 Sound로 생성한 3.7초의 기도 보상 효과음이다. 전체 효과음 설정을 따른다.

일출은 [NOAA의 태양 고도 계산식](https://gml.noaa.gov/grad/solcalc/solareqns.PDF)과 [미 해군 천문대의 일출 기준](https://aa.usno.navy.mil/faq/RST_defs)을 적용했다. 동해안 위도 37.7도에서 해의 가장자리가 수평선에 닿는 시각을 한국 시각 자정으로 옮겼다. 약 185초 뒤 원반이 모두 보이면 아침 풍경으로 천천히 고정한다.

<details>
<summary>배경과 캐릭터 원화 생성 프롬프트</summary>

### sky.webp

```text
Use case: stylized-concept. Create a single original panoramic background painting, very wide 2.55:1 horizontal image for a premium Korean fantasy RPG. The East Sea of Korea in the clear winter moments JUST BEFORE sunrise. A very low PERFECTLY LEVEL ocean horizon exactly 84 percent down the picture. Composition is 84% breathtaking sky, just 16% a narrow calmed ocean strip. We are on the ocean looking out to the flat horizon from sea level. No nearby land, nothing at the bottom edge but ocean. Cinematic meticulously painted animation background, highly detailed realistic volumetric clouds with delicate edges, deep inky ultramarine at the top to periwinkle, soft pink peach coral and intense pale golden yellow at the center of the horizon. A long horizontal aperture of intense bright cream light at the horizon's midpoint, hint of pink rays illuminating the clouds from below. The actual sun has NOT risen yet and is absolutely invisible, no orb or disc. Open clear sky at center. Large sculpted masses of irregularly broken clouds ONLY framing the upper left and upper right, with trailing long ragged rosy high streaks thinning into clear space at center. Scattered flecks of distant cloud, atmospheric luminous depth, luminous warm rims. At the right third, x 77% across frame, on the horizon, small but distinct slim ivory stone lighthouse with red lantern roof, warm golden lamp and tiny keeper's cottage, on a dark rocky island with just a few windswept pines, a couple of warm lights glowing on shore. The lighthouse should be only 1/7 as tall as image and a beautiful recognizable silhouette. Across the far LEFT edge, a few receding craggy wooded headlands with very tiny warm lights along the coastal foot. Blue mist between layers. Vast empty open sea and clear horizon in MEADOW OF LIGHT between 30 and 67% of frame. No boats, no pier, no mountains in center, no birds, no people, no close foreground objects, no text, no UI, no border, no vignette, no lens flares, no moon, absolutely NO SUN DISC. A serene cinematic illustration, subtle painterly brushwork, intense rich complex colors.
```

### pier.webp

```text
Use case: stylized-concept. Generate a game environment foreground sprite. A single wide full-width horizontal strip of a wooden pier floor in winter, a gorgeous detailed hand-painted Korean RPG environment painting, panoramic 3:1. Camera standing on the pier facing out to the ocean, looking down slightly, near-frontal perspective. The ONLY subject is an empty wide platform of deep dark brown wood, from left edge to right edge filling the lower 72 percent of the entire frame with planks. We are standing on that floor and it continues below left, right and bottom edges. The far edge of the deck is a straight perfectly level horizontal beam from left edge of frame to right edge about 28 percent down from top, with a soft messy dusting of fresh snow along it. Beyond the far edge must be TRANSPARENT blank, no backdrop at all, so this isolated foreground can be placed in front of a sea scene. Beautiful richly textured horizontal rows of weathered broad teak timber with thin horizontal gold edges catching the light, staggered seams, wood grain, nails. The warm first light of sunrise from the center beyond the platform reflects on the richly detailed damp wood, especially a path of soft apricot gold reflections in the middle, with outer sides in cool indigo violet shadow. Snow patches only at the very edges. At the far LEFT and far RIGHT near corners of the far edge, include two short dark wooden nautical bollard posts, each wrapped with rope, each with a glowing warm amber traditional metal and glass lantern, each with small snow caps. Just two, on the edges around x=6% and x=94%, not connected to each other. A short length of thick nautical rope runs out to the left and right outer edges of the frame, NOT across the center. Very slight Japanese animation background painterly aesthetic, realistic proportions and lighting, beautifully art directed. Transparent background above. No sky or sea, no distant landscape, no people, no furniture or other objects, no chairs, no overhead lights, no text, no UI, no border, no perspective coming to a point. Keep large floor area free of any obstructions for animated avatars.
```

### 의자 참조 원화

```text
Use case: stylized-concept. One isolated game prop sprite on a TRANSPARENT background. A single beautiful sturdy empty wooden chair at a winter seaside pier, facing STRAIGHT towards the viewer, front view, slight downward view so we see the seat. Detailed hand painted Korean RPG environment art, moderate realism and subtle painterly brushwork. A wide one-person park bench chair, compact and low, curved backrest of three aged honey walnut horizontal slats in a fine dark elegant traditional wrought iron frame, curling ornate iron armrests on both sides and four strong short curved legs. A thin little rim of fresh white snow on top edge of backrest. Small golden rising sun inlaid in center of top horizontal slat, tiny brass nails. Slim warm amber light from behind just grazing the edges of the wood and the metal, soft violet-blue shadows, detailed textures in wood grain. Winter golden early dawn. Chair wide almost square, warm mid-tone chestnut, fully visible from backrest to feet. Put it in the middle with transparent surroundings. No people, no cushions, no ground, no shadow under it, no scenery, no floor, no words, no UI, no frame, NO angled profile.
```

### chair.webp

```text
Use case: stylized-concept. Transform the attached chair sprite into its exact opposite view, the REAR VIEW. Rotate the chair 180 degrees around its vertical axis. The seat faces AWAY from the viewer directly toward the ocean, which is invisible. We see the BACK PANEL. A simple isolated square game sprite of the BACK of the chair, on transparent. Two rear legs and black iron vertical supports in the foreground. Three curved horizontal walnut wooden slats joining them, an engraved golden rising sun in the middle of the BACK, thin frosty snow along top. The seat and armrests are on the OTHER side of the slats, obscured by the back, only a hint of the armrests visible around each side. No visible seat cushion, absolutely no plank top of the seating surface in foreground. A slight downward looking view from behind. Clear between all four legs below the rear seat beam. Lighting soft violet shadows, warm amber rimlight. Painterly Korean winter RPG prop, centered, fully visible isolated clean silhouette. No characters, no environment or floor, no shadow under it. Background must be TRANSPARENT.
```

### 기본 18종 착석 원화

```text
Use case: stylized-concept. Reference is an atlas of 18 different fantasy game characters arranged in a strict grid of six columns by three rows. Make a corresponding transparent game sprite sheet for a winter seaside game, with EXACTLY 18 different separate back-views of these characters, SIX ACROSS in each of THREE ROWS. 2:1 horizontal image. It is crucial to preserve ORDER, character hair colors, genders, silhouettes, hats and costumes. Change pose for all characters: seen DIRECTLY FROM BEHIND, they all sit relaxed upright and look straight AWAY, towards the distant sea. No faces visible on anyone. WE ONLY SEE THE BACK OF THEIR HEADS AND SHOULDERS DOWN TO THE WAIST behind an imaginary chair. Portrait cutouts, fully opaque hair and bodies, crop cleanly along a horizontal line at belt. NO chairs in the image. Relaxed arms down at sides. NO hands, NO feet, NO weapons or props at all. Each cutout centered in its own identically sized invisible grid cell. Transparent empty margins between each, tops of heads aligned. Leave enough horizontal and vertical space that no parts touch. No overlap. Painterly detailed semi-real anime RPG game art with soft warm gold rimlight from behind and cool violet shade on their backs. Please identify each from reference and follow this order:
Row 1: man short black hair priest brown coat and gold scarf, young woman black bob black top, young woman black high ponytail white martial tunic, broad boxer man short black hair white sleeveless sports shirt, woman long dark brown hair black cat ears headband navy coat, black slicked hair man black suit.
Row 2: young woman long dark purple hair lavender ribbon cat ears, young woman big magenta pink twin spiral curls with black beret, woman long wavy warm brown hair white shirt, red baseball cap man white baseball shirt with red sleeves, young woman long white hair white and blue cape, young man tousled black hair yellow red blue colorful jacket.
Row 3: young man cropped black hair black T-shirt, man navy baseball cap white baseball jersey, man shoulder length wavy black hair dark navy coat, young man reddish tousled hair white shirt, man spiky dark hair dark armor, young woman long black hair white shirt black vest. Exactly 6 columns x 3 rows, NO NUMBERS, NO TEXT, NO GRID LINES, NO BACKGROUND, all 18 characters face away.
```

</details>

<details>
<summary>보행 원화 생성 프롬프트</summary>

내장 ImageGen에 4열 2행 보행 자세 도안과 운영 전신 원화를 차례로 전달했다. 소품을 가슴 높이로 드는 다섯 명은 먼쪽 팔을 굽힌 별도 도안을 썼다. 도안의 한 칸마다 한 동작이 들어간다. 결과물은 발목과 바닥 위치를 정렬해 칸당 320×384픽셀의 투명 WebP로 묶었다.

```text
Production 2D game animation sprite atlas, landscape 1.4:1. TWO references: image 1 is a strict full-body WALK CYCLE pose template. Image 2 is my existing game sprite, use its exact character design and rendering. Redraw this same character eight times IN PLACE replacing each of the eight blue mannequins with the character. Match their precise arm and leg placements including which knee is bent; dark navy limbs are on the near side and pale limbs on far side. DO NOT render the mannequins. All face RIGHT in full SIDE PROFILE with the head facing straight to the right. Preserve the hairstyle, face, body proportions, clothing, original colors, equipment and fine detailed painterly realistic Korean RPG rendering of image 2. %DETAIL% Render eight genuinely different anatomical poses, with natural weight shift, arms swinging opposite legs, hair and clothing moving, torso turning slightly. Row 1: near leg stretched forward in contact, weight down with rear leg lifted, passing with feet nearly together, lifted knee advancing. Row 2: OTHER leg in front, corresponding alternate down, passing, advancing. Perfectly aligned TWO ROWS by FOUR COLUMNS equally spaced, hips centered within each cell, same height and scale for each. Entire head and feet inside each box with a small transparent margin, no touching, no overlapping, clean transparent background without shadows, floor, ground, grid lines, effects, labels, captions or letters. This is a walk cycle, not repeated standing poses.
```

글렌첵, 빵귤, 일레이나, 켄시, 타이란트의 공통 지시문

```text
Production 2D game animation sprite atlas, landscape 1.4:1. TWO references: image 1 is a strict full-body WALK CYCLE pose template. Image 2 is my existing game sprite, use its exact character design and rendering. Redraw this same character eight times IN PLACE replacing each of the eight blue mannequins with the character. Match their precise arm and leg placements including which knee is bent; dark navy limbs are on the near side and pale limbs on far side. DO NOT render the mannequins. All face RIGHT in full SIDE PROFILE with the head facing straight to the right. Preserve the hairstyle, face, body proportions, clothing, original colors, equipment and fine detailed painterly realistic Korean RPG rendering of image 2. %DETAIL% Render eight genuinely different anatomical poses, with natural weight shift, only the NEAR arm swinging opposite the near leg, far arm stays bent in front, hair and clothing moving, torso turning slightly. Row 1: near leg stretched forward in contact, weight down with rear leg lifted, passing with feet nearly together, lifted knee advancing. Row 2: OTHER leg in front, corresponding alternate down, passing, advancing. Perfectly aligned TWO ROWS by FOUR COLUMNS equally spaced, hips centered within each cell, same height and scale for each. Entire head and feet inside each box with a small transparent margin, no touching, no overlapping, clean transparent background without shadows, floor, ground, grid lines, effects, labels, captions or letters. This is a walk cycle, not repeated standing poses. EXTREMELY IMPORTANT: anatomical accuracy. EXACTLY TWO ARMS, TWO HANDS in each frame according to the guide. One hand is always busy carrying a single item in front of the chest, leaving only one arm that swings. The background and foreground arms are both fully specified. Absolutely NO third arm, extra hands or duplicate objects.
```

`%DETAIL%`에 적용한 캐릭터별 문구

- 글렌첵 — The far hand holds ONE SINGLE open book at chest level throughout. The near arm holds only the short crucifix by his side as it swings. Keep the long brown coat and orange checked shirt. No book at all behind his back, ever.
- 딜러장 — She carries a small dagger in each hand in a low grip, straightening up into a smooth deliberate walk.
- 마쉐비 — Preserve her high ponytail, white robe, blue sash and black leggings. No floating magic.
- 뭔마 — His boxing gloves hang low, swinging in rhythm as he walks. Rolled sleeves and white button up shirt with leather shoulder accents and brown trousers.
- 빵귤 — Keep her tiny dark cat ears, navy coat, pale lace skirt, black stockings, heeled boots and slim blue crystal staff carried vertically in her FAR HAND only, always at chest level. Exactly ONE free arm (the nearer dark one) swings, never the far one. Each pose has ONE hand at chest level gripping the staff and ONE lower hand. No other hands.
- 안성재 — Keep the black suit. Carry his handgun and short silver blade down low beside the body.
- 에휴에요 — Keep her tiny horns, purple hair, small violet wings, layered gothic dress and stockings.
- 오버라이드 — Keep her pink spiral pigtails, hat, gray sporty shirt with shorts and high dark boots. Carry the short wand low by her side.
- 워뇨띠 — Keep the loose white blouse, long brown wavy hair, wide charcoal cargo pants and white sneakers.
- 이익태 — Keep the red baseball cap, white jersey with long red sleeves, black pants and bright red shoes.
- 일레이나 — Preserve her long silver-white hair, white navy and gold mage outfit, tall boots. Always carrying exactly one small gold coin pinched in the FAR ARM bent at chest height. Her one other arm is the ONLY arm that swings. NEVER draw two swinging arms. Just ONE low swinging empty hand and ONE high coin-holding hand per pose.
- 일리온 — Keep his bright red yellow and blue multicolored shirt, black jeans, white blue sneakers and a fan of cards in his hand.
- 제우스 — Keep his black t-shirt, gold belt, black pants and boots, gold bar held low in one hand. No flying bars.
- 진필규 — Keep his navy baseball cap, white jersey, navy pants, baseball glove on one hand and white baseball in the other.
- 켄시 — Keep his shoulder-length hair and dark navy jacket and boots. He always carries ONE microphone in the far hand held against his chest. ONLY the empty near hand swings in time with the walk. Exactly ONE microphone and TWO hands only per frame.
- 키노 — Keep his reddish hair, white T-shirt and dark cargo pants, red white sneakers.
- 타이란트 — Keep dark armour and a single huge steel greatsword balanced over his FAR SHOULDER. The FAR ARM firmly grips the handle at chest level in ALL frames. Only his one EMPTY NEAR hand swings. Only ONE low hanging hand and one chest-high hand holding the grip per pose. Two hands total.
- 흠시원 — Keep her long straight black hair, white blouse, black vest and tight black trousers, dark boots and a small dagger.

켄시의 재킷 뒤쪽 추가 수정

```text
Edit my transparent walking sprite atlas. Precise local repair ONLY, with all 8 poses and their spacing, rendering, anatomy, black jacket and outfit, microphone and appearance kept exactly unchanged. In the TOP ROW FOURTH CELL (top right man), there is a small erroneous black gloved hand and fingers dangling from UNDER THE REAR HEM OF HIS JACKET, at his rear hip just behind his buttock on the left, below the triangular tip of the jacket. Erase the extra fingers and glove behind the leg, restore the lower hem to clean black cloth and transparent empty space behind his back trouser leg. Only TWO gloved hands per character: his far one holding a microphone at chest height, and the near hand that swings with his stride. Preserve all the correct hands. Maintain exactly 4 columns by 2 rows, original scale and spatial alignment, same 1.4:1 frame, blank transparent background. No ground or shadows or labels.
```

</details>

<details>
<summary>아바타, 전직, 각성, 광폭 보행과 고급 산타 원화 생성 프롬프트</summary>

내장 ImageGen에 8열 4행 자세 도안과 네 명의 외형을 차례로 전달했다. 아래 공통 지시문에 각 묶음의 의상 지시문을 이었다.

> Use case: animation game sprites. One wide 1.4:1 transparent production sprite atlas. REFERENCE 1 is the exact grid and body poses to trace; reference 2 shows four designs from my game left to right. Replace each blue mannequin in reference 1 exactly in place with a detailed painterly Korean fantasy RPG full body side view of the matching design. Strict FOUR horizontal ROWS each containing exactly EIGHT evenly spaced frames of that one character walking to the RIGHT. Row 1 = leftmost design, row 2 = second design, row 3 = third design, row 4 = fourth design. 32 complete characters total, keep all their feet and heads inside their own cells, no overlap. True walk cycle in each row: near foot contact forward, recoil, passing pose, lift rear knee, opposite leg forward contact, down, passing pose, lift near knee. Follow the different blue skeleton poses closely. Dark limbs are near and light limbs are far. Two arms and two legs per figure. Consistent outfits, shoes, hair, facial identity, proportions and size, show the alternating leg bends and opposite arm swings. Right profile exactly, no walking towards viewer. Skip bulky handheld props so both arms swing freely. Do not draw the mannequins, the guide or any grid. No text, no numbers, no floor, no shadows. Transparent background.

#### 빵귤 수영장 파티 · 딜러장 수영장 파티 · 흠시원 수영장 파티 · 에휴에요 수영장 파티

> Beach party skins for four adult characters. Swimwear is practical and opaque. First with pale aqua chiffon cover-up, second in yellow and black with trails of ribbon, third in black with sunglasses, fourth a purple haired adult demon sorceress with folded wings and black beach dress. Neutral walk with clothing moving in breeze.

#### 글렌첵 정장 · 진필규 정장 · 마쉐비 치어리더 · 뭔마 범죄도시

> Row 1 = heavier stocky groom, formal black tuxedo and bowtie. Row 2 = black suit and tie with black knee pads. Row 3 = high ponytail, white striped baseball top, navy shorts, white sport shoes. Row 4 = muscular boxer, gray formal suit, brown leather gloves.

#### 오버라이드 백만뷰 · 일레이나 피규어 · 타이란트 도깨비 · 켄시 홍백가합전

> Keep the distinct art styles. 1 red cartoon twin tails hoodie, 2 white hair anime magician white pullover white tights, 3 dark coat and turtleneck with glasses, 4 black formal long coat grey waistcoat messy hair. Hands empty.

#### 제우스 월즈 · 빵귤 고급 수영장 파티 · 딜러장 고급 수영장 파티 · 흠시원 고급 수영장 파티

> 1 man white track jacket black pants, 2 adult woman pale peach summer dress and heeled sandals, 3 adult woman white beach sports outfit with beret leg warmers and ribbons, 4 adult woman green swimming costume brown hair sunglasses barefoot. Functional game reference, neutral gait.

#### 에휴에요 고급 수영장 파티 · 마쉐비 고급 치어리더 · 타이란트 고급 도깨비 · 제우스 고급 월즈

> 1 purple haired adult elven fighter coral sarong and sunglasses, 2 brown ponytail sporty fan white jersey denim shorts white sneakers, 3 man gray high neck sweater, 4 man in white cap and black jacket. Free hands.

#### 뭔마 고급 범죄도시 · 이익태 5강진출 · 빵귤 드레스 · 빵귤 고급 드레스

> 1 bulky man in vivid blue suit, 2 stylized baseball mascot with red cap, 3 bride in flowing ivory gown, 4 princess in blue layered ballgown with sheer veil. For dresses show moving hems, just the foot passing under the cloth each step. Fit detail in the cell. No props.

#### 뭔마 러블리 · 뭔마 고급 러블리 · 글렌첵 나만아니면돼 · 오버라이드 1억뷰

> 1 very strong man pink t shirt, black trousers and light pink sneakers, 2 muscular man with pink eyewear dark blue tee black trousers and black sneakers with pink trim, 3 large man in a white clergy robe with gold trim, 4 red curly pigtails and red white black outfit in anime style.

#### 일레이나 단발 · 진필규 메이저리거 · 켄시 킥백 · 타이란트 오징어게임

> 1 white bobbed hair anime adventurer in black and white with leggings and high boots, 2 baseball player all white uniform and royal blue, 3 man black tracksuit with golden side stripes, 4 man in formal black suit. Free hands.

#### 타이란트 고급 오징어게임 · 마쉐비 아이돌 · 워뇨띠 아이돌 · 키노 아이돌

> 1 man in graphite formal suit; 2 long blonde hair orange-brown flared trousers; 3 woman all white snow costume fur hat with white boots; 4 man in blue hairstyle and wide black suit. Empty hands.

#### 마쉐비 고급 아이돌 · 워뇨띠 고급 아이돌 · 키노 고급 아이돌 · 딜러장 산타

> 1 blonde high ponytail in glittering black stagewear and heels. 2 dark brown long hair black ruffled stagewear black tights and high boots. 3 pink haired dancer in light blue star jacket, baggy jeans and white sneakers. 4 short black bob red santa dress hat white fur and red boots.

#### 딜러장 고급 산타 · 이익태 국가대표 · 안성재 흑백요리사 · 안성재 미쉐린

> First reference is only a portrait: extend to full body for each step, short dark bob, red winter hat with a tiny bow, ivory white Christmas coat dress with white trim, white knee boots, gift girl. Second row baseball player in white black cap and black belt. Third row cook in all black. Fourth row cook in white shirt and black pants. Empty hands.

#### 흠시원 데블스플랜 · 흠시원 고급 데블스플랜 · 빵귤 MZ사원 · 딜러장 체리 바이트

> 1 black pants white blouse and dark apron, 2 all black sweater pants and heels, 3 office employee white blouse pencil skirt staff badge tights heels, 4 white and red festive Santa dress, white elf hood and white fur high boots.

#### 마쉐비 DVA · 뭔마 이터널스 · 일리온 2018 · 워뇨띠 란도랜드2

> 1 female futuristic blue white racing suit with pink accents and brown ponytail. 2 bulky golden plated armor. 3 young man spiky short hair white-grey jacket black skinny jeans and white shoes. 4 young woman pink hoodie and navy baggy pants white shoes. No weapons.

#### 키노 란도랜드2 · 빵귤 [1차]유니크 빵귤 · 뭔마 [1차]유니크 뭔마 · 글렌첵 [1차]유니크 글렌첵

> 1 rose suit and dark sneakers, 2 witch in black dress short brown hair scarlet bow, 3 pirate captain in burgundy and gold frock coat and hat, 4 stocky farmer in brown dungarees and orange shirt.

#### 오버라이드 [1차]유니크 오버라이드 · 일레이나 [1차]유니크 일레이나 · 진필규 [1차]유니크 진필규 · 켄시 [1차]유니크 켄시

> 1 red curly pigtails blue white maid outfit in anime style, 2 long pale blue hair and flowing layered light blue gown in anime style, 3 khaki expedition clothing ranger cap and backpack, 4 red blue diamond print cloak white blouse black pants. Costume and hair stay inside each cell.

#### 제우스 [1차]유니크 제우스 · 타이란트 [1차]유니크 타이란트 · 마쉐비 [1차]유니크 마쉐비 · 딜러장 [1차]유니크 딜러장

> 1 young man wearing black robe and red gold scarf. 2 man with wide black gat hat and flowing traditional black robe. 3 pink pigtails metallic red blue trousers and jacket. 4 black dress white peter pan collar. No magic or props.

#### 이익태 [1차]유니크 이익태 · 안성재 [1차]유니크 안성재 · 흠시원 [1차]유니크 흠시원 · 일리온 [1차]유니크 일리온

> 1 man in white green purple astronaut suit glasses. 2 black and red dashing vampiric long cape. 3 woman in black evening gown with red corsage. 4 man in red vintage top hat, orange necktie, purple velvet tailcoat.

#### 워뇨띠 [1차]유니크 워뇨띠 · 키노 [1차]유니크 키노 · 딜러장 2026X-MAS 딜러장 · 마쉐비 2026X-MAS 마쉐비

> 1 black feather sorceress with dramatically sculpted dark long gown in black and antique gold. 2 dark haired magician in purple suit green brocade vest. 3 adult sorceress with hair in bun, red Christmas swimming costume and white trim. Row 3 must be side view facing right. 4 red glittering holiday dress with short train, white sleeves and gold winter boots. Hands empty.

#### 빵귤 2026X-MAS 빵귤 · 안성재 2026X-MAS 안성재 · 오버라이드 2026X-MAS 오버라이드 · 워뇨띠 2026X-MAS 워뇨띠

> 1 short red winter dress with white trim matching red rose at temple, black tights and ivory heels. 2 Santa suit in red black boots and black belt. 3 anime adventurer with twin tails and reindeer antler headband red and white holiday dress, white tights and boots. 4 red ruffled skirt and red crop top with knee height ivory leg warmers. No props.

#### 일레이나 2026X-MAS 일레이나 · 진필규 2026X-MAS 진필규 · 타이란트 2026X-MAS 타이란트 · 에휴에요 캔디팝

> 1 long white hair anime wizard, detailed red christmas cape with white fur and beret, 2 uniformed baseball player in blue and white with Santa cap, 3 white shirt and dark trousers with Santa cap black boots, 4 anime purple hair, purple and white hooded sports outfit and black tights with purple shoes.

#### 글렌첵 전직 · 딜러장 전직 · 마쉐비 전직 · 뭔마 전직

> 1 bulky black priest cloak with white cross patches, 2 red leather biker jacket and black pants combat boots, 3 long blonde hair, short pink tabard with black leggings and boots, 4 strong boxer white shirt black vest and pants with leather boxing gloves.

#### 빵귤 전직 · 안성재 전직 · 에휴에요 각성 · 에휴에요 전직

> 1 blue bolero white skirt, dark stockings. 2 tall man all black turtleneck and combat boots. 3 purple long hair anime mage with purple gothic gown. 4 purple haired anime school uniform with navy dress and small bat wings. Hands free.

#### 오버라이드 전직 · 워뇨띠 각성 · 워뇨띠 전직 · 이익태 전직

> 1 red twin pigtails, white and red jacket, black red tights pink sneakers. 2 brown long hair black sports top loose grey trousers, 3 silver grey sleeveless hoodie and cargo joggers, 4 man in red sports shirt and cap with red dark sports shoes. Hands free.

#### 일레이나 전직 · 일리온 각성 · 일리온 전직 · 제우스 전직

> 1 white hair anime mage in black white clothes with dark boots, 2 man black hood white tee ripped dark blue jeans, 3 man bright blue zip hoodie, blue jeans white shoes, 4 man black bomber jacket and crew shirt black trousers and black shoes. Hands free.

#### 진필규 전직 · 켄시 전직 · 키노 각성 · 키노 전직

> 1 baseball player in white shirt, black cap and black pants with knee pads. 2 man black long jacket, white shirt black jeans. 3 man in midnight blue pantsuit white sneakers, 4 man in dark green track jacket, black cargo pants, white shoes.

#### 타이란트 전직 · 흠시원 전직 · 글렌첵 광폭 · 딜러장 광폭

> 1 man with long dark charcoal trench coat, 2 female chef with white shirt, black fitted pants and boots, 3 large man Korean rainbow sleeves, red traditional coat and navy trousers, white shoes. 4 woman in black layered ballgown. No props.

#### 마쉐비 광폭 · 뭔마 광폭 · 빵귤 광폭 · 안성재 광폭

> 1 woman in short deep red sleeveless dress long ponytail, 2 burly boxer in tiger print tracksuit, 3 woman in flowing white layered chiffon long dress, 4 man in pale ivory combat jacket and black trousers. Free hands.

#### 에휴에요 광폭 · 오버라이드 광폭 · 워뇨띠 광폭 · 이익태 광폭

> 1 anime violet haired mage black and purple ballgown and small horns. 2 red anime curled pigtails, black military hat, black red leather uniform and boots. 3 woman in black sporty fitted top and long black combat trousers, 4 man wearing black baseball uniform, black cap, glasses. No effects.

#### 일레이나 광폭 · 일리온 광폭 · 제우스 광폭 · 진필규 광폭

> 1 white haired anime magician in maroon and black long coat, 2 fighter long leather black coat and bare midriff, 3 man white sports jersey, black trousers, white shoes, 4 man blue baseball shirt and hat, white pants. No props.

#### 켄시 광폭 · 키노 광폭 · 타이란트 광폭 · 흠시원 광폭

> 1 man black suit and dark green vest, 2 male black tank top baggy brown pants black shoes, 3 man light gray suit black tie dark shoes, 4 woman red dress with black blazer and black heels. No props.

추가 투명 배경 지시문

> True transparent RGBA alpha channel outside the figures, no ambient shadows or white matte whatsoever. Every column retains one clear separation gap.

남은 배경 제거

> STRICT cutout task: completely remove the pale cream background from this sprite sheet including all shadows. 32 separate cutout sprites fully isolated over 100% transparent, keep source art, silhouette and position of each of the 32 sprites. All negative space including the gaps inside silhouettes must be transparent. Preserve all feet and walking positions, 8 across by 4 down. True transparent RGBA alpha channel outside the figures, no ambient shadows or white matte whatsoever. Every column retains one clear separation gap.

#### santa.webp

> Use case: animation game sprites. Generate one full body standing idle RPG game sprite on a completely transparent background. Single adult woman in the exact detailed ivory Christmas coat dress, white fur knee boots, red ribbons and cap of the first image. For the face and hair use the LEFTMOST portrait from the second reference: short straight black bob, bangs and a red Santa hat. One woman only, no other people. She is standing still in a natural three quarter stance, facing right, elbows relaxed and both hands holding a small red ribbon-wrapped box in front, boots on level ground just apart. Elegant painterly detailed render that matches the first image. Include the entire person head to toe, no ground, shadow or matte. Portrait format. RGBA cutout.

</details>

<details>
<summary>착용 외형별 착석 원화 생성 프롬프트</summary>

내장 ImageGen에 운영 복장의 전신을 4열 3행으로 배치해 전달했다. 고급 산타는 신년 전용 전신을 참고했다. 각 묶음에 공통 지시문과 그 아래의 복장 지시문을 함께 썼다.

> Use case: game sprite atlas. Reference image is my game cast in a strict 4 COLUMN by 3 ROW GRID. Illustrate exactly the same 12 costumes in the same grid positions for a Korean fantasy RPG. The image is a production atlas of 12 separate REAR VIEW bust sprites, all seated facing directly AWAY from the camera looking straight north at the horizon in a calm resting posture. Back of head, neck, both shoulders and upper torso to waist ONLY in every cell, exactly perpendicular to camera. No faces or profiles, no front details on backs. Arms relaxed close at sides. No chair, no weapon, no handheld objects, no legs, no foreground, text, labels, outline, lines, watermarks or scenery. Preserve in each cell the character's exact hairstyle and hair color, costume, clothing colors, accessories and distinctive silhouette. The art should look like the reference, rich detailed painterly fabric and fine hair, a very thin amber sunrise rim light around their crown and shoulders. Body occupies 88% of cell height. Show entire crown with hat or hair accessories, square shoulders at the same height, cropped horizontally at waist. Preserve equal spacing with large clear air gaps between ALL figures, especially vertically. Exactly 4 separate figures per row, 3 rows, total 12, wide 4:3 canvas. True transparent RGBA alpha background around each isolated sprite, no halos or gradient matte.

#### 1번째 묶음

- 빵귤 수영장 파티 · 딜러장 수영장 파티 · 흠시원 수영장 파티 · 에휴에요 수영장 파티
- 글렌첵 정장 · 진필규 정장 · 마쉐비 치어리더 · 뭔마 범죄도시
- 오버라이드 백만뷰 · 일레이나 피규어 · 타이란트 도깨비 · 켄시 홍백가합전

> Row 1: high ponytail in pale translucent blue beach wrap, dark bun with white flower in yellow green beachwear, long wavy black hair and dark swim top, purple horns hair and folded violet wings. Row 2: stocky black tuxedo, neat black suit, light brown high ponytail striped white baseball top, broad grey suit. Row 3: chibi red spiral pigtails in red hoodie, snow-white long hair in white sweatshirt, short black hair and dark high-collar coat, wavy shoulder-length black hair over a formal black coat.

#### 2번째 묶음

- 제우스 월즈 · 빵귤 고급 수영장 파티 · 딜러장 고급 수영장 파티 · 흠시원 고급 수영장 파티
- 에휴에요 고급 수영장 파티 · 마쉐비 고급 치어리더 · 타이란트 고급 도깨비 · 제우스 고급 월즈
- 뭔마 고급 범죄도시 · 이익태 5강진출 · 빵귤 드레스 · 빵귤 고급 드레스

> Row 1: a man with dark wavy hair in white track jacket, woman with a bun wearing pale peach lace, white beret and white summer costume, long-haired woman in green resort wear. Row 2: purple ponytail horns and coral sarong, long high ponytail and white fan jersey, tall man with dark charcoal turtleneck, young man with white ball cap and black jacket. Row 3: powerful man with blue suit, red-cap baseball mascot wearing white jersey, bride with intricate hair bun and white halter wedding dress, princess with silver tiara and full ice-blue veil.

#### 3번째 묶음

- 뭔마 러블리 · 뭔마 고급 러블리 · 글렌첵 나만아니면돼 · 오버라이드 1억뷰
- 일레이나 단발 · 진필규 메이저리거 · 켄시 킥백 · 타이란트 오징어게임
- 타이란트 고급 오징어게임 · 마쉐비 아이돌 · 워뇨띠 아이돌 · 키노 아이돌

> Row 1: broad pink T-shirt with black shoulder-length hair, navy workout tee, white clergy coat gold trims, bright red spiral twin tails black beret, white and red fantasy costume. Row 2: anime white bob, white and blue; white sports jersey with royal blue baseball cap; curly black-haired man black tracksuit yellow shoulder stripes; neatly combed hair and dark blue suit. Row 3 charcoal suit, straight long blonde hair and copper stage outfit, fuzzy white pompom cap and white fur-trimmed costume, vivid blue hair black suit.

#### 4번째 묶음

- 마쉐비 고급 아이돌 · 워뇨띠 고급 아이돌 · 키노 고급 아이돌 · 딜러장 산타
- 딜러장 고급 산타 · 이익태 국가대표 · 안성재 흑백요리사 · 안성재 미쉐린
- 흠시원 데블스플랜 · 흠시원 고급 데블스플랜 · 빵귤 MZ사원 · 딜러장 체리 바이트

> Row 1: platinum high ponytail sparkly black one-shoulder costume, long brown hair black ruffled costume, male bubblegum pink hair light blue star-pattern jacket, woman in red Santa suit with red Santa cap. Row 2: woman wearing fur trimmed ivory hooded coat with red Santa cap and red bows, white baseball jersey and black cap, male chef in all black suit, man in white shirt and black gloves. Row 3: long-haired woman white blouse with crisscross black harness straps, long black hair black off-shoulder sweater, black bob white buttoned office blouse with black lanyard, woman in white heart-print furry festive hood with floppy ears and red trim.

#### 5번째 묶음

- 마쉐비 DVA · 뭔마 이터널스 · 일리온 2018 · 워뇨띠 란도랜드2
- 키노 란도랜드2 · 빵귤 [1차]유니크 빵귤 · 뭔마 [1차]유니크 뭔마 · 글렌첵 [1차]유니크 글렌첵
- 오버라이드 [1차]유니크 오버라이드 · 일레이나 [1차]유니크 일레이나 · 진필규 [1차]유니크 진필규 · 켄시 [1차]유니크 켄시

> Row 1: brown ponytail with pink white blue racing suit; bronze gold armor; male spiky dark hair in silver bomber; female with white beanie pink hoodie long hair. Row 2: male in dusty pink suit; female with black bob big scarlet bow and black puff sleeve dress; burgundy pirate with tricorn hat; huge man in orange plaid shirt brown dungarees. Row 3: red twin spirals in blue white frilly maid costume black bow; silver-blue flowing hair with ice blue gown; tan cap, khaki adventurer and small technical backpack; dark curls wearing red and blue diamond print cloak.

#### 6번째 묶음

- 제우스 [1차]유니크 제우스 · 타이란트 [1차]유니크 타이란트 · 마쉐비 [1차]유니크 마쉐비 · 딜러장 [1차]유니크 딜러장
- 이익태 [1차]유니크 이익태 · 안성재 [1차]유니크 안성재 · 흠시원 [1차]유니크 흠시원 · 일리온 [1차]유니크 일리온
- 워뇨띠 [1차]유니크 워뇨띠 · 키노 [1차]유니크 키노 · 딜러장 2026X-MAS 딜러장 · 마쉐비 2026X-MAS 마쉐비

> Row 1: dark robe and striped red yellow scarf, traditional Korean robes with wide brimmed black gat, pink twin pigtails red and blue metallic jacket, short black bob and black bow and white collar. Row 2: man in sci-fi white green purple armor, black-haired vampire in black cape and red collar, woman with long black hair in dark lace, man with orange bow tie and tall purple hat decorated with cards. Row 3: black feathered sorceress with black swept horns, man in purple suit green collar, adult woman with topknot in red white Christmas beachwear, brown wavy long hair and glitter red dress, red big bow.

#### 7번째 묶음

- 빵귤 2026X-MAS 빵귤 · 안성재 2026X-MAS 안성재 · 오버라이드 2026X-MAS 오버라이드 · 워뇨띠 2026X-MAS 워뇨띠
- 일레이나 2026X-MAS 일레이나 · 진필규 2026X-MAS 진필규 · 타이란트 2026X-MAS 타이란트 · 에휴에요 캔디팝
- 글렌첵 전직 · 딜러장 전직 · 마쉐비 전직 · 뭔마 전직

> Row 1: woman in red holiday dress with short bob and tiny hat, man in classic Santa costume with hat, anime girl with curled red twin tails reindeer antlers red and white dress, brunette wearing draped red dress. Row 2: anime mage white hair and red winter beret with maroon cape, baseball player white and blue jersey Santa cap, man in white shirt and Santa cap, purple hair and purple white hooded sportswear. Row 3: heavyset dark-haired priest black coat and white cross patches, black high ponytail red leather jacket, flowing blonde hair pink tunic, stocky boxer white shirt black vest.

#### 8번째 묶음

- 빵귤 전직 · 안성재 전직 · 에휴에요 각성 · 에휴에요 전직
- 오버라이드 전직 · 워뇨띠 각성 · 워뇨띠 전직 · 이익태 전직
- 일레이나 전직 · 일리온 각성 · 일리온 전직 · 제우스 전직

> Row 1: dark bob with white and blue bolero, short hair man in black turtleneck, flowing purple hair and horns with purple gothic gown, purple hair horns and navy schoolgirl dress with little wings. Row 2: curly red twin tails short white and red jacket, brown long hair and black athletic top, gray sleeveless hoodie hood up and long brown hair, man in red athletic tee. Row 3: long white hair in dark bow and white navy sailor collar, man with black hood up and black jacket, male with short dreadlocks and bright blue jacket, man black hair in black bomber jacket.

#### 9번째 묶음

- 진필규 전직 · 켄시 전직 · 키노 각성 · 키노 전직
- 타이란트 전직 · 흠시원 전직 · 글렌첵 광폭 · 딜러장 광폭
- 마쉐비 광폭 · 뭔마 광폭 · 빵귤 광폭 · 안성재 광폭

> Row 1: muscular baseball player in ivory with black cap, man fluffy shoulder length hair black formal overcoat, man in dark midnight blue pantsuit, man with short dark hair and dark green tracksuit top. Row 2: tall dark charcoal trench coat, long straight dark brown hair white blouse black harness, broad man in Korean multicolor rainbow sleeves red traditional garment white headband, dark updo black layered ball gown. Row 3: elegant high ponytail dark red sleeveless dress, powerful man in tiger print tracksuit, long black hair white chiffon dress, man in pale ivory tactical moto jacket.

#### 10번째 묶음

- 에휴에요 광폭 · 오버라이드 광폭 · 워뇨띠 광폭 · 이익태 광폭
- 일레이나 광폭 · 일리온 광폭 · 제우스 광폭 · 진필규 광폭
- 켄시 광폭 · 키노 광폭 · 타이란트 광폭 · 흠시원 광폭

> Row 1: long violet hair horned sorceress in gothic dress; red spiral twintails black military cap and black red coat; long straight brown hair and black tank with black armband; black baseball uniform over black undershirt, no cap. Row 2: long white hair anime wizard with red-black-gold mantle; short spiked dark hair and black fur leather coat; man with white sports shirt black accents; blue shirt and blue baseball cap. Row 3: wavy collar-length hair black suit emerald collar, short hair man black sleeveless tee, man with dark pompadour and gray suit, female with long straight brown hair and black blazer red collar.

#### 신발

> Use case: 2D game animation component. Make a production sprite atlas for an RPG on transparent background with EXACTLY 4 columns and 4 rows, 16 separate sprites. Each single square cell shows a PAIR of closely spaced parallel standing lower legs cropped from mid calf to the soles, BOTH HEELS VIEWED FROM STRAIGHT BEHIND, feet at rest, heels touching floor. Shoes always point away from viewer. No people above calf, no hands, nothing beyond legs wearing footwear. Each pair is separately isolated in its own cell with generous even space around it; both legs in one pair are closer together than pairs in adjacent cells. Keep equal height and perspective as a professional game item grid. Gorgeous Korean medieval action game art with painterly realistic texture of leather, seams, laces, fabric and metal buckles. Dim cool navy bounce light with thin gold edging from the distant sunrise. No floor shadow. Very dark near the top of each cropped pair, highlights outlining shoes at bottom. Row 1: a pair of dark midnight black leather combat boots; casual white sneakers with dark trousers; navy blue athletic sneakers with white trousers; red leather boots. Row 2: cognac brown riding boots; ivory white fur-lined winter boots with gold bows; black high heels with black sheer tights; cream heels. Row 3: tall antique golden armored boots; violet fantasy boots; pink and black sneakers; brown sandals. Row 4: silver metallic high heels; gold strappy sandals; black polished dress shoes with black trousers; red and white baseball cleats with white uniform trousers. All in REAR VIEW, absolutely no front view of shoes. No background, no gridlines, no shelves, letters or logos. 1:1 canvas RGBA transparency.

#### 긴 의상 밑단

> Use case: Game design elements, 3 columns x 2 rows, total six separated sprites of the BOTTOM HEMS of evening gowns viewed from behind. SIX draped short pieces of highly detailed fabric each like the fabric below the seat of an invisible chair when a princess sits in a long dress. Wide landscape canvas about 2:1. Six fabric swatches floating on fully transparent RGBA cutout. Only the hem from knee to floor occupies each tile, no upper body, NO waistband, no bodices, no people, no skin, no chair. Each hem is wider than tall, top cropped horizontally, bottom hem slightly pooled just at the floor, folds straight down, subtle gold edging. Vertical folds and indented shadows, luxuriously flowing silk. Elegant painterly realistic Korean fantasy RPG style. Warm amber rim light each side, dim blue reflections, dark gradient at top of every hem as it is tucked beneath the seat. Upper row L to R: white chiffon bridal gown beaded lace, ice-blue evening gown with filigree embroidery, off-white ceremonial priest robe with gold trim. Lower row L to R: red velvet with white fur christmas trimming, black lace evening dress with ruffles, violet gothic tiered gown with gilded edging. Each separate swatch must fit in its own tile with transparent gaps both horizontally and vertically. No background, no shadow around the objects, no text or grid.

</details>
