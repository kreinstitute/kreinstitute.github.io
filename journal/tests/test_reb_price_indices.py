import importlib.util
import unittest
from pathlib import Path
SPEC = importlib.util.spec_from_file_location(
    "reb_price_indices",
    Path(__file__).parents[1] / "scripts" / "fetch_reb_price_indices.py",
)
P = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(P)

class REBPriceIndexTests(unittest.TestCase):
    def test_month_period_from_identifier(self):
        self.assertEqual(P.parse_period({"WRTTIME_IDTFR_ID":"201711","WRTTIME_DESC":"2017년 11월"}), "2017-11")

    def test_month_period_from_label_fallback(self):
        self.assertEqual(P.parse_period({"WRTTIME_DESC":"2026년 10월"}), "2026-10")

    def test_extract_normal_response_and_total_count(self):
        payload = {"SttsApiTblData":[
            {"head":[{"list_total_count":"2"}]},
            {"row":[{"DTA_VAL":"100.5"},{"DTA_VAL":"101.0"}]}
        ]}
        rows, total = P.extract_result(payload)
        self.assertEqual(total, 2)
        self.assertEqual(len(rows), 2)

    def test_api_error_is_rejected(self):
        with self.assertRaises(RuntimeError):
            P.extract_result({"RESULT":{"CODE":"ERROR-300","MESSAGE":"invalid request"}})

    def test_normalize_row_preserves_region_and_index(self):
        series = {
            "series_id":"apt_sale_transaction_index",
            "name_ko":"아파트 매매 실거래가격지수",
            "statbl_id":"A_2024_00178",
            "frequency":"MM",
            "item_id":"100001",
            "base_period":"2017-11=100",
            "source_url":"https://www.reb.or.kr/r-one/portal/stat/easyStatPage/A_2024_00178.do"
        }
        raw = {
            "WRTTIME_IDTFR_ID":"202610",
            "WRTTIME_DESC":"2026년 10월",
            "CLS_ID":"500001",
            "CLS_NM":"전국",
            "CLS_FULLNM":"전국",
            "ITM_ID":"100001",
            "ITM_NM":"지수",
            "DTA_VAL":"123.456",
            "UI_NM":"지수"
        }
        row = P.normalize_row(raw, series, "2026-12-15")
        self.assertEqual(row["period"], "2026-10")
        self.assertEqual(row["region_code"], "500001")
        self.assertEqual(row["value"], "123.456")
        self.assertEqual(row["base_period"], "2017-11=100")

    def test_wrong_item_code_is_rejected(self):
        series = {"series_id":"apt","item_id":"100001"}
        raw = {"ITM_ID":"100002","DTA_VAL":"100","WRTTIME_IDTFR_ID":"202610","CLS_NM":"전국"}
        with self.assertRaises(ValueError):
            P.normalize_row(raw, series, "2026-12-15")

    def test_missing_period_is_rejected(self):
        with self.assertRaises(ValueError):
            P.parse_period({"WRTTIME_IDTFR_ID":"not-a-date","WRTTIME_DESC":""})


    def test_extract_xml_response(self):
        payload = """<?xml version="1.0" encoding="UTF-8"?>
        <SttsApiTblData>
          <head><list_total_count>1</list_total_count><RESULT><CODE>INFO-000</CODE><MESSAGE>success</MESSAGE></RESULT></head>
          <row><WRTTIME_IDTFR_ID>202610</WRTTIME_IDTFR_ID><WRTTIME_DESC>2026년 10월</WRTTIME_DESC><CLS_ID>500001</CLS_ID><CLS_NM>전국</CLS_NM><ITM_ID>100001</ITM_ID><ITM_NM>지수</ITM_NM><DTA_VAL>123.4</DTA_VAL><UI_NM>지수</UI_NM></row>
        </SttsApiTblData>""".encode("utf-8")
        rows, total = P.extract_result(payload)
        self.assertEqual(total, 1)
        self.assertEqual(rows[0]["CLS_NM"], "전국")
        self.assertEqual(rows[0]["DTA_VAL"], "123.4")


    def test_url_includes_api_contract_and_page_parameters(self):
        from urllib.parse import parse_qs, urlparse
        series = {"statbl_id":"A_2024_00178","frequency":"MM","item_id":"100001"}
        params = parse_qs(urlparse(P.build_url("secret", series, 2006, 2026, 2, 1000)).query)
        self.assertEqual(params["KEY"], ["secret"])
        self.assertEqual(params["STATBL_ID"], ["A_2024_00178"])
        self.assertEqual(params["START_WRTTIME"], ["2006"])
        self.assertEqual(params["END_WRTTIME"], ["2026"])
        self.assertEqual(params["pIndex"], ["2"])
        self.assertEqual(params["pSize"], ["1000"])
        self.assertEqual(params["Type"], ["xml"])

    def test_xml_error_root_is_rejected(self):
        payload = b"<RESULT><CODE>ERROR-300</CODE><MESSAGE>bad key</MESSAGE></RESULT>"
        with self.assertRaisesRegex(RuntimeError, "ERROR-300"):
            P.extract_result(payload)

if __name__ == "__main__":
    unittest.main()
