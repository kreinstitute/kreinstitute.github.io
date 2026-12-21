#!/usr/bin/env python3
"""Compress and archive a verified MOLIT monthly CSV and summary to private Cloudflare R2."""
import argparse
import datetime as dt
import gzip
import hashlib
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path


def sign_key(secret, date_stamp):
    def hmac_sha(key, message):
        import hmac
        return hmac.new(key, message.encode("utf-8"), hashlib.sha256).digest()
    k_date = hmac_sha(("AWS4" + secret).encode("utf-8"), date_stamp)
    k_region = hmac_sha(k_date, "auto")
    k_service = hmac_sha(k_region, "s3")
    return hmac_sha(k_service, "aws4_request")


def s3_request(method, account_id, bucket, key, access_key, secret_key, body=b"", content_type="application/octet-stream", content_encoding=None):
    now = dt.datetime.now(dt.timezone.utc)
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = now.strftime("%Y%m%d")
    host = f"{account_id}.r2.cloudflarestorage.com"
    encoded_key = urllib.parse.quote(key, safe="/-_.~")
    canonical_uri = f"/{bucket}/{encoded_key}"
    url = f"https://{host}{canonical_uri}"
    payload_hash = hashlib.sha256(body).hexdigest()
    headers = {
        "content-type": content_type,
        "host": host,
        "x-amz-content-sha256": payload_hash,
        "x-amz-date": amz_date,
    }
    if content_encoding:
        headers["content-encoding"] = content_encoding
    signed_headers = ";".join(sorted(headers))
    canonical_headers = "".join(f"{name}:{headers[name].strip()}\n" for name in sorted(headers))
    canonical_request = "\n".join([
        method, canonical_uri, "", canonical_headers, signed_headers, payload_hash
    ])
    scope = f"{date_stamp}/auto/s3/aws4_request"
    string_to_sign = "\n".join([
        "AWS4-HMAC-SHA256", amz_date, scope,
        hashlib.sha256(canonical_request.encode("utf-8")).hexdigest()
    ])
    import hmac
    signature = hmac.new(
        sign_key(secret_key, date_stamp), string_to_sign.encode("utf-8"), hashlib.sha256
    ).hexdigest()
    authorization = (
        f"AWS4-HMAC-SHA256 Credential={access_key}/{scope}, "
        f"SignedHeaders={signed_headers}, Signature={signature}"
    )
    request_headers = {
        "Content-Type": content_type,
        "X-Amz-Content-Sha256": payload_hash,
        "X-Amz-Date": amz_date,
        "Authorization": authorization,
    }
    if content_encoding:
        request_headers["Content-Encoding"] = content_encoding
    request = urllib.request.Request(url, data=body if method in ("PUT", "POST") else None,
                                     headers=request_headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            return response.status, response.read()
    except urllib.error.HTTPError as exc:
        detail = exc.read(800).decode("utf-8", errors="replace")
        raise RuntimeError(f"R2 {method} failed ({exc.code}): {detail}") from exc
    except (urllib.error.URLError, TimeoutError) as exc:
        raise RuntimeError(f"R2 connection failed: {exc}") from exc


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", choices=("sale", "rent"), required=True)
    parser.add_argument("--month", required=True, help="Contract month YYYYMM")
    parser.add_argument("--csv", type=Path, required=True)
    parser.add_argument("--summary", type=Path, required=True)
    parser.add_argument("--dry-run", action="store_true", help="Validate files and print planned object keys without uploading")
    args = parser.parse_args()
    if len(args.month) != 6 or not args.month.isdigit() or not 1 <= int(args.month[4:]) <= 12:
        raise SystemExit("ERROR: --month must be a valid YYYYMM")
    if not args.csv.is_file() or not args.summary.is_file():
        raise SystemExit("ERROR: CSV and summary files must both exist")
    summary = json.loads(args.summary.read_text(encoding="utf-8"))
    if str(summary.get("contract_month", "")) != args.month:
        raise SystemExit("ERROR: summary contract_month does not match the requested month")
    if int(summary.get("districts_failed", 0)) != 0:
        raise SystemExit("ERROR: summary contains failed districts; refusing to archive incomplete data")
    transaction_count = int(summary.get("transaction_count", 0))
    if transaction_count <= 0:
        raise SystemExit("ERROR: summary contains no transaction rows")
    raw_csv = args.csv.read_bytes()
    if not raw_csv:
        raise SystemExit("ERROR: normalized CSV is empty")
    compressed = gzip.compress(raw_csv, compresslevel=9, mtime=0)
    now = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
    manifest = {
        "provider": "국토교통부",
        "dataset": args.dataset,
        "contract_month": args.month,
        "transaction_count": transaction_count,
        "district_count": int(summary.get("expected_district_count", 0)),
        "districts_with_transactions": int(summary.get("districts_with_transactions", 0)),
        "districts_without_transaction_records": int(summary.get("districts_without_transaction_records", 0)),
        "districts_failed": int(summary.get("districts_failed", 0)),
        "source_url": summary.get("source_url"),
        "collected_at": now,
        "csv_sha256": hashlib.sha256(raw_csv).hexdigest(),
        "csv_bytes": len(raw_csv),
        "csv_gzip_bytes": len(compressed),
        "archive_format": "UTF-8 CSV compressed with gzip",
        "object_key": f"molit/{args.dataset}/{args.month[:4]}/{args.month}.csv.gz",
        "summary_object_key": f"molit/{args.dataset}/{args.month[:4]}/{args.month}-summary.json",
    }
    if args.dry_run:
        print(json.dumps({
            "dry_run": True,
            "dataset": args.dataset,
            "month": args.month,
            "transaction_count": transaction_count,
            "csv_bytes": len(raw_csv),
            "csv_gzip_bytes": len(compressed),
            "objects": [
                f"molit/{args.dataset}/{args.month[:4]}/{args.month}.csv.gz",
                f"molit/{args.dataset}/{args.month[:4]}/{args.month}-summary.json",
                f"molit/{args.dataset}/{args.month[:4]}/{args.month}-manifest.json"
            ]
        }, ensure_ascii=False))
        return
    account_id = os.environ.get("R2_ACCOUNT_ID", "").strip()
    bucket = os.environ.get("R2_BUCKET", "").strip()
    access_key = os.environ.get("R2_ACCESS_KEY_ID", "").strip()
    secret_key = os.environ.get("R2_SECRET_ACCESS_KEY", "").strip()
    if not all((account_id, bucket, access_key, secret_key)):
        raise SystemExit("ERROR: set R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID, and R2_SECRET_ACCESS_KEY")
    prefix = f"molit/{args.dataset}/{args.month[:4]}/{args.month}"
    objects = [
        (f"{prefix}.csv.gz", compressed, "text/csv; charset=utf-8", "gzip"),
        (f"{prefix}-summary.json", args.summary.read_bytes(), "application/json; charset=utf-8", None),
        (f"{prefix}-manifest.json", (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8"), "application/json; charset=utf-8", None),
    ]
    for key, body, content_type, encoding in objects:
        status, _ = s3_request("PUT", account_id, bucket, key, access_key, secret_key,
                               body=body, content_type=content_type, content_encoding=encoding)
        if status not in (200, 201):
            raise RuntimeError(f"Unexpected R2 upload status {status} for {key}")
        print(f"ARCHIVED {key} bytes={len(body)} status={status}", flush=True)
    print(json.dumps({
        "dataset": args.dataset, "month": args.month,
        "transaction_count": transaction_count,
        "csv_bytes": len(raw_csv), "csv_gzip_bytes": len(compressed),
        "object_key": manifest["object_key"],
        "sha256": manifest["csv_sha256"]
    }, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        raise SystemExit(1)
