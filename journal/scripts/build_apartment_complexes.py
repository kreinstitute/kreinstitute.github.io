#!/usr/bin/env python3
"""한국부동산원 '공동주택 단지 식별정보_기본정보' CSV에서 지도에 쓰는 아파트 단지 목록을 만든다.

원자료: https://www.data.go.kr/data/15106861/fileData.do (연 1회 갱신, 이용허락범위 제한 없음)
사용법: python3 journal/scripts/build_apartment_complexes.py <내려받은 CSV> <자료 기준일 YYYY-MM-DD>

결과: apps/subscription-insight/complexes/<지역코드 앞 2자리>.json
  regions[시군구코드] = {umds: [읍면동], rows: [[단지명, 읍면동 번호, 지번, 세대수, 동수, 사용승인연월, 도로명?]]}
  도로명은 지번이 '가-', 'BL-19'처럼 확정되지 않은 단지에만 넣는다.
"""
import csv
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
APP = ROOT / "apps" / "subscription-insight"
JIBUN = re.compile(r"^(산)?\d+(-\d+)?$")
# 원자료가 옛 행정구역을 쓰는 곳. 여러 구로 나뉜 지역은 법정동 대응표(market-series-dongs.json)로 옮긴다.
SPLIT = {"28110": "28:중구", "28140": "28:동구", "28260": "28:서구", "41590": "41:화성시"}
# 대응표에 없는 법정동. 카카오 주소 검색의 법정동 코드로 2026-12-29에 확인했다.
EXTRA_DONGS = {
    ("28110", "인현동"): "28125", ("28110", "운북동"): "28155",
    ("41590", "여울동"): "41597", ("41590", "기안동"): "41593", ("41590", "우정읍 화산리"): "41591",
    ("41590", "비봉면 구포리"): "41593", ("41590", "향남읍 구문천리"): "41591", ("41590", "남양읍 무송리"): "41591",
    ("41590", "매송면 야목리"): "41593", ("41590", "송산면 육일리"): "41591", ("41590", "양감면 송산리"): "41591",
}
RENAMED_DONGS = {("41590", "오산동"): "여울동"}
MERGED_SIDO = {"29": "전남광주통합특별시", "46": "전남광주통합특별시"}


def squash(value):
    return re.sub(r"\s", "", value or "")


def split_code(old, umd, jibun, dongs):
    if (old, umd) == ("41590", "능동"):  # 능동은 지번에 따라 병점구와 동탄구로 나뉜다.
        number = int(re.match(r"\d+", jibun).group())
        return "41595" if number in (1039, 1041) or number >= 1282 else "41597"
    table = dongs[SPLIT[old]]
    return EXTRA_DONGS.get((old, umd)) or table.get(umd) or table.get(umd.split()[-1]) or ""


def main():
    source, as_of = sys.argv[1], sys.argv[2]
    codes = {row["lawd_cd"]: row["region_name"] for row in json.loads((APP / "region-codes.json").read_text("utf-8"))}
    by_name = {squash(name): code for code, name in codes.items()}
    dongs = json.loads((ROOT / "journal/data/market-series-dongs.json").read_text("utf-8"))
    regions = defaultdict(lambda: {"umds": [], "rows": []})
    seen, unmapped, total = set(), defaultdict(int), 0
    with open(source, encoding="cp949", newline="") as handle:
        for row in csv.DictReader(handle):
            if row["단지종류"].strip() != "1":
                continue
            total += 1
            old = row["필지고유번호"][:5]
            parts = row["주소"].split()
            # 주소: 시도 / 시군구(세종은 없음) / 읍면동(리) / 지번
            rest = parts[1:] if old == "36110" else parts[2:]
            if len(rest) > 1 and not re.search(r"[동리가로읍면]$", rest[-1]):
                jibun, umd = rest[-1], " ".join(rest[:-1])
            else:
                jibun, umd = "", " ".join(rest)
            umd = RENAMED_DONGS.get((old, umd), umd)
            code = old
            if old in SPLIT:
                code = split_code(old, umd, jibun, dongs)
            elif old[:2] in MERGED_SIDO:
                code = by_name.get(squash(MERGED_SIDO[old[:2]] + parts[1]), "")
            if code not in codes:
                unmapped[(old, umd)] += 1
                continue
            name = re.sub(r"\s+", " ", row["단지명_공시가격"]).strip()
            name = re.sub(r"(?<=.)\(\d+-\d+\)$", "", name).strip()  # 이름 뒤에 붙은 지번 표기 "(256-0)"
            households, buildings = int(float(row["세대수"])), int(float(row["동수"]))
            approved = re.sub(r"\D", "", row["사용승인일"])[:6]
            key = (code, umd, jibun, name, households, approved)
            if key in seen:
                continue
            seen.add(key)
            region = regions[code]
            if umd not in region["umds"]:
                region["umds"].append(umd)
            record = [name, region["umds"].index(umd), jibun, households, buildings, approved]
            if not JIBUN.match(jibun):
                record.append(row["도로명주소"].strip())
            region["rows"].append(record)
    out = APP / "complexes"
    out.mkdir(exist_ok=True)
    groups = defaultdict(dict)
    for code in sorted(regions):
        regions[code]["rows"].sort(key=lambda item: -item[3])
        groups[code[:2]][code] = regions[code]
    for prefix, group in groups.items():
        body = {"source": "한국부동산원 공동주택 단지 식별정보", "asOf": as_of, "regions": group}
        (out / f"{prefix}.json").write_text(json.dumps(body, ensure_ascii=False, separators=(",", ":")) + "\n", "utf-8")
    kept = sum(len(region["rows"]) for region in regions.values())
    print(f"아파트 {total}건 중 {kept}건 저장, 지역 {len(regions)}/{len(codes)}곳, 파일 {len(groups)}개")
    print("자료 없는 지역:", [codes[code] for code in codes if code not in regions])
    print("지역을 찾지 못한 단지:", sum(unmapped.values()), dict(sorted(unmapped.items(), key=lambda item: -item[1])[:40]))


if __name__ == "__main__":
    main()
