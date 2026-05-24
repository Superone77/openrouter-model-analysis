from __future__ import annotations

import json
import subprocess
import sys
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "build_openrouter_analysis_data.py"
OUTPUT = ROOT / "data" / "openrouter_models_derived.json"


class OpenRouterAnalysisDataTest(unittest.TestCase):
    def test_builder_emits_expected_top_level_sections(self) -> None:
        completed = subprocess.run(
            [sys.executable, str(SCRIPT)],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=True,
        )

        self.assertIn("openrouter_models_derived.json", completed.stdout)
        payload = json.loads(OUTPUT.read_text(encoding="utf-8"))
        self.assertIn("models", payload)
        self.assertIn("providers", payload)
        self.assertIn("facets", payload)
        self.assertGreater(len(payload["models"]), 300)
        self.assertGreater(len(payload["providers"]), 900)

    def test_model_record_contains_selection_fields(self) -> None:
        subprocess.run(
            [sys.executable, str(SCRIPT)],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=True,
        )

        payload = json.loads(OUTPUT.read_text(encoding="utf-8"))
        model = next(item for item in payload["models"] if item["id"] == "google/gemini-3.5-flash")
        self.assertEqual(model["author"], "Google")
        self.assertGreater(model["context_length"], 1_000_000 - 1)
        self.assertTrue(model["supports_reasoning"])
        self.assertTrue(model["supports_structured_outputs"])
        self.assertGreaterEqual(model["provider_count"], 2)
        self.assertIsInstance(model["representative_latency_ms"], (int, float))

    def test_provider_record_contains_routing_and_policy_fields(self) -> None:
        subprocess.run(
            [sys.executable, str(SCRIPT)],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=True,
        )

        payload = json.loads(OUTPUT.read_text(encoding="utf-8"))
        provider = next(
            item
            for item in payload["providers"]
            if item["model_id"] == "google/gemini-3.5-flash" and item["provider_name"] == "Google AI Studio"
        )
        self.assertIn("Input Price", [row["sku_label"] for row in provider["pricing_display"]])
        self.assertTrue(provider["supports_implicit_caching"])
        self.assertGreater(provider["throughput_p50"], 0)
        self.assertGreater(provider["latency_p50_ms"], 0)
        self.assertIn("retains_prompts", provider)


if __name__ == "__main__":
    unittest.main()
