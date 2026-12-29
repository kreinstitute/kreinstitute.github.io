#!/usr/bin/env python3
"""K-apt 자료실의 최신 '단지_기본정보.xlsx'를 받아 지도 단지 목록에 없는 새 아파트만 더한다.

사용법: python3 journal/scripts/add_new_apartments.py <내려받을 폴더>
        python3 journal/scripts/add_new_apartments.py --file <xlsx> <자료 기준일 YYYY-MM-DD>

원자료: https://www.k-apt.go.kr/web/board/webReference/boardList.do (매주 금요일 갱신, 이용허락범위 제한 없음)
이미 대조한 단지(journal/data/kapt-seen.json)는 건너뛴다. 기존 단지는 고치거나 지우지 않는다.
바꾸는 파일: 단지가 늘어난 complexes/<앞 2자리>.json, kapt-seen.json, map.js의 COMPLEX_LIST_VERSION
끝나면 바뀐 파일과 더한 단지를 출력한다. 새 자료가 없거나 이상하면 아무 파일도 바꾸지 않는다.
"""
import http.cookiejar
import json
import re
import sys
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_apartment_complexes import APP, ROOT, SEEN, add_kapt, write_seen  # noqa: E402

SITE = "https://www.k-apt.go.kr"
BOARD = SITE + "/web/board/webReference/"
MAX_BYTES = 60 * 1024 * 1024
MAX_ADDED = 400  # 한 달에 이보다 많이 늘면 자료 형식이 바뀐 것으로 보고 멈춘다.


def latest_post(html):
    """자료실 목록에서 가장 최근 '기본정보' 글의 번호와 기준일을 찾는다."""
    posts = re.findall(r"goCheck\((\d+),\s*0\);?\"[^>]*>\s*[^<]*기본정보\((\d{4})\.(\d{1,2})\.(\d{1,2})\.?\)", html)
    if not posts:
        raise ValueError("K-apt 자료실에서 단지 기본정보 글을 찾지 못했습니다.")
    seq, year, month, day = max(posts, key=lambda post: tuple(map(int, post[1:])))
    return seq, f"{year}-{int(month):02d}-{int(day):02d}"


class Board:
    def __init__(self):
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        self.opener.addheaders = [("User-Agent", "Mozilla/5.0"), ("Referer", BOARD + "boardList.do")]

    def open(self, url, data=None):
        body = urllib.parse.urlencode(data).encode() if data is not None else None
        return self.opener.open(urllib.request.Request(url, body), timeout=90)

    def text(self, *args):
        with self.open(*args) as response:
            return response.read().decode("utf-8", "replace")

    def latest(self):
        self.token = re.search(r'name="_csrf" content="([^"]+)"', self.text(BOARD + "boardList.do")).group(1)
        return latest_post(self.text(BOARD + "boardListAjax.do", {
            "scode": "01", "boardType": "03", "pageNo": "1", "stype": "", "keyword": "", "_csrf": self.token}))

    def download(self, seq, as_of, folder):
        view = self.text(BOARD + "boardView.do", {
            "seq": seq, "boardSecret": "0", "boardType": "03", "pageNo": "1", "keyword": "", "board_pwd": "",
            "scodeT": "01", "_csrf": self.token})
        if as_of.replace("-", ".") not in view:
            raise ValueError("자료실 글을 열지 못했습니다.")
        name = f"{as_of.replace('-', '')}_단지_기본정보.xlsx"
        query = urllib.parse.urlencode({"key": 1, "fileName": name})
        with self.open(f"{SITE}/cmm/file/BOARD/fileDownload.do?{query}") as response:
            content = response.read(MAX_BYTES + 1)
        if len(content) > MAX_BYTES:
            raise ValueError("파일이 예상보다 큽니다.")
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / f"kapt-{as_of}.xlsx"
        path.write_bytes(content)
        if not zipfile.is_zipfile(path):
            raise ValueError(f"받은 파일이 엑셀 파일이 아닙니다. 첨부파일 이름이 {name}인지 확인하세요.")
        print(f"받은 파일: {name} ({len(content) / 1e6:.1f}MB)")
        return path


def merge(path, as_of):
    known = json.loads(SEEN.read_text("utf-8"))
    codes = {row["lawd_cd"]: row["region_name"] for row in json.loads((APP / "region-codes.json").read_text("utf-8"))}
    files = {item: json.loads(item.read_text("utf-8")) for item in sorted((APP / "complexes").glob("*.json"))}
    regions = {code: region for body in files.values() for code, region in body["regions"].items()}
    roads = {(code, *row[6].split()[-2:]) for code, region in regions.items() for row in region["rows"]
             if len(row) > 6 and len(row[6].split()) >= 2}
    before = {code: len(region["rows"]) for code, region in regions.items()}
    seen, added = set(known["codes"]), []
    result = add_kapt(path, as_of, regions, roads, codes, seen, added)
    print(f"K-apt {as_of} 대조:", dict(result))
    if result["이미 대조함"] < len(known["codes"]) * 0.9:
        raise ValueError("이미 대조한 단지가 너무 적습니다. 파일 형식이 바뀌었는지 확인하세요.")
    if len(added) > MAX_ADDED:
        raise ValueError(f"새 단지가 {len(added)}곳으로 너무 많습니다. 자료를 확인하세요.")
    changed = []
    if added:
        for item, body in files.items():
            grown = [code for code, region in body["regions"].items() if len(region["rows"]) != before[code]]
            if not grown:
                continue
            for code in grown:
                body["regions"][code]["rows"].sort(key=lambda row: -row[3])
            body["addedAsOf"] = as_of
            item.write_text(json.dumps(body, ensure_ascii=False, separators=(",", ":")) + "\n", "utf-8")
            changed.append(item)
        script = APP / "map.js"
        text, count = re.subn(r'COMPLEX_LIST_VERSION="[\d-]+"', f'COMPLEX_LIST_VERSION="{as_of.replace("-", "")}"', script.read_text("utf-8"))
        if count != 1:
            raise ValueError("map.js에서 COMPLEX_LIST_VERSION을 찾지 못했습니다.")
        script.write_text(text, "utf-8")
        write_seen(as_of, seen)
        changed += [script, SEEN]
    print(f"새 단지 {len(added)}곳")
    for code, umd, row in sorted(added, key=lambda entry: -entry[2][3]):
        print(f"- {codes[code]} {umd} {row[2]} | {row[0]} | {row[3]:,}세대 | {row[5]} | {row[6] if len(row) > 6 else ''}")
    print("바뀐 파일:", *(str(item.relative_to(ROOT)) for item in changed), sep="\n  ")


def main():
    if sys.argv[1] == "--file":
        return merge(Path(sys.argv[2]), sys.argv[3])
    board = Board()
    seq, as_of = board.latest()
    known = json.loads(SEEN.read_text("utf-8"))["asOf"]
    if as_of <= known:
        print(f"새 자료 없음: 자료실 최신 {as_of}, 지도 반영 {known}")
        return None
    return merge(board.download(seq, as_of, Path(sys.argv[1])), as_of)


if __name__ == "__main__":
    main()
