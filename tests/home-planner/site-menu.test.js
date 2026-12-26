"use strict";
// 연구회 홈페이지와 청약 인사이트 앱이 같은 메뉴를 쓰는지, 메뉴가 가리키는 페이지가 모두 있는지 확인한다.
const fs = require("fs"), path = require("path"), root = path.join(__dirname, "../..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const APP = "https://krei-subscription-insight.vercel.app", HOME = "https://kreinstitute.github.io", DIR = "apps/subscription-insight/";
const errors = [];
const source = read("navigation.js");
if (source !== read(DIR + "site-menu.js")) errors.push("navigation.js와 apps/subscription-insight/site-menu.js가 다르다. navigation.js를 그대로 복사한다.");
const found = source.match(/const MENU = (\{[\s\S]*?\n {2}\});/);
if (!found) throw new Error("메뉴 목록 없음");
const menu = JSON.parse(found[1]);
const links = (lang) => menu[lang].flatMap(([, items]) => items.map((i) => i[1]));
for (const lang of ["ko", "en"]) for (const href of links(lang)) {
  const url = new URL(href, HOME), p = url.pathname, base = url.origin === APP ? DIR : "";
  if (!fs.existsSync(path.join(root, base, p.endsWith("/") ? p + "index.html" : p))) errors.push("없는 페이지: " + href);
}
for (const dir of ["", "en/"]) for (const f of fs.readdirSync(path.join(root, DIR, dir)).filter((x) => x.endsWith(".html"))) {
  const html = read(DIR + dir + f), name = dir + f;
  if (f === "index.html") {
    // 청약 인사이트 첫 화면은 자체 메뉴를 쓰고, 다른 페이지로는 '연구회 홈' 버튼으로만 이동한다.
    if (html.includes("site-menu.js")) errors.push("첫 화면에는 전체 메뉴를 넣지 않는다: " + name);
    if (!html.includes("header-home-link")) errors.push("연구회 홈 버튼 없음: " + name);
    continue;
  }
  if (!html.includes('site-menu.js" data-home="' + HOME + '"') || !html.includes("site-header.css") || !html.includes('class="main-nav"')) errors.push("홈과 같은 메뉴 없음: " + name);
  for (const href of links(dir ? "en" : "ko")) if (!html.includes('href="' + (href.startsWith("/") ? HOME + href : href) + '"')) errors.push(name + " 기본 메뉴에 없음: " + href);
}
if (errors.length) { errors.forEach((e) => console.error(e)); process.exitCode = 1; } else console.log("메뉴 확인 완료");
