#!/usr/bin/env python3
"""한국부동산원 '공동주택 단지 식별정보_기본정보' CSV에서 지도에 쓰는 아파트 단지 목록을 만든다.

원자료: https://www.data.go.kr/data/15106861/fileData.do (연 1회 갱신, 이용허락범위 제한 없음)
보완자료: K-apt 자료실의 '단지_기본정보.xlsx' (매주 금요일 갱신, 이용허락범위 제한 없음)
  https://www.data.go.kr/data/15073271/fileData.do , https://www.k-apt.go.kr/web/board/webReference/boardList.do
  원자료에 없는 단지(새 아파트, 임대 단지 등)만 더한다.
사용법: python3 journal/scripts/build_apartment_complexes.py <내려받은 CSV> <자료 기준일 YYYY-MM-DD> [K-apt xlsx] [K-apt 기준일]

결과: apps/subscription-insight/complexes/<지역코드 앞 2자리>.json
  regions[시군구코드] = {umds: [읍면동], rows: [[단지명, 읍면동 번호, 지번, 세대수, 동수, 사용승인연월, 도로명?]]}
  journal/data/kapt-seen.json: 이미 대조한 K-apt 단지코드. 매달 새 단지만 더하는 add_new_apartments.py가 쓴다.
  도로명은 지번이 '가-', 'BL-19'처럼 확정되지 않은 단지와 보완자료로 더한 단지에만 넣는다.
"""
import csv
import json
import re
import sys
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
from xml.etree.ElementTree import iterparse

ROOT = Path(__file__).resolve().parents[2]
APP = ROOT / "apps" / "subscription-insight"
SEEN = ROOT / "journal" / "data" / "kapt-seen.json"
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


KAPT_KINDS = {"아파트", "주상복합", "도시형 생활주택(아파트)", "도시형 생활주택(주상복합)"}
SHEET = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"


def read_kapt(path):
    """K-apt 엑셀을 {제목: 값} 행으로 읽는다. 첫 줄은 안내문, 둘째 줄은 제목이다."""
    with zipfile.ZipFile(path) as book:
        strings = []
        if "xl/sharedStrings.xml" in book.namelist():
            for _, node in iterparse(book.open("xl/sharedStrings.xml")):
                if node.tag == SHEET + "si":
                    strings.append("".join(part.text or "" for part in node.iter(SHEET + "t")))
                    node.clear()
        titles = None
        for _, node in iterparse(book.open("xl/worksheets/sheet1.xml")):
            if node.tag != SHEET + "row":
                continue
            row = {}
            for cell in node.iter(SHEET + "c"):
                value = cell.find(SHEET + "v")
                text = value.text if value is not None else "".join(part.text or "" for part in cell.iter(SHEET + "t"))
                row[re.match("[A-Z]+", cell.get("r")).group()] = strings[int(text)] if cell.get("t") == "s" else (text or "")
            node.clear()
            if titles:
                yield {title: row.get(column, "") for column, title in titles.items()}
            elif "단지코드" in row.values():
                titles = {column: title for column, title in row.items() if title}


def plain_name(value):
    return re.sub(r"[^0-9a-z가-힣]|아파트$", "", re.sub(r"\s|아파트", "", value.lower()))


def same_brand(one, other, city, umd):
    """이름 앞의 지역명을 떼면 한쪽이 다른 쪽을 포함하는지 본다. 예: 삼척 지웰아파트, 교동지웰"""
    places = "|".join(re.escape(re.sub(r"[시군구읍면리]$", "", word)) for word in [re.sub(r"시.*", "시", city)] + umd.split())
    one, other = (re.sub(f"^({places})", "", plain_name(value)) for value in (one, other))
    return bool(one and other) and (one in other or other in one)


def road_key(value):
    found = re.findall(r"(\S+(?:로|길))\s+(\d+(?:-\d+)?)", value or "")
    return found[-1] if found else None


def lots_in(address, umd):
    dong = re.escape(umd.split()[-1])
    lots = []
    for mountain, main_no, sub_no in re.findall(dong + r"\s+(산)?\s*(\d+)(?:-(\d*))?(?=\s|$|,)", address):
        if main_no.strip("0"):  # 지번이 정해지지 않은 단지는 0으로 적혀 있다.
            lots.append(mountain + main_no + (f"-{sub_no}" if sub_no.strip("0") else ""))
    return lots


def write_seen(as_of, seen):
    SEEN.write_text(json.dumps({"asOf": as_of, "codes": sorted(seen)}, separators=(",", ":")) + "\n", "utf-8")


def add_kapt(path, as_of, regions, roads, codes, seen, added=None):
    """원자료에 없는 K-apt 단지를 더한다. 지번, 도로명, 이름 중 하나라도 같으면 이미 있는 단지로 본다.

    seen에 있는 단지코드는 건너뛰고, 이번에 판단한 단지코드를 seen에 더한다. 정보가 부족한 단지는 다음에 다시 본다.
    """
    short = {re.sub(r"시(?=\S+구$)", "", squash(name)): code for code, name in codes.items()}
    short.update({squash(name): code for code, name in codes.items()})
    short["세종특별자치시"] = "36110"
    lots, names = defaultdict(list), defaultdict(list)
    for code, region in regions.items():
        for row in region["rows"]:
            umd = region["umds"][row[1]]
            lots[(code, umd, row[2])].append(row)
            names[(code, umd)].append(row)
    result = Counter()
    for item in read_kapt(path):
        if item["단지코드"] in seen:
            result["이미 대조함"] += 1
            continue
        code = short.get(squash(item["시도"] + item["시군구"]))
        umd = f"{item['읍면']} {item['동리']}".strip()
        name = re.sub(r"\s+", " ", item["단지명"]).strip()
        households, buildings = (int(float(item[key] or 0)) for key in ("세대수", "동수"))
        approved = re.sub(r"\D", "", item["사용승인일"])[:6]
        if item["단지분류"] not in KAPT_KINDS:
            result["아파트 아님"] += 1
            seen.add(item["단지코드"])
            continue
        if not code or not umd or not households or len(approved) != 6:
            result["정보 부족"] += 1
            continue
        near = names[(code, umd)]
        if re.search("[읍면]$", umd):  # '리'가 빠진 주소는 그 읍·면 전체와 비교한다.
            near = [row for (city, dong), rows in names.items() if city == code and dong.startswith(umd) for row in rows]
        found, road = lots_in(item["법정동주소"], umd), road_key(item["도로명주소"])
        plain = plain_name(name)
        same_lot = [row for lot in found for row in lots.get((code, umd, lot), [])]
        # 지번이 같아도 준공 시기, 세대수, 이름, 도로명이 모두 다르면 다른 단지다.
        if same_lot and not (all(abs(int(row[5][:4] or 0) - int(approved[:4])) >= 3 and row[3] != households
                                 and plain_name(row[0]) not in plain and plain not in plain_name(row[0]) for row in same_lot)
                             and road and (code, *road) not in roads):
            result["지번 같음"] += 1
        elif road and (code, *road) in roads:
            result["도로명 같음"] += 1
        elif any(plain_name(row[0]) == plain or (row[3] == households and (
                row[5][:4] == approved[:4] or abs(int(row[5][:4] or 0) - int(approved[:4])) <= 2
                and same_brand(row[0], name, item["시군구"], umd))) for row in near):
            result["이름·세대수 같음"] += 1
        elif not found and not road:
            result["주소 없음"] += 1
            continue
        else:
            region = regions[code]
            if umd not in region["umds"]:
                region["umds"].append(umd)
            record = [name, region["umds"].index(umd), found[0] if found else "", households, buildings, approved]
            if road:  # 새 단지는 지번이 준공 뒤 바뀌는 일이 많아 도로명도 넣는다.
                record.append(" ".join(road))
            region["rows"].append(record)
            names[(code, umd)].append(record)
            for lot in found:
                lots[(code, umd, lot)].append(record)
            if road:
                roads.add((code, *road))
            result["추가"] += 1
            if added is not None:
                added.append((code, umd, record))
            if approved[:4] >= as_of[:4]:
                result[f"추가 중 {approved[:4]}년"] += 1
        seen.add(item["단지코드"])
    return result


def main():
    source, as_of = sys.argv[1], sys.argv[2]
    codes = {row["lawd_cd"]: row["region_name"] for row in json.loads((APP / "region-codes.json").read_text("utf-8"))}
    by_name = {squash(name): code for code, name in codes.items()}
    dongs = json.loads((ROOT / "journal/data/market-series-dongs.json").read_text("utf-8"))
    regions = defaultdict(lambda: {"umds": [], "rows": []})
    seen, roads, unmapped, total = set(), set(), defaultdict(int), 0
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
            if road_key(row["도로명주소"]):
                roads.add((code, *road_key(row["도로명주소"])))
            region = regions[code]
            if umd not in region["umds"]:
                region["umds"].append(umd)
            record = [name, region["umds"].index(umd), jibun, households, buildings, approved]
            if not JIBUN.match(jibun):
                record.append(row["도로명주소"].strip())
            region["rows"].append(record)
    body = {"source": "한국부동산원 공동주택 단지 식별정보", "asOf": as_of}
    if len(sys.argv) > 4:
        kapt_seen = set()
        print("K-apt 대조:", dict(add_kapt(sys.argv[3], as_of, regions, roads, codes, kapt_seen)))
        write_seen(sys.argv[4], kapt_seen)
        body.update(addedSource="국토교통부 K-apt 단지 기본정보", addedAsOf=sys.argv[4])
    out = APP / "complexes"
    out.mkdir(exist_ok=True)
    groups = defaultdict(dict)
    for code in sorted(regions):
        regions[code]["rows"].sort(key=lambda item: -item[3])
        groups[code[:2]][code] = regions[code]
    for prefix, group in groups.items():
        (out / f"{prefix}.json").write_text(json.dumps({**body, "regions": group}, ensure_ascii=False, separators=(",", ":")) + "\n", "utf-8")
    kept = sum(len(region["rows"]) for region in regions.values())
    print(f"아파트 {total}건 중 {kept}건 저장, 지역 {len(regions)}/{len(codes)}곳, 파일 {len(groups)}개")
    print("자료 없는 지역:", [codes[code] for code in codes if code not in regions])
    print("지역을 찾지 못한 단지:", sum(unmapped.values()), dict(sorted(unmapped.items(), key=lambda item: -item[1])[:40]))


if __name__ == "__main__":
    main()
