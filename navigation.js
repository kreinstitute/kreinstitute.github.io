(function () {
  "use strict";
  const nav = document.querySelector(".main-nav");
  const toggle = document.querySelector(".menu-toggle");
  if (!nav) return;

  // 메뉴는 이 목록 하나로 관리한다. 여기를 고치면 모든 페이지에 반영된다.
  // apps/subscription-insight/site-menu.js는 이 파일의 사본이다. 고친 뒤 그대로 복사한다(다르면 자동 검사가 실패한다).
  // 다른 주소에서 쓰는 사본은 script 태그의 data-home으로 연구회 홈페이지 주소를 받는다.
  const home = document.currentScript?.dataset.home || "";
  const MENU = {
    "ko": [
      [
        "연구회 소개",
        [
          [
            "연구회 소개",
            "/#about"
          ],
          [
            "연구 분야",
            "/#research"
          ],
          [
            "주요 활동",
            "/#activities"
          ],
          [
            "문의하기",
            "/#contact"
          ]
        ]
      ],
      [
        "연구·자료",
        [
          [
            "공지사항",
            "/#notices"
          ],
          [
            "연구·칼럼",
            "/#library"
          ]
        ]
      ],
      [
        "부동산 데이터",
        [
          [
            "청약 인사이트",
            "https://krei-subscription-insight.vercel.app/"
          ],
          [
            "내 집 마련 설계",
            "https://krei-subscription-insight.vercel.app/planner.html"
          ],
          [
            "계약 전 확인할 것",
            "/guide/"
          ],
          [
            "알아두면 좋은 서비스",
            "/services/"
          ],
          [
            "부동산 지도·투자 계산기",
            "https://krei-subscription-insight.vercel.app/map.html"
          ],
          [
            "지역별 시장동향",
            "/market-insight/"
          ],
          [
            "아파트 가격지수",
            "/journal/price-indices.html"
          ],
          [
            "데이터 출처 안내",
            "/journal/data-sources.html"
          ]
        ]
      ],
      [
        "간행물",
        [
          [
            "KREI 저널",
            "/journal/"
          ],
          [
            "지난 호 보기",
            "/journal/#archive"
          ]
        ]
      ],
      [
        "회원·참여",
        [
          [
            "회원가입·로그인",
            "https://krei-subscription-insight.vercel.app/member.html"
          ],
          [
            "마이페이지",
            "https://krei-subscription-insight.vercel.app/mypage.html"
          ],
          [
            "회원 안내",
            "/#membership"
          ]
        ]
      ]
    ],
    "en": [
      [
        "About",
        [
          [
            "About the Institute",
            "/en/#about"
          ],
          [
            "Research Areas",
            "/en/#research"
          ],
          [
            "Contact",
            "/en/#contact"
          ]
        ]
      ],
      [
        "Research",
        [
          [
            "Notices",
            "/en/#notices"
          ],
          [
            "Research & Columns",
            "/en/#library"
          ]
        ]
      ],
      [
        "Real Estate Data",
        [
          [
            "Subscription Insight",
            "https://krei-subscription-insight.vercel.app/en/"
          ],
          [
            "Home Planner (Korean)",
            "https://krei-subscription-insight.vercel.app/planner.html"
          ],
          [
            "Before You Sign (Korean)",
            "/guide/"
          ],
          [
            "Useful Public Services (Korean)",
            "/services/"
          ],
          [
            "Property Map (Korean)",
            "https://krei-subscription-insight.vercel.app/map.html"
          ],
          [
            "Regional Market Trends",
            "/market-insight/en/"
          ],
          [
            "Price Indices (Korean)",
            "/journal/price-indices.html"
          ],
          [
            "Data Sources (Korean)",
            "/journal/data-sources.html"
          ]
        ]
      ],
      [
        "Publications",
        [
          [
            "KREI JOURNAL",
            "/journal/en/"
          ],
          [
            "Issue Archive",
            "/journal/en/#archive"
          ]
        ]
      ],
      [
        "Membership",
        [
          [
            "Sign up · Log in",
            "https://krei-subscription-insight.vercel.app/en/member.html"
          ],
          [
            "My Page",
            "https://krei-subscription-insight.vercel.app/en/mypage.html"
          ],
          [
            "Membership Guide",
            "/en/#membership"
          ]
        ]
      ]
    ]
  };
  const lang = document.documentElement.lang.startsWith("en") ? "en" : "ko";
  const here = new URL(location.href);
  const link = (label, href, className) => {
    const node = document.createElement("a");
    if (href.startsWith("/")) href = home + href;
    node.href = href;
    node.textContent = label;
    if (className) node.className = className;
    const target = new URL(href, here);
    if (!target.hash && target.origin === here.origin && target.pathname === here.pathname.replace(/index\.html$/, "")) node.setAttribute("aria-current", "page");
    return node;
  };
  nav.replaceChildren(...MENU[lang].map(([label, items]) => {
    if (typeof items === "string") return link(label, items, "nav-direct");
    const group = document.createElement("details");
    group.className = "nav-group";
    group.setAttribute("name", "krei-navigation");
    const summary = document.createElement("summary");
    const chevron = document.createElement("span");
    chevron.className = "nav-chevron";
    chevron.setAttribute("aria-hidden", "true");
    summary.append(label, chevron);
    const panel = document.createElement("div");
    panel.className = "nav-panel";
    panel.append(...items.map(([text, href]) => link(text, href)));
    group.append(summary, panel);
    return group;
  }));

  const groups = Array.from(nav.querySelectorAll(".nav-group"));
  groups.forEach((group) => {
    group.addEventListener("toggle", () => {
      if (!group.open) return;
      groups.forEach((other) => {
        if (other !== group) other.open = false;
      });
    });
  });

  if (toggle) {
    toggle.addEventListener("click", () => {
      const open = nav.classList.toggle("open");
      toggle.setAttribute("aria-expanded", String(open));
    });
  }

  document.addEventListener("click", (event) => {
    if (!nav.contains(event.target) && !toggle?.contains(event.target)) {
      groups.forEach((group) => { group.open = false; });
      nav.classList.remove("open");
      toggle?.setAttribute("aria-expanded", "false");
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      groups.forEach((group) => { group.open = false; });
      nav.classList.remove("open");
      toggle?.setAttribute("aria-expanded", "false");
      toggle?.focus();
    }
  });

  nav.querySelectorAll(".nav-panel a").forEach((link) => {
    link.addEventListener("click", () => {
      groups.forEach((group) => { group.open = false; });
      nav.classList.remove("open");
      toggle?.setAttribute("aria-expanded", "false");
    });
  });
})();