"""Static staff-portal regression tests (python3 -m unittest discover -s tests)."""
import json
import unittest
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SQUARE_DASHBOARD = "https://app.squareup.com/dashboard/appointments"
PUBLIC_BOOKING = "https://square.site/book/LPMDDWYGKW5QB/helenebraids-denton-tx"

class Page(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.tags = []
        self.feed(path.read_text(encoding="utf-8-sig"))
    def handle_starttag(self, tag, attrs):
        self.tags.append((tag, dict(attrs)))

class AdminTest(unittest.TestCase):
    def setUp(self):
        self.page = Page(ROOT / "admin/index.html")

    def test_dashboard_and_public_booking(self):
        links = [a.get("href") for tag, a in self.page.tags if tag == "a"]
        self.assertIn(SQUARE_DASHBOARD, links)
        self.assertIn(PUBLIC_BOOKING, links)
        self.assertTrue(all(link.startswith("https://") or link == "/" for link in links))

    def test_no_client_data_or_fake_auth_form(self):
        self.assertFalse(any(tag in {"input", "form", "script", "iframe"} for tag, _ in self.page.tags))
        self.assertIn(("meta", {"name": "robots", "content": "noindex, nofollow"}), self.page.tags)

    def test_mobile_shortcut(self):
        manifest = json.loads((ROOT / "admin/manifest.webmanifest").read_text())
        self.assertEqual(manifest["start_url"], "/admin/")
        self.assertEqual(manifest["scope"], "/admin/")
        self.assertEqual(manifest["display"], "standalone")
        self.assertTrue(any(tag == "meta" and a.get("name") == "viewport" for tag, a in self.page.tags))
        self.assertTrue(any(tag == "link" and a.get("href") == "/admin/manifest.webmanifest" for tag, a in self.page.tags))

    def test_all_instructions_present(self):
        self.assertEqual(sum(tag == "details" for tag, _ in self.page.tags), 5)

if __name__ == "__main__":
    unittest.main()
