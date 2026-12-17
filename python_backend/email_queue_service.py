"""
Persistent Email Queue Service for Jayashree.

Stores pending and historical email jobs atomically in data/email-queue.json
so it remains 100% compatible with the existing Node.js email queue format.
"""

from __future__ import annotations

import json
import os
import secrets
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
QUEUE_FILE = DATA_DIR / "email-queue.json"


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def ensure_storage() -> None:
    """Ensure the persistent data directory and queue file exist."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if not QUEUE_FILE.exists():
        initial = {"queue": [], "history": [], "lastUpdated": _utc_now_iso()}
        QUEUE_FILE.write_text(json.dumps(initial, indent=2), encoding="utf-8")


def get_queue_data() -> Dict[str, Any]:
    """Read the current email queue from persistent storage safely."""
    ensure_storage()
    try:
        parsed = json.loads(QUEUE_FILE.read_text(encoding="utf-8"))
        return {
            "queue": parsed.get("queue") if isinstance(parsed.get("queue"), list) else [],
            "history": parsed.get("history") if isinstance(parsed.get("history"), list) else [],
            "lastUpdated": parsed.get("lastUpdated") or _utc_now_iso(),
        }
    except (OSError, json.JSONDecodeError):
        return {"queue": [], "history": [], "lastUpdated": _utc_now_iso()}


def save_queue_data(data: Dict[str, Any]) -> None:
    """Persist queue data atomically to disk."""
    ensure_storage()
    payload = {
        "queue": data.get("queue") or [],
        "history": (data.get("history") or [])[-100:],
        "lastUpdated": _utc_now_iso(),
    }
    tmp_file = QUEUE_FILE.with_name(f"{QUEUE_FILE.name}.tmp.{int(time.time() * 1000)}")
    tmp_file.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    os.replace(tmp_file, QUEUE_FILE)


def enqueue_email(
    order_id: str,
    customer_email: str,
    email_type: str = "cancellation",
    order_number: Optional[str] = None,
    customer_name: str = "Customer",
    product_name: str = "Designer Outfit",
    item_type: str = "order",
    payload: Optional[Dict[str, Any]] = None,
    last_error: Optional[str] = None,
) -> Dict[str, Any]:
    """Enqueue an email notification with deduplication for pending items."""
    data = get_queue_data()
    clean_order_num = str(order_number or order_id or "").lstrip("#")

    for item in data["queue"]:
        if (
            item.get("orderId") == str(order_id)
            and item.get("type") == email_type
            and item.get("status") == "pending"
        ):
            item["customerEmail"] = customer_email or item.get("customerEmail", "")
            item["customerName"] = customer_name or item.get("customerName", "Customer")
            item["productName"] = product_name or item.get("productName", "Designer Outfit")
            if payload:
                item["payload"] = {**(item.get("payload") or {}), **payload}
            if last_error:
                item["lastError"] = last_error
            item["nextRetryAt"] = _utc_now_iso()
            save_queue_data(data)
            return item

    new_item: Dict[str, Any] = {
        "id": f"email_q_{int(time.time() * 1000)}_{secrets.token_hex(4)}",
        "type": email_type,
        "orderId": str(order_id or clean_order_num),
        "orderNumber": clean_order_num,
        "customerEmail": (customer_email or "").strip(),
        "customerName": (customer_name or "Customer").strip(),
        "productName": (product_name or "Designer Outfit").strip(),
        "itemType": item_type or "order",
        "payload": payload or {},
        "status": "pending",
        "attempts": 0,
        "lastError": last_error,
        "createdAt": _utc_now_iso(),
        "nextRetryAt": _utc_now_iso(),
    }
    data["queue"].append(new_item)
    save_queue_data(data)
    return new_item


def process_queue() -> Dict[str, Any]:
    """Inspect and summarize pending queue items (Gmail delivery hook)."""
    data = get_queue_data()
    pending: List[Dict[str, Any]] = [
        item for item in data["queue"] if item.get("status") == "pending"
    ]
    return {
        "processed": 0,
        "pending": len(pending),
        "gmailConfigured": bool(os.getenv("GMAIL_REFRESH_TOKEN")),
    }
