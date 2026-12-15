#!/usr/bin/env python3
"""Build a branded KREI JOURNAL data-special-issue PDF from Markdown + metrics JSON."""
import argparse
import json
import re
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, PageBreak, Table, TableStyle
from reportlab.graphics.shapes import Drawing, Rect, String
from reportlab.graphics.charts.piecharts import Pie

NAVY = colors.HexColor("#14283F")
GOLD = colors.HexColor("#C7A76A")
INK = colors.HexColor("#273747")
MUTED = colors.HexColor("#667482")
PALE = colors.HexColor("#F3F6F8")
LINE = colors.HexColor("#E3E8EE")
WHITE = colors.white


def fmt(n):
    return f"{int(round(float(n))):,}"


def register_font():
    # Prefer an embeddable TrueType font. ReportLab may reject CFF outlines in
    # some Noto CJK TTC packages, so Nanum is intentionally tried first.
    candidates = [
        ("/usr/share/fonts/truetype/nanum/NanumGothic.ttf", None),
        ("/usr/share/fonts/truetype/baekmuk/gulim.ttf", None),
        ("/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc", 0),
    ]
    for filename, subfont in candidates:
        if Path(filename).exists():
            if subfont is None:
                pdfmetrics.registerFont(TTFont("KREI", filename))
            else:
                pdfmetrics.registerFont(TTFont("KREI", filename, subfontIndex=subfont))
            return
    raise SystemExit("Korean font not found. Install fonts-nanum.")


def rich(text):
    text = escape(text)
    text = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", text)
    text = re.sub(r"`(.+?)`", r"<font name='Courier'>\1</font>", text)
    return text


def kpi_table(m, styles):
    data = [
        [Paragraph(f"<font color='{NAVY.hexval()}' size='22'><b>{fmt(m['total_records'])}</b></font><br/><font color='{MUTED.hexval()}' size='8'>수집 계약 레코드</font>", styles["KPI"]),
         Paragraph(f"<font color='{NAVY.hexval()}' size='22'><b>{m['lease_type']['월세']['share_pct']:.1f}%</b></font><br/><font color='{MUTED.hexval()}' size='8'>월세 비중 · 계약월 응답 기준</font>", styles["KPI"])],
        [Paragraph(f"<font color='{NAVY.hexval()}' size='22'><b>{m['metro']['share_pct']:.1f}%</b></font><br/><font color='{MUTED.hexval()}' size='8'>수도권 레코드 비중</font>", styles["KPI"]),
         Paragraph(f"<font color='{NAVY.hexval()}' size='22'><b>3.2억원</b></font><br/><font color='{MUTED.hexval()}' size='8'>전세 보증금 중앙값</font>", styles["KPI"])],
    ]
    table = Table(data, colWidths=[82*mm, 82*mm], rowHeights=[27*mm, 27*mm], hAlign="LEFT")
    table.setStyle(TableStyle([
        ("BACKGROUND", (0,0), (-1,-1), PALE), ("BOX", (0,0), (-1,-1), 0.6, LINE),
        ("INNERGRID", (0,0), (-1,-1), 0.6, LINE), ("VALIGN", (0,0), (-1,-1), "MIDDLE"),
        ("LEFTPADDING", (0,0), (-1,-1), 14), ("RIGHTPADDING", (0,0), (-1,-1), 12),
        ("TOPPADDING", (0,0), (-1,-1), 8), ("BOTTOMPADDING", (0,0), (-1,-1), 8),
    ]))
    return table


def lease_chart(m):
    d = Drawing(460, 205)
    pie = Pie()
    pie.x, pie.y, pie.width, pie.height = 12, 8, 182, 182
    pie.data = [m["lease_type"]["전세"]["count"], m["lease_type"]["월세"]["count"]]
    pie.labels = ["전세", "월세"]
    pie.sideLabels = True
    pie.simpleLabels = False
    pie.slices[0].fillColor = NAVY
    pie.slices[1].fillColor = GOLD
    pie.slices.strokeColor = WHITE
    pie.slices.strokeWidth = 1
    pie.slices.fontName = "KREI"
    pie.slices.fontSize = 9
    d.add(pie)
    d.add(String(255, 143, "전세", fontName="KREI", fontSize=10, fillColor=NAVY))
    d.add(String(255, 124, f"{fmt(m['lease_type']['전세']['count'])}건  ·  {m['lease_type']['전세']['share_pct']:.1f}%", fontName="KREI", fontSize=9, fillColor=INK))
    d.add(Rect(235, 142, 10, 10, fillColor=NAVY, strokeColor=NAVY))
    d.add(String(255, 92, "월세", fontName="KREI", fontSize=10, fillColor=NAVY))
    d.add(String(255, 73, f"{fmt(m['lease_type']['월세']['count'])}건  ·  {m['lease_type']['월세']['share_pct']:.1f}%", fontName="KREI", fontSize=9, fillColor=INK))
    d.add(Rect(235, 91, 10, 10, fillColor=GOLD, strokeColor=GOLD))
    d.add(String(235, 30, "분류 기준: monthlyRent = 0 전세 / 0 초과 월세", fontName="KREI", fontSize=8, fillColor=MUTED))
    return d


def province_chart(m):
    top = m["province_stats"][:8]
    d = Drawing(480, 244)
    maxv = max(x["total"] for x in top)
    label_x, bar_x, bar_w = 5, 132, 260
    for i, item in enumerate(top):
        y = 214 - i * 27
        d.add(String(label_x, y + 4, item["province"], fontName="KREI", fontSize=8, fillColor=INK))
        w = bar_w * item["total"] / maxv
        d.add(Rect(bar_x, y, bar_w, 12, fillColor=PALE, strokeColor=PALE))
        d.add(Rect(bar_x, y, w, 12, fillColor=GOLD, strokeColor=GOLD))
        d.add(String(bar_x + bar_w + 9, y + 2, fmt(item["total"]), fontName="KREI", fontSize=8, fillColor=INK))
    d.add(String(bar_x, 5, "레코드 수 (건)", fontName="KREI", fontSize=7, fillColor=MUTED))
    return d


def districts_table(m):
    rows = [["지역", "전체", "전세", "월세"]]
    for x in m["district_top15"][:10]:
        rows.append([x["region"], fmt(x["total"]), fmt(x["jeonse"]), fmt(x["monthly"])])
    t = Table(rows, colWidths=[88*mm, 24*mm, 24*mm, 24*mm], repeatRows=1, hAlign="LEFT")
    t.setStyle(TableStyle([
        ("BACKGROUND", (0,0), (-1,0), NAVY), ("TEXTCOLOR", (0,0), (-1,0), WHITE),
        ("FONTNAME", (0,0), (-1,-1), "KREI"), ("FONTSIZE", (0,0), (-1,0), 8),
        ("FONTSIZE", (0,1), (-1,-1), 7.4), ("ALIGN", (1,1), (-1,-1), "RIGHT"),
        ("BACKGROUND", (0,1), (-1,-1), WHITE), ("ROWBACKGROUNDS", (0,1), (-1,-1), [WHITE, PALE]),
        ("LINEBELOW", (0,0), (-1,-1), 0.4, LINE), ("VALIGN", (0,0), (-1,-1), "MIDDLE"),
        ("LEFTPADDING", (0,0), (-1,-1), 7), ("RIGHTPADDING", (0,0), (-1,-1), 7),
        ("TOPPADDING", (0,0), (-1,-1), 6), ("BOTTOMPADDING", (0,0), (-1,-1), 6),
    ]))
    return t


def parse_markdown_table(lines, styles):
    data = []
    for row_index, line in enumerate(lines):
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if not cells or all(re.fullmatch(r"\s*:?-{2,}:?\s*", c) for c in cells):
            continue
        if row_index == 0:
            header_style = ParagraphStyle("TableHeader", parent=styles["TableCell"], textColor=WHITE)
            data.append([Paragraph(rich(c), header_style) for c in cells])
        else:
            data.append([Paragraph(rich(c), styles["TableCell"]) for c in cells])
    if not data:
        return Spacer(1, 1)
    ncol = max(len(r) for r in data)
    data = [r + [Paragraph("", styles["TableCell"])] * (ncol - len(r)) for r in data]
    widths = [170*mm / ncol] * ncol
    t = Table(data, colWidths=widths, repeatRows=1, hAlign="LEFT")
    t.setStyle(TableStyle([
        ("BACKGROUND", (0,0), (-1,0), NAVY), ("TEXTCOLOR", (0,0), (-1,0), WHITE),
        ("FONTNAME", (0,0), (-1,-1), "KREI"), ("FONTSIZE", (0,0), (-1,-1), 7.2),
        ("ROWBACKGROUNDS", (0,1), (-1,-1), [WHITE, PALE]), ("LINEBELOW", (0,0), (-1,-1), 0.35, LINE),
        ("VALIGN", (0,0), (-1,-1), "MIDDLE"), ("LEFTPADDING", (0,0), (-1,-1), 6),
        ("RIGHTPADDING", (0,0), (-1,-1), 6), ("TOPPADDING", (0,0), (-1,-1), 6),
        ("BOTTOMPADDING", (0,0), (-1,-1), 6),
    ]))
    return t


def draw_cover(canvas, doc, metrics):
    canvas.saveState()
    w, h = A4
    canvas.setFillColor(NAVY)
    canvas.rect(0, 0, w, h, stroke=0, fill=1)
    canvas.setFillColor(GOLD)
    canvas.rect(18*mm, 0, 2*mm, h, stroke=0, fill=1)
    canvas.setStrokeColor(colors.HexColor("#53657A"))
    canvas.setLineWidth(0.6)
    canvas.line(27*mm, h-40*mm, w-20*mm, h-40*mm)
    canvas.setFillColor(GOLD)
    canvas.setFont("KREI", 12)
    canvas.drawString(27*mm, h-30*mm, "KREI JOURNAL")
    canvas.setFillColor(colors.HexColor("#D9E0E8"))
    canvas.setFont("KREI", 8)
    canvas.drawString(27*mm, h-50*mm, "DATA SPECIAL REPORT  /  PILOT EDITION  /  2026.12")
    canvas.setFillColor(WHITE)
    canvas.setFont("KREI", 23)
    canvas.drawString(27*mm, h-83*mm, "2026년 11월 전국 아파트")
    canvas.setFillColor(GOLD)
    canvas.setFont("KREI", 26)
    canvas.drawString(27*mm, h-99*mm, "전월세 계약 데이터 리포트")
    canvas.setFillColor(colors.HexColor("#D9E0E8"))
    canvas.setFont("KREI", 10)
    canvas.drawString(27*mm, h-119*mm, "계약월 기준 전국 수집 결과와 보증금·월세 분포")
    canvas.setStrokeColor(GOLD)
    canvas.line(27*mm, h-143*mm, 70*mm, h-143*mm)
    cards = [("73,080","수집 레코드"),("53.8%","월세 비중"),("59.4%","수도권 비중"),("3.2억원","전세 보증금 중앙값")]
    y = h - 190*mm
    for i, (num, label) in enumerate(cards):
        row, col = divmod(i, 2)
        x, yy = 27*mm + col*82*mm, y - row*31*mm
        canvas.setFillColor(colors.HexColor("#1D3651"))
        canvas.roundRect(x, yy, 76*mm, 25*mm, 3*mm, stroke=0, fill=1)
        canvas.setFillColor(GOLD)
        canvas.setFont("KREI", 17)
        canvas.drawString(x+6*mm, yy+14*mm, num)
        canvas.setFillColor(colors.HexColor("#D9E0E8"))
        canvas.setFont("KREI", 8)
        canvas.drawString(x+6*mm, yy+6*mm, label)
    canvas.setFillColor(colors.HexColor("#D9E0E8"))
    canvas.setFont("KREI", 8)
    canvas.drawString(27*mm, 25*mm, "한국부동산투자연구회  |  KOREA REAL ESTATE INVESTMENT RESEARCH INSTITUTE")
    canvas.drawString(27*mm, 18*mm, "자료 수집 완료: " + metrics["collection_cutoff_kst"])
    canvas.restoreState()


def page_chrome(canvas, doc):
    canvas.saveState()
    w, h = A4
    canvas.setStrokeColor(GOLD)
    canvas.setLineWidth(0.6)
    canvas.line(18*mm, h-14*mm, w-18*mm, h-14*mm)
    canvas.setFont("KREI", 7)
    canvas.setFillColor(MUTED)
    canvas.drawString(18*mm, h-10*mm, "KREI JOURNAL  |  한국부동산투자연구회")
    canvas.line(18*mm, 14*mm, w-18*mm, 14*mm)
    canvas.drawString(18*mm, 9*mm, "자료 기준월 2026.11  ·  데이터 특집호")
    canvas.drawRightString(w-18*mm, 9*mm, str(doc.page))
    canvas.restoreState()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--manuscript", required=True)
    parser.add_argument("--metrics", required=True)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()
    register_font()
    metrics = json.loads(Path(args.metrics).read_text(encoding="utf-8"))
    raw = Path(args.manuscript).read_text(encoding="utf-8")
    styles = getSampleStyleSheet()
    styles = {
        "Body": ParagraphStyle("Body", fontName="KREI", fontSize=8.6, leading=15, textColor=INK, spaceAfter=7, wordWrap="CJK"),
        "Bullet": ParagraphStyle("Bullet", fontName="KREI", fontSize=8.4, leading=14.2, textColor=INK, leftIndent=12, firstLineIndent=-8, spaceAfter=4, wordWrap="CJK"),
        "Quote": ParagraphStyle("Quote", fontName="KREI", fontSize=8.2, leading=14, textColor=MUTED, leftIndent=10, rightIndent=8, spaceBefore=4, spaceAfter=8, wordWrap="CJK"),
        "KPI": ParagraphStyle("KPI", fontName="KREI", fontSize=8.5, leading=13, wordWrap="CJK"),
        "TableCell": ParagraphStyle("TableCell", fontName="KREI", fontSize=7.3, leading=11, textColor=INK, wordWrap="CJK"),
    }
    story = [PageBreak(), Paragraph("이번 호를 한눈에 보기", ParagraphStyle("SummaryH", fontName="KREI", fontSize=15, leading=22, textColor=NAVY, spaceAfter=8))]
    story.append(Paragraph("2026년 11월 계약월 기준 국토교통부 아파트 전월세 API 응답을 정리한 데이터 특집호다. 시장 가격 추세가 아니라 한 달의 계약 구성과 조건 분포를 살펴본다.", styles["Body"]))
    story.append(kpi_table(metrics, styles))
    story.append(Spacer(1, 5*mm))
    story.append(Paragraph("핵심 관찰", ParagraphStyle("SummaryH2", fontName="KREI", fontSize=11.5, leading=18, textColor=NAVY, spaceBefore=10, spaceAfter=6)))
    for item in [
        "월세 레코드는 39,334건으로 전세 33,746건보다 많았다.",
        "수도권 레코드 비중은 59.4%였다.",
        "전세 보증금 중앙값은 3억 2,000만원이었다.",
        "월세 보증금과 월세 중앙값은 각각 4,905.5만원과 50만원이었다.",
        "신규 계약은 44,352건, 갱신 계약은 26,915건으로 나타났다.",
    ]:
        story.append(Paragraph("• " + item, styles["Bullet"]))
    story.append(Paragraph("주의: 수집 건수는 API가 반환한 계약 레코드 수이며, 임대시장 전체의 거래량·수요·가격 추세를 직접 의미하지 않는다.", styles["Quote"]))
    story.append(PageBreak())

    lines = raw.splitlines()
    first_section = next((idx for idx, value in enumerate(lines) if value.startswith("## ")), 0)
    lines = lines[first_section:]
    i = 0
    while i < len(lines):
        line = lines[i].strip()
        if not line or line == "---" or line.startswith("# "):
            i += 1
            continue
        if line.startswith("> "):
            story.append(Paragraph(rich(line[2:]), styles["Quote"]))
            i += 1
            continue
        if line.startswith("## "):
            story.append(Paragraph(rich(line[3:]), ParagraphStyle("SectionH", fontName="KREI", fontSize=15, leading=22, textColor=NAVY, spaceBefore=14, spaceAfter=8, keepWithNext=True)))
            i += 1
            continue
        if line.startswith("### "):
            story.append(Paragraph(rich(line[4:]), ParagraphStyle("SectionH2", fontName="KREI", fontSize=11.5, leading=18, textColor=NAVY, spaceBefore=10, spaceAfter=6, keepWithNext=True)))
            i += 1
            continue
        if line == "[[CHART:LEASE]]":
            story.append(lease_chart(metrics))
            story.append(Spacer(1, 3*mm))
            i += 1
            continue
        if line == "[[CHART:PROVINCE]]":
            story.append(province_chart(metrics))
            story.append(Spacer(1, 3*mm))
            i += 1
            continue
        if line == "[[TABLE:DISTRICTS]]":
            story.append(districts_table(metrics))
            story.append(Spacer(1, 3*mm))
            i += 1
            continue
        if line.startswith("|"):
            table_lines = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                table_lines.append(lines[i].strip())
                i += 1
            story.append(parse_markdown_table(table_lines, styles))
            story.append(Spacer(1, 3*mm))
            continue
        if line.startswith("- ") or line.startswith("* "):
            story.append(Paragraph("• " + rich(line[2:]), styles["Bullet"]))
            i += 1
            continue
        paragraph_lines = [line]
        i += 1
        while i < len(lines):
            nxt = lines[i].strip()
            if not nxt or nxt == "---" or nxt.startswith(("# ", "## ", "### ", "> ", "- ", "* ", "|", "[[")):
                break
            paragraph_lines.append(nxt)
            i += 1
        story.append(Paragraph(rich(" ".join(paragraph_lines)), styles["Body"]))

    doc = SimpleDocTemplate(args.output, pagesize=A4, rightMargin=19*mm, leftMargin=19*mm,
                            topMargin=22*mm, bottomMargin=20*mm, title="2026년 11월 전국 아파트 전월세 계약 데이터 리포트",
                            author="한국부동산투자연구회", subject="KREI JOURNAL 2026.12 데이터 특집호")
    doc.build(story, onFirstPage=lambda c,d: draw_cover(c,d,metrics), onLaterPages=page_chrome)
    print(f"Created {args.output}")


if __name__ == "__main__":
    main()
