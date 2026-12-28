#!/usr/bin/env python3
"""Offline checks for Home Assistant config seeding and dual-feed package."""

from __future__ import annotations

import json
import os
import tempfile
import unittest
from pathlib import Path

import seed_config

ROOT = Path(__file__).resolve().parent


class SeedConfigTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.config = Path(self.tmp.name) / "config"
        self.old_env = {
            key: os.environ.get(key)
            for key in (
                "NODE_RED_USERNAME",
                "NODE_RED_PASSWORD",
                "STAGING_NODE_RED_USERNAME",
                "STAGING_NODE_RED_PASSWORD",
                "STAGING_CF_ACCESS_CLIENT_ID",
                "STAGING_CF_ACCESS_CLIENT_SECRET",
            )
        }
        for key in self.old_env:
            os.environ.pop(key, None)

    def tearDown(self) -> None:
        self.tmp.cleanup()
        for key, value in self.old_env.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value

    def test_seeds_empty_volume(self) -> None:
        seed_config.TEMPLATES = ROOT
        seed_config.CONFIG = self.config
        self.assertEqual(seed_config.main(), 0)
        for name in ("configuration.yaml", "automations.yaml", "scripts.yaml", "scenes.yaml"):
            self.assertTrue((self.config / name).is_file(), name)
        http_path = self.config / ".storage" / "http"
        http_data = json.loads(http_path.read_text(encoding="utf-8"))
        self.assertTrue(http_data["data"]["stable"]["use_x_forwarded_for"])
        self.assertIn("10.42.0.0/16", http_data["data"]["stable"]["trusted_proxies"])
        self.assertIn("192.168.68.0/24", http_data["data"]["stable"]["trusted_proxies"])
        self.assertIsNotNone(http_data["data"]["stable"]["created_at"])
        self.assertTrue((self.config / "packages" / "indoor_weather.yaml").is_file())
        secrets = (self.config / "secrets.yaml").read_text(encoding="utf-8")
        self.assertIn('node_red_username: ""', secrets)
        self.assertIn('staging_node_red_username: ""', secrets)
        self.assertIn('staging_cf_access_client_id: ""', secrets)

    def test_preserves_user_edits_and_refreshes_package_and_secrets(self) -> None:
        seed_config.TEMPLATES = ROOT
        seed_config.CONFIG = self.config
        seed_config.main()
        (self.config / "configuration.yaml").write_text("default_config:\n# user edit\n", encoding="utf-8")
        (self.config / "automations.yaml").write_text("- alias: user\n", encoding="utf-8")
        http_path = self.config / ".storage" / "http"
        original_http = http_path.read_text(encoding="utf-8")
        (self.config / "packages" / "indoor_weather.yaml").write_text("# stale\n", encoding="utf-8")
        os.environ["NODE_RED_USERNAME"] = "nr-user"
        os.environ["NODE_RED_PASSWORD"] = "nr-pass"
        os.environ["STAGING_NODE_RED_USERNAME"] = "st-user"
        os.environ["STAGING_NODE_RED_PASSWORD"] = "st-pass"
        os.environ["STAGING_CF_ACCESS_CLIENT_ID"] = "cf-id.access"
        os.environ["STAGING_CF_ACCESS_CLIENT_SECRET"] = "cf-secret"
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
        self.assertIn('staging_node_red_username: "st-user"', secrets)
        self.assertIn('staging_node_red_password: "st-pass"', secrets)
        self.assertIn('staging_cf_access_client_id: "cf-id.access"', secrets)
        self.assertIn('staging_cf_access_client_secret: "cf-secret"', secrets)

    def test_http_storage_template_matches_home_assistant_2026_12(self) -> None:
        payload = json.loads((ROOT / "http-storage.json").read_text(encoding="utf-8"))
        self.assertEqual(payload["version"], 3)
        self.assertEqual(payload["minor_version"], 2)
        self.assertEqual(payload["key"], "http")
        self.assertEqual(payload["data"]["stable"]["server_port"], 8123)
        self.assertEqual(payload["data"]["stable"]["ssl_profile"], "intermediate_v6")

    def test_dual_feed_package_keeps_prod_and_staging_independent(self) -> None:
        pkg = (ROOT / "indoor_weather.yaml").read_text(encoding="utf-8")
        self.assertIn("http://node-red.node-red.svc.cluster.local:1880/indoor-weather", pkg)
        self.assertIn("https://node-red-staging.jameshomelab.org/indoor-weather", pkg)
        self.assertIn("CF-Access-Client-Id: !secret staging_cf_access_client_id", pkg)
        self.assertIn("CF-Access-Client-Secret: !secret staging_cf_access_client_secret", pkg)
        self.assertEqual(sum(1 for line in pkg.splitlines() if line.strip() == "continue_on_error: true"), 2)


if __name__ == "__main__":
    unittest.main()
