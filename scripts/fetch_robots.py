#!/usr/bin/env python3
"""Build and verify the robot catalogue (``data/robots.json``).

Input is ``data/robots.sources.json``: a curated list of platforms where every
numeric or text spec is either

* ``published``: a value, its unit as printed, the source URL and the exact
  quote from that page that states it;
* ``derived``: a value computed from published facts, with the reasoning in
  ``notes`` (e.g. a bitrate implied by a named radio standard); or
* ``unavailable``: no source states it, with the reason in ``notes``.

Nothing is invented. The script fetches every source (caching the raw bytes in
``data/raw/`` under their content hash), extracts the text, and checks that each
``published`` quote really appears on its page. Units are normalised (cm -> mm,
kg -> g, km/h -> m/s, Mbit/s -> kbit/s, h -> min). Output is validated against
the API schema and written atomically. Any failure exits non-zero.

    python scripts/fetch_robots.py            # fetch (or reuse cache), verify, write data/robots.json
    python scripts/fetch_robots.py --check    # no network: validate robots.json and re-verify quotes from the cache
    python scripts/fetch_robots.py --refetch  # ignore the cache
    python scripts/fetch_robots.py --text URL # print the extracted text of one (cached) source, for curation
"""

from __future__ import annotations

import argparse
import hashlib
import html
import io
import json
import os
import re
import ssl
import sys
import tempfile
import time
import urllib.request
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "python"))

from api.catalogue import CatalogueFile  # noqa: E402

SOURCES = ROOT / "data" / "robots.sources.json"
OUT = ROOT / "data" / "robots.json"
RAW = ROOT / "data" / "raw"
INDEX = RAW / "index.json"
SCHEMA_OUT = ROOT / "data" / "robots.schema.json"
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"

# canonical unit per field, and conversions from printed units
CANON = {
    "diameter_mm": "mm",
    "mass_g": "g",
    "max_speed_m_s": "m/s",
    "battery_min": "min",
    "nominal_bitrate_kbps": "kbit/s",
    "range_m": "m",
    "year": "year",
}
CONVERT: dict[tuple[str, str], float] = {
    ("mm", "mm"): 1, ("cm", "mm"): 10, ("m", "mm"): 1000,
    ("g", "g"): 1, ("kg", "g"): 1000,
    ("m/s", "m/s"): 1, ("cm/s", "m/s"): 0.01, ("mm/s", "m/s"): 0.001, ("km/h", "m/s"): 1 / 3.6,
    ("min", "min"): 1, ("h", "min"): 60, ("s", "min"): 1 / 60,
    ("kbit/s", "kbit/s"): 1, ("bit/s", "kbit/s"): 0.001, ("Mbit/s", "kbit/s"): 1000,
    ("m", "m"): 1, ("cm", "m"): 0.01, ("mm", "m"): 0.001, ("km", "m"): 1000,
    ("year", "year"): 1,
}  # fmt: skip
NUMERIC_FIELDS = ("year", "diameter_mm", "mass_g", "max_speed_m_s", "battery_min")
TEXT_FIELDS = ("maker", "onboard_compute")


class Fail(Exception):
    pass


# ----------------------------------------------------------------- fetching and text


def load_index() -> dict[str, dict[str, str]]:
    if INDEX.exists():
        data: dict[str, dict[str, str]] = json.loads(INDEX.read_text())
        return data
    return {}


def save_index(idx: dict[str, dict[str, str]]) -> None:
    RAW.mkdir(parents=True, exist_ok=True)
    atomic_write(INDEX, json.dumps(idx, indent=2, sort_keys=True) + "\n")


def fetch(url: str, idx: dict[str, dict[str, str]], refetch: bool, offline: bool) -> bytes:
    entry = idx.get(url)
    if entry and not refetch:
        path = RAW / entry["file"]
        if path.exists():
            data = path.read_bytes()
            if hashlib.sha256(data).hexdigest() != entry["sha256"]:
                raise Fail(f"cache for {url} does not match its recorded hash; delete {path} and refetch")
            return data
    if offline:
        raise Fail(f"{url} is not in the cache (data/raw/) and --check runs without network")
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html,application/pdf,*/*"})
    last: Exception | None = None
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=30, context=_ssl_context()) as resp:
                data = resp.read()
                ctype = resp.headers.get("content-type", "")
            break
        except Exception as exc:  # network errors: retry, then fail loudly
            last = exc
            time.sleep(1.5 * (attempt + 1))
    else:
        raise Fail(f"could not fetch {url}: {last}")
    digest = hashlib.sha256(data).hexdigest()
    ext = ".pdf" if (data[:4] == b"%PDF" or "pdf" in ctype) else ".html"
    name = digest[:16] + ext
    RAW.mkdir(parents=True, exist_ok=True)
    (RAW / name).write_bytes(data)
    idx[url] = {"file": name, "sha256": digest, "retrieved_at": now_iso()}
    print(f"  fetched {url} ({len(data)} bytes)")
    return data


def _ssl_context() -> ssl.SSLContext:
    """Verify TLS against certifi's CA bundle (python.org builds on macOS ship without one)."""
    try:
        import certifi

        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        return ssl.create_default_context()


def extract_text(data: bytes) -> str:
    if data[:4] == b"%PDF":
        from pypdf import PdfReader

        reader = PdfReader(io.BytesIO(data))
        text = "\n".join((p.extract_text() or "") for p in reader.pages)
    else:
        s = data.decode("utf-8", errors="replace")
        s = re.sub(r"(?is)<(script|style|noscript)[^>]*>.*?</\1>", " ", s)
        s = re.sub(r"(?s)<[^>]+>", " ", s)
        text = html.unescape(s)
    return text


def norm(s: str) -> str:
    s = s.replace(" ", " ").replace(" ", " ").replace(" ", " ")
    s = re.sub(r"[‐-―−]", "-", s)
    s = re.sub(r"[‘’]", "'", s)
    s = re.sub(r"[“”]", '"', s)
    s = s.replace("×", "x")
    s = re.sub(r"-\s*\n\s*", "-", s)
    return re.sub(r"\s+", " ", s).strip().lower()


def now_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def atomic_write(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=path.name, suffix=".tmp")
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        fh.write(content)
    os.chmod(tmp, 0o644)
    os.replace(tmp, path)


# ----------------------------------------------------------------- building


def build_numeric(field: str, spec: dict[str, Any], texts: dict[str, str], where: str) -> dict[str, Any]:
    status = spec.get("status")
    canon = CANON[field]
    if status == "unavailable":
        if not spec.get("notes"):
            raise Fail(f"{where}: unavailable without a reason in notes")
        return {"value": None, "unit": canon, "status": "unavailable", "notes": spec["notes"]}
    unit = spec.get("unit", canon)
    factor = CONVERT.get((unit, canon))
    if factor is None:
        raise Fail(f"{where}: cannot convert unit {unit!r} to {canon!r}")
    value = round(float(spec["value"]) * factor, 6)
    notes = spec.get("notes")
    if unit != canon:
        conv = f"Converted from {spec['value']:g} {unit}."
        notes = f"{notes} {conv}" if notes else conv
    out: dict[str, Any] = {"value": value, "unit": canon, "status": status, "source_url": spec.get("source"), "notes": notes}
    if status == "published":
        verify_quote(spec, texts, where)
        out["quote"] = spec["quote"]
    elif status == "derived":
        if not spec.get("notes"):
            raise Fail(f"{where}: derived value needs the reasoning in notes")
        if spec.get("quote"):
            verify_quote(spec, texts, where)
            out["quote"] = spec["quote"]
    else:
        raise Fail(f"{where}: status must be published, derived or unavailable")
    return out


def build_text(spec: dict[str, Any], texts: dict[str, str], where: str) -> dict[str, Any]:
    status = spec.get("status")
    if status == "unavailable":
        if not spec.get("notes"):
            raise Fail(f"{where}: unavailable without a reason in notes")
        return {"value": None, "status": "unavailable", "notes": spec["notes"]}
    if status == "published":
        verify_quote(spec, texts, where)
    return {
        "value": spec["value"],
        "status": status,
        "source_url": spec.get("source"),
        "quote": spec.get("quote"),
        "notes": spec.get("notes"),
    }


def verify_quote(spec: dict[str, Any], texts: dict[str, str], where: str) -> None:
    url, quote = spec.get("source"), spec.get("quote")
    if not url or not quote:
        raise Fail(f"{where}: published values need both source and quote")
    text = texts.get(url)
    if text is None:
        raise Fail(f"{where}: source {url} was not fetched")
    if norm(quote) not in text:
        raise Fail(f"{where}: quote {quote!r} not found on {url}")


def build(sources: dict[str, Any], texts: dict[str, str], idx: dict[str, dict[str, str]]) -> dict[str, Any]:
    robots = []
    for r in sources["robots"]:
        rid = r["id"]
        row: dict[str, Any] = {
            "id": rid,
            "name": r["name"],
            "class": r["class"],
            "sensors": r["sensors"],
            "source_url": r["source_url"],
            "identity_notes": r.get("identity_notes"),
        }
        for f in TEXT_FIELDS:
            row[f] = build_text(r[f], texts, f"{rid}.{f}")
        for f in NUMERIC_FIELDS:
            row[f] = build_numeric(f, r[f], texts, f"{rid}.{f}")
        radios = []
        for radio in r["radios"]:
            radios.append(
                {
                    "name": radio["name"],
                    "medium": radio["medium"],
                    "protocol": radio["protocol"],
                    "primary": radio["primary"],
                    "nominal_bitrate_kbps": build_numeric(
                        "nominal_bitrate_kbps", radio["nominal_bitrate_kbps"], texts, f"{rid}.{radio['name']}.bitrate"
                    ),
                    "range_m": build_numeric("range_m", radio["range_m"], texts, f"{rid}.{radio['name']}.range"),
                }
            )
        if radios and sum(1 for x in radios if x["primary"]) != 1:
            raise Fail(f"{rid}: exactly one radio must be primary")
        row["radios"] = radios
        used = {s for s in _urls(r) if s in idx}
        row["retrieved_at"] = max((idx[u]["retrieved_at"] for u in used), default=now_iso())
        robots.append(row)
    return {"schema_version": 1, "generated_at": now_iso(), "robots": robots}


def _urls(r: dict[str, Any]) -> list[str]:
    urls = [r["source_url"]]
    for f in (*TEXT_FIELDS, *NUMERIC_FIELDS):
        if r[f].get("source"):
            urls.append(r[f]["source"])
    for radio in r["radios"]:
        for f in ("nominal_bitrate_kbps", "range_m"):
            if radio[f].get("source"):
                urls.append(radio[f]["source"])
    return urls


def report_gaps(doc: dict[str, Any]) -> None:
    cat = CatalogueFile.model_validate(doc)
    from api.catalogue import Catalogue

    gaps = Catalogue(cat.robots, cat.generated_at).gaps()
    derived = [
        f"{r.id}.{name}"
        for r in cat.robots
        for name in (*NUMERIC_FIELDS, *TEXT_FIELDS)
        if getattr(r, name).status == "derived"
    ] + [
        f"{r.id}.{radio.name}.{name}"
        for r in cat.robots
        for radio in r.radios
        for name in ("nominal_bitrate_kbps", "range_m")
        if getattr(radio, name).status == "derived"
    ]
    print(f"{len(cat.robots)} robots; {sum(len(v) for v in gaps.values())} unavailable fields; {len(derived)} derived fields")
    for rid, fields in gaps.items():
        print(f"  gaps    {rid}: {', '.join(fields)}")
    for d in derived:
        print(f"  derived {d}")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--check", action="store_true", help="offline: validate robots.json and re-verify quotes from cache")
    ap.add_argument("--refetch", action="store_true", help="ignore the cache and fetch every source again")
    ap.add_argument("--text", metavar="URL", help="print the extracted, normalised text of one source")
    ap.add_argument("--fetch", metavar="URL", nargs="+", help="fetch URLs into the cache and print their size")
    args = ap.parse_args()
    idx = load_index()
    try:
        if args.fetch:
            for u in args.fetch:
                try:
                    data = fetch(u, idx, args.refetch, offline=False)
                    print(f"{len(norm(extract_text(data))):>8} chars  {u}")
                except Fail as exc:
                    print(f"  FAILED   {exc}")
            save_index(idx)
            return 0
        if args.text:
            data = fetch(args.text, idx, False, offline=False)
            save_index(idx)
            print(norm(extract_text(data)))
            return 0
        sources = json.loads(SOURCES.read_text())
        urls = sorted({u for r in sources["robots"] for u in _urls(r)})
        texts = {u: norm(extract_text(fetch(u, idx, args.refetch, offline=args.check))) for u in urls}
        doc = build(sources, texts, idx)
        CatalogueFile.model_validate(doc)  # schema validation (fails loudly)
        if args.check:
            if not OUT.exists():
                raise Fail("data/robots.json does not exist; run without --check to build it")
            committed = json.loads(OUT.read_text())
            CatalogueFile.model_validate(committed)
            a = {r["id"]: {k: v for k, v in r.items() if k != "retrieved_at"} for r in doc["robots"]}
            b = {r["id"]: {k: v for k, v in r.items() if k != "retrieved_at"} for r in committed["robots"]}
            if a != b:
                diff = sorted(k for k in a.keys() | b.keys() if a.get(k) != b.get(k))
                raise Fail(f"data/robots.json is stale against robots.sources.json for: {', '.join(diff)}")
            print("robots.json is valid and every published quote is present in its cached source")
            report_gaps(committed)
            return 0
        save_index(idx)
        atomic_write(OUT, json.dumps(doc, indent=2, ensure_ascii=False) + "\n")
        atomic_write(SCHEMA_OUT, json.dumps(CatalogueFile.model_json_schema(by_alias=True), indent=2) + "\n")
        print(f"wrote {OUT.relative_to(ROOT)}")
        report_gaps(doc)
        return 0
    except Fail as exc:
        print(f"fetch_robots: FAILED: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
