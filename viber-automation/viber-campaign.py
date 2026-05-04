#!/usr/bin/env python3
"""Outreach campaign: load OLX scraper JSONL into SQLite, filter by location/category,
send Viber messages via Appium (same flow as send-message.py), log every attempt.

If ``outreach_sends`` already contains any row for a ``listing_id``, that listing is
skipped (all its phone jobs) so repeat runs do not message the same listing again.

JSONL shape (per line): id, url, title, price, location, category, description,
phones (array), scrapedAt

Usage:
  python test-viber.py --jsonl ../data/olx-services-2159-....jsonl \\
      --location Sarajevo --category IPTV -f outreach.txt

  # Only import data into the DB, no sending
  python test-viber.py --jsonl data.jsonl --import-only

  # Dry-run: show targets, no Appium
  python test-viber.py --jsonl data.jsonl -l Tuzla -c Građevinarstvo -f outreach.txt --dry-run

  # Re-use DB without re-reading JSONL
  python test-viber.py --skip-import --location Banja Luka -f outreach.txt

Environment: Appium on 127.0.0.1:4723, Android device, Viber installed (see send-message.py).
"""
from __future__ import annotations

import argparse
import importlib.util
import re
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Set, Tuple

# Load send-message.py (hyphen in filename — not a valid module name)
_SEND_MSG_PATH = Path(__file__).resolve().parent / "send-message.py"
_spec = importlib.util.spec_from_file_location("viber_send_message", _SEND_MSG_PATH)
if _spec is None or _spec.loader is None:
    raise RuntimeError(f"Cannot load {_SEND_MSG_PATH}")
sm = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(sm)

import outreach_db as db  # noqa: E402  pylint: disable=wrong-import-position


def _load_message(path: Path) -> str:
    return path.read_text(encoding="utf-8", errors="replace").strip()


def _build_jobs(
    rows: List[Dict[str, Any]],
    phone_split: str,
    no_dedupe: bool,
) -> List[Tuple[str, str, str]]:
    """Return (dial, label, listing_id) for each send."""
    jobs: List[Tuple[str, str, str]] = []
    seen: Set[str] = set()
    for row in rows:
        lid = str(row.get("id") or "")
        title = (row.get("title") or "")[:50]
        loc = row.get("location") or ""
        label = f"{title} | {loc}"
        raw_phones = row.get("phones") or []
        if not isinstance(raw_phones, list):
            raw_phones = []
        parts: List[str] = []
        for raw in raw_phones:
            s = (raw or "").strip()
            if not s:
                continue
            if phone_split == "comma":
                for p in re.split(r",\s*", s):
                    t = p.strip()
                    if t:
                        parts.append(t)
            else:
                for p in re.split(r"[\n;,|]+", s):
                    t = p.strip()
                    if t:
                        parts.append(t)
        for raw in parts:
            dial = sm.normalize_phone_for_viber(raw)
            if not dial:
                continue
            dig = re.sub(r"\D", "", dial)
            if not no_dedupe and dig in seen:
                print(f"  [skip] duplicate {dial!r}")
                continue
            if not no_dedupe:
                seen.add(dig)
            jobs.append((dial, label, lid))
    return jobs


def main() -> int:
    root = Path(__file__).resolve().parent
    default_db = root / "data" / "outreach.db"

    p = argparse.ArgumentParser(
        description="SQLite-backed Viber outreach from OLX JSONL (location/category filters)."
    )
    p.add_argument(
        "--jsonl",
        "--json",
        type=Path,
        dest="jsonl",
        metavar="FILE",
        help="Scraper output: .jsonl (one object per line) or .json (array of listings)",
    )
    p.add_argument(
        "--db",
        type=Path,
        default=default_db,
        help=f"SQLite path (default: {default_db})",
    )
    p.add_argument(
        "-l",
        "--location",
        default="",
        help="Filter: case-insensitive substring on listing location (empty = all)",
    )
    p.add_argument(
        "-c",
        "--category",
        default="",
        help="Filter: case-insensitive substring on listing category (empty = all)",
    )
    p.add_argument(
        "-f",
        "--message-file",
        type=Path,
        help="File with message body (e.g. outreach.txt)",
    )
    p.add_argument(
        "-m",
        "--message",
        dest="message_text",
        help="Message body (alternative to -f)",
    )
    p.add_argument(
        "--import-only",
        action="store_true",
        help="Import JSONL into DB and exit (no Viber / no campaign row)",
    )
    p.add_argument(
        "--skip-import",
        action="store_true",
        help="Do not read JSONL; use listings already in --db",
    )
    p.add_argument(
        "--dry-run",
        action="store_true",
        help="List targets only; no Appium",
    )
    p.add_argument(
        "--phone-split",
        choices=("auto", "comma"),
        default="auto",
        help="How to split numbers in a single phones[] string (default: auto)",
    )
    p.add_argument(
        "--no-dedupe",
        action="store_true",
        help="Allow the same number twice in one run",
    )
    p.add_argument(
        "--limit",
        type=int,
        default=0,
        metavar="N",
        help="Max successful sends (0 = no cap)",
    )
    p.add_argument(
        "--delay",
        type=float,
        default=2.5,
        help="Seconds between batch sends (default: 2.5)",
    )
    p.add_argument(
        "--server",
        default=sm.APPIUM_SERVER,
        help=f"Appium URL (default: {sm.APPIUM_SERVER})",
    )
    p.add_argument(
        "--campaign-name",
        default="",
        help="Label stored in outreach_campaigns.name (default: auto timestamp)",
    )
    args = p.parse_args()

    if not args.skip_import and not args.jsonl:
        p.error("Provide --jsonl / --json or use --skip-import with existing --db data.")
    if args.skip_import and args.import_only:
        p.error("--skip-import and --import-only are incompatible.")

    if not args.import_only:
        msg: str | None = None
        if args.message_file:
            if not args.message_file.is_file():
                print(f"Message file not found: {args.message_file}", file=sys.stderr)
                return 1
            msg = _load_message(args.message_file)
        elif args.message_text:
            msg = args.message_text.strip()
        if not msg:
            p.error("Set -f/--message-file or -m/--message (not needed with --import-only).")
        # assign for mypy
        message_text: str = msg
    else:
        message_text = ""

    conn = db.connect(args.db)
    db.init_schema(conn)
    source_label = ""
    n_imported = 0
    if not args.skip_import:
        assert args.jsonl is not None
        if not args.jsonl.is_file():
            print(f"Data file not found: {args.jsonl}", file=sys.stderr)
            return 1
        source_label = str(args.jsonl.resolve())
        n_imported = db.import_jsonl(conn, args.jsonl, source_label=source_label)
        print(f"Imported/updated {n_imported} listing row(s) from {args.jsonl}")

    if args.import_only:
        conn.close()
        return 0

    rows = list(
        db.iter_listings_from_db(
            conn, location=args.location, category=args.category
        )
    )
    if not rows:
        print(
            f"No listings after filters location={args.location!r} category={args.category!r}",
            file=sys.stderr,
        )
        conn.close()
        return 1

    jobs = _build_jobs(rows, args.phone_split, args.no_dedupe)
    if not jobs:
        print("No phone numbers in filtered listings.", file=sys.stderr)
        conn.close()
        return 1

    # Skip any listing_id that already appears in outreach_sends (previous runs or earlier in this run).
    blocked_listings: Set[str] = db.listing_ids_with_any_send(conn)
    n_would_send = sum(
        1 for _d, _lab, lid in jobs if lid not in blocked_listings
    )
    n_skip_prior = len(jobs) - n_would_send

    cname = args.campaign_name or f"outreach-{time.strftime('%Y-%m-%dT%H-%M-%S')}"
    if args.dry_run:
        print(
            f"[dry-run] name would be {cname!r} — "
            f"filters location={args.location!r} category={args.category!r} — "
            f"{n_would_send} to send, {n_skip_prior} skipped (listing already in outreach_sends), "
            f"{len(jobs)} job row(s) total"
        )
        shown = 0
        for dial, label, lid in jobs:
            if shown >= 200:
                break
            if lid in blocked_listings:
                print(
                    f"  [skip] listing {lid!r} already in outreach_sends  {dial!r}  {label!r}"
                )
            else:
                prev = db.get_send_count_for_listing(conn, lid)
                print(f"  {dial!r}  listing={lid!r}  previous_sends={prev}  {label!r}")
            shown += 1
        if len(jobs) > 200:
            print(f"  ... and {len(jobs) - 200} more")
        conn.close()
        return 0

    if n_would_send == 0:
        print(
            "Nothing to send: every job is for a listing_id that already has a row in outreach_sends.",
            file=sys.stderr,
        )
        conn.close()
        return 0

    camp_id = db.start_campaign(
        conn,
        name=cname,
        source_jsonl=source_label or (args.jsonl and str(args.jsonl.resolve())) or "",
        location_filter=args.location,
        category_filter=args.category,
        message_text=message_text,
    )

    print(
        f">> Appium + SQLite campaign {camp_id} ({cname}): "
        f"{n_would_send} Viber send(s) ({n_skip_prior} job row(s) skipped — listing already contacted)"
    )
    driver = sm.webdriver.Remote(args.server, options=sm.build_options())
    success_n = 0
    fail_n = 0
    n_viber_attempts = 0
    skipped_run = 0
    try:
        for i, (dial, label, lid) in enumerate(jobs):
            if args.limit and success_n >= args.limit:
                print(">> --limit reached; stopping.")
                break
            if lid in blocked_listings:
                skipped_run += 1
                print(
                    f"\n>> [{i + 1}/{len(jobs)}] skip listing {lid} (already in outreach_sends) — {dial!r}"
                )
                continue
            n_viber_attempts += 1
            print(f"\n>> [{i + 1}/{len(jobs)}] {label}  (listing {lid})")
            sm.prepare_viber_for_outreach(driver)
            ok = sm.run_send_message_flow(driver, dial, message_text)
            if ok:
                success_n += 1
            else:
                fail_n += 1
            db.record_send(conn, camp_id, lid, dial, success=ok)
            blocked_listings.add(lid)
            sm.adb_keyevent_home(driver)
            if i < len(jobs) - 1 and args.delay > 0:
                time.sleep(args.delay)
    finally:
        try:
            sm.adb_keyevent_home(driver)
        except Exception:  # noqa: BLE001
            pass
        sm._terminate_viber_session(driver)  # noqa: SLF001

    db.finish_campaign(
        conn,
        camp_id,
        target_count=n_viber_attempts,
        success_count=success_n,
        fail_count=fail_n,
    )
    print(
        f"\n>> campaign {camp_id} finished. viber_attempts={n_viber_attempts} "
        f"(skipped {skipped_run} prior-listing job row(s)) "
        f"success={success_n} fail={fail_n}"
    )
    conn.close()
    return 0 if fail_n == 0 or success_n > 0 else 1


if __name__ == "__main__":
    sys.exit(main())