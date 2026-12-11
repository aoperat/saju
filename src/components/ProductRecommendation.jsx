import { useState, useEffect, useRef, useMemo } from "react";
import {
  getWeightedProducts,
  ELEMENT_RECOMMENDATION_MESSAGE,
  ELEMENT_COLORS,
  getDetailedReason,
} from "../data/productService.js";
import { ELEMENT_INFO } from "../data/elementInfo.js";
import { PRICE_RANGES, getPriceFilter, DEFAULT_FILTERS } from "../data/productCategories.js";
import { calculateRecommendationScore, getCurrentSeason, SEASON_NAME } from "../utils/recommendationEngine.js";
import { useWishlist } from "../hooks/useWishlist.js";
import ProductBadge from "./ProductBadge.jsx";
import { SAMPLE_PRODUCTS, productThumb } from "../data/sampleProducts.js";
import { ELEMENT_HEX } from "./motion/shared.js";
import "./motion/cosmos.css";

const ProductRecommendation = ({ weakElements, elementPercentages = {} }) => {
  const [products, setProducts] = useState({});
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState(null);
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [rankedElements, setRankedElements] = useState([]);
  const swiperRef = useRef(null);
  const swiperInstanceRef = useRef(null);
  const { toggle: toggleWishlist, isWishlisted } = useWishlist();

  // 추천 점수 계산
  const scoredElements = useMemo(() => {
    if (!weakElements || weakElements.length === 0) return [];
    return calculateRecommendationScore({
      weakElements,
      currentSeason: getCurrentSeason(),
    });
  }, [weakElements]);

  // 상품 데이터 불러오기
  useEffect(() => {
    const fetchProducts = async () => {
      if (!scoredElements || scoredElements.length === 0) {
        setLoading(false);
        return;
      }

      setLoading(true);
      setRankedElements(scoredElements);

      const priceFilter = getPriceFilter(filters.priceRange);
      const weightedProducts = await getWeightedProducts(scoredElements, {
        ...priceFilter,
        purpose: filters.purpose,
        gender: filters.gender,
      });

      setProducts(weightedProducts);
      setActiveTab(scoredElements[0]?.element?.name || null);
      setLoading(false);
    };

    fetchProducts();
  }, [scoredElements, filters]);

  // Swiper 초기화
  useEffect(() => {
    if (swiperRef.current && window.Swiper && products[activeTab]?.products?.length > 0) {
      // 기존 인스턴스 제거
      if (swiperInstanceRef.current) {
        swiperInstanceRef.current.destroy(true, true);
      }

      // 새 Swiper 인스턴스 생성
      swiperInstanceRef.current = new window.Swiper(swiperRef.current, {
        slidesPerView: 1,
        spaceBetween: 12,
        grid: {
          rows: 2,
          fill: "row",
        },
        autoplay: {
          delay: 5000,
          disableOnInteraction: false,
        },
        pagination: {
          el: ".swiper-pagination",
          type: "fraction",
        },
        navigation: {
          nextEl: ".swiper-button-next",
          prevEl: ".swiper-button-prev",
        },
      });
    }

    return () => {
      if (swiperInstanceRef.current) {
        swiperInstanceRef.current.destroy(true, true);
        swiperInstanceRef.current = null;
      }
    };
  }, [activeTab, products]);

  if (!weakElements || weakElements.length === 0) {
    return null;
  }

  if (loading) {
    return (
      <div className="rz-card">
        <div className="flex items-center justify-center gap-3">
          <div className="w-5 h-5 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
          <span className="text-stone-400">추천 아이템 불러오는 중...</span>
        </div>
      </div>
    );
  }

  const formatPrice = (price) => {
    return new Intl.NumberFormat("ko-KR").format(price) + "원";
  };

  const currentProductData = products[activeTab] || { products: [], score: 0, reason: {} };
  const currentProducts = currentProductData.products || [];
  const currentSeason = getCurrentSeason();
  const seasonName = SEASON_NAME[currentSeason];

  // 현재 선택된 오행의 상세 추천 이유
  const detailedReason = activeTab
    ? getDetailedReason(
        activeTab,
        currentProductData.percentage || 0,
        currentProductData.reason || {}
      )
    : null;

  // DB 에서 가져온 상품이 없으면 샘플 아이템을 보여 준다
  const usingSamples = currentProducts.length === 0;
  const shown = usingSamples ? SAMPLE_PRODUCTS[activeTab] || [] : currentProducts;

  const card = (product) => {
    const Body = product.is_sample ? "div" : "a";
    const linkProps = product.is_sample
      ? {}
      : { href: product.coupang_url, target: "_blank", rel: "noopener noreferrer" };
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
              {product.is_sample && <em>SAMPLE</em>}
            </p>
            <h4 className="rz-item-name">{product.name}</h4>
            <p className="rz-item-desc">{product.description}</p>
            <p className="rz-item-price">
              {product.original_price && product.original_price > product.price && (
                <s>{formatPrice(product.original_price)}</s>
              )}
              {formatPrice(product.price)}
              {product.is_sample && <small>예시 가격</small>}
            </p>
          </div>
        </Body>
        {!product.is_sample && (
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
        )}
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
              onClick={() => setActiveTab(name)}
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

          {usingSamples ? (
            <div className="rz-items">{shown.map((p) => <div key={p.id}>{card(p)}</div>)}</div>
          ) : (
            <div className="relative">
              <div ref={swiperRef} className="swiper">
                <div className="swiper-wrapper">
                  {shown.map((product) => (
                    <div key={product.id} className="swiper-slide">
                      {card(product)}
                    </div>
                  ))}
                </div>
              </div>
              {shown.length > 1 && (
                <div className="flex items-center justify-center gap-6 mt-4 pt-4 border-t border-white/5">
                  <button
                    className="swiper-button-prev !static !w-8 !h-8 !mt-0 after:!hidden text-stone-500 hover:text-amber-400 transition-colors"
                    aria-label="이전"
                    onClick={() => swiperInstanceRef.current?.slidePrev()}
                  >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                    </svg>
                  </button>
                  <div className="swiper-pagination !static !w-auto text-amber-500/80 text-sm font-medium"></div>
                  <button
                    className="swiper-button-next !static !w-8 !h-8 !mt-0 after:!hidden text-stone-500 hover:text-amber-400 transition-colors"
                    aria-label="다음"
                    onClick={() => swiperInstanceRef.current?.slideNext()}
                  >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                    </svg>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <p className="rz-fine mt-6">
        {usingSamples
          ? "샘플 아이템입니다. 실제 판매 상품이나 구매 링크가 아니며 가격은 예시입니다."
          : "이 포스팅은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다."}
      </p>
    </div>
  );
};

export default ProductRecommendation;
