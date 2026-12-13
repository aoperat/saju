// 이용권 신청(주문)을 서버와 주고받는다. 진행 중인 주문은 이 기기(localStorage)에 상품마다 따로 적어 둔다.
import { loadSource } from "./trackClient.js";
import { DEFAULT_PASS_PLAN } from "../data/passPlans.js";

// 상담 이용권은 예전 이름 그대로 둔다(이미 신청해 둔 손님의 주문이 이어지게)
const keyOf = (plan = DEFAULT_PASS_PLAN) => (plan === DEFAULT_PASS_PLAN ? "saju_order_v1" : `saju_order_${plan}_v1`);
const BASE = "/api/pass/order";

/** 이 기기에서 진행 중인 그 상품의 주문({id, key, seen}). 없으면 null. seen 은 발급된 코드를 이 기기에 이미 한 번 넣어 봤다는 표시다. */
export function loadOrder(plan) {
  try {
    const o = JSON.parse(localStorage.getItem(keyOf(plan)) ?? "null");
    return o && typeof o.id === "string" && typeof o.key === "string" ? { id: o.id, key: o.key, seen: o.seen === true } : null;
  } catch {
    return null;
  }
}

export function saveOrder(order, plan) {
  try {
    if (order) localStorage.setItem(keyOf(plan), JSON.stringify({ id: order.id, key: order.key, seen: order.seen === true }));
    else localStorage.removeItem(keyOf(plan));
  } catch {
    // 저장소를 쓸 수 없으면 이 화면을 닫기 전까지만 이어진다
  }
}

const call = async (url, body) => {
  const res = await fetch(url, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
  const json = await res.json().catch(() => null);
  return { status: res.status, order: json?.ok ? json.order ?? null : null, open: json?.open === true, error: json?.error ?? null };
};

/** 이 기기에 넣어 둔 이용권 코드를 지금도 쓸 수 있는지(다 썼거나 기한이 지났으면 false). 확인하지 못하면 쓸 수 있다고 본다. */
export const passUsable = async (code) => {
  try {
    const json = await (await fetch("/api/consult", { headers: { "X-Saju-Pass": code } })).json();
    const state = json?.quota?.pass?.state;
    return !state || state === "ok" || state === "locked";
  } catch {
    return true;
  }
};

/** 이 서버가 화면에서 신청을 받는지 */
export const ordersOpen = async () => (await call(BASE)).open;
/** 주문 만들기. 성공하면 order 에 key 가 들어 있다. */
export const createOrder = (depositor, plan = DEFAULT_PASS_PLAN) => call(BASE, { depositor, plan, src: loadSource() });
/** 주문 상태. 발급됐으면 order.code 가 있다. 주문번호와 key 는 주소가 아니라 본문으로 보낸다. */
export const fetchOrder = ({ id, key }) => call(`${BASE}/status`, { id, key });
export const cancelOrder = ({ id, key }) => call(`${BASE}/cancel`, { id, key });

/** "12월 15일 15:30" 꼴(한국 시각) */
export function orderDeadline(iso) {
  const t = Date.parse(iso ?? "");
  if (!Number.isFinite(t)) return "";
  const d = new Date(t + 9 * 3600 * 1000);
  const two = (n) => String(n).padStart(2, "0");
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
}
