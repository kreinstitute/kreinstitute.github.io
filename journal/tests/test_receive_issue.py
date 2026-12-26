import base64
import copy
import gzip
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "journal/scripts"))
import receive_issue  # noqa: E402

FOLDER = ROOT / "journal/issues/2027-01"
read = lambda name: json.loads((FOLDER / name).read_text(encoding="utf-8"))


class ReceiveIssueTest(unittest.TestCase):
    def setUp(self):
        issue = read("issue.json")
        issue.update(metrics="data/metrics.json", sources="sources.json")
        self.content = {"issue": issue, "sources": read("sources.json")["sources"], "metrics": read("data/metrics.json")}
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)

    def tearDown(self):
        self.temp.cleanup()

    def pack(self, value):
        return base64.b64encode(gzip.compress(json.dumps(value, ensure_ascii=False).encode())).decode()

    def test_content_survives_the_trip(self):
        pdf = receive_issue.write(receive_issue.decode(self.pack(self.content)), "2027-01", self.root)
        folder = self.root / "journal/issues/2027-01"
        self.assertEqual(json.loads((folder / "issue.json").read_text(encoding="utf-8")), self.content["issue"])
        self.assertEqual(json.loads((folder / "sources.json").read_text(encoding="utf-8"))["sources"], self.content["sources"])
        self.assertEqual(json.loads((folder / "data/metrics.json").read_text(encoding="utf-8")), self.content["metrics"])
        self.assertEqual(pdf.parent, folder)

    def test_existing_pdf_is_kept_until_reprinted(self):
        folder = self.root / "journal/issues/2027-01"
        folder.mkdir(parents=True)
        (folder / self.content["issue"]["pdf"]).write_bytes(b"%PDF-old")
        self.assertEqual(receive_issue.write(self.content, "2027-01", self.root).read_bytes(), b"%PDF-old")

    def test_unsafe_or_unapproved_input_is_rejected(self):
        for change in (dict(status="DRAFT"), dict(pdf="../../x.pdf"), dict(issue="2027-02"), dict(metrics="/etc/passwd"), dict(sources="../x.json")):
            content = copy.deepcopy(self.content)
            content["issue"].update(change)
            with self.subTest(change), self.assertRaises(ValueError):
                receive_issue.write(content, "2027-01", self.root)
        with self.assertRaises(ValueError):
            receive_issue.write(self.content, "../2027-01", self.root)
        self.assertFalse((self.root / "journal").exists())

    def test_bad_payload_is_rejected(self):
        for payload in ("not base64!", self.pack([]), self.pack({"issue": {}}), base64.b64encode(gzip.compress(b"0" * (receive_issue.MAX_BYTES + 1))).decode()):
            with self.assertRaises(ValueError):
                receive_issue.decode(payload)

    def test_legacy_issue_is_not_replaced(self):
        folder = self.root / "journal/issues/2027-01"
        folder.mkdir(parents=True)
        (folder / "issue.json").write_text('{"legacy_page": true}', encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "cannot be replaced"):
            receive_issue.write(self.content, "2027-01", self.root)


if __name__ == "__main__":
    unittest.main()
