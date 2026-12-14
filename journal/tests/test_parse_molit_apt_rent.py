import importlib.util
import json
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "parse_molit_apt_rent.py"
SPEC = importlib.util.spec_from_file_location("parse_molit_apt_rent", SCRIPT)
module = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(module)


class MolitRentParserTests(unittest.TestCase):
    def test_normalizes_rent_fields_without_reclassifying_tenure(self):
        item = ET.fromstring(
            "<item><dealYear>2026</dealYear><dealMonth>11</dealMonth><dealDay>20</dealDay>"
            "<deposit>33,000</deposit><monthlyRent>120</monthlyRent><excluUseAr>84.92</excluUseAr>"
            "<floor>5</floor><buildYear>2000</buildYear><aptNm>현대</aptNm><umdNm>무악동</umdNm>"
            "<jibun>82</jibun><contractTerm>26.01~28.01</contractTerm><contractType>신규</contractType>"
            "<useRRRight>미사용</useRRRight><preDeposit>30,000</preDeposit><preMonthlyRent>100</preMonthlyRent></item>"
        )
        row = module.parse_item(item, "11110", "서울특별시 종로구", "202611", "sample.xml")
        self.assertEqual(row["contract_date"], "2026-11-20")
        self.assertEqual(row["deposit_10k_krw"], 33000)
        self.assertEqual(row["monthly_rent_10k_krw"], 120)
        self.assertEqual(row["previous_deposit_10k_krw"], 30000)
        self.assertEqual(row["contract_type"], "신규")
        self.assertEqual(row["renewal_right_used"], "미사용")
        self.assertNotIn("rent_type", row)

    def test_zero_monthly_rent_is_preserved_as_zero(self):
        item = ET.fromstring(
            "<item><dealYear>2026</dealYear><dealMonth>11</dealMonth><dealDay>2</dealDay>"
            "<deposit>43,500</deposit><monthlyRent>0</monthlyRent><excluUseAr>50.49</excluUseAr></item>"
        )
        row = module.parse_item(item, "11110", "종로구", "202611", "sample.xml")
        self.assertEqual(row["monthly_rent_10k_krw"], 0)

    def test_rejects_wrong_contract_month(self):
        item = ET.fromstring(
            "<item><dealYear>2026</dealYear><dealMonth>10</dealMonth><dealDay>1</dealDay>"
            "<deposit>1000</deposit><monthlyRent>0</monthlyRent><excluUseAr>50.0</excluUseAr></item>"
        )
        with self.assertRaises(ValueError):
            module.parse_item(item, "11110", "종로구", "202611", "sample.xml")

    def test_cli_writes_district_summary(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory) / "raw"
            output = Path(directory) / "out"
            root.mkdir()
            xml = (
                "<response><header><resultCode>000</resultCode><resultMsg>OK</resultMsg></header>"
                "<body><totalCount>1</totalCount><items><item><dealYear>2026</dealYear>"
                "<dealMonth>11</dealMonth><dealDay>20</dealDay><deposit>128,990</deposit>"
                "<monthlyRent>0</monthlyRent><excluUseAr>84.92</excluUseAr><floor>5</floor>"
                "<buildYear>2000</buildYear><aptNm>현대</aptNm><umdNm>무악동</umdNm>"
                "<jibun>82</jibun><contractType>신규</contractType></item></items></body></response>"
            )
            (root / "11110_page_0001.xml").write_text(xml, encoding="utf-8")
            manifest = {
                "month": "202611",
                "district_count": 2,
                "failures": [],
                "districts": [
                    {"lawd_cd": "11110", "region_name": "서울특별시 종로구", "status": "collected"},
                    {"lawd_cd": "11140", "region_name": "서울특별시 중구", "status": "no_data"},
                ],
                "records": [{
                    "lawd_cd": "11110", "region_name": "서울특별시 종로구",
                    "raw_file": "11110_page_0001.xml", "item_count": 1,
                }],
            }
            (root / "manifest.json").write_text(
                json.dumps(manifest, ensure_ascii=False), encoding="utf-8"
            )
            old_argv = sys.argv
            try:
                sys.argv = [
                    "parse_molit_apt_rent.py", "--input-dir", str(root),
                    "--output-dir", str(output),
                ]
                module.main()
            finally:
                sys.argv = old_argv

            summary = json.loads((output / "summary.json").read_text(encoding="utf-8"))
            self.assertEqual(summary["transaction_count"], 1)
            self.assertEqual(summary["districts_without_transaction_records"], 1)
            self.assertEqual(summary["rows_with_zero_monthly_rent"], 1)
            self.assertEqual(len(summary["district_transaction_counts"]), 2)


if __name__ == "__main__":
    unittest.main()
