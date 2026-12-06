r"""
migrate_to_supabase.py
Migrates local SQLite data (E:\GLASS-UI\billapp.db) to Supabase PostgreSQL via REST API.
Usage: python server/migrate_to_supabase.py
"""
import json
import os
import sqlite3
import urllib.request
import urllib.error
from datetime import datetime, timezone

SUPABASE_URL = "https://cdlyljyhcxhpuqbsaxan.supabase.co"
SUPABASE_KEY = "sb_publishable_AeYMSkKgL09Rd0bZF4eTmw_2arKL1Ls"

DB_PATH = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "billapp.db"))


def upsert_batch(table: str, rows: list[dict], batch_size: int = 100) -> tuple[int, str | None]:
    if not rows:
        return 0, None
    total = 0
    for i in range(0, len(rows), batch_size):
        chunk = rows[i : i + batch_size]
        url = f"{SUPABASE_URL}/rest/v1/{table}"
        data = json.dumps(chunk).encode("utf-8")
        req = urllib.request.Request(
            url,
            data=data,
            method="POST",
            headers={
                "apikey": SUPABASE_KEY,
                "Authorization": f"Bearer {SUPABASE_KEY}",
                "Content-Type": "application/json",
                "Prefer": "resolution=merge-duplicates,return=minimal",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=25) as resp:
                if resp.status in (200, 201, 204):
                    total += len(chunk)
        except urllib.error.HTTPError as e:
            body = e.read().decode("utf-8", errors="ignore")
            return total, f"HTTP {e.code}: {body[:200]}"
        except Exception as e:
            return total, str(e)
    return total, None


def safe_json(val, default):
    if val is None or val == "":
        return default
    if isinstance(val, (list, dict)):
        return val
    try:
        return json.loads(val)
    except Exception:
        return default


def ts_to_iso(ms_or_sec):
    try:
        v = int(ms_or_sec)
        if v > 1e12:
            v = v / 1000.0
        return datetime.fromtimestamp(v, tz=timezone.utc).isoformat()
    except Exception:
        return datetime.now(timezone.utc).isoformat()


def main():
    if not os.path.exists(DB_PATH):
        print(f"DB not found: {DB_PATH}")
        return

    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row

    # 1. Bills (formatted to match public.bills schema)
    bill_rows = []
    for r in conn.execute("SELECT * FROM bills").fetchall():
        dyn = safe_json(r["dynamic_cols"], [])
        clean_cols = [c for c in dyn if isinstance(c, dict) and not c.get("__meta")]
        meta = {
            "__meta": True,
            "vehicleType": "",
            "adjustments": safe_json(r["adjustments"], []),
            "balanceLabel": r["balance_label"] or "BALANCE",
            "customItemGroups": safe_json(r["custom_item_groups"], []),
            "notes": r["notes"] or "",
            "hasPartyCodeCol": bool(r["has_party_code_col"]),
            "splitRowIndex": r["split_row_index"],
        }
        bill_rows.append(
            {
                "id": r["id"],
                "token": str(r["token"] or ""),
                "date": r["date"] or datetime.now().strftime("%Y-%m-%d"),
                "party": r["party"] or "Standard Account",
                "doc_type": r["doc_type"] or "SALE BILL",
                "vehicle": r["vehicle"] or "",
                "type_selection": r["type_selection"] or "WHOLESALE",
                "total": float(r["total"] or 0),
                "status": r["status"] or "PAID",
                "raw_items": safe_json(r["raw_items"], []),
                "finished_items": safe_json(r["finished_items"], []),
                "dynamic_cols": clean_cols + [meta],
                "created_by": "SQLite-Migrate",
                "last_modified_by": "SQLite-Migrate",
                "created_at": ts_to_iso(r["created_at"]),
                "updated_at": ts_to_iso(r["updated_at"]),
                "version": 1,
            }
        )

    sent, err = upsert_batch("bills", bill_rows, batch_size=50)
    print(f"[bills] Migrated {sent}/{len(bill_rows)}" + (f" (Error: {err})" if err else " OK"))

    # 2. Direct-mapped tables (created by supabase_schema.sql)
    direct_tables = [
        "parties",
        "conversions",
        "control_panel",
        "control_groups",
        "bill_item_names",
        "skip_main_groups",
        "skip_sub_groups",
        "skip_items",
        "party_receipts",
        "mould_prices",
        "bill_adjustments",
        "settings",
    ]

    for tbl in direct_tables:
        rows = [dict(r) for r in conn.execute(f"SELECT * FROM [{tbl}]").fetchall()]
        if not rows:
            print(f"[{tbl}] 0 rows (skipped)")
            continue
        sent, err = upsert_batch(tbl, rows, batch_size=100)
        if err:
            print(f"[{tbl}] Skipped/Pending schema ({err[:120]})")
        else:
            print(f"[{tbl}] Migrated {sent}/{len(rows)} OK")


if __name__ == "__main__":
    main()
