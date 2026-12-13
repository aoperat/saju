import { useEffect, useRef } from "react";
import { BUSINESS, SALES_OPEN, INFO_PAGES } from "../data/business.js";
import { PASS_PLANS, DEFAULT_PASS_PLAN, REPORT_PASS_PLAN, PASS_UNUSED_VALID_DAYS, formatWon, passSale } from "../data/passPlans.js";
import { closeInfo, goTo, useInfoPath } from "./route.js";
import BuyBox from "../components/BuyBox.jsx";
import "../components/pass.css";

// 이용권 안내·환불 규정·이용약관·개인정보처리방침. 값은 src/data/business.js 와 passPlans.js 에서 온다.
// 본문은 이 서비스가 실제로 하는 일에 맞춰 쓴 것이다. 처리 방식을 바꾸면 여기도 같이 고친다.

const plan = PASS_PLANS[DEFAULT_PASS_PLAN];
const reportPlan = PASS_PLANS[REPORT_PASS_PLAN];
const sale = passSale(plan.regularPrice);
// "12월 20일"
const saleDay = sale?.until ? `${Number(sale.until.slice(5, 7))}월 ${Number(sale.until.slice(8, 10))}일` : null;
const perQuestion = Math.floor(plan.price / plan.questions);
const or = (v, fallback = "준비 중") => v || fallback;
const [Y, M, D] = BUSINESS.effectiveDate.split("-").map(Number);
const effective = `${Y}년 ${M}월 ${D}일`;

const Seller = () => (
  <dl className="pz-dl">
    <dt>상호</dt>
    <dd>{or(BUSINESS.company)}</dd>
    <dt>대표자</dt>
    <dd>{or(BUSINESS.owner)}</dd>
    <dt>사업자등록번호</dt>
    <dd>{or(BUSINESS.regNo)}</dd>
    <dt>통신판매업 신고</dt>
    <dd>{or(BUSINESS.mailOrderNo)}</dd>
    <dt>주소</dt>
    <dd>{or(BUSINESS.address)}</dd>
    <dt>연락처</dt>
    <dd>{[BUSINESS.phone, BUSINESS.email].filter(Boolean).join(" · ") || "준비 중"}</dd>
  </dl>
);

const OrderContact = () =>
  BUSINESS.orderContact.url ? (
    <a href={BUSINESS.orderContact.url} target="_blank" rel="noreferrer">
      {BUSINESS.orderContact.label}
    </a>
  ) : (
    <b>{or(BUSINESS.orderContact.label)}</b>
  );

// 서버가 화면 신청을 받지 않을 때의 구매 안내(입금한 뒤 연락해서 코드를 받는다)
const ManualSteps = ({ p = plan }) => (
  <ol className="pz-steps">
    <li>
      아래 계좌로 {p.name} 값 {formatWon(p.price)}을 보냅니다.
      <p className="pz-bank">
        {BUSINESS.bank.name} {BUSINESS.bank.account} · 예금주 {BUSINESS.bank.holder}
      </p>
    </li>
    <li>
      <OrderContact /> 으로 입금자 이름과 산 상품을 알려 주세요.
    </li>
    <li>입금을 확인한 뒤 코드(SAJU-XXXXX-XXXXX)를 보내 드립니다.</li>
    <li>
      {p.kind === "report"
        ? '풀이 화면 아래 "한 해, 달마다의 흐름"에서 코드를 넣으면 리포트를 펼칩니다.'
        : '풀이 화면 아래 "더 물어보기"에서 코드를 넣으면 바로 쓸 수 있습니다.'}
    </li>
  </ol>
);

const PassPage = () => (
  <>
    <p className="pz-lead">
      풀이를 본 뒤 더 묻고 싶은 것을 주제별로 물어보는 상담 이용권입니다. 회원가입 없이 코드 하나로 씁니다.
    </p>

    <div className="pz-plan">
      <p className="pz-plan-name">{plan.name}</p>
      <p className="pz-plan-price">{formatWon(plan.price)}</p>
      {sale && (
        <p className="pz-plan-sale">
          오픈 특가{saleDay ? ` · ${saleDay}까지` : ""} · 이후 {formatWon(sale.regular)}
        </p>
      )}
      <ul>
        <li>질문 {plan.questions}개</li>
        <li>처음 쓴 날부터 {plan.days}일 동안</li>
        <li>성향·일·돈·흐름·관계·궁합·이사 주제 모두</li>
      </ul>
      <p className="pz-fine">부가세 포함. 질문 하나에 약 {formatWon(perQuestion)}꼴입니다.</p>
    </div>

    <h3>사는 방법</h3>
    {SALES_OPEN ? (
      <BuyBox manual={<ManualSteps />} />
    ) : (
      <p className="pz-note">지금은 판매를 준비하고 있습니다. 준비되는 대로 이곳에 구매 방법을 안내하겠습니다.</p>
    )}

    <h3>쓰는 방법</h3>
    <ul>
      <li>코드를 넣은 기기에서는 다시 넣지 않아도 됩니다. 다른 기기에서는 같은 코드를 한 번 더 넣으면 남은 횟수가 이어집니다.</li>
      <li>답이 정상으로 나온 질문만 횟수에서 뺍니다. 서버 문제로 답을 받지 못한 질문은 세지 않습니다. 답을 만들 수 없는 질문을 지나치게 되풀이해 보내는 경우만 예외입니다.</li>
      <li>이용 기간은 코드를 받은 날이 아니라 첫 답을 받은 날부터 세고, 마지막 날 밤 12시(한국 시각)까지 쓸 수 있습니다. 한 번도 쓰지 않은 코드는 발급일부터 {PASS_UNUSED_VALID_DAYS}일 동안 쓸 수 있습니다.</li>
      <li>코드를 아는 사람은 누구나 쓸 수 있으니 다른 사람에게 알리지 마세요.</li>
      <li>이용권이 없어도 하루에 정해진 횟수만큼은 무료로 물어볼 수 있습니다.</li>
    </ul>

    <h3>신년운세 리포트</h3>
    <p>
      한 해의 총평과 달마다의 흐름을 한 번에 정리한 리포트입니다. 상담 이용권과는 다른 상품이라, 리포트 코드는 상담에 쓸 수 없고
      상담 이용권 코드로는 리포트를 펼칠 수 없습니다.
    </p>
    <div className="pz-plan">
      <p className="pz-plan-name">{reportPlan.name}</p>
      <p className="pz-plan-price">{formatWon(reportPlan.price)}</p>
      <ul>
        <li>그해 총평과 달마다의 흐름(입춘 전에 사면 남은 달부터)</li>
        <li>한 사람의 사주 하나. 코드는 처음 리포트를 만든 사주에 쓰입니다</li>
        <li>만든 날부터 {reportPlan.days}일, 또는 그 해가 끝나는 날(다음 입춘 전날) 중 늦은 날까지 같은 코드로 언제든 다시 열기</li>
      </ul>
      <p className="pz-fine">
        부가세 포함. 리포트를 만들기 전에는 전액 환불하고, 만든 뒤에는 디지털 콘텐츠를 이미 받으신 것이라 환불하지 않습니다. 만들지 않은
        코드는 발급일부터 {PASS_UNUSED_VALID_DAYS}일 동안 쓸 수 있습니다.
      </p>
    </div>
    {SALES_OPEN ? (
      <BuyBox plan={REPORT_PASS_PLAN} manual={<ManualSteps p={reportPlan} />} />
    ) : (
      <p className="pz-note">지금은 판매를 준비하고 있습니다.</p>
    )}

    <h3>알아 두실 것</h3>
    <ul>
      <li>답은 사주 명식과 옛 명리 책의 구절을 바탕으로 AI가 쓴 참고용 글입니다. 의료·법률·투자 같은 중요한 결정의 근거로 삼지 마세요.</li>
      <li>
        환불은 <a href="/refund" onClick={goTo("/refund")}>환불 규정</a>을 따릅니다.
      </li>
    </ul>

    <h3>판매자 정보</h3>
    <Seller />
  </>
);

const RefundPage = () => (
  <>
    <p className="pz-lead">상담 이용권은 쓰지 않은 만큼, 신년운세 리포트는 만들기 전까지 전액 돌려드립니다.</p>

    <h3>1. 한 번도 쓰지 않은 상담 이용권</h3>
    <p>질문을 한 번도 보내지 않았다면 전액 환불합니다. 구매한 날부터 7일이 지났어도 이용권을 쓸 수 있는 기간 안이면 같습니다.</p>

    <h3>2. 쓰기 시작한 상담 이용권</h3>
    <ul>
      <li>이용 기간({plan.days}일) 안에 요청하면 남은 질문 수만큼 환불합니다.</li>
      <li>
        환불 금액 = 결제 금액 × 남은 질문 수 ÷ 전체 질문 수 (원 단위 미만은 버림). 예: {formatWon(plan.price)}짜리 이용권에서 질문
        5개를 썼다면 {formatWon(Math.floor((plan.price * (plan.questions - 5)) / plan.questions))}을 돌려드립니다.
      </li>
      <li>이용 기간이 지난 이용권과 질문을 모두 쓴 이용권은 환불하지 않습니다.</li>
    </ul>

    <h3>3. 서비스 문제로 쓰지 못한 경우</h3>
    <ul>
      <li>서버 문제로 답을 받지 못한 질문은 횟수에서 빼지 않습니다. 답을 만들 수 없는 질문을 지나치게 되풀이해 보내는 경우만 예외입니다.</li>
      <li>서비스 장애로 이용 기간 안에 쓰지 못했다면 그 기간만큼 연장하거나 남은 만큼 환불합니다.</li>
      <li>서비스를 끝내게 되면 남은 질문 수만큼 환불합니다.</li>
    </ul>

    <h3>4. 신년운세 리포트({formatWon(reportPlan.price)})</h3>
    <ul>
      <li>리포트를 만들기 전이면 전액 환불합니다. 코드를 받은 날부터 {PASS_UNUSED_VALID_DAYS}일 안이면 같습니다.</li>
      <li>리포트를 만든 뒤에는 환불하지 않습니다. 디지털 콘텐츠의 제공이 이미 시작되었기 때문이며, 구매하기 전 화면에 이 점을 알립니다.</li>
      <li>서버 문제로 리포트를 받지 못했다면 코드는 쓰이지 않은 채로 남습니다.</li>
      <li>만든 리포트를 서비스 문제로 다시 열 수 없게 되면 다시 열 수 있게 해 드리거나 전액 환불합니다.</li>
    </ul>

    <h3>5. 요청 방법과 처리</h3>
    <ul>
      <li>
        <OrderContact /> 으로 이용권(리포트) 코드와 환불받을 계좌를 알려 주세요.
      </li>
      <li>요청을 받은 날부터 3영업일 안에 입금하고, 그 이용권은 더 쓸 수 없게 됩니다.</li>
      <li>입금하신 계좌와 예금주가 다른 계좌로 환불을 원하면 본인 확인을 요청드릴 수 있습니다.</li>
    </ul>

    <h3>6. 그 밖의 사항</h3>
    <p>여기에 정하지 않은 것은 「전자상거래 등에서의 소비자보호에 관한 법률」 등 관계 법령을 따릅니다.</p>
  </>
);

const TermsPage = () => (
  <>
    <h3>제1조 (목적)</h3>
    <p>
      이 약관은 {or(BUSINESS.company, "운영자")}(이하 "운영자")가 제공하는 사주 풀이·상담 서비스 {BUSINESS.serviceName}(이하
      "서비스")를 이용하는 조건과 절차, 운영자와 이용자의 권리와 의무를 정합니다.
    </p>

    <h3>제2조 (서비스의 내용)</h3>
    <ul>
      <li>만세력 계산: 생년월일시로 네 기둥과 오행, 대운을 계산해 보여 줍니다. 무료입니다.</li>
      <li>풀이·상담: 계산한 명식과 옛 명리 책의 구절을 바탕으로 AI가 글을 씁니다. 하루에 정해진 횟수까지 무료이고, 그 이상은 이용권으로 씁니다.</li>
      <li>신년운세 리포트: 같은 방식으로 한 해의 총평과 달마다의 흐름을 씁니다. 리포트 코드를 사야 볼 수 있습니다.</li>
      <li>서비스가 주는 글은 참고용이며, 결과가 맞거나 이루어진다고 보증하지 않습니다. 의료·법률·세무·투자 등 전문가의 판단이 필요한 일의 근거로 쓸 수 없습니다.</li>
    </ul>

    <h3>제3조 (이용권)</h3>
    <ul>
      <li>이용권은 정해진 횟수의 상담 질문을 정해진 기간 동안 할 수 있는 권리이며, 코드로 제공합니다.</li>
      <li>신년운세 리포트 코드는 한 사람의 사주 하나에 대한 한 해 리포트를 한 번 만들고, 만든 날부터 {reportPlan.days}일, 또는 그 해가 끝나는 날(다음 입춘 전날) 중 늦은 날까지 다시 열어 볼 수 있는 권리입니다. 상담 이용권과 서로 바꿔 쓸 수 없습니다.</li>
      <li>가격, 횟수, 기간과 구매 방법은 <a href="/pass" onClick={goTo("/pass")}>이용권 안내</a>에 적은 대로입니다.</li>
      <li>회원가입이 없으므로 코드를 가진 사람이 이용권을 쓸 수 있습니다. 코드를 잃어버리거나 남에게 알려 생긴 사용은 이용자의 책임입니다. 코드를 잃어버렸다면 주문번호나 입금자 이름, 입금한 날을 알려 문의해 주세요.</li>
      <li>답이 정상으로 제공된 질문만 횟수에서 뺍니다. 다만 답을 만들 수 없는 질문을 같은 이용권으로 지나치게 되풀이해 보내면 그 뒤로는 횟수에서 뺄 수 있습니다.</li>
      <li>이용권을 돈을 받고 다시 파는 일은 할 수 없습니다.</li>
    </ul>

    <h3>제4조 (환불)</h3>
    <p>
      환불은 <a href="/refund" onClick={goTo("/refund")}>환불 규정</a>을 따릅니다.
    </p>

    <h3>제5조 (이용자가 지킬 일)</h3>
    <ul>
      <li>다른 사람의 생년월일로 풀이나 궁합을 볼 때는 그 사람에게 알리고 이용합니다.</li>
      <li>질문에 이름, 연락처, 주민등록번호 같은 개인정보를 적지 않습니다.</li>
      <li>자동화된 수단으로 서비스를 대량으로 호출하거나, 서비스의 운영을 방해하거나, 이용권 코드를 알아내려는 시도를 하지 않습니다.</li>
      <li>서비스가 준 글을 운영자가 한 말이나 전문가의 감정인 것처럼 꾸며 퍼뜨리지 않습니다.</li>
    </ul>

    <h3>제6조 (서비스의 변경과 중단)</h3>
    <ul>
      <li>운영자는 점검, 장애, 외부 서비스(AI 모델 제공사 등)의 사정으로 서비스의 전부나 일부를 잠시 멈출 수 있습니다.</li>
      <li>서비스를 끝낼 때는 30일 전에 이 화면에 알리고, 남은 이용권은 환불 규정에 따라 환불합니다.</li>
    </ul>

    <h3>제7조 (책임의 한계)</h3>
    <ul>
      <li>운영자는 이용자가 서비스의 글을 믿고 내린 결정의 결과에 책임지지 않습니다. 다만 운영자의 고의나 중대한 과실로 생긴 손해는 그렇지 않습니다.</li>
      <li>운영자는 천재지변이나 이에 준하는, 운영자가 어찌할 수 없는 사유로 서비스를 제공하지 못한 데 대해서는 책임지지 않습니다.</li>
    </ul>

    <h3>제8조 (개인정보)</h3>
    <p>
      개인정보는 <a href="/privacy" onClick={goTo("/privacy")}>개인정보처리방침</a>에 따라 다룹니다.
    </p>

    <h3>제9조 (약관의 변경)</h3>
    <p>약관을 바꿀 때는 시행 7일 전(이용자에게 불리한 변경은 30일 전)에 이 화면에 알립니다.</p>

    <h3>제10조 (분쟁의 해결)</h3>
    <p>서비스 이용과 관련한 분쟁에는 대한민국 법을 적용하고, 소송은 관계 법령이 정한 법원에 제기합니다.</p>

    <p className="pz-fine">시행일: {effective}</p>
    <h3>운영자 정보</h3>
    <Seller />
  </>
);

const PrivacyPage = () => (
  <>
    <p className="pz-lead">이 서비스는 회원가입을 받지 않고, 생년월일을 서버로 보내지 않습니다. 아래는 다루는 정보의 전부입니다.</p>

    <h3>1. 다루는 정보와 쓰는 곳</h3>
    <div className="pz-table-wrap">
      <table className="pz-table">
        <thead>
          <tr>
            <th>정보</th>
            <th>쓰는 곳</th>
            <th>두는 곳과 기간</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>생년월일, 태어난 시각, 성별 (궁합 상대의 생년월일 포함)</td>
            <td>만세력 계산</td>
            <td>이용자의 기기 안에서만 계산하고 서버로 보내지 않습니다. "이 기기에 기록 남기기"를 켜면 그 기기의 브라우저에만 저장되고, 끄거나 지우면 없어집니다.</td>
          </tr>
          <tr>
            <td>명식(여덟 글자), 성별, 나이대, 지금의 대운</td>
            <td>풀이·상담 글 만들기</td>
            <td>서버로 보내 글을 만드는 데 씁니다. 받은 풀이는 같은 명식에 다시 쓰려고 서버에 저장할 수 있으며, 이름·생년월일·연락처 없이 명식과 풀이 글만 저장합니다.</td>
          </tr>
          <tr>
            <td>상담 질문과 그 대화</td>
            <td>상담 글 만들기</td>
            <td>답을 만드는 동안만 쓰고 서버에 저장하지 않습니다. 대화는 화면을 닫으면 없어집니다.</td>
          </tr>
          <tr>
            <td>접속 주소(IP)</td>
            <td>무료 횟수 제한, 부정 이용 방지</td>
            <td>횟수 제한에 쓰는 동안 서버의 메모리에만 두고 기록 파일에 남기지 않습니다. 서버를 다시 켜면 모두 없어집니다.</td>
          </tr>
          <tr>
            <td>광고 주소에 붙어 온 표시값(어느 광고로 들어왔는지)과 방문·명식 계산·풀이·상담·신청이 있었다는 사실</td>
            <td>광고 효과 집계</td>
            <td>표시값과 일의 종류, 시각만 서버에 저장합니다. 접속 주소나 기기를 알아보는 값, 명식, 질문은 함께 적지 않습니다. 표시값은 이용자의 기기 브라우저에 30일 동안 저장되고, 이용권을 신청하면 신청 기록에 함께 적힙니다.</td>
          </tr>
          <tr>
            <td>이용권 코드, 발급일, 사용 횟수와 사용 시각, 운영자가 적어 둔 메모(입금자 이름 등)</td>
            <td>이용권 확인과 차감, 환불 계산</td>
            <td>서버에 저장하고 아래 3번의 보관 기간이 지나면 지웁니다. 코드는 이용자의 기기 브라우저에도 저장됩니다.</td>
          </tr>
          <tr>
            <td>신년운세 리포트 코드로 만든 리포트(그해 달의 간지와 리포트 글), 그 명식을 알아보는 값(여덟 글자·성별 등으로 만든 값)과 리포트의 해</td>
            <td>리포트 다시 열기, 코드 하나를 한 사람의 사주에만 쓰게 하기</td>
            <td>코드와 함께 서버에 저장하고 아래 3번의 보관 기간을 따릅니다. 이름·생년월일·출생 시각은 저장하지 않습니다.</td>
          </tr>
          <tr>
            <td>이용권을 신청할 때 적은 이름, 신청·입금 일시와 금액, 입금 통지에 실려 온 입금자 이름(신청 없이 입금한 경우 포함), 문의할 때 알려 주신 연락처, 환불 계좌(환불할 때)</td>
            <td>입금 확인과 이용권 발급, 환불, 문의 응대</td>
            <td>신청과 입금 기록은 서버에 저장하고, 나머지는 운영자가 보관합니다. 기간은 아래 3번과 같습니다. 신청한 기기의 브라우저에는 주문번호와 그 신청을 다시 불러오는 값이 저장되며, 이용권 안내 화면에서 "이 안내 닫기"를 누르면 지워집니다. 그 전까지는 같은 브라우저를 쓰는 사람이 발급된 코드를 볼 수 있습니다.</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p>질문에는 이름·연락처 같은 개인정보를 적지 말아 주세요. 적은 내용은 답을 만드는 과정에서 그대로 AI 모델 제공사로 전달됩니다.</p>

    <h3>2. 다른 곳에 맡기거나 나라 밖으로 보내는 것</h3>
    <div className="pz-table-wrap">
      <table className="pz-table">
        <thead>
          <tr>
            <th>받는 곳</th>
            <th>맡기는 일</th>
            <th>보내는 정보</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Anthropic, PBC (미국)</td>
            <td>AI 모델로 풀이·상담 글 생성</td>
            <td>명식, 성별, 나이대, 대운, 상담 질문과 대화. 요청할 때마다 인터넷으로 전송하며, 보관 기간은 그 회사의 정책을 따릅니다.</td>
          </tr>
          <tr>
            <td>Cloudflare, Inc. (미국)</td>
            <td>접속을 서버까지 전달(네트워크 중계)</td>
            <td>접속 주소와 주고받는 통신. 중계하는 동안 거쳐 갑니다.</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p>
      화면의 글꼴과 일부 화면 구성 파일은 외부 배포망(Google Fonts, jsDelivr, Tailwind CDN)에서 받아 오며, 이때 접속 주소가 그 서비스에
      전달됩니다. 이 밖에 개인정보를 제3자에게 제공하지 않습니다. 법령에 따라 수사기관 등이 적법한 절차로 요구하는 경우는 예외입니다.
    </p>

    <h3>3. 보관 기간</h3>
    <ul>
      <li>계약·청약철회에 관한 기록, 대금 결제와 서비스 제공에 관한 기록: 5년 (전자상거래 등에서의 소비자보호에 관한 법률)</li>
      <li>소비자의 불만이나 분쟁 처리에 관한 기록: 3년 (같은 법)</li>
      <li>그 밖의 정보는 위 1번에 적은 기간이 지나면 지웁니다.</li>
    </ul>

    <h3>4. 이용자의 권리</h3>
    <p>
      이용자는 운영자가 가진 자신의 정보(이용권 구매 기록 등)를 보여 달라거나, 고치거나, 지우거나, 처리를 멈춰 달라고 요청할 수 있습니다.
      아래 연락처로 요청하면 지체 없이 처리합니다. 법령에 따라 보관해야 하는 기록은 그 기간 동안 지울 수 없습니다.
    </p>

    <h3>5. 기기에 저장하는 것</h3>
    <p>
      쿠키와 광고·분석 도구는 쓰지 않습니다. 브라우저 저장소(localStorage)에 "기록 남기기"를 켰을 때의 입력값과 풀이, 이용권 코드를
      저장하며, 브라우저 설정에서 사이트 데이터를 지우면 함께 지워집니다.
    </p>

    <h3>6. 안전하게 지키기 위한 조치</h3>
    <ul>
      <li>서버 기록에 요청 내용, 답, 접속 주소를 남기지 않습니다.</li>
      <li>통신은 암호화(HTTPS)합니다.</li>
      <li>이용권과 구매 기록은 운영자만 접근할 수 있는 곳에 둡니다.</li>
    </ul>

    <h3>7. 개인정보 보호책임자</h3>
    <dl className="pz-dl">
      <dt>책임자</dt>
      <dd>{or(BUSINESS.privacyOfficer || BUSINESS.owner)}</dd>
      <dt>연락처</dt>
      <dd>{[BUSINESS.phone, BUSINESS.email].filter(Boolean).join(" · ") || "준비 중"}</dd>
    </dl>
    <p>
      개인정보 침해에 대한 신고나 상담은 개인정보침해신고센터(privacy.kisa.or.kr, 국번 없이 118), 개인정보분쟁조정위원회(www.kopico.go.kr,
      1833-6972)에 할 수 있습니다.
    </p>

    <h3>8. 방침의 변경</h3>
    <p>이 방침을 바꿀 때는 시행 7일 전에 이 화면에 알립니다.</p>
    <p className="pz-fine">시행일: {effective}</p>
  </>
);

const PAGES = {
  "/pass": { title: "이용권 안내", mark: "券", Body: PassPage },
  "/refund": { title: "환불 규정", mark: "還", Body: RefundPage },
  "/terms": { title: "이용약관", mark: "約", Body: TermsPage },
  "/privacy": { title: "개인정보처리방침", mark: "護", Body: PrivacyPage },
};

/** 앱 위에 덮어 보여 주는 안내 화면. 앱의 상태(명식, 대화)는 그대로 남는다. */
export const InfoOverlay = () => {
  const path = useInfoPath();
  const panelRef = useRef(null);
  const page = path ? PAGES[path] : null;
  const open = !!page;

  // 열려 있는 동안: 뒤의 앱은 스크롤·초점이 가지 않게 하고, 닫으면 열었던 자리로 초점을 돌려준다
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement;
    const panel = panelRef.current;
    const others = panel?.parentElement ? [...panel.parentElement.children].filter((el) => el !== panel) : [];
    others.forEach((el) => el.setAttribute("inert", ""));
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e) => e.key === "Escape" && closeInfo();
    window.addEventListener("keydown", onKey);
    return () => {
      others.forEach((el) => el.removeAttribute("inert"));
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);

  // 안내 화면을 옮길 때마다: 제목을 바꾸고 맨 위부터 보여 준다
  useEffect(() => {
    if (!page) return;
    const before = document.title;
    document.title = `${page.title} · ${BUSINESS.serviceName}`;
    panelRef.current?.scrollTo(0, 0);
    panelRef.current?.focus({ preventScroll: true });
    return () => {
      document.title = before;
    };
  }, [page]);

  if (!page) return null;
  const { title, mark, Body } = page;
  return (
    <div className="pz-overlay" role="dialog" aria-modal="true" aria-label={title} ref={panelRef} tabIndex={-1}>
      <div className="pz-page">
        <header className="pz-head">
          <button type="button" className="pz-back" onClick={closeInfo}>
            ← 돌아가기
          </button>
          <nav className="pz-tabs" aria-label="안내 화면">
            {INFO_PAGES.map((p) => (
              <a key={p.path} href={p.path} onClick={goTo(p.path)} aria-current={p.path === path ? "page" : undefined}>
                {p.label}
              </a>
            ))}
          </nav>
        </header>
        <article className="pz-article">
          <h2>
            <b aria-hidden="true">{mark}</b>
            {title}
          </h2>
          <Body />
        </article>
      </div>
    </div>
  );
};

/** 화면 맨 아래의 안내 링크와 판매자 정보 */
export const SiteFooter = () => (
  <footer className="pz-footer">
    <nav aria-label="안내">
      {INFO_PAGES.map((p) => (
        <a key={p.path} href={p.path} onClick={goTo(p.path)}>
          {p.label}
        </a>
      ))}
    </nav>
    <p>
      {[
        BUSINESS.company,
        BUSINESS.owner && `대표 ${BUSINESS.owner}`,
        BUSINESS.regNo && `사업자등록번호 ${BUSINESS.regNo}`,
        BUSINESS.mailOrderNo && `통신판매업 ${BUSINESS.mailOrderNo}`,
        BUSINESS.address,
        BUSINESS.phone,
        BUSINESS.email,
      ]
        .filter(Boolean)
        .join(" · ") || "풀이는 참고용이며 재미로 봐 주세요."}
    </p>
  </footer>
);
