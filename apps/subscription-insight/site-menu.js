/* 청약 인사이트의 모든 페이지에 전체 메뉴를 넣는다.
 * 연구회 홈페이지 메뉴(navigation.js)와 같은 항목을 유지한다. */
(function () {
  "use strict";
  const MENU = {
    "ko": [
      [
        "연구회 홈",
        "https://kreinstitute.github.io/"
      ],
      [
        "청약 인사이트",
        "/"
      ],
      [
        "부동산 지도",
        "/map.html"
      ],
      [
        "시장동향",
        "https://kreinstitute.github.io/market-insight/"
      ],
      [
        "매매 실거래",
        "https://kreinstitute.github.io/journal/market-data.html"
      ],
      [
        "전월세",
        "https://kreinstitute.github.io/journal/rent-data.html"
      ],
      [
        "가격지수",
        "https://kreinstitute.github.io/journal/price-indices.html"
      ],
      [
        "수집 현황",
        "https://kreinstitute.github.io/journal/data-pipeline.html"
      ],
      [
        "자료 출처",
        "https://kreinstitute.github.io/journal/data-sources.html"
      ],
      [
        "내 집 마련 설계",
        "/planner.html"
      ],
      [
        "KREI 저널",
        "https://kreinstitute.github.io/journal/"
      ],
      [
        "회원",
        "/member.html"
      ]
    ],
    "en": [
      [
        "KREI Home",
        "https://kreinstitute.github.io/en/"
      ],
      [
        "Subscription Insight",
        "/en/"
      ],
      [
        "Map",
        "/map.html"
      ],
      [
        "Market Trends",
        "https://kreinstitute.github.io/market-insight/en/"
      ],
      [
        "Sales",
        "https://kreinstitute.github.io/journal/market-data.html"
      ],
      [
        "Rentals",
        "https://kreinstitute.github.io/journal/rent-data.html"
      ],
      [
        "Price Indices",
        "https://kreinstitute.github.io/journal/price-indices.html"
      ],
      [
        "Data Status",
        "https://kreinstitute.github.io/journal/data-pipeline.html"
      ],
      [
        "Data Sources",
        "https://kreinstitute.github.io/journal/data-sources.html"
      ],
      [
        "Home Planner",
        "/planner.html"
      ],
      [
        "KREI JOURNAL",
        "https://kreinstitute.github.io/journal/en/"
      ],
      [
        "Membership",
        "/en/member.html"
      ]
    ]
  };
  const header = document.querySelector(".header");
  if (!header || document.querySelector(".site-menu")) return;
  const english = document.documentElement.lang.startsWith("en");
  const style = document.createElement("style");
  style.textContent = `
.site-menu{background:#14283f;font-size:13.5px}
.site-menu button{display:none}
.site-menu ul{list-style:none;margin:0 auto;padding:0 20px;max-width:1240px;display:flex;flex-wrap:wrap;justify-content:center;gap:0 20px}
.site-menu a{display:block;padding:9px 0;color:#e3e8ed;text-decoration:none;white-space:nowrap;line-height:1.5}
.site-menu a:hover{color:#fff;text-decoration:underline;text-underline-offset:4px}
.site-menu a[aria-current]{color:#e6cf9c;font-weight:700}
.site-menu a:focus-visible,.site-menu button:focus-visible{outline:2px solid #e6cf9c;outline-offset:2px}
@media(max-width:760px){
.site-menu button{display:flex;justify-content:space-between;align-items:center;width:100%;min-height:44px;padding:0 16px;border:0;background:none;color:#fff;font:600 14px/1.5 inherit;font-family:inherit;cursor:pointer}
.site-menu button:after{content:"";width:8px;height:8px;border:solid #e6cf9c;border-width:0 2px 2px 0;transform:rotate(45deg) translate(-2px,-2px)}
.site-menu button[aria-expanded=true]:after{transform:rotate(225deg) translate(-2px,-2px)}
.site-menu ul{display:none;grid-template-columns:1fr 1fr;gap:0 16px;padding:0 16px 12px}
.site-menu button[aria-expanded=true]+ul{display:grid}
.site-menu a{padding:11px 0;white-space:normal;border-top:1px solid #2c4058}}
@media print{.site-menu{display:none!important}}`;
  document.head.append(style);
  const nav = document.createElement("nav");
  nav.className = "site-menu";
  nav.setAttribute("aria-label", english ? "All menus" : "전체 메뉴");
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = english ? "All menus" : "전체 메뉴";
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-controls", "site-menu-list");
  button.addEventListener("click", () => button.setAttribute("aria-expanded", String(button.getAttribute("aria-expanded") !== "true")));
  const list = document.createElement("ul");
  list.id = "site-menu-list";
  const path = location.pathname.replace(/index\.html$/, "");
  MENU[english ? "en" : "ko"].forEach(([label, href]) => {
    const item = document.createElement("li");
    const node = document.createElement("a");
    node.href = href;
    node.textContent = label;
    if (href === path) node.setAttribute("aria-current", "page");
    item.append(node);
    list.append(item);
  });
  nav.append(button, list);
  header.before(nav);
})();
