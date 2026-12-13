// 광고에 넣는 짧은 주소: saju.dolparo.com/?r=da 처럼 ?r=이름 하나만 붙인다.
// 이름마다 유입 측정 표시값(utm 과 같은 것)을 여기서 정한다. 새 광고를 내면 한 줄 더한다.
// 한 번 광고에 쓴 이름은 뜻을 바꾸지 않는다(지난 기록과 섞인다).
const DAANGN_OPEN = { source: "daangn", medium: "paid", campaign: "open-special" };

export const AD_LINKS = {
  da: { ...DAANGN_OPEN, content: "img-a" }, // 당근 이미지 A: 내년에 이직해도 될까요?
  db: { ...DAANGN_OPEN, content: "img-b" }, // 당근 이미지 B: 내 사주 풀이 무료
  dc: { ...DAANGN_OPEN, content: "img-c" }, // 당근 이미지 C: 요즘 무엇이 제일 궁금하세요?
  dv: { ...DAANGN_OPEN, content: "video" }, // 당근 영상(ads/open-special)
};
