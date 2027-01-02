#!/usr/bin/env python3
"""Publish a verified monthly MOLIT CSV as a public GitHub Release asset."""
import argparse
import gzip
import hashlib
import http.client
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

API_ROOT = "https://api.github.com"
MAX_ASSET_BYTES = 2 * 1024 * 1024 * 1024
RETRY_WAITS = (5, 20, 60)
CONNECTION_ERRORS = (urllib.error.URLError, TimeoutError, ConnectionError, http.client.HTTPException)


class TemporaryError(RuntimeError):
    """GitHub could not be reached or answered with a server error; trying again may work."""


def with_retries(action):
    for wait in RETRY_WAITS:
        try:
            return action()
        except TemporaryError as exc:
            print(f"{exc}; trying again in {wait}s", file=sys.stderr, flush=True)
            time.sleep(wait)
    return action()


def http_error(message, code):
    return (TemporaryError if code == 429 or code >= 500 else RuntimeError)(message)


def request_json(url, token, method="GET", payload=None):
    if method == "GET":
        return with_retries(lambda: request_json_once(url, token))
    return request_json_once(url, token, method, payload)


def request_json_once(url, token, method="GET", payload=None):
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    headers = {
        "Accept": "application/vnd.github+json",
        "Authorization": f"Bearer {token}",
        "X-GitHub-Api-Version": "2026-03-10",
        "User-Agent": "KREI-MOLIT-Archive",
    }
    if data is not None:
        headers["Content-Type"] = "application/json"
    request = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            body = response.read()
            return response.status, json.loads(body.decode("utf-8")) if body else None
    except urllib.error.HTTPError as exc:
        body = exc.read(2000).decode("utf-8", errors="replace")
        if exc.code == 404:
            return 404, None
        raise http_error(f"GitHub API {method} failed ({exc.code}): {body}", exc.code) from exc
    except CONNECTION_ERRORS as exc:
        raise TemporaryError(f"GitHub API connection failed: {exc}") from exc


def upload_asset(upload_url, name, body, content_type, token):
    url = upload_url.split("{", 1)[0] + "?" + urllib.parse.urlencode({"name": name})
    request = urllib.request.Request(
        url,
        data=body,
        headers={
            "Accept": "application/vnd.github+json",
            "Authorization": f"Bearer {token}",
            "Content-Type": content_type,
            "X-GitHub-Api-Version": "2026-03-10",
            "User-Agent": "KREI-MOLIT-Archive",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=180) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        detail = exc.read(2000).decode("utf-8", errors="replace")
        raise http_error(f"GitHub release asset upload failed ({exc.code}): {detail}", exc.code) from exc
    except CONNECTION_ERRORS as exc:
        raise TemporaryError(f"GitHub release asset upload failed: {exc}") from exc


def get_or_create_release(repo, dataset, token):
    tag = f"krei-molit-{dataset}-archive"
    url = f"{API_ROOT}/repos/{repo}/releases/tags/{tag}"
    status, release = request_json(url, token)
    if status == 200:
        return tag, release
    _, release = request_json(
        f"{API_ROOT}/repos/{repo}/releases",
        token,
        method="POST",
        payload={
            "tag_name": tag,
            "name": f"KREI MOLIT apartment {dataset} archive",
            "body": "Monthly verified MOLIT CSV and metadata assets. Public source-data archive.",
            "draft": False,
            "prerelease": False,
        },
    )
    if not release:
        raise RuntimeError(f"GitHub did not return the {tag} release after creation")
    return tag, release


def release_assets(release, token):
    assets = {}
    page = 1
    while True:
        url = release["assets_url"] + "?" + urllib.parse.urlencode({"per_page": 100, "page": page})
        status, batch = request_json(url, token)
        if status != 200 or not isinstance(batch, list):
            raise RuntimeError("GitHub returned an invalid release asset list")
        for asset in batch:
            assets[asset["name"]] = asset
        if len(batch) < 100:
            return assets
        page += 1


def ensure_asset(release, assets, name, body, content_type, token):
    if len(body) >= MAX_ASSET_BYTES:
        raise RuntimeError(f"Asset {name} is at or above GitHub's 2 GiB per-file limit")
    expected_digest = "sha256:" + hashlib.sha256(body).hexdigest()
    first = True

    def store():
        nonlocal first
        if not first:  # The failed upload may have arrived after all.
            assets.update(release_assets(release, token))
        first = False
        store_asset(release, assets, name, body, content_type, token, expected_digest)

    with_retries(store)


def store_asset(release, assets, name, body, content_type, token, expected_digest):
    existing = assets.get(name)
    if existing:
        if existing.get("digest") != expected_digest:
            raise RuntimeError(
                f"Release asset {name} already exists with different content; "
                "refusing to delete or replace it automatically."
            )
        return
    uploaded = upload_asset(release["upload_url"], name, body, content_type, token)
    if uploaded.get("digest") != expected_digest:
        raise RuntimeError(f"GitHub digest verification failed for {name}")
    assets[name] = uploaded


def stem(month, revision=None):
    """Asset name of a month. A revision is stored beside the original, never over it."""
    return f"{month}-r{revision}" if revision else month


def read_entry(path, month):
    if not path.exists():
        return {}
    months = json.loads(path.read_text(encoding="utf-8")).get("months", [])
    return next((item for item in months if item.get("month") == month), {})


def build_index(path, dataset, month, compressed_bytes, repo, tag, revision=None):
    entries = {}
    if path.exists():
        old = json.loads(path.read_text(encoding="utf-8"))
        if old.get("dataset") != dataset:
            raise RuntimeError(f"Archive index dataset mismatch: {path}")
        for item in old.get("months", []):
            if re.fullmatch(r"\d{6}", str(item.get("month", ""))):
                entries[item["month"]] = item
    entries[month] = {
        "month": month,
        "compressedBytes": compressed_bytes,
        "downloadUrl": f"https://github.com/{repo}/releases/download/{tag}/{stem(month, revision)}.csv.gz",
    }
    if revision:
        entries[month]["revision"] = revision
    months = [entries[key] for key in sorted(entries, reverse=True)]
    total = sum(int(item.get("compressedBytes", 0)) for item in months)
    index = {
        "dataset": dataset,
        "count": len(months),
        "totalCompressedBytes": total,
        "months": months,
        "source": "KREI verified monthly MOLIT archive on GitHub Releases",
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(index, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temporary.replace(path)


def adopt_existing(repo, dataset, month, index, token, revision=None):
    """Index a month whose three assets are already released; return False if any is missing."""
    if read_entry(index, month).get("revision", "") > (revision or ""):
        return True  # A newer revision is already indexed.
    tag = f"krei-molit-{dataset}-archive"
    status, release = request_json(f"{API_ROOT}/repos/{repo}/releases/tags/{tag}", token)
    if status != 200:
        return False
    assets = release_assets(release, token)
    name = stem(month, revision)
    if any(assets.get(f"{name}{suffix}", {"state": "missing"}).get("state", "uploaded") != "uploaded" for suffix in (".csv.gz", "-summary.json", "-manifest.json")):
        return False
    build_index(index, dataset, month, int(assets[f"{name}.csv.gz"]["size"]), repo, tag, revision)
    return True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", choices=("sale", "rent"), required=True)
    parser.add_argument("--month", required=True, help="Contract month YYYYMM")
    parser.add_argument("--csv", type=Path)
    parser.add_argument("--summary", type=Path)
    parser.add_argument("--index", type=Path, required=True)
    parser.add_argument("--dry-run", action="store_true", help="Validate and print the release plan")
    parser.add_argument("--adopt-existing", action="store_true", help="Only index a month that is already released; exit 3 if it is not")
    parser.add_argument("--revision", help="Collection date YYYYMMDD; stores a corrected copy beside the original")
    parser.add_argument("--previous-summary", type=Path, help="Refuse a revision with clearly fewer rows than this summary")
    args = parser.parse_args()
    if args.revision and not re.fullmatch(r"\d{8}", args.revision):
        raise SystemExit("ERROR: --revision must be YYYYMMDD")
    if not re.fullmatch(r"\d{6}", args.month) or not 1 <= int(args.month[4:]) <= 12 or int(args.month[:4]) < 2006:
        raise SystemExit("ERROR: --month must be a valid YYYYMM from 200601 onward")
    if args.adopt_existing:
        if not adopt_existing(os.environ["GITHUB_REPOSITORY"], args.dataset, args.month, args.index, os.environ["GITHUB_TOKEN"], args.revision):
            raise SystemExit(3)
        print(f"Already released: {args.dataset} {args.month}")
        return
    if not args.csv or not args.summary or not args.csv.is_file() or not args.summary.is_file():
        raise SystemExit("ERROR: CSV and summary files must both exist")
    summary = json.loads(args.summary.read_text(encoding="utf-8"))
    if str(summary.get("contract_month", "")) != args.month:
        raise SystemExit("ERROR: summary contract_month does not match the requested month")
    if int(summary.get("districts_failed", 0)) != 0:
        raise SystemExit("ERROR: summary contains failed districts; refusing incomplete data")
    transaction_count = int(summary.get("transaction_count", 0))
    if transaction_count <= 0:
        raise SystemExit("ERROR: summary contains no transaction rows")
    if args.previous_summary and args.previous_summary.is_file():
        before = int(json.loads(args.previous_summary.read_text(encoding="utf-8")).get("transaction_count", 0))
        if transaction_count < before * 0.95:
            raise SystemExit(f"ERROR: only {transaction_count} rows, but {before} were collected before; refusing the revision")
    raw_csv = args.csv.read_bytes()
    if not raw_csv:
        raise SystemExit("ERROR: normalized CSV is empty")
    compressed = gzip.compress(raw_csv, compresslevel=9, mtime=0)
    csv_digest = hashlib.sha256(raw_csv).hexdigest()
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
        "csv_sha256": csv_digest,
        "csv_bytes": len(raw_csv),
        "csv_gzip_bytes": len(compressed),
        "archive_format": "UTF-8 CSV compressed with gzip",
    }
    summary_body = (json.dumps(summary, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    name = stem(args.month, args.revision)
    manifest_body = (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    assets = {
        f"{name}.csv.gz": (compressed, "application/gzip"),
        f"{name}-summary.json": (summary_body, "application/json; charset=utf-8"),
        f"{name}-manifest.json": (manifest_body, "application/json; charset=utf-8"),
    }
    if args.dry_run:
        print(json.dumps({
            "dry_run": True,
            "dataset": args.dataset,
            "month": args.month,
            "transaction_count": transaction_count,
            "assets": {name: len(body) for name, (body, _) in assets.items()},
            "release_tag": f"krei-molit-{args.dataset}-archive",
            "index": str(args.index),
        }, ensure_ascii=False))
        return
    token = os.environ.get("GITHUB_TOKEN", "").strip()
    repo = os.environ.get("GITHUB_REPOSITORY", "").strip()
    if not token or not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repo):
        raise SystemExit("ERROR: set GITHUB_TOKEN and GITHUB_REPOSITORY")
    tag, release = get_or_create_release(repo, args.dataset, token)
    existing = release_assets(release, token)
    for asset, (body, content_type) in assets.items():
        ensure_asset(release, existing, asset, body, content_type, token)
        print(f"ARCHIVED {tag}/{asset} bytes={len(body)}")
    build_index(args.index, args.dataset, args.month, len(compressed), repo, tag, args.revision)
    print(json.dumps({
        "dataset": args.dataset,
        "month": args.month,
        "transaction_count": transaction_count,
        "csv_bytes": len(raw_csv),
        "csv_gzip_bytes": len(compressed),
        "release_tag": tag,
        "index": str(args.index),
        "sha256": csv_digest,
    }, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"ERROR{' (temporary)' if isinstance(exc, TemporaryError) else ''}: {exc}", file=sys.stderr)
        raise SystemExit(1)
