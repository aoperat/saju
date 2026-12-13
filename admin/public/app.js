// 이용권 관리 화면. 밖에서 온 글(손님 이름, 은행 알림 글, 메모)은 모두 textContent 로만 넣는다.
"use strict";

const $ = (id) => document.getElementById(id);
const REFRESH_MS = 10_000;

/** 요소 만들기: h("div", {class: "x", onclick: fn}, "글", 자식...) */
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of kids.flat()) if (c !== undefined && c !== null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

const won = (n) => `${Number(n).toLocaleString("ko-KR")}원`;
const fmt = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const when = (iso) => (iso ? fmt.format(new Date(iso)) : "-");
function ago(iso) {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return "방금";
  if (m < 60) return `${m}분 전`;
  if (m < 60 * 24) return `${Math.floor(m / 60)}시간 전`;
  return `${Math.floor(m / 1440)}일 전`;
}

class LoginNeeded extends Error {}

async function api(path, body) {
  const init = body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
  const r = await fetch(path, { ...init, credentials: "same-origin", cache: "no-store" });
  let data;
  try {
    data = await r.json();
  } catch {
    data = { ok: false, error: { message: `서버 응답을 읽지 못했습니다(${r.status}).` } };
  }
  if (r.status === 401 && path !== "/api/login") {
    showLogin();
    throw new LoginNeeded();
  }
  if (!data.ok) throw new Error(data.error?.message ?? "처리하지 못했습니다.");
  return data;
}

let last = null;
let timer = null;

// 메뉴(탭). 고른 탭은 주소의 # 에 남겨 새로 고침해도 그대로 둔다.
const TABS = ["pay", "passes", "track", "issue"];
function showTab(name, { focus = false } = {}) {
  const tab = TABS.includes(name) ? name : "pay";
  for (const t of TABS) {
    const on = t === tab;
    const btn = $(`tab-${t}`);
    btn.setAttribute("aria-selected", String(on));
    btn.tabIndex = on ? 0 : -1;
    $(`panel-${t}`).hidden = !on;
  }
  if (focus) $(`tab-${tab}`).focus();
  if (location.hash.slice(1) !== tab) history.replaceState(null, "", tab === "pay" ? location.pathname : `#${tab}`);
}
for (const t of TABS) $(`tab-${t}`).addEventListener("click", () => showTab(t));
// 왼쪽·오른쪽 화살표로 탭 옮기기
$("tabs").addEventListener("keydown", (ev) => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[ev.key];
  if (!step) return;
  const now = TABS.findIndex((t) => $(`tab-${t}`).getAttribute("aria-selected") === "true");
  showTab(TABS[(now + step + TABS.length) % TABS.length], { focus: true });
  ev.preventDefault();
});
window.addEventListener("hashchange", () => showTab(location.hash.slice(1)));
showTab(location.hash.slice(1));

function showLogin(message = "") {
  clearInterval(timer);
  timer = null;
  $("board").hidden = true;
  $("tabs").hidden = true;
  $("logout").hidden = true;
  $("refresh").hidden = true;
  $("login").hidden = false;
  $("login-error").textContent = message;
  $("password").focus();
}

function showBoard() {
  $("login").hidden = true;
  $("board").hidden = false;
  $("tabs").hidden = false;
  $("logout").hidden = false;
  $("refresh").hidden = false;
}

function setError(message) {
  $("board-error").textContent = message || "";
}

/** 버튼을 누르면 요청을 보내고, 끝나면 목록을 새로 읽는다 */
function action(label, path, body, { ask, cls = "", done } = {}) {
  const btn = h("button", { type: "button", class: cls }, label);
  btn.addEventListener("click", async () => {
    if (ask && !window.confirm(typeof ask === "function" ? ask() : ask)) return;
    btn.disabled = true;
    try {
      const out = await api(path, typeof body === "function" ? body() : body);
      setError("");
      done?.(out);
    } catch (e) {
      if (!(e instanceof LoginNeeded)) setError(e.message);
    } finally {
      btn.disabled = false;
      load();
    }
  });
  return btn;
}

const PAID_BY = { deposit: "입금 알림", admin: "관리 페이지", manual: "운영자 명령" };
const PASS_STATE = { ok: "사용 가능", used_up: "다 씀", expired: "기간 지남", revoked: "중지됨" };
// 리포트 이용권은 한 번 만들면 used_up 이 되지만, 그 뒤로도 다시 열어 볼 수 있다
const REPORT_STATE = { ok: "안 만듦", used_up: "만듦", expired: "기간 지남", revoked: "중지됨" };

// 상품(서버가 /api/state 로 알려 준다)
let plans = {};
const planName = (key) => plans[key]?.name ?? key ?? "-";
const isReport = (key) => plans[key]?.kind === "report";
const product = (key) => h("span", { class: "product" }, planName(key));

function orderCard(o, { issueLabel }) {
  const ask = `${planName(o.plan)} · ${o.depositor} · ${won(o.amount)}\n\n통장에서 이 이름과 금액의 입금을 확인했나요?\n확인하면 이용권을 발급하고 손님 화면에 코드가 뜹니다.`;
  return h(
    "article",
    { class: "card" },
    h("div", { class: "card-head" }, h("strong", { class: "label" }, o.depositor), product(o.plan), h("span", { class: "amount" }, won(o.amount))),
    h("p", { class: "meta" }, `주문 ${o.id} · 신청 ${when(o.createdAt)} (${ago(o.createdAt)}) · 기한 ${when(o.expiresAt)}`),
    h(
      "div",
      { class: "actions" },
      action(issueLabel, "/api/orders/confirm", { id: o.id }, { ask, cls: "primary" }),
      action("취소", "/api/orders/cancel", { id: o.id }, { ask: `${o.depositor} 주문을 취소할까요? 손님 화면에서도 취소로 보입니다.` }),
    ),
  );
}

const MISS_REASON = {
  none: "이름이나 금액이 기다리는 주문과 맞지 않습니다.",
  bad_input: "입금 통지를 읽지 못했습니다.",
  busy: (m) => `주문 ${m.orderId}을(를) 다른 쪽에서 처리하던 중이었습니다. 그 주문이 발급됐는지 먼저 확인하세요.`,
  already_paid: (m) => `주문 ${m.orderId}은(는) 이미 발급됐습니다. 같은 손님이 한 번 더 보낸 돈인지 확인하세요.`,
  notice_no_label: "기다리는 주문의 이름 없이 상품 값이 들어왔습니다. 숫자를 빼고 보낸 손님이거나, 이미 발급한 입금의 알림이 한 번 더 온 것일 수 있습니다.",
  notice_unclear: "주문의 이름이 보이지만 자동으로 읽지 못했습니다. 통장을 확인하고 맞으면 위 주문에서 입금 확인을 누르세요.",
};

function missCard(m) {
  const why = MISS_REASON[m.reason];
  return h(
    "article",
    { class: "card warn" },
    h(
      "div",
      { class: "card-head" },
      h("strong", { class: "label" }, m.name ?? (m.text ? "알림 글" : "-")),
      h("span", { class: "amount" }, typeof m.amount === "number" ? won(m.amount) : m.amount ?? ""),
    ),
    m.text ? h("p", { class: "notice" }, m.text) : null,
    h("p", { class: "meta" }, `${when(m.at)} (${ago(m.at)}) · ${typeof why === "function" ? why(m) : why ?? m.reason}`),
    h("div", { class: "actions" }, action("처리함", "/api/unmatched/settle", { id: m.id }, { ask: "이 기록을 처리한 것으로 표시하고 목록에서 뺄까요?" })),
  );
}

const DELETE_ASK = "시험으로 만든 자료를 치울 때 씁니다. 이용권·리포트·주문이 함께 목록과 매출에서 빠지고, 손님은 이 코드를 쓰지 못합니다.\n환불한 손님 것이면 삭제하지 말고 중지만 하세요.";

function canceledCard(o) {
  return h(
    "article",
    { class: "card" },
    h("div", { class: "card-head" }, h("strong", { class: "label" }, o.depositor), product(o.plan), h("span", { class: "amount" }, won(o.amount))),
    h("p", { class: "meta" }, `주문 ${o.id} · 신청 ${when(o.createdAt)}`),
    h("div", { class: "actions" }, action("삭제", "/api/orders/delete", { id: o.id }, { ask: `${o.depositor} · 주문 ${o.id}\n\n취소한 이 주문을 삭제할까요? 유입 표의 신청 수에서도 빠집니다.`, cls: "danger" })),
  );
}

function paidCard(o) {
  return h(
    "article",
    { class: "card done" },
    h("div", { class: "card-head" }, h("strong", { class: "label" }, o.depositor), product(o.plan), h("span", { class: "amount" }, won(o.amount))),
    h("p", { class: "code" }, o.passCode ?? "-"),
    h("p", { class: "meta" }, `주문 ${o.id} · ${PAID_BY[o.paidBy] ?? o.paidBy ?? ""} · ${when(o.paidAt)}`),
    h("div", { class: "actions" }, action("삭제", "/api/orders/delete", { id: o.id }, { ask: `${o.depositor} · ${won(o.amount)} · ${o.passCode ?? ""}\n\n삭제할까요? ${DELETE_ASK}`, cls: "danger" })),
  );
}

// 이용권마다 적어 둔 "늘릴 날 수"(10초마다 다시 그려도 지워지지 않게)
const typedDays = new Map();

function passCard(p) {
  const report = isReport(p.plan);
  const left = p.questions - p.used;
  const term = report
    ? p.expiresAt
      ? `${when(p.expiresAt)}까지 다시 열기`
      : `${when(p.unusedUntil)}까지 만들 수 있음`
    : p.expiresAt
      ? `${when(p.expiresAt)}까지`
      : `아직 안 씀 · ${when(p.unusedUntil)}까지 시작 가능`;
  const use = report ? (p.reportFor ? `리포트 만듦${p.reportYear ? `(${p.reportYear}년)` : ""}` : "리포트 안 만듦") : `남은 질문 ${left}/${p.questions}`;
  const days = h("input", { type: "number", min: 1, max: 365, value: typedDays.get(p.code) ?? 1, class: "days", "aria-label": "늘릴 날 수" });
  days.addEventListener("input", () => typedDays.set(p.code, days.value));
  const remove = action("삭제", "/api/passes/delete", { code: p.code }, { ask: `${p.code}${p.note ? ` · ${p.note}` : ""} · ${won(p.price)}\n\n삭제할까요? ${DELETE_ASK}`, cls: "danger" });
  const actions =
    p.state === "revoked"
      ? h("div", { class: "actions" }, remove)
      : h(
          "div",
          { class: "actions" },
          days,
          action("일 연장", "/api/passes/extend", () => ({ code: p.code, days: Number(days.value) }), {
            ask: () => `${p.code}\n\n기한을 ${Number(days.value)}일 늘릴까요?`,
            done: () => typedDays.delete(p.code),
          }),
          action("중지", "/api/passes/revoke", { code: p.code }, { ask: `${p.code}\n\n이 이용권을 중지할까요? ${report ? "손님은 리포트를 만들거나 다시 열지 못합니다" : "손님은 더 질문하지 못합니다"}(환불할 때 씁니다).`, cls: "danger" }),
          remove,
        );
  return h(
    "article",
    { class: `card pass is-${p.state}` },
    h("div", { class: "card-head" }, h("strong", { class: "code" }, p.code), product(p.plan), h("span", { class: "badge" }, (report ? REPORT_STATE : PASS_STATE)[p.state] ?? p.state)),
    h("p", { class: "meta" }, `${use} · ${term} · ${won(p.price)} · 발급 ${when(p.issuedAt)}`),
    p.note ? h("p", { class: "note" }, p.note) : null,
    actions,
  );
}

function fill(id, items, make, empty) {
  const box = $(id);
  box.replaceChildren(...(items.length ? items.map(make) : [h("p", { class: "empty" }, empty)]));
}

function renderPasses() {
  if (!last) return;
  const q = $("pass-search").value.trim().toLowerCase();
  const list = q ? last.passes.filter((p) => `${p.code} ${p.note ?? ""} ${planName(p.plan)}`.toLowerCase().includes(q)) : last.passes.slice(0, 50);
  fill("passes", list, passCard, q ? "찾는 이용권이 없습니다." : "아직 발급한 이용권이 없습니다.");
  $("pass-count").textContent = `${last.passCount}개${!q && last.passCount > 50 ? " · 최근 50개" : ""}`;
}

const TRACK_COLS = [["visit", "방문"], ["chart", "명식"], ["reading", "풀이"], ["consult", "상담"], ["buy", "안내"], ["order", "신청"], ["paid", "입금"]];
/** 유입 표. 유입 기록을 붙이지 않은 서버면(track 이 null) 표 대신 안내를 보인다. */
function renderTrack(track) {
  $("track-section").hidden = !track;
  $("track-off").hidden = !!track;
  if (!track) return;
  $("track-days").textContent = `최근 ${track.days}일`;
  const head = h("tr", {}, h("th", {}, "source / medium / campaign / content"), TRACK_COLS.map(([, title]) => h("th", {}, title)), h("th", {}, "매출"));
  const rows = track.rows.map((r) => h("tr", {}, h("td", {}, r.label), TRACK_COLS.map(([k]) => h("td", {}, String(r[k]))), h("td", {}, won(r.revenue))));
  $("track").replaceChildren(h("thead", {}, head), h("tbody", {}, rows.length ? rows : h("tr", {}, h("td", { colspan: TRACK_COLS.length + 2 }, "아직 기록이 없습니다."))));
}

/** lists 가 false 면 요약·제목만 고친다(입력칸을 쓰는 동안에도 새 주문 수는 보이게) */
/** 판매 장수: "3장 · 상담 이용권 2 · 신년운세 리포트 1" */
const soldLine = (total, byPlan = {}) => [`${total}장`, ...Object.entries(byPlan).map(([k, n]) => `${planName(k)} ${n}`)].join(" · ");

/** 직접 발급 칸: 상품을 고르면 그 상품의 기본값을 채운다. 리포트는 질문 수가 1로 정해져 있다. */
function fillIssue(key) {
  const p = plans[key];
  if (!p) return;
  $("issue-questions").value = p.questions;
  $("issue-questions").disabled = p.kind === "report";
  $("issue-days").value = p.days;
  $("issue-price").value = p.price;
}

function render(s, lists = true) {
  plans = s.plans ?? {};
  const stat = (title, value, sub) => h("div", { class: "stat" }, h("span", { class: "stat-title" }, title), h("strong", {}, value), sub ? h("span", { class: "stat-sub" }, sub) : null);
  const tiles = [
    stat("입금 대기", `${s.waiting.length}건`),
    stat("확인 필요", `${s.unmatched.length}건`),
    stat("오늘 판매", won(s.sales.today.sum), soldLine(s.sales.today.count, s.salesByPlan?.today)),
    stat("이번 달 판매", won(s.sales.month.sum), soldLine(s.sales.month.count, s.salesByPlan?.month)),
  ];
  if (s.broken.length) tiles.push(stat("읽지 못한 이용권 파일", `${s.broken.length}개`, s.broken.slice(0, 3).join(", ")));
  $("stats").replaceChildren(...tiles);
  const todo = s.waiting.length + s.unmatched.length;
  document.title = `${todo ? `(${todo}) ` : ""}이용권 관리`;
  // 다른 탭을 보고 있어도 처리할 입금이 있으면 보이게
  $("tab-pay-count").textContent = todo ? String(todo) : "";
  $("updated").textContent = `${when(s.now)} 기준${lists ? "" : " · 입력 중이라 목록은 멈춤"}`;
  if (!lists) return;
  last = s;
  $("waiting-count").textContent = s.waiting.length ? `${s.waiting.length}건` : "";
  $("unmatched-count").textContent = s.unmatched.length ? `${s.unmatched.length}건` : "";
  $("expired-count").textContent = s.expired.length ? `${s.expired.length}건` : "";
  fill("waiting", s.waiting, (o) => orderCard(o, { issueLabel: "입금 확인·발급" }), "입금을 기다리는 주문이 없습니다.");
  fill("unmatched", s.unmatched, missCard, "확인할 입금이 없습니다.");
  fill("expired", s.expired, (o) => orderCard(o, { issueLabel: "늦은 입금 발급" }), "기한이 지난 주문이 없습니다.");
  fill("paid", s.paid.slice(0, 10), paidCard, "아직 발급한 주문이 없습니다.");
  $("canceled-count").textContent = s.canceled.length ? `${s.canceled.length}건` : "";
  fill("canceled", s.canceled, canceledCard, "취소한 주문이 없습니다.");
  renderPasses();
  renderTrack(s.track);
  const form = $("issue-form");
  if (!form.dataset.filled) {
    $("issue-plan").replaceChildren(...Object.values(plans).map((p) => h("option", { value: p.key, selected: p.key === s.plan.key }, `${p.name} (${won(p.price)})`)));
    fillIssue(s.plan.key);
    form.dataset.filled = "1";
  }
}

let loading = false;
let again = false;
/** 입력칸을 쓰고 있으면 저절로 새로 고치지 않는다(입력과 휴대폰 자판이 사라지지 않게) */
const typing = () => {
  const a = document.activeElement;
  return !!a && a.tagName === "INPUT" && $("board").contains(a) && a.id !== "pass-search";
};
async function load(lists = true) {
  if (loading) {
    again = true; // 끝나면 한 번 더(방금 누른 일의 결과를 놓치지 않게)
    return;
  }
  loading = true;
  again = false;
  try {
    const s = await api("/api/state");
    showBoard();
    render(s, lists);
    if (!timer) timer = setInterval(() => document.visibilityState === "visible" && load(!typing()), REFRESH_MS);
  } catch (e) {
    if (!(e instanceof LoginNeeded)) setError(`불러오지 못했습니다: ${e.message}`);
  } finally {
    loading = false;
    if (again) load();
  }
}

$("login-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const btn = ev.submitter;
  if (btn) btn.disabled = true;
  try {
    await api("/api/login", { password: $("password").value });
    $("password").value = "";
    $("login-error").textContent = "";
    await load();
  } catch (e) {
    $("login-error").textContent = e.message;
  } finally {
    if (btn) btn.disabled = false;
  }
});

$("logout").addEventListener("click", async () => {
  try {
    await api("/api/logout", {});
  } catch {
    // 나가기 요청이 실패해도 화면은 로그인으로 돌린다(쿠키는 12시간 뒤 끝난다)
  } finally {
    showLogin();
  }
});
$("refresh").addEventListener("click", () => load());
$("pass-search").addEventListener("input", renderPasses);
$("issue-plan").addEventListener("change", (ev) => fillIssue(ev.target.value));
document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && $("board").hidden === false && load());

$("issue-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const btn = ev.submitter;
  const body = {
    plan: $("issue-plan").value,
    questions: Number($("issue-questions").value),
    days: Number($("issue-days").value),
    price: Number($("issue-price").value),
    note: $("issue-note").value,
  };
  const what = isReport(body.plan) ? `리포트 하나 · 만든 날부터 ${body.days}일 또는 그 해 끝(늦은 날)까지 다시 열기` : `질문 ${body.questions}개 · ${body.days}일`;
  if (!window.confirm(`${planName(body.plan)} · ${what} · ${won(body.price)} 이용권을 발급할까요?`)) return;
  if (btn) btn.disabled = true;
  try {
    const { pass } = await api("/api/passes/issue", body);
    setError("");
    $("issue-note").value = "";
    const copy = h("button", { type: "button" }, "코드 복사");
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(pass.code);
        copy.textContent = "복사했습니다";
      } catch {
        copy.textContent = "직접 골라 복사해 주세요";
      }
    });
    $("issued").replaceChildren(h("div", { class: "card done" }, h("p", { class: "meta" }, "새로 발급한 코드"), h("p", { class: "code big" }, pass.code), copy));
  } catch (e) {
    if (!(e instanceof LoginNeeded)) setError(e.message);
  } finally {
    if (btn) btn.disabled = false;
    load();
  }
});

load();
