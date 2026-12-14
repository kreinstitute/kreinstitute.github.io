import sys,unittest,tempfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from fetch_molit_apt_trade import build_request_url,normalize_service_key,read_codes
class MolitFetchTests(unittest.TestCase):
 def test_normalizes_encoded_or_decoded_key(self):
  self.assertEqual(normalize_service_key("abc%2Bdef%3D"),"abc+def=")
  self.assertEqual(normalize_service_key("abc+def="),"abc+def=")
 def test_encodes_key_once(self):
  url=build_request_url("abc%2Bdef%3D","11110","202611",1,1000)
  self.assertIn("serviceKey=abc%2Bdef%3D",url)
  self.assertIn("LAWD_CD=11110",url)
 def test_reads_codes(self):
  with tempfile.TemporaryDirectory() as d:
   p=Path(d)/"codes.csv"; p.write_text("lawd_cd,region_name\n11110,서울특별시 종로구\n",encoding="utf-8")
   self.assertEqual(read_codes(p),[("11110","서울특별시 종로구")])
if __name__=="__main__": unittest.main()
