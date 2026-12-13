// 광고 영상을 만든다: 내레이션(TTS) → 시간표 → 소리 섞기 → 화면 찍기 → mp4
//   node ads/open-special/build.mjs [출력 파일]
// 환경 변수
//   TTS=sapi(기본. Windows 내장 음성) | google(C:/WorkSpaces/GOOGLETTS/tts.py. 결제가 켜져 있어야 한다)
//       | eleven(일레븐랩스. .env.local 의 ELEVENLABS_API_KEY 와 ELEVENLABS_VOICE_ID 를 쓴다. ELEVENLABS_MODEL, ELEVENLABS_SPEED(0.7~1.2, 기본 1.2)는 선택)
//   TTS_VOICE=ko-KR-Neural2-C 처럼 google 음성 이름(선택)   TTS_RATE=1.12 말 빠르기(google)
// 효과음을 바꾸려면 ads/open-special/sfx/ 에 파일을 넣는다(wav·mp3). 있는 것만 바꾸고 없는 것은 여기서 합성한 소리를 쓴다.
//   boom(숫자의 쿵)  tick(책 이름이 꽂힐 때)  seal(도장)  bgm(깔리는 음악. 영상 길이에 맞춰 자르고 끝을 줄인다)
//   PLAYWRIGHT_PATH=playwright 패키지 폴더(이 저장소에 playwright 가 없을 때)
// 말할 글(say)은 여기, 화면 글자는 ad.html 에 있다. 둘은 조각 이름(id)으로 이어진다.
import { createRequire } from "node:module";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORK = path.join(HERE, "build");
const OUT = path.resolve(process.argv[2] ?? path.join(HERE, "saju-open-special.mp4"));
const FPS = 30;
const TTS = process.env.TTS || "sapi";

// gap: 이 조각 뒤에 두는 쉼(초). hit: 조각의 어느 지점(0~1)에서 울리는지 [지점, 세기, 이름]. at: 조각 시작에서 몇 초 뒤인지 [초, 세기, 이름] 여러 개.
// 세기: 1 이상은 큰 쿵(84만 자, 무료 2번), 0.5~1 은 중간(도장, 나머지 숫자), 그 아래는 짧은 타격음(책 줄이 꽂힐 때).
const CHUNKS = [
  { id: "q1", say: "사주 풀이 하나를 위해,", gap: 0.1 },
  { id: "q2", say: "고전 일곱 권을 모았습니다.", gap: 0.25, at: Array.from({ length: 7 }, (_, i) => [0.1 + 0.12 * i, 0.3, `b${i + 1}`]) },
  // 일곱 줄은 이 말을 하는 동안 차례로 꽂힌다
  // 세 권을 부르고 나면 도장(原典 일곱 권)이 찍힌다
  { id: "bk", say: "적천수, 자평진전, 삼명통회,", gap: 0.15 },
  // 남은 네 줄이 한꺼번에 밝아지고(외 네 권) 도장이 찍힌다
  { id: "b4", say: "외 네 권!", gap: 0.9, hit: [1, 0.6, "seal"] },
  { id: "s1", say: "원문 팔십사만 자.", gap: 0.2, hit: [0.8, 1] },
  { id: "s2", say: "활자본 육백구십구 쪽.", gap: 0.2, hit: [0.8, 0.6] },
  { id: "s3", say: "근거 구절 오백스물네 개.", gap: 1.0, hit: [0.8, 0.6] },
  { id: "g1", say: "계산은 만세력이,", gap: 0.1 },
  { id: "g2", say: "근거는 원전이.", gap: 0.4 },
  // 물을 수 있는 주제 일곱(src/data/consultTopics.js). 칸은 t1 을 말하는 동안 차례로 꽂히고, t2 에서 부르는 대로 밝아진다
  { id: "t1", say: "궁금한 건 무엇이든 물어보세요.", gap: 0.25, at: Array.from({ length: 7 }, (_, i) => [0.15 + 0.14 * i, 0.3, `k${i + 1}`]) },
  { id: "t2", say: "성향, 이직, 돈, 새해 흐름, 이사, 관계, 궁합까지.", gap: 0.9 },
  // 무료 횟수는 .env.local 의 CONSULT_LIMIT_PER_DAY(지금 2)와 맞춘다
  { id: "e1", say: "오픈 이벤트,", gap: 0.15 },
  { id: "e0", say: "사주 풀이 무료,", gap: 0.2 },
  { id: "e2", say: "무료 질문 두 번!", gap: 0.35, hit: [0.8, 1.2] },
  { id: "e3", say: "지금 바로 물어보세요.", gap: 0 },
];
const LEAD = 0.2; // 첫 말 앞의 여백(첫 화면에는 글자가 이미 떠 있다)
const TAIL = 1.1; // 마지막 말 뒤에 화면을 붙들어 두는 시간
const SAPI_RATE = process.env.SAPI_RATE || "4"; // Windows 내장 음성의 빠르기(-10~10)

const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { encoding: "utf8", ...opts });
  if (r.status !== 0) throw new Error(`${cmd} 실패\n${(r.stderr || r.stdout || "").slice(-2000)}`);
  return r.stdout;
};
const ff = (...args) => run("ffmpeg", ["-y", "-loglevel", "error", ...args]);
const seconds = (file) => Number(run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).trim());

fs.mkdirSync(WORK, { recursive: true });

// 1. 내레이션: 조각마다 WAV 하나. 앞뒤의 빈 소리는 잘라 내 조각 길이가 곧 말한 시간이 되게 한다.
const raw = (c) => path.join(WORK, `raw-${c.id}.wav`);
const voice = (c) => path.join(WORK, `say-${c.id}.wav`);
if (TTS === "eleven") {
  // 키는 환경 변수나 .env.local 에서만 읽는다(여기에 적지 않는다)
  const fromFile = (name) => {
    for (const file of [".env.local", ".env"]) {
      let text;
      try {
        text = fs.readFileSync(path.join(HERE, "..", "..", file), "utf8");
      } catch {
        continue;
      }
      const m = text.split(/\r?\n/).map((l) => l.match(new RegExp(`^\\s*${name}\\s*=\\s*(.*?)\\s*$`))).find(Boolean);
      if (m && m[1]) return m[1].replace(/^(['"])(.*)\1$/, "$2");
    }
    return "";
  };
  const conf = (name) => process.env[name] || fromFile(name);
  const key = conf("ELEVENLABS_API_KEY");
  const voiceId = conf("ELEVENLABS_VOICE_ID");
  if (!key || !voiceId) throw new Error(".env.local 에 ELEVENLABS_API_KEY 와 ELEVENLABS_VOICE_ID 를 적어 주세요.");
  const speed = Number(conf("ELEVENLABS_SPEED") || 1.2);
  const model = conf("ELEVENLABS_MODEL") || "eleven_multilingual_v2";
  // 조각마다 따로 받으면 조각 머리에 앞말의 꼬리가 섞여 나오는 일이 있다("오, 오픈 특가").
  // 그래서 글 전체를 한 번에 읽히고, 함께 받은 글자별 시각으로 조각 사이의 쉬는 곳을 찾아 잘라 쓴다.
  const text = CHUNKS.map((c) => c.say).join(" ");
  const tag = createHash("sha1").update(`${voiceId}|${model}|${speed}|${text}`).digest("hex").slice(0, 10);
  const whole = path.join(WORK, `whole-${tag}.mp3`);
  const marks = path.join(WORK, `whole-${tag}.json`);
  // 같은 글·음성·빠르기로 이미 받았으면 다시 받지 않는다(다시 뽑아도 길이가 그대로고 크레딧도 쓰지 않는다)
  if (!fs.existsSync(whole) || !fs.existsSync(marks)) {
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}/with-timestamps?output_format=mp3_44100_128`, {
      method: "POST",
      headers: { "xi-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({ text, model_id: model, voice_settings: { speed } }),
    });
    if (!res.ok) throw new Error(`일레븐랩스 ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const out = await res.json();
    fs.writeFileSync(whole, Buffer.from(out.audio_base64, "base64"));
    fs.writeFileSync(marks, JSON.stringify(out.alignment));
  }
  const al = JSON.parse(fs.readFileSync(marks, "utf8"));
  if (al.characters.join("") !== text) throw new Error("일레븐랩스가 돌려준 글자 시각이 보낸 글과 맞지 않습니다.");
  // 조각마다 첫 글자가 시작하는 때와 마지막 글자가 끝나는 때
  let at = 0;
  const spans = CHUNKS.map((c) => {
    const span = { a: al.character_start_times_seconds[at], b: al.character_end_times_seconds[at + c.say.length - 1] };
    at += c.say.length + 1;
    return span;
  });
  const total = seconds(whole);
  for (const [i, c] of CHUNKS.entries()) {
    // 앞뒤 조각과의 쉬는 곳 한가운데에서 자른다(말소리를 건드리지 않는다)
    const from = i === 0 ? 0 : (spans[i - 1].b + spans[i].a) / 2;
    const to = i === CHUNKS.length - 1 ? total : (spans[i].b + spans[i + 1].a) / 2;
    ff("-i", whole, "-ss", from.toFixed(3), "-to", to.toFixed(3), "-ar", "48000", "-ac", "1", raw(c));
  }
  console.log(`음성: 한 번에 ${total.toFixed(2)}초, 조각 사이 쉼 ${spans.slice(1).map((s, i) => (s.a - spans[i].b).toFixed(2)).join(" ")}`);
} else if (TTS === "google") {
  for (const c of CHUNKS) {
    const args = ["C:/WorkSpaces/GOOGLETTS/tts.py", c.say, "-l", "ko-KR", "-r", process.env.TTS_RATE || "1.12", "-o", raw(c)];
    if (process.env.TTS_VOICE) args.push("-v", process.env.TTS_VOICE);
    run("python", args);
  }
} else {
  const list = path.join(WORK, "say.json");
  fs.writeFileSync(list, JSON.stringify(CHUNKS.map((c) => ({ text: c.say, out: raw(c) }))));
  run("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(HERE, "tts-sapi.ps1"), list, SAPI_RATE]);
}
const TRIM = "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse";
for (const c of CHUNKS) ff("-i", raw(c), "-af", `${TRIM},aresample=48000`, "-ac", "1", voice(c));

// 2. 시간표
let cursor = LEAD;
const chunks = {};
const hits = [];
for (const c of CHUNKS) {
  const d = seconds(voice(c));
  chunks[c.id] = { start: +cursor.toFixed(3), end: +(cursor + d).toFixed(3) };
  if (c.hit) hits.push({ id: c.hit[2] ?? c.id, t: +(cursor + d * c.hit[0]).toFixed(3), power: c.hit[1] });
  for (const [sec, power, id] of c.at ?? []) hits.push({ id, t: +(cursor + sec).toFixed(3), power });
  cursor += d + c.gap;
}
const duration = Math.ceil((cursor + TAIL) * FPS) / FPS;
fs.writeFileSync(path.join(HERE, "timeline.js"), `// 자동 생성 파일 — build.mjs 가 만든다(TTS=${TTS}). 직접 고치지 않는다.\nwindow.TIMELINE = ${JSON.stringify({ duration, chunks, hits }, null, 1)};\n`);
console.log(`시간표: ${duration.toFixed(2)}초, 조각 ${CHUNKS.length}개, 쿵 ${hits.length}번`);

// 3. 효과음(모두 여기서 합성한다 — 받아 온 음원 없음)과 섞기
const boom = path.join(WORK, "boom.wav"); // 낮게 떨어지는 '쿵'
const tick = path.join(WORK, "tick.wav"); // 책 이름이 꽂힐 때의 짧은 소리
const pad = path.join(WORK, "pad.wav"); // 깔리는 낮은 음
ff("-f", "lavfi", "-i", "aevalsrc=0.95*sin(2*PI*(42*t+13*(1-exp(-9*t))))*exp(-4.5*t):d=1.1:s=48000",
  "-f", "lavfi", "-i", "anoisesrc=d=0.12:c=brown:a=0.9:r=48000",
  "-filter_complex", "[1]afade=t=out:st=0:d=0.12,lowpass=f=900[n];[0][n]amix=inputs=2:normalize=0,afade=t=out:st=0.7:d=0.4", boom);
ff("-f", "lavfi", "-i", "aevalsrc=0.5*sin(2*PI*(70*t+9*(1-exp(-14*t))))*exp(-11*t)+0.12*sin(2*PI*640*t)*exp(-45*t):d=0.4:s=48000", tick);
ff("-f", "lavfi", "-i", `aevalsrc=(0.05*sin(2*PI*55*t)+0.035*sin(2*PI*82.5*t)+0.02*sin(2*PI*110.3*t))*(0.8+0.2*sin(2*PI*0.21*t)):d=${duration}:s=48000`,
  "-af", `afade=t=in:d=1.2,afade=t=out:st=${(duration - 1.5).toFixed(2)}:d=1.5`, pad);

// sfx/ 에 넣어 둔 파일이 있으면 그것을 쓴다
const own = (name) => ["wav", "mp3"].map((ext) => path.join(HERE, "sfx", `${name}.${ext}`)).find((f) => fs.existsSync(f));
// 넣은 효과음은 앞의 빈 소리를 잘라 낸다(소리가 타격 시각에 바로 나게)
const cut = (name) => {
  const src = own(name);
  if (!src) return null;
  const out = path.join(WORK, `own-${name}.wav`);
  ff("-i", src, "-af", "silenceremove=start_periods=1:start_threshold=-40dB,aresample=48000", "-ac", "1", out);
  return out;
};
const sfx = { boom: cut("boom") ?? boom, tick: cut("tick") ?? tick, seal: cut("seal") ?? cut("boom") ?? boom };
let bed = pad;
if (own("bgm")) {
  bed = path.join(WORK, "bgm.wav");
  ff("-i", own("bgm"), "-t", String(duration), "-af", `volume=0.35,afade=t=in:d=0.8,afade=t=out:st=${(duration - 1.5).toFixed(2)}:d=1.5`, "-ar", "48000", bed);
}
console.log(`효과음: ${["boom", "tick", "seal", "bgm"].map((n) => `${n}=${own(n) ? "넣은 파일" : "합성"}`).join(" ")}`);

const inputs = [];
const filters = [];
const add = (file, at, gain) => {
  const i = inputs.length / 2;
  inputs.push("-i", file);
  const ms = Math.max(0, Math.round(at * 1000));
  filters.push(`[${i}]volume=${gain},adelay=${ms}:all=1[a${i}]`);
};
add(bed, 0, 1);
for (const c of CHUNKS) add(voice(c), chunks[c.id].start, 1.5);
for (const h of hits) add(h.id === "seal" ? sfx.seal : h.power >= 0.5 ? sfx.boom : sfx.tick, h.t, h.power >= 1 ? Math.min(1.1, h.power) : h.power >= 0.5 ? 0.5 : 0.8);
const n = inputs.length / 2;
const audio = path.join(WORK, "audio.wav");
ff(...inputs, "-filter_complex", `${filters.join(";")};${Array.from({ length: n }, (_, i) => `[a${i}]`).join("")}amix=inputs=${n}:normalize=0,alimiter=limit=0.95,apad=whole_dur=${duration}[out]`,
  "-map", "[out]", "-t", String(duration), "-ar", "48000", "-ac", "2", audio);

if (process.env.AUDIO_ONLY === "1") process.exit(0);

// 4. 화면을 한 장씩 찍어 소리와 묶는다
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
await page.addInitScript(() => (window.__render = true));
await page.goto(pathToFileURL(path.join(HERE, "ad.html")).href);
await page.evaluate(() => window.ready);

const enc = spawn(
  "ffmpeg",
  ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "png", "-i", "-", "-i", audio,
    "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", OUT],
  { stdio: ["pipe", "inherit", "inherit"] }
);
const done = new Promise((resolve, reject) => enc.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg ${code}`)))));
const frames = Math.round(duration * FPS);
for (let i = 0; i < frames; i++) {
  await page.evaluate((t) => window.seek(t), i / FPS);
  const png = await page.screenshot({ type: "png" });
  if (!enc.stdin.write(png)) await new Promise((r) => enc.stdin.once("drain", r));
  if (i % 150 === 0) console.log(`화면 ${i}/${frames}`);
}
enc.stdin.end();
await done;
await browser.close();
console.log(`끝: ${OUT}`);
