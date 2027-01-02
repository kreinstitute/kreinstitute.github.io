/* KREI regional market trend: every measure of one region on a single shared timeline. */
(function () {
  "use strict";
  const root = document.getElementById("regional-trend");
  if (!root) return;
  const en = document.documentElement.lang === "en";
  const T = (ko, english) => en ? english : ko;
  const DATA = "/journal/data/market-series/";
  const LIVE = root.dataset.live || "https://krei-subscription-insight.vercel.app/api/market-insight";
  const LIVE_MONTHS = 24;
  const PERIODS = [["6", T("6개월", "6M")], ["12", T("1년", "1Y")], ["24", T("2년", "2Y")], ["36", T("3년", "3Y")], ["60", T("5년", "5Y")], ["120", T("10년", "10Y")], ["all", T("전체", "All")]];
  const SERIES = {
    price: { name: T("매매가", "Sale price"), unit: T("만원/㎡", "KRW 10k/㎡"), color: "#257de0", digits: 1 },
    jeonse: { name: T("전세가", "Jeonse deposit"), unit: T("만원/㎡", "KRW 10k/㎡"), color: "#f47230", digits: 1 },
    wolse: { name: T("월세", "Monthly rent"), unit: T("만원", "KRW 10k"), color: "#00b894", digits: 0 },
    sale: { name: T("매매", "Sales"), unit: T("건", ""), color: "#257de0", digits: 0 },
    jeonseCount: { name: T("전세", "Jeonse"), unit: T("건", ""), color: "#f47230", digits: 0 },
    wolseCount: { name: T("월세 계약", "Rentals"), unit: T("건", ""), color: "#00b894", digits: 0 },
    movein: { name: T("입주예정", "Move-ins"), unit: T("세대", "units"), color: "#f2a600", digits: 0 },
    pop: { name: T("인구", "Population"), unit: T("명", ""), color: "#6a4ce2", digits: 0 }
  };
  const LANES = [
    { title: T("가격", "Price"), unit: T("만원/㎡", "KRW 10k/㎡"), keys: ["price", "jeonse"], height: 150 },
    { title: T("월세", "Monthly rent"), unit: T("만원/월", "KRW 10k/month"), keys: ["wolse"], height: 74 },
    { title: T("거래량", "Transactions"), unit: T("건", "contracts"), keys: ["sale", "jeonseCount", "wolseCount"], height: 104, zero: true },
    { title: T("입주예정", "Scheduled move-ins"), unit: T("세대", "units"), keys: ["movein"], height: 74, zero: true, bars: true },
    { title: T("인구", "Population"), unit: T("명", "residents"), keys: ["pop"], height: 74 }
  ];
  const INDEXED = ["price", "jeonse", "wolse", "pop"];
  const state = { region: "11680", period: "24", overlay: false, ahead: false, index: null, body: null, live: "", token: 0 };
  const provinceCache = new Map(), liveCache = new Map();

  const esc = value => String(value == null ? "" : value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (value, digits) => value == null ? "—" : new Intl.NumberFormat(en ? "en-US" : "ko-KR", { maximumFractionDigits: digits || 0 }).format(value);
  const label = month => month.slice(0, 4) + "." + month.slice(4);
  function addMonths(month, count) {
    const value = Number(month.slice(0, 4)) * 12 + Number(month.slice(4)) - 1 + count;
    return String(Math.floor(value / 12)) + String(value % 12 + 1).padStart(2, "0");
  }
  function monthsBetween(first, last) { const list = []; for (let m = first; m <= last; m = addMonths(m, 1)) list.push(m); return list; }
  const compact = text => String(text).normalize("NFC").replace(/\s+/g, "").toLowerCase();
  function regionName(code) {
    const found = state.choices.find(item => item.code === code);
    return found ? found.name : code;
  }

  root.innerHTML =
    '<div class="trend-head"><div><p class="eyebrow">' + T("지역 시장동향", "Regional market trend") + '</p><h2 id="trend-title">' + T("지역별 시장 흐름", "Regional market trend") + '</h2></div>' +
    '<div class="trend-search"><label for="trend-region">' + T("지역 검색", "Search region") + '</label><input id="trend-region" type="text" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="trend-options" autocomplete="off" placeholder="' + T("예: 강남구, 해운대, 수원 영통", "e.g. 강남구 (Korean name)") + '"><ul id="trend-options" role="listbox" hidden></ul></div></div>' +
    '<div class="trend-tools"><div class="trend-periods" role="group" aria-label="' + T("기간", "Period") + '">' + PERIODS.map(p => '<button type="button" data-period="' + p[0] + '">' + p[1] + '</button>').join("") + '</div>' +
    '<div class="trend-periods" role="group" aria-label="' + T("보기 방식", "View") + '"><button type="button" data-overlay="0">' + T("실제 값", "Values") + '</button><button type="button" data-overlay="1">' + T("시작점=100 비교", "Indexed (start=100)") + '</button></div>' +
    '<button type="button" class="trend-ahead" data-ahead aria-pressed="false"></button></div>' +
    '<div class="trend-kpis" id="trend-kpis"></div><p class="trend-status" id="trend-status" role="status"></p>' +
    '<div class="trend-chart" id="trend-chart"></div>' +
    '<details class="trend-table"><summary>' + T("월별 수치 표로 보기", "View monthly figures as a table") + '</summary><div class="table-scroll" id="trend-table-body"></div></details>' +
    '<p class="trend-note" id="trend-note"></p>';
  const $ = id => document.getElementById(id);
  const input = $("trend-region"), options = $("trend-options"), chart = $("trend-chart"), statusEl = $("trend-status");

  async function getJson(url) { const r = await fetch(url); if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }
  function loadProvince(prefix) {
    if (!provinceCache.has(prefix)) provinceCache.set(prefix, getJson(DATA + prefix + ".json").catch(error => { provinceCache.delete(prefix); throw error; }));
    return provinceCache.get(prefix);
  }
  function loadLive(code) {
    if (!liveCache.has(code)) {
      const ask = market => getJson(LIVE + "?market=" + market + "&lawdCodes=" + code + "&months=" + LIVE_MONTHS).then(r => r.rows || []);
      liveCache.set(code, Promise.allSettled([ask("sale"), ask("rent")]).then(results => {
        if (results.some(r => r.status === "rejected")) liveCache.delete(code);
        return results;
      }));
    }
    return liveCache.get(code);
  }

  /* One record per month; stored figures win and live figures only fill months not archived yet. */
  function buildBody(file, code) {
    const region = file.regions[code] || {}, rows = {};
    file.months.forEach((month, i) => {
      const row = {};
      ["sale", "price", "jeonseCount", "jeonse", "wolseCount", "wolse", "pop"].forEach(key => { const v = region[key] && region[key][i]; if (v != null) row[key] = v; });
      rows[month] = row;
    });
    const first = state.index.moveinFirstMonth, movein = (file.movein || {})[code] || {};
    const last = Object.keys(movein).concat(file.months[file.months.length - 1]).sort().pop();
    monthsBetween(first, last).forEach(month => { (rows[month] = rows[month] || {}).movein = movein[month] || 0; });
    return { rows, latest: file.months[file.months.length - 1], name: region.name || regionName(code) };
  }
  function mergeLive(body, results) {
    const min = state.index.minPriceSamples;
    const [sale, rent] = results.map(r => r.status === "fulfilled" ? r.value : []);
    sale.forEach(item => {
      const row = body.rows[item.month.replace("-", "")]; if (!row || row.sale != null) return;
      row.sale = item.count; if (item.count >= min && item.medianPricePerSqm != null) row.price = item.medianPricePerSqm;
    });
    rent.forEach(item => {
      const row = body.rows[item.month.replace("-", "")]; if (!row || row.jeonseCount != null) return;
      row.jeonseCount = item.jeonseCount; row.wolseCount = item.monthlyCount;
      if (item.jeonseCount >= min && item.medianJeonsePerSqm != null) row.jeonse = item.medianJeonsePerSqm;
      if (item.monthlyCount >= min && item.medianMonthlyRent != null) row.wolse = item.medianMonthlyRent;
    });
  }

  function liveMessage(results) {
    const failed = results.map((r, i) => r.status === "rejected" ? [T("매매", "sales"), T("전월세", "rentals")][i] : "").filter(Boolean);
    return failed.length ? T("저장되지 않은 달의 " + failed.join("·") + " 자료는 지금 조회되지 않아 비어 있습니다. 과거 자료를 모으는 대로 채워집니다.", "Months not stored yet are blank for " + failed.join(" and ") + " because the live request failed. They fill in as past data is collected.") : "";
  }

  async function show(code) {
    const token = ++state.token;
    state.region = code; input.value = regionName(code); statusEl.textContent = T("자료를 불러오는 중입니다.", "Loading data."); statusEl.className = "trend-status";
    try {
      const file = await loadProvince(code.slice(0, 2));
      if (token !== state.token) return;
      const body = state.body = buildBody(file, code);
      const recent = monthsBetween(addMonths(body.latest, 1 - LIVE_MONTHS), body.latest);
      const missing = recent.some(m => body.rows[m].sale == null || body.rows[m].jeonseCount == null);
      const url = new URL(location.href); url.searchParams.set("region", code); history.replaceState(null, "", url);
      if (missing && !code.endsWith("000")) {
        statusEl.textContent = T("저장된 자료를 먼저 보여드리고, 최근 2년 중 빈 달을 국토교통부에서 조회하고 있습니다.", "Showing stored data first while missing recent months are requested from MOLIT.");
        render();
        const results = await loadLive(code);
        if (token !== state.token) return;
        mergeLive(body, results);
        statusEl.textContent = liveMessage(results);
      } else statusEl.textContent = missing ? T("시·도 전체 자료는 과거 달을 모으는 대로 채워집니다. 시·군·구를 선택하면 최근 2년이 바로 표시됩니다.", "Province totals fill in as past months are collected. Select a city or district to see the last two years now.") : "";
      render();
    } catch (error) {
      if (token !== state.token) return;
      state.body = null; chart.innerHTML = ""; $("trend-kpis").innerHTML = ""; $("trend-table-body").innerHTML = "";
      statusEl.className = "trend-status error"; statusEl.textContent = T("자료를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.", "The data could not be loaded. Please try again later.");
    }
  }

  function visibleMonths() {
    const body = state.body, all = Object.keys(body.rows).sort();
    const known = all.filter(m => m <= body.latest && ["sale", "price", "jeonse", "wolse", "pop"].some(k => body.rows[m][k] != null));
    const size = state.period === "all" ? null : Number(state.period);
    const first = size ? addMonths(body.latest, 1 - size) : known[0] || all[0];
    return monthsBetween(first, addMonths(body.latest, state.overlay || !state.ahead ? 0 : Math.min(24, Math.max(6, Math.round((size || 72) / 3)))));
  }
  /* Forecasts are read from rows[month].forecast, e.g. { price: 2950 }, and are never mixed with reported figures. */
  const expected = (month, key) => { const row = state.body.rows[month]; return month > state.body.latest && row && row.forecast && row.forecast[key] != null ? row.forecast[key] : null; };
  const at = (month, key) => { const row = state.body.rows[month]; return row && row[key] != null ? row[key] : null; };

  function ticks(low, high, count) {
    const raw = (high - low) / count || 1, power = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map(x => x * power).find(x => x >= raw) || power * 10, list = [];
    for (let v = Math.ceil(low / step - 1e-9) * step; v <= high + step * 1e-9; v += step) list.push(Math.abs(v) < step * 1e-6 ? 0 : v);
    return list;
  }

  function render() {
    if (!state.body) return;
    root.querySelectorAll("[data-period]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.period === state.period)));
    root.querySelectorAll("[data-overlay]").forEach(b => b.setAttribute("aria-pressed", String((b.dataset.overlay === "1") === state.overlay)));
    const ahead = root.querySelector("[data-ahead]");
    ahead.hidden = state.overlay; ahead.setAttribute("aria-pressed", String(state.ahead)); ahead.textContent = state.ahead ? T("앞으로 접기", "Hide months ahead") : T("앞으로 펼치기", "Show months ahead");
    $("trend-title").textContent = regionName(state.region) + T(" 시장 흐름", " market trend");
    const months = visibleMonths();
    renderKpis(); renderChart(months); renderTable(months); renderNote();
  }

  function renderKpis() {
    const latest = state.body.latest, year = addMonths(latest, -12);
    const tiles = ["price", "jeonse", "wolse", "sale", "pop"].map(key => {
      const now = at(latest, key), before = at(year, key), s = SERIES[key];
      let note = T("1년 전 자료 없음", "No data a year ago"), tone = "";
      if (now != null && before) { const d = (now / before - 1) * 100; tone = d > 0 ? "up" : d < 0 ? "down" : ""; note = (d > 0 ? "▲ " : d < 0 ? "▼ " : "") + fmt(Math.abs(d), key === "pop" ? 2 : 1) + "% " + T("1년 전 대비", "vs a year ago"); }
      if (now == null) note = T("표본 부족 또는 자료 없음", "Too few samples or no data");
      return [key === "sale" ? T("매매 거래량", "Sales") : s.name, fmt(now, s.digits), s.unit, note, tone];
    });
    let next = 0; for (let i = 1; i <= 12; i++) next += at(addMonths(latest, i), "movein") || 0;
    tiles.splice(4, 0, [T("앞으로 12개월 입주", "Move-ins, next 12 months"), fmt(next), T("세대", "units"), T("청약홈 분양공고 기준", "From Applyhome notices"), ""]);
    $("trend-kpis").innerHTML = tiles.map(t => '<div><span>' + t[0] + '</span><strong>' + t[1] + ' <em>' + t[2] + '</em></strong><small class="' + t[4] + '">' + t[3] + '</small></div>').join("");
  }

  function renderChart(months) {
    const W = Math.max(300, chart.clientWidth || 800), narrow = W < 560, L = narrow ? 56 : 62, R = narrow ? 10 : 18, plot = W - L - R;
    const step = plot / months.length, x = i => L + step * (i + .5), latestIndex = months.indexOf(state.body.latest);
    const lanes = state.overlay ? [{ title: T("항목별 첫 값을 100으로 본 변화", "Change with each first value as 100"), unit: "", keys: INDEXED, height: 380, index: true }] : LANES;
    let y = 0, svg = "", anyData = false; const readers = [];
    lanes.forEach(lane => {
      const top = y + 28, bottom = top + lane.height;
      const values = {};
      lane.keys.forEach(key => {
        values[key] = months.map(m => at(m, key) ?? (lane.index ? null : expected(m, key)));
        if (lane.index) { const base = values[key].find(v => v); values[key] = values[key].map(v => v == null || !base ? null : v / base * 100); }
      });
      const flat = lane.keys.flatMap(k => values[k]).filter(v => v != null);
      let low = lane.zero ? 0 : Math.min(...flat), high = Math.max(...flat);
      if (!lane.zero && flat.length) { const pad = (high - low) * .12 || Math.abs(high) * .02 || 1; low -= pad; high += pad; }
      if (lane.zero) high = high ? high * 1.08 : 1;
      const yy = v => bottom - (v - low) / (high - low) * lane.height;
      svg += '<text class="lane-title" x="0" y="' + (y + 15) + '">' + esc(lane.title) + (lane.unit ? ' <tspan class="lane-unit">' + esc(lane.unit) + '</tspan>' : '') + '</text>';
      if (lane.keys.length > 1) {
        let right = W - R;
        lane.keys.slice().reverse().forEach(key => {
          const text = SERIES[key].name, width = Array.from(text).reduce((n, c) => n + (c.charCodeAt(0) > 255 ? 11 : 6.2), 0);
          right -= width; svg += '<text class="lane-key" x="' + right + '" y="' + (y + 15) + '">' + esc(text) + '</text>';
          right -= 15; svg += '<rect x="' + right + '" y="' + (y + 10) + '" width="11" height="3" rx="1.5" fill="' + SERIES[key].color + '"/>'; right -= 12;
        });
      }
      if (flat.length) {
        anyData = true;
        ticks(low, high, lane.height > 200 ? 6 : lane.height > 100 ? 4 : 2).forEach(v => {
          svg += '<line class="grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + yy(v) + '" y2="' + yy(v) + '"/><text class="tick" text-anchor="end" x="' + (L - 7) + '" y="' + (yy(v) + 3.5) + '">' + tickText(v) + '</text>';
        });
      } else svg += '<text class="lane-empty" x="' + (L + plot / 2) + '" y="' + (top + lane.height / 2 + 4) + '" text-anchor="middle">' + T("이 기간의 자료를 모으는 중입니다", "Data for this period is being collected") + '</text>';
      if (!lane.index && latestIndex >= 0 && latestIndex < months.length - 1) svg += '<rect class="future" x="' + (L + step * (latestIndex + 1)) + '" y="' + top + '" width="' + (W - R - L - step * (latestIndex + 1)) + '" height="' + lane.height + '"/>';
      if (!lane.index && latestIndex >= 0 && latestIndex < months.length - 1 && !lane.keys.some(key => values[key].slice(latestIndex + 1).some(v => v))) {
        const space = step * (months.length - 1 - latestIndex), wide = space > (en ? 130 : 100);
        svg += '<text class="future-empty" text-anchor="middle" x="' + (L + step * (latestIndex + 1) + space / 2) + '" y="' + (top + lane.height / 2 + 4) + '">' + (lane.bars ? (wide ? T("공고된 물량 없음", "None scheduled") : T("없음", "None")) : wide ? T("예상 자료 준비 중", "Forecast to come") : T("준비 중", "To come")) + '</text>';
      }
      if (lane.bars) {
        const width = Math.min(24, Math.max(1, step - (step > 5 ? 2 : .5)));
        values[lane.keys[0]].forEach((v, i) => { if (v) { const h = bottom - yy(v), r = Math.min(4, width / 2, h); svg += '<path fill="' + SERIES[lane.keys[0]].color + '" d="M' + (x(i) - width / 2) + ' ' + bottom + 'v' + -(h - r) + 'q0 ' + -r + ' ' + r + ' ' + -r + 'h' + (width - 2 * r) + 'q' + r + ' 0 ' + r + ' ' + r + 'v' + (h - r) + 'z"/>'; } });
      } else lane.keys.forEach(key => {
        let path = "", dots = "", guess = "";
        for (let i = Math.max(1, latestIndex + 1); i < months.length; i++) if (values[key][i] != null && values[key][i - 1] != null) guess += "M" + x(i - 1).toFixed(1) + " " + yy(values[key][i - 1]).toFixed(1) + "L" + x(i).toFixed(1) + " " + yy(values[key][i]).toFixed(1);
        values[key].forEach((v, i, list) => {
          if (v == null || (latestIndex >= 0 && i > latestIndex)) return;
          const start = i === 0 || list[i - 1] == null, end = i === list.length - 1 || list[i + 1] == null || i === latestIndex;
          path += (start ? "M" : "L") + x(i).toFixed(1) + " " + yy(v).toFixed(1);
          if (start && end) dots += '<circle cx="' + x(i) + '" cy="' + yy(v) + '" r="4" fill="' + SERIES[key].color + '"/>';
        });
        svg += '<path class="line" stroke="' + SERIES[key].color + '" d="' + path + '"/>' + (guess ? '<path class="line guess" stroke="' + SERIES[key].color + '" d="' + guess + '"/>' : "") + dots;
      });
      svg += '<line class="axis" x1="' + L + '" x2="' + (W - R) + '" y1="' + bottom + '" y2="' + bottom + '"/>';
      lane.keys.forEach(key => readers.push({ key, values: values[key], y: yy, index: lane.index, bars: lane.bars }));
      y = bottom + 10;
    });
    const H = y + 20, every = [1, 2, 3, 6, 12, 24, 36, 60].find(n => months.length / n <= plot / 62) || 60;
    months.forEach((m, i) => {
      const position = Number(m.slice(0, 4)) * 12 + Number(m.slice(4)) - 1;
      if (position % every === 0 && x(i) > L + 14 && x(i) < W - R - 14) svg += '<text class="tick" text-anchor="middle" x="' + x(i) + '" y="' + (H - 9) + '">' + (every >= 12 ? m.slice(0, 4) : label(m).slice(2)) + '</text>';
    });
    if (!state.overlay && latestIndex >= 0 && latestIndex < months.length - 1) svg += '<text class="future-label" x="' + (W - R - 4) + '" y="42" text-anchor="end">' + T("앞으로", "Ahead") + '</text>';
    svg += '<g class="cross" visibility="hidden"><line y1="22" y2="' + (H - 24) + '"/><g></g></g>';
    chart.innerHTML = '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" tabindex="0" role="img" aria-label="' + esc(regionName(state.region) + T(" 가격, 월세, 거래량, 입주예정, 인구 추이. 좌우 화살표로 달을 옮길 수 있습니다.", " price, rent, transactions, move-ins and population. Use the arrow keys to move between months.")) + '">' + svg + '</svg><div class="trend-tip" hidden></div>';
    const el = chart.querySelector("svg"), cross = el.querySelector(".cross"), tip = chart.querySelector(".trend-tip");
    let current = -1;
    function point(i) {
      current = i = Math.max(0, Math.min(months.length - 1, i));
      cross.setAttribute("visibility", "visible"); const line = cross.querySelector("line"); line.setAttribute("x1", x(i)); line.setAttribute("x2", x(i));
      cross.querySelector("g").innerHTML = readers.filter(r => !r.bars && r.values[i] != null).map(r => '<circle cx="' + x(i) + '" cy="' + r.y(r.values[i]) + '" r="4.5" fill="' + SERIES[r.key].color + '"/>').join("");
      const future = months[i] > state.body.latest;
      tip.innerHTML = "<b>" + label(months[i]) + (future ? T(" 예정", " ahead") : "") + "</b>" + readers.filter(r => !future || r.key === "movein" || r.values[i] != null).map(r => {
        const s = SERIES[r.key], v = r.values[i], count = ["sale", "jeonseCount", "wolseCount"].includes(r.key);
        const name = count && !en ? s.name.replace(" 계약", "") + " 거래" : s.name;
        return '<div><i style="background:' + s.color + '"></i><span>' + name + (future && r.key !== "movein" ? T(" 예상", " (forecast)") : "") + '</span><strong>' + (v == null ? "—" : r.index ? fmt(v, 1) : fmt(v, s.digits) + (s.unit ? " " + s.unit : "")) + "</strong></div>";
      }).join("");
      tip.hidden = false;
      const width = tip.offsetWidth, left = x(i) + 14 + width > W ? x(i) - width - 14 : x(i) + 14;
      tip.style.left = Math.max(0, Math.min(W - width, left)) + "px";
    }
    function hide() { cross.setAttribute("visibility", "hidden"); tip.hidden = true; current = -1; }
    const move = event => point(Math.floor((event.clientX - el.getBoundingClientRect().left - L) / step));
    el.addEventListener("pointermove", move); el.addEventListener("pointerdown", move);
    el.addEventListener("pointerleave", event => { if (event.pointerType === "mouse") hide(); });
    el.addEventListener("blur", hide);
    el.addEventListener("keydown", event => {
      const d = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (d) { event.preventDefault(); point(current < 0 ? (latestIndex >= 0 ? latestIndex : months.length - 1) : current + d); } else if (event.key === "Escape") hide();
    });
    if (!anyData) hide();
  }
  function tickText(v) {
    if (!en && Math.abs(v) >= 10000) return fmt(v / 10000, Math.abs(v) >= 1e6 ? 0 : 1) + "만";
    return en && Math.abs(v) >= 10000 ? fmt(v / 1000, 1) + "k" : fmt(v, Math.abs(v) < 10 ? 1 : 0);
  }

  function renderTable(months) {
    const keys = ["price", "jeonse", "wolse", "sale", "jeonseCount", "wolseCount", "movein", "pop"];
    const names = [T("매매가 만원/㎡", "Sale price"), T("전세가 만원/㎡", "Jeonse"), T("월세 만원", "Rent"), T("매매 건", "Sales"), T("전세 건", "Jeonse contracts"), T("월세 건", "Rental contracts"), T("입주예정 세대", "Move-ins"), T("인구 명", "Population")];
    $("trend-table-body").innerHTML = "<table><thead><tr><th>" + T("월", "Month") + "</th>" + names.map(n => "<th>" + n + "</th>").join("") + "</tr></thead><tbody>" +
      months.slice().reverse().map(m => "<tr><td>" + label(m) + "</td>" + keys.map(k => "<td>" + fmt(at(m, k), SERIES[k].digits) + "</td>").join("") + "</tr>").join("") + "</tbody></table>";
  }
  function renderNote() {
    const i = state.index;
    const nation = state.region !== "00000" ? "" : T(
      "전국 가격은 그달 신고된 거래를 모두 모은 중위값이라, 어느 지역에서 거래가 많았는지에 따라서도 움직입니다. ",
      "Nationwide prices are medians of every reported contract, so they also move with where the contracts were signed. ");
    $("trend-note").innerHTML = nation + T(
      "매매·전월세: 국토교통부 실거래가를 계약월로 집계한 중위값이며 해제된 매매는 제외합니다. 거래 구성에 영향을 받으므로 공식 가격지수가 아닙니다. 표본이 " + i.minPriceSamples + "건 미만인 달의 가격은 표시하지 않고, 최근 달은 신고가 끝나지 않아 늘어날 수 있습니다. 입주예정: 청약홈 분양공고의 공급 세대수와 입주예정월이며(" + label(i.moveinFirstMonth) + "부터 표시), 조합원 물량과 청약홈에 공고되지 않은 임대는 빠집니다. 인구: 행정안전부 주민등록 인구이며, 행정구역이 나뉜 곳은 신설 이후만 표시합니다.",
      "Sales and rentals: medians of MOLIT reported transactions by contract month, excluding cancelled sales. They reflect the transaction mix and are not an official price index. Prices are hidden for months with fewer than " + i.minPriceSamples + " samples, and recent months can still grow as reports arrive. Move-ins: units and scheduled months from Applyhome sale notices (shown from " + label(i.moveinFirstMonth) + "); association members' units and rentals not announced there are excluded. Population: Ministry of the Interior resident registration; newly created districts start at their creation.");
  }

  /* Region search */
  let matches = [], active = -1;
  function openOptions(query) {
    const words = String(query).trim().split(/\s+/).map(compact).filter(Boolean);
    matches = state.choices.filter(item => words.every(w => item.key.includes(w))).slice(0, 60); active = matches.length && words.length ? 0 : -1;
    options.innerHTML = matches.length ? matches.map((m, i) => '<li role="option" id="trend-option-' + i + '" data-code="' + m.code + '" aria-selected="' + (i === active) + '">' + esc(m.name) + '</li>').join("") : '<li class="none">' + T("일치하는 지역이 없습니다", "No matching region") + '</li>';
    options.hidden = false; input.setAttribute("aria-expanded", "true"); mark();
  }
  function closeOptions() { options.hidden = true; input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant"); }
  function mark() {
    options.querySelectorAll("[role=option]").forEach((li, i) => { li.setAttribute("aria-selected", String(i === active)); if (i === active) li.scrollIntoView({ block: "nearest" }); });
    if (active >= 0) input.setAttribute("aria-activedescendant", "trend-option-" + active); else input.removeAttribute("aria-activedescendant");
  }
  function choose(code) { closeOptions(); show(code); }
  input.addEventListener("focus", () => { input.select(); openOptions(""); });
  input.addEventListener("input", () => openOptions(input.value));
  input.addEventListener("blur", () => { closeOptions(); if (state.choices) input.value = regionName(state.region); });
  input.addEventListener("keydown", event => {
    if (event.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); if (options.hidden) openOptions(input.value); else { active = Math.max(0, Math.min(matches.length - 1, active + (event.key === "ArrowDown" ? 1 : -1))); mark(); } }
    else if (event.key === "Enter" && matches[active]) { event.preventDefault(); choose(matches[active].code); }
    else if (event.key === "Escape") closeOptions();
  });
  options.addEventListener("pointerdown", event => event.preventDefault());
  options.addEventListener("click", event => { const li = event.target.closest("[data-code]"); if (li) choose(li.dataset.code); });
  root.addEventListener("click", event => {
    const button = event.target.closest("[data-period],[data-overlay],[data-ahead]"); if (!button) return;
    if (button.dataset.period) state.period = button.dataset.period; else if ("ahead" in button.dataset) state.ahead = !state.ahead; else state.overlay = button.dataset.overlay === "1";
    render();
  });
  let width = 0;
  if (window.ResizeObserver) new ResizeObserver(() => { if (chart.clientWidth !== width) { width = chart.clientWidth; if (state.body) render(); } }).observe(chart);

  getJson(DATA + "index.json").then(index => {
    state.index = index;
    const names = new Map(index.provinces.map(p => [p.code, p.name]));
    state.choices = [{ code: "00000", name: T("전국", "Nationwide (전국)") }].concat(index.provinces.filter(p => p.code !== "36").map(p => ({ code: p.code + "000", name: p.name + T(" 전체", " (all)") })))
      .concat(index.regions.map(r => ({ code: r.code, name: r.code === "36110" ? "세종특별자치시" : r.name.replace(/(시)(\S+구)$/, "$1 $2") })));
    state.choices.forEach(c => { c.name = c.name.replace(/시(?=[가-힣]+구$)/, "시 "); });
    state.choices.forEach(c => { c.key = compact(c.name) + (names.get(c.code.slice(0, 2)) || ""); });
    const asked = new URLSearchParams(location.search).get("region");
    // 아래 비교표에서 지역 이름을 누르면 그래프를 그 지역으로 바꾼다.
    document.addEventListener("krei-show-region", event => {
      if (!state.choices.some(c => c.code === event.detail)) return;
      show(event.detail);
      root.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    show(state.choices.some(c => c.code === asked) ? asked : "00000");
  }).catch(() => { statusEl.className = "trend-status error"; statusEl.textContent = T("지역 자료를 불러오지 못했습니다. 잠시 후 새로고침해 주세요.", "Regional data could not be loaded. Please refresh later."); });
})();
