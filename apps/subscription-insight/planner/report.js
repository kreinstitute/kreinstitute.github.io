/* KREI 내 집 마련 리포트. 화면을 캡처하지 않고 저장된 결과 객체(snapshot)로 A4 지면을 새로 짠다. */
(function () {
  "use strict";
  const el = (tag, attrs, ...kids) => { const n = document.createElement(tag); Object.entries(attrs || {}).forEach(([k, x]) => { if (x === undefined || x === null || x === false) return; if (k === "class") n.className = x; else if (k.startsWith("on")) n.addEventListener(k.slice(2), x); else n.setAttribute(k, x === true ? "" : x); }); kids.flat(2).forEach((c) => { if (c !== null && c !== undefined && c !== false) n.append(c); }); return n; };
  const h3 = (t, s) => el("h3", { class: "hr-h3" }, t, s ? el("small", {}, s) : null), p = (t, c) => el("p", { class: c || "hr-p" }, t), ul = (items, c) => el("ul", { class: c || "hr-list" }, items.filter(Boolean).map((x) => el("li", {}, x)));
  const table = (head, rows, c) => el("table", { class: "hr-table " + (c || "") }, head ? el("thead", {}, el("tr", {}, head.map((x) => el("th", { scope: "col" }, x)))) : null, el("tbody", {}, rows.filter(Boolean).map((r) => el("tr", { class: r.total ? "total" : r.mark ? "applied" : null }, (r.cells || r).map((x, i) => el(i ? "td" : "th", i ? {} : { scope: "row" }, x))))));
  const pair = (...x) => el("div", { class: "hr-two" }, x.map((y) => el("div", {}, y)));

  function sections(s, f) {
    const { won, month, pct } = f, r = s.result, B = r.budget, eq = r.equity, F = r.focus, out = [], P = F && F.plan, price = (x) => (x && x.plan ? won(x.plan.price) : "계산 불가");
    const range = !B ? "월 저축액 미입력" : B.high.plan ? (B.low.plan && B.low.plan.price !== B.high.plan.price ? [el("i", {}, won(B.low.plan.price) + " ~ "), el("i", {}, won(B.high.plan.price))] : won(B.high.plan.price)) : "계산 불가";
    out.push(["주거 목표와 핵심 결과", [
      el("div", { class: "hr-cards" }, el("div", {}, el("small", {}, "구매 가능 금액(상한)"), el("b", {}, r.max ? won(r.max.price) : "계산 불가"), el("span", {}, "자기자본과 대출 규제 기준")), el("div", {}, el("small", {}, "권장 예산 범위"), el("b", {}, range), el("span", {}, "월 상환 여력 기준"))),
      h3("주거 목표"), table(null, s.goal.map(([a, b]) => [a, b])),
      F ? h3((F.source === "target" ? "목표 가격 " : "구매 가능 금액 ") + won(P.price) + "의 자금 구성") : null,
      F ? table(null, [["필요 자기자본", won(P.needEquity)], ["예상 대출금", won(P.loan)], ["월 상환액(첫 달)", month(F.repayment.monthlyFirst)], ["세금과 부대비용", won(P.cost.total)], { total: 1, cells: [P.needEquity > eq.available ? "지금 부족한 돈" : "지금 남는 돈", won(Math.abs(P.needEquity - eq.available))] }], "num") : null,
      p("구매 가능 금액은 규제와 자금으로 계산한 상한이고, 권장 예산은 월 상환 여력을 고려한 참고 범위입니다. 어느 것도 금융기관의 대출 승인이나 안전을 보장하지 않습니다.", "hr-note")]]);
    out.push(["현재 재무 현황", [pair([h3("자산과 부채"), table(null, [["총자산", won(eq.totalAssets)], ["총 금융자산", won(eq.financial)], ["총부채", won(r.debts.totalBalance)], { total: 1, cells: ["순자산", won(r.netWorth)] }], "num")], [h3("주택 구입 투입 가능 자금"), table(null, [["즉시 쓸 수 있는 금융자산", won(eq.liquid)], ["돌려받을 보증금", won(eq.lease)], eq.saleNet ? ["주택 처분 후 받을 돈", won(eq.saleNet)] : null, ["비상예비자금", won(-eq.reserve)], ["구입 전 상환할 대출", won(-eq.payoff)], { total: 1, cells: ["투입 가능한 자기자본", won(eq.available)] }], "num")]),
      h3("소득과 월 현금 흐름"), table(null, [["연소득(세전)", won(r.income)], ["기존 대출 월 상환액", month(r.debts.monthly)], ["월 저축 가능 금액", B ? month(r.cash.saving) : "입력하지 않음"]], "num"),
      r.debts.rows.length ? table(["기존 대출", "잔액", "금리", "월 상환액", "처리"], r.debts.rows.map((d) => [d.name, won(d.balance), d.rate === null ? "미입력" : pct(d.rate), month(d.monthly), d.repaid ? "구입 전 상환" : "유지"]), "num") : null]]);
    if (F) {
      const d = F.dsr, me = (x) => x.rate === r.loan.rate;
      out.push(["대출 한도와 상환액", [p(won(P.price) + "인 주택을 " + s.place + "(" + s.zone + ")에서 살 때를 계산했습니다. 대출 조건은 " + f.METHODS[r.loan.method] + ", " + r.loan.years + "년, 연 " + pct(r.loan.rate) + "입니다."),
        pair([h3("한도 비교"), table(null, [["LTV " + P.ltv + "%", won(P.byLtv)], ["주택가격별 한도", P.cap === null ? "해당 없음" : won(P.cap)], ["DSR " + r.dsr.limit + "%", P.byDsr === null ? "적용 기준 확인 필요" : won(P.byDsr)], { total: 1, cells: ["적용한 대출금", won(P.loan)] }], "num")], [h3("DSR 계산"), d ? table(null, [["기존 대출 연간 원리금", won(d.existingAnnual)], ["신규 대출 연간 원리금", won(d.newAnnualStressed)], ["스트레스 금리", pct(r.dsr.stress.applied) + "p"], { total: 1, cells: ["예상 DSR", pct(d.ratio)] }], "num") : p("적용 기준 확인 필요")]),
        P.loan > 0 ? h3("금리별 월 상환액", "대출금 " + won(P.loan) + ", 첫 달 기준") : null, P.loan > 0 ? table(["금리", "원리금균등", "원금균등", "만기일시", "총이자(원리금균등)"], F.rates.map((x) => ({ mark: me(x), cells: [pct(x.rate) + (me(x) ? " (적용)" : ""), month(x.annuity.monthlyFirst), month(x.principal.monthlyFirst), month(x.bullet.monthlyFirst), won(x.annuity.totalInterest)] })), "num") : null,
        B ? h3("권장 예산의 근거") : null, B ? table(["구분", "월 상환액 상한", "반영한 금리 상승", "대출금", "주택 가격"], [B.low, B.high].map((x) => ["여유자금의 " + x.share + "%", month(x.monthly), "+" + x.shock + "%p", x.plan ? won(x.plan.loan) : "계산 불가", price(x)]), "num") : null,
        h3("취득 비용"), table(null, [["취득세(세율 " + pct(P.cost.taxRate) + ")", won(P.cost.acquisitionTax)], ["지방교육세·농어촌특별세", won(P.cost.education + P.cost.rural)], ["중개보수 상한(" + P.cost.brokerRate + "%, 부가세 별도)", won(P.cost.broker)], ["입력한 그 밖의 비용", won(P.cost.extra)], { total: 1, cells: ["합계", won(P.cost.total)] }], "num")]]);
    }
    const st = s.strategies, keys = ["buy", "subscribe", "rent"];
    out.push(["주거 전략 비교", [p(s.compare.note), table(["항목"].concat(keys.map((k) => st.names[k])), s.compare.rows.map(([t, c]) => [t].concat(c)), "cmp"),
      ...keys.flatMap((k) => { const x = st.items[k]; return [el("div", { class: "hr-keep" }, h3(st.names[k]), x.error ? p(x.error + " 이번 리포트에서는 계산하지 않았습니다.") : ul(x.fit), x.error ? null : table(["자금 일정", "시점", "금액", "마련 방법"], x.schedule, "sch"))]; })]]);
    out.push(["관심 지역과 아파트", s.picks.length ? [p(s.place + "에서 고른 단지입니다. 가격은 신고된 가장 최근 거래이며 현재 호가와 다를 수 있습니다."), table(["단지", "최근 거래", "필요 자기자본", "월 상환액", "전세가율"], s.picks.map((x) => [[x.name, el("small", {}, x.address + ", 전용 " + x.area + "㎡" + (x.buildYear ? ", " + x.buildYear + "년" : ""))], [won(x.price), el("small", {}, x.dealDate + ", 6개월 " + x.count + "건")], [won(x.need), el("small", {}, x.gap > 0 ? won(x.gap) + " 부족" : "마련 가능")], month(x.monthly), x.ratio ? pct(Math.round(x.ratio * 10) / 10) : "데이터 없음"]), "apt"), p("자료: 국토교통부 아파트 매매 실거래가 신고자료(" + s.picks[0].from + " ~ " + s.picks[0].to + ")", "hr-note")] : [p("선택한 아파트가 없습니다. 아파트 찾기에서 단지를 열고 '리포트에 넣기'를 누르면 이 자리에 정리됩니다."), table(null, [["관심 지역", s.place], ["규제 구분", s.zone]])]]);
    if (s.future.error) out.push(["미래 자금계획", [p(s.future.error + " 이번 리포트에서는 계산하지 않았습니다.")]]);
    else {
      const u = s.future.value, sc = u.scenarios[1] || u.scenarios[0], C = window.KREI_PANELS, L = (x) => el("ul", { class: "hp-legend" }, x.map(([c, t]) => { const i = el("i"); i.style.background = c; return el("li", {}, i, t); }));
      out.push(["미래 자금계획", [p("지금 가격 " + won(u.price) + "인 주택을 " + s.when + "에 사는 것을 목표로, 매월 " + won(u.monthly) + (u.yearly ? "과 해마다 " + won(u.yearly) : "") + "을 모은다고 가정했습니다."), table(["항목"].concat(u.scenarios.map((x) => x.name)), [["가정(저축, 수익률, 집값)", ...u.scenarios.map((x) => pct(x.saving) + ", " + pct(x.returnRate) + ", " + pct(x.growth))], ["예상 자기자본", ...u.scenarios.map((x) => won(x.target.equity))], ["예상 주택가격", ...u.scenarios.map((x) => won(x.target.price))], ["필요 자기자본", ...u.scenarios.map((x) => won(x.target.need))], ["더 필요한 돈", ...u.scenarios.map((x) => (x.target.gap > 0 ? won(x.target.gap) : "없음"))], ["구매 가능 시점", ...s.reach], ["예상 월 상환액", ...u.scenarios.map((x) => month(x.target.pay))]], "num"),
        el("div", { class: "hr-keep" }, h3("자기자본과 주택가격", sc.name + " 가정"), L(C.LEGEND.path), C.pathChart(u, sc, 720)), el("div", { class: "hr-keep" }, h3("자기자본의 구성", sc.name + " 가정"), L(C.LEGEND.part), C.partChart(sc, 720)), p("집값 변동률과 수익률은 예측이 아니라 입력한 가정입니다. 대출 한도와 세금은 작성일의 기준이 이어진다고 보았습니다.", "hr-note")]]);
    }
    out.push(["위험 요인과 실행 체크리스트", [h3("이번 계산에서 확인할 점"), ul(s.risks), h3("실행 체크리스트"), el("div", { class: "hr-checks" }, [["지금", ["비상예비자금을 따로 떼어 두기", "신용점수와 기존 대출의 금리, 만기 확인", "청약통장 가입 기간과 예치금 확인"]], ["집을 고르기 전", ["금융기관 두 곳 이상에서 대출 한도와 금리 상담", "사려는 지역의 규제와 전입 의무 확인", "최근 실거래가와 호가 비교"]], ["계약 전", ["등기부등본과 건축물대장 확인", "계약금, 잔금, 보증금 반환 날짜 맞추기", "취득세와 중개보수를 현금으로 준비"]], ["계약 후", ["부동산 거래신고와 자금조달계획서 대상인지 확인", "대출 실행일과 잔금일 확정", "소유권 이전등기와 취득세 신고"]]].map(([t, x]) => el("div", {}, el("h4", {}, t), ul(x, "hr-box"))))]]);
    out.push(["계산 기준과 출처", [p("기준 데이터 " + r.policyVersion + ", 계산 엔진 " + r.engineVersion + ", 계산 기준일 " + r.basisDate + ". 이후 규제가 바뀌면 결과도 달라집니다."), table(["기준", "시행일", "출처", "상태"], r.rules.map((x) => [x.name, [el("i", {}, x.effectiveFrom + (x.effectiveTo ? " ~ " : "")), x.effectiveTo ? el("i", {}, x.effectiveTo) : null], x.sourceName, x.status === "confirmed" ? "확인 " + x.checkedAt : "적용 기준 확인 필요"]), "src"), p("금리 초기값: " + s.rateNote, "hr-note"), p("이 리포트는 이용자가 입력한 값과 공개된 기준으로 계산한 참고 자료입니다. 금융기관의 대출 승인 여부나 한도를 판단하지 않으며, 특정 주택의 매수나 금융상품 가입을 권유하지 않습니다.", "hr-note")]]);
    return out.map(([t, b]) => [t, b.filter(Boolean)]);
  }

  /* 넘치는 내용은 다음 쪽으로 보낸다. 긴 표는 행 단위로 나누고 머리글을 되풀이한다. */
  function layout(host, s, list) {
    const pages = []; let body;
    const page = (cls) => { const n = el("article", { class: "hr-page " + (cls || "") }); host.append(n); pages.push(n); return n; };
    const start = (index, title, more) => { const n = page(); n.append(el("div", { class: "hr-head" }, el("span", { class: "hr-mark" }, "K", el("i", {}, "R"), "I"), el("b", {}, "한국부동산투자연구회"), el("span", {}, "내 집 마련 리포트"), el("em", {}, s.title)), body = el("div", { class: "hr-body" }), el("div", { class: "hr-foot" }, el("span", {}, "작성일 " + s.dateText + ", 계산 기준일 " + s.basisDate), el("span", { class: "hr-no" }))); heading(index, title, more); };
    const heading = (index, title, more) => body.append(el("h2", { class: "hr-h2" }, el("span", {}, String(index + 1)), title + (more ? " (계속)" : "")));
    const over = () => body.scrollHeight > body.clientHeight + 1, first = [];
    const cover = page("cover"), toc = el("ol", {}); cover.append(el("div", { class: "hr-cover" }, el("p", { class: "hr-org" }, "한국부동산투자연구회 KREI"), el("h1", {}, "내 집 마련 리포트"), el("p", { class: "hr-name" }, s.title), el("dl", {}, [["대상 지역", s.place], ["작성일", s.dateText], ["계산 기준일", s.basisDate]].map(([a, b]) => el("div", {}, el("dt", {}, a), el("dd", {}, b))))), el("div", { class: "hr-toc" }, el("h2", {}, "목차"), toc), el("p", { class: "hr-disc" }, "입력값과 공개된 기준으로 계산한 참고 자료이며, 대출 승인이나 매수 권유를 뜻하지 않습니다."));
    list.forEach(([title, blocks], index) => {
      // 앞 장이 지면의 60%를 못 채웠으면 같은 쪽에 이어서 싣는다.
      const used = body ? body.lastElementChild.offsetTop + body.lastElementChild.offsetHeight - body.offsetTop : Infinity, h = body && used < body.clientHeight * 0.6;
      if (h) { heading(index, title); body.lastElementChild.classList.add("next"); if (blocks[0]) { body.append(blocks[0]); const bad = over(); blocks[0].remove(); if (bad) { body.lastElementChild.remove(); start(index, title); } } } else start(index, title);
      first.push(pages.length);
      blocks.forEach((b) => {
        body.append(b); if (!over()) return;
        const rows = b.tagName === "TABLE" ? Array.from(b.tBodies[0].rows) : null;
        if (rows && rows.length > 5) {
          let t = b; const move = [];
          while (over() && t.tBodies[0].rows.length > 2) { const last = t.tBodies[0].lastElementChild; move.unshift(last); last.remove(); }
          if (!over() && t.tBodies[0].rows.length > 2) { let rest = move; while (rest.length) { const c = b.cloneNode(false); if (b.tHead) c.append(b.tHead.cloneNode(true)); c.append(el("tbody")); start(index, title, true); body.append(c); while (rest.length) { c.tBodies[0].append(rest[0]); if (over() && c.tBodies[0].rows.length > 1) { c.tBodies[0].lastElementChild.remove(); break; } rest = rest.slice(1); } } return; }
          move.forEach((x) => t.tBodies[0].append(x));
        }
        const prev = b.previousElementSibling, title2 = prev && prev.classList.contains("hr-h3") ? prev : null; b.remove(); if (title2) title2.remove(); start(index, title, true); if (title2) body.append(title2); body.append(b);
      });
    });
    list.forEach(([t], i) => toc.append(el("li", {}, el("span", {}, t), el("b", {}, String(first[i])))));
    pages.forEach((n, i) => { const no = n.querySelector(".hr-no"); if (no) no.textContent = (i + 1) + " / " + pages.length; });
    return pages.length;
  }

  function open(s) {
    if (!s || s.schema !== "krei.home-report.v1") { window.alert("리포트를 열 수 없습니다."); return; }
    const old = document.getElementById("hr"); if (old) old.remove();
    const f = window.KREI_FORMAT, before = document.activeElement, y = window.scrollY, root = el("div", { id: "hr", role: "dialog", "aria-modal": "true", "aria-label": "내 집 마련 리포트" }), pages = el("div", { class: "hr-pages" }), title = document.title;
    // iOS는 @page 여백 0을 무시하고 자체 여백을 넣으므로, 인쇄할 때 쪽 높이를 줄여 빈 쪽이 생기지 않게 한다.
    root.classList.toggle("ios", /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints>1));
    const close = () => { root.remove(); document.documentElement.classList.remove("hr-open"); document.title = title; window.removeEventListener("resize", fit); document.removeEventListener("keydown", esc); window.scrollTo(0, y); if (before && before.focus) before.focus({ preventScroll: true }); };
    const esc = (e) => { if (e.key === "Escape") close(); };
    const fit = () => { const w = pages.offsetWidth, k = Math.min(1, (root.clientWidth - 16) / w); pages.style.transform = k < 1 ? "scale(" + k + ")" : ""; pages.style.marginLeft = k < 1 ? "8px" : ""; pages.style.height = ""; if (k < 1) pages.style.height = pages.scrollHeight * k + "px"; };
    const save = el("button", { type: "button", onclick: () => window.print() }, "PDF로 저장·인쇄");
    root.append(el("div", { class: "hr-bar" }, el("span", {}, "인쇄 창에서 'PDF로 저장'을 고르세요."), save, el("button", { type: "button", onclick: close }, "닫기")), pages); document.body.append(root); document.documentElement.classList.add("hr-open"); document.title = "KREI 내 집 마련 리포트_" + s.title;
    const draw = () => { pages.replaceChildren(); pages.style.transform = pages.style.height = ""; layout(pages, s, sections(s, f)); fit(); };
    draw(); window.scrollTo(0, 0); save.focus({ preventScroll: true }); window.addEventListener("resize", fit); document.addEventListener("keydown", esc);
    if (document.fonts && document.fonts.status !== "loaded") document.fonts.ready.then(() => { if (root.isConnected) draw(); }); // 글꼴이 늦게 오면 쪽을 다시 나눈다.
  }
  window.KREI_REPORT = { open };
})();
