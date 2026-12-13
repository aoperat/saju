import { useState, useMemo } from "react";
import { ELEMENT_RECOMMENDATION_MESSAGE, getDetailedReason } from "../data/productService.js";
import { ELEMENT_INFO } from "../data/elementInfo.js";
import { calculateRecommendationScore, getCurrentSeason } from "../utils/recommendationEngine.js";
import { useWishlist } from "../hooks/useWishlist.js";
import ProductBadge from "./ProductBadge.jsx";
import { CURATED_PRODUCTS, productThumb } from "../data/sampleProducts.js";
import { ELEMENT_HEX } from "./motion/shared.js";
import "./motion/cosmos.css";

const ProductRecommendation = ({ weakElements, elementPercentages = {} }) => {
  const [picked, setPicked] = useState(null); // 손님이 누른 오행 탭
  const { toggle: toggleWishlist, isWishlisted } = useWishlist();

  // 추천 점수 계산(점수순)
  const rankedElements = useMemo(() => {
    if (!weakElements || weakElements.length === 0) return [];
    return calculateRecommendationScore({
      weakElements,
      currentSeason: getCurrentSeason(),
    });
  }, [weakElements]);
  // 누른 탭이 없거나 목록에 없으면 가장 추천하는 오행
  const current = rankedElements.find((x) => x.element.name === picked) ?? rankedElements[0] ?? null;
  const activeTab = current?.element.name ?? null;

  if (!weakElements || weakElements.length === 0) {
    return null;
  }

  const formatPrice = (price) => {
    return new Intl.NumberFormat("ko-KR").format(price) + "원";
  };

  // 현재 선택된 오행의 상세 추천 이유
  const detailedReason = current ? getDetailedReason(activeTab, current.element.percentage || 0, current.breakdown || {}) : null;
  const shown = CURATED_PRODUCTS[activeTab] || [];

  const card = (product) => {
    const Body = "a";
    const linkProps = { href: product.coupang_url, target: "_blank", rel: "noopener noreferrer" };
    return (
      <div className="group rz-item mg-tilt" style={{ "--rz-el": ELEMENT_HEX[activeTab] }}>
        <Body {...linkProps} className="rz-item-body">
          <div className="rz-item-img">
            <img
              src={productThumb(product, activeTab)}
              alt=""
              className="mg-silhouette w-full h-full object-cover"
              onError={(e) => {
                e.target.style.visibility = "hidden";
              }}
            />
          </div>
          <div className="min-w-0 flex-1">
            <p className="rz-item-meta">
              {product.category && <span>{product.category}</span>}
            </p>
            <h4 className="rz-item-name">{product.name}</h4>
            <p className="rz-item-desc">{product.description}</p>
            <p className="rz-item-price">
              {product.original_price && product.original_price > product.price && (
                <s>{formatPrice(product.original_price)}</s>
              )}
              {formatPrice(product.price)}
            </p>
          </div>
        </Body>
        <div className="rz-item-side">
          <ProductBadge product={product} element={activeTab} />
          <button
            onClick={() => toggleWishlist(product.id)}
            className={`rz-heart ${isWishlisted(product.id) ? "is-on" : ""}`}
            aria-label={isWishlisted(product.id) ? "찜 해제" : "찜하기"}
          >
            <svg className="w-5 h-5" fill={isWishlisted(product.id) ? "currentColor" : "none"} stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.6} d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
            </svg>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="rz-card">
      <p className="rz-kicker"><b>物</b> 곁에 두면 좋은 것</p>
      <h3 className="rz-shop-title">
        모자란 기운을 <em>물건의 결</em>로 채웁니다.
      </h3>

      {/* 오행 탭 (점수순 정렬) */}
      <div className="rz-tabs">
        {rankedElements.map((item, index) => {
          const name = item.element.name;
          return (
            <button
              key={name}
              onClick={() => setPicked(name)}
              className={`rz-tab ${activeTab === name ? "is-active" : ""}`}
              style={{ "--rz-el": ELEMENT_HEX[name] }}
            >
              <b>{ELEMENT_INFO[name].hanja}</b>
              {name}
              {index === 0 && <em>추천</em>}
            </button>
          );
        })}
      </div>

      {activeTab && (
        <div>
          {detailedReason && (
            <div className="rz-reason" style={{ "--rz-el": ELEMENT_HEX[activeTab] }}>
              <div className="flex-1">
                <p className="rz-reason-main">{detailedReason.primary}</p>
                {detailedReason.secondary.map((reason, idx) => (
                  <p key={idx} className="rz-reason-sub">{reason}</p>
                ))}
                <p className="rz-reason-tip">{detailedReason.recommendation}</p>
              </div>
            </div>
          )}

          <p className="cz-monoline mb-3">
            {ELEMENT_INFO[activeTab]?.hanja} · {ELEMENT_RECOMMENDATION_MESSAGE[activeTab]} 아이템
          </p>

          <div className="rz-items">{shown.map((p) => <div key={p.id}>{card(p)}</div>)}</div>
        </div>
      )}

      <p className="rz-fine mt-6">
        이 포스팅은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.
        가격은 조회 시점 기준이며 쿠팡에서 달라질 수 있습니다.
      </p>
    </div>
  );
};

export default ProductRecommendation;
