import { useState } from "react";
import { PASS_PLANS, DEFAULT_PASS_PLAN, normalizePassCode, formatWon } from "../data/passPlans.js";
import { SALES_OPEN } from "../data/business.js";
import { passDay, PASS_STATE_TEXT } from "../saju/passClient.js";
import { goTo } from "../pages/route.js";
import BuyBox from "./BuyBox.jsx";
import "./pass.css";

/**
 * 상담 입력칸 아래의 이용권 칸.
 * - 쓰고 있는 이용권이 있으면 남은 횟수와 기한을 보여 준다.
 * - 무료 질문을 다 썼으면 코드 입력칸과 신청 단추를 보인다. 신청은 신년운세 리포트처럼 화면을 옮기지 않고 이 자리에서 펼친다.
 * @param {object} p
 * @param {object|null} p.pass 서버가 알려 준 이용권 상태({state, left, questions, expiresAt, days})
 * @param {string|null} p.code 이 기기에 둔 코드
 * @param {boolean} p.noLeft 지금 더 물을 수 없는 상태인지
 * @param {(code: string) => Promise<{ok: boolean, state?: string}>} p.onApply 코드 확인(맞으면 저장까지)
 * @param {() => void} p.onForget 이 기기에서 코드를 지운다
 */
const PassBox = ({ pass, code, noLeft, onApply, onForget }) => {
  const [open, setOpen] = useState(false);
  const [buying, setBuying] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const plan = PASS_PLANS[DEFAULT_PASS_PLAN];
  const active = pass?.state === "ok";
  const ended = pass && !active ? PASS_STATE_TEXT[pass.state] : "";

  const submit = async (e) => {
    e.preventDefault();
    const typed = normalizePassCode(value);
    if (!typed) return setMessage("코드 모양이 맞지 않습니다. SAJU-XXXXX-XXXXX 꼴인지 확인해 주세요.");
    setBusy(true);
    setMessage("");
    try {
      const out = await onApply(typed);
      if (out.ok) {
        setValue("");
        setOpen(false);
      } else setMessage(PASS_STATE_TEXT[out.state] ?? "코드를 확인하지 못했습니다. 잠시 뒤에 다시 해 주세요.");
    } finally {
      setBusy(false);
    }
  };

  const showForm = open || noLeft || !!ended;
  const box = active ? (
    <div className="pz-box is-active" role="group" aria-label="이용권">
      <p className="pz-line">
        <b>이용권 사용 중</b>
        <span>
          질문 {pass.left}개 남음
          {pass.expiresAt ? ` · ${passDay(pass.expiresAt)}까지` : ` · 처음 쓴 날부터 ${pass.days}일`}
        </span>
        {code && <span>{code}</span>}
      </p>
      <button type="button" className="pz-link" onClick={onForget}>
        이 기기에서 코드 지우기
      </button>
    </div>
  ) : (
    <div className={`pz-box${noLeft ? " is-wall" : ""}`} role="group" aria-label="이용권">
      {noLeft && (
        <div className="pz-wall">
          <b>무료 질문을 다 썼습니다</b>
          <p>
            {SALES_OPEN
              ? `${plan.name}(${formatWon(plan.price)})을 사면 질문 ${plan.questions}개를 ${plan.days}일 동안 더 물어볼 수 있습니다.`
              : "내일 다시 물어볼 수 있습니다. 이용권은 판매를 준비하고 있습니다."}
          </p>
          {SALES_OPEN && (
            <p className="pz-fine">
              부가세 포함.{" "}
              <a href="/pass" onClick={goTo("/pass")}>
                이용권 안내
              </a>
              {" · "}
              <a href="/refund" onClick={goTo("/refund")}>
                환불 규정
              </a>
            </p>
          )}
        </div>
      )}
      {ended && (
        <p className="pz-ended" role="status">
          {ended}{" "}
          <button type="button" className="pz-link" onClick={onForget}>
            코드 지우기
          </button>
        </p>
      )}
      {showForm ? (
        <form className="pz-form" onSubmit={submit}>
          <label htmlFor="pz-code">이용권 코드</label>
          <div className="pz-row">
            <input
              id="pz-code"
              className="pz-input"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="SAJU-XXXXX-XXXXX"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={24}
              aria-invalid={message ? true : undefined}
              aria-describedby={message ? "pz-code-error" : undefined}
            />
            <button type="submit" className="pz-apply" disabled={busy || !value.trim()}>
              {busy ? "확인 중" : "사용하기"}
            </button>
          </div>
          {message && (
            <p className="pz-error" id="pz-code-error" role="alert">
              {message}
            </p>
          )}
        </form>
      ) : (
        <button type="button" className="pz-link" onClick={() => setOpen(true)}>
          이용권 코드가 있으신가요?
        </button>
      )}
      {SALES_OPEN && !buying && (noLeft || ended) && (
        <button type="button" className="cz-cta" onClick={() => setBuying(true)}>
          신청하기 · {formatWon(plan.price)}
        </button>
      )}
    </div>
  );

  // 신청 칸은 코드가 발급되어 위 칸이 "사용 중"으로 바뀐 뒤에도 닫을 때까지 같은 자리에 둔다(발급된 코드를 적어 두게)
  return (
    <>
      {box}
      {buying && (
        <BuyBox
          onClose={() => setBuying(false)}
          closeLabel="이어서 물어보기"
          manual={
            <p className="pz-note">
              지금은 이 화면에서 신청을 받지 않습니다.{" "}
              <a href="/pass" onClick={goTo("/pass")}>
                이용권 안내
              </a>
              에서 구매 방법을 확인해 주세요.
            </p>
          }
        />
      )}
    </>
  );
};

export default PassBox;
