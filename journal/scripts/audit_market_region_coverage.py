#!/usr/bin/env python3
"""Audit the market dashboard's hard-coded region selector against MOLIT LAWD codes.

This is deliberately diagnostic: it does not rewrite the selector because parent
city codes and their district-level child codes must not be queried together.
"""
import argparse
import csv
import json
import re
from pathlib import Path


def read_official_codes(path):
    with Path(path).open(encoding="utf-8-sig", newline="") as handle:
        rows = list(csv.DictReader(handle))
    required = {"lawd_cd", "region_name"}
    if not rows or not required.issubset(rows[0]):
        raise ValueError(f"Expected CSV columns: {sorted(required)}")
    result = {}
    for row in rows:
        code = row["lawd_cd"].strip()
        name = row["region_name"].strip()
        if re.fullmatch(r"\d{5}", code) and name:
            if code in result and result[code] != name:
                raise ValueError(f"Conflicting names for {code}")
            result[code] = name
    return result


def read_dashboard_codes(path):
    source = Path(path).read_text(encoding="utf-8")
    match = re.search(r"const regions = \[([\s\S]*?)\n  \];", source)
    if not match:
        raise ValueError("Could not locate the const regions array in market.js")
    return {
        code: korean_name
        for code, korean_name in re.findall(r'\["(\d{5})","([^"]+)","[^"]*"\]', match.group(1))
    }


def find_parent_child_groups(official):
    # A parent city is only considered a parent when an official district name
    # begins with the complete parent name and adds a district suffix (구).
    groups = []
    for parent_code, parent_name in official.items():
        province, _, parent_region = parent_name.partition(" ")
        if not parent_region.endswith("시"):
            continue
        children = []
        for child_code, child_name in official.items():
            child_province, _, child_region = child_name.partition(" ")
            if child_province == province and child_region.startswith(parent_region):
                suffix = child_region[len(parent_region):]
                if suffix.endswith("구"):
                    children.append({"code": child_code, "name": child_name})
        if children:
            groups.append({
                "parent": {"code": parent_code, "name": parent_name},
                "children": sorted(children, key=lambda item: item["code"]),
            })
    return groups


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--official", default="journal/data/lawd_codes.csv")
    parser.add_argument("--dashboard", default="market-insight/market.js")
    parser.add_argument("--output", help="Optional JSON report path")
    args = parser.parse_args()

    official = read_official_codes(args.official)
    dashboard = read_dashboard_codes(args.dashboard)
    official_codes = set(official)
    dashboard_codes = set(dashboard)
    report = {
        "official_code_count": len(official),
        "dashboard_code_count": len(dashboard),
        "missing_from_dashboard": [
            {"code": code, "name": official[code]}
            for code in sorted(official_codes - dashboard_codes)
        ],
        "not_in_official_source": [
            {"code": code, "name": dashboard[code]}
            for code in sorted(dashboard_codes - official_codes)
        ],
        "possible_parent_child_groups": find_parent_child_groups(official),
        "note": (
            "Diagnostic only. Review parent/child groups and current API query semantics "
            "before adding codes; do not query a parent city and its child districts together."
        ),
    }
    rendered = json.dumps(report, ensure_ascii=False, indent=2)
    if args.output:
        Path(args.output).write_text(rendered + "\n", encoding="utf-8")
    print(rendered)


if __name__ == "__main__":
    main()
