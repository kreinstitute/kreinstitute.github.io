import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from build_lawd_codes import (
    build_file_download_url,
    discover_dataset_keys,
    make_lawd_rows,
)


class BuildLawdCodesTests(unittest.TestCase):
    def test_discovers_portal_download_button_keys(self):
        html = b'<a onclick="fileDataDown(\'PUBLIC_PK\', \'uddi:DATASET_KEY\')">download</a>'
        self.assertEqual(discover_dataset_keys(html), ("PUBLIC_PK", "uddi:DATASET_KEY"))

    def test_builds_encoded_download_url(self):
        url = build_file_download_url("FILE_123", "1", "전국 법정동.csv")
        self.assertIn("atchFileId=FILE_123", url)
        self.assertIn("dataNm=%EC%A0%84%EA%B5%AD", url)

    def test_rejects_missing_download_button_keys(self):
        with self.assertRaisesRegex(ValueError, "fileDataDown"):
            discover_dataset_keys(b"<html>no download action</html>")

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


    def test_http_get_retries_transient_timeout(self):
        from unittest.mock import MagicMock, patch
        import urllib.error
        import build_lawd_codes
        response = MagicMock()
        response.__enter__.return_value.read.return_value = b"ok"
        with patch("build_lawd_codes.urllib.request.urlopen", side_effect=[urllib.error.URLError("timed out"), response]) as mocked, patch("build_lawd_codes.time.sleep"):
            self.assertEqual(build_lawd_codes.http_get("https://example.test/data"), b"ok")
        self.assertEqual(mocked.call_count, 2)

    def test_http_get_does_not_retry_permanent_http_error(self):
        from unittest.mock import patch
        import urllib.error
        import build_lawd_codes
        error = urllib.error.HTTPError("https://example.test/data", 404, "not found", {}, None)
        with patch("build_lawd_codes.urllib.request.urlopen", side_effect=error) as mocked:
            with self.assertRaises(urllib.error.HTTPError):
                build_lawd_codes.http_get("https://example.test/data")
        self.assertEqual(mocked.call_count, 1)

    def run_main_with_portal_down(self, directory, *extra, count=1, age_days=1):
        import json
        from datetime import datetime, timedelta, timezone
        from unittest.mock import patch
        import build_lawd_codes
        output, manifest = Path(directory) / "codes.csv", Path(directory) / "manifest.json"
        output.write_text("lawd_cd,region_name\n11110,서울특별시 종로구\n", encoding="utf-8")
        retrieved = datetime.now(timezone.utc) - timedelta(days=age_days)
        manifest.write_text(json.dumps({"retrieved_at_utc": retrieved.isoformat(), "lawd_code_count": count}), encoding="utf-8")
        before = output.read_bytes(), manifest.read_bytes()
        argv = ["build_lawd_codes.py", "--output", str(output), "--manifest", str(manifest), *extra]
        error = build_lawd_codes.PortalUnavailableError("timed out")
        with patch.object(sys, "argv", argv), patch("build_lawd_codes.http_get", side_effect=error):
            build_lawd_codes.main()
        self.assertEqual((output.read_bytes(), manifest.read_bytes()), before)

    def test_portal_outage_keeps_recent_verified_list(self):
        import tempfile
        with tempfile.TemporaryDirectory() as directory:
            self.run_main_with_portal_down(directory, "--fallback-max-age-days", "30")

    def test_portal_outage_fails_without_usable_list(self):
        import tempfile
        cases = (([], {}), (["--fallback-max-age-days", "30"], {"age_days": 31}),
                 (["--fallback-max-age-days", "30"], {"count": 2}))
        for extra, options in cases:
            with self.subTest(extra=extra, options=options), tempfile.TemporaryDirectory() as directory:
                with self.assertRaises(RuntimeError):
                    self.run_main_with_portal_down(directory, *extra, **options)


if __name__ == "__main__":
    unittest.main()
