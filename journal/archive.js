(function () {
  "use strict";
  const form = document.getElementById("journal-search");
  const results = document.getElementById("journal-results");
  const count = document.getElementById("journal-count");
  const issues = document.getElementById("journal-issues");
  if (!form || !results || !count || !issues) return;

  const en = document.documentElement.lang === "en";
  const fields = ["q", "year", "month", "section", "region"];
  const normal = (value) => String(value || "").normalize("NFC").toLowerCase();
  let loading = null;
  let request = 0;

  function load() {
    if (!loading) {
      loading = fetch("/journal/data/journal-index.json").then((response) => {
        if (!response.ok) throw new Error(String(response.status));
        return response.json();
      });
      loading.catch(() => { loading = null; });
    }
    return loading;
  }

  function element(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  }

  function row(article, sections) {
    const li = document.createElement("li");
    const link = element("a", en ? article.title_en : article.title);
    link.href = article.url;
    li.append(element("small", `${en ? article.issue_en : article.issue_ko} · ${sections[article.section][en ? "en" : "ko"]}`), link);
    if (!en) li.append(element("p", article.summary));
    return li;
  }

  async function search() {
    const current = ++request;
    const want = Object.fromEntries(fields.map((name) => [name, form.elements[name].value.trim()]));
    if (!fields.some((name) => want[name])) {
      results.replaceChildren();
      count.textContent = "";
      issues.hidden = false;
      return;
    }
    try {
      const data = await load();
      if (current !== request) return;
      const words = normal(want.q).split(/\s+/).filter(Boolean);
      const found = data.articles.filter((article) => {
        if (want.year && article.issue.slice(0, 4) !== want.year) return false;
        if (want.month && article.issue.slice(5) !== want.month) return false;
        if (want.section && article.section !== want.section) return false;
        if (want.region && !article.regions.includes(want.region)) return false;
        const text = normal([article.title, article.title_en, article.summary, article.regions.join(" "), article.text].join(" "));
        return words.every((word) => text.includes(word));
      });
      const inTitle = (article) => words.length && words.every((word) => normal(`${article.title} ${article.title_en}`).includes(word)) ? 1 : 0;
      found.sort((a, b) => inTitle(b) - inTitle(a));
      results.replaceChildren(...found.map((article) => row(article, data.sections)));
      count.textContent = found.length
        ? (en ? `${found.length} article${found.length > 1 ? "s" : ""} found` : `검색 결과 ${found.length}편`)
        : (en ? "No articles match. Try fewer conditions." : "검색 조건에 해당하는 논고가 없습니다. 조건을 조정해 주십시오.");
      issues.hidden = true;
    } catch (error) {
      if (current !== request) return;
      results.replaceChildren();
      count.textContent = en ? "Search is unavailable. Browse the issues below." : "검색 자료를 불러오지 못했습니다. 아래 발행호 목록을 이용해 주십시오.";
      issues.hidden = false;
    }
  }

  form.hidden = false;
  form.addEventListener("submit", (event) => { event.preventDefault(); search(); });
  form.addEventListener("input", search);
  form.addEventListener("reset", () => setTimeout(search));
  search();
})();
