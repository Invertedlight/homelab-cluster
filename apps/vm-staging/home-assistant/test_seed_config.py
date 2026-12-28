#!/usr/bin/env python3
"""Unit tests for Home Assistant PVC seeding."""

from __future__ import annotations

import json
import os
import tempfile
import unittest
from pathlib import Path

import seed_config


ROOT = Path(__file__).resolve().parent


class SeedConfigTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory()
        self.config = Path(self.tmpdir.name) / "config"
        self.config.mkdir()
        os.environ["TEMPLATES_DIR"] = str(ROOT)
        os.environ["CONFIG_DIR"] = str(self.config)
        os.environ.pop("NODE_RED_USERNAME", None)
        os.environ.pop("NODE_RED_PASSWORD", None)
        seed_config.TEMPLATES = ROOT
        seed_config.CONFIG = self.config

    def tearDown(self) -> None:
        self.tmpdir.cleanup()

    def test_fresh_volume_seeds_templates_and_http_storage(self) -> None:
        self.assertEqual(seed_config.main(), 0)
        self.assertEqual(
            (self.config / "configuration.yaml").read_text(encoding="utf-8"),
            (ROOT / "configuration.yaml").read_text(encoding="utf-8"),
        )
        self.assertTrue((self.config / "packages" / "indoor_weather.yaml").is_file())
        stored = json.loads((self.config / ".storage" / "http").read_text(encoding="utf-8"))
        self.assertTrue(stored["data"]["stable"]["use_x_forwarded_for"])
        self.assertIn("10.42.0.0/16", stored["data"]["stable"]["trusted_proxies"])
        self.assertIn("10.43.0.0/16", stored["data"]["stable"]["trusted_proxies"])
        self.assertIn("192.168.68.0/24", stored["data"]["stable"]["trusted_proxies"])
        self.assertTrue(stored["data"]["yaml_migration_done"])
        self.assertIsNotNone(stored["data"]["stable"]["created_at"])
        secrets = (self.config / "secrets.yaml").read_text(encoding="utf-8")
        self.assertIn('node_red_username: ""', secrets)

    def test_restart_keeps_user_edits_and_refreshes_package(self) -> None:
        seed_config.main()
        (self.config / "configuration.yaml").write_text("default_config:\n# user edit\n", encoding="utf-8")
        (self.config / "automations.yaml").write_text("- alias: user\n", encoding="utf-8")
        http_path = self.config / ".storage" / "http"
        original_http = http_path.read_text(encoding="utf-8")
        (self.config / "packages" / "indoor_weather.yaml").write_text("# stale\n", encoding="utf-8")
        os.environ["NODE_RED_USERNAME"] = "nr-user"
        os.environ["NODE_RED_PASSWORD"] = "nr-pass"
        seed_config.TEMPLATES = ROOT
        seed_config.CONFIG = self.config
        self.assertEqual(seed_config.main(), 0)
        self.assertEqual(
            (self.config / "configuration.yaml").read_text(encoding="utf-8"),
            "default_config:\n# user edit\n",
        )
        self.assertEqual(
            (self.config / "automations.yaml").read_text(encoding="utf-8"),
            "- alias: user\n",
        )
        self.assertEqual(http_path.read_text(encoding="utf-8"), original_http)
        self.assertEqual(
            (self.config / "packages" / "indoor_weather.yaml").read_text(encoding="utf-8"),
            (ROOT / "indoor_weather.yaml").read_text(encoding="utf-8"),
        )
        secrets = (self.config / "secrets.yaml").read_text(encoding="utf-8")
        self.assertIn('node_red_username: "nr-user"', secrets)
        self.assertIn('node_red_password: "nr-pass"', secrets)

    def test_http_storage_template_matches_home_assistant_2026_12(self) -> None:
        payload = json.loads((ROOT / "http-storage.json").read_text(encoding="utf-8"))
        self.assertEqual(payload["version"], 3)
        self.assertEqual(payload["minor_version"], 2)
        self.assertEqual(payload["key"], "http")
        self.assertEqual(payload["data"]["stable"]["server_port"], 8123)
        self.assertEqual(payload["data"]["stable"]["ssl_profile"], "intermediate_v6")


if __name__ == "__main__":
    unittest.main()
