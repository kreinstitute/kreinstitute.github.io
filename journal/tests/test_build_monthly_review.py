import importlib.util
import json
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest import mock

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"


def load(name):
    spec = importlib.util.spec_from_file_location(name, SCRIPTS / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


review, archive, site = load("build_monthly_review"), load("archive_molit_to_github_release"), load("build_journal_site")


def sale(region, price, area="59.9", cancelled=""):
    return {"region_name": region, "deal_amount_10k_krw": price, "exclusive_area_sqm": area, "cancellation_type_raw": cancelled}


def index():
    records = []
    for series, start in ((review.SALE, 2006), (review.JEONSE, 2014)):
        for name in set(review.YOY_REGIONS + review.SEOUL_ZONES + review.PEAK_REGIONS + review.LONG_RUN):
            for year in range(start, 2027):
                for month in range(1, 13):
                    value = {("2025", "10"): 80, ("2026", "09"): 100, ("2026", "10"): 100}.get((str(year), f"{month:02d}"), 90)
                    records.append({"series_id": series, "region_name": name, "period": f"{year}-{month:02d}", "value": str(value)})
    return {"generated_at": "2026-12-25", "series": [{"series_id": review.SALE, "base_period": "2026-06=100"}], "records": records}


SALES = [sale("서울특별시 강남구", "160,000"), sale("서울특별시 강남구", "150000", "84.9"), sale("경기도 성남시분당구", "30000"), sale("부산광역시 동래구", "29999"), sale("부산광역시 동래구", "99999", cancelled="O")]
RENTS = [{"region_name": "서울특별시 강남구", "lease_type": "전세"}, {"region_name": "부산광역시 동래구", "lease_type": "월세"}, {"region_name": "부산광역시 동래구", "lease_type": "월세"}]


class MonthlyReviewTest(unittest.TestCase):
    def test_issue_uses_the_latest_complete_month(self):
        self.assertEqual([review.base_month(i) for i in ("2027-01", "2027-02", "2027-04")], ["202610", "202611", "202701"])

    def test_sale_month_leaves_out_cancelled_contracts(self):
        month, _ = review.sale_month(SALES)
        self.assertEqual((month["valid"], month["cancelled"], month["metro"], month["seoul"]), (4, 1, 3, 2))
        self.assertEqual((month["median_10k"], month["seoul_median_10k"], month["seoul_le15"], month["small"]), (90000, 155000, 50.0, 75.0))
        self.assertEqual(month["bands"], [25.0, 25.0, 0.0, 0.0, 50.0])

    def test_district_needs_enough_samples(self):
        rows = [("경기도 성남시분당구", 60000.0, 60.0)] * 30 + [("서울특별시 강남구", 90000.0, 60.0)] * 29
        self.assertEqual(review.district_prices(rows), [{"region": "성남시 분당구", "v": 1000, "samples": 30}])

    def build(self, **extra):
        months = {"202608": SALES, "202609": SALES[:2], "202610": SALES, **extra}
        return review.build("2027-01", months.get, {"202610": RENTS}.get, index(), datetime(2026, 12, 26))

    def test_missing_months_are_reported_not_filled(self):
        result = self.build()
        self.assertEqual(result["missing"], ["매매 202510", "전월세 202510"])
        self.assertEqual(result["metrics"]["sale_change"], {"mom_pct": 100.0, "yoy_pct": None})
        self.assertIsNone(result["metrics"]["rental_change"]["yoy_pct"])
        self.assertEqual(self.build(**{"202510": SALES[:2]})["metrics"]["sale_change"]["yoy_pct"], 100.0)

    def test_no_result_without_the_base_month(self):
        with self.assertRaises(ValueError):
            review.build("2027-01", {"202609": SALES}.get, {}.get, index())
        late = index()
        late["records"] = [r for r in late["records"] if r["period"] < "2026-10"]
        with self.assertRaises(ValueError):
            review.build("2027-01", {"202610": SALES}.get, {}.get, late)

    def test_index_changes(self):
        figures = self.build()["metrics"]["reb_transaction_index"]
        self.assertEqual(figures["sale_yoy"][0], {"region": "전국", "pct": 25.0})
        self.assertEqual(figures["sale_mom"][0], {"region": "전국", "pct": 0.0})
        self.assertTrue(all(r["pct"] == 0 for r in figures["from_peak"]))

    def test_every_chart_can_be_drawn_by_the_site_builder(self):
        self.assertNotIn("DISTRICT", self.build()["charts"])
        result = self.build(**{"202610": SALES * 30})
        issue = {"issue": "2027-01", "metric_data": result["metrics"], "charts": result["charts"]}
        for tag in result["charts"]:
            self.assertIn("mz-chart", site.render_chart(issue, tag), tag)
        self.assertEqual(len(result["charts"]), 8)


class RevisionTest(unittest.TestCase):
    def names(self, *stems):
        return {f"{s}{x}": {"size": 7} for s in stems for x in (".csv.gz", "-summary.json", "-manifest.json")}

    def adopt(self, path, assets, revision=None):
        with mock.patch.object(archive, "request_json", return_value=(200, {})), mock.patch.object(archive, "release_assets", return_value=assets):
            return archive.adopt_existing("o/r", "sale", "202611", path, "t", revision)

    def test_revision_is_indexed_beside_the_original(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "index.json"
            assets = self.names("202611", "202611-r20270112")
            self.assertTrue(self.adopt(path, assets))
            self.assertTrue(archive.read_entry(path, "202611")["downloadUrl"].endswith("/202611.csv.gz"))
            self.assertFalse(self.adopt(path, self.names("202611"), "20270112"))
            self.assertTrue(self.adopt(path, assets, "20270112"))
            entry = archive.read_entry(path, "202611")
            self.assertTrue(entry["downloadUrl"].endswith("/202611-r20270112.csv.gz"))
            # The backfill must not put the older copy back.
            self.assertTrue(self.adopt(path, assets))
            self.assertEqual(archive.read_entry(path, "202611"), entry)

    def run_main(self, folder, count, *extra):
        folder = Path(folder)
        (folder / "a.csv").write_text("x\n1\n")
        (folder / "s.json").write_text(json.dumps({"contract_month": "202611", "transaction_count": count}))
        (folder / "old.json").write_text(json.dumps({"transaction_count": 100}))
        argv = ["x", "--dataset", "sale", "--month", "202611", "--csv", str(folder / "a.csv"), "--summary", str(folder / "s.json"), "--index", str(folder / "i.json"), "--dry-run", "--previous-summary", str(folder / "old.json"), *extra]
        with mock.patch.object(sys, "argv", argv), mock.patch("builtins.print") as printed:
            archive.main()
        return json.loads(printed.call_args[0][0])["assets"]

    def test_incomplete_revision_is_refused(self):
        with tempfile.TemporaryDirectory() as folder:
            self.assertIn("202611-r20270112.csv.gz", self.run_main(folder, 108, "--revision", "20270112"))
            with self.assertRaises(SystemExit):
                self.run_main(folder, 90, "--revision", "20270112")
            with self.assertRaises(SystemExit):
                self.run_main(folder, 108, "--revision", "2027-01-12")


if __name__ == "__main__":
    unittest.main()
