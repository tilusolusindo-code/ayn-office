#!/usr/bin/env python3
"""Read-only audit for a locally obtained Satu Data Jakarta kelurahan CSV.

This script never downloads data, changes files, or connects to a database.
It preserves identifier strings and reports diagnostics only.
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
from collections import Counter
from pathlib import Path

REQUIRED = (
    "idkel",
    "idkemendgari",
    "nama_desa",
    "nama_kec",
    "nama_kab_kota",
    "nama_prov",
    "periode_data",
)


def norm(value: str | None) -> str:
    return (value or "").strip()


def duplicate_values(values: list[str]) -> dict[str, int]:
    counts = Counter(v for v in values if v)
    return {key: count for key, count in sorted(counts.items()) if count > 1}


def audit(path: Path, expected_rows: int) -> dict:
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        sample = handle.read(8192)
        handle.seek(0)
        try:
            dialect = csv.Sniffer().sniff(sample, delimiters=",;\t|")
        except csv.Error:
            dialect = csv.excel
        reader = csv.DictReader(handle, dialect=dialect)
        headers = reader.fieldnames or []
        missing_headers = [name for name in REQUIRED if name not in headers]
        if missing_headers:
            raise ValueError(f"Missing required columns: {', '.join(missing_headers)}")
        rows = list(reader)

    cleaned = [{key: norm(row.get(key)) for key in REQUIRED} for row in rows]
    blank_counts = {
        key: sum(1 for row in cleaned if not row[key])
        for key in REQUIRED
    }
    idkel_dupes = duplicate_values([row["idkel"] for row in cleaned])
    pum_dupes = duplicate_values([row["idkemendgari"] for row in cleaned])
    pair_dupes = duplicate_values([
        row["idkel"] + "|" + row["idkemendgari"]
        for row in cleaned
    ])
    hierarchy_dupes = duplicate_values([
        "|".join(row[key] for key in ("nama_kab_kota", "nama_kec", "nama_desa"))
        for row in cleaned
    ])
    provinces = sorted({row["nama_prov"] for row in cleaned if row["nama_prov"]})
    periods = sorted({row["periode_data"] for row in cleaned if row["periode_data"]})
    districts_by_city = {}
    for row in cleaned:
        city = row["nama_kab_kota"]
        district = row["nama_kec"]
        if city and district:
            districts_by_city.setdefault(city, set()).add(district)

    return {
        "file": path.name,
        "rows": len(cleaned),
        "expected_rows": expected_rows,
        "row_count_matches_expected": len(cleaned) == expected_rows,
        "columns_present": headers,
        "missing_value_counts": blank_counts,
        "duplicate_idkel": idkel_dupes,
        "duplicate_idkemendgari": pum_dupes,
        "duplicate_identifier_pairs": pair_dupes,
        "duplicate_name_hierarchy": hierarchy_dupes,
        "province_values": provinces,
        "period_values": periods,
        "district_count_by_city": {
            city: len(values) for city, values in sorted(districts_by_city.items())
        },
        "notes": [
            "Identifiers were read as strings; no numeric conversion or punctuation removal was applied.",
            "Duplicate name hierarchies are diagnostics, not proof of duplicate administrative entities.",
            "A clean report does not certify legal authority, currentness, code semantics, or geometry.",
            "Compare idkemendgari to KDEPUM only after both custodians confirm code release and semantics.",
        ],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv_file", type=Path, help="Local CSV file supplied by the data custodian")
    parser.add_argument("--expected-rows", type=int, default=267)
    parser.add_argument("--output", type=Path, help="Optional JSON report path")
    args = parser.parse_args()

    report = audit(args.csv_file, args.expected_rows)
    rendered = json.dumps(report, ensure_ascii=False, indent=2)
    if args.output:
        args.output.write_text(rendered + "\n", encoding="utf-8")
    print(rendered)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (OSError, ValueError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        raise SystemExit(2)
