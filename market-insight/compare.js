/* 시·도 안의 시·군·구를 한 표로 비교한다. 자료는 그래프와 같은 월별 집계를 쓴다. */
(function () {
  "use strict";
  const body = document.getElementById("compare-rows"), select = document.getElementById("compare-province"), note = document.getElementById("compare-month");
  if (!body || !select) return;
  const en = document.documentElement.lang === "en";
  const DATA = "/journal/data/market-series/";
  const heads = [...document.querySelectorAll(".compare-table th[data-key]")];
  const sort = { key: "price", down: true };
  const FIRST = 10;
  let rows = [], expanded = false;
  const more = document.createElement("button");
  more.type = "button"; more.className = "compare-toggle"; more.hidden = true;
  more.addEventListener("click", () => { expanded = true; render(); });
  body.closest(".table-scroll").after(more);
  const get = async name => { const r = await fetch(DATA + name); if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); };
  const show = (value, digits) => value == null ? "—" : new Intl.NumberFormat(en ? "en-US" : "ko-KR", { maximumFractionDigits: digits }).format(value);

  function render() {
    const picked = rows.filter(row => row.code.startsWith(select.value)).sort((a, b) => {
      const x = a[sort.key], y = b[sort.key];
      if (x == null || y == null) return (x == null) - (y == null);
      return sort.down ? y - x : x - y;
    });
    const visible = expanded || picked.length <= FIRST + 2 ? picked : picked.slice(0, FIRST);
    more.hidden = visible.length === picked.length;
    more.textContent = en ? "Show all " + picked.length : picked.length + "곳 모두 보기";
    body.replaceChildren(...visible.map(row => {
      const tr = document.createElement("tr"), name = document.createElement("th"), button = document.createElement("button");
      name.scope = "row"; button.type = "button"; button.textContent = row.name;
      button.addEventListener("click", () => document.dispatchEvent(new CustomEvent("krei-show-region", { detail: row.code })));
      name.append(button);
      tr.append(name, ...[show(row.price, 0), show(row.jeonse, 0), show(row.wolse, 0), show(row.sale, 0)].map(text => { const td = document.createElement("td"); td.textContent = text; return td; }));
      return tr;
    }));
    heads.forEach(th => { if (th.dataset.key === sort.key) th.setAttribute("aria-sort", sort.down ? "descending" : "ascending"); else th.removeAttribute("aria-sort"); });
  }

  Promise.all([get("index.json"), get("recent.json")]).then(([index, recent]) => {
    const common = recent.saleMonths.filter(month => recent.rentMonths.includes(month)), month = common[common.length - 1];
    const s = recent.saleMonths.indexOf(month), r = recent.rentMonths.indexOf(month);
    const provinces = index.provinces.filter(p => Object.keys(recent.regions).some(code => code.startsWith(p.code)));
    rows = Object.entries(recent.regions).map(([code, region]) => {
      const province = provinces.find(p => code.startsWith(p.code)), price = region.price?.[s] ?? null, jeonse = region.jeonse?.[r] ?? null;
      return { code, name: (province ? region.name.replace(province.name, "").trim() || region.name : region.name).replace(/시(?=[가-힣]+구$)/, "시 "), price, jeonse, wolse: region.wolse?.[r] ?? null, sale: region.sale?.[s] ?? null };
    });
    provinces.forEach(p => select.add(new Option(p.name, p.code)));
    note.textContent = en ? "Contracts signed in " + month.slice(0, 4) + "-" + month.slice(4) : month.slice(0, 4) + "년 " + Number(month.slice(4)) + "월 계약 기준";
    select.addEventListener("change", () => { expanded = false; render(); });
    heads.forEach(th => th.querySelector("button").addEventListener("click", () => {
      sort.down = sort.key === th.dataset.key ? !sort.down : true; sort.key = th.dataset.key; render();
    }));
    render();
  }).catch(error => {
    console.error("KREI compare table failed", error);
    note.textContent = en ? "The comparison could not be loaded. Please try again later." : "비교 자료를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.";
  });
})();
