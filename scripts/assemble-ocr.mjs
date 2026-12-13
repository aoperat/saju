// 고서 스캔 판독(OCR) 결과를 쪽 파일에서 책 단위 텍스트로 합친다.
//   node scripts/assemble-ocr.mjs [reference 폴더]
// 입력: <reference>/ocr/books.json (책 목록·출처), <reference>/ocr/<dir>/p-NNN.txt (쪽마다 한 파일)
// 결과: <reference>/text/<file> 과 <reference>/text/catalog.json 의 해당 항목
//
// 쪽 파일 형식: 첫 줄 `@@ pdf <쪽번호> | 版心 …`, 이어서 본문, 끝에 선택으로 `【頭註】` 과 두주 줄.
// 첫 줄이 `| 이어짐` 으로 끝나면 그 쪽 첫 줄이 앞 쪽 마지막 문단에 이어진다(앞 줄이 `。` 로 끝나 저절로 알 수 없을 때만 적는다).
// 합친 파일에서는 쪽이 바뀌는 곳에 `@@p <쪽번호>` 줄(이어지는 쪽은 `@@p <쪽번호> +`)을 두고, 두주는 줄마다 `【頭註】` 를 붙인다.
// 쪽 파일(미교정 판독 원본)은 고치지 않는다.
// books.json 의 pages 는 [처음, 끝]. 책의 일부만 옮겼으면 [[처음, 끝], …] 처럼 여러 묶음으로 적는다.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = process.argv[2] ?? path.join(here, "..", "reference");
const ocrDir = path.join(root, "ocr");
const textDir = path.join(root, "text");

const books = JSON.parse(fs.readFileSync(path.join(ocrDir, "books.json"), "utf8"));
const catalogPath = path.join(textDir, "catalog.json");
const catalog = JSON.parse(fs.readFileSync(catalogPath, "utf8"));

for (const book of books) {
  const dir = path.join(ocrDir, book.dir);
  if (!fs.existsSync(dir)) {
    console.log(`${book.file}: ocr/${book.dir} 폴더가 없어 건너뜁니다`);
    continue;
  }
  const ranges = Array.isArray(book.pages[0]) ? book.pages : [book.pages];
  const pages = fs
    .readdirSync(dir)
    .map((name) => name.match(/^p-(\d{3})\.txt$/))
    .filter(Boolean)
    .map((m) => ({ page: Number(m[1]), file: m[0] }))
    .filter(({ page }) => ranges.some(([from, to]) => page >= from && page <= to))
    .sort((a, b) => a.page - b.page);
  const missing = [];
  for (const [from, to] of ranges) for (let p = from; p <= to; p++) if (!pages.some((x) => x.page === p)) missing.push(p);
  if (missing.length) throw new Error(`${book.sourceId}: 쪽 파일이 없습니다 — ${missing.join(", ")}`);

  const body = [];
  let unsure = 0;
  let unread = 0;
  for (const { page, file } of pages) {
    const lines = fs.readFileSync(path.join(dir, file), "utf8").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const head = lines[0]?.match(/^@@ pdf (\d+)/);
    if (!head || Number(head[1]) !== page) throw new Error(`${book.sourceId} ${file}: 첫 줄의 쪽번호가 파일 이름과 다릅니다`);
    body.push(/\|\s*이어짐\s*$/.test(lines[0]) ? `@@p ${page} +` : `@@p ${page}`);
    let inNotes = false;
    for (const line of lines.slice(1)) {
      if (line === "【頭註】") {
        inNotes = true;
        continue;
      }
      if (line === "(글자 없음)" || line === "(그림)") continue;
      unsure += (line.match(/〔\?〕/g) ?? []).length;
      unread += (line.match(/□/g) ?? []).length;
      body.push(inNotes ? `【頭註】${line}` : line);
    }
  }

  const header = [
    book.title,
    `원본 스캔: ${book.url}`,
    `판본: ${book.edition}`,
    `스캔 제공: ${book.attribution}`,
    `라이선스: ${book.licenseNote} ${book.license}`,
    `판독: 쪽 이미지를 보고 인쇄된 글자대로 옮겨 적은 미교정 전사(PDF ${ranges.map(([from, to]) => `${from}~${to}`).join(", ")}쪽). 번역·교감 없음. ` +
      `\`@@p N\` 은 PDF 쪽번호, \`〔?〕\` 는 확신이 없는 글자(${unsure}곳), \`□\` 는 읽지 못한 글자(${unread}곳), 【頭註】 는 본문 위 여백의 주.`,
    "",
  ];
  const data = Buffer.from([...header, ...body].join("\n") + "\n", "utf8");
  fs.writeFileSync(path.join(textDir, book.file), data);

  const entry = {
    sourceId: book.sourceId,
    title: book.title,
    url: book.url,
    revision: book.url,
    attribution: book.attribution,
    license: book.license,
    file: book.file,
    coverage: book.coverage,
    sha256: createHash("sha256").update(data).digest("hex"),
    utf8_bytes: data.length,
  };
  const at = catalog.findIndex((c) => c.sourceId === book.sourceId);
  if (at < 0) catalog.push(entry);
  else catalog[at] = entry;
  console.log(`${book.file}: ${pages.length}쪽, ${data.length}바이트, 〔?〕 ${unsure}곳, □ ${unread}곳`);
}

fs.writeFileSync(catalogPath, JSON.stringify(catalog, null, 2) + "\n");
