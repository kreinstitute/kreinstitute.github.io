import sys, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from fetch_molit_apt_trade import build_request_url, fetch_district, normalize_service_key, read_codes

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
 def test_zero_transaction_district_is_recorded(self):
  xml=b'<response><header><resultCode>000</resultCode><resultMsg>OK</resultMsg></header><body><totalCount>0</totalCount><items/></body></response>'
  with tempfile.TemporaryDirectory() as d, patch("fetch_molit_apt_trade.fetch_page",return_value=xml):
   result=fetch_district("key","11110","서울 종로구","202611",Path(d),1000)
  self.assertEqual(result["status"],"no_data"); self.assertEqual(result["total_count"],0)
 def test_transaction_page_is_saved(self):
  xml=b'<response><header><resultCode>000</resultCode><resultMsg>OK</resultMsg></header><body><totalCount>1</totalCount><items><item/></items></body></response>'
  with tempfile.TemporaryDirectory() as d, patch("fetch_molit_apt_trade.fetch_page",return_value=xml):
   result=fetch_district("key","11110","서울 종로구","202611",Path(d),1000)
   self.assertTrue((Path(d)/"11110_page_0001.xml").exists())
  self.assertEqual(result["status"],"collected"); self.assertEqual(result["item_count"],1)

 def test_retries_transient_http_503(self):
  from unittest.mock import MagicMock
  import urllib.error
  import fetch_molit_apt_trade as module
  response=MagicMock(); response.__enter__.return_value.read.return_value=b"ok"
  error=urllib.error.HTTPError("https://example.test",503,"unavailable",{},None)
  with patch("fetch_molit_apt_trade.urllib.request.urlopen",side_effect=[error,response]) as mocked, patch("fetch_molit_apt_trade.time.sleep"):
   result=module.fetch_page("key","11110","202611",1,1000,attempts=3)
  self.assertEqual(result,b"ok"); self.assertEqual(mocked.call_count,2)

 def test_does_not_retry_permanent_http_400(self):
  import urllib.error
  import fetch_molit_apt_trade as module
  error=urllib.error.HTTPError("https://example.test",400,"bad request",{},None)
  with patch("fetch_molit_apt_trade.urllib.request.urlopen",side_effect=error) as mocked:
   with self.assertRaises(RuntimeError): module.fetch_page("key","11110","202611",1,1000,attempts=3)
  self.assertEqual(mocked.call_count,1)

if __name__=="__main__": unittest.main()
