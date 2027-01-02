import importlib.util
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"


def load(name):
    spec = importlib.util.spec_from_file_location(name, SCRIPTS / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


builder = load("build_market_series")
archive = load("archive_molit_to_github_release")
REGIONS = {"11680": "서울특별시 강남구", "41610": "경기도 광주시", "41597": "경기도 화성시동탄구", "12210": "전남광주통합특별시 동구"}
PROVINCES = {"11": "서울특별시", "41": "경기도", "12": "전남광주통합특별시", "36": "세종특별자치시"}


def sale(month, count, price):
    row = {"price_sample_count": count, "median_price_per_sqm_10k_krw": price}
    return {"contract_month": month, "district_transaction_counts": [{"lawd_cd": "11680", **row}],
            "province_price_summary": {"서울특별시": row}}


class MarketSeriesTest(unittest.TestCase):
    def test_small_samples_keep_count_but_hide_price(self):
        with tempfile.TemporaryDirectory() as folder:
            series = builder.Series(Path(folder), REGIONS, PROVINCES)
            series.add_sale(sale("202610", 4, 3000.0))
            series.add_sale(sale("202611", 5, 3100.04))
            self.assertEqual(series.values["11680"]["sale"], {"202610": 4, "202611": 5})
            self.assertEqual(series.values["11680"]["price"], {"202611": 3100.0})

    def test_rebuild_keeps_existing_months_and_replaces_corrected_ones(self):
        with tempfile.TemporaryDirectory() as folder:
            first = builder.Series(Path(folder), REGIONS, PROVINCES)
            first.add_sale(sale("202610", 10, 3000.0)); first.add_sale(sale("202611", 10, 3100.0)); first.write()
            second = builder.Series(Path(folder), REGIONS, PROVINCES)
            second.add_sale(sale("202611", 3, 2900.0)); second.write()
            body = json.loads((Path(folder) / "11.json").read_text(encoding="utf-8"))
            region = body["regions"]["11680"]
            self.assertEqual(body["months"][-2:], ["202610", "202611"])
            self.assertEqual(region["sale"][-2:], [10, 3])
            self.assertEqual(region["price"][-2:], [3000.0, None])
            index = json.loads((Path(folder) / "index.json").read_text(encoding="utf-8"))
            self.assertEqual(index["saleMonths"], ["202610", "202611"])

    def test_recent_months_feed_the_comparison_tables(self):
        with tempfile.TemporaryDirectory() as folder:
            series = builder.Series(Path(folder), REGIONS, PROVINCES)
            for month, count in (("202607", 9), ("202609", 20), ("202610", 30), ("202611", 4)):
                series.add_sale(sale(month, count, 3000.0))
            series.write()
            recent = json.loads((Path(folder) / "recent.json").read_text(encoding="utf-8"))
            self.assertEqual(recent["saleMonths"], ["202608", "202609", "202610", "202611"])
            self.assertFalse(recent["saleComplete"])
            self.assertFalse(recent["rentComplete"])
            self.assertEqual(recent["regions"]["11680"]["sale"], [None, 20, 30, 4])
            self.assertEqual(recent["regions"]["11680"]["price"], [None, 3000.0, 3000.0, None])
            series.add_sale(sale("202608", 10, 3000.0))
            self.assertTrue(series.recent()["saleComplete"])

    def test_nationwide_median_uses_every_transaction(self):
        rows = [{"deal_amount_10k_krw": str(v), "exclusive_area_sqm": "1", "cancellation_type_raw": c}
                for v, c in ((100, ""), (200, ""), (900, ""), (5000, "O"))]
        self.assertEqual(builder.national_statistics("sale", rows), {"price_sample_count": 3, "median_price_per_sqm_10k_krw": 200.0})
        leases = [{"lease_type": "전세", "jeonse_deposit_10k_krw_per_sqm": "500", "monthly_rent_10k_krw": "0"},
                  {"lease_type": "월세", "jeonse_deposit_10k_krw_per_sqm": "", "monthly_rent_10k_krw": "70"}]
        self.assertEqual(builder.national_statistics("rent", leases), {
            "jeonse_deposit_per_sqm_sample_count": 1, "median_jeonse_deposit_per_sqm_10k_krw": 500.0,
            "monthly_rent_sample_count": 1, "median_monthly_rent_10k_krw": 70.0})

    def test_corrected_month_is_worked_out_again(self):
        with tempfile.TemporaryDirectory() as folder:
            series = builder.Series(Path(folder), REGIONS, {"11": "서울특별시"})
            series.add_sale({**sale("202611", 10, 3000.0), "national_price_summary": {"price_sample_count": 10, "median_price_per_sqm_10k_krw": 3000.0}})
            self.assertTrue(series.national_is_current("sale", "202611"))
            series.add_sale(sale("202611", 12, 3100.0))
            self.assertFalse(series.national_is_current("sale", "202611"))

    def test_nationwide_month_needs_every_province(self):
        provinces = {"11": "서울특별시", "41": "경기도"}
        with tempfile.TemporaryDirectory() as folder:
            series = builder.Series(Path(folder), REGIONS, provinces)
            for month, names in (("202610", ["서울특별시"]), ("202611", ["서울특별시", "경기도"])):
                row = {"price_sample_count": 10, "median_price_per_sqm_10k_krw": 3000.0}
                series.add_sale({"contract_month": month, "district_transaction_counts": [],
                                 "province_price_summary": {n: row for n in names},
                                 "national_price_summary": {"price_sample_count": 20, "median_price_per_sqm_10k_krw": 2500.0}})
                for name in names:
                    series.set({"서울특별시": "11000", "경기도": "41000"}[name], "pop", month, 100)
            series.movein = {"11000": {"202701": 10}, "41000": {"202701": 5}, "11680": {"202701": 10}}
            series.write()
            body = json.loads((Path(folder) / "00.json").read_text(encoding="utf-8"))
            region = body["regions"]["00000"]
            self.assertEqual(region["sale"][-2:], [None, 20])
            self.assertEqual(region["price"][-2:], [None, 2500.0])
            self.assertEqual(region["pop"][-2:], [None, 200])
            self.assertEqual(body["movein"], {"00000": {"202701": 15}})
            self.assertEqual(builder.Series(Path(folder), REGIONS, provinces).values["00000"]["price"], {"202611": 2500.0})

    def test_population_follows_recoded_districts(self):
        text = '행정구역,"2025년12월_총인구수","2026년01월_총인구수"\n'
        text += '"광주광역시 동구 (2911000000)","105,200",0\n"전남광주통합특별시 동구 (1221000000)",0,"105,344"\n'
        with tempfile.TemporaryDirectory() as folder:
            series = builder.Series(Path(folder), REGIONS, PROVINCES)
            builder.add_population(series, builder.parse_population(text))
            self.assertEqual(series.values["12210"]["pop"], {"202512": 105200, "202601": 105344})

    def test_addresses(self):
        dongs = {"41:화성시": {"동탄": "41597"}}
        find = lambda address: builder.locate(address, REGIONS, PROVINCES, dongs)
        self.assertEqual(find("서울특별시 강남구 역삼동 1"), ("11680", "11"))
        self.assertEqual(find("광주시 탄벌동 산1"), ("41610", "41"))
        self.assertEqual(find("광주광역시 동구 계림동"), ("12210", "12"))
        self.assertEqual(find("경기도 화성시 동탄2신도시 A1"), ("41597", "41"))
        self.assertEqual(find("경기도 화성시 어딘가"), (None, "41"))
        self.assertEqual(find("수도권 소재 국민임대주택"), (None, None))

    def test_reannounced_project_counts_once(self):
        notice = {"HOUSE_NM": "가 단지", "HSSPLY_ADRES": "서울특별시 강남구 역삼동 1", "TOT_SUPLY_HSHLDCO": 100}
        rows = [{**notice, "RCRIT_PBLANC_DE": "2025-01-01", "MVN_PREARNGE_YM": "202701"},
                {**notice, "RCRIT_PBLANC_DE": "2025-06-01", "MVN_PREARNGE_YM": "202706"},
                {**notice, "HOUSE_NM": "나 단지", "RCRIT_PBLANC_DE": "2025-06-01", "MVN_PREARNGE_YM": "202706"}]
        movein, unplaced = builder.build_movein(rows, REGIONS, PROVINCES)
        self.assertEqual(movein, {"11000": {"202706": 200}, "11680": {"202706": 200}})
        self.assertEqual(unplaced, 0)


class AdoptReleasedMonthTest(unittest.TestCase):
    def adopt(self, names, status=200):
        assets = {name: {"size": 7} for name in names}
        with patch.object(archive, "request_json", return_value=(status, {})), patch.object(
            archive, "release_assets", return_value=assets), patch.object(archive, "build_index") as index:
            return archive.adopt_existing("o/r", "sale", "202608", Path("i.json"), "t"), index.call_count

    def test_only_complete_months_are_reused(self):
        names = ["202608.csv.gz", "202608-summary.json", "202608-manifest.json"]
        self.assertEqual(self.adopt(names), (True, 1))
        self.assertEqual(self.adopt(names[:2]), (False, 0))
        self.assertEqual(self.adopt(names, 404), (False, 0))


if __name__ == "__main__":
    unittest.main()
