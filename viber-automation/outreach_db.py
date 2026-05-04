"""SQLite storage for OLX JSONL listings and Viber outreach campaign history (SQLAlchemy ORM).

Schema:
  * listings — one row per listing id (from scraper JSONL or JSON array ``.json``)
  * outreach_campaigns — one row per script run (filters, timing, aggregate counts)
  * outreach_sends — one row per message attempt (listing, phone, time, success)

Useful ad-hoc queries (e.g. sqlite3 outreach.db):
  SELECT listing_id, phone, COUNT(*) AS runs FROM outreach_sends GROUP BY 1,2;
  SELECT * FROM outreach_campaigns ORDER BY id DESC LIMIT 5;
  SELECT s.*, c.name FROM outreach_sends s JOIN outreach_campaigns c ON c.id=s.campaign_id
    WHERE s.success=0;
"""
from __future__ import annotations

import hashlib
import json
import time
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional

from sqlalchemy import (
    Boolean,
    ForeignKey,
    Integer,
    String,
    Text,
    create_engine,
    event,
    func,
    select,
)
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.engine import Engine
from sqlalchemy.orm import (
    DeclarativeBase,
    Mapped,
    Session,
    mapped_column,
    relationship,
    sessionmaker,
)


class Base(DeclarativeBase):
    pass


class Listing(Base):
    __tablename__ = "listings"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    url: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    title: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    price: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    location: Mapped[Optional[str]] = mapped_column(Text, nullable=True, index=True)
    category: Mapped[Optional[str]] = mapped_column(Text, nullable=True, index=True)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    phones_json: Mapped[str] = mapped_column(Text, default="[]")
    scraped_at: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    source_jsonl: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    imported_at: Mapped[str] = mapped_column(Text, nullable=False)

    sends: Mapped[List["OutreachSend"]] = relationship("OutreachSend", back_populates="listing")


class OutreachCampaign(Base):
    __tablename__ = "outreach_campaigns"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    source_jsonl: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    location_filter: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    category_filter: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    message_excerpt: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    message_hash: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    started_at: Mapped[str] = mapped_column(Text, nullable=False)
    finished_at: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    target_count: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    success_count: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    fail_count: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)

    sends: Mapped[List["OutreachSend"]] = relationship("OutreachSend", back_populates="campaign")


class OutreachSend(Base):
    __tablename__ = "outreach_sends"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    campaign_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("outreach_campaigns.id"), nullable=False, index=True
    )
    listing_id: Mapped[str] = mapped_column(
        String, ForeignKey("listings.id"), nullable=False, index=True
    )
    phone: Mapped[str] = mapped_column(Text, nullable=False, index=True)
    attempted_at: Mapped[str] = mapped_column(Text, nullable=False)
    success: Mapped[bool] = mapped_column(Boolean, nullable=False)

    campaign: Mapped["OutreachCampaign"] = relationship("OutreachCampaign", back_populates="sends")
    listing: Mapped["Listing"] = relationship("Listing", back_populates="sends")


# Seconds to wait on SQLITE_BUSY before failing (e.g. another app has the DB open).
_DEFAULT_SQLITE_TIMEOUT_S = 60.0

# Commit import every N rows so we don't hold a single write lock for a huge transaction.
_IMPORT_COMMIT_BATCH = 200


def _sqlite_on_connect(
    dbapi_connection: Any, _connection_record: Any
) -> None:
    cur = dbapi_connection.cursor()
    cur.execute("PRAGMA foreign_keys = ON")
    # Readers + writer contend less than default DELETE journal; helps "database is locked".
    cur.execute("PRAGMA journal_mode = WAL")
    cur.close()


def _make_engine(db_path: Path) -> Engine:
    url = f"sqlite:///{db_path.resolve()}"
    eng = create_engine(
        url,
        connect_args={
            "check_same_thread": False,
            "timeout": _DEFAULT_SQLITE_TIMEOUT_S,
        },
        pool_pre_ping=True,
    )
    event.listen(eng, "connect", _sqlite_on_connect)
    return eng


def connect(db_path: Path) -> Session:
    """Return a new SQLAlchemy :class:`Session` (call :func:`init_schema` once per DB)."""
    db_path.parent.mkdir(parents=True, exist_ok=True)
    eng = _make_engine(db_path)
    return sessionmaker(eng, expire_on_commit=False, autoflush=False)()


def init_schema(session: Session) -> None:
    """Create tables and indexes if they do not exist."""
    Base.metadata.create_all(session.get_bind())
    session.commit()


def _iter_listing_dicts_from_file(path: Path) -> Iterator[Dict[str, Any]]:
    """Yield listing dicts from a ``.json`` array export, wrapped object, or JSONL."""
    text = path.read_text(encoding="utf-8", errors="replace")
    stripped = text.lstrip()
    # Full-file JSON: array of listings or { "listings": [...] } (scraper --format json)
    if stripped[:1] in "[{":
        try:
            data = json.loads(text)
        except json.JSONDecodeError:
            data = None
        else:
            if isinstance(data, list):
                for obj in data:
                    if isinstance(obj, dict) and str(obj.get("id") or "").strip():
                        yield obj
                return
            if isinstance(data, dict):
                for key in ("listings", "data", "items", "results"):
                    v = data.get(key)
                    if isinstance(v, list):
                        for obj in v:
                            if isinstance(obj, dict) and str(obj.get("id") or "").strip():
                                yield obj
                        return
    # JSONL: one JSON object per line
    for line in text.splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            obj = json.loads(line)
        except json.JSONDecodeError:
            continue
        if not isinstance(obj, dict) or not str(obj.get("id") or "").strip():
            continue
        yield obj


def _row_from_jsonl_obj(obj: Dict[str, Any], source_label: str) -> Dict[str, Any]:
    phones = obj.get("phones") or []
    if not isinstance(phones, list):
        phones = []
    return {
        "id": str(obj.get("id") or ""),
        "url": obj.get("url"),
        "title": obj.get("title"),
        "price": obj.get("price"),
        "location": obj.get("location"),
        "category": obj.get("category"),
        "description": obj.get("description"),
        "phones_json": json.dumps(phones, ensure_ascii=False),
        "scraped_at": obj.get("scrapedAt"),
        "source_jsonl": source_label,
        "imported_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }


def import_jsonl(
    session: Session, jsonl_path: Path, source_label: Optional[str] = None
) -> int:
    """Upsert listings from a scraper ``.jsonl`` or a ``.json`` array export. Returns count."""
    label = source_label or str(jsonl_path.resolve())
    n = 0
    table = Listing.__table__
    ex = table.c
    for obj in _iter_listing_dicts_from_file(jsonl_path):
        row = _row_from_jsonl_obj(obj, label)
        stmt = sqlite_insert(table).values(**row)
        stmt = stmt.on_conflict_do_update(
            index_elements=[ex.id],
            set_={
                "url": stmt.excluded.url,
                "title": stmt.excluded.title,
                "price": stmt.excluded.price,
                "location": stmt.excluded.location,
                "category": stmt.excluded.category,
                "description": stmt.excluded.description,
                "phones_json": stmt.excluded.phones_json,
                "scraped_at": stmt.excluded.scraped_at,
                "source_jsonl": stmt.excluded.source_jsonl,
                "imported_at": stmt.excluded.imported_at,
            },
        )
        session.execute(stmt)
        n += 1
        if n % _IMPORT_COMMIT_BATCH == 0:
            session.commit()
    session.commit()
    return n


def _match_substring(hay: Optional[str], needle: str) -> bool:
    if not needle or not needle.strip():
        return True
    a = (hay or "").casefold()
    b = needle.strip().casefold()
    return b in a


def _filter_listing(listing: Listing, location: str, category: str) -> bool:
    if not _match_substring(listing.location, location):
        return False
    if not _match_substring(listing.category, category):
        return False
    return True


def iter_listings_from_db(
    session: Session, location: str, category: str
) -> Iterator[Dict[str, Any]]:
    for listing in session.scalars(select(Listing)).all():
        if not _filter_listing(listing, location, category):
            continue
        d: Dict[str, Any] = {
            "id": listing.id,
            "url": listing.url,
            "title": listing.title,
            "price": listing.price,
            "location": listing.location,
            "category": listing.category,
            "description": listing.description,
            "phones_json": listing.phones_json,
            "scraped_at": listing.scraped_at,
            "source_jsonl": listing.source_jsonl,
            "imported_at": listing.imported_at,
        }
        try:
            d["phones"] = json.loads(listing.phones_json or "[]")
        except json.JSONDecodeError:
            d["phones"] = []
        yield d


def start_campaign(
    session: Session,
    *,
    name: str,
    source_jsonl: str,
    location_filter: str,
    category_filter: str,
    message_text: str,
) -> int:
    h = hashlib.sha1(message_text.encode("utf-8")).hexdigest()[:16]
    excerpt = (message_text[:120] + "…") if len(message_text) > 120 else message_text
    camp = OutreachCampaign(
        name=name,
        source_jsonl=source_jsonl or None,
        location_filter=location_filter or None,
        category_filter=category_filter or None,
        message_excerpt=excerpt,
        message_hash=h,
        started_at=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        target_count=0,
        success_count=0,
        fail_count=0,
    )
    session.add(camp)
    session.flush()
    session.commit()
    return int(camp.id)


def record_send(
    session: Session,
    campaign_id: int,
    listing_id: str,
    phone: str,
    success: bool,
) -> None:
    send = OutreachSend(
        campaign_id=campaign_id,
        listing_id=listing_id,
        phone=phone,
        attempted_at=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        success=success,
    )
    session.add(send)
    session.commit()


def finish_campaign(
    session: Session,
    campaign_id: int,
    *,
    target_count: int,
    success_count: int,
    fail_count: int,
) -> None:
    camp = session.get(OutreachCampaign, campaign_id)
    if camp is None:
        return
    camp.finished_at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    camp.target_count = target_count
    camp.success_count = success_count
    camp.fail_count = fail_count
    session.commit()


def get_send_count_for_listing(session: Session, listing_id: str) -> int:
    n = session.scalar(
        select(func.count())
        .select_from(OutreachSend)
        .where(OutreachSend.listing_id == listing_id)
    )
    return int(n or 0)


def listing_ids_with_any_send(session: Session) -> set[str]:
    """All ``listing_id`` values that already have at least one row in ``outreach_sends``."""
    rows = session.scalars(select(OutreachSend.listing_id).distinct()).all()
    return {str(x) for x in rows if x is not None}
