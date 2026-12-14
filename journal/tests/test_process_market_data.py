import importlib.util
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "process_market_data.py"
SPEC = importlib.util.spec_from_file_location("process_market_data", SCRIPT)
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class MarketDataHelpersTest(unittest.TestCase):
    def test_previous_month_crosses_year_boundary(self):
        self.assertEqual(MODULE.previous_month("2027-01", 1), "2026-12")

    def test_previous_year_month(self):
        self.assertEqual(MODULE.previous_month("2027-01", 12), "2026-01")

    def test_leap_year_date(self):
        self.assertTrue(MODULE.valid_date("2028-02-29"))
        self.assertFalse(MODULE.valid_date("2027-02-29"))

    def test_percent_change(self):
        from decimal import Decimal
        self.assertEqual(MODULE.percent_change(Decimal("110"), Decimal("100")), "10")
        self.assertEqual(MODULE.percent_change(Decimal("110"), Decimal("0")), "")


if __name__ == "__main__":
    unittest.main()
