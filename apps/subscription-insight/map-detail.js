/* 지도에서 고른 단지의 매매·전세·월세 흐름. 국토교통부 실거래 신고자료를 반년 단위로 받아 지역 안에서 함께 쓴다. */
(() => {
  "use strict";
  const PERIODS = [[12, "1년"], [36, "3년"], [60, "5년"]];
  const KINDS = { sale: "매매", jeonse: "전세", wolse: "월세" };
  const COLOR = { sale: "#257de0", jeonse: "#f47230", wolse: "#00876c" };
  const BANDS = [[40, "10평대 이하"], [60, "20평대"], [85, "30평대"], [120, "40평대"], [Infinity, "50평 이상"]];
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (value) => String(value || "").normalize("NFKC").replace(/\s/g, "").toLowerCase();
  const median = (list) => { if (!list.length) return null; const a = list.slice().sort((x, y) => x - y), m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
  const bandName = (area) => BANDS.find(([limit]) => Math.round(area) <= limit)[1];
  function won(value) {
    const n = Math.round(value), eok = Math.floor(n / 10000), rest = n % 10000;
    return eok ? eok + "억" + (rest ? " " + rest.toLocaleString("ko-KR") : "") + (rest ? "만원" : "원") : n.toLocaleString("ko-KR") + "만원";
  }
  const axis = (value) => value >= 10000 ? (Math.round(value / 1000) / 10).toLocaleString("ko-KR") + "억" : value ? value.toLocaleString("ko-KR") + (value >= 1000 ? "만" : "") : "0";

  // 달은 연*12+월-1로 센다.
  const monthOf = (date) => Math.floor(date / 10000) * 12 + Math.floor(date / 100) % 100 - 1;
  const monthText = (m) => Math.floor(m / 12) + "." + String(m % 12 + 1).padStart(2, "0");
  const dateText = (d) => String(d).replace(/^(\d{4})(\d\d)(\d\d)$/, "$1.$2.$3");
  const nowMonth = () => { const d = new Date(Date.now() + 9 * 3600000); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
  // 최근 months개월에 걸친 반년 구간을 최신순으로 만든다.
  function halvesFor(months, now) {
    const list = [];
    for (let h = Math.floor(now / 6); h >= Math.floor((now - months + 1) / 6); h--) list.push(Math.floor(h / 2) + "H" + (h % 2 + 1));
    return list;
  }

  // 같은 지역·기간은 한 번만 받고, 동시에 네 건까지만 요청한다.
  const blocks = new Map(), waiting = [];
  let running = 0;
  function pump() {
    while (running < 4 && waiting.length) {
      const job = waiting.shift(); running++;
      job().finally(() => { running--; pump(); });
    }
  }
  function loadBlock(kind, code, half) {
    const key = kind + code + half;
    if (!blocks.has(key)) {
      const request = new Promise((resolve, reject) => {
        waiting.push(async () => {
          try {
            const response = await fetch("/api/market-insight?" + new URLSearchParams({ market: "history", kind, lawdCode: code, half }));
            const body = await response.json();
            if (!response.ok) throw new Error(body.message || "HTTP " + response.status);
            resolve(body);
          } catch (error) { reject(error); }
        });
      });
      request.catch(() => blocks.delete(key));
      blocks.set(key, request); pump();
    }
    return blocks.get(key);
  }

  // 읍면동·지번·단지명이 모두 같은 거래만 쓴다. 그 지번에 단지가 하나뿐이면 단지명 표기가 달라도 쓴다.
  function pickDeals(list, complex) {
    const umd = norm(complex.umdName), jibun = norm(complex.jibun), name = norm(complex.name);
    const sameLot = (n) => (!umd || norm(n[1]) === umd) && (!jibun || norm(n[2]) === jibun);
    const pick = (test) => list.flatMap((block) => {
      const ok = block.names.map(test);
      return block.rows.filter((row) => ok[row[0]]).map((row) => ({
        kind: block.kind === "sale" ? "sale" : row[6] > 0 ? "wolse" : "jeonse",
        date: row[1], month: monthOf(row[1]), area: row[2], price: row[3], floor: row[4], flag: row[5], rent: row[6] || 0 }));
    });
    const exact = pick((n) => sameLot(n) && norm(n[0]) === name);
    return (exact.length || !complex.onlyOnLot || !umd || !jibun ? exact : pick(sameLot)).sort((a, b) => b.date - a.date);
  }
  function areaList(deals) {
    const map = new Map();
    deals.forEach((d) => { const key = Math.floor(d.area); if (!map.has(key)) map.set(key, { key, band: bandName(d.area), count: 0 }); map.get(key).count++; });
    return [...map.values()].sort((a, b) => a.key - b.key);
  }
  const valueOf = (d) => d.kind === "wolse" ? d.rent : d.price;
  // 달마다 중간값을 구한다. 전세는 인상률이 묶인 갱신 계약을 빼고 본다.
  function monthly(deals, kind) {
    const map = new Map();
    deals.forEach((d) => { if (d.kind !== kind || (kind !== "sale" && d.flag)) return; if (!map.has(d.month)) map.set(d.month, []); map.get(d.month).push(valueOf(d)); });
    return new Map([...map].sort((a, b) => a[0] - b[0]).map(([m, list]) => [m, { value: median(list), count: list.length }]));
  }
  // 전세가율은 거래가 드문 달에 튀지 않도록 그 달까지 6개월의 중간값끼리 나눈다.
  function jeonseRatio(deals, from, to) {
    const list = new Map();
    for (let m = from; m <= to; m++) {
      const near = (kind) => median(deals.filter((d) => d.kind === kind && d.month > m - 6 && d.month <= m && !(kind === "jeonse" && d.flag)).map((d) => d.price));
      const sale = near("sale"), jeonse = near("jeonse");
      if (sale && jeonse) list.set(m, jeonse / sale * 100);
    }
    return list;
  }
  function ticks(low, high, count) {
    const raw = (high - low) / count || 1, power = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((x) => x * power).find((x) => x >= raw);
    const list = []; for (let v = Math.ceil(low / step) * step; v <= high; v += step) list.push(Math.round(v)); return list;
  }

  function drawChart(box, deals, state, now) {
    const first = now - state.period + 1, W = Math.max(260, box.clientWidth || 340), L = 46, R = 12, top = 12, height = 176;
    const shown = state.kind === "wolse" ? ["wolse"] : ["sale", "jeonse"];
    const series = Object.fromEntries(shown.map((k) => [k, monthly(deals, k)]));
    const dots = deals.filter((d) => d.kind === state.kind && d.month >= first);
    const values = shown.flatMap((k) => [...series[k]].filter(([m]) => m >= first).map(([, x]) => x.value)).concat(dots.map(valueOf));
    if (!values.length) { box.innerHTML = '<p class="cd-empty">이 기간에 신고된 거래가 없습니다.</p>'; return; }
    let low = Math.min(...values), high = Math.max(...values); const pad = (high - low) * 0.12 || high * 0.1 || 1; low = Math.max(0, low - pad); high += pad;
    const ratio = state.kind === "wolse" ? new Map() : jeonseRatio(deals, first, now), lane = ratio.size ? 44 : 0;
    const bottom = top + height, ratioTop = bottom + 30, H = bottom + (lane ? 30 + lane : 0) + 26, step = (W - L - R) / state.period;
    const x = (m) => L + step * (m - first + 0.5), y = (v) => bottom - (v - low) / (high - low) * height;
    let svg = ticks(low, high, 4).map((v) => '<line class="cd-grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '"/><text class="cd-tick" x="' + (L - 7) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + axis(v) + "</text>").join("");
    svg += dots.map((d) => '<circle cx="' + (x(d.month) + step * ((d.date % 100 - 1) / 31 - 0.5)).toFixed(1) + '" cy="' + y(valueOf(d)).toFixed(1) + '" r="2.5" fill="' + COLOR[state.kind] + '" opacity=".28"/>').join("");
    shown.forEach((k) => {
      const list = [...series[k]].filter(([m]) => m >= first); if (!list.length) return;
      svg += '<path class="cd-line" stroke="' + COLOR[k] + '" d="' + list.map(([m, v], i) => (i ? "L" : "M") + x(m).toFixed(1) + " " + y(v.value).toFixed(1)).join("") + '"/>';
      if (list.length === 1) svg += '<circle cx="' + x(list[0][0]) + '" cy="' + y(list[0][1].value) + '" r="4" fill="' + COLOR[k] + '"/>';
    });
    svg += '<line class="cd-axis" x1="' + L + '" x2="' + (W - R) + '" y1="' + bottom + '" y2="' + bottom + '"/>';
    if (lane) {
      const v = [...ratio.values()], lo = Math.min(...v) - 2, hi = Math.max(...v) + 2, ry = (n) => ratioTop + lane - (n - lo) / (hi - lo) * lane, last = [...ratio].pop();
      svg += '<text class="cd-tick" x="0" y="' + (ratioTop - 8) + '">전세가율</text><text class="cd-ratio" x="' + (W - R) + '" y="' + (ratioTop - 8) + '" text-anchor="end">' + Math.round(last[1]) + "%</text>";
      let path = "", before = null; ratio.forEach((n, m) => { path += (before === m - 1 ? "L" : "M") + x(m).toFixed(1) + " " + ry(n).toFixed(1); before = m; });
      svg += '<path class="cd-line cd-thin" d="' + path + '"/>';
    }
    const every = [1, 2, 3, 6, 12].find((n) => step * n >= 58) || 12;
    for (let m = first; m <= now; m++) if (m % every === 0 && x(m) > L + 12 && x(m) < W - R - 12) svg += '<text class="cd-tick" x="' + x(m) + '" y="' + (H - 6) + '" text-anchor="middle">' + monthText(m).slice(2) + "</text>";
    box.innerHTML = '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + " " + H + '" role="img" tabindex="0" aria-label="' + shown.map((k) => KINDS[k]).join(", ") + ' 가격 흐름. 좌우 화살표로 달을 옮길 수 있습니다.">' + svg + '<line class="cd-cross" y1="' + top + '" y2="' + (H - 22) + '" visibility="hidden"/></svg><div class="cd-tip" hidden></div>';
    const el = box.querySelector("svg"), cross = box.querySelector(".cd-cross"), tip = box.querySelector(".cd-tip"); let at = null;
    const point = (m) => {
      at = m = Math.max(first, Math.min(now, m)); cross.setAttribute("x1", x(m)); cross.setAttribute("x2", x(m)); cross.setAttribute("visibility", "visible");
      const r = ratio.get(m);
      tip.innerHTML = "<b>" + monthText(m) + "</b>" + shown.map((k) => { const v = series[k].get(m); return '<div><i style="background:' + COLOR[k] + '"></i>' + KINDS[k] + "<strong>" + (v ? won(v.value) + " · " + v.count + "건" : "거래 없음") + "</strong></div>"; }).join("") + (r ? "<div><i></i>전세가율<strong>" + Math.round(r) + "%</strong></div>" : "");
      tip.hidden = false; const left = x(m) + 12 + tip.offsetWidth > W ? x(m) - tip.offsetWidth - 12 : x(m) + 12; tip.style.left = Math.max(0, left) + "px";
    };
    const hide = () => { cross.setAttribute("visibility", "hidden"); tip.hidden = true; at = null; };
    const move = (e) => point(first + Math.floor((e.clientX - el.getBoundingClientRect().left - L) / step));
    el.addEventListener("pointermove", move); el.addEventListener("pointerdown", move); el.addEventListener("blur", hide);
    el.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") hide(); });
    el.addEventListener("keydown", (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); point(at === null ? now : at + d); } });
  }

  let token = 0;
  // options: facts(단지 설명), band(지도에서 고른 평형 이름), extra(기준 가격 아래에 붙일 내용), onCalculate(투자 계산기로 보낼 값)
  function open(box, complex, code, options) {
    const mine = ++token, now = nowMonth(), state = { kind: "sale", area: null, period: 36, rows: 5 };
    const loaded = new Map(); let failed = 0, busy = true;
    box.innerHTML = '<div class="cd"><header><h3>' + esc(complex.name) + "</h3><p>" + esc(complex.address) + "</p><p>" + esc(options.facts) + '</p></header><div class="cd-body"><p class="cd-empty">최근 거래를 불러오고 있습니다.</p></div></div>';
    const body = box.querySelector(".cd-body"), alive = () => mine === token;
    async function load(months) {
      busy = true; failed = 0;
      const wanted = halvesFor(months, now), fresh = wanted.slice(0, 3), older = wanted.slice(3);
      for (const group of [fresh, older]) {
        await Promise.all(group.flatMap((half) => ["sale", "rent"].map(async (kind) => {
          const key = kind + half; if (loaded.has(key)) return;
          try { loaded.set(key, await loadBlock(kind, code, half)); } catch (_) { failed++; }
        })));
        if (!alive()) return;
        if (group === older || !older.length) busy = false;
        draw();
      }
    }
    function draw() {
      const all = pickDeals([...loaded.values()], complex), areas = areaList(all);
      if (!areas.length) {
        body.innerHTML = '<p class="cd-empty">' + (busy ? "지난 거래를 더 찾고 있습니다." : failed ? "거래자료를 불러오지 못했습니다." : "최근 " + state.period / 12 + "년 동안 신고된 거래가 없습니다.") + "</p>" + (failed && !busy ? '<button type="button" class="cd-wide" data-retry>다시 불러오기</button>' : "");
        return;
      }
      if (!areas.some((a) => a.key === state.area)) state.area = areas.filter((a) => !options.band || a.band === options.band).concat(areas.some((a) => a.band === options.band) ? [] : areas).sort((a, b) => b.count - a.count)[0].key;
      const deals = all.filter((d) => Math.floor(d.area) === state.area), own = deals.filter((d) => d.kind === state.kind && d.month > now - state.period), latest = own[0];
      const year = (kind) => median(deals.filter((d) => d.kind === kind && d.month > now - 12 && !(kind !== "sale" && d.flag)).map((d) => d.price));
      const amount = (d) => d.kind === "wolse" ? won(d.price) + " / 월 " + d.rent.toLocaleString("ko-KR") + "만원" : won(d.price);
      const yearOwn = median(deals.filter((d) => d.kind === state.kind && d.month > now - 12 && !(d.kind !== "sale" && d.flag)).map(valueOf));
      const legend = (state.kind === "wolse" ? ["wolse"] : ["sale", "jeonse"]).map((k) => '<span><i style="background:' + COLOR[k] + '"></i>' + KINDS[k] + "</span>").join("");
      body.innerHTML = '<div class="cd-tools"><div class="cd-tabs" role="group" aria-label="거래 종류">' + Object.entries(KINDS).map(([k, t]) => '<button type="button" data-kind="' + k + '" aria-pressed="' + (k === state.kind) + '">' + t + "</button>").join("") + "</div>" +
        '<select data-area aria-label="평형">' + areas.map((a) => '<option value="' + a.key + '"' + (a.key === state.area ? " selected" : "") + ">전용 " + a.key + "㎡ · " + a.band + "</option>").join("") + "</select></div>" +
        '<div class="cd-price"><span>최근 ' + KINDS[state.kind] + " 거래" + (latest ? " · " + dateText(latest.date) + " · " + esc(latest.floor || "-") + "층" : "") + "</span><strong>" + (latest ? amount(latest) : "거래 없음") + "</strong>" + (yearOwn ? "<small>최근 1년 중간값 " + (state.kind === "wolse" ? "월 " : "") + won(yearOwn) + "</small>" : "") + "</div>" +
        '<div class="cd-chart-head"><div class="cd-legend">' + legend + '</div><div class="cd-periods" role="group" aria-label="기간">' + PERIODS.map(([n, t]) => '<button type="button" data-period="' + n + '" aria-pressed="' + (n === state.period) + '">' + t + "</button>").join("") + "</div></div>" +
        '<div class="cd-chart"></div><p class="cd-status" role="status">' + (busy ? "지난 거래를 더 불러오는 중입니다." : !failed && [...loaded.values()].some((b) => b.complete === false) ? "거래가 아주 많은 달은 일부가 빠져 있을 수 있습니다." : failed ? '일부 기간을 불러오지 못했습니다. <button type="button" data-retry>다시 불러오기</button>' : "") + "</p>" +
        (own.length ? '<table class="cd-deals"><thead><tr><th>계약일</th><th>층</th><th>' + (state.kind === "wolse" ? "보증금 / 월세" : "가격") + "</th></tr></thead><tbody>" + own.slice(0, state.rows).map((d) => "<tr><td>" + dateText(d.date) + "</td><td>" + esc(d.floor || "-") + "층</td><td>" + (d.flag ? "<em>" + (d.kind === "sale" ? "직거래" : "갱신") + "</em> " : "") + amount(d) + "</td></tr>").join("") + "</tbody></table>" + (own.length > state.rows ? '<button type="button" class="cd-wide" data-more>더보기 (' + (own.length - state.rows) + "건)</button>" : "") : "") +
        (year("sale") ? '<button type="button" class="cd-wide cd-main" data-calc-send>이 평형으로 투자금 계산하기</button>' : "") + options.extra(year("sale"), state.area) +
        '<p class="cd-note">국토교통부 실거래 신고자료입니다. 선은 달마다의 중간값이고 점은 거래 한 건입니다. 전월세 선에서는 갱신 계약을 뺐습니다. 최근 두 달은 신고가 더 들어올 수 있습니다.</p>';
      drawChart(body.querySelector(".cd-chart"), deals, state, now);
      const send = body.querySelector("[data-calc-send]");
      if (send) send.onclick = () => {
        const wolse = deals.filter((d) => d.kind === "wolse" && d.month > now - 12 && !d.flag), monthlyMode = wolse.length && (state.kind === "wolse" || !year("jeonse"));
        options.onCalculate({ price: Math.round(year("sale")), mode: monthlyMode ? "monthly" : "jeonse", deposit: Math.round((monthlyMode ? year("wolse") : year("jeonse")) || 0), rent: monthlyMode ? Math.round(median(wolse.map((d) => d.rent))) : 0, label: complex.name + " 전용 " + state.area + "㎡" });
      };
    }
    body.addEventListener("click", (event) => {
      const button = event.target.closest("button"); if (!button) return;
      if (button.dataset.kind) { state.kind = button.dataset.kind; state.rows = 5; draw(); }
      else if (button.dataset.period) { state.period = Number(button.dataset.period); state.rows = 5; load(state.period); draw(); }
      else if ("more" in button.dataset) { state.rows += 20; draw(); }
      else if ("retry" in button.dataset) { load(state.period); draw(); }
    });
    body.addEventListener("change", (event) => { if (event.target.matches("[data-area]")) { state.area = Number(event.target.value); state.rows = 5; draw(); } });
    redraw = () => { if (alive() && body.querySelector(".cd-chart")) draw(); };
    load(state.period);
  }
  let redraw = () => {}, width = 0;
  if (typeof window.addEventListener === "function") window.addEventListener("resize", () => { if (window.innerWidth !== width) { width = window.innerWidth; redraw(); } });
  window.KREI_COMPLEX = { open, close: () => { token++; }, _test: { halvesFor, pickDeals, areaList, monthly, jeonseRatio, won, nowMonth } };
})();
