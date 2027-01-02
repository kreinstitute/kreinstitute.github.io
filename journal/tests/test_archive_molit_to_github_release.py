"""Offline tests for uploading monthly archives to a GitHub Release."""
import hashlib
import importlib.util
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "archive_molit_to_github_release.py"
spec = importlib.util.spec_from_file_location("archive_release", SCRIPT)
archive = importlib.util.module_from_spec(spec)
spec.loader.exec_module(archive)

BODY = b"data"
DIGEST = "sha256:" + hashlib.sha256(BODY).hexdigest()
RELEASE = {"upload_url": "https://uploads.example/assets{?name}", "assets_url": "https://api.example/assets"}
STORED = {"name": "a.csv.gz", "digest": DIGEST, "state": "uploaded", "size": 4}


def save(assets=None):
    archive.ensure_asset(RELEASE, {} if assets is None else assets, "a.csv.gz", BODY, "application/gzip", "t")


class UploadRetryTest(unittest.TestCase):
    def setUp(self):
        patcher = mock.patch.object(archive.time, "sleep")
        self.sleep = patcher.start()
        self.addCleanup(patcher.stop)

    def test_timeout_then_success(self):
        with mock.patch.object(archive, "upload_asset", side_effect=[archive.TemporaryError("timed out"), STORED]) as upload, \
                mock.patch.object(archive, "release_assets", return_value={}):
            save()
        self.assertEqual(upload.call_count, 2)

    def test_upload_that_arrived_despite_timeout_is_not_sent_again(self):
        with mock.patch.object(archive, "upload_asset", side_effect=archive.TemporaryError("timed out")) as upload, \
                mock.patch.object(archive, "release_assets", return_value={"a.csv.gz": STORED}):
            save()
        self.assertEqual(upload.call_count, 1)

    def test_gives_up_after_all_waits(self):
        with mock.patch.object(archive, "upload_asset", side_effect=archive.TemporaryError("timed out")) as upload, \
                mock.patch.object(archive, "release_assets", return_value={}):
            with self.assertRaises(archive.TemporaryError):
                save()
        self.assertEqual(upload.call_count, len(archive.RETRY_WAITS) + 1)

    def test_different_content_is_never_replaced_or_retried(self):
        with mock.patch.object(archive, "upload_asset") as upload:
            with self.assertRaisesRegex(RuntimeError, "refusing to delete or replace"):
                save({"a.csv.gz": {**STORED, "digest": "sha256:other"}})
        upload.assert_not_called()
        self.sleep.assert_not_called()

    def test_read_timeout_while_uploading_is_temporary(self):
        with mock.patch.object(archive.urllib.request, "urlopen", side_effect=TimeoutError("The read operation timed out")):
            with self.assertRaises(archive.TemporaryError):
                archive.upload_asset(RELEASE["upload_url"], "a", BODY, "x", "t")

    def test_server_error_is_temporary_but_refusal_is_not(self):
        self.assertIsInstance(archive.http_error("x", 502), archive.TemporaryError)
        self.assertNotIsInstance(archive.http_error("x", 422), archive.TemporaryError)

    def test_reading_is_retried_and_creating_is_not(self):
        for method, calls in (("GET", len(archive.RETRY_WAITS) + 1), ("POST", 1)):
            with mock.patch.object(archive.urllib.request, "urlopen", side_effect=urllib.error.URLError("down")) as opened:
                with self.assertRaises(archive.TemporaryError):
                    archive.request_json("https://api.example", "t", method)
            self.assertEqual(opened.call_count, calls)

    def test_half_uploaded_month_is_not_adopted(self):
        names = ("201302.csv.gz", "201302-summary.json", "201302-manifest.json")
        assets = {name: {**STORED, "name": name} for name in names}
        assets["201302-summary.json"]["state"] = "starter"
        with mock.patch.object(archive, "request_json", return_value=(200, RELEASE)), \
                mock.patch.object(archive, "release_assets", return_value=assets), \
                mock.patch.object(archive, "build_index") as index:
            self.assertFalse(archive.adopt_existing("o/r", "sale", "201302", Path("/nonexistent"), "t"))
            assets["201302-summary.json"]["state"] = "uploaded"
            self.assertTrue(archive.adopt_existing("o/r", "sale", "201302", Path("/nonexistent"), "t"))
        index.assert_called_once()


if __name__ == "__main__":
    unittest.main()
