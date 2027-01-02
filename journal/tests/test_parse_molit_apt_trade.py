import importlib.util, json, sys, tempfile, unittest, xml.etree.ElementTree as ET
from pathlib import Path
from unittest.mock import patch
SCRIPT=Path(__file__).resolve().parents[1]/"scripts"/"parse_molit_apt_trade.py"
spec=importlib.util.spec_from_file_location("parse_molit_apt_trade",SCRIPT)
module=importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
class MolitParserTests(unittest.TestCase):
 def test_normalizes_transaction_and_preserves_status(self):
  item=ET.fromstring("<item><dealYear>2026</dealYear><dealMonth>11</dealMonth><dealDay>20</dealDay><dealAmount>128,990</dealAmount><excluUseAr>84.92</excluUseAr><floor>5</floor><buildYear>2000</buildYear><aptNm>현대</aptNm><umdNm>무악동</umdNm><jibun>82</jibun><cdealType>O</cdealType></item>")
  row=module.parse_item(item,"11110","서울특별시 종로구","202611","sample.xml")
  self.assertEqual(row["contract_date"],"2026-11-20"); self.assertEqual(row["deal_amount_10k_krw"],128990)
  self.assertEqual(row["exclusive_area_sqm"],"84.92"); self.assertEqual(row["cancellation_type_raw"],"O")
 def test_rejects_wrong_month(self):
  item=ET.fromstring("<item><dealYear>2026</dealYear><dealMonth>10</dealMonth><dealDay>1</dealDay></item>")
  with self.assertRaises(ValueError): module.parse_item(item,"11110","종로구","202611","sample.xml")
 def test_blank_area_is_kept_out_of_price_statistics(self):
  def build(area): return "<item><dealYear>2026</dealYear><dealMonth>11</dealMonth><dealDay>20</dealDay><dealAmount>100,000</dealAmount><excluUseAr>"+area+"</excluUseAr><floor>5</floor><buildYear>2000</buildYear></item>"
  with self.assertRaises(ValueError): module.parse_item(ET.fromstring(build("84㎡")),"11110","서울특별시 종로구","202611","sample.xml")
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp)/"raw"; out=Path(tmp)/"out"; root.mkdir()
   (root/"a.xml").write_text("<response><header><resultCode>000</resultCode></header><body><items>"+build("")+build("100")+"</items></body></response>",encoding="utf-8")
   manifest={"month":"202611","district_count":1,"failures":[],"districts":[{"lawd_cd":"11110","region_name":"서울특별시 종로구","status":"collected"}],"records":[{"lawd_cd":"11110","region_name":"서울특별시 종로구","raw_file":"a.xml","item_count":2}]}
   (root/"manifest.json").write_text(json.dumps(manifest,ensure_ascii=False),encoding="utf-8")
   with patch.object(sys,"argv",["parser","--input-dir",str(root),"--output-dir",str(out)]): module.main()
   summary=json.loads((out/"summary.json").read_text(encoding="utf-8")); district=summary["district_transaction_counts"][0]
   self.assertEqual((summary["transaction_count"],summary["blank_area_count"]),(2,1))
   self.assertEqual((district["transaction_rows"],district["price_sample_count"],district["median_price_per_sqm_10k_krw"]),(2,1,1000))
 def test_cli_writes_summary_for_all_district_statuses(self):
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp)/"raw"; out=Path(tmp)/"out"; root.mkdir()
   xml="""<response><header><resultCode>000</resultCode><resultMsg>OK</resultMsg></header><body><totalCount>1</totalCount><items><item><dealYear>2026</dealYear><dealMonth>11</dealMonth><dealDay>20</dealDay><dealAmount>128,990</dealAmount><excluUseAr>84.92</excluUseAr><floor>5</floor><buildYear>2000</buildYear><aptNm>현대</aptNm><umdNm>무악동</umdNm><jibun>82</jibun><cdealType>O</cdealType></item></items></body></response>"""
   (root/"11110_page_0001.xml").write_text(xml,encoding="utf-8")
   manifest={"month":"202611","district_count":2,"failures":[],"districts":[{"lawd_cd":"11110","region_name":"서울특별시 종로구","status":"collected"},{"lawd_cd":"11140","region_name":"서울특별시 중구","status":"no_data"}],"records":[{"lawd_cd":"11110","region_name":"서울특별시 종로구","raw_file":"11110_page_0001.xml","item_count":1}]}
   (root/"manifest.json").write_text(json.dumps(manifest,ensure_ascii=False),encoding="utf-8")
   with patch.object(sys,"argv",["parser","--input-dir",str(root),"--output-dir",str(out)]): module.main()
   summary=json.loads((out/"summary.json").read_text(encoding="utf-8"))
   self.assertEqual(summary["transaction_count"],1); self.assertEqual(summary["districts_without_transaction_records"],1)
   self.assertEqual(summary["rows_with_cdealType_O"],1); self.assertEqual(len(summary["district_transaction_counts"]),2)
if __name__=="__main__": unittest.main()
