import copy
import json
import sys
import unittest
from pathlib import Path
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "journal/scripts"))
import build_journal_site as site  # noqa: E402

FOLDER = ROOT / "journal/issues/2027-01"


class JournalSiteTest(unittest.TestCase):
    def setUp(self):
        self.issue = site.load_issue(FOLDER)
        # The tests start from a review draft whatever the live issue's status is.
        self.issue.update(status="REVIEW", published_at="", public_review=True)

    def rejects(self, change, words):
        issue = copy.deepcopy(self.issue)
        change(issue)
        with self.assertRaisesRegex(site.IssueError, words):
            site.validate(issue, FOLDER)

    def test_feed_and_sitemap_hold_back_review_articles(self):
        article = site.article_url(self.issue, self.issue["articles"][0])
        review = dict(self.issue, status="REVIEW", published_at="")
        self.assertNotIn("<item>", site.feed([review]))
        self.assertNotIn(article, site.sitemap([review]))
        live = dict(self.issue, status="PUBLISHED", published_at="2027-01-10")
        root = ElementTree.fromstring(site.feed([live]).encode())
        self.assertEqual(len(root.findall("channel/item")), len(live["articles"]) + 1)
        self.assertEqual(root.findtext("channel/item/pubDate"), "Sun, 10 Jan 2027 09:00:00 +0900")
        self.assertIn(article, "".join(ElementTree.fromstring(site.sitemap([live]).encode()).itertext()))

    def test_unapproved_issue_is_rejected(self):
        self.rejects(lambda i: i.update(status="DRAFT"), "drafts")
        self.rejects(lambda i: i.pop("public_review"), "public_review")
        self.rejects(lambda i: i.update(status="PUBLISHED"), "published_at")

    def test_news_and_policy_need_sources_and_facts(self):
        policy = next(n for n, a in enumerate(self.issue["articles"]) if a["section"] == "policy")
        self.rejects(lambda i: i["articles"][policy].update(sources=[]), "need a source")
        self.rejects(lambda i: i["articles"][policy]["policy"].pop("announced"), "announced")
        self.rejects(lambda i: i["articles"][0].update(section="news", news={}), "reported_at")

    def test_chart_never_invents_a_number(self):
        self.rejects(lambda i: i["metric_data"]["macro"].pop("bok_cpi_forecast_2028_pct"), "is missing")
        self.rejects(lambda i: i["charts"].pop("PRICE"), "not defined")
        text = site.render_chart(self.issue, "PRICE")
        self.assertIn("+0.33%", text)
        self.assertIn("-0.27%", text)

    def test_text_is_escaped(self):
        out = site.render_body(self.issue, "<script>x</script> **a** `b`\n\n| a | b |\n|---|---:|\n| <i> | 1 |")
        self.assertNotIn("<script>", out)
        self.assertIn("<strong>a</strong> <code>b</code>", out)
        self.assertIn('&lt;i&gt;</td><td class="num">1</td>', out)

    def test_review_articles_are_not_indexed_and_published_ones_are(self):
        self.assertIn("noindex", site.article_page(self.issue, 0))
        self.issue.update(status="PUBLISHED", published_at="2027-01-10")
        page = site.article_page(self.issue, 0)
        self.assertNotIn("noindex", page)
        self.assertNotIn("편집 검토본", page)

    def test_every_internal_link_exists(self):
        import re
        files = site.build()
        for name, text in files.items():
            if not name.endswith(".html"):
                continue
            for link in re.findall(r'(?:href|src|data)="(/journal/[^"]*)"', text):
                path = link.split("#")[0].lstrip("/")
                path += "index.html" if path.endswith("/") else ""
                self.assertTrue(path in files or (ROOT / path).exists(), f"{name}: {link}")
                if "#" in link and path in files and "PDF" not in path:
                    self.assertIn(f'id="{link.split("#")[1]}"', files[path], f"{name}: {link}")

    def test_search_index_covers_every_article(self):
        index = json.loads(site.build()["journal/data/journal-index.json"])
        self.assertEqual(len(index["articles"]), len(self.issue["articles"]) + 1)


if __name__ == "__main__":
    unittest.main()
