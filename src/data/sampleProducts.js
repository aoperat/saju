// 추천 상품 DB(Supabase)에서 가져온 것이 없을 때 보여 주는 샘플 아이템.
// 실제 판매 상품이 아니며 링크도 없다. 가격은 예시다.
import { ELEMENT_HEX } from "../components/motion/shared.js";

const HANJA = { 목: "木", 화: "火", 토: "土", 금: "金", 수: "水" };

export const hanjaThumb = (element, glyph = HANJA[element]) => {
  const c = ELEMENT_HEX[element];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><defs><radialGradient id="g" cx="50%" cy="42%" r="70%"><stop offset="0" stop-color="${c}" stop-opacity=".34"/><stop offset="1" stop-color="#0b0e12"/></radialGradient></defs><rect width="200" height="200" fill="url(#g)"/><circle cx="100" cy="100" r="62" fill="none" stroke="${c}" stroke-opacity=".45"/><text x="100" y="104" text-anchor="middle" dominant-baseline="middle" font-family="serif" font-weight="700" font-size="84" fill="${c}">${glyph}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
};

const make = (element, list) =>
  list.map(([name, category, description, price, glyph], i) => ({
    id: `sample-${element}-${i}`,
    is_sample: true,
    element,
    name,
    category,
    description,
    price,
    image_url: hanjaThumb(element, glyph || HANJA[element]),
  }));

export const SAMPLE_PRODUCTS = {
  목: make("목", [
    ["스투키 미니 화분", "식물", "책상 한쪽에 두는 곧게 자라는 초록", 18000, "植"],
    ["원목 독서대", "문구", "결이 살아 있는 나무 받침", 32000, "木"],
    ["대나무 필통", "문구", "가볍고 단단한 대나무 소재", 9000, "竹"],
  ]),
  화: make("화", [
    ["소이 캔들 세트", "향·조명", "따뜻한 불빛과 은은한 향", 24000, "燭"],
    ["전구색 무드등", "향·조명", "저녁 시간을 밝히는 주황빛 조명", 29000, "燈"],
    ["붉은 매듭 팔찌", "액세서리", "손목에 두는 붉은 포인트", 12000, "紅"],
  ]),
  토: make("토", [
    ["도자기 머그", "생활", "흙으로 빚어 손에 묵직하게 잡히는 잔", 21000, "陶"],
    ["황토 찜질팩", "생활", "데워서 쓰는 황토 온열팩", 16000, "土"],
    ["테라코타 화분", "식물", "숨 쉬는 흙빛 토분", 14000, "盆"],
  ]),
  금: make("금", [
    ["스테인리스 텀블러", "생활", "차갑고 단단한 금속의 질감", 27000, "鋼"],
    ["메탈 북마크", "문구", "얇은 금속 책갈피", 8000, "金"],
    ["실버 탁상시계", "인테리어", "은빛 테두리의 작은 시계", 35000, "時"],
  ]),
  수: make("수", [
    ["탁상 미니 분수", "인테리어", "물 흐르는 소리를 곁에", 39000, "泉"],
    ["유리 화병", "인테리어", "물을 담아 두는 투명한 병", 19000, "水"],
    ["네이비 다이어리", "문구", "깊은 물빛의 기록장", 15000, "墨"],
  ]),
};

// 상품 이름·분류에서 어울리는 한자 한 글자를 고른다. 맞는 것이 없으면 오행 글자를 쓴다.
const GLYPH_RULES = [
  [/화분|식물|스투키|다육|나무|원목|우드/, "木"],
  [/대나무/, "竹"],
  [/캔들|양초|향초/, "燭"],
  [/조명|무드등|램프|전구|스탠드/, "燈"],
  [/향수|디퓨저|인센스|향/, "香"],
  [/도자기|머그|컵|찻잔|그릇/, "陶"],
  [/황토|흙|테라코타|토분/, "土"],
  [/시계/, "時"],
  [/반지|귀걸이|목걸이|팔찌|주얼리|보석|액세서리/, "珠"],
  [/스틸|스테인리스|메탈|금속|은|실버|골드/, "金"],
  [/분수|가습기|어항|수족관/, "泉"],
  [/유리|화병|크리스탈|수정/, "晶"],
  [/물|워터|텀블러|보틀/, "水"],
  [/다이어리|노트|책|북|펜|문구/, "書"],
  [/차|티|커피/, "茶"],
  [/옷|셔츠|니트|스카프|머플러|의류/, "衣"],
  [/침구|이불|쿠션|러그|담요/, "寢"],
];

export const productThumb = (product, element) => {
  if (product.is_sample) return product.image_url;
  const text = `${product.name || ""} ${product.category || ""}`;
  const rule = GLYPH_RULES.find(([re]) => re.test(text));
  return hanjaThumb(element, rule ? rule[1] : HANJA[element]);
};
