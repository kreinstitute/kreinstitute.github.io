#!/usr/bin/env python3
"""Validate source metadata for a KREI JOURNAL issue without external dependencies."""
import json
import sys
from pathlib import Path
from urllib.parse import urlparse

REQUIRED = {"title", "url", "publisher", "published_at", "reference_period", "collected_at"}

def main():
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python validate_sources.py path/to/sources.json")
    path = Path(sys.argv[1])
    data = json.loads(path.read_text(encoding="utf-8"))
    sources = data.get("sources", [])
    errors = []
    if not isinstance(sources, list):
        raise SystemExit("ERROR: 'sources' must be a list")
    for i, source in enumerate(sources, 1):
        missing = sorted(REQUIRED - set(source))
        if missing:
            errors.append(f"source #{i}: missing fields: {', '.join(missing)}")
        url = source.get("url", "")
        parsed = urlparse(url)
        if parsed.scheme != "https" or not parsed.netloc:
            errors.append(f"source #{i}: URL must be a valid https URL")
        for field in ("published_at", "collected_at"):
            value = source.get(field, "")
            if value and (len(value) != 10 or value[4:5] != "-" or value[7:8] != "-"):
                errors.append(f"source #{i}: {field} must use YYYY-MM-DD")
        if source.get("reference_period") in ("", None):
            errors.append(f"source #{i}: reference_period must be stated")
    if data.get("status") == "published" and not sources:
        errors.append("published issue must contain at least one source")
    if errors:
        print("\n".join("ERROR: " + e for e in errors))
        raise SystemExit(1)
    print(f"OK: {len(sources)} source record(s) checked in {path}")

if __name__ == "__main__":
    main()
