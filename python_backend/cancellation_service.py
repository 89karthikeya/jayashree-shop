"""
Server-Side Cancellation & Refund Service for Jayashree.

Provides secure backend business rules for:
1. 24-hour order cancellation eligibility calculation
2. Order status eligibility checking (shipped, delivered, cancelled)
3. Payment refund timeline and status determination by Razorpay payment method
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, Optional

NON_CANCELLABLE_STATUSES = {"shipped", "out for delivery", "delivered"}
TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000


def _parse_iso_to_ms(value: str) -> int:
    """Parse an ISO-8601 or standard date string into epoch milliseconds."""
    text = value.strip()
    if not text:
        return 0
    try:
        normalized = text.replace("Z", "+00:00") if text.endswith("Z") else text
        dt = datetime.fromisoformat(normalized)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return int(dt.timestamp() * 1000)
    except ValueError:
        return 0


def get_order_creation_ms(order: Optional[Dict[str, Any]]) -> int:
    """Extract order creation timestamp in milliseconds from supported date fields."""
    if not order or not isinstance(order, dict):
        return 0

    order_ts = order.get("orderTimestamp")
    if isinstance(order_ts, (int, float)) and order_ts > 0:
        return int(order_ts)

    created_at = order.get("createdAt")
    if created_at is not None:
        if isinstance(created_at, dict) and isinstance(created_at.get("seconds"), (int, float)):
            nanos = created_at.get("nanoseconds") or 0
            return int(created_at["seconds"] * 1000 + (nanos // 1_000_000))
        if isinstance(created_at, (int, float)) and created_at > 0:
            return int(created_at)
        if isinstance(created_at, str):
            parsed = _parse_iso_to_ms(created_at)
            if parsed:
                return parsed

    for field in ("orderDate", "date"):
        val = order.get(field)
        if isinstance(val, str):
            parsed = _parse_iso_to_ms(val)
            if parsed:
                return parsed

    return 0


def check_cancellation_eligibility(
    order: Optional[Dict[str, Any]],
    server_time_ms: Optional[int] = None,
) -> Dict[str, Any]:
    """Calculate cancellation eligibility securely using server timestamp."""
    if server_time_ms is None:
        server_time_ms = int(datetime.now(timezone.utc).timestamp() * 1000)

    if not order or not isinstance(order, dict):
        return {
            "eligible": False,
            "reason": "Order record is missing or invalid",
            "code": "INVALID_ORDER",
        }

    raw_status = str(order.get("status") or order.get("orderStatus") or "Processing").strip()
    status_lower = raw_status.lower()

    if status_lower == "cancelled":
        return {
            "eligible": False,
            "reason": "This order has already been cancelled.",
            "code": "ALREADY_CANCELLED",
            "isCancelled": True,
            "status": raw_status,
        }

    if status_lower in NON_CANCELLABLE_STATUSES:
        return {
            "eligible": False,
            "reason": f"Orders in '{raw_status}' status cannot be cancelled per store policy.",
            "code": "STATUS_INELIGIBLE",
            "status": raw_status,
        }

    created_ms = get_order_creation_ms(order)
    if not created_ms:
        return {
            "eligible": False,
            "reason": "Order creation timestamp could not be verified.",
            "code": "TIMESTAMP_MISSING",
        }

    deadline_ms = created_ms + TWENTY_FOUR_HOURS_MS
    remaining_ms = deadline_ms - server_time_ms

    if remaining_ms <= 0:
        return {
            "eligible": False,
            "reason": "Orders can only be cancelled within 24 hours of placing them.",
            "code": "CANCELLATION_PERIOD_ENDED",
            "expired": True,
            "deadlineMs": deadline_ms,
            "serverTimeMs": server_time_ms,
            "remainingMs": 0,
        }

    return {
        "eligible": True,
        "reason": "Order is eligible for cancellation within the 24-hour window.",
        "code": "ELIGIBLE",
        "expired": False,
        "remainingMs": remaining_ms,
        "deadlineMs": deadline_ms,
        "serverTimeMs": server_time_ms,
    }


def resolve_razorpay_payment_method(method_input: Any) -> Dict[str, Any]:
    """Resolve Razorpay payment method names and variations to official refund timeframes."""
    if not method_input:
        return {
            "category": "unknown",
            "label": "Online Payment",
            "timeline": None,
            "refundMessage": "Refunds: Please contact support for refund timeframe assistance.",
            "isIdentified": False,
        }

    if isinstance(method_input, str):
        method_str = method_input.strip().lower()
    elif isinstance(method_input, dict):
        rzp_method = str(
            method_input.get("method")
            or method_input.get("paymentMethod")
            or method_input.get("payment_method")
            or ""
        ).lower()
        card_obj = method_input.get("card")
        card_type = str(
            (card_obj.get("type") if isinstance(card_obj, dict) else None)
            or method_input.get("card_type")
            or ""
        ).lower()
        wallet_name = str(method_input.get("wallet") or "").lower()
        bank_name = str(method_input.get("bank") or "").lower()
        method_str = f"{rzp_method} {card_type} {wallet_name} {bank_name}".strip().lower()
    else:
        method_str = str(method_input).strip().lower()

    wallet_tokens = (
        "wallet",
        "paytm",
        "mobikwik",
        "freecharge",
        "olamoney",
        "amazonpay",
        "amazon pay",
        "phonepe wallet",
    )
    if any(tok in method_str for tok in wallet_tokens):
        return {
            "category": "wallet",
            "label": "Wallets",
            "timeline": "0 to 3 days",
            "refundMessage": "Wallets: Refunds typically take 0 to 3 days.",
            "isIdentified": True,
        }

    upi_tokens = ("upi", "gpay", "google pay", "phonepe", "bhim", "@")
    if any(tok in method_str for tok in upi_tokens):
        return {
            "category": "upi",
            "label": "UPI",
            "timeline": "2 to 7 days",
            "refundMessage": "UPI: Refunds typically take 2 to 7 days.",
            "isIdentified": True,
        }

    netbanking_tokens = ("netbanking", "net banking", "net_banking", "net-banking")
    if method_str == "nb" or any(tok in method_str for tok in netbanking_tokens):
        return {
            "category": "netbanking",
            "label": "Net Banking",
            "timeline": "2 to 10 days",
            "refundMessage": "Net Banking: Refunds typically take 2 to 10 days.",
            "isIdentified": True,
        }

    card_tokens = ("card", "credit", "debit", "visa", "mastercard", "rupay", "amex", "diners")
    if any(tok in method_str for tok in card_tokens):
        return {
            "category": "card",
            "label": "Credit / Debit Cards",
            "timeline": "5 to 10 days",
            "refundMessage": "Credit / Debit Cards: Refunds typically take 5 to 10 days.",
            "isIdentified": True,
        }

    cod_tokens = ("cod", "cash on delivery", "pay on delivery")
    if method_str in ("cod", "cash on delivery") or any(tok in method_str for tok in cod_tokens):
        return {
            "category": "cod",
            "label": "Cash on Delivery",
            "timeline": None,
            "refundMessage": None,
            "isIdentified": True,
        }

    return {
        "category": "unknown",
        "label": "Online Payment",
        "timeline": None,
        "refundMessage": "Refunds: Please contact support for refund timeframe assistance.",
        "isIdentified": False,
    }


def _format_initiation_date(date_val: Any) -> str:
    """Format an initiation date value as 'D Mon YYYY' when possible."""
    if not date_val:
        return ""
    if isinstance(date_val, str):
        ms = _parse_iso_to_ms(date_val)
        if ms:
            dt = datetime.fromtimestamp(ms / 1000, tz=timezone.utc)
            return f"{dt.day} {dt.strftime('%b %Y')}"
        return date_val
    if isinstance(date_val, dict) and isinstance(date_val.get("seconds"), (int, float)):
        dt = datetime.fromtimestamp(date_val["seconds"], tz=timezone.utc)
        return f"{dt.day} {dt.strftime('%b %Y')}"
    return ""


def get_refund_details(order: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """Extract and categorise refund details and timeline for a cancelled order."""
    if not order or not isinstance(order, dict):
        return None

    raw_status = str(order.get("status") or order.get("orderStatus") or "").strip().lower()
    if raw_status != "cancelled":
        return None

    pay_method = str(order.get("paymentMethod") or order.get("razorpayMethod") or "").strip()
    lower_method = pay_method.lower()

    is_cod = (
        lower_method in ("cod", "cash on delivery")
        or "cash on delivery" in lower_method
        or "pay on delivery" in lower_method
    )
    if is_cod:
        return None

    pay_status = str(order.get("paymentStatus") or "").strip().lower()
    is_paid = (
        pay_status in ("paid", "completed")
        or order.get("isPaid") is True
        or (
            lower_method.startswith("prepaid")
            and pay_status not in ("failed", "pending", "unpaid")
        )
        or (bool(order.get("razorpayPaymentId")) and pay_status != "failed")
    )
    if not is_paid:
        return None

    method_source = (
        order.get("paymentMethod")
        or order.get("razorpayMethod")
        or order.get("paymentDetails")
    )
    resolved = resolve_razorpay_payment_method(method_source)
    timeline = resolved["timeline"]

    raw_refund_status = str(order.get("refundStatus") or "").strip().lower()
    date_val = (
        order.get("refundInitiatedAt")
        or order.get("refundDate")
        or order.get("refundInitiationDate")
    )
    is_initiated = (
        raw_refund_status in ("initiated", "processing", "completed", "refunded")
        or bool(date_val)
    )

    return {
        "isPaid": is_paid,
        "methodCategory": resolved["category"],
        "methodLabel": resolved["label"],
        "timeline": timeline,
        "expectedTimelineText": f"Expected refund timeline: {timeline}" if timeline else "",
        "refundMessage": resolved["refundMessage"],
        "isIdentified": resolved["isIdentified"],
        "isInitiated": is_initiated,
        "rawRefundStatus": order.get("refundStatus") or ("Initiated" if is_initiated else "Pending"),
        "initiationDate": _format_initiation_date(date_val),
    }
