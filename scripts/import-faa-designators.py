#!/usr/bin/env python3
"""Produce the local FAA designator facts from a downloaded Chapter 3 Section 1 HTML."""
import argparse
import hashlib
import json
import re
import unicodedata
from collections import defaultdict
from html.parser import HTMLParser
from pathlib import Path

NON_OPERATOR_CODES = {"ZZZ"}  # FAA "Aircraft in flight" generic entry
CODE = re.compile(r"[A-Z]{3}\Z")
OBSOLETE = re.compile(r"\b(?:CANCELLED|CANCELED|DELETED|RESERVED|UNASSIGNED|WITHDRAWN)\b")


class AssignmentTables(HTMLParser):
    def __init__(self):
        super().__init__()
        self.rows = []
        self.table = False
        self.row = None
        self.cell = None
        self.version = None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "meta" and attrs.get("name") == "prodname":
            self.version = attrs.get("content")
        if tag == "table" and "table-scroll" in attrs.get("class", "").split():
            self.table = True
        if tag == "tr" and self.table:
            self.row = []
        if tag == "td" and self.row is not None:
            self.cell = []

    def handle_data(self, data):
        if self.cell is not None:
            self.cell.append(data)

    def handle_endtag(self, tag):
        if tag == "td" and self.cell is not None:
            self.row.append(" ".join("".join(self.cell).split()))
            self.cell = None
        if tag == "tr" and self.row is not None:
            if self.row:
                self.rows.append(self.row)
            self.row = None
        if tag == "table":
            self.table = False


def name_for_display(name):
    # The order publishes legal names in capitals. Preserve corporate acronyms
    # in the few common cases where title case would change their meaning.
    return re.sub(r"\b(?:Llc|Llp|Ltd|Gmbh|Dba)\b",
                  lambda m: {"Llc": "LLC", "Llp": "LLP", "Ltd": "Ltd",
                             "Gmbh": "GmbH", "Dba": "DBA"}[m[0]],
                  name.title())


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("snapshot", type=Path)
    args.add_argument("output", type=Path)
    options = args.parse_args()
    raw = options.snapshot.read_bytes()
    source = AssignmentTables()
    source.feed(raw.decode("utf-8"))
    if not source.version or len(source.rows) < 1000 or any(len(row) != 4 for row in source.rows):
        raise SystemExit("Unexpected FAA order markup; inspect the snapshot before importing.")
    candidates = defaultdict(set)
    held = set()
    invalid = 0
    code_rows = 0
    for name, _country, _telephony, code in source.rows:
        if not CODE.fullmatch(code):
            invalid += 1
            continue
        code_rows += 1
        name = unicodedata.normalize("NFC", name)
        if (code in NON_OPERATOR_CODES or not name or len(name) > 120 or not any(c.isalpha() for c in name)
                or OBSOLETE.search(name) or any(unicodedata.category(c).startswith("C") for c in name)):
            held.add(code)
            continue
        candidates[code].add(name)
    conflicts = sorted(code for code, names in candidates.items() if len(names) != 1)
    usable = {code: name_for_display(next(iter(names))) for code, names in sorted(candidates.items())
              if code not in held and len(names) == 1}
    if len(usable) < 1000:
        raise SystemExit("Too few usable designators; inspect the snapshot before importing.")
    options.output.write_text(json.dumps(usable, ensure_ascii=False, indent=0) + "\n", encoding="utf-8")
    print(json.dumps({"order": source.version, "sourceSha256": hashlib.sha256(raw).hexdigest(),
                      "candidateRows": len(source.rows), "noValidCodeRows": invalid,
                      "threeLetterRows": code_rows, "distinctCandidates": len(candidates.keys() | held),
                      "conflictingCodes": conflicts, "heldCodes": sorted(held), "usable": len(usable)}))


if __name__ == "__main__":
    main()
