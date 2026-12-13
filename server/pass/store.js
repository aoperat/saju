// 이용권 저장소. 이용권 하나가 파일 하나다(PASS_STORE_DIR/<코드>.json).
// - 서버는 질문에 답할 때 남은 횟수를 줄이고, 발급 스크립트(scripts/pass.mjs)는 새 파일을 만든다.
//   파일을 따로 두므로 둘이 같은 파일을 동시에 고칠 일이 거의 없다.
// - 읽고 고치고 쓰는 일을 한 번에(동기로) 하므로 한 서버 안에서는 같은 이용권을 동시에 두 번 깎지 않는다.
// - 손님의 생년월일·질문은 여기 담지 않는다. note 에는 운영자가 적은 메모(입금자명 등)만 들어간다.
// - 리포트 이용권은 처음 만든 리포트의 명식 지문(reportFor: 여덟 글자·성별 등의 해시)과 해를 적고,
//   리포트는 PASS_STORE_DIR/reports/<코드>.json 에 둔다(풀이 저장 폴더와 상관없이 다시 열어 볼 수 있게).
import fs from "node:fs";
import path from "node:path";
import { randomBytes, randomInt } from "node:crypto";
import {
  PASS_PLANS,
  DEFAULT_PASS_PLAN,
  PASS_UNUSED_VALID_DAYS,
  PASS_CODE_ALPHABET,
  PASS_CODE_PATTERN,
  normalizePassCode,
  planKind,
} from "../../src/data/passPlans.js";

const DAY_MS = 24 * 60 * 60 * 1000;
/** 리포트를 만드는 동안의 잠금이 이보다 오래되면 멈춘 채 남은 것으로 본다(리포트 만들기는 2분 안에 끝나거나 실패한다) */
export const REPORT_LOCK_STALE_MS = 5 * 60 * 1000;
const KST_MS = 9 * 60 * 60 * 1000;

/** 그 시각이 든 한국 날짜의 마지막 순간. 기한을 "12월 20일까지"로 보여 주므로 그날 밤까지 쓸 수 있게 맞춘다. */
const endOfKstDay = (t) => Math.floor((t + KST_MS) / DAY_MS) * DAY_MS + DAY_MS - 1 - KST_MS;

// 잠깐 기다린다(파일 바꿔치기나 잠금을 다시 해 볼 때만 쓴다)
export const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** 파일을 통째로 바꿔 쓴다(임시 파일에 다 쓴 뒤 바꿔치기). 쓰다 멈춰도 반쯤 쓴 파일이 남지 않는다. */
export function writeJsonAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // 임시 파일 이름이 겹치지 않게 한다(Docker 컨테이너와 이 PC 의 프로세스 번호는 같을 수 있다)
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  const fd = fs.openSync(tmp, "w");
  try {
    fs.writeSync(fd, JSON.stringify(data, null, 1));
    fs.fsyncSync(fd); // 전원이 나가도 빈 파일이 남지 않게
  } finally {
    fs.closeSync(fd);
  }
  // 윈도우에서는 백신·색인이 파일을 잠깐 잡고 있으면 바꿔치기가 실패할 수 있어 몇 번 더 해 본다
  for (let i = 0; ; i++) {
    try {
      fs.renameSync(tmp, file);
      return;
    } catch (e) {
      if (i >= 4 || !["EPERM", "EBUSY", "EACCES"].includes(e.code)) {
        fs.rmSync(tmp, { force: true });
        throw e;
      }
      pause(20);
    }
  }
}

/** 파일을 지우지 않고 다른 자리로 옮긴다(잘못 지웠을 때 되돌릴 수 있게). 없는 파일이면 false. */
export function moveFile(from, to) {
  if (!fs.existsSync(from)) return false;
  fs.mkdirSync(path.dirname(to), { recursive: true });
  for (let i = 0; ; i++) {
    try {
      fs.renameSync(from, to);
      return true;
    } catch (e) {
      if (i >= 4 || !["EPERM", "EBUSY", "EACCES"].includes(e.code)) throw e;
      pause(20);
    }
  }
}

function newCode() {
  const part = () => Array.from({ length: 5 }, () => PASS_CODE_ALPHABET[randomInt(PASS_CODE_ALPHABET.length)]).join("");
  return `SAJU-${part()}-${part()}`;
}

/**
 * @param {string} dir 이용권 파일을 둘 폴더
 * @param {{now?: () => number, reportLockStaleMs?: number}} [opts]
 *   reportLockStaleMs: 이보다 오래된 리포트 잠금은 치운다. 시계가 어긋날 수 있는 곳(Docker 컨테이너)에서는 길게 잡는다.
 */
export function createPassStore(dir, { now = () => Date.now(), reportLockStaleMs = REPORT_LOCK_STALE_MS } = {}) {
  const root = path.resolve(dir);
  const fileOf = (code) => path.join(root, `${code}.json`);
  // 리포트 이용권으로 만든 리포트(코드마다 하나). 손님이 언제든 다시 열어 본다.
  const reportOf = (code) => path.join(root, "reports", `${code}.json`);

  const readFile = (file) => {
    try {
      return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      return null;
    }
  };
  const read = (code) => readFile(fileOf(code));
  const write = (pass) => writeJsonAtomic(fileOf(pass.code), pass);

  /** 한 번 쓴 것으로 적는다. 처음 쓴 때부터 기간을 센다. */
  const markUsed = (pass) => {
    const t = now();
    pass.used += 1;
    pass.lastUsedAt = new Date(t).toISOString();
    if (!pass.firstUsedAt) {
      pass.firstUsedAt = pass.lastUsedAt;
      pass.expiresAt = new Date(endOfKstDay(t + pass.days * DAY_MS)).toISOString();
    }
  };

  /** 지금 쓸 수 있는지. ok | used_up | expired | revoked */
  const stateOf = (pass) => {
    if (pass.revokedAt) return "revoked";
    const t = now();
    if (pass.expiresAt ? t >= Date.parse(pass.expiresAt) : t >= Date.parse(pass.unusedUntil)) return "expired";
    if (pass.used >= pass.questions) return "used_up";
    return "ok";
  };

  /** 손님에게 보여 줄 만큼만 추린다(메모는 내보내지 않는다) */
  const view = (pass) => ({
    state: stateOf(pass),
    plan: pass.plan,
    kind: planKind(pass.plan),
    questions: pass.questions,
    left: Math.max(0, pass.questions - pass.used),
    days: pass.days,
    // 아직 한 번도 안 썼으면 expiresAt 은 null 이고, 처음 쓸 때부터 days 일을 센다
    expiresAt: pass.expiresAt,
    unusedUntil: pass.unusedUntil,
  });

  const reserve = () => {
    let code = newCode();
    while (read(code)) code = newCode();
    return code;
  };

  return {
    /** 새 이용권을 만든다. 횟수·기간을 따로 주지 않으면 상품 값을 쓴다. */
    /** 아직 쓰이지 않은 새 코드. 주문이 발급 전에 코드를 먼저 정해 적어 둘 때 쓴다. */
    reserveCode: reserve,

    /** code 를 주면 그 코드로 만든다(reserveCode 로 정해 둔 것). 이미 있는 코드면 만들지 않는다. */
    issue({ plan = DEFAULT_PASS_PLAN, questions, days, price, note = "", code: wanted } = {}) {
      const p = PASS_PLANS[plan];
      if (!p) throw new Error(`없는 상품입니다: ${plan}`);
      const q = questions ?? p.questions;
      const d = days ?? p.days;
      const won = price ?? p.price; // 실제로 받은 돈(행사로 그냥 준 것은 0). 환불 계산의 기준이다.
      if (!Number.isInteger(q) || q < 1 || !Number.isInteger(d) || d < 1) throw new Error("횟수와 기간은 1 이상의 정수여야 합니다.");
      if (p.kind === "report" && q !== 1) throw new Error("리포트 이용권은 리포트 하나(횟수 1)로만 발급합니다.");
      if (!Number.isInteger(won) || won < 0) throw new Error("가격은 0 이상의 정수여야 합니다.");
      if (wanted !== undefined && (typeof wanted !== "string" || !PASS_CODE_PATTERN.test(wanted) || read(wanted))) throw new Error("쓸 수 없는 코드입니다.");
      const code = wanted ?? reserve();
      const t = now();
      const pass = {
        code,
        plan,
        price: won,
        questions: q,
        days: d,
        used: 0,
        issuedAt: new Date(t).toISOString(),
        unusedUntil: new Date(t + PASS_UNUSED_VALID_DAYS * DAY_MS).toISOString(),
        firstUsedAt: null,
        lastUsedAt: null,
        expiresAt: null,
        revokedAt: null,
        note: String(note).slice(0, 200),
      };
      write(pass);
      return pass;
    },

    /** 운영자용: 메모까지 든 원본. 없는 코드면 null. */
    get(input) {
      const code = normalizePassCode(input);
      return code ? read(code) : null;
    },

    /** 손님용: 상태와 남은 횟수. 없는 코드면 null. */
    look(input) {
      const pass = this.get(input);
      return pass ? view(pass) : null;
    },

    /** 질문 하나를 쓴다. 쓸 수 있으면 깎고 true. */
    take(input) {
      const pass = this.get(input);
      if (!pass || stateOf(pass) !== "ok") return false;
      markUsed(pass);
      write(pass);
      return true;
    },

    /**
     * 리포트 이용권을 이 명식(chartKey)과 해에 묶는다. 처음 묶을 때 한 번 쓴 것으로 센다.
     * 리포트 파일보다 먼저 묶는다. 파일을 쓰다 실패해도 코드는 이 명식에만 쓰이고, 저장본을 잃은 경우처럼 다시 만든다.
     * @returns {"bound"|"same"|"other_chart"|"revoked"|"expired"|"used_up"|"unknown"}
     *   bound: 이번에 묶었다 · same: 이미 같은 명식에 묶여 있다 · 그 밖: 묶지 못한 까닭
     */
    bindReport(input, { chartKey, year, until }) {
      const pass = this.get(input);
      if (!pass || planKind(pass.plan) !== "report") return "unknown";
      if (pass.revokedAt) return "revoked";
      if (pass.reportFor) return pass.reportFor === chartKey ? "same" : "other_chart";
      const state = stateOf(pass);
      if (state !== "ok") return state;
      markUsed(pass);
      // 다시 열 수 있는 기한: 만든 날부터 정해진 날 수, 또는 리포트가 다루는 해의 마지막 날(다음 입춘 전날) 중 늦은 날
      if (typeof until === "string" && /^\d{4}-\d{2}-\d{2}$/.test(until)) {
        const yearEnd = endOfKstDay(Date.parse(`${until}T00:00:00+09:00`));
        if (Number.isFinite(yearEnd) && yearEnd > Date.parse(pass.expiresAt)) pass.expiresAt = new Date(yearEnd).toISOString();
      }
      pass.reportFor = chartKey;
      pass.reportYear = year;
      write(pass);
      return "bound";
    },

    /** 묶은 리포트 이용권의 리포트를 저장한다 */
    saveReport(input, saved) {
      const code = normalizePassCode(input);
      if (!code) throw new Error("쓸 수 없는 코드입니다.");
      writeJsonAtomic(reportOf(code), saved);
    },

    /** 리포트 이용권으로 만들어 둔 리포트. 없으면 null. */
    savedReport(input) {
      const code = normalizePassCode(input);
      return code ? readFile(reportOf(code)) : null;
    },

    /**
     * 그 코드로 리포트를 만드는 동안 잡는 잠금(잠금 파일). 같은 폴더를 쓰는 다른 프로세스(운영 서버와 개발 서버)도 막는다.
     * 잡았으면 풀어 주는 함수를, 다른 쪽이 만드는 중이면 null 을 돌려준다(기다리지 않는다).
     * 리포트를 만드는 시간(최대 2분)보다 오래된 잠금은 멈춘 채 남은 것으로 보고 치운다.
     */
    lockReport(input) {
      const code = normalizePassCode(input);
      if (!code) return null;
      const lock = path.join(root, "reports", `${code}.lock`);
      fs.mkdirSync(path.dirname(lock), { recursive: true });
      for (let tried = 0; tried < 2; tried++) {
        try {
          fs.closeSync(fs.openSync(lock, "wx"));
          return () => fs.rmSync(lock, { force: true });
        } catch (e) {
          if (e.code !== "EEXIST") throw e;
          // 잠금 파일의 나이는 파일 시각과 같은 시계(실제 시각)로 잰다
          const age = Date.now() - (fs.statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
          if (age <= reportLockStaleMs) return null;
          fs.rmSync(lock, { force: true });
        }
      }
      return null;
    },

    /**
     * take 로 쓴 한 번을 되돌린다(답을 만들지 못해 세지 않을 때). 되돌렸으면 true.
     * - 되돌려서 쓴 횟수가 0 이 되면 기간도 시작 전으로 돌린다(답을 한 번도 못 받았는데 기간만 흐르지 않게).
     * - waive: 비용은 들었지만 답을 못 만든 경우다. 이용권마다 발급 횟수만큼까지만 되돌려 준다
     *   (답이 안 나오는 요청을 되풀이해 비용만 쓰게 하는 것을 막는다).
     */
    giveBack(input, { waive = false } = {}) {
      const pass = this.get(input);
      if (!pass || pass.used < 1) return false;
      if (waive) {
        if ((pass.waived ?? 0) >= pass.questions) return false;
        pass.waived = (pass.waived ?? 0) + 1;
      }
      pass.used -= 1;
      if (pass.used === 0) {
        pass.firstUsedAt = null;
        pass.expiresAt = null;
      }
      write(pass);
      return true;
    },

    /** 기한을 늘린다(서비스 장애로 못 쓴 기간을 보상할 때). 이미 지난 기한은 지금부터 센다. */
    extend(input, days) {
      if (!Number.isInteger(days) || days < 1) throw new Error("늘릴 날 수는 1 이상의 정수여야 합니다.");
      const pass = this.get(input);
      if (!pass) return null;
      const t = now();
      if (pass.expiresAt) pass.expiresAt = new Date(endOfKstDay(Math.max(Date.parse(pass.expiresAt), t) + days * DAY_MS)).toISOString();
      pass.unusedUntil = new Date(Math.max(Date.parse(pass.unusedUntil), t) + days * DAY_MS).toISOString();
      write(pass);
      return pass;
    },

    /** 환불 등으로 더 쓰지 못하게 막는다 */
    revoke(input) {
      const pass = this.get(input);
      if (!pass) return null;
      if (!pass.revokedAt) {
        pass.revokedAt = new Date(now()).toISOString();
        write(pass);
      }
      return pass;
    },

    /**
     * 운영자용: 이용권과 그 리포트를 목록에서 뺀다(시험 자료 치우기). 파일은 deleted/ 로 옮겨 둔다.
     * 주문에 붙은 이용권은 주문 저장소의 remove 로 함께 지운다.
     * 이용권 파일을 맨 나중에 옮긴다. 중간에 실패하면 이용권이 목록에 남아 있어 다시 지울 수 있다.
     * 내용을 읽지 못하는(깨진) 파일도 옮긴다.
     * @param {() => void} [before] 이용권보다 먼저 치울 것(붙은 주문)
     * @returns {boolean|"busy"} busy 는 지금 리포트를 만드는 중이라는 뜻이다(아무것도 옮기지 않았다). 이용권 파일이 없었으면 false.
     */
    remove(input, before) {
      const code = normalizePassCode(input);
      if (!code) return false;
      const release = this.lockReport(code);
      if (!release) return "busy";
      try {
        before?.();
        moveFile(reportOf(code), path.join(root, "deleted", "reports", `${code}.json`));
        return moveFile(fileOf(code), path.join(root, "deleted", `${code}.json`));
      } finally {
        release();
      }
    },

    /** 운영자용: 전체 목록(최근 발급 순) */
    list() {
      let names = [];
      try {
        names = fs.readdirSync(root);
      } catch {
        return [];
      }
      return names
        .filter((n) => n.endsWith(".json"))
        .map((n) => read(n.slice(0, -5)))
        .filter(Boolean)
        .map((p) => ({ ...p, state: stateOf(p) }))
        .sort((a, b) => String(b.issuedAt ?? "").localeCompare(String(a.issuedAt ?? "")));
    },

    /** 운영자용: 읽지 못하는 이용권 파일 이름(깨졌거나 비어 있는 파일). 손님에게는 "없는 코드"로 보인다. */
    broken() {
      let names = [];
      try {
        names = fs.readdirSync(root);
      } catch {
        return [];
      }
      return names.filter((n) => n.endsWith(".json") && !read(n.slice(0, -5)));
    },
  };
}
