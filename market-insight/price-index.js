/* 한국부동산원 공식 가격지수. 위 실거래 그래프에서 고른 지역의 시·도 지수를 보여 준다.
   실거래 중위값과 단위가 달라 그래프와 표를 따로 둔다. */
(function () {
  "use strict";
  const section = document.getElementById("price-index"), chartBox = document.getElementById("index-chart");
  if (!section || !chartBox) return;
  const $ = id => document.getElementById(id);
  const SALE = "apt_sale_transaction_index", JEONSE = "apt_jeonse_transaction_index";
  const LINES = [{ id: SALE, name: "매매", color: "#257de0" }, { id: JEONSE, name: "전세", color: "#f47230" }];
  // 시장동향의 시·도 코드와 한국부동산원 지역 이름
  const PROVINCE = { "00": "전국", 11: "서울", 12: "전남광주", 26: "부산", 27: "대구", 28: "인천", 30: "대전", 31: "울산", 36: "세종", 41: "경기", 43: "충북", 44: "충남", 47: "경북", 48: "경남", 50: "제주", 51: "강원", 52: "전북" };
  const WIDE = ["전국", "수도권", "지방", "5대광역시", "4대광역시", "7개도"];
  const FIRST = 10, small = matchMedia("(max-width:720px)");
  const change = { series: SALE, group: "sido", months: 1, down: true, expanded: false };
  let data = null, region = "전국", months = 120, auto = false, names = new Map();

  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = n => new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(n);
  const title = path => path.replace(">", " · ");
  const monthName = period => period.slice(0, 4) + "년 " + Number(period.slice(5)) + "월";
  function back(period, count) {
    const [y, m] = period.split("-").map(Number), n = y * 12 + m - 1 - count;
    return Math.floor(n / 12) + "-" + String(n % 12 + 1).padStart(2, "0");
  }
  const valuesOf = (series, path) => data.get(series)?.get(path) || new Map();
  const latestOf = series => [...valuesOf(series, "전국").keys()].sort().pop();
  const press = (selector, test) => document.querySelectorAll(selector).forEach(b => b.setAttribute("aria-pressed", String(test(b.dataset))));

  function renderChart() {
    if (!data) return;
    const lines = LINES.map(line => ({ ...line, values: valuesOf(line.id, region) })).filter(line => line.values.size);
    const now = $("index-now"), name = title(region);
    $("index-title").textContent = name + " 가격지수";
    $("index-region").value = region;
    $("index-follow").textContent = auto ? followText() : "";
    press("#index-period button", d => Number(d.count) === months);
    if (!lines.length) { chartBox.replaceChildren(); now.textContent = "이 지역의 자료가 없습니다."; return; }
    const all = [...new Set(lines.flatMap(line => [...line.values.keys()]))].sort(), last = all[all.length - 1], periods = [];
    const first = months ? back(last, months - 1) : all[0];
    for (let p = last; p >= first && p >= all[0]; p = back(p, 1)) periods.unshift(p);
    const W = Math.max(280, chartBox.clientWidth), H = W < 560 ? 250 : 320, L = 40, R = 46, T = 14, B = 28;
    const shown = lines.flatMap(line => periods.map(p => line.values.get(p)).filter(v => v != null));
    let min = Math.min(...shown), max = Math.max(...shown);
    const step = [1, 2, 5, 10, 20, 50].find(s => (max - min) / s <= 5) || 100;
    min = Math.floor(min / step) * step; max = Math.ceil(max / step) * step; if (min === max) max += step;
    const x = i => L + (periods.length < 2 ? 0 : i * (W - L - R) / (periods.length - 1)), y = v => T + (max - v) * (H - T - B) / (max - min);
    let svg = "";
    for (let v = min; v <= max + .001; v += step) svg += '<line class="grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '"/><text x="' + (L - 8) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + v + '</text>';
    const years = periods.map((p, i) => [p, i]).filter(([p]) => p.endsWith("-01")), every = Math.ceil(years.length / ((W - L - R) / 54));
    years.filter((_, i) => i % every === 0).forEach(([p, i]) => { svg += '<text x="' + x(i) + '" y="' + (H - 8) + '" text-anchor="middle">' + p.slice(0, 4) + '</text>'; });
    lines.forEach(line => {
      let d = "", open = false;
      periods.forEach((p, i) => { const v = line.values.get(p); if (v == null) { open = false; return; } d += (open ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1); open = true; });
      svg += '<path d="' + d + '" fill="none" stroke="' + line.color + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
    });
    const ends = lines.map(line => ({ line, y: y(line.values.get([...line.values.keys()].sort().pop())) })).sort((a, b) => a.y - b.y);
    if (ends.length > 1 && ends[1].y - ends[0].y < 15) { const mid = (ends[0].y + ends[1].y) / 2; ends[0].y = mid - 7.5; ends[1].y = mid + 7.5; }
    ends.forEach(e => { svg += '<circle cx="' + (W - R + 9) + '" cy="' + e.y + '" r="4" fill="' + e.line.color + '"/><text x="' + (W - R + 17) + '" y="' + (e.y + 4) + '" class="name">' + e.line.name + '</text>'; });
    chartBox.innerHTML = '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(name) + ' 매매·전세 가격지수 그래프">' + svg + '<line class="cross" y1="' + T + '" y2="' + (H - B) + '" visibility="hidden"/></svg>';
    const say = i => { now.textContent = monthName(periods[i]) + ": " + lines.map(line => line.name + " " + (line.values.has(periods[i]) ? fmt(line.values.get(periods[i])) : "자료 없음")).join(" · "); };
    const end = periods.length - 1, node = chartBox.firstChild, cross = node.querySelector(".cross");
    say(end);
    const move = event => {
      const i = Math.max(0, Math.min(end, Math.round((event.clientX - node.getBoundingClientRect().left - L) / ((W - L - R) / Math.max(1, end)))));
      cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.setAttribute("visibility", "visible"); say(i);
    };
    node.addEventListener("pointermove", move); node.addEventListener("pointerdown", move);
    node.addEventListener("pointerleave", () => { cross.setAttribute("visibility", "hidden"); say(end); });
  }

  function renderChange() {
    if (!data) return;
    const latest = latestOf(change.series), key = change.months;
    const rows = [...data.get(change.series)].map(([path, values]) => {
      const rate = count => { const now = values.get(latest), before = values.get(back(latest, count)); return now != null && before > 0 ? Math.round((now / before - 1) * 10000) / 100 : null; };
      return { path, 1: rate(1), 3: rate(3), 12: rate(12) };
    });
    const way = v => v === null ? "none" : v > 0 ? "rise" : v < 0 ? "fall" : "flat";
    const cell = v => v === null ? '<td class="flat">자료 없음</td>' : '<td class="' + way(v) + '">' + (v > 0 ? "▲ " : v < 0 ? "▼ " : "") + Math.abs(v).toFixed(2) + '%</td>';
    const line = (r, total) => '<tr' + (total ? ' class="total"' : '') + '><th scope="row"><button type="button" data-region="' + esc(r.path) + '">' + esc(title(r.path)) + '</button></th>' + cell(r[1]) + cell(r[3]) + cell(r[12]) + '</tr>';
    const group = path => WIDE.includes(path) ? "wide" : path.includes(">") ? "sub" : "sido";
    const picked = rows.filter(r => r.path !== "전국" && group(r.path) === change.group).sort((a, b) => {
      if (a[key] === null || b[key] === null) return (a[key] === null) - (b[key] === null);
      return (change.down ? b[key] - a[key] : a[key] - b[key]) || a.path.localeCompare(b.path, "ko");
    });
    const visible = change.expanded || !small.matches || picked.length <= FIRST + 2 ? picked : picked.slice(0, FIRST), national = rows.find(r => r.path === "전국");
    $("change-body").innerHTML = (national ? line(national, true) : "") + visible.map(r => line(r, false)).join("");
    const more = $("change-more"); more.hidden = visible.length === picked.length; more.textContent = picked.length + "곳 모두 보기";
    const count = d => picked.filter(r => way(r[key]) === d).length, span = { 1: "전월", 3: "3개월 전", 12: "1년 전" }[key];
    $("change-summary").textContent = span + "보다 " + (change.series === SALE ? "매매" : "전세") + " 지수가 오른 곳 " + count("rise") + "곳, 내린 곳 " + count("fall") + "곳" + (count("flat") ? ", 그대로인 곳 " + count("flat") + "곳" : "") + (count("none") ? ", 자료 없는 곳 " + count("none") + "곳" : "");
    $("change-month").textContent = monthName(latest) + " 기준 · 한국부동산원 실거래가격지수";
    press("#change-series button", d => d.series === change.series);
    press("#change-group button", d => d.group === change.group);
    document.querySelectorAll(".change-table th[data-months]").forEach(th => { if (Number(th.dataset.months) === key) th.setAttribute("aria-sort", change.down ? "descending" : "ascending"); else th.removeAttribute("aria-sort"); });
  }

  const on = (selector, run) => document.querySelectorAll(selector).forEach(b => b.addEventListener("click", () => run(b)));
  on("#change-series button", b => { change.series = b.dataset.series; renderChange(); });
  on("#change-group button", b => { change.group = b.dataset.group; change.expanded = false; renderChange(); });
  on(".change-table th[data-months] button", b => { const key = Number(b.closest("th").dataset.months); change.down = change.months === key ? !change.down : true; change.months = key; renderChange(); });
  on("#index-period button", b => { months = Number(b.dataset.count); renderChart(); });
  on("#change-more", () => { change.expanded = true; renderChange(); });
  small.addEventListener("change", renderChange);
  function choose(path) { region = path; auto = false; renderChart(); }
  $("index-region").addEventListener("change", event => choose(event.target.value));
  $("change-body").addEventListener("click", event => {
    const button = event.target.closest("[data-region]"); if (!button) return;
    choose(button.dataset.region); section.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  /* 위 그래프에서 지역을 바꾸면 그 지역이 속한 시·도 지수로 바꾼다. */
  const trend = $("regional-trend");
  let code = "";
  function follow() {
    const next = new URLSearchParams(location.search).get("region") || "";
    if (!next || next === code) return;
    code = next;
    const path = PROVINCE[code.slice(0, 2)]; if (!path) return;
    region = path; auto = true;
    picks.forEach(b => b.setAttribute("aria-pressed", String(b.dataset.code.slice(0, 2) === code.slice(0, 2))));
    renderChart();
  }
  function followText() {
    if (code.endsWith("000") || code.startsWith("36")) return "";
    const name = names.get(code);
    return (name ? name + " 지수는 따로 없어 " : "시·군·구 지수는 따로 없어 ") + region + " 전체 지수를 보여 드립니다.";
  }
  new MutationObserver(follow).observe(trend, { childList: true, subtree: true });

  const picks = document.querySelectorAll("#region-pick button"), compare = $("compare-province");
  picks.forEach(b => b.addEventListener("click", () => {
    const prefix = b.dataset.code.slice(0, 2);
    document.dispatchEvent(new CustomEvent("krei-show-region", { detail: b.dataset.code }));
    if (compare && [...compare.options].some(o => o.value === prefix)) { compare.value = prefix; compare.dispatchEvent(new Event("change")); }
  }));

  async function getJson(url) { const r = await fetch(url); if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }
  let started = false;
  function load() {
    if (started) return; started = true;
    Promise.all([getJson("/journal/data/reb/latest-data.json"), getJson("/journal/data/market-series/index.json").catch(() => ({ regions: [] }))]).then(([file, index]) => {
      names = new Map(index.regions.map(r => [r.code, r.name.replace(/시(?=\s*[가-힣]+구$)/, "시 ").replace(/\s+/g, " ").split(" ").slice(1).join(" ") || r.name]));
      data = new Map(LINES.map(line => [line.id, new Map()]));
      (file.records || []).forEach(r => {
        const value = Number(r.value), series = data.get(r.series_id), path = r.region_path || r.region_name;
        if (!series || !path || r.value === "" || !Number.isFinite(value)) return;
        if (!series.has(path)) series.set(path, new Map());
        series.get(path).set(r.period, value);
      });
      const paths = [...new Set([...data.values()].flatMap(series => [...series.keys()]))].sort((a, b) => (b === "전국") - (a === "전국") || a.localeCompare(b, "ko"));
      paths.forEach(path => $("index-region").add(new Option(title(path), path)));
      $("index-collected").textContent = "한국부동산원 자료를 " + file.generated_at + "에 모았습니다.";
      $("index-status").hidden = true; $("index-body").hidden = false; $("price-change").hidden = false;
      renderChart(); renderChange(); width = chartBox.clientWidth;
    }).catch(error => {
      started = false; console.error("KREI price index failed", error);
      $("index-status").textContent = "가격지수를 불러오지 못했습니다. 잠시 후 새로고침해 주세요.";
    });
  }
  let width = 0;
  new ResizeObserver(() => { if (data && chartBox.clientWidth !== width) { width = chartBox.clientWidth; renderChart(); } }).observe(chartBox);

  // 자료가 커서 이 구역에 가까워질 때 불러온다.
  new IntersectionObserver((entries, observer) => { if (entries.some(e => e.isIntersecting)) { observer.disconnect(); load(); } }, { rootMargin: "800px 0px" }).observe(section);

  // 주소로 바로 들어오면 위 그래프가 그려지면서 밀린 만큼 자리를 다시 맞춘다.
  const target = location.hash && document.getElementById(location.hash.slice(1));
  if (target) {
    load();
    const align = () => target.scrollIntoView({ block: "start", behavior: "instant" });
    const watch = new ResizeObserver(align), stop = () => watch.disconnect();
    watch.observe(document.querySelector("main"));
    ["wheel", "touchstart", "keydown", "pointerdown"].forEach(type => addEventListener(type, stop, { once: true, passive: true }));
    setTimeout(stop, 8000);
  }
})();
