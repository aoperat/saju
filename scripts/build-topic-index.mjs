// 상담(주제별 질문)에 쓸 원전 구절 색인을 만든다.
//   node scripts/build-topic-index.mjs [원문 폴더]
// 원문 폴더(기본값 reference/text): catalog.json 과 ditiansui.txt · ditiansui-chanwei.txt · sanming-NN.txt,
//   그리고 scripts/assemble-ocr.mjs 가 스캔 판독 결과로 만든 zhenquan-1926.txt · shenfeng-1926-j1-3.txt · shenfeng-1926-j4-6.txt · yuanhai-1926-j1-3.txt · yuanhai-1926-j4-5.txt · yueyan-1933.txt 가 들어 있는 곳
// 결과: server/reading/topicPassages.js (자동 생성 파일, 직접 고치지 않는다)
//
// 명식에 묶인 구절(일간·태어난 달)은 build-reading-index.mjs 가 만든다. 여기서는
// 주제(성향·일·돈·흐름·이사·관계·궁합)에 묶인 일반론과, 일간×태어난 시 구절을 뽑는다.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = process.argv[2] ?? path.join(here, "..", "reference", "text");

const MAX_CHARS = 520;
const STEMS = ["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸"];
const BRANCHES = ["子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥"];

const catalog = JSON.parse(fs.readFileSync(path.join(dir, "catalog.json"), "utf8"));
const readLines = (file) =>
  fs.readFileSync(path.join(dir, file), "utf8").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
const meta = (sourceId) => {
  const entry = catalog.find((c) => c.sourceId === sourceId);
  if (!entry) throw new Error(`catalog.json 에 ${sourceId} 가 없습니다`);
  return { work: entry.title, url: entry.url, revision: entry.revision, license: entry.license, attribution: entry.attribution };
};
const clip = (text) => (text.length > MAX_CHARS ? text.slice(0, MAX_CHARS) + "…" : text);
/** 문장이 끝나는 곳(。)에서 자른다 */
const clipSentence = (text) => {
  const cut = text.length > MAX_CHARS ? text.slice(0, MAX_CHARS) : text;
  if (cut.endsWith("。")) return cut;
  return cut.slice(0, cut.lastIndexOf("。") + 1) + (text.length > MAX_CHARS ? "…" : "");
};

/** start 줄부터 isStop 이 참인 줄 앞까지 모은다(최대 MAX_CHARS 를 넘기면 그 줄까지만). */
function grab(lines, start, isStop, { includeStart = true } = {}) {
  const out = [];
  let size = 0;
  for (let i = includeStart ? start : start + 1; i < lines.length; i++) {
    if (i > start && isStop(lines[i])) break;
    out.push(lines[i]);
    size += lines[i].length;
    if (size >= MAX_CHARS) break;
  }
  return clip(out.join("\n"));
}
const indexOfOrThrow = (lines, test, what) => {
  const at = lines.findIndex(test);
  if (at < 0) throw new Error(`${what} 을(를) 찾지 못했습니다`);
  return at;
};

const passages = [];
const add = (p) => {
  if (!p.text || p.text.length < 20) throw new Error(`${p.sourceId} 의 본문이 비어 있습니다`);
  passages.push(p);
};

// ── 1) 적천수: 장 머리글(…論, 何謂…)까지를 한 대목으로 본다
{
  const lines = readLines("ditiansui.txt");
  const isHeading = (l) => l.length <= 10 && (l.endsWith("論") || l.startsWith("何謂")) && !/[，。]/.test(l);
  const chapter = (heading, id, topics) => {
    const at = indexOfOrThrow(lines, (l) => l === heading, `적천수 ${heading}`);
    add({ sourceId: `ditiansui:${id}`, ...meta("ditiansui"), section: heading, topics, text: grab(lines, at, isHeading, { includeStart: false }) });
  };
  chapter("歲運論", "suiyun", ["flow", "move", "work"]);
  chapter("性情論", "xingqing", ["nature", "relation"]);
  chapter("出身論", "chushen", ["work"]);
  chapter("地位論", "diwei", ["work"]);
  chapter("地支論", "dizhi", ["move", "flow"]);
  // 구결 한 줄 + 바로 아래 주석 한 줄
  const couplet = (prefix, id, section, topics) => {
    const at = indexOfOrThrow(lines, (l) => l.startsWith(prefix), `적천수 ${prefix}`);
    add({ sourceId: `ditiansui:${id}`, ...meta("ditiansui"), section, topics, text: clip(`${lines[at]}\n${lines[at + 1]}`) });
  };
  couplet("夫妻姻緣", "liuqin:fuqi", "六親論 · 夫妻", ["relation", "match"]);
  couplet("何知其人富", "fu", "貴賤貧富吉凶壽夭論 · 富", ["money"]);
  couplet("何知其人貴", "gui", "貴賤貧富吉凶壽夭論 · 貴", ["work"]);
}

// ── 2) 삼명통회(사고전서본): 구두점이 없는 전사본. 짧은 줄을 머리글로 본다
{
  const isHeading = (l) => l.length <= 25;
  const para = (file, test, id, section, topics, extra = {}) => {
    const lines = readLines(`${file}.txt`);
    const at = indexOfOrThrow(lines, test, `삼명통회 ${section}`);
    add({ sourceId: `${file}:${id}`, ...meta(file), section, topics, ...extra, text: grab(lines, at, isHeading, { includeStart: false }) });
  };
  para("sanming-02", (l) => l === "論大運", "dayun", "論大運", ["flow"]);
  para("sanming-02", (l) => l === "論太嵗", "taisui", "論太嵗", ["flow"]);
  para("sanming-02", (l) => l === "總論嵗運", "suiyun", "總論嵗運", ["flow", "move"]);
  para("sanming-03", (l) => l.startsWith("論驛馬"), "yima", "論驛馬", ["move"]);
  // 궁합: 천간합·지지 육합을 남녀가 짝을 이루는 이치로 설명한 장
  para("sanming-02", (l) => l === "論十干合", "shiganhe", "論十干合", ["match"]);
  para("sanming-02", (l) => l === "論支元六合", "liuhe", "論支元六合", ["match"]);
  para("sanming-05", (l) => l === "論古人立印食官財名義", "mingyi", "論古人立印食官財名義", ["work", "money"]);
  para("sanming-05", (l) => l === "論偏財", "piancai", "論偏財", ["money"]);
  para("sanming-05", (l) => l === "財旺生官", "caiwang", "財旺生官", ["money", "work"]);
  para("sanming-07", (l) => l === "妻妾引例章", "qiqie", "妻妾引例章", ["relation"]);

  // 성정·용모: 오행별 다섯 단락(첫 단락은 총론 + 木)
  {
    const lines = readLines("sanming-07.txt");
    const at = indexOfOrThrow(lines, (l) => l === "論性情相貌", "삼명통회 論性情相貌");
    const marks = [["木", "東方"], ["火", "火屬南方"], ["土", "土屬中央"], ["金", "金屬西方"], ["水", "水屬北方"]];
    for (const [element, mark] of marks) {
      const p = lines.slice(at + 1, at + 8).find((l) => l.length > 60 && l.slice(0, 40).includes(mark));
      if (!p) throw new Error(`삼명통회 論性情相貌 에서 ${element} 단락을 찾지 못했습니다`);
      add({
        sourceId: `sanming-07:xingqing:${element}`,
        ...meta("sanming-07"),
        section: `論性情相貌 · ${element}`,
        topics: ["nature", "relation"],
        match: { dayElement: element },
        text: clip(p),
      });
    }
  }

  // 권8·9: 일간 × 태어난 시(六甲日丙寅時斷 …). 전사본에서 己 가 巳·已 로, 卯 가 夘 로 적힌 곳이 있다.
  for (const file of ["sanming-08", "sanming-09"]) {
    const lines = readLines(`${file}.txt`);
    lines.forEach((l, i) => {
      // 머리글 뒤에 〈以下六甲日所忌月分…〉 같은 주가 붙은 곳이 있다
      const m = l.match(/^六(.)日(.{1,2})時斷(?:〈.*)?$/);
      if (!m) return;
      const stem = m[1] === "巳" || m[1] === "已" ? "己" : m[1];
      const branch = m[2].slice(-1).replace("夘", "卯");
      if (!STEMS.includes(stem) || !BRANCHES.includes(branch)) return;
      // 머리글 다음에 시결(詩訣, 구 사이가 전각 공백) 한두 줄과 풀이 한 줄이 온다.
      // 그 뒤의 일주별 사례(甲子日丙寅時 …)는 넣지 않는다.
      const body = [];
      for (const x of lines.slice(i + 1, i + 4)) {
        if (/^六.日.{1,2}時斷/.test(x)) break;
        body.push(x);
        if (!x.includes("　")) break;
      }
      const sourceId = `${file}:${stem}日${branch}時`;
      if (passages.some((p) => p.sourceId === sourceId)) return;
      add({
        sourceId,
        ...meta(file),
        section: `六${stem}日${m[2]}時斷`,
        topics: ["*"],
        match: { dayStem: stem, hourBranch: branch },
        text: clip(body.join("\n")),
      });
    });
  }
}

// ── 3) 연해자평: 1926년 평주본 스캔 판독본에서 뽑는다 → 아래 9)

// ── 4) 적천수천미(임철초 주석본, 간체자): 장마다 「구결 → 〈原注：…〉 → 〈任氏曰：…〉 → 예시 명조」가 되풀이된다.
//      구결과 임철초의 풀이만 싣는다(원주는 1)의 적천수 구절에 이미 있다). 풀이가 없는 대목은 원주를 싣는다.
{
  const lines = readLines("ditiansui-chanwei.txt");
  const isNote = (l) => l.startsWith("〈");
  const chapterStarts = lines.flatMap((l, i) => (/^[一二三四五六七八九十]+、.{1,8}$/.test(l) ? [i] : []));
  /** 장 이름(一、天道 의 天道)으로 그 장의 [구결, 주석들] 묶음을 돌려준다 */
  const unitsOf = (name) => {
    const k = chapterStarts.findIndex((i) => lines[i].split("、")[1] === name);
    if (k < 0) throw new Error(`적천수천미 ${name} 장을 찾지 못했습니다`);
    const end = chapterStarts[k + 1] ?? lines.length;
    const units = [];
    for (let i = chapterStarts[k] + 1; i < end; i++) {
      if (isNote(lines[i]) || !/^〈(原注|任氏曰)/.test(lines[i + 1] ?? "")) continue;
      const notes = [];
      for (let j = i + 1; j < end && isNote(lines[j]); j++) notes.push(lines[j].replace(/^〈|〉$/g, ""));
      units.push({ verse: lines[i], notes });
    }
    return units;
  };
  const unitText = ({ verse, notes }) => `${verse}\n${notes.find((n) => n.startsWith("任氏曰")) ?? notes[0]}`;
  /** pick: 장 안에서 쓸 묶음을 고른다(기본은 첫 묶음). 여러 개면 이어 붙인다. */
  const chapter = (name, id, topics, { pick = (units) => units.slice(0, 1), label = name, extra = {} } = {}) => {
    const picked = pick(unitsOf(name));
    if (picked.length === 0) throw new Error(`적천수천미 ${label} 에서 쓸 대목을 찾지 못했습니다`);
    add({
      sourceId: `chanwei:${id}`,
      ...meta("ditiansui-chanwei"),
      section: label,
      topics,
      ...extra,
      text: clip(picked.map(unitText).join("\n")),
    });
  };
  const all = (units) => units;
  const startingWith = (prefix) => (units) => units.filter((u) => u.verse.startsWith(prefix));

  // 일간별 풀이: 구결이 "甲木…" 처럼 일간 글자로 시작한다
  for (const stem of STEMS) {
    chapter("天干", `tiangan:${stem}`, ["*"], {
      pick: startingWith(stem),
      label: `天干 · ${stem}`,
      extra: { match: { dayStem: stem } },
    });
  }
  chapter("寒暖", "hannuan", ["move"]);
  chapter("燥湿", "zaoshi", ["move"]);
  chapter("夫妻", "fuqi", ["relation", "match"]);
  chapter("父母", "fumu", ["relation"]);
  chapter("兄弟", "xiongdi", ["relation"]);
  chapter("恩怨", "enyuan", ["relation"]);
  chapter("性情", "xingqing", ["nature", "relation"]);
  chapter("才德", "caide", ["nature"]);
  chapter("奋郁", "fenyu", ["nature"]);
  chapter("何知章", "fu", ["money"], { pick: startingWith("何知其人富"), label: "何知章 · 富" });
  chapter("何知章", "pin", ["money"], { pick: startingWith("何知其人贫"), label: "何知章 · 贫" });
  chapter("何知章", "gui", ["work"], { pick: startingWith("何知其人贵"), label: "何知章 · 贵" });
  chapter("地位", "diwei", ["work"], { pick: all });
  chapter("岁运", "suiyun", ["flow", "move", "work"], { pick: all });
  chapter("贞元", "zhenyuan", ["flow"]);
}

// ── 5~10) 스캔 판독본(1926 文明書局 활자본과 1933 韋氏命苑 활자본, 번체자). scripts/assemble-ocr.mjs 가 만든 파일을 읽는다.
/** 판독본을 [{ text, page }] 로 읽는다. 쪽을 넘어 이어지는 문장은 한 줄로 잇고, 두주(頭註)는 뺀다. */
function readOcr(file) {
  const out = [];
  let page = 0; // 첫 쪽 표시(@@p) 앞은 파일 머리말이다
  let pageStart = false;
  let joined = false; // `@@p N +`: 앞 줄이 `。` 로 끝나도 같은 문단이다
  for (const l of readLines(file)) {
    const mark = l.match(/^@@p (\d+)( \+)?$/);
    if (mark) {
      const next = Number(mark[1]);
      // 쪽이 건너뛰면(책의 일부만 옮긴 경우) 앞 쪽의 끊긴 문장에 잇지 않는다
      pageStart = next === page + 1;
      page = next;
      joined = Boolean(mark[2]);
      continue;
    }
    if (page === 0 || l.startsWith("【頭註】")) continue;
    const prev = out.at(-1);
    const continues = pageStart && prev && !/^[#〇]/.test(l) && !prev.text.startsWith("#") && (joined || !prev.text.endsWith("。"));
    if (continues) prev.text += l;
    else out.push({ text: l, page });
    pageStart = false;
  }
  return out;
}
/** 인용 링크가 스캔의 그 쪽을 바로 열게 한다 */
const scanMeta = (sourceId, page) => {
  const m = meta(sourceId);
  return { ...m, revision: `${m.url}?page=${page}` };
};

// ── 5) 자평진전: `## ` 로 시작하는 줄이 장 제목
{
  const lines = readOcr("zhenquan-1926.txt");
  const chapter = (heading, id, topics, extra = {}) => {
    const at = indexOfOrThrow(lines, (l) => l.text === `## ${heading}`, `자평진전 ${heading}`);
    const body = [];
    for (const l of lines.slice(at + 1)) {
      if (l.text.startsWith("#")) break;
      body.push(l);
    }
    if (body.length === 0) throw new Error(`자평진전 ${heading} 의 본문이 없습니다`);
    add({
      sourceId: `zhenquan:${id}`,
      ...scanMeta("zhenquan-1926", body[0].page),
      section: heading,
      topics,
      ...extra,
      text: clip(body.map((l) => l.text).join("\n")),
    });
  };
  chapter("論宮分用神配六親", "liuqin", ["relation"]);
  chapter("論妻子", "qizi", ["relation", "match"]);
  chapter("論刑衝會合解法", "xingchong", ["match"]);
  chapter("論行運", "xingyun", ["flow"]);
  // 일간의 힘을 월령과 뿌리로 함께 보는 원리. src/saju/strength.js 의 계산값을 읽는 근거라 모든 주제에 보낸다.
  chapter("論十干有得時不旺失時不弱", "deshi", ["*"]);
  // 격(格)을 다룬 장: 태어난 달이 일간에게 무엇인지(월령)에 맞는 장만 쓴다. 뒤의 取運 장은 운의 흐름을 묻는 질문에 쓴다.
  const frames = [
    ["正官", "zhengguan"],
    ["財", "cai"],
    ["印綬", "yinshou"],
    ["食神", "shishen"],
    ["偏官", "pianguan"],
    ["傷官", "shangguan"],
    ["陽刃", "yangren"],
    ["建祿月刼", "lujie"],
  ];
  for (const [frame, id] of frames) {
    chapter(`論${frame}格`, `ge:${id}`, ["work", "money"], { match: { monthFrame: frame } });
    chapter(`論${frame}${frame === "財" ? "格" : ""}取運`, `yun:${id}`, ["flow"], { match: { monthFrame: frame } });
  }
}

// ── 6) 신봉통고 권4 十天干體象全編論: `### 甲木詩曰` 다음 줄이 그 일간의 시
{
  const lines = readOcr("shenfeng-1926-j4-6.txt");
  for (const stem of STEMS) {
    const at = indexOfOrThrow(lines, (l) => new RegExp(`^### ${stem}.詩曰$`).test(l.text), `신봉통고 ${stem} 詩`);
    const verse = lines[at + 1];
    if (!verse || verse.text.startsWith("#")) throw new Error(`신봉통고 ${stem} 詩 의 본문이 없습니다`);
    add({
      sourceId: `shenfeng:tiangan:${stem}`,
      ...scanMeta("shenfeng-1926", verse.page),
      section: `十天干體象全編論 · ${lines[at].text.slice(4)}`,
      topics: ["nature"],
      match: { dayStem: stem },
      text: verse.text,
    });
  }
}

// ── 7) 연해자평 권5 詩訣: `## 正官詩訣` 아래 `〇` 로 시작하는 줄이 시 한 수. 격마다 앞의 세 수만 싣는다.
{
  const lines = readOcr("yuanhai-1926-j4-5.txt");
  const VERSES = 3;
  const poems = (heading, id, match) => {
    const at = indexOfOrThrow(lines, (l) => l.text.startsWith(`## ${heading}`), `연해자평 ${heading}`);
    const verses = [];
    for (const l of lines.slice(at + 1)) {
      if (l.text.startsWith("#") || verses.length === VERSES) break;
      // `〇` 없는 줄은 앞 시의 나머지가 쪽을 넘어온 것이다: 판독본에 `| 이어짐` 을 달아야 한다
      if (!l.text.startsWith("〇")) throw new Error(`연해자평 ${heading}: 시가 쪽에서 끊겼습니다 (${l.page}쪽)`);
      verses.push(l);
    }
    if (verses.length < VERSES) throw new Error(`연해자평 ${heading} 의 시가 ${VERSES}수보다 적습니다`);
    add({
      sourceId: `yuanhai-j5:${id}`,
      ...scanMeta("yuanhai-1926", verses[0].page),
      section: heading,
      topics: ["nature"],
      match,
      text: verses.map((l) => l.text.replace(/^〇/, "")).join("\n"),
    });
  };
  poems("正官詩訣", "zhengguan", { monthGod: "正官" });
  poems("偏官詩訣", "pianguan", { monthGod: "偏官" });
  poems("印綬詩訣", "yinshou", { monthFrame: "印綬" });
  poems("正財詩訣", "zhengcai", { monthGod: "正財" });
  poems("偏財詩訣", "piancai", { monthGod: "偏財" });
  poems("食神詩訣", "shishen", { monthGod: "食神" });
  poems("傷官詩訣", "shangguan", { monthGod: "傷官" });
  poems("羊刃", "yangren", { monthFrame: "陽刃" });
}

// ── 8) 신봉통고 상책(권1~3): 장남(張楠)의 총론과 격별 풀이, 권3 끝의 일간×태어난 달 시 120수
{
  const lines = readOcr("shenfeng-1926-j1-3.txt");
  /** test 에 맞는 줄의 다음 문단(includeSelf 면 그 줄 자체) */
  const essay = (test, what, id, section, topics, extra = {}, { includeSelf = false } = {}) => {
    const at = indexOfOrThrow(lines, (l) => test(l.text), `신봉통고 ${what}`);
    const body = lines[includeSelf ? at : at + 1];
    if (!body || body.text.startsWith("#")) throw new Error(`신봉통고 ${what} 의 본문이 없습니다`);
    add({
      sourceId: `shenfeng-up:${id}`,
      ...scanMeta("shenfeng-1926-up", body.page),
      section,
      topics,
      ...extra,
      text: clipSentence(body.text),
    });
  };
  const heading = (h) => (text) => text === `## ${h}` || text.startsWith(`## ${h} `);
  essay(heading("病藥說類"), "病藥說類", "bingyao", "病藥說類", ["flow", "money"]);
  essay(heading("蓋頭說"), "蓋頭說", "gaitou", "蓋頭說", ["flow"]);
  essay(heading("六親說"), "六親說", "liuqin", "六親說", ["relation"]);
  // 궁합: 띠(태어난 해)만 맞춰 보는 合婚法을 비판하고 네 기둥을 다 보라고 한 글
  essay(heading("男女合婚說"), "男女合婚說", "hehun", "男女合婚說", ["match", "relation"]);

  // 격별 풀이(楠曰 …): 태어난 달이 일간에게 무엇인지에 맞는 것만 쓴다. 식신 달에 맞는 글은 따로 없다(傷官食神格 은 상관 위주).
  const frames = [
    ["正官", "正官格", "zhengguan"],
    ["偏官", "偏官格", "pianguan"],
    ["財", "月支正財格", "cai"],
    ["傷官", "傷官食神格", "shangguan"],
    ["印綬", "印綬格", "yinshou"],
    ["陽刃", "陽刃格", "yangren"],
  ];
  for (const [frame, h, id] of frames) {
    essay(heading(h), h, `ge:${id}`, h, ["work", "money"], { match: { monthFrame: frame } });
  }
  essay((text) => text.startsWith("建祿格者。"), "建祿格", "ge:lujie", "陽刃格 附比刦建祿格 · 建祿格", ["work", "money"], { match: { monthFrame: "建祿月刼" } }, { includeSelf: true });

  // 不換金骨髓歌斷: 일간 열 개 × 子월부터 亥월까지 한 수씩, 차례대로 120수
  {
    const at = indexOfOrThrow(lines, (l) => l.text === "## 不換金骨髓歌斷", "신봉통고 不換金骨髓歌斷");
    const verses = [];
    for (const l of lines.slice(at + 1)) {
      if (l.text.startsWith("#")) break;
      verses.push(l);
    }
    if (verses.length !== STEMS.length * BRANCHES.length) throw new Error(`신봉통고 不換金骨髓歌斷 이 ${verses.length}수입니다(120수여야 함)`);
    verses.forEach((v, i) => {
      const stem = STEMS[Math.floor(i / BRANCHES.length)];
      const branch = BRANCHES[i % BRANCHES.length];
      if (!v.text.includes(stem) && !(stem === "甲" && v.text.includes("陽木"))) {
        throw new Error(`신봉통고 不換金骨髓歌斷 ${i + 1}번째 수가 ${stem}일의 시가 아닙니다: ${v.text}`);
      }
      if (!/^([^。]{7}。){4}$/.test(v.text)) throw new Error(`신봉통고 不換金骨髓歌斷 ${stem}日${branch}月 이 일곱 자 네 구가 아닙니다: ${v.text}`);
      add({
        sourceId: `shenfeng-up:gusui:${stem}${branch}`,
        ...scanMeta("shenfeng-1926-up", v.page),
        section: `不換金骨髓歌斷 · ${stem}日 ${branch}月`,
        topics: ["flow"],
        match: { dayStem: stem, monthBranch: branch },
        text: v.text,
      });
    });
  }
}

// ── 9) 연해자평 권2·3(평주본): 장 제목(`## `) 다음의 첫 문단. 제목 뒤의 〈…〉 는 평주자의 주다.
{
  const lines = readOcr("yuanhai-1926-j1-3.txt");
  const bodyOf = (heading) => {
    const at = indexOfOrThrow(lines, (l) => l.text === `## ${heading}` || l.text.startsWith(`## ${heading}〈`), `연해자평 ${heading}`);
    const body = lines[at + 1];
    if (!body || body.text.startsWith("#")) throw new Error(`연해자평 ${heading} 의 본문이 없습니다`);
    return body;
  };
  const chapter = (heading, id, topics, extra = {}) => {
    const body = bodyOf(heading);
    add({
      sourceId: `yuanhai-up:${id}`,
      ...scanMeta("yuanhai-1926-up", body.page),
      section: heading,
      topics,
      ...extra,
      text: clipSentence(body.text),
    });
  };
  chapter("論大運", "dayun", ["flow"]);
  chapter("論太歲吉凶", "taisui", ["flow"]);
  chapter("論正財", "zhengcai", ["money"]);
  chapter("論偏財", "piancai", ["money"]);
  chapter("正官論", "zhengguan", ["work"]);
  chapter("論偏官", "pianguan", ["work"]);
  // 관(官)·재(財)를 다룬 장은 일·돈 질문에 늘 쓰고, 식신·상관·인수 장은 태어난 달이 그 격일 때만 쓴다
  chapter("論食神", "shishen", ["work", "money"], { match: { monthFrame: "食神" } });
  chapter("論傷官", "shangguan", ["work"], { match: { monthFrame: "傷官" } });
  chapter("論印綬", "yinshou", ["work"], { match: { monthFrame: "印綬" } });
  chapter("六親總論", "liuqin", ["relation"]);
  // 이사: 오행·간지의 방위(동서남북)와 역마. 역마 장은 구결 한 줄 + 주 한 줄이고 。 가 없다.
  chapter("十干所屬方位十二支所屬論", "fangwei", ["move"]);
  {
    const at = indexOfOrThrow(lines, (l) => l.text === "## 論驛馬", "연해자평 論驛馬");
    const [verse, note] = lines.slice(at + 1, at + 3);
    if (!verse || verse.text.startsWith("#") || !note?.text.startsWith("〈")) throw new Error("연해자평 論驛馬 의 본문이 없습니다");
    add({
      sourceId: "yuanhai-up:yima",
      ...scanMeta("yuanhai-1926-up", verse.page),
      section: "論驛馬",
      topics: ["move"],
      text: clip(`${verse.text}\n${note.text}`),
    });
  }

  // 성정: 한 문단 안에서 `〇` 로 오행을 나눈다(木 은 머리말 뒤에서 시작). 끝의 日干 강약 이야기는 뺀다.
  const body = bodyOf("論性情");
  const marks = [["木", "木曰"], ["火", "火曰"], ["土", "土曰"], ["金", "金曰"], ["水", "水曰"]];
  for (const [element, mark] of marks) {
    const from = body.text.indexOf(mark);
    if (from < 0) throw new Error(`연해자평 論性情 에서 ${element} 대목을 찾지 못했습니다`);
    const rest = body.text.slice(from);
    const end = [rest.indexOf("〇"), rest.indexOf("且如日干")].filter((i) => i > 0);
    add({
      sourceId: `yuanhai-up:xingqing:${element}`,
      ...scanMeta("yuanhai-1926-up", body.page),
      section: `論性情 · ${element}`,
      topics: ["nature"],
      match: { dayElement: element },
      text: clipSentence(end.length ? rest.slice(0, Math.min(...end)) : rest),
    });
  }
}

// ── 10) 명리약언(陳之遴): 해와 달의 운을 간지로 읽는 세 장. 신년운세 리포트에만 쓴다(상담 주제가 아닌 "year").
// 韋千里가 붙인 작은 글자의 주는 판독할 때 옮기지 않았고, 그 자리 표시(〈韋註略〉)는 여기서 지운다.
{
  const lines = readOcr("yueyan-1933.txt");
  const chapter = (heading, id) => {
    const at = indexOfOrThrow(lines, (l) => l.text === `## ${heading}`, `명리약언 ${heading}`);
    const body = lines[at + 1];
    if (!body || body.text.startsWith("#") || !body.text.endsWith("。")) throw new Error(`명리약언 ${heading} 의 본문이 온전하지 않습니다`);
    const text = body.text.replaceAll("〈韋註略〉", "");
    if (text.length > MAX_CHARS) throw new Error(`명리약언 ${heading} 이 ${MAX_CHARS}자를 넘습니다`);
    add({ sourceId: `yueyan:${id}`, ...scanMeta("yueyan-1933", body.page), section: heading, topics: ["year"], text });
  };
  chapter("看流年法", "liunian-fa");
  chapter("流年賦", "liunian-fu");
  chapter("月煞論", "yuesha");
}

const ids = new Set(passages.map((p) => p.sourceId));
if (ids.size !== passages.length) throw new Error("sourceId 가 겹칩니다");

const header = `// 자동 생성 파일 — scripts/build-topic-index.mjs 가 만든다. 직접 고치지 않는다.
// 원문은 중국어 위키문헌 전사본(CC BY-SA 4.0)과 1926·1933년 활자본 스캔 판독본(퍼블릭 도메인)에서 추출했다. 출처·판본은 각 항목과 ATTRIBUTION.md 참고.
// topics: 이 구절을 쓰는 상담 주제("*" 는 모든 주제, "year" 는 상담이 아니라 신년운세 리포트). match 가 있으면 명식이 맞을 때만 쓴다.
`;
fs.writeFileSync(
  path.join(here, "..", "server", "reading", "topicPassages.js"),
  `${header}export const TOPIC_PASSAGES = ${JSON.stringify(passages, null, 1)};\n`
);
const byTopic = {};
for (const p of passages) for (const t of p.topics) byTopic[t] = (byTopic[t] || 0) + 1;
console.log(`구절 ${passages.length}개`, byTopic);
