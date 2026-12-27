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
  with patch("fetch_molit_apt_trade.urllib.request.urlopen",side_effect=[error,response]) as mocked, patch("fetch_molit_apt_trade.time.sleep") as slept:
   result=module.fetch_page("key","11110","202611",1,1000,attempts=3)
  self.assertEqual(result,b"ok"); self.assertEqual(mocked.call_count,2); slept.assert_called_once_with(1)

 def test_does_not_retry_permanent_http_400(self):
  import urllib.error
  import fetch_molit_apt_trade as module
  error=urllib.error.HTTPError("https://example.test",400,"bad request",{},None)
  with patch("fetch_molit_apt_trade.urllib.request.urlopen",side_effect=error) as mocked:
   with self.assertRaises(RuntimeError): module.fetch_page("key","11110","202611",1,1000,attempts=3)
  self.assertEqual(mocked.call_count,1)

 def run_collection(self,failures,districts=2):
  """Run main() with fetch_page raising each code's queued errors before succeeding."""
  import json, os, threading
  import fetch_molit_apt_trade as module
  xml=b'<response><header><resultCode>000</resultCode><resultMsg>OK</resultMsg></header><body><totalCount>1</totalCount><items><item/></items></body></response>'
  calls=[]
  def fetch_page(key,code,month,page,num_rows):
   calls.append(code); threading.Event().wait(.002)  # time.sleep is patched; keep requests slower than bookkeeping
   if failures.get(code): raise failures[code].pop(0)
   return xml
  with tempfile.TemporaryDirectory() as d:
   codes=Path(d)/"codes.csv"
   codes.write_text("lawd_cd,region_name\n"+"".join(f"{11110+i},지역{i}\n" for i in range(districts)),encoding="utf-8")
   argv=["fetch","--month","200702","--codes",str(codes),"--output-dir",d,"--workers","2"]
   with patch.object(sys,"argv",argv), patch.dict(os.environ,{"MOLIT_SERVICE_KEY":"key"}), patch("fetch_molit_apt_trade.fetch_page",side_effect=fetch_page), patch("fetch_molit_apt_trade.time.sleep"):
    try: module.main(); code=0
    except SystemExit as exc: code=exc.code
   manifest=json.loads((Path(d)/"200702"/"manifest.json").read_text(encoding="utf-8"))
  return code,manifest,calls

 def test_recovers_only_temporarily_failed_district(self):
  from fetch_molit_apt_trade import TransientFetchError
  code,manifest,calls=self.run_collection({"11111":[TransientFetchError("closed")]*2})
  self.assertEqual(code,0); self.assertEqual(manifest["failures"],[])
  self.assertEqual([x["status"] for x in manifest["districts"]],["collected","collected"])
  self.assertEqual([x["lawd_cd"] for x in manifest["records"]],["11110","11111"])
  self.assertEqual((calls.count("11110"),calls.count("11111")),(1,3))

 def test_still_fails_when_recovery_is_exhausted(self):
  from fetch_molit_apt_trade import TransientFetchError
  code,manifest,calls=self.run_collection({"11111":[TransientFetchError("closed")]*9})
  self.assertEqual(code,1); self.assertEqual(len(manifest["failures"]),1); self.assertEqual(calls.count("11111"),3)

 def test_does_not_recover_permanent_failure(self):
  code,manifest,calls=self.run_collection({"11111":[RuntimeError("API result 22: LIMIT")]})
  self.assertEqual(code,1); self.assertEqual(calls.count("11111"),1)

 def test_stops_early_during_wide_outage(self):
  from fetch_molit_apt_trade import TransientFetchError
  failures={str(11110+i):[TransientFetchError("closed")]*9 for i in range(1,200)}
  code,manifest,calls=self.run_collection(failures,districts=200)
  self.assertEqual(code,1); self.assertEqual(len(manifest["failures"]),31); self.assertLess(len(calls),200)
  self.assertEqual(len(calls),len(set(calls)))

 def test_recovers_when_failures_stay_within_limit(self):
  from fetch_molit_apt_trade import TransientFetchError
  failures={str(11110+i):[TransientFetchError("closed")] for i in range(1,31)}
  code,manifest,calls=self.run_collection(failures,districts=40)
  self.assertEqual(code,0); self.assertEqual(manifest["failures"],[]); self.assertEqual(len(manifest["records"]),40)

 def test_stops_after_first_district_when_api_is_unreachable(self):
  from fetch_molit_apt_trade import TransientFetchError
  failures={str(11110+i):[TransientFetchError("timed out")]*9 for i in range(50)}
  code,manifest,calls=self.run_collection(failures,districts=50)
  self.assertEqual(code,1); self.assertEqual(calls,["11110"]*3); self.assertEqual(len(manifest["failures"]),1)

 def test_continues_when_connection_returns_during_check(self):
  from fetch_molit_apt_trade import TransientFetchError
  code,manifest,calls=self.run_collection({"11110":[TransientFetchError("timed out")]*2},districts=5)
  self.assertEqual(code,0); self.assertEqual(len(manifest["records"]),5); self.assertEqual(calls.count("11110"),3)


class DailyLimitTests(unittest.TestCase):
 def test_daily_limit_ends_the_month_without_more_requests(self):
  import io, urllib.error
  import fetch_molit_apt_trade as module
  self.addCleanup(module.daily_limit_reached.clear)
  error=urllib.error.HTTPError("https://example.test",429,"limit",{},io.BytesIO(b"<errMsg>LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS_ERROR</errMsg>"))
  with tempfile.TemporaryDirectory() as d, patch("fetch_molit_apt_trade.urllib.request.urlopen",side_effect=error) as opened, patch("fetch_molit_apt_trade.time.sleep") as slept:
   codes=Path(d)/"codes.csv"; codes.write_text("lawd_cd,region_name\n"+"".join(f"{11110+i},구{i}\n" for i in range(50)),encoding="utf-8")
   with patch.dict("os.environ",{"MOLIT_SERVICE_KEY":"key"}), patch.object(sys,"argv",["x","--month","202302","--codes",str(codes),"--output-dir",d]), patch("sys.stderr",new_callable=io.StringIO) as err:
    with self.assertRaises(SystemExit): module.main()
  self.assertEqual(opened.call_count,1); slept.assert_not_called()
  self.assertIn("daily request limit reached",err.getvalue()); self.assertNotIn("connection failed after",err.getvalue())

if __name__=="__main__": unittest.main()
