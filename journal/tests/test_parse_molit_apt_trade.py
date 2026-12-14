import importlib.util, unittest, xml.etree.ElementTree as ET
from pathlib import Path
SCRIPT=Path(__file__).resolve().parents[1]/"scripts"/"parse_molit_apt_trade.py"
spec=importlib.util.spec_from_file_location("parse_molit_apt_trade",SCRIPT)
module=importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
class MolitParserTests(unittest.TestCase):
 def test_normalizes_transaction_and_preserves_status(self):
  item=ET.fromstring("<item><dealYear>2026</dealYear><dealMonth>11</dealMonth><dealDay>20</dealDay><dealAmount>128,990</dealAmount><excluUseAr>84.92</excluUseAr><floor>5</floor><buildYear>2000</buildYear><aptNm>현대</aptNm><umdNm>무악동</umdNm><jibun>82</jibun><cdealType>O</cdealType></item>")
  row=module.parse_item(item,"11110","서울특별시 종로구","202611","sample.xml")
  self.assertEqual(row["contract_date"],"2026-11-20")
  self.assertEqual(row["deal_amount_10k_krw"],128990)
  self.assertEqual(row["exclusive_area_sqm"],"84.92")
  self.assertEqual(row["cancellation_type_raw"],"O")
 def test_rejects_wrong_month(self):
  item=ET.fromstring("<item><dealYear>2026</dealYear><dealMonth>10</dealMonth><dealDay>1</dealDay></item>")
  with self.assertRaises(ValueError): module.parse_item(item,"11110","종로구","202611","sample.xml")
if __name__=="__main__": unittest.main()
