#!/usr/bin/env python3
"""Generate the KREI JOURNAL Vol.01 PDF from the reviewed Markdown and metrics snapshot."""
import argparse
import json
import re
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, PageBreak, Table, TableStyle, KeepTogether
)
from reportlab.graphics.shapes import Drawing, Rect, String, Line

NAVY = colors.HexColor("#14283F")
GOLD = colors.HexColor("#C7A76A")
INK = colors.HexColor("#273747")
MUTED = colors.HexColor("#667482")
PALE = colors.HexColor("#F3F6F8")
LINE = colors.HexColor("#E3E8EE")
WHITE = colors.white


def register_font():
    candidates = [
        "/usr/share/fonts/truetype/nanum/NanumGothic.ttf",
        "/usr/share/fonts/truetype/nanum/NanumGothicBold.ttf",
        "/usr/share/fonts/truetype/baekmuk/gulim.ttf",
    ]
    for path in candidates:
        if Path(path).exists():
            pdfmetrics.registerFont(TTFont("KREI", path))
            return
    raise SystemExit("Korean TTF font not found; install fonts-nanum.")


def fmt(n):
    try:
        return f"{float(n):,.2f}".rstrip("0").rstrip(".")
    except (TypeError, ValueError):
        return str(n)


def markup(value):
    s = escape(value)
    s = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", s)
    s = re.sub(r"`(.+?)`", r"<font name='Courier'>\1</font>", s)
    return s


def styles():
    return {
        "Body": ParagraphStyle("Body", fontName="KREI", fontSize=8.8, leading=15.2, textColor=INK, spaceAfter=7, wordWrap="CJK"),
        "Bullet": ParagraphStyle("Bullet", fontName="KREI", fontSize=8.4, leading=14.2, textColor=INK, leftIndent=13, firstLineIndent=-8, spaceAfter=4, wordWrap="CJK"),
        "Quote": ParagraphStyle("Quote", fontName="KREI", fontSize=8.0, leading=13.8, textColor=MUTED, leftIndent=10, rightIndent=8, spaceBefore=3, spaceAfter=7, wordWrap="CJK"),
        "TableCell": ParagraphStyle("TableCell", fontName="KREI", fontSize=7.1, leading=10.4, textColor=INK, wordWrap="CJK"),
        "TableHead": ParagraphStyle("TableHead", fontName="KREI", fontSize=7.2, leading=10.4, textColor=WHITE, wordWrap="CJK"),
        "H1": ParagraphStyle("H1", fontName="KREI", fontSize=17, leading=24, textColor=NAVY, spaceBefore=8, spaceAfter=12, keepWithNext=True, wordWrap="CJK"),
        "H2": ParagraphStyle("H2", fontName="KREI", fontSize=12, leading=18, textColor=NAVY, spaceBefore=10, spaceAfter=7, keepWithNext=True, wordWrap="CJK"),
        "KPI": ParagraphStyle("KPI", fontName="KREI", fontSize=8, leading=13, wordWrap="CJK"),
    }


def cover(canvas, doc, m):
    canvas.saveState()
    w, h = A4
    canvas.setFillColor(NAVY)
    canvas.rect(0, 0, w, h, stroke=0, fill=1)
    canvas.setFillColor(GOLD)
    canvas.rect(17*mm, 0, 2.2*mm, h, stroke=0, fill=1)
    canvas.setStrokeColor(colors.HexColor("#586C80"))
    canvas.setLineWidth(0.6)
    canvas.line(27*mm, h-43*mm, w-21*mm, h-43*mm)
    canvas.setFillColor(GOLD)
    canvas.setFont("KREI", 13)
    canvas.drawString(27*mm, h-31*mm, "KREI JOURNAL")
    canvas.setFillColor(colors.HexColor("#D8E0E9"))
    canvas.setFont("KREI", 8)
    canvas.drawString(27*mm, h-54*mm, "VOL.01  /  JANUARY 2027  /  FOUNDING ISSUE")
    canvas.setFillColor(WHITE)
    canvas.setFont("KREI", 22)
    canvas.drawString(27*mm, h-91*mm, "2027 대한민국 부동산")
    canvas.setFillColor(GOLD)
    canvas.setFont("KREI", 25)
    canvas.drawString(27*mm, h-109*mm, "시장 전망과 투자 전략")
    canvas.setFillColor(colors.HexColor("#D8E0E9"))
    canvas.setFont("KREI", 9)
    canvas.drawString(27*mm, h-128*mm, "금리 · 대출 · 공급의 시차 · 지역별 수급")
    canvas.setStrokeColor(GOLD)
    canvas.line(27*mm, h-148*mm, 67*mm, h-148*mm)
    cards = [
        ("3.25%", "한국은행 기준금리"),
        ("4.1%", "2027년 성장률 전망"),
        ("67,412호", "전국 미분양 · 10월 말"),
        ("73,080건", "11월 아파트 임대차 데이터"),
    ]
    y = h-190*mm
    for i,(value,label) in enumerate(cards):
        row,col = divmod(i,2)
        x, yy = 27*mm + col*82*mm, y-row*31*mm
        canvas.setFillColor(colors.HexColor("#1D3651"))
        canvas.roundRect(x,yy,76*mm,25*mm,3*mm,stroke=0,fill=1)
        canvas.setFillColor(GOLD)
        canvas.setFont("KREI",16)
        canvas.drawString(x+6*mm,yy+14*mm,value)
        canvas.setFillColor(colors.HexColor("#D8E0E9"))
        canvas.setFont("KREI",7.5)
        canvas.drawString(x+6*mm,yy+6*mm,label)
    canvas.setFillColor(colors.HexColor("#D8E0E9"))
    canvas.setFont("KREI",7.5)
    canvas.drawString(27*mm,25*mm,"한국부동산투자연구회  |  KOREA REAL ESTATE INVESTMENT RESEARCH INSTITUTE")
    canvas.drawString(27*mm,18*mm,"편집 기준일 2026.12.15  ·  운영진 최종 편집 검토용")
    canvas.restoreState()


def page_chrome(canvas, doc):
    canvas.saveState()
    w,h = A4
    canvas.setStrokeColor(GOLD)
    canvas.setLineWidth(0.55)
    canvas.line(18*mm,h-14*mm,w-18*mm,h-14*mm)
    canvas.setFont("KREI",7)
    canvas.setFillColor(MUTED)
    canvas.drawString(18*mm,h-10*mm,"KREI JOURNAL  |  한국부동산투자연구회")
    canvas.line(18*mm,14*mm,w-18*mm,14*mm)
    canvas.drawString(18*mm,9*mm,"VOL.01 · 자료 기준일 2026.12.15")
    canvas.drawRightString(w-18*mm,9*mm,str(doc.page))
    canvas.restoreState()


def make_table(lines, st):
    data=[]
    for idx,line in enumerate(lines):
        cells=[c.strip() for c in line.strip().strip("|").split("|")]
        if all(re.fullmatch(r":?-{2,}:?",c) for c in cells):
            continue
        data.append([Paragraph(markup(c), st["TableHead"] if idx==0 else st["TableCell"]) for c in cells])
    if not data:
        return Spacer(1,1)
    n=max(len(row) for row in data)
    data=[row+[Paragraph("",st["TableCell"])]*(n-len(row)) for row in data]
    widths=[170*mm/n]*n
    t=Table(data,colWidths=widths,repeatRows=1,hAlign="LEFT")
    t.setStyle(TableStyle([
        ("BACKGROUND",(0,0),(-1,0),NAVY),("ROWBACKGROUNDS",(0,1),(-1,-1),[WHITE,PALE]),
        ("LINEBELOW",(0,0),(-1,-1),0.35,LINE),("VALIGN",(0,0),(-1,-1),"MIDDLE"),
        ("LEFTPADDING",(0,0),(-1,-1),6),("RIGHTPADDING",(0,0),(-1,-1),6),
        ("TOPPADDING",(0,0),(-1,-1),6),("BOTTOMPADDING",(0,0),(-1,-1),6),
    ]))
    return t


def horizontal_chart(title, rows, label="%", suffix="", max_override=None):
    d=Drawing(480, max(105, len(rows)*26+32))
    maxv=max_override or max([abs(float(v)) for _,v in rows] or [1])
    d.add(String(2,d.height-12,title,fontName="KREI",fontSize=9,fillColor=NAVY))
    for i,(name,val) in enumerate(rows):
        y=d.height-38-i*25
        d.add(String(3,y+3,str(name),fontName="KREI",fontSize=7.5,fillColor=INK))
        start=125
        track=250
        d.add(Rect(start,y,track,10,fillColor=PALE,strokeColor=PALE))
        width=track*min(abs(float(val))/maxv,1.0)
        x=start if float(val)>=0 else start+track-width
        fill=GOLD if float(val)>=0 else colors.HexColor("#A65B54")
        d.add(Rect(x,y,width,10,fillColor=fill,strokeColor=fill))
        d.add(String(start+track+9,y+1,f"{fmt(val)}{suffix}",fontName="KREI",fontSize=7.5,fillColor=INK))
    return d


def chart_for(tag,m):
    if tag=="PRICE":
        x=m["housing_price_oct_2026"]
        return horizontal_chart("아파트 매매가격지수 변동률 · 2026년 10월 전월 대비",[
            ("전국",x["national_apt_mom_pct"]),("서울",x["seoul_apt_mom_pct"]),("경기",x["gyeonggi_apt_mom_pct"]),
            ("인천",x["incheon_apt_mom_pct"]),("충남",x["chungnam_apt_mom_pct"]),("제주",x["jeju_apt_mom_pct"])],suffix="%")
    if tag=="SUPPLY":
        x=m["supply_oct_2026_metro"]
        return horizontal_chart("2026년 10월 수도권 주택공급 단계별 전년 동월 대비",[
            ("인허가",x["permits_yoy_pct"]),("착공",x["starts_yoy_pct"]),("분양",x["presales_yoy_pct"]),("준공",x["completions_yoy_pct"])],suffix="%")
    if tag=="UNSOLD":
        x=m["unsold_oct_2026"]
        return horizontal_chart("2026년 10월 말 전국 미분양 재고",[
            ("전체 미분양",x["total"]),("준공 후 미분양",x["completed"])],suffix="호",max_override=x["total"])
    if tag=="MACRO":
        x=m["macro"]
        return horizontal_chart("한국은행 경제전망 · 연간 성장률 및 소비자물가 전망",[
            ("2026 성장률",x["bok_growth_forecast_2026_pct"]),("2027 성장률",x["bok_growth_forecast_2027_pct"]),
            ("2028 성장률",x["bok_growth_forecast_2028_pct"]),("2026 물가",x["bok_cpi_forecast_2026_pct"]),
            ("2027 물가",x["bok_cpi_forecast_2027_pct"]),("2028 물가",x["bok_cpi_forecast_2028_pct"])],suffix="%")
    if tag=="DEBT":
        x=m["household_credit_2026q3"]
        return horizontal_chart("2026년 3분기 말 가계신용 구성 · 조원",[
            ("가계대출",x["loans_trillion_krw"]),("판매신용",x["sales_credit_trillion_krw"])],suffix="조원",max_override=x["total_trillion_krw"])
    if tag=="RENT":
        x=m["rental_nov_2026"]
        return horizontal_chart("2026년 11월 KREI 아파트 전월세 계약 분류",[
            ("전세",x["jeonse"]),("월세",x["monthly"])],suffix="건",max_override=x["records"])
    if tag=="RENTREGION":
        x=m["rent_provinces"]
        return horizontal_chart("2026년 11월 계약월 아파트 임대차 레코드 상위 시도",[(v["region"],v["count"]) for v in x],suffix="건")
    if tag=="REGION":
        x=m["region_price_oct_2026"]
        return horizontal_chart("시도별 아파트 매매가격지수 변동률 · 2026년 10월",[(v["region"],v["mom_pct"]) for v in x],suffix="%")
    if tag=="SCENARIO":
        rows=[("기준 시나리오",1),("상방 시나리오",1),("하방 시나리오",1)]
        d=Drawing(480,126)
        d.add(String(2,110,"2027년 조건부 시나리오 · 가격 목표가 아닌 점검 프레임",fontName="KREI",fontSize=9,fillColor=NAVY))
        for i,(name,_) in enumerate(rows):
            y=78-i*29
            fill=[NAVY,GOLD,colors.HexColor("#A65B54")][i]
            d.add(Rect(8,y,14,14,fillColor=fill,strokeColor=fill))
            desc=["성장 개선 + 금융제약 지속 + 지역별 차별화","소득·유동성 개선 + 공급 지연","금융비용·소득 둔화 + 재고 위험"][i]
            d.add(String(31,y+3,name+"  |  "+desc,fontName="KREI",fontSize=7.6,fillColor=INK))
        return d
    return None


def main():
    p=argparse.ArgumentParser()
    p.add_argument("--manuscript",required=True)
    p.add_argument("--metrics",required=True)
    p.add_argument("--output",required=True)
    a=p.parse_args()
    register_font()
    m=json.loads(Path(a.metrics).read_text(encoding="utf-8"))
    lines=Path(a.manuscript).read_text(encoding="utf-8").splitlines()
    st=styles()
    story=[PageBreak()]
    first_break=True
    i=0
    while i<len(lines):
        line=lines[i].strip()
        i+=1
        if not line or line=="---" or line.startswith("# "):
            continue
        if line.startswith("> "):
            # Cover metadata is already printed on the cover.
            continue
        if line=="[[PAGEBREAK]]":
            if first_break:
                first_break=False
            else:
                story.append(PageBreak())
            continue
        if line.startswith("## "):
            story.append(Paragraph(markup(line[3:]),st["H1"]))
            continue
        if line.startswith("### "):
            story.append(Paragraph(markup(line[4:]),st["H2"]))
            continue
        chart=re.fullmatch(r"\[\[CHART:([A-Z]+)\]\]",line)
        if chart:
            drawing=chart_for(chart.group(1),m)
            if drawing: story.append(drawing); story.append(Spacer(1,4*mm))
            continue
        if line.startswith("|"):
            table_lines=[line]
            while i<len(lines) and lines[i].strip().startswith("|"):
                table_lines.append(lines[i].strip()); i+=1
            story.append(make_table(table_lines,st))
            story.append(Spacer(1,3*mm))
            continue
        if line.startswith("- "):
            story.append(Paragraph("• "+markup(line[2:]),st["Bullet"]))
            continue
        para=[line]
        while i<len(lines):
            nxt=lines[i].strip()
            if not nxt or nxt=="[[PAGEBREAK]]" or nxt.startswith(("#","|","- ","[[CHART:")):
                break
            if nxt.startswith("> "):
                break
            para.append(nxt); i+=1
        story.append(Paragraph(markup(" ".join(para)),st["Body"]))
    doc=SimpleDocTemplate(a.output,pagesize=A4,leftMargin=19*mm,rightMargin=19*mm,topMargin=22*mm,bottomMargin=20*mm,
        title="2027 대한민국 부동산 시장 전망과 투자 전략",author="한국부동산투자연구회",
        subject="KREI JOURNAL VOL.01 · JANUARY 2027")
    doc.build(story,onFirstPage=lambda c,d:cover(c,d,m),onLaterPages=page_chrome)
    print("Created",a.output)


if __name__=="__main__":
    main()
