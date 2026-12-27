import io
import json
import sys
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest.mock import MagicMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import fetch_molit_apt_rent as collector


class MolitRentFetchTests(unittest.TestCase):
    def test_url_encodes_service_key_once(self):
        url = collector.build_request_url("abc%2Bdef%3D", "11110", "202611", 1, 1000)
        self.assertIn("serviceKey=abc%2Bdef%3D", url)
        self.assertIn("LAWD_CD=11110", url)
        self.assertIn("DEAL_YMD=202611", url)

    def test_reads_nationwide_district_code_format(self):
        with tempfile.TemporaryDirectory() as directory:
            codes = Path(directory) / "codes.csv"
            codes.write_text(
                "lawd_cd,region_name\n11110,서울특별시 종로구\n",
                encoding="utf-8",
            )
            self.assertEqual(
                collector.read_codes(codes),
                [("11110", "서울특별시 종로구")],
            )

    def test_zero_transaction_district_is_recorded(self):
        payload = (
            b'<response><header><resultCode>000</resultCode><resultMsg>OK</resultMsg></header>'
            b'<body><totalCount>0</totalCount><items/></body></response>'
        )
        with tempfile.TemporaryDirectory() as directory, patch.object(
            collector, "fetch_page", return_value=payload
        ):
            result = collector.fetch_district(
                "key", "11110", "서울특별시 종로구", "202611", Path(directory), 1000
            )
        self.assertEqual(result["status"], "no_data")
        self.assertEqual(result["total_count"], 0)

    def test_transaction_xml_is_saved(self):
        payload = (
            b'<response><header><resultCode>000</resultCode><resultMsg>OK</resultMsg></header>'
            b'<body><totalCount>1</totalCount><items><item/></items></body></response>'
        )
        with tempfile.TemporaryDirectory() as directory, patch.object(
            collector, "fetch_page", return_value=payload
        ):
            result = collector.fetch_district(
                "key", "11110", "서울특별시 종로구", "202611", Path(directory), 1000
            )
            self.assertTrue((Path(directory) / "11110_page_0001.xml").is_file())
        self.assertEqual(result["status"], "collected")
        self.assertEqual(result["item_count"], 1)

    def test_retries_transient_http_503(self):
        response = MagicMock()
        response.__enter__.return_value.read.return_value = b"ok"
        failure = urllib.error.HTTPError(
            "https://example.test", 503, "unavailable", {}, None
        )
        with patch.object(
            collector.urllib.request, "urlopen", side_effect=[failure, response]
        ) as request, patch.object(collector.time, "sleep"):
            result = collector.fetch_page("key", "11110", "202611", 1, 1000)
        self.assertEqual(result, b"ok")
        self.assertEqual(request.call_count, 2)

    def test_permanent_http_400_fails_without_retry(self):
        failure = urllib.error.HTTPError(
            "https://example.test", 400, "bad request", {}, None
        )
        with patch.object(
            collector.urllib.request, "urlopen", side_effect=failure
        ) as request:
            with self.assertRaises(RuntimeError):
                collector.fetch_page("key", "11110", "202611", 1, 1000)
        self.assertEqual(request.call_count, 1)

    def test_service_access_fails_fast_for_unregistered_key(self):
        payload = (
            b'<response><header><resultCode>30</resultCode>'
            b'<resultMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</resultMsg></header>'
            b'<body><totalCount>0</totalCount></body></response>'
        )
        with patch.object(collector, "fetch_page", return_value=payload):
            with self.assertRaisesRegex(RuntimeError, "API result 30"):
                collector.check_service_access("key", "11110", "202611")

    def test_main_stops_before_nationwide_calls_when_key_is_unregistered(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            codes = root / "codes.csv"
            codes.write_text(
                "lawd_cd,region_name\n11110,서울특별시 종로구\n",
                encoding="utf-8",
            )
            argv = [
                "fetch_molit_apt_rent.py", "--month", "202611",
                "--codes", str(codes), "--output-dir", str(root / "raw"),
            ]
            with (
                patch.dict("os.environ", {"MOLIT_SERVICE_KEY": "test-key"}),
                patch.object(sys, "argv", argv),
                patch.object(
                    collector,
                    "check_service_access",
                    side_effect=RuntimeError("HTTP 403: SERVICE_KEY_IS_NOT_REGISTERED_ERROR"),
                ),
                patch.object(collector, "fetch_district") as fetch,
            ):
                with self.assertRaisesRegex(SystemExit, "API 15126474"):
                    collector.main()
                fetch.assert_not_called()

    def test_manifest_is_valid_json(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "raw"
            codes = root / "codes.csv"
            codes.write_text(
                "lawd_cd,region_name\n11110,서울특별시 종로구\n",
                encoding="utf-8",
            )
            argv = [
                "fetch_molit_apt_rent.py", "--month", "202611",
                "--codes", str(codes), "--output-dir", str(output),
            ]
            result_row = {
                "lawd_cd": "11110",
                "region_name": "서울특별시 종로구",
                "status": "no_data",
                "total_count": 0,
                "item_count": 0,
                "page_count": 0,
                "records": [],
            }
            with (
                patch.dict("os.environ", {"MOLIT_SERVICE_KEY": "test-key"}),
                patch.object(sys, "argv", argv),
                patch.object(collector, "check_service_access", return_value=True),
                patch.object(collector, "fetch_district", return_value=result_row),
            ):
                collector.main()
            manifest = json.loads(
                (output / "202611" / "manifest.json").read_text(encoding="utf-8")
            )
            self.assertEqual(manifest["month"], "202611")
            self.assertEqual(manifest["districts"][0]["status"], "no_data")

    def test_recovers_only_connection_failures(self):
        row = {"region_name": "지역", "status": "failed", "records": []}
        results = [
            {**row, "lawd_cd": "11110", "error": "connection failed after 5 attempts: closed"},
            {**row, "lawd_cd": "11140", "error": "API result 22: LIMIT"},
        ]
        recovered = {**row, "lawd_cd": "11110", "status": "collected"}
        with patch.object(collector.time, "sleep"), patch.object(
            collector, "fetch_district", side_effect=[RuntimeError("connection failed after 5 attempts: closed"), recovered]
        ) as fetch:
            collector.recover_failed_districts(results, "key", "202611", Path("."), 1000)
        self.assertEqual([r["status"] for r in results], ["collected", "failed"])
        self.assertEqual([call.args[1] for call in fetch.call_args_list], ["11110", "11110"])


    def test_daily_limit_stops_all_further_requests(self):
        self.addCleanup(collector.daily_limit_reached.clear)
        body = io.BytesIO(b"<errMsg>LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS_ERROR</errMsg>")
        error = urllib.error.HTTPError("https://example.test", 429, "limit", {}, body)
        with patch.object(collector.urllib.request, "urlopen", side_effect=error) as opened, patch.object(
            collector.time, "sleep"
        ) as slept:
            for code in ("11110", "11140"):
                with self.assertRaisesRegex(RuntimeError, "^daily request limit reached$"):
                    collector.fetch_page("key", code, "202611", 1, 1000)
        self.assertEqual(opened.call_count, 1)
        slept.assert_not_called()

    def test_other_http_429_is_still_retried(self):
        errors = [urllib.error.HTTPError("https://example.test", 429, "busy", {}, io.BytesIO(b"busy")) for _ in range(2)]
        with patch.object(collector.urllib.request, "urlopen", side_effect=errors), patch.object(collector.time, "sleep"):
            with self.assertRaisesRegex(RuntimeError, "^connection failed after 2 attempts"):
                collector.fetch_page("key", "11110", "202611", 1, 1000, attempts=2)


if __name__ == "__main__":
    unittest.main()
