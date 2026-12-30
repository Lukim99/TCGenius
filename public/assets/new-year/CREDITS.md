# 신년 바다

하늘과 부두, 의자, 앉은 뒷모습은 내장 ImageGen으로 제작했다. `sun.svg`와 조작 아이콘은 직접 그렸다. 넥슨 워헤이븐은 [기존 게임 글꼴](../fonts/warhaven/LICENSE.txt)을 사용한다.

서 있을 때는 선택한 외형의 운영 전신을 표시한다. 걸을 때는 `walk/`에 있는 캐릭터별 기본 복장 원화 8장을 이동 거리에 맞춰 재생한다. `seated.webp`는 기본 전신 18명을 참고한 뒷모습으로 각 행을 왼쪽부터 다음 순서로 읽는다.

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

### seated.webp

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
