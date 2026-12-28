# Airline designator reference

ART-005 uses the FAA Order JO 7340.2P, effective 9 July 2026, Chapter 3 Section 1 [company/designator encode table](https://www.faa.gov/air_traffic/publications/atpubs/cnt_html/chap3_section_1.html). The snapshot retrieved 28 December 2026 has SHA-256 `ac8c24ffbce4210d10532236cf8346582b81d41772511292ad03419eabfb540f`.

The extract contains two factual fields per code, the published three-letter assignment and entity name. It does not reproduce the publication's layout, prose, telephony or country fields, or redistribute any ICAO-supplied database, artwork or third-party material. The published FAA page carries publication metadata. The FAA's own federal works are generally public domain in the United States under [17 USC §105](https://www.law.cornell.edu/uscode/text/17/105). Reuse here is confined to independently extracted, normalized designation facts and names, which carry no separate creative license. That rationale does not depend on assuming a license to republish the FAA edition or an ICAO compilation.

The import read 6,343 rows. Of those, 6,243 had a distinct uppercase three-letter code, and 6,240 passed. It held FFP and FLC because their published office name exceeds the 120-character identity limit, and excluded ZZZ because the listing calls it “Aircraft in flight”, a generic identifier. The importer rejects explicitly withdrawn, malformed or ambiguous records, and collapses identical repeats. A conflicting assignment is omitted pending a source check. This is a broad published assignment table, including some public services and historical-looking entities. It is not a registry of currently operating airlines or evidence of what an observed aircraft is painted. No live assignment verification runs in the application.

Download the FAA page as UTF-8 HTML, then run the offline importer and review its counts and changed assignments.

```sh
python3 scripts/import-faa-designators.py faa-section-3-1.html server/data/airline-designators.json
```

The importer extracts normalized names, applies readable capitalization, sorts by code, and writes deterministic JSON. In future updates, review changed codes and hold ambiguous reassignments until the current entity can be sourced. A removed code should not be kept as an inferred historical alias without an explicit decision. Keep actual entity names separate from [small presentation and livery overrides](../../src/artwork/airline-brand-rules.json). The latter retain approved canonical artwork keys and labels, without changing the factual reference.

## Runtime evidence

The adsb.fi provider supplies the flight identifier, registration, description and type. It does not supply a trustworthy current operating company or paint assertion on the supported path. The public aircraft projection resolves at most the matching callsign code and, when explicitly supplied by a trusted producer, one current operator code. The client bundle does not include the full reference. The shared evidence projection passes the same fields to live scene presentation and to the server's all-aircraft demand collector. Unknown or mismatched assignment data cannot create a brand. Numeric, leading-zero and mixed alphanumeric flight suffixes use the supported compact call format. A matching registration, including spacing or hyphen formatting, is excluded.

HexDB still supplies optional aircraft information later. Its recognized owner/flag association can fill an otherwise missing label. It cannot override a credible designator label or select a livery. The server collector does not wait for HexDB, does not consult a browser's cache and does not treat owner data as current-operator evidence. If an optional registration is only discovered later and proves that a callsign was a registration, the display can suppress that inference on its next scene update. No historical demand is rewritten. The next eligible observations can supply a canonical branded group even if only neutral or generic art exists.

## Publisher naming

The existing request and response fields, database validation, lease, feedback and publication safeguards are unchanged. A canonical three-letter brand now uses its recognized assignment unless an approved alias overrides it. For a local source checkout, resolve a queue brand by running:

```sh
python3 scripts/art003-brand-name.py KLM
```

This uses the same reference and brand labels, with a clear error for unknown or noncanonical keys. It does not read credentials or contact the network. The name supports review of representative artwork, never certification of the airframe's paint or an instruction to invent a missing identity.
