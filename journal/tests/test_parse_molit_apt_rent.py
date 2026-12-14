import importlib.util, json, tempfile, unittest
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
if __name__=="__main__": unittest.main()
