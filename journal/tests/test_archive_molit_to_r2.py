#!/usr/bin/env python3
"""Offline smoke test for the monthly MOLIT R2 archive packer."""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "archive_molit_to_r2.py"

def main():
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        csv_path = root / "sample.csv"
        summary_path = root / "summary.json"
        csv_path.write_text("contract_date,region_code,deal_amount_10k_krw\n2026-11-01,11110,10000\n", encoding="utf-8")
        summary_path.write_text(json.dumps({
            "contract_month": "202611",
            "transaction_count": 1,
            "expected_district_count": 270,
            "districts_with_transactions": 1,
            "districts_without_transaction_records": 269,
            "districts_failed": 0,
            "source_url": "https://www.data.go.kr/"
        }), encoding="utf-8")
        result = subprocess.run([
            sys.executable, str(SCRIPT), "--dataset", "sale", "--month", "202611",
            "--csv", str(csv_path), "--summary", str(summary_path), "--dry-run"
        ], check=True, capture_output=True, text=True)
        output = json.loads(result.stdout)
        assert output["dry_run"] is True
        assert output["transaction_count"] == 1
        assert output["objects"][0] == "molit/sale/2026/202611.csv.gz"
        assert output["csv_gzip_bytes"] > 0
    print("R2 archive dry-run test passed.")

if __name__ == "__main__":
    main()
