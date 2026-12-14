import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from fetch_molit_apt_rent import build_request_url, fetch_district, normalize_service_key, read_codes


class MolitRentFetchTests(unittest.TestCase):
    def test_normalizes_encoded_or_decoded_key(self):
        self.assertEqual(normalize_service_key("abc%2Bdef%3D"), "abc+def=")
        self.assertEqual(normalize_service_key("abc+def="), "abc+def=")

    def test_builds_official_rent_request(self):
        url = build_request_url("abc%2Bdef%3D", "11110", "202611", 1, 1000)
        self.assertIn("RTMSDataSvcAptRent/getRTMSDataSvcAptRent", url)
        self.assertIn("serviceKey=abc%2Bdef%3D", url)
        self.assertIn("LAWD_CD=11110", url)
        self.assertIn("DEAL_YMD=202611", url)

    def test_reads_codes(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "codes.csv"
            path.write_text(
                "lawd_cd,region_name\n11110,서울특별시 종로구\n",
                encoding="utf-8",
            )
            self.assertEqual(read_codes(path), [("11110", "서울특별시 종로구")])

    def test_zero_transaction_district_is_recorded(self):
        payload = (
            b'<response><header><resultCode>000</resultCode><resultMsg>OK</resultMsg></header>'
            b'<body><totalCount>0</totalCount><items/></body></response>'
        )
        with tempfile.TemporaryDirectory() as directory, patch(
            "fetch_molit_apt_rent.fetch_page", return_value=payload
        ):
            result = fetch_district(
                "key", "11110", "서울특별시 종로구", "202611", Path(directory), 1000
            )
        self.assertEqual(result["status"], "no_data")
        self.assertEqual(result["total_count"], 0)

    def test_transaction_page_is_saved(self):
        payload = (
            b'<response><header><resultCode>000</resultCode><resultMsg>OK</resultMsg></header>'
            b'<body><totalCount>1</totalCount><items><item/></items></body></response>'
        )
        with tempfile.TemporaryDirectory() as directory, patch(
            "fetch_molit_apt_rent.fetch_page", return_value=payload
        ):
            result = fetch_district(
                "key", "11110", "서울특별시 종로구", "202611", Path(directory), 1000
            )
            self.assertTrue((Path(directory) / "11110_page_0001.xml").exists())
        self.assertEqual(result["status"], "collected")
        self.assertEqual(result["item_count"], 1)


if __name__ == "__main__":
    unittest.main()
