// 상담 주제. 화면의 추천 질문 버튼과 서버의 주제 판별·원전 구절 고르기가 같이 쓴다.
// starter: 버튼을 누르면 입력창에 채워지는 질문(손님이 고쳐서 보낼 수 있다)
// keywords: 손님이 직접 쓴 질문에서 주제를 알아볼 때 찾는 말
export const CONSULT_TOPICS = [
  {
    key: "nature",
    label: "성향",
    glyph: "性",
    starter: "나는 어떤 환경에서 강점이 잘 드러나나요?",
    keywords: /성향|성격|강점|약점|장점|단점|기질|어떤 사람|적성/,
  },
  {
    key: "work",
    label: "일·이직",
    glyph: "業",
    starter: "이직을 고민 중인데, 제 사주에선 일하는 방식을 어떻게 봐요?",
    keywords: /이직|직장|회사|퇴사|취업|사업|창업|진로|직업|커리어|승진|부서|팀을|일하는|업무|공부|시험|전공/,
  },
  {
    key: "money",
    label: "돈·일거리",
    glyph: "財",
    starter: "제 사주에서 돈을 버는 방식은 어떻게 읽나요?",
    keywords: /돈|재물|재산|수입|월급|연봉|벌이|저축|부자|투자|주식|부동산|코인|장사|매출/,
  },
  {
    key: "flow",
    label: "올해 흐름",
    glyph: "運",
    starter: "올해는 작년과 비교해서 어떤 점이 달라진다고 보나요?",
    keywords: /올해|내년|작년|금년|신년|운세|흐름|시기|언제|몇 ?월|대운|세운|앞으로|하반기|상반기/,
  },
  {
    key: "move",
    label: "이사",
    glyph: "移",
    starter: "어디로 이사 가는 게 좋을까요?",
    keywords: /이사|이주|이민|동네|집을|집은|전세|월세|매매|방향|방위|터가|어디로|어디서 살|살기에/,
  },
  {
    key: "relation",
    label: "관계",
    glyph: "緣",
    starter: "나는 가까운 관계에서 어떤 모습을 보이나요?",
    keywords: /연애|결혼|배우자|남편|아내|애인|남자친구|여자친구|남친|여친|인연|관계|친구|가족|부모|자녀|이별|재회|썸/,
  },
  {
    // 상대의 명식이 있어야 본다(화면에서 상대 생년월일을 넣는다). 없으면 서버가 '관계'로 돌린다.
    key: "match",
    label: "궁합",
    glyph: "合",
    starter: "이 사람과 저는 어떤 점이 잘 맞고, 어디서 부딪히기 쉬울까요?",
    keywords: /궁합|상대(방)?(랑|와|과|하고|이랑)|그 ?사람(이랑|과|와|하고)|우리 ?둘|두 사람|둘이 (잘|맞|안)|잘 맞는 (사이|상대)/,
    needsPartner: true,
  },
];

// 궁합에서 손님이 고르는 두 사람의 사이(고르지 않아도 된다)
export const PARTNER_RELATIONS = [
  { key: "lover", label: "연인" },
  { key: "spouse", label: "부부" },
  { key: "friend", label: "친구" },
  { key: "family", label: "가족" },
  { key: "business", label: "동업·동료" },
];
export const PARTNER_RELATION_KEYS = PARTNER_RELATIONS.map((r) => r.key);

export const CONSULT_TOPIC_KEYS =CONSULT_TOPICS.map((t) => t.key);

/**
 * 화면에 보일 추천 질문. 11·12월에는 남은 올해보다 다가올 해가 궁금할 때라 '올해 흐름'을 '내년 흐름'으로 바꿔 보인다.
 * (상담 서버는 올해와 내년의 해 기운을 함께 받으므로 어느 쪽을 물어도 답할 수 있다)
 * @param {{year: number, month: number}} [today] 한국 시간 오늘
 */
export function topicsFor(today) {
  if (!today || !(today.month >= 11)) return CONSULT_TOPICS;
  const next = today.year + 1;
  return CONSULT_TOPICS.map((t) =>
    t.key === "flow" ? { ...t, label: "내년 흐름", starter: `${next}년은 올해와 비교해서 어떤 점이 달라진다고 보나요?` } : t
  );
}
export const consultTopic = (key) => CONSULT_TOPICS.find((t) => t.key === key) || null;

/** 질문 글에서 주제를 알아본다. 못 알아보면 null (앞 대화의 주제를 그대로 쓴다). */
export function detectConsultTopic(text) {
  const s = String(text ?? "");
  let best = null;
  let bestAt = Infinity;
  for (const t of CONSULT_TOPICS) {
    const m = s.match(t.keywords);
    if (m && m.index < bestAt) {
      best = t.key;
      bestAt = m.index;
    }
  }
  return best;
}

/** 질문에 궁합을 가리키는 말이 있는지(다른 주제의 낱말이 앞에 있어도 본다: "남자친구랑 궁합 봐 주세요") */
export const mentionsMatch = (text) => consultTopic("match").keywords.test(String(text ?? ""));

// 화면과 서버가 같이 지키는 길이 제한
export const CONSULT_LIMITS = {
  questionChars: 300, // 손님 질문 한 번의 길이
  answerChars: 1200, // 되돌려 보내는 앞선 답변 한 번의 길이
  turns: 12, // 한 번에 보내는 대화 줄 수(질문·답 합쳐서)
  memoryItems: 8,
  memoryLabelChars: 12,
  memoryValueChars: 60,
};
