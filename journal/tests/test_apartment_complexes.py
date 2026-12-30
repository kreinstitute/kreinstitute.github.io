import sys
import unittest
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import build_apartment_complexes as build
from add_floor_areas import add_areas, area_band
from add_new_apartments import latest_post

CODES = {"11380": "서울특별시 은평구"}


def kapt(code, name, lot, road, households=300, approved="20260901", kind="아파트"):
    return {"시도": "서울특별시", "시군구": "은평구", "읍면": "", "동리": "대조동", "단지코드": code, "단지명": name, "단지분류": kind,
            "법정동주소": f"서울특별시 은평구 대조동 {lot} {name}", "도로명주소": f"서울특별시 은평구 {road}", "사용승인일": approved,
            "동수": "3", "세대수": str(households)}


def region():
    return {"11380": {"umds": ["대조동"], "rows": [["삼성타운", 0, "15-79", 178, 2, "199911"]]}}


class ApartmentComplexTests(unittest.TestCase):
    def add(self, items, seen):
        regions, added, original = region(), [], build.read_kapt
        build.read_kapt = lambda path: iter(items)
        try:
            result = build.add_kapt("", "2026-12-25", regions, {("11380", "역말로", "10")}, CODES, seen, added)
        finally:
            build.read_kapt = original
        return result, regions["11380"]["rows"], added

    def test_adds_only_complexes_that_are_new(self):
        seen = {"A1"}
        result, rows, added = self.add([
            kapt("A1", "이미 본 단지", "1", "역말로 1"), kapt("A2", "삼성타운아파트", "15-79", "역말로 2", 178, "19991101"),
            kapt("A3", "도로명 같은 단지", "20", "역말로 10"), kapt("A4", "새아파트", "88", "역말로 150", 2451),
            kapt("A5", "오피스텔", "90", "역말로 151", kind="연립주택")], seen)
        self.assertEqual([row[0] for _, _, row in added], ["새아파트"])
        self.assertEqual(rows[-1], ["새아파트", 0, "88", 2451, 3, "202609", "역말로 150"])
        self.assertEqual(result["이미 대조함"], 1)
        self.assertEqual(seen, {"A1", "A2", "A3", "A4", "A5"})

    def test_incomplete_complex_is_checked_again_next_time(self):
        seen = set()
        self.add([kapt("A6", "승인 전 단지", "91", "역말로 152", approved="")], seen)
        self.assertEqual(seen, set())

    def test_finds_latest_post(self):
        html = "".join(f'<a href="#" onclick="javascript:goCheck({seq}, 0);">\n K-apt 관리비공개의무단지 기본정보({day})\n</a>'
                       for seq, day in ((5, "2026.12.25."), (9, "2027.01.01."), (7, "2026.12.18.")))
        self.assertEqual(latest_post(html), ("9", "2027-01-01"))
        with self.assertRaises(ValueError):
            latest_post("<html></html>")

    def test_area_bands(self):
        self.assertEqual([area_band(area) for area in (40, 41, 60, 85, 86, 120, 121)], [1, 2, 2, 4, 8, 8, 16])
        regions = region()
        matched, missed = add_areas(regions, Counter({
            ("11380", "대조동", "삼성타운", "15-79", "1999", 2): 3, ("11380", "대조동", "삼성타운(주)", "15-79", "1999", 4): 1,
            ("11380", "대조동", "없는단지", "1", "2000", 4): 2}))
        self.assertEqual((matched, missed), (1, 2))
        self.assertEqual(regions["11380"]["rows"][0], ["삼성타운", 0, "15-79", 178, 2, "199911", "", 6])

    def test_ignores_stray_area_in_busy_complex(self):
        regions = region()
        add_areas(regions, Counter({("11380", "대조동", "삼성타운", "15-79", "1999", 4): 150, ("11380", "대조동", "삼성타운", "15-79", "1999", 8): 1}))
        self.assertEqual(regions["11380"]["rows"][0][7], 4)


if __name__ == "__main__":
    unittest.main()
