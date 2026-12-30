#!/usr/bin/env python3
"""저장소에 모아 둔 매매·전월세 거래자료로 지도 단지 목록에 평형 구간을 더한다.

사용법: python3 journal/scripts/add_floor_areas.py [시작월 YYYYMM, 기본 201903]

원자료: 국토교통부 실거래가를 월별로 모은 journal/data/molit(-rent)/archive-index.json의 공개 파일.
      파일은 저장하지 않고 읽으면서 센다(약 0.5GB, 1분 안팎). 취소된 매매는 뺀다.
결과: complexes/<앞 2자리>.json 각 단지의 8번째 값. 신고된 전용면적이 속한 구간의 합이다.
      1=40㎡ 이하, 2=40~60㎡, 4=60~85㎡, 8=85~120㎡, 16=120㎡ 초과 (㎡는 반올림, map.js의 AREA_BANDS와 같다)
build_apartment_complexes.py로 목록을 새로 만들었으면 이 스크립트도 다시 실행한다.
"""
import csv
import gzip
import io
import json
import re
import sys
import urllib.request
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
COMPLEXES = ROOT / "apps" / "subscription-insight" / "complexes"
INDEXES = [ROOT / "journal" / "data" / name / "archive-index.json" for name in ("molit", "molit-rent")]
LIMITS = (40, 60, 85, 120)
ENOUGH, STRAY = 100, 2  # 신고가 100건 이상인 단지에서 1~2건뿐인 구간은 면적을 잘못 적은 신고로 본다.
FIELDS = ("region_code", "legal_dong", "apartment_name", "lot_number", "build_year", "exclusive_area_sqm")


def area_band(area):
    return 1 << sum(area > limit for limit in LIMITS)


def squash(value):
    return re.sub(r"\s", "", str(value or "")).lower()


def name_key(value):
    return re.sub(r"아파트|[()（）,.·-]", "", squash(value))


def read_month(url):
    for attempt in range(3):
        try:
            with urllib.request.urlopen(url, timeout=60) as response:
                raw = response.read()
            break
        except OSError:
            if attempt == 2:
                raise
    found = Counter()
    rows = csv.reader(io.TextIOWrapper(gzip.GzipFile(fileobj=io.BytesIO(raw)), encoding="utf-8-sig", newline=""))
    header = next(rows)
    columns = [header.index(field) for field in FIELDS]
    cancelled = header.index("cancellation_type_raw") if "cancellation_type_raw" in header else None
    for row in rows:
        if cancelled is not None and row[cancelled].strip():
            continue
        *place, area = (row[column] for column in columns)
        try:
            found[(*place, area_band(round(float(area))))] += 1
        except ValueError:
            continue
    return found


class Matcher:
    """map.js의 mergeComplexes와 같은 순서(지번, 단지명)로 거래를 단지에 붙인다."""

    def __init__(self, regions):
        self.lots, self.names = defaultdict(list), defaultdict(list)
        for code, region in regions.items():
            for row in region["rows"]:
                umd = squash(region["umds"][row[1]])
                if row[2]:
                    self.lots[(code, umd, squash(row[2]))].append(row)
                self.names[(code, umd, name_key(row[0]))].append(row)

    def find(self, code, umd, name, jibun, year):
        umd, key = squash(umd), name_key(name)
        on_lot = self.lots.get((code, umd, squash(jibun)), [])
        same = [row for row in on_lot if name_key(row[0]) == key]
        if same:
            return same[0]
        if len(on_lot) == 1:
            return on_lot[0]
        similar = [row for row in on_lot if key and name_key(row[0]) and (key in name_key(row[0]) or name_key(row[0]) in key)]
        if similar:
            return similar[0]
        for row in on_lot:
            if row[5][:4] == year:
                return row
        named = self.names.get((code, umd, key), [])
        return named[0] if len(named) == 1 else None


def add_areas(regions, deals):
    matcher, bands, missed = Matcher(regions), defaultdict(Counter), 0
    for (code, umd, name, jibun, year, band), count in deals.items():
        row = matcher.find(code, umd, name, jibun, year)
        if row is None:
            missed += count
        else:
            bands[id(row)][band] += count
    for region in regions.values():
        for row in region["rows"]:
            del row[7:]
            if id(row) in bands:
                found = bands[id(row)]
                enough = sum(found.values()) >= ENOUGH
                row += [""] * (7 - len(row)) + [sum(band for band, count in found.items() if not (enough and count <= STRAY))]
    return len(bands), missed


def main():
    first = sys.argv[1] if len(sys.argv) > 1 else "201903"
    urls = [month["downloadUrl"] for index in INDEXES for month in json.loads(index.read_text("utf-8"))["months"] if month["month"] >= first]
    deals = Counter()
    with ProcessPoolExecutor(8) as pool:
        for found in pool.map(read_month, urls):
            deals.update(found)
    files = {path: json.loads(path.read_text("utf-8")) for path in sorted(COMPLEXES.glob("*.json"))}
    regions = {code: region for body in files.values() for code, region in body["regions"].items()}
    matched, missed = add_areas(regions, deals)
    for path, body in files.items():
        path.write_text(json.dumps(body, ensure_ascii=False, separators=(",", ":")) + "\n", "utf-8")
    total = sum(len(region["rows"]) for region in regions.values())
    print(f"{len(urls)}개월 거래 {sum(deals.values()):,}건 중 {missed:,}건은 단지를 찾지 못함")
    print(f"단지 {total:,}곳 중 평형 확인 {matched:,}곳 ({matched / total:.1%})")


if __name__ == "__main__":
    main()
