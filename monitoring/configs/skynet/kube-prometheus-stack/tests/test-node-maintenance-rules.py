#!/usr/bin/env python3
"""Run promtool unit tests for the node-maintenance PrometheusRules.

Extracts spec from each cluster's node-maintenance-alerts.yaml so the CR and
the rules under test cannot drift. promtool is PROMTOOL, else promtool on
PATH, else the 2.55.1 tarball unpacked at
/tmp/prometheus-2.55.1.linux-amd64/promtool. keep_firing_for needs a
promtool that understands that field; 2.55.1 does.
"""

import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
CONFIGS = HERE.parents[2]
CASES = (
    (
        CONFIGS / "skynet" / "kube-prometheus-stack" / "node-maintenance-alerts.yaml",
        HERE / "node-maintenance-rules.test.yml",
        "node-maintenance.rules.yml",
    ),
    (
        CONFIGS / "vm-staging" / "kube-prometheus-stack" / "node-maintenance-alerts.yaml",
        CONFIGS
        / "vm-staging"
        / "kube-prometheus-stack"
        / "tests"
        / "node-maintenance-rules.test.yml",
        "node-maintenance.rules.yml",
    ),
)


def promtool_bin() -> str:
    env = os.environ.get("PROMTOOL")
    if env:
        return env
    found = shutil.which("promtool")
    if found:
        return found
    bundled = Path("/tmp/prometheus-2.55.1.linux-amd64/promtool")
    if bundled.is_file():
        return str(bundled)
    sys.exit("promtool not found; set PROMTOOL or install Prometheus 2.55.1")


def rules_yaml(rule_cr: Path) -> str:
    text = rule_cr.read_text()
    marker = "\nspec:\n"
    if marker not in text:
        sys.exit(f"{rule_cr} has no spec block")
    spec = text.split(marker, 1)[1]
    lines = []
    for line in spec.splitlines():
        if line.startswith("  "):
            lines.append(line[2:])
        elif line.strip() == "":
            lines.append("")
        else:
            sys.exit(f"unexpected spec indent in {rule_cr}: {line!r}")
    return "\n".join(lines).rstrip() + "\n"


def run_case(tool: str, rule_cr: Path, test_src: Path, rules_name: str) -> int:
    rules = rules_yaml(rule_cr)
    with tempfile.TemporaryDirectory(prefix="node-maintenance-rules-") as tmp:
        root = Path(tmp)
        (root / rules_name).write_text(rules)
        (root / test_src.name).write_text(test_src.read_text())
        check = subprocess.run(
            [tool, "check", "rules", str(root / rules_name)],
            cwd=root,
        )
        if check.returncode != 0:
            return check.returncode
        test = subprocess.run(
            [tool, "test", "rules", str(root / test_src.name)],
            cwd=root,
        )
        return test.returncode


def main() -> int:
    tool = promtool_bin()
    for rule_cr, test_src, rules_name in CASES:
        print(f"== {rule_cr.relative_to(CONFIGS.parent)} ==")
        rc = run_case(tool, rule_cr, test_src, rules_name)
        if rc != 0:
            return rc
    return 0


if __name__ == "__main__":
    sys.exit(main())
