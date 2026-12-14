import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from build_lawd_codes import discover_download_url, make_lawd_rows


class BuildLawdCodesTests(unittest.TestCase):
    def test_discovers_official_attachment(self):
        url, file_id = discover_download_url(b'<a href="?atchFileId=FILE_000001234567">download</a>')
        self.assertEqual(file_id, "FILE_000001234567")
        self.assertIn(file_id, url)

    def test_groups_siggus_and_excludes_parent_sido(self):
        csv_text = (
            "법정동코드,시도명,시군구명,읍면동명\n"
            "1100000000,서울특별시,,\n"
            "1111000000,서울특별시,종로구,\n"
            "1111010100,서울특별시,종로구,청운동\n"
            "1111010200,서울특별시,종로구,신교동\n"
            "2611000000,부산광역시,중구,\n"
            "3611000000,세종특별자치시,,\n"
        )
        self.assertEqual(
            make_lawd_rows(csv_text),
            [("11110", "서울특별시 종로구"), ("26110", "부산광역시 중구"),
             ("36110", "세종특별자치시")],
        )

    def test_rejects_conflicting_labels(self):
        csv_text = (
            "법정동코드,시도명,시군구명\n"
            "1111000000,서울특별시,종로구\n"
            "1111010100,서울특별시,중구\n"
        )
        with self.assertRaisesRegex(ValueError, "Conflicting region labels"):
            make_lawd_rows(csv_text)

    def test_rejects_empty_source(self):
        with self.assertRaisesRegex(ValueError, "No valid 5-digit"):
            make_lawd_rows("법정동코드,시도명,시군구명\n")


if __name__ == "__main__":
    unittest.main()
