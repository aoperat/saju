// 이용권을 발급·조회·연장·중지한다(운영자용). 서버가 켜져 있어도 쓸 수 있다.
//   npm run pass -- issue --note "홍길동 12/13 입금"      새 이용권 하나
//   npm run pass -- issue --count 3 --price 0 --note "행사"  여러 개(그냥 주는 것은 --price 0)
//   npm run pass -- issue --questions 30 --days 30 --price 9000   횟수·기간·받은 돈을 따로 정해서
//   npm run pass -- issue --plan report --note "홍길동 입금"   신년운세 리포트 코드(리포트 하나)
//   npm run pass -- list                                  전체 목록
//   npm run pass -- show SAJU-XXXXX-XXXXX                 하나 자세히(환불 계산용)
//   npm run pass -- extend SAJU-XXXXX-XXXXX --days 3      기한 늘리기(장애 보상)
//   npm run pass -- revoke SAJU-XXXXX-XXXXX               더 쓰지 못하게(환불했을 때)
// 손님이 화면에서 신청한 주문:
//   npm run pass -- orders                                입금을 기다리는 주문, 최근 발급, 주문과 못 맞춘 입금
//   npm run pass -- paid A7K3Q9   (또는 paid 홍길동37, paid 홍길동)   입금을 확인했다 → 이용권을 발급해 손님 화면에 보여 준다
//   npm run pass -- paid 홍길동 --amount 8900              들어온 금액이 주문 금액과 같을 때만 발급
//   npm run pass -- cancel A7K3Q9                         주문 취소
// 저장 폴더는 서버와 같은 PASS_STORE_DIR(.env.local)을 쓴다. 서버는 이 값이 있어야 이용권을 받으므로
// 정해져 있지 않으면 이 도구도 멈춘다(발급한 코드가 서버에서 안 먹히는 일을 막는다).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createPassStore } from "../server/pass/store.js";
import { createOrderStore } from "../server/pass/orders.js";
import { PASS_PLANS, DEFAULT_PASS_PLAN, formatWon, planKind, planName } from "../src/data/passPlans.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const USAGE =
  `쓰는 법: npm run pass -- issue [--plan ${Object.keys(PASS_PLANS).join("|")}] [--note 메모] [--count N] [--questions N] [--days N] [--price 원] | list | show 코드 | extend 코드 --days N | revoke 코드\n` +
  "         npm run pass -- orders | paid 주문번호(또는 입금자 이름) | cancel 주문번호";

function storeDir() {
  if (process.env.PASS_STORE_DIR) return path.resolve(ROOT, process.env.PASS_STORE_DIR);
  // 서버(server/index.mjs)와 같은 순서: .env.local 이 .env 를 덮어쓴다
  for (const name of [".env.local", ".env"]) {
    let text;
    try {
      text = fs.readFileSync(path.join(ROOT, name), "utf8");
    } catch {
      continue;
    }
    const m = text.split(/\r?\n/).map((l) => l.match(/^\s*PASS_STORE_DIR\s*=\s*(.*?)\s*$/)).find(Boolean);
    if (m && m[1]) return path.resolve(ROOT, m[1].replace(/^(['"])(.*)\1$/, "$2"));
  }
  return null;
}

// 명령마다 받을 수 있는 옵션. 모르는 옵션이나 값이 빠진 옵션은 조용히 넘기지 않고 멈춘다.
const FLAGS = { issue: ["note", "count", "questions", "days", "price", "plan"], extend: ["days"], list: [], show: [], revoke: [], orders: [], paid: ["amount"], cancel: [] };

function parseArgs(argv) {
  const out = { _: [] };
  const allowed = FLAGS[argv[0]] ?? [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) {
      out._.push(a);
      continue;
    }
    const name = a.slice(2);
    if (!allowed.includes(name)) throw new Error(`모르는 옵션입니다: ${a}\n${USAGE}`);
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("--")) throw new Error(`${a} 뒤에 값을 적어 주세요.`);
    out[name] = value;
    i++;
  }
  return out;
}

const int = (v, name, min = 1) => {
  if (v === undefined) return undefined;
  const n = /^\d+$/.test(v) ? Number(v) : NaN;
  if (!Number.isSafeInteger(n) || n < min) throw new Error(`--${name} 은 ${min} 이상의 정수여야 합니다.`);
  return n;
};

// 날짜와 시각은 한국 시각으로 보여 준다
const kst = (iso) => new Date(Date.parse(iso) + 9 * 3600 * 1000).toISOString();
const day = (iso) => (iso ? kst(iso).slice(0, 10) : "-");
const minute = (iso) => (iso ? kst(iso).slice(0, 16).replace("T", " ") : "-");
const ORDER_STATE = { waiting: "입금 대기", paid: "발급됨", expired: "기한 지남", canceled: "취소" };
const STATE = { ok: "사용 가능", used_up: "다 씀", expired: "기간 지남", revoked: "중지됨" };

const isReport = (p) => planKind(p.plan) === "report";
/** 쓴 정도: 상담 이용권은 남은 질문, 리포트는 만들었는지 */
const usage = (p) => (isReport(p) ? (p.reportFor ? `리포트 만듦(${p.reportYear}년)` : "리포트 안 만듦") : `${String(p.used).padStart(2)}/${p.questions}`);

function describe(p, state) {
  const left = p.questions - p.used;
  const report = isReport(p);
  const lines = [
    `코드      ${p.code}`,
    `상태      ${report && state === "used_up" ? "리포트 만듦(다시 열기 가능)" : STATE[state]}`,
    `상품      ${planName(p.plan)} (받은 돈 ${formatWon(p.price)})`,
    report ? `리포트    ${usage(p)}` : `횟수      ${p.used}/${p.questions} 사용, ${left}개 남음`,
    `발급      ${day(p.issuedAt)}`,
    `처음 사용 ${day(p.firstUsedAt)}`,
    `기한      ${p.expiresAt ? `${minute(p.expiresAt)} 까지(한국 시각)` : `처음 쓴 날부터 ${p.days}일 (안 쓰면 ${day(p.unusedUntil)}까지)`}`,
    `메모      ${p.note || "-"}`,
  ];
  if (p.waived) lines.push(`답 없이 돌려준 횟수 ${p.waived}`);
  if (p.revokedAt) lines.push(`중지      ${day(p.revokedAt)}`);
  // 환불 참고: 남은 횟수만큼(원 단위 내림). 리포트는 만들기 전이면 전액, 만든 뒤면 환불하지 않는다. 실제 환불 여부와 금액은 환불 규정에 따른다.
  lines.push(p.price > 0 ? `환불 참고 ${report ? "만들기 전 전액, 만든 뒤 없음" : "남은 횟수 기준"} ${formatWon(Math.floor((p.price * left) / p.questions))}` : "환불 참고 돈을 받지 않은 이용권입니다");
  return lines.join("\n");
}

try {
  const args = parseArgs(process.argv.slice(2));
  const [cmd, codeArg] = args._;
  if (!cmd || !Object.hasOwn(FLAGS, cmd)) {
    console.log(USAGE);
    process.exit(cmd ? 1 : 0);
  }
  const dir = storeDir();
  if (!dir)
    throw new Error(
      "PASS_STORE_DIR 이 정해져 있지 않습니다. 서버가 이용권을 받지 않는 상태입니다.\n.env.local 에 PASS_STORE_DIR=.data/passes 를 넣고 서버를 다시 켠 뒤 실행해 주세요."
    );
  const store = createPassStore(dir);
  const found = (p) => {
    if (p) return p;
    throw new Error("그런 코드가 없습니다.");
  };

  if (cmd === "issue") {
    const count = int(args.count, "count") ?? 1;
    const opts = {
      plan: args.plan ?? DEFAULT_PASS_PLAN,
      questions: int(args.questions, "questions"),
      days: int(args.days, "days"),
      price: int(args.price, "price", 0),
      note: args.note ?? "",
    };
    for (let i = 0; i < count; i++) {
      const p = store.issue(opts);
      const what = isReport(p) ? `리포트 하나 · 만든 날부터 ${p.days}일 또는 그 해 끝(늦은 날)까지 다시 열기` : `질문 ${p.questions}개 · 처음 쓴 날부터 ${p.days}일`;
      console.log(`${p.code}   ${planName(p.plan)} · ${what} · 받은 돈 ${formatWon(p.price)}${p.note ? ` · ${p.note}` : ""}`);
    }
    console.log(`\n저장 폴더: ${dir}`);
  } else if (cmd === "list") {
    const all = store.list();
    if (!all.length) console.log(`이용권이 없습니다. (${dir})`);
    for (const p of all)
      console.log(`${p.code}  ${planName(p.plan)}  ${STATE[p.state].padEnd(6)}  ${usage(p)}  발급 ${day(p.issuedAt)}  기한 ${p.expiresAt ? day(p.expiresAt) : "미사용"}  ${p.note}`);
    if (all.length) console.log(`\n모두 ${all.length}개 · 사용 가능 ${all.filter((p) => p.state === "ok").length}개`);
    const broken = store.broken();
    if (broken.length) console.error(`\n읽지 못하는 파일 ${broken.length}개(손님에게는 없는 코드로 보입니다): ${broken.join(", ")}`);
  } else if (cmd === "show") {
    const p = found(store.get(codeArg));
    console.log(describe(p, store.look(p.code).state));
  } else if (cmd === "extend") {
    const days = int(args.days, "days");
    if (!days) throw new Error("늘릴 날 수를 --days 로 적어 주세요.");
    const p = found(store.extend(codeArg, days));
    const state = store.look(p.code).state;
    console.log(describe(p, state));
    if (state !== "ok") console.error(`\n기한은 늘렸지만 이 이용권은 지금 '${STATE[state]}' 상태라 쓸 수 없습니다.`);
  } else if (cmd === "revoke") {
    found(store.revoke(codeArg));
    // 서버가 같은 순간에 이 파일을 고쳤다면 중지 표시가 덮였을 수 있어 다시 읽어 확인한다
    const p = store.get(codeArg);
    if (!p?.revokedAt) throw new Error("중지 표시가 남지 않았습니다. 다시 실행해 주세요.");
    console.log(describe(p, store.look(p.code).state));
  } else {
    const orders = createOrderStore(dir, { passes: store });
    const line = (o) => `${o.id}  ${ORDER_STATE[o.state ?? o.status].padEnd(6)}  ${planName(o.plan)}  ${formatWon(o.amount).padStart(7)}  ${o.depositor}  신청 ${minute(o.createdAt)}`;
    if (cmd === "orders") {
      const all = orders.list();
      const waiting = all.filter((o) => o.state === "waiting");
      console.log(`입금을 기다리는 주문 ${waiting.length}개`);
      for (const o of waiting) console.log(`  ${line(o)}  (${minute(o.expiresAt)} 까지)`);
      const paid = all.filter((o) => o.state === "paid").slice(0, 10);
      if (paid.length) console.log(`\n최근 발급 ${paid.length}개`);
      for (const o of paid) console.log(`  ${line(o)}  → ${o.passCode} (${o.paidBy === "deposit" ? "입금 통지" : "운영자 확인"})`);
      const late = all.filter((o) => o.state === "expired").slice(0, 10);
      if (late.length) console.log(`\n기한이 지난 주문 ${late.length}개 (입금이 들어왔으면 paid 로 발급할 수 있습니다)`);
      for (const o of late) console.log(`  ${line(o)}`);
      const miss = orders.unmatched().slice(0, 20);
      if (miss.length) console.log(`\n주문과 맞추지 못한 입금 ${miss.length}건 (이름이나 금액이 주문과 다릅니다)`);
      // 알림 글은 밖에서 온 글이다. 화면을 흐트러뜨리는 글자는 빼고 보여 준다.
      const shown = (t) => String(t).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ");
      for (const m of miss)
        if (m.text)
          console.log(`  ${minute(m.at)}  알림 "${shown(m.text)}"  (${m.reason === "notice_no_label" ? "기다리는 주문의 이름 없이 상품 값이 들어옴. 통장을 보고, 이미 발급한 주문의 알림이 한 번 더 온 것인지 숫자를 빼고 보낸 손님인지 확인" : "주문의 이름이 보이지만 자동으로 읽지 못함. 통장을 확인하고 맞으면 paid 로 발급"})`);
        else console.log(`  ${minute(m.at)}  ${String(typeof m.amount === "number" ? formatWon(m.amount) : m.amount).padStart(7)}  ${m.name}${m.reason === "bad_input" ? "  (통지를 읽지 못함)" : m.reason === "busy" ? `  (주문 ${m.orderId} 을 다른 쪽에서 다루던 중이었음. 통지가 다시 와서 발급됐을 수 있으니 그 주문부터 확인)` : m.reason === "already_paid" ? `  (주문 ${m.orderId} 은 이미 발급됨. 그 주문의 입금인지, 한 번 더 보낸 돈인지 확인)` : ""}`);
    } else if (cmd === "paid") {
      if (!codeArg) throw new Error("주문번호나 입금자 이름을 적어 주세요.");
      const amount = int(args.amount, "amount");
      const target = orders.find(codeArg);
      if (target && amount !== undefined && amount !== target.amount)
        throw new Error(`들어온 금액(${formatWon(amount)})이 주문 금액(${formatWon(target.amount)})과 다릅니다. 발급하지 않았습니다.`);
      const o = target ? orders.confirm(target.id) : null;
      if (!o) throw new Error("그런 주문이 없거나, 같은 이름의 대기 주문이 여럿이거나, 취소된 주문입니다(다른 쪽에서 발급하는 중일 수도 있습니다). orders 로 주문번호를 확인해 주세요.");
      console.log(`${line(o)}\n발급한 이용권 ${o.passCode}\n손님이 신청한 화면에 코드가 나타납니다.`);
    } else if (cmd === "cancel") {
      const o = orders.drop(codeArg);
      if (!o) throw new Error("입금을 기다리는 그런 주문이 없습니다.");
      console.log(`${line(o)}\n취소했습니다.`);
    }
  }
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
