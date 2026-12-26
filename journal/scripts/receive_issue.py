#!/usr/bin/env python3
"""Write an approved issue sent from the admin page into journal/issues/<YYYY-MM>/.

The payload is gzip + base64 JSON: {"issue": ..., "sources": [...], "metrics": {...}}.
It is read from the workflow event file so that it never appears in a command or log.
"""
import argparse
import base64
import io
import gzip
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MAX_BYTES = 2_000_000


def decode(payload):
    raw = gzip.GzipFile(fileobj=io.BytesIO(base64.b64decode(payload, validate=True))).read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ValueError("the issue is too large")
    content = json.loads(raw.decode("utf-8"))
    if not (isinstance(content, dict) and isinstance(content.get("issue"), dict) and isinstance(content.get("sources"), list) and isinstance(content.get("metrics"), dict)):
        raise ValueError("the payload is not an issue")
    return content


def write(content, month, root=ROOT):
    issue = content["issue"]
    if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", month) or issue.get("issue") != month:
        raise ValueError("the issue month does not match")
    if issue.get("status") not in ("REVIEW", "PUBLISHED"):
        raise ValueError("only approved issues can be received")
    if not re.fullmatch(r"KREI-JOURNAL-[A-Z0-9-]+\.pdf", str(issue.get("pdf"))):
        raise ValueError("bad PDF name")
    if (issue.get("metrics"), issue.get("sources")) != ("data/metrics.json", "sources.json"):
        raise ValueError("bad file names")
    folder = root / "journal/issues" / month
    current = folder / "issue.json"
    if current.exists() and json.loads(current.read_text(encoding="utf-8")).get("legacy_page"):
        raise ValueError("this issue is kept as published and cannot be replaced")
    (folder / "data").mkdir(parents=True, exist_ok=True)
    sources = {"issue": month, "status": "published" if issue["status"] == "PUBLISHED" else "editorial_review", "last_updated": issue["as_of"], "sources": content["sources"]}
    for path, body in ((current, issue), (folder / "sources.json", sources), (folder / "data/metrics.json", content["metrics"])):
        path.write_text(json.dumps(body, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    pdf = folder / issue["pdf"]
    if not pdf.exists():
        pdf.write_bytes(b"")  # Replaced by the printed PDF in the next step.
    return pdf


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--event", type=Path, required=True, help="GitHub event JSON holding inputs.issue and inputs.payload")
    args = parser.parse_args()
    try:
        inputs = json.loads(args.event.read_text(encoding="utf-8"))["inputs"]
        print(write(decode(inputs["payload"]), inputs["issue"]).relative_to(ROOT))
    except (ValueError, KeyError, OSError, EOFError) as error:
        sys.exit(f"ERROR: {error}")


if __name__ == "__main__":
    main()
