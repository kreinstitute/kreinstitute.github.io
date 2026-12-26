#!/usr/bin/env python3
"""Build the KREI JOURNAL web pages from journal/issues/<YYYY-MM>/issue.json.

issue.json is the single source for the web pages (and later for the PDF).
Run `build_journal_site.py` to write the pages, or `--check` to fail when the
committed pages no longer match their source. Uses only the standard library.
"""
import argparse
import html
import json
import re
import sys
from datetime import datetime, timedelta, timezone
from email.utils import format_datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SITE = "https://kreinstitute.github.io"
STATUSES = {"DRAFT", "REVIEW", "PUBLISHED", "ARCHIVED"}
SECTIONS = [
    ("national", "01", "National Market Review", "전국 아파트 매매 동향", "매매가격과 거래량, 임대차, 공급 및 금융 여건을 공식 통계에 근거해 분석한다."),
    ("regional", "02", "Regional Focus", "이달의 지역분석", "주요 지역을 선정하여 가격·거래·공급·인구 구조를 심층 분석한다."),
    ("news", "03", "Real Estate News", "이달의 주요 부동산 뉴스", "원문과 보도일이 확인된 주요 현안을 선별하고 연구회의 논평을 더한다."),
    ("policy", "04", "Policy & Regulation", "달라지는 부동산 정책과 제도", "정책의 발표일과 시행일, 확정 여부를 구분하여 제도 변화의 영향을 검토한다."),
    ("history", "05", "Real Estate & History", "부동산과 역사", "도시와 주거, 토지제도의 형성 과정을 역사적 관점에서 고찰한다."),
    ("life", "06", "KREI Life & Insight", "생활과 관점", "주거와 자산에 관한 실용적 논점과 단상을 수록한다."),
]
SECTION = {s[0]: s for s in SECTIONS}
SECTION["publisher"] = ("publisher", "", "Publisher's Note", "발행인의 글", "")
SECTION["reference"] = ("reference", "", "Data Sources & References", "자료와 방법론", "")
ORDER = ["publisher"] + [s[0] for s in SECTIONS] + ["reference"]
E_ = html.escape
FONTS = '<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;600;700;800&amp;family=Playfair+Display:wght@700&amp;display=swap" rel="stylesheet">'

HEADER = {"ko": r'''<div class="topline"></div>
  <header class="site-header">
    <div class="container header-inner">
      <a class="brand" href="/"><span class="brand-mark">K<span>R</span>I</span><span class="brand-copy"><strong>한국부동산투자연구회</strong><small>KOREA REAL ESTATE INVESTMENT RESEARCH INSTITUTE</small></span></a>
            <button class="menu-toggle" aria-label="메뉴 열기" aria-expanded="false"><span></span><span></span><span></span></button>
<nav class="main-nav" aria-label="주요 메뉴">
        <details class="nav-group" name="krei-navigation"><summary>연구회 소개<span class="nav-chevron" aria-hidden="true"></span></summary><div class="nav-panel"><a href="/#about">연구회 소개</a><a href="/#research">연구 분야</a><a href="/#activities">주요 활동</a><a href="/#contact">문의하기</a></div></details>
        <details class="nav-group" name="krei-navigation"><summary>연구·자료<span class="nav-chevron" aria-hidden="true"></span></summary><div class="nav-panel"><a href="/#notices">공지사항</a><a href="/#library">연구자료실</a><a href="/#columns">인사이트·칼럼</a></div></details>
        <details class="nav-group" name="krei-navigation"><summary>부동산 데이터<span class="nav-chevron" aria-hidden="true"></span></summary><div class="nav-panel"><a href="https://krei-subscription-insight.vercel.app/">청약 인사이트</a><a href="https://krei-subscription-insight.vercel.app/planner.html">내 집 마련 설계</a><a href="https://krei-subscription-insight.vercel.app/map.html">부동산 지도·투자 계산기</a><a href="/market-insight/">지역별 시장동향</a><a href="/journal/price-indices.html">아파트 가격지수</a><a href="/journal/data-pipeline.html">데이터 수집 현황</a><a href="/journal/data-sources.html">데이터 출처 안내</a></div></details>
        <details class="nav-group" name="krei-navigation"><summary>간행물<span class="nav-chevron" aria-hidden="true"></span></summary><div class="nav-panel"><a href="/journal/">KREI 저널</a><a href="/journal/#archive">지난 호 보기</a></div></details>
        <details class="nav-group" name="krei-navigation"><summary>회원·참여<span class="nav-chevron" aria-hidden="true"></span></summary><div class="nav-panel"><a href="https://krei-subscription-insight.vercel.app/member.html">회원가입·로그인</a><a href="/#membership">회원 안내</a></div></details>
      </nav>
    </div>
  </header>''', "en": r'''<div class="topline"></div>
  <header class="site-header">
    <div class="container header-inner">
      <a class="brand" href="/en/"><span class="brand-mark">K<span>R</span>I</span><span class="brand-copy"><strong>Korea Real Estate Investment Research Institute</strong><small>KREI · THINK · RESEARCH · SHARE</small></span></a>
            <button class="menu-toggle" aria-label="Open menu" aria-expanded="false"><span></span><span></span><span></span></button>
<nav class="main-nav" aria-label="Main menu">
        <details class="nav-group" name="krei-navigation"><summary>About<span class="nav-chevron" aria-hidden="true"></span></summary><div class="nav-panel"><a href="/en/#about">About the Institute</a><a href="/en/#research">Research Areas</a><a href="/en/#contact">Contact</a></div></details>
        <details class="nav-group" name="krei-navigation"><summary>Research<span class="nav-chevron" aria-hidden="true"></span></summary><div class="nav-panel"><a href="/en/#notices">Notices</a><a href="/en/#library">Research Library</a><a href="/en/#columns">Insights &amp; Columns</a></div></details>
        <details class="nav-group" name="krei-navigation"><summary>Real Estate Data<span class="nav-chevron" aria-hidden="true"></span></summary><div class="nav-panel"><a href="https://krei-subscription-insight.vercel.app/en/">Subscription Insight</a><a href="https://krei-subscription-insight.vercel.app/planner.html">Home Planner (Korean)</a><a href="https://krei-subscription-insight.vercel.app/map.html">Property Map (Korean)</a><a href="/market-insight/en/">Regional Market Trends</a><a href="/journal/price-indices.html">Price Indices (Korean)</a><a href="/journal/data-pipeline.html">Data Collection Status (Korean)</a><a href="/journal/data-sources.html">Data Sources (Korean)</a></div></details>
        <details class="nav-group" name="krei-navigation"><summary>Publications<span class="nav-chevron" aria-hidden="true"></span></summary><div class="nav-panel"><a href="/journal/en/">KREI JOURNAL</a><a href="/journal/en/#archive">Issue Archive</a></div></details>
        <details class="nav-group" name="krei-navigation"><summary>Membership<span class="nav-chevron" aria-hidden="true"></span></summary><div class="nav-panel"><a href="https://krei-subscription-insight.vercel.app/en/member.html">Sign up · Log in</a><a href="/en/#membership">Membership Guide</a></div></details>
      </nav>
    </div>
  </header>'''}
FOOTER = {"ko": r'''<footer class="site-footer"><div class="container footer-main"><a class="brand footer-brand" href="/"><span class="brand-mark">K<span>R</span>I</span><span class="brand-copy"><strong>한국부동산투자연구회</strong><small>KOREA REAL ESTATE INVESTMENT RESEARCH INSTITUTE</small></span></a><p>KREI 저널 · 월간 부동산 연구 간행물</p></div><div class="container footer-bottom"><span>© <span id="year"></span> KREI. ALL RIGHTS RESERVED.</span><span>본 간행물은 일반 정보 제공 목적이며 개별 투자 권유가 아닙니다.</span></div><nav class="language-switch-bottom" aria-label="Language selection"><span class="language-caption">LANGUAGE</span><a href="/journal/" lang="ko" aria-current="page">한국어</a><span class="separator" aria-hidden="true">|</span><a href="/journal/en/" lang="en">English</a></nav>
</footer>''', "en": r'''<footer class="site-footer"><div class="container footer-main"><a class="brand footer-brand" href="/en/"><span class="brand-mark">K<span>R</span>I</span><span class="brand-copy"><strong>Korea Real Estate Investment Research Institute</strong><small>KREI · THINK · RESEARCH · SHARE</small></span></a><p>KREI JOURNAL · Monthly Real Estate Research Publication</p></div><div class="container footer-bottom"><span>© <span id="year"></span> KREI. ALL RIGHTS RESERVED.</span><span>This publication is for general information only and does not constitute individual investment advice.</span></div><nav class="language-switch-bottom" aria-label="Language selection"><span class="language-caption">LANGUAGE</span><a href="/journal/" lang="ko">한국어</a><span class="separator" aria-hidden="true">|</span><a href="/journal/en/" lang="en" aria-current="page">English</a></nav>
</footer>'''}


class IssueError(ValueError):
    pass


def need(ok, message):
    if not ok:
        raise IssueError(message)


# ---------- loading and validation ----------
def load_issue(folder):
    issue = json.loads((folder / "issue.json").read_text(encoding="utf-8"))
    issue["source_list"] = json.loads((folder / issue["sources"]).read_text(encoding="utf-8"))["sources"]
    issue["metric_data"] = json.loads((folder / issue["metrics"]).read_text(encoding="utf-8"))
    validate(issue, folder)
    issue["articles"].sort(key=lambda a: ORDER.index(a["section"]))
    return issue


def validate(issue, folder):
    key = issue["issue"]
    need(re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", key) and key == folder.name, f"{key}: issue must match its folder name")
    need(issue["status"] in STATUSES, f"{key}: unknown status")
    need(issue["status"] != "DRAFT", f"{key}: drafts must not be stored in this public repository")
    need(issue["status"] != "REVIEW" or issue.get("public_review") is True, f"{key}: a REVIEW issue needs public_review: true")
    if issue["status"] in ("PUBLISHED", "ARCHIVED"):
        need(re.fullmatch(r"\d{4}-\d{2}-\d{2}", issue["published_at"]), f"{key}: published_at is required")
    need((folder / issue["pdf"]).exists(), f"{key}: PDF is missing")
    for source in issue["source_list"]:
        need(str(source.get("url", "")).startswith("https://"), f"{key}: source without https URL")
    slugs = set()
    for a in issue["articles"]:
        name = f"{key}/{a.get('slug')}"
        need(re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", a["slug"]) and a["slug"] != "index" and a["slug"] not in slugs, f"{name}: bad or repeated slug")
        slugs.add(a["slug"])
        need(a["section"] in SECTION, f"{name}: unknown section")
        need(all(isinstance(n, int) and 1 <= n <= len(issue["source_list"]) for n in a["sources"]), f"{name}: unknown source number")
        need(a["section"] not in ("news", "policy") or a["sources"], f"{name}: news and policy need a source")
        if a["section"] == "news":
            need(all(a.get("news", {}).get(k) for k in ("publisher", "reported_at", "comment")), f"{name}: news needs publisher, reported_at and comment")
        if a["section"] == "policy":
            need(all(a.get("policy", {}).get(k) for k in ("announced", "effective", "status", "scope")), f"{name}: policy needs announced, effective, status and scope")
        need(not a.get("quote") or a["quote"] in a["body"], f"{name}: quote is not in the body")
        for tag in re.findall(r"\[\[CHART:([A-Z]+)\]\]", a["body"]):
            need(tag in issue["charts"], f"{name}: chart {tag} is not defined")
            chart = issue["charts"][tag]
            line_data(issue, chart) if "line_from" in chart else chart_rows(issue, chart)
    need(not issue["articles"] or issue["cover_story"] in slugs, f"{key}: cover_story is not an article")


# ---------- charts ----------
def metric(issue, path):
    value = issue["metric_data"]
    for part in path.split("."):
        need(isinstance(value, dict) and part in value, f"{issue['issue']}: metric {path} is missing")
        value = value[part]
    return value


def chart_rows(issue, chart):
    if "rows_from" in chart:
        rows = [(r[chart["label_key"]], r[chart["value_key"]]) for r in metric(issue, chart["rows_from"])]
        if chart.get("sort"):
            rows.sort(key=lambda r: -r[1])
        return [("", rows)]
    return [(g.get("name", ""), [(label, metric(issue, path)) for label, path in g["rows"]]) for g in chart["groups"]]


def number(value, chart):
    text = f"{abs(value):,.{chart.get('decimals', 0)}f}"
    sign = "-" if value < 0 else "+" if chart.get("signed") and value > 0 else ""
    return sign + text + chart["unit"]


def line_data(issue, chart):
    data = metric(issue, chart["line_from"])
    need(data["series"] and all(len(v) == len(data["periods"]) for v in data["series"].values()), f"{issue['issue']}: line chart series and periods differ in length")
    return data["periods"], data["series"]


def render_line(issue, chart):
    """Line chart as inline SVG. Every line is named at its right end and has its own dash pattern."""
    periods, series = line_data(issue, chart)
    top = -(-max(max(v) for v in series.values()) // 20) * 20
    left, right, height = 38, 600, 270
    x = lambda n: left + (right - left) * n / (len(periods) - 1)
    y = lambda v: 12 + (height - 12) * (1 - v / top)
    out = [f'<figure class="mz-chart mz-line"><figcaption><strong>{E_(chart["title"])}</strong><span>{E_(chart["basis"])}</span></figcaption>',
           f'<svg viewBox="0 0 690 300" role="img" aria-label="{E_(chart["title"])}">']
    for v in range(0, int(top) + 1, 20):
        out.append(f'<line class="grid" x1="{left}" x2="{right}" y1="{y(v):.1f}" y2="{y(v):.1f}"/><text x="{left - 8}" y="{y(v) + 4:.1f}" text-anchor="end">{v}</text>')
    for n, p in enumerate(periods):
        if p.endswith("-01") and int(p[:4]) % 4 == 2:
            out.append(f'<text x="{x(n):.1f}" y="{height + 22}" text-anchor="{"start" if n == 0 else "middle"}">{p[:4]}</text>')
    ends = sorted(((y(v[-1]), k) for k, v in series.items()))
    labels, last = {}, -99
    for pos, k in ends:
        last = max(pos, last + 17)
        labels[k] = last
    shift = max(0, last - height + 4)
    for n, (k, v) in enumerate(series.items()):
        out.append(f'<polyline class="s{n + 1}" points="{" ".join(f"{x(i):.1f},{y(w):.1f}" for i, w in enumerate(v))}"/>')
        out.append(f'<text class="name" x="{right + 8}" y="{labels[k] - shift + 4:.1f}">{E_(k)} {number(v[-1], chart)}</text>')
    out.append(f'</svg><p class="mz-source">자료: {E_(chart["source"])}</p></figure>')
    return "".join(out)


def render_chart(issue, tag):
    chart = issue["charts"][tag]
    if "line_from" in chart:
        return render_line(issue, chart)
    groups = chart_rows(issue, chart)
    values = [v for _, rows in groups for _, v in rows]
    top, low = max(0, *values), min(0, *values)
    span = (chart.get("max") and metric(issue, chart["max"]) or top) - low or 1
    zero = -low / span * 100
    out = [f'<figure class="mz-chart"><figcaption><strong>{E_(chart["title"])}</strong><span>{E_(chart["basis"])}</span></figcaption>']
    for name, rows in groups:
        out.append("<table>" + (f"<caption>{E_(name)}</caption>" if name else "") + "<tbody>")
        for label, value in rows:
            width = abs(value) / span * 100
            left = zero if value >= 0 else zero - width
            down = " down" if value < 0 else ""
            out.append(f'<tr><th scope="row">{E_(label)}</th><td class="mz-track" aria-hidden="true"><span class="mz-plot"><i class="mz-zero" style="left:{zero:.2f}%"></i><i class="mz-bar{down}" style="left:{left:.2f}%;width:{width:.2f}%"></i></span></td><td class="mz-value">{number(value, chart)}</td></tr>')
        out.append("</tbody></table>")
    out.append(f'<p class="mz-source">자료: {E_(chart["source"])}</p></figure>')
    return "".join(out)


# ---------- manuscript markup ----------
def inline(text):
    text = E_(text, quote=False)
    text = re.sub(r"`([^`]+)`", r"<code>\1</code>", text)
    return re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", text)


def render_body(issue, text):
    out, lines, i = [], text.split("\n"), 0
    while i < len(lines):
        line = lines[i].strip()
        chart = re.fullmatch(r"\[\[CHART:([A-Z]+)\]\]", line)
        if not line:
            i += 1
        elif chart:
            out.append(render_chart(issue, chart.group(1)))
            i += 1
        elif line.startswith("### "):
            out.append(f"<h2>{inline(line[4:])}</h2>")
            i += 1
        elif line.startswith("|"):
            rows = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                rows.append([c.strip() for c in lines[i].strip().strip("|").split("|")])
                i += 1
            num = ' class="num"'
            right = [c.endswith(":") for c in rows[1]]
            cell = lambda tag, c, n: f'<{tag}{num if right[n] else ""}>{inline(c)}</{tag}>'
            out.append('<div class="mz-table" tabindex="0"><table><thead><tr>' + "".join(cell("th", c, n) for n, c in enumerate(rows[0])) + "</tr></thead><tbody>"
                       + "".join("<tr>" + "".join(cell("td", c, n) for n, c in enumerate(r)) + "</tr>" for r in rows[2:]) + "</tbody></table></div>")
        elif re.match(r"(- |\d+\. )", line):
            tag = "ul" if line.startswith("- ") else "ol"
            items = []
            while i < len(lines) and re.match(r"- " if tag == "ul" else r"\d+\. ", lines[i].strip()):
                items.append("<li>" + inline(re.sub(r"^(- |\d+\. )", "", lines[i].strip())) + "</li>")
                i += 1
            out.append(f"<{tag}>" + "".join(items) + f"</{tag}>")
        else:
            out.append(f"<p>{inline(line)}</p>")
            i += 1
    return "\n".join(out)


def plain(text):
    text = re.sub(r"\[\[CHART:[A-Z]+\]\]|^\|[-:| ]+\|$|[`*#]", " ", text, flags=re.M)
    return re.sub(r"[\s|]+", " ", text).strip()


# ---------- shared pieces ----------
def month_label(issue, lang="ko"):
    year, month = issue["issue"].split("-")
    names = "January February March April May June July August September October November December".split()
    return f"{year}년 {int(month)}월호" if lang == "ko" else f"{names[int(month) - 1]} {year}"


def status_label(issue, lang="ko"):
    if issue["status"] == "REVIEW":
        return "편집 검토본" if lang == "ko" else "Editorial review draft"
    if lang == "ko":
        return f"{issue['published_at'].replace('-', '.')} 발행"
    return f"Published {issue['published_at']}"


def issue_url(issue):
    return f"/journal/issues/{issue['issue']}/"


def article_url(issue, a):
    return f"{issue_url(issue)}{a['slug']}.html"


def cover(issue, tag="div", lang="ko"):
    """Typographic cover. The facade is a drawing, not data."""
    seed = int(issue["issue"].replace("-", ""))
    towers, x, lit_class = [], 0, ' class="lit"'
    for n, (width, floors) in enumerate([(3, 9), (4, 15), (2, 11), (5, 19), (3, 13), (4, 7)]):
        for floor in range(floors):
            for bay in range(width):
                lit = (seed + n * 7 + floor * 5 + bay * 11) % 13 == 0
                towers.append(f'<rect x="{x + bay * 13}" y="{250 - floor * 13}" width="8" height="8"{lit_class if lit else ""}/>')
        x += width * 13 + 8
    lines = "<br>".join(E_(t) for t in issue["title_lines"])
    return (f'<{tag} class="mz-cover"><span class="mz-cover-top"><b>{"KREI 저널" if lang == "ko" else "KREI JOURNAL"}</b><small>{"월간 부동산 연구지" if lang == "ko" else "THE REAL ESTATE REVIEW"}</small></span>'
            f'<span class="mz-cover-title">{lines}</span>'
            f'<svg viewBox="0 0 {x - 8} 260" aria-hidden="true">{"".join(towers)}</svg>'
            f'<span class="mz-cover-foot"><span>{E_(issue["edition"] if lang == "ko" else issue.get("edition_en", issue["edition"]))}</span><span>{issue["issue"].replace("-", ".")}</span></span></{tag}>')


def page(lang, title, desc, path, body, *, og_type="article", image=None, robots="", alternates=False, script=""):
    url = SITE + path
    alt = (f'<link rel="alternate" hreflang="ko" href="{SITE}/journal/">\n<link rel="alternate" hreflang="en" href="{SITE}/journal/en/">\n<link rel="alternate" type="application/rss+xml" title="KREI 저널 RSS" href="{SITE}/journal/rss.xml">\n' if alternates else "")
    img = f'<meta property="og:image" content="{SITE}{image}">\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n' if image else ""
    return f'''<!doctype html>
<html lang="{lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#14283f">
<!-- Generated by journal/scripts/build_journal_site.py. Edit issue.json, not this file. -->
<title>{E_(title)}</title>
<meta name="description" content="{E_(desc)}">
{robots}<link rel="canonical" href="{url}">
{alt}<meta property="og:type" content="{og_type}">
<meta property="og:site_name" content="한국부동산투자연구회 | KREI">
<meta property="og:title" content="{E_(title)}">
<meta property="og:description" content="{E_(desc)}">
<meta property="og:url" content="{url}">
<meta property="og:locale" content="{'ko_KR' if lang == 'ko' else 'en_US'}">
{img}<meta name="twitter:card" content="{'summary_large_image' if image else 'summary'}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
{FONTS}
<link rel="stylesheet" href="/style.css">
<link rel="stylesheet" href="/journal/magazine.css">
</head>
<body class="mz">
{HEADER[lang]}
{body}
{FOOTER[lang]}
<script>document.getElementById("year").textContent = new Date().getFullYear();</script>
<script src="/navigation.js" defer></script>{script}
</body>
</html>
'''


def og_image(issue):
    return f"{issue_url(issue)}og.png" if (ROOT / "journal/issues" / issue["issue"] / "og.png").exists() else None


def review_note(issue):
    if issue["status"] != "REVIEW":
        return ""
    return ('<p class="mz-review"><strong>편집 검토본</strong> 운영진의 최종 승인을 거치지 않은 원고로, 인용 및 투자 판단의 근거로 활용할 수 없다. '
            f'<span>자료 기준일 {issue["as_of"].replace("-", ".")}</span></p>')


def source_items(issue, numbers):
    out = []
    for n in numbers:
        s = issue["source_list"][n - 1]
        date = f', {s["published_at"].replace("-", ".")} 발표' if s.get("published_at") else ""
        out.append(f'<li><a href="{E_(s["url"])}" target="_blank" rel="noopener noreferrer">{E_(s["publisher"])}, 「{E_(s["title"])}」</a>'
                   f'<span>{E_(s["reference_period"])}{date}. {s["collected_at"].replace("-", ".")} 확인</span></li>')
    return "".join(out)


# ---------- pages ----------
def article_page(issue, position):
    a = issue["articles"][position]
    _, num, _, ko, _ = SECTION[a["section"]]
    regions = f'<div><dt>지역</dt><dd>{E_(", ".join(a["regions"]))}</dd></div>' if a["regions"] else ""
    extra = ""
    if a.get("policy"):
        p = a["policy"]
        rows = [("발표일", p["announced"].replace("-", ".")), ("적용 시기", p["effective"]), ("상태", p["status"]), ("적용 대상", p["scope"]), ("미확정 사항", p.get("pending", ""))]
        extra = ('<table class="mz-facts"><tbody>' + "".join(f'<tr><th scope="row">{k}</th><td>{E_(v)}</td></tr>' for k, v in rows if v)
                 + f'</tbody></table><p class="mz-source">{E_(p.get("as_of", issue["as_of"]).replace("-", "."))} 기준</p>')
    if a.get("news"):
        n = a["news"]
        extra = f'<p class="mz-source">{E_(n["publisher"])}, {E_(n["reported_at"].replace("-", "."))} 보도</p>'
    comment = f'<aside class="mz-comment"><h2>KREI 해설</h2><p>{inline(a["news"]["comment"])}</p></aside>' if a.get("news") else ""
    sources = f'<section class="mz-refs"><h2>참고자료 및 출처</h2><ol>{source_items(issue, a["sources"])}</ol></section>' if a["sources"] else ""
    links = []
    for step, label in ((-1, "이전 논고"), (1, "다음 논고")):
        if 0 <= position + step < len(issue["articles"]):
            o = issue["articles"][position + step]
            links.append(f'<a class="{"prev" if step < 0 else "next"}" href="{article_url(issue, o)}"><small>{label}</small>{E_(o["title"])}</a>')
    body = f'''<main class="mz-article">
<header class="mz-article-head">
<p class="mz-crumb"><a href="/journal/">KREI 저널</a><a href="{issue_url(issue)}">{month_label(issue)}</a></p>
<p class="mz-label">{f"<b>{num}</b>" if num else ""}<span>{E_(ko)}</span></p>
<h1>{E_(a["title"])}</h1>
<p class="mz-dek">{E_(a["dek"])}</p>
<p class="mz-standfirst">{E_(a["summary"])}</p>
<dl class="mz-meta"><div><dt>집필</dt><dd>한국부동산투자연구회 편집부</dd></div><div><dt>자료 기준일</dt><dd>{issue["as_of"].replace("-", ".")}</dd></div>{regions}</dl>
{review_note(issue)}</header>
<div class="mz-prose">
{extra}
{render_body(issue, a["body"])}
{comment}</div>
{sources}
<nav class="mz-pager" aria-label="본 호의 다른 논고">{"".join(links)}</nav>
<p class="mz-disclaimer">본고는 일반적인 시장 정보와 통계 해설을 제공하며, 특정 부동산 또는 금융상품의 거래를 권유하지 않는다. <a href="{issue_url(issue)}#disclaimer">면책 및 편집 안내</a></p>
</main>'''
    robots = '<meta name="robots" content="noindex">\n' if issue["status"] == "REVIEW" else ""
    return page("ko", f'{a["title"]} | KREI 저널 {month_label(issue)}', a["summary"], article_url(issue, a), body, image=og_image(issue), robots=robots)


def figures(issue):
    return '<dl class="mz-figures">' + "".join(f'<div><dt>{E_(f["label"])}<small>{E_(f["basis"])}</small></dt><dd>{E_(f["value"])}</dd></div>' for f in issue["key_figures"]) + "</dl>"


def toc(issue):
    out = []
    for key in ORDER:
        _, num, _, ko, about = SECTION[key]
        items = [a for a in issue["articles"] if a["section"] == key]
        if not items and not num:
            continue
        rows = "".join(f'<li><a href="{article_url(issue, a)}"><strong>{E_(a["title"])}</strong><span>{E_(a["summary"])}</span></a></li>' for a in items)
        rows = f"<ul>{rows}</ul>" if rows else f'<p class="mz-pending">{E_(about)} 해당 원고는 편집 중이다.</p>'
        out.append(f'<section id="{key}"><h2>{f"<b>{num}</b>" if num else ""}<span>{E_(ko)}</span></h2>{rows}</section>')
    return "".join(out)


def buttons(issue, lang="ko", read=True):
    base = issue_url(issue)
    ko = lang == "ko"
    first = f'<a class="mz-button" href="{base}">{"본문 열람" if ko else "Read the issue"}</a>' if read else ""
    return (f'<p class="mz-actions">{first}<a class="mz-button{" ghost" if read else ""}" href="{base}{issue["pdf"]}" target="_blank" rel="noopener">{"PDF 열람" if ko else "Open PDF"}</a>'
            f'<a class="mz-button ghost" href="{base}{issue["pdf"]}" download>{"PDF 내려받기" if ko else "Download PDF"}</a></p>')


def issue_page(issue):
    base = issue_url(issue)
    pdf = base + issue["pdf"]
    paragraphs = render_body(issue, issue["preface"])
    body = f'''<main class="mz-issue">
<header class="mz-issue-head">{cover(issue)}
<div><p class="mz-crumb"><a href="/journal/">KREI 저널</a></p>
<p class="mz-issue-no">{E_(issue["edition"])} · {month_label(issue)} · {E_(issue["edition_label"])}</p>
<h1>{"<br>".join(E_(t) for t in issue["title_lines"])}</h1>
<p class="mz-standfirst">{E_(issue["summary"])}</p>
{buttons(issue, read=False)}
{review_note(issue)}</div></header>
{figures(issue)}
<div class="mz-issue-body"><div class="mz-toc" id="contents">{toc(issue)}</div>
<aside class="mz-side"><h2>일러두기</h2>{paragraphs}
<h2>자료</h2><ul><li><a href="{base}{issue["metrics"]}">분석 지표 데이터(JSON)</a></li><li><a href="{base}{issue["sources"]}">출처와 방법론(JSON)</a></li></ul>
<p>PDF는 웹 게재본과 같은 원고로 제작한다.</p></aside></div>
<details class="mz-pdf"><summary>PDF 미리보기</summary><object data="{pdf}#view=FitH" type="application/pdf" aria-label="KREI 저널 {E_(issue["edition"])} PDF"><p>이 기기에서는 미리보기가 지원되지 않는다. <a href="{pdf}">PDF 열기</a></p></object></details>
<section class="mz-refs" id="sources"><h2>참고자료 및 출처</h2><ol>{source_items(issue, range(1, len(issue["source_list"]) + 1))}</ol></section>
<section class="mz-refs" id="disclaimer"><h2>면책 및 편집 안내</h2>{render_body(issue, issue["disclaimer"])}</section>
</main>'''
    return page("ko", f'{issue["title"]} | KREI 저널 {month_label(issue)}', issue["summary"], base, body, image=og_image(issue))


TEXT = {
    "ko": dict(title="KREI 저널 | 한국부동산투자연구회", desc="한국부동산투자연구회가 발간하는 월간 부동산 연구 저널. 주택시장 분석과 정책 해설, 부동산의 역사를 다룬다.",
               slogan="부동산 시장을 읽고, 자산의 방향을 생각하다.", left="월간 · 매월 10일 발간 예정", right="무료 공개", latest="최신호", cover="커버스토리", pending="해당 원고는 편집 중이다.",
               archive="발행호 및 논고 검색", archive_lead="발행 연월, 섹션, 지역, 핵심어를 기준으로 전체 발행호의 논고를 검색할 수 있다.", year="연도", month="월", section="섹션", region="지역", keyword="핵심어", all="전체", reset="초기화",
               issue="호", web="본문 열람", pdf="PDF", about="근거에 기반한 부동산 시장 연구", more="전체 목차",
               about_body=["KREI 저널은 전국 주택시장과 정책의 변화를 실증 자료에 근거해 분석하고, 부동산과 도시의 역사를 함께 고찰하는 월간 연구 간행물이다.", "전문적 분석을 명료하게 전달하는 것을 지향하며, 모든 자료에 기준 시점과 출처를 명시한다."],
               rules=[("공식 출처 우선", "정부와 공공기관이 공표한 1차 자료를 우선적으로 활용한다."), ("기준 시점 명시", "통계의 기준일과 공표일, 잠정치와 확정치를 구분하여 표기한다."), ("편집진의 최종 검수", "AI는 조사와 초안 작성을 보조하며, 최종 검수는 운영진이 담당한다.")]),
    "en": dict(title="KREI JOURNAL | Korea Real Estate Investment Research Institute", desc="KREI JOURNAL is the monthly real estate review of the Korea Real Estate Investment Research Institute.",
               slogan="Reading the property market, considering the direction of assets.", left="Monthly · Planned for the 10th", right="Free to read", latest="Latest issue", cover="Cover story", pending="In preparation for this issue.",
               archive="Find past issues and articles", archive_lead="Search every issue by date, section, region or keyword. Articles are published in Korean.", year="Year", month="Month", section="Section", region="Region", keyword="Keyword", all="All", reset="Clear",
               issue="Issue", web="Read online", pdf="PDF", about="Evidence-based research on the housing market", more="Full contents of this issue",
               about_body=["KREI JOURNAL is a monthly research publication that examines Korea's housing market and policy on the basis of evidence, alongside the history of property and cities.", "It aims for clarity as well as rigour, and states the reference date and source of its data."],
               rules=[("Official sources first", "We start from primary sources such as government and public institutions."), ("Clear reference dates", "We separate reference dates from publication dates, and provisional from confirmed figures."), ("Human editorial review", "AI may support research and drafting. The editorial team reviews the content.")]),
}
ABOUT_EN = {"national": "Prices, transactions, leases, supply and credit, read through official statistics.", "regional": "One or two regions a month: prices, transactions, supply and population.",
            "news": "Verified news with its source and date, and a comment from KREI.", "policy": "Announced and effective dates, confirmed and proposed measures, kept apart.",
            "history": "How cities, homes and land systems came to be what they are.", "life": "Short pieces that help with finding and living in a home."}


def main_page(issues, lang):
    t, ko = TEXT[lang], lang == "ko"
    full = [i for i in issues if not i.get("legacy_page")]
    now = next((i for i in full if i["status"] == "PUBLISHED"), full[0])
    name = lambda a: a["title"] if ko else a["title_en"]
    story = next(a for a in now["articles"] if a["slug"] == now["cover_story"])
    title = "<br>".join(E_(x) for x in now["title_lines"]) if ko else E_(now["title_en"])
    note = next((a for a in now["articles"] if a["section"] == "publisher"), None)
    quote = f'<blockquote class="mz-quote"><p>{E_(note["quote"])}</p><footer><a href="{article_url(now, note)}">발행인의 글, 「{E_(note["title"])}」</a></footer></blockquote>' if ko and note and note.get("quote") else ""
    blocks = []
    for key, num, en, kor, about in SECTIONS:
        items = [a for a in now["articles"] if a["section"] == key]
        head = f'<header><b>{num}</b><h3><span>{E_(kor if ko else en)}</span></h3></header>'
        if not items:
            inner = f'<p class="mz-pending">{E_(about if ko else ABOUT_EN[key])}<br>{t["pending"]}</p>'
        else:
            first, rest = items[0], items[1:]
            chart = re.search(r"\[\[CHART:([A-Z]+)\]\]", first["body"]) if ko and key == "national" else None
            sub = lambda a: "<span>" + E_(a["dek"]) + "</span>" if ko else ""
            deks = lambda a: f'<p>{E_(a["summary"])}</p>' if ko else ""
            lead = f'<div class="mz-lead"><div><h4><a href="{article_url(now, first)}">{E_(name(first))}</a></h4>{deks(first)}</div>{render_chart(now, chart.group(1)) if chart else ""}</div>'
            more = "".join(f'<li><a href="{article_url(now, a)}">{E_(name(a))}</a>{sub(a)}</li>' for a in rest)
            inner = lead + (f'<ul class="mz-more">{more}</ul>' if more else "")
        blocks.append(f'<section class="mz-sec mz-{key}" id="section-{key}">{head}{inner}</section>')
    opts = lambda pairs: f'<option value="">{t["all"]}</option>' + "".join(f'<option value="{E_(v)}">{E_(l)}</option>' for v, l in pairs)
    years = sorted({i["issue"][:4] for i in issues}, reverse=True)
    regions = sorted({r for i in issues for r in i.get("regions", []) + [x for a in i["articles"] for x in a["regions"]]})
    secs = [(k, SECTION[k][3] if ko else SECTION[k][2]) for k in ORDER]
    rows = "".join(
        f'<li data-issue="{i["issue"]}">{cover(i, lang=lang)}<div><p class="mz-issue-no">{month_label(i, lang)} · {E_(i["edition_label"] if ko else i["edition_label_en"])}</p>'
        f'<h3><a href="{issue_url(i)}">{E_(i["title"] if ko else i["title_en"])}</a></h3><p>{E_(i["summary"] if ko else i["summary_en"])}</p>'
        f'<p class="mz-links"><span>{status_label(i, lang)}</span><a href="{issue_url(i)}">{t["web"]}</a><a href="{issue_url(i)}{i["pdf"]}" target="_blank" rel="noopener">{t["pdf"]}</a></p></div></li>' for i in issues)
    rules = "".join(f"<div><dt>{E_(a)}</dt><dd>{E_(b)}</dd></div>" for a, b in t["rules"])
    body = f'''<main class="mz-home">
<header class="mz-masthead"><p class="mz-strip"><span>{t["left"]}</span><span>{E_(now["edition"])} · {month_label(now, lang)}</span><span>{t["right"]}</span></p>
<h1><span>KREI</span> {"저널" if ko else "JOURNAL"}</h1><p class="mz-review-line">{"월간 부동산 연구지" if ko else "THE REAL ESTATE REVIEW"}</p><p class="mz-slogan">{t["slogan"]}</p></header>
<section class="mz-latest" id="latest" aria-label="{t["latest"]}"><a class="mz-cover-link" href="{issue_url(now)}" aria-label="{E_(now["title"] if ko else now["title_en"])}">{cover(now, "span", lang)}</a>
<div><p class="mz-issue-no">{t["latest"]} · {E_(now["edition_label"] if ko else now["edition_label_en"])} · {status_label(now, lang)}</p><h2><a href="{issue_url(now)}">{title}</a></h2>
<p class="mz-standfirst">{E_(now["summary"] if ko else now["summary_en"])}</p>
<p class="mz-coverline"><span>{t["cover"]}</span><a href="{article_url(now, story)}">{E_(name(story))}</a></p>{buttons(now, lang)}</div></section>
{figures(now) if ko else ""}
{quote}
<div class="mz-sections">{"".join(blocks)}</div>
<p class="mz-all"><a href="{issue_url(now)}#contents">{t["more"]}</a></p>
<section class="mz-archive" id="archive"><h2>{t["archive"]}</h2><p>{t["archive_lead"]}</p>
<form id="journal-search" role="search" hidden>
<label class="wide">{t["keyword"]}<input type="search" name="q" autocomplete="off"></label>
<label>{t["year"]}<select name="year">{opts([(y, y) for y in years])}</select></label>
<label>{t["month"]}<select name="month">{opts([(f"{m:02d}", str(m)) for m in range(1, 13)])}</select></label>
<label>{t["section"]}<select name="section">{opts(secs)}</select></label>
<label>{t["region"]}<select name="region">{opts([(r, r) for r in regions])}</select></label>
<button type="reset">{t["reset"]}</button></form>
<p class="mz-count" id="journal-count" role="status"></p><ol class="mz-results" id="journal-results"></ol>
<ul class="mz-issues" id="journal-issues">{rows}</ul></section>
<section class="mz-about" id="about-journal"><h2>{t["about"]}</h2><div>{"".join(f"<p>{x}</p>" for x in t["about_body"])}</div><dl id="principles">{rules}</dl></section>
</main>'''
    path = "/journal/" if ko else "/journal/en/"
    return page(lang, t["title"], t["desc"], path, body, og_type="website", image=og_image(now), alternates=True, script='\n<script src="/journal/archive.js" defer></script>')


def print_page(issue):
    """The whole issue as one A4 document. Chrome prints it to the PDF named in issue.json."""
    css = "".join((ROOT / f).read_text(encoding="utf-8") for f in ("style.css", "journal/magazine.css"))
    contents = []
    for key in ORDER:
        _, num, _, ko, _ = SECTION[key]
        items = [a for a in issue["articles"] if a["section"] == key]
        if items:
            contents.append(f'<section><h2>{f"<b>{num}</b>" if num else ""}{E_(ko)}</h2><ul>' + "".join(f'<li><a href="#{a["slug"]}"><strong>{E_(a["title"])}</strong><span>{E_(a["dek"])}</span></a></li>' for a in items) + "</ul></section>")
    body = []
    for a in issue["articles"]:
        _, num, _, ko, _ = SECTION[a["section"]]
        page_html = article_page(issue, issue["articles"].index(a))
        prose = page_html[page_html.index('<div class="mz-prose">'):page_html.index('<section class="mz-refs">' if a["sources"] else '<nav class="mz-pager"')]
        refs = ""
        if a["sources"]:
            names = [issue["source_list"][n - 1] for n in a["sources"]]
            refs = '<p class="pr-refs">출처: ' + "; ".join(f'[{n}] {E_(s["publisher"])}' for n, s in zip(a["sources"], names)) + "</p>"
        body.append(f'<article id="{a["slug"]}" class="pr-{a["section"]}"><header><p class="pr-label">{f"<b>{num}</b> " if num else ""}{E_(ko)}</p><h1>{E_(a["title"])}</h1><p class="mz-dek">{E_(a["dek"])}</p><p class="mz-standfirst">{E_(a["summary"])}</p></header>{prose}{refs}</article>')
    return f'''<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><title>KREI 저널 {month_label(issue)} | {E_(issue["title"])}</title>{FONTS}<style>{css}</style>
<style>{(ROOT / "journal/print.css").read_text(encoding="utf-8")}</style></head>
<body class="mz pr"><main>
<section class="pr-cover">{cover(issue)}<div><p>{E_(issue["edition"])} · {month_label(issue)} · {E_(issue["edition_label"])}</p><p>한국부동산투자연구회</p></div></section>
<section class="pr-front"><h1>목차</h1>{"".join(contents)}</section>
<section class="pr-front"><h1>일러두기</h1>{review_note(issue)}{render_body(issue, issue["preface"])}{figures(issue)}</section>
{"".join(body)}
<section class="pr-front mz-refs"><h1>참고자료 및 출처</h1><ol>{source_items(issue, range(1, len(issue["source_list"]) + 1))}</ol><h1>면책 및 편집 안내</h1>{render_body(issue, issue["disclaimer"])}</section>
</main></body></html>
'''


def search_index(issues):
    out = []
    for i in issues:
        common = dict(issue=i["issue"], issue_ko=month_label(i), issue_en=month_label(i, "en"))
        if i.get("legacy_page"):
            out.append(dict(common, section="national", title=i["title"], title_en=i["title_en"], summary=i["summary"], regions=i["regions"], url=issue_url(i), text=" ".join(i["keywords"])))
        for a in i["articles"]:
            out.append(dict(common, section=a["section"], title=a["title"], title_en=a["title_en"], summary=a["summary"], regions=a["regions"], url=article_url(i, a),
                            text=" ".join([a["dek"], *a["keywords"], plain(a["body"])])))
    names = {k: dict(ko=SECTION[k][3], en=SECTION[k][2]) for k in ORDER}
    return json.dumps(dict(sections=names, articles=out), ensure_ascii=False, separators=(",", ":")) + "\n"


def feed(issues):
    """RSS of published articles. Review drafts are left out until the issue is published."""
    items = []
    for i in issues:
        if i.get("legacy_page") or i["status"] != "PUBLISHED":
            continue
        date = format_datetime(datetime.strptime(i["published_at"], "%Y-%m-%d").replace(hour=9, tzinfo=timezone(timedelta(hours=9))))
        for title, summary, path in [(f'{month_label(i)}: {i["title"]}', i["summary"], issue_url(i)), *((a["title"], a["summary"], article_url(i, a)) for a in i["articles"])]:
            items.append(f'<item><title>{E_(title)}</title><link>{SITE}{path}</link><guid isPermaLink="true">{SITE}{path}</guid><pubDate>{date}</pubDate><description>{E_(summary)}</description></item>\n')
    return (f'<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n<channel>\n<title>KREI 저널</title>\n<link>{SITE}/journal/</link>\n'
            f'<atom:link href="{SITE}/journal/rss.xml" rel="self" type="application/rss+xml"/>\n<description>한국부동산투자연구회의 월간 부동산 연구지</description>\n<language>ko-KR</language>\n{"".join(items)}</channel>\n</rss>\n')


def sitemap(issues):
    """Pages search engines may index. Articles under review carry noindex, so they are not listed."""
    dated = [(i, i["published_at"] or i["as_of"]) for i in issues]
    rows = [("/journal/", max(d for _, d in dated)), ("/journal/en/", max(d for _, d in dated))]
    for i, date in dated:
        rows.append((issue_url(i), date))
        if i["status"] == "PUBLISHED":
            rows += [(article_url(i, a), date) for a in i["articles"]]
    return ('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
            + "".join(f"<url><loc>{SITE}{path}</loc><lastmod>{date}</lastmod></url>\n" for path, date in rows) + "</urlset>\n")


def build():
    folders = sorted((ROOT / "journal/issues").glob("*/issue.json"), reverse=True)
    issues = [load_issue(f.parent) for f in folders]
    need(any(not i.get("legacy_page") for i in issues), "no issue to publish")
    files = {"journal/index.html": main_page(issues, "ko"), "journal/en/index.html": main_page(issues, "en"), "journal/data/journal-index.json": search_index(issues),
             "journal/rss.xml": feed(issues), "journal/sitemap.xml": sitemap(issues)}
    for issue in issues:
        if issue.get("legacy_page"):
            continue
        base = f"journal/issues/{issue['issue']}/"
        files[base + "index.html"] = issue_page(issue)
        for n, a in enumerate(issue["articles"]):
            files[f"{base}{a['slug']}.html"] = article_page(issue, n)
    return files


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="fail if committed pages are out of date")
    parser.add_argument("--print", metavar="YYYY-MM=FILE", dest="print_to", help="write one issue as a single printable HTML file")
    args = parser.parse_args()
    if args.print_to:
        key, target = args.print_to.split("=", 1)
        Path(target).write_text(print_page(load_issue(ROOT / "journal/issues" / key)), encoding="utf-8")
        return
    try:
        files = build()
    except IssueError as error:
        sys.exit(f"ERROR: {error}")
    stale = [p for p, text in files.items() if not (ROOT / p).exists() or (ROOT / p).read_text(encoding="utf-8") != text]
    if args.check:
        if stale:
            sys.exit("Out of date, run journal/scripts/build_journal_site.py:\n" + "\n".join(stale))
        print(f"{len(files)} files are up to date")
        return
    for p in stale:
        (ROOT / p).parent.mkdir(parents=True, exist_ok=True)
        (ROOT / p).write_text(files[p], encoding="utf-8")
    print(f"{len(files)} files built, {len(stale)} changed")


if __name__ == "__main__":
    main()
