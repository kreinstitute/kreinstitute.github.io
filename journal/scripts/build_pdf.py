#!/usr/bin/env python3
"""Build a review PDF from a simple Markdown KREI JOURNAL manuscript."""
import argparse
import re
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, PageBreak, HRFlowable, KeepTogether

NAVY = colors.HexColor("#14283f")
GOLD = colors.HexColor("#c7a76a")
MUTED = colors.HexColor("#667482")

def register_korean_font():
    candidates = [
        ("/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc", 0),
        ("/usr/share/fonts/truetype/nanum/NanumGothic.ttf", None),
    ]
    for filename, subfont in candidates:
        if Path(filename).exists():
            if subfont is None:
                pdfmetrics.registerFont(TTFont("KREI", filename))
            else:
                pdfmetrics.registerFont(TTFont("KREI", filename, subfontIndex=subfont))
            return "KREI"
    raise SystemExit("Korean font not found. Install fonts-noto-cjk or Nanum fonts.")

def clean_inline(text):
    text = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", text)
    text = re.sub(r"\*(.+?)\*", r"<i>\1</i>", text)
    text = re.sub(r"`(.+?)`", r"<font name='Courier'>\1</font>", text)
    return escape(text, {'<b>':'<b>','</b>':'</b>','<i>':'<i>','</i>':'</i>'}) if False else text

def page_chrome(canvas, doc):
    canvas.saveState()
    width, height = A4
    if doc.page > 1:
        canvas.setStrokeColor(GOLD)
        canvas.setLineWidth(0.6)
        canvas.line(18*mm, height-15*mm, width-18*mm, height-15*mm)
        canvas.setFont("KREI", 7)
        canvas.setFillColor(MUTED)
        canvas.drawString(18*mm, height-11*mm, "KREI JOURNAL  |  한국부동산투자연구회")
        canvas.line(18*mm, 14*mm, width-18*mm, 14*mm)
        canvas.drawRightString(width-18*mm, 9*mm, str(doc.page))
    canvas.restoreState()

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("input", help="Markdown manuscript path")
    parser.add_argument("--output", default="report.pdf")
    parser.add_argument("--issue", default="KREI JOURNAL")
    args = parser.parse_args()

    font = register_korean_font()
    raw = Path(args.input).read_text(encoding="utf-8")
    styles = getSampleStyleSheet()
    styles.add(ParagraphStyle(name="KTitle", fontName=font, fontSize=24, leading=34, textColor=NAVY, alignment=TA_LEFT, spaceAfter=14))
    styles.add(ParagraphStyle(name="KSub", fontName=font, fontSize=11, leading=18, textColor=MUTED, spaceAfter=10))
    styles.add(ParagraphStyle(name="KH1", fontName=font, fontSize=17, leading=25, textColor=NAVY, spaceBefore=18, spaceAfter=10, keepWithNext=True))
    styles.add(ParagraphStyle(name="KH2", fontName=font, fontSize=13, leading=20, textColor=NAVY, spaceBefore=13, spaceAfter=7, keepWithNext=True))
    styles.add(ParagraphStyle(name="KBody", fontName=font, fontSize=9.2, leading=16, textColor=colors.HexColor("#293746"), spaceAfter=8))
    styles.add(ParagraphStyle(name="KBullet", fontName=font, fontSize=9, leading=15, leftIndent=14, firstLineIndent=-9, spaceAfter=4))
    styles.add(ParagraphStyle(name="KQuote", fontName=font, fontSize=8.5, leading=14, textColor=MUTED, leftIndent=12, borderColor=GOLD, borderWidth=0, spaceAfter=8))

    story = []
    lines = raw.splitlines()
    title = args.issue
    for line in lines:
        if line.startswith("# "):
            title = line[2:].strip()
            break
    story.extend([
        Spacer(1, 35*mm),
        Paragraph("KREI JOURNAL", ParagraphStyle(name="Brand", fontName=font, fontSize=13, leading=20, textColor=GOLD, spaceAfter=18)),
        HRFlowable(width="45%", thickness=1.4, color=GOLD, hAlign="LEFT", spaceAfter=18),
        Paragraph(escape(title), styles["KTitle"]),
        Paragraph("한국부동산투자연구회 · 편집 검토용 원고", styles["KSub"]),
        Spacer(1, 12*mm),
        Paragraph("본 파일은 편집 검토를 위한 자동 생성 시안입니다. 수치·출처·인용 및 편집 책임자의 최종 확인 전에는 외부 배포하지 마십시오.", styles["KQuote"]),
        PageBreak()
    ])
    for line in lines:
        text = line.strip()
        if not text or text == "---":
            story.append(Spacer(1, 3))
        elif text.startswith("# "):
            continue
        elif text.startswith("## "):
            story.append(Paragraph(escape(text[3:]), styles["KH1"]))
        elif text.startswith("### "):
            story.append(Paragraph(escape(text[4:]), styles["KH2"]))
        elif text.startswith("- ") or text.startswith("* "):
            story.append(Paragraph("• " + escape(text[2:]), styles["KBullet"]))
        elif text.startswith("> "):
            story.append(Paragraph(escape(text[2:]), styles["KQuote"]))
        else:
            story.append(Paragraph(escape(text), styles["KBody"]))

    doc = SimpleDocTemplate(args.output, pagesize=A4, rightMargin=19*mm, leftMargin=19*mm, topMargin=23*mm, bottomMargin=21*mm, title=title, author="한국부동산투자연구회")
    doc.build(story, onFirstPage=page_chrome, onLaterPages=page_chrome)
    print(f"Created {args.output}")

if __name__ == "__main__":
    main()
