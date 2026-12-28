#!/usr/bin/env python3
"""Resolve an existing publisher queue brand using the checked-in references."""
import argparse
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("brand")
    code = parser.parse_args().brand
    if not re.fullmatch(r"[A-Z]{3}|NWAA|NEUTRAL|AIRBUS", code):
        parser.error("expected a canonical Aero Pane brand code")
    if code in {"NEUTRAL", "AIRBUS"}:
        print({"NEUTRAL": "Neutral", "AIRBUS": "Airbus"}[code])
        return
    rules = json.loads((ROOT / "src/artwork/airline-brand-rules.json").read_text(encoding="utf-8"))
    rule = rules["legacy"].get(code)
    if rule and rule[1] == code:
        print(rule[0])
        return
    reference = json.loads((ROOT / "server/data/airline-designators.json").read_text(encoding="utf-8"))
    if code not in reference or (rule and rule[1] != code):
        parser.error("unresolved or noncanonical assignment; verify the brand before generation")
    print(rules["preferredLabels"].get(code, reference[code]))


if __name__ == "__main__":
    main()
