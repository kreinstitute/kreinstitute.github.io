#!/usr/bin/env python3
"""Validate canonical KREI market observations and calculate comparable changes.

No external packages or network access are required. The script never fills
missing observations or invents values. It calculates MoM/YoY only for monthly
series with an exact matching series_id, region and unit.
"""
import argparse
import csv
import json
import re
import sys
from collections import defaultdict
from datetime import date
from decimal import Decimal, InvalidOperation
from pathlib import Path
from urllib.parse import urlparse

FIELDS = [
    "series_id", "period", "region", "value", "unit", "source_id",
    "source_url", "published_at", "collected_at", "status", "notes",
]
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
MONTH_RE = re.compile(r"^\d{4}-\d{2}$")


def valid_date(value):
    if not DATE_RE.fullmatch(value or ""):
        return False
    try:
        date.fromisoformat(value)
        return True
    except ValueError:
        return False


def previous_month(period, months):
    year, month = map(int, period.split("-"))
    absolute = year * 12 + (month - 1) - months
    return f"{absolute // 12:04d}-{absolute % 12 + 1:02d}"


def percent_change(current, previous):
    if previous == 0:
        return ""
    return format((((current / previous) - Decimal("1")) * Decimal("100")).normalize(), "f")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input_csv", type=Path)
    parser.add_argument("--output-dir", type=Path, default=Path("build/market-data"))
    args = parser.parse_args()

    if not args.input_csv.exists():
        raise SystemExit(f"ERROR: input file not found: {args.input_csv}")

    observations = []
    errors = []
    seen = set()
    with args.input_csv.open(encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        missing_columns = sorted(set(FIELDS) - set(reader.fieldnames or []))
        if missing_columns:
            raise SystemExit("ERROR: missing CSV columns: " + ", ".join(missing_columns))
        for line, row in enumerate(reader, 2):
            row = {key: (row.get(key) or "").strip() for key in FIELDS}
            label = f"line {line}"
            if not row["series_id"] or not row["region"] or not row["unit"]:
                errors.append(f"{label}: series_id, region and unit are required")
                continue
            if not MONTH_RE.fullmatch(row["period"]):
                errors.append(f"{label}: period must be YYYY-MM; quarterly/annual series are not processed")
                continue
            year, month = map(int, row["period"].split("-"))
            if month < 1 or month > 12:
                errors.append(f"{label}: invalid month in period")
                continue
            try:
                value = Decimal(row["value"])
                if not value.is_finite():
                    raise InvalidOperation
            except (InvalidOperation, ValueError):
                errors.append(f"{label}: value must be a finite number")
                continue
            if not valid_date(row["published_at"]) or not valid_date(row["collected_at"]):
                errors.append(f"{label}: published_at and collected_at must be valid YYYY-MM-DD dates")
                continue
            parsed = urlparse(row["source_url"])
            if parsed.scheme != "https" or not parsed.netloc:
                errors.append(f"{label}: source_url must be an https URL")
                continue
            if row["status"] not in ("preliminary", "final"):
                errors.append(f"{label}: status must be preliminary or final")
                continue
            key = (row["series_id"], row["period"], row["region"], row["unit"])
            if key in seen:
                errors.append(f"{label}: duplicate observation key {key}")
                continue
            seen.add(key)
            row["_value"] = value
            observations.append(row)

    if errors:
        print("\n".join("ERROR: " + item for item in errors))
        raise SystemExit(1)
    if not observations:
        raise SystemExit("ERROR: no observations found; no metrics were generated")

    indexed = {}
    groups = defaultdict(list)
    for row in observations:
        key = (row["series_id"], row["region"], row["unit"], row["period"])
        indexed[key] = row["_value"]
        groups[key[:3]].append(row)

    output_rows = []
    missing_comparisons = 0
    for row in sorted(observations, key=lambda item: (item["series_id"], item["region"], item["period"])):
        base = (row["series_id"], row["region"], row["unit"])
        mom_period = previous_month(row["period"], 1)
        yoy_period = previous_month(row["period"], 12)
        mom_value = indexed.get((*base, mom_period))
        yoy_value = indexed.get((*base, yoy_period))
        mom = percent_change(row["_value"], mom_value) if mom_value is not None else ""
        yoy = percent_change(row["_value"], yoy_value) if yoy_value is not None else ""
        if not mom or not yoy:
            missing_comparisons += 1
        output_rows.append({
            "series_id": row["series_id"], "period": row["period"],
            "region": row["region"], "value": str(row["_value"]),
            "unit": row["unit"], "mom_comparison_period": mom_period if mom_value is not None else "",
            "mom_change_pct": mom, "yoy_comparison_period": yoy_period if yoy_value is not None else "",
            "yoy_change_pct": yoy, "status": row["status"],
            "source_id": row["source_id"], "source_url": row["source_url"],
            "published_at": row["published_at"], "collected_at": row["collected_at"],
            "notes": row["notes"],
        })

    args.output_dir.mkdir(parents=True, exist_ok=True)
    metrics_path = args.output_dir / "market_metrics.csv"
    with metrics_path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(output_rows[0].keys()))
        writer.writeheader()
        writer.writerows(output_rows)

    summary = {
        "input_file": str(args.input_csv),
        "observation_count": len(observations),
        "series_count": len(groups),
        "missing_comparison_count": missing_comparisons,
        "periods": sorted({row["period"] for row in observations}),
        "regions": sorted({row["region"] for row in observations}),
        "quality_note": "Blank comparison fields mean the exact prior period was unavailable or the prior value was zero. No values were imputed.",
    }
    (args.output_dir / "summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"OK: {len(observations)} observations; outputs: {args.output_dir}")


if __name__ == "__main__":
    main()
