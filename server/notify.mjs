// 운영자 PC 에 Windows 알림(토스트)을 띄운다. 새 이용권 신청, 자동 발급, 사람이 봐야 하는 입금이 생겼을 때.
// 새 신청과 사람이 봐야 하는 입금은 놓치지 않게 알람(소리 반복, 닫을 때까지 화면에 남음)으로 띄운다.
// 자동 발급은 할 일이 없으니 소리 한 번만 내는 보통 알림이다.
// .env.local 에 PC_NOTIFY=1 이 있고 Windows 일 때만 켜진다. 알림을 누르면 관리 페이지가 열린다.
import { spawn } from "node:child_process";
import { PASS_PLANS, formatWon } from "../src/data/passPlans.js";

export const ADMIN_URL = "http://localhost:8788/";
// 신청이 한꺼번에 몰려도 알림 창이 쏟아지지 않게: 종류마다 10분에 최대 10개.
// 신청 알림이 아무리 많아도 입금 알림은 따로 세어 막히지 않는다(입금 쪽 사건은 통지 키가 있어야 생긴다).
export const NOTIFY_MAX = 10;
export const NOTIFY_WINDOW_MS = 10 * 60 * 1000;
export const TOAST_TIMEOUT_MS = 15_000;

const NEEDS_LOOK = { kind: "deposit", alarm: true, title: "확인이 필요한 입금", body: "자동으로 맞추지 못한 입금이 있습니다. 관리 페이지에서 확인해 주세요." };
// orderApi 가 내는 사건 이름 → 알림. 여기에 없는 사건(잘못된 키, 빈 글, 같은 통지 다시 받음, 입금이 아닌 알림)은 알리지 않는다.
const DEPOSIT_EVENTS = {
  "notice matched": { kind: "deposit", title: "입금 확인 · 이용권 자동 발급", body: "손님 화면에 코드가 나타났습니다." },
  "deposit matched": { kind: "deposit", title: "입금 확인 · 이용권 자동 발급", body: "손님 화면에 코드가 나타났습니다." },
  // 이름은 읽었지만 맞는 주문이 없음(금액이 다름·기한 지남·이미 발급) / 읽지 못한 글 / 잘못된 값
  "notice none": NEEDS_LOOK,
  "deposit none": NEEDS_LOOK,
  "notice unread": NEEDS_LOOK,
  "deposit bad_input": NEEDS_LOOK,
  // 그 주문을 다른 쪽이 다루는 중이라 처리하지 못했다. 단축어는 다시 보내지 않으니 사람이 본다.
  "notice busy": { kind: "deposit", alarm: true, title: "입금 처리가 밀렸습니다", body: "잠시 뒤 관리 페이지에서 입금 대기 주문을 확인해 주세요." },
  "deposit busy": { kind: "deposit", alarm: true, title: "입금 처리가 밀렸습니다", body: "잠시 뒤 관리 페이지에서 입금 대기 주문을 확인해 주세요." },
};
export const NOTIFIED_EVENTS = ["order new", ...Object.keys(DEPOSIT_EVENTS)];

/**
 * 서버 기록용 사건 이름과 응답으로 알림 글을 만든다. 알릴 일이 아니면 null.
 * @param {string} event 예: "order new", "notice matched", "notice unread"
 * @param {object} [body] 손님에게 보낸 응답(신청이면 order 가 들어 있다)
 * @returns {{kind: "order"|"deposit", alarm?: boolean, title: string, body: string} | null}
 */
export function passNotice(event, body) {
  if (event === "order new") {
    const o = body?.order;
    const who = typeof o?.depositor === "string" ? o.depositor : "";
    const won = Number.isFinite(o?.amount) ? formatWon(o.amount) : "";
    const product = typeof o?.plan === "string" && Object.hasOwn(PASS_PLANS, o.plan) ? PASS_PLANS[o.plan].name : "";
    return {
      kind: "order",
      alarm: true,
      title: "새 이용권 신청",
      body: [product, who && `보내는 사람 ${who}`, won].filter(Boolean).join(" · ") + "\n입금이 들어오면 관리 페이지에서 확인해 주세요.",
    };
  }
  return Object.hasOwn(DEPOSIT_EVENTS, event) ? { ...DEPOSIT_EVENTS[event] } : null;
}

// PowerShell 5.1 의 WinRT 로 토스트를 띄운다. 글은 환경 변수로 넘겨 명령문에 섞이지 않게 한다.
// 알람(SAJU_TOAST_ALARM=1): scenario="alarm" 이라 닫거나 누를 때까지 화면에 남고 알람 소리가 되풀이된다(단추가 있어야 한다).
const TOAST_SCRIPT = `
$ErrorActionPreference = 'Stop'
[void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
[void][Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom, ContentType = WindowsRuntime]
$x = New-Object Windows.Data.Xml.Dom.XmlDocument
if ($env:SAJU_TOAST_ALARM -eq '1') {
  $x.LoadXml('<toast activationType="protocol" scenario="alarm"><visual><binding template="ToastGeneric"><text/><text/></binding></visual><audio src="ms-winsoundevent:Notification.Looping.Alarm2" loop="true"/><actions><action activationType="protocol" content="" arguments=""/><action activationType="system" content="" arguments="dismiss"/></actions></toast>')
  $a = $x.GetElementsByTagName('action')
  $a.Item(0).SetAttribute('content', $env:SAJU_TOAST_OPEN)
  $a.Item(0).SetAttribute('arguments', $env:SAJU_TOAST_URL)
  $a.Item(1).SetAttribute('content', $env:SAJU_TOAST_CLOSE)
} else {
  $x.LoadXml('<toast activationType="protocol"><visual><binding template="ToastGeneric"><text/><text/></binding></visual><audio src="ms-winsoundevent:Notification.Reminder"/></toast>')
}
$x.DocumentElement.SetAttribute('launch', $env:SAJU_TOAST_URL)
$t = $x.GetElementsByTagName('text')
[void]$t.Item(0).AppendChild($x.CreateTextNode($env:SAJU_TOAST_TITLE))
[void]$t.Item(1).AppendChild($x.CreateTextNode($env:SAJU_TOAST_BODY))
$n = [Windows.UI.Notifications.ToastNotification]::new($x)
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe').Show($n)
`;
const ENCODED = Buffer.from(TOAST_SCRIPT, "utf16le").toString("base64");
// PowerShell 이 도는 데 필요한 것만 넘긴다(API 키 같은 서버 설정은 넘기지 않는다)
const PASS_ENV = ["SystemRoot", "windir", "SystemDrive", "PATH", "Path", "PATHEXT", "TEMP", "TMP", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "ComSpec", "USERNAME", "USERDOMAIN", "HOMEDRIVE", "HOMEPATH"];

/** 토스트를 띄울 환경 변수(테스트용으로 내보낸다) */
export function toastEnv({ title, body, url = ADMIN_URL, alarm = false }, base = process.env) {
  const env = {};
  for (const k of PASS_ENV) if (typeof base[k] === "string") env[k] = base[k];
  return {
    ...env,
    SAJU_TOAST_TITLE: String(title).slice(0, 120),
    SAJU_TOAST_BODY: String(body).slice(0, 300),
    SAJU_TOAST_URL: url,
    SAJU_TOAST_ALARM: alarm ? "1" : "0",
    // 단추 글(명령문에 섞지 않으려고 글과 같은 길로 넘긴다)
    SAJU_TOAST_OPEN: "관리 페이지 열기",
    SAJU_TOAST_CLOSE: "닫기",
  };
}

/** 토스트 하나를 띄운다. 실패해도 서버는 멈추지 않는다(콜백으로 알려만 준다). 멈춘 PowerShell 은 정해진 시간 뒤 끈다. */
export function showToast(msg, onError = () => {}, { run = spawn, timeoutMs = TOAST_TIMEOUT_MS } = {}) {
  const child = run("powershell.exe", ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", ENCODED], {
    windowsHide: true,
    stdio: ["ignore", "ignore", "pipe"],
    env: toastEnv(msg),
  });
  let err = "";
  const timer = setTimeout(() => {
    onError("시간 초과");
    child.kill();
  }, timeoutMs);
  timer.unref?.();
  child.stderr?.on("data", (d) => {
    err += d;
    if (err.length > 2000) err = err.slice(-2000);
  });
  child.on("error", (e) => {
    clearTimeout(timer);
    onError(e.message);
  });
  child.on("exit", (code, signal) => {
    clearTimeout(timer);
    if (code !== 0 && !signal) onError(err.trim().split("\n").pop() || `exit ${code}`);
  });
  child.unref?.();
}

/**
 * 알림을 보내는 함수를 만든다. 꺼져 있으면 아무 일도 하지 않는다.
 * @returns {(msg: {kind?: string, title: string, body: string} | null) => boolean} 실제로 띄웠으면 true
 */
export function createPcNotifier({ enabled, platform = process.platform, show = showToast, now = Date.now, log = () => {} } = {}) {
  if (!enabled || platform !== "win32") return () => false;
  const buckets = new Map(); // 종류 → { sent: number[], warned: boolean }
  return (msg) => {
    if (!msg) return false;
    const kind = msg.kind || "other";
    const b = buckets.get(kind) ?? { sent: [], warned: false };
    buckets.set(kind, b);
    const t = now();
    b.sent = b.sent.filter((x) => t - x < NOTIFY_WINDOW_MS);
    if (b.sent.length >= NOTIFY_MAX) {
      if (!b.warned) log(`pc 알림(${kind})이 너무 많아 잠시 멈춥니다`);
      b.warned = true;
      return false;
    }
    b.warned = false;
    b.sent.push(t);
    try {
      show(msg, (e) => log(`pc 알림 실패: ${e}`));
    } catch (e) {
      log(`pc 알림 실패: ${e.message}`);
      return false;
    }
    return true;
  };
}
