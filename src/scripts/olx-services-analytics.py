#!/usr/bin/env python3
"""Aggregate OLX services JSON exports: counts by category, by location, and
category × location. Normalizes location strings (strip + case-insensitive
merge) and writes CSV files.

Also writes an expanded per-listing CSV (*-listings.csv) with columns:
category, location, url, title, price, description, phones, count — for outreach
with viber-automation/send-message.py.

Usage:
  python3 src/scripts/olx-services-analytics.py data/olx-services-....json
  python3 src/scripts/olx-services-analytics.py -i data/foo.json -o data/analytics
"""

from __future__ import annotations

import argparse
import csv
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any


def _norm_location(raw: str | None) -> str:
    s = (raw or "").strip()
    if not s:
        return ""
    return s.casefold()


def _load_items(path: Path) -> list[dict[str, Any]]:
    with path.open(encoding="utf-8") as f:
        data = json.load(f)
    if not isinstance(data, list):
        raise SystemExit("Expected a JSON array of listing objects")
    return data


def _representative(
    value_counts: Counter[str],
) -> str:
    if not value_counts:
        return ""
    return value_counts.most_common(1)[0][0]


def run(input_path: Path, out_dir: Path) -> None:
    items = _load_items(input_path)
    out_dir.mkdir(parents=True, exist_ok=True)
    prefix = input_path.stem

    # Original spellings per normalized location (for a single display label)
    loc_variants: dict[str, Counter[str]] = defaultdict(Counter)
    for it in items:
        raw = (it.get("location") or "").strip()
        key = _norm_location(raw)
        if key:
            loc_variants[key][raw] += 1

    by_location_key: Counter[str] = Counter()
    by_category: Counter[str] = Counter()
    by_cat_loc: dict[tuple[str, str], int] = defaultdict(int)

    for it in items:
        cat = (it.get("category") or "").strip() or "(unknown category)"
        raw_loc = (it.get("location") or "").strip()
        nk = _norm_location(raw_loc)
        if nk == "":
            loc_label = "(unknown location)"
        else:
            # Use most common original spelling for this normalized key
            c = loc_variants[nk]
            loc_label = _representative(c) if c else raw_loc

        by_category[cat] += 1
        by_location_key[nk] += 1
        by_cat_loc[(cat, loc_label)] += 1

    # Build location list with labels (unknown + sorted representatives)
    loc_rows: list[tuple[str, int, str]] = []
    for nk, cnt in by_location_key.most_common():
        if nk == "":
            loc_rows.append(("", cnt, "(unknown location)"))
        else:
            label = _representative(loc_variants[nk])
            loc_rows.append((nk, cnt, label))

    # --- CSV: by location ---
    p_loc = out_dir / f"{prefix}-by-location.csv"
    with p_loc.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["location", "count"])
        for _nk, cnt, label in loc_rows:
            w.writerow([label, cnt])

    # --- CSV: by category (full path) ---
    p_cat = out_dir / f"{prefix}-by-category.csv"
    with p_cat.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["category", "count"])
        for cat, cnt in by_category.most_common():
            w.writerow([cat, cnt])

    # --- CSV: category × location ---
    p_x = out_dir / f"{prefix}-category-location.csv"
    rows: list[tuple[str, str, int]] = []
    for (cat, loc), cnt in by_cat_loc.items():
        rows.append((cat, loc, cnt))
    rows.sort(key=lambda t: (-t[2], t[0], t[1]))

    with p_x.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["category", "location", "count"])
        for cat, loc, cnt in rows:
            w.writerow([cat, loc, cnt])

    # --- CSV: one row per listing (expanded), with (category,location) count
    p_list = out_dir / f"{prefix}-listings.csv"
    _write_listings_expanded(
        items,
        by_cat_loc,
        loc_variants,
        p_list,
    )

    print(f"Wrote {len(items)} listings →")
    print(f"  {p_loc}")
    print(f"  {p_cat}")
    print(f"  {p_x}")
    print(f"  {p_list}")


def _write_listings_expanded(
    items: list[dict[str, Any]],
    by_cat_loc: dict[tuple[str, str], int],
    loc_variants: dict[str, Counter[str]],
    out_path: Path,
) -> None:
    """Write category, location, url, title, price, description, phones, count per row.
    *count* is the number of listings in the same (category, location) bucket.
    *phones* is semicolon-joined; suitable for viber-automation batch outreach.
    """
    with out_path.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(
            [
                "category",
                "location",
                "url",
                "title",
                "price",
                "description",
                "phones",
                "count",
            ]
        )
        for it in items:
            cat = (it.get("category") or "").strip() or "(unknown category)"
            raw_loc = (it.get("location") or "").strip()
            nk = _norm_location(raw_loc)
            if nk == "":
                loc_label = "(unknown location)"
            else:
                c = loc_variants.get(nk)
                loc_label = _representative(c) if c else raw_loc
            bucket_cnt = by_cat_loc.get((cat, loc_label), 0)
            title = (it.get("title") or "").replace("\r\n", " ").replace("\n", " ").replace("\r", " ")
            price = it.get("price")
            if price is None:
                price = ""
            else:
                price = str(price)
            desc = (it.get("description") or "").replace("\r\n", "\n")
            url = (it.get("url") or "").strip()
            ph_raw = it.get("phones")
            if ph_raw is None:
                phones_str = ""
            elif isinstance(ph_raw, str):
                phones_str = ph_raw.strip()
            else:
                phones_str = ";".join(str(p).strip() for p in ph_raw if p)
            w.writerow(
                [cat, loc_label, url, title, price, desc, phones_str, bucket_cnt]
            )


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__.split("Usage:")[0].strip())
    p.add_argument(
        "input",
        nargs="?",
        type=Path,
        help="Path to services JSON (array of listings)",
    )
    p.add_argument(
        "-i",
        "--input",
        dest="input_file",
        type=Path,
        metavar="FILE",
        help="Same as positional INPUT (either one is required)",
    )
    p.add_argument(
        "-o",
        "--out-dir",
        type=Path,
        default=Path("data/analytics"),
        help="Output directory for CSV files (default: data/analytics)",
    )
    args = p.parse_args()
    path = args.input or args.input_file
    if path is None:
        p.error("Provide INPUT as a positional path or use -i/--input FILE")
    if not path.is_file():
        print(f"File not found: {path}", file=sys.stderr)
        return 1
    run(path, args.out_dir)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
