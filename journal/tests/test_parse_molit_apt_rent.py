import importlib.util, json, sys, tempfile, unittest
from pathlib import Path
SPEC=importlib.util.spec_from_file_location("parser",Path(__file__).parents[1]/"scripts"/"parse_molit_apt_rent.py")
P=importlib.util.module_from_spec(SPEC); SPEC.loader.exec_module(P)
class RentParserTests(unittest.TestCase):
    def test_parse_preserves_raw_fields_and_normalizes_amounts(self):
        import xml.etree.ElementTree as ET
        item=ET.fromstring("<item><dealYear>2026</dealYear><dealMonth>11</dealMonth><dealDay>5</dealDay><umdNm>역삼동</umdNm><aptNm>테스트아파트</aptNm><jibun>1</jibun><excluUseAr>84.5</excluUseAr><buildYear>2010</buildYear><floor>12</floor><rentGbn>전세</rentGbn><deposit> 50,000 </deposit><monthlyRent>0</monthlyRent><contractType>신규</contractType><contractTerm>26.01~28.01</contractTerm><preDeposit>0</preDeposit><preMonthlyRent>0</preMonthlyRent><extraField>원문유지</extraField></item>")
        row=P.parse_item(item,"11680","서울특별시 강남구","202611","raw.xml")
        self.assertEqual(row["deposit_10k_krw"],50000)
        self.assertEqual(row["monthly_rent_10k_krw"],0)
        self.assertEqual(json.loads(row["raw_fields_json"])["extraField"],"원문유지")
    def test_rejects_wrong_month(self):
        import xml.etree.ElementTree as ET
        item=ET.fromstring("<item><dealYear>2026</dealYear><dealMonth>10</dealMonth><dealDay>5</dealDay></item>")
        with self.assertRaises(ValueError): P.parse_item(item,"11680","서울특별시 강남구","202611","raw.xml")
    def test_rejects_invalid_amount(self):
        import xml.etree.ElementTree as ET
        item=ET.fromstring("<item><dealYear>2026</dealYear><dealMonth>11</dealMonth><dealDay>5</dealDay><excluUseAr>84</excluUseAr><deposit>오류</deposit></item>")
        with self.assertRaises(ValueError): P.parse_item(item,"11680","서울특별시 강남구","202611","raw.xml")

    def item(self, **fields):
        import xml.etree.ElementTree as ET
        base = {"dealYear": "2022", "dealMonth": "9", "dealDay": "5", "excluUseAr": "84",
                "deposit": "30,000", "monthlyRent": "0", "preDeposit": "28,000", "preMonthlyRent": "0"}
        base.update(fields)
        return ET.fromstring("<item>" + "".join(f"<{k}>{v}</{k}>" for k, v in base.items()) + "</item>")

    def parse(self, **fields):
        return P.parse_item(self.item(**fields), "41113", "경기도 수원시 권선구", "202209", "raw.xml")

    def test_negative_previous_amount_is_blank_and_keeps_source_text(self):
        for field, column in (("preDeposit", "previous_deposit_10k_krw"),
                              ("preMonthlyRent", "previous_monthly_rent_10k_krw")):
            row = self.parse(**{field: "-5,200"})
            self.assertEqual(row[column], "")
            self.assertEqual(json.loads(row["raw_fields_json"])[field], "-5,200")
            self.assertEqual(row["deposit_10k_krw"], 30000)
        self.assertEqual(self.parse()["previous_deposit_10k_krw"], 28000)

    def test_other_invalid_amounts_are_still_rejected(self):
        for fields in ({"deposit": "-5200"}, {"monthlyRent": "-10"}, {"preDeposit": "오류"}, {"preDeposit": "-"}):
            with self.assertRaises(ValueError):
                self.parse(**fields)

    def test_blank_area_keeps_the_transaction_without_per_area_values(self):
        row = self.parse(excluUseAr="")
        self.assertEqual(row["exclusive_area_sqm"], "")
        self.assertEqual(row["deposit_10k_krw"], 30000)
        for column in ("deposit_10k_krw_per_sqm", "jeonse_deposit_10k_krw_per_sqm", "monthly_rent_10k_krw_per_sqm"):
            self.assertEqual(row[column], "")
        with self.assertRaises(ValueError):
            self.parse(excluUseAr="84㎡")

    def test_cli_builds_summary_and_preserves_zero_rent_and_district_status(self):
        import xml.etree.ElementTree as ET
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            input_dir = base / "raw"
            output_dir = base / "processed"
            input_dir.mkdir()
            xml = (
                "<response><header><resultCode>000</resultCode><resultMsg>OK</resultMsg></header>"
                "<body><totalCount>2</totalCount><items><item><dealYear>2026</dealYear>"
                "<dealMonth>11</dealMonth><dealDay>5</dealDay><umdNm>역삼동</umdNm>"
                "<aptNm>테스트아파트</aptNm><jibun>1</jibun><excluUseAr>100</excluUseAr>"
                "<buildYear>2010</buildYear><floor>12</floor><rentGbn>전세</rentGbn>"
                "<deposit>50,000</deposit><monthlyRent>0</monthlyRent><contractType>신규</contractType>"
                "<contractTerm>26.01~28.01</contractTerm><preDeposit>0</preDeposit>"
                "<preMonthlyRent>0</preMonthlyRent></item><item><dealYear>2026</dealYear>"
                "<dealMonth>11</dealMonth><dealDay>6</dealDay><umdNm>역삼동</umdNm>"
                "<aptNm>테스트아파트2</aptNm><jibun>2</jibun><excluUseAr>100</excluUseAr>"
                "<buildYear>2012</buildYear><floor>8</floor><deposit>30,000</deposit>"
                "<monthlyRent>200</monthlyRent><contractType>신규</contractType>"
                "<contractTerm>26.01~28.01</contractTerm><preDeposit>-5200</preDeposit>"
                "<preMonthlyRent>0</preMonthlyRent></item></items></body></response>"
            )
            (input_dir / "11680_page_0001.xml").write_text(xml, encoding="utf-8")
            manifest = {
                "month": "202611",
                "district_count": 2,
                "failures": [],
                "districts": [
                    {"lawd_cd": "11680", "region_name": "서울특별시 강남구", "status": "collected"},
                    {"lawd_cd": "11110", "region_name": "서울특별시 종로구", "status": "no_data"},
                ],
                "records": [{
                    "lawd_cd": "11680",
                    "region_name": "서울특별시 강남구",
                    "raw_file": "11680_page_0001.xml",
                    "item_count": 2,
                }],
            }
            (input_dir / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
            old_argv = sys.argv
            try:
                sys.argv = [
                    "parse_molit_apt_rent.py",
                    "--input-dir", str(input_dir),
                    "--output-dir", str(output_dir),
                ]
                P.main()
            finally:
                sys.argv = old_argv
            summary = json.loads((output_dir / "summary.json").read_text(encoding="utf-8"))
            self.assertEqual(summary["transaction_count"], 2)
            self.assertEqual(summary["negative_previous_amount_counts"], {"preDeposit": 1})
            self.assertEqual(summary["districts_without_transaction_records"], 1)
            self.assertEqual(summary["lease_type_counts"]["전세"], 1)
            self.assertEqual(summary["lease_type_counts"]["월세"], 1)
            self.assertEqual(len(summary["district_transaction_counts"]), 2)
            district = next(x for x in summary["district_transaction_counts"] if x["lawd_cd"] == "11680")
            self.assertEqual(district["deposit_per_sqm_sample_count"], 2)
            self.assertEqual(district["median_deposit_per_sqm_10k_krw"], 400.0)
            self.assertEqual(district["jeonse_deposit_per_sqm_sample_count"], 1)
            self.assertEqual(district["median_jeonse_deposit_per_sqm_10k_krw"], 500.0)
            self.assertEqual(district["monthly_rent_per_sqm_sample_count"], 1)
            self.assertEqual(district["median_monthly_rent_per_sqm_10k_krw"], 2.0)
            import csv
            with (output_dir / "molit_apt_rent_202611.csv").open(encoding="utf-8-sig") as handle:
                row = next(csv.DictReader(handle))
            self.assertEqual(row["monthly_rent_10k_krw"], "0")
            self.assertEqual(row["deposit_10k_krw_per_sqm"], "500.0")
            self.assertEqual(row["jeonse_deposit_10k_krw_per_sqm"], "500.0")
            self.assertEqual(row["monthly_rent_10k_krw_per_sqm"], "")
            self.assertEqual(json.loads(row["raw_fields_json"])["rentGbn"], "전세")
            with (output_dir / "molit_apt_rent_202611.csv").open(encoding="utf-8-sig") as handle:
                rows = list(csv.DictReader(handle))
            self.assertEqual(rows[1]["monthly_rent_10k_krw_per_sqm"], "2.0")

if __name__=="__main__": unittest.main()
