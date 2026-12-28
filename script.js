const isEnglish = document.documentElement.lang.startsWith("en");
const year = document.getElementById("year");
if (year) year.textContent = new Date().getFullYear();

// 새 글은 data.js의 배열에 추가합니다. 연구자료와 칼럼은 한 목록으로 보여줍니다.
const safeText = (value = "") => String(value).replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[char]));
const content = window.KRI_CONTENT || {};
const newest = (items = []) => [...items].sort((a, b) => String(b.date).localeCompare(String(a.date)));
const FIRST_ARTICLES = 3;

function renderNotices() {
  const list = document.getElementById("notice-list");
  if (!list) return;
  list.innerHTML = newest(content.notices).map((item) => `
    <article class="notice-item">
      <span class="notice-category">${safeText(item.category)}</span>
      <div class="notice-main"><h3>${item.url ? `<a href="${safeText(item.url)}">${safeText(item.title)}</a>` : safeText(item.title)}</h3><p>${safeText(item.summary)}</p></div>
      <time datetime="${safeText(item.date)}">${safeText(item.date)}</time>
    </article>`).join("");
}

function renderArticles() {
  const list = document.getElementById("resource-list");
  if (!list) return;
  const items = newest([...(content.resources || []), ...(content.columns || [])]).filter((item) => item.url);
  list.innerHTML = items.map((item, index) => `
    <a class="resource-card" href="${safeText(item.url)}"${index >= FIRST_ARTICLES ? " hidden" : ""}><span class="resource-type">${safeText(item.category)}</span>
      <h3>${safeText(item.title)}</h3><p>${safeText(item.summary)}</p></a>`).join("");
  const rest = [...list.children].slice(FIRST_ARTICLES);
  if (!rest.length) return;
  const more = document.createElement("button");
  more.type = "button";
  more.className = "resource-more";
  more.textContent = isEnglish ? `Show ${rest.length} more` : `나머지 ${rest.length}편 더 보기`;
  more.addEventListener("click", () => {
    rest.forEach((card) => { card.hidden = false; });
    more.remove();
    rest[0].focus();
  });
  list.append(more);
}

renderNotices();
renderArticles();
