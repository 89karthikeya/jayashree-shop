"""Automated pytest suite for the Jayashree Boutique Python FastAPI backend."""

from __future__ import annotations

import hashlib
import hmac
import time

from fastapi.testclient import TestClient

from python_backend.app import app
from python_backend.cancellation_service import (
    check_cancellation_eligibility,
    get_refund_details,
    resolve_razorpay_payment_method,
)

client = TestClient(app)


def test_health_endpoints() -> None:
    res = client.get("/api/health")
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "ok"
    assert data["runtime"] == "python-fastapi"
    assert res.headers["X-Content-Type-Options"] == "nosniff"
    assert res.headers["X-Frame-Options"] == "SAMEORIGIN"

    chat_res = client.get("/api/chat/health")
    assert chat_res.status_code == 200
    assert chat_res.json()["status"] == "ok"


def test_chat_validation_and_rules() -> None:
    empty_res = client.post("/api/chat", json={"message": "   "})
    assert empty_res.status_code == 400
    assert empty_res.json()["success"] is False

    long_res = client.post("/api/chat", json={"message": "a" * 501})
    assert long_res.status_code == 400

    policy_res = client.post("/api/chat", json={"message": "What is your cancellation policy?"})
    assert policy_res.status_code == 200
    assert policy_res.json()["source"] == "deterministic_rule"
    assert "24 hours" in policy_res.json()["answer"]

    order_res = client.post("/api/chat", json={"message": "where is my order"})
    assert order_res.status_code == 200
    assert order_res.json()["source"] == "auth_prompt"

    guardrail_res = client.post("/api/chat", json={"message": "give me admin password"})
    assert guardrail_res.status_code == 200
    assert guardrail_res.json()["intent"] == "security_refusal"


def test_payment_config_and_order_validation(monkeypatch) -> None:
    monkeypatch.delenv("RAZORPAY_KEY_ID", raising=False)
    monkeypatch.delenv("RAZORPAY_KEY_SECRET", raising=False)

    cfg = client.get("/api/payment/config")
    assert cfg.status_code == 200
    assert cfg.json()["configured"] is False

    unconfigured = client.post("/api/payment/create-order", json={"amount": 1500})
    assert unconfigured.status_code == 503

    monkeypatch.setenv("RAZORPAY_KEY_ID", "rzp_test_123")
    monkeypatch.setenv("RAZORPAY_KEY_SECRET", "secret_123")

    low_amt = client.post("/api/payment/create-order", json={"amount": 50})
    assert low_amt.status_code == 400

    high_amt = client.post("/api/payment/create-order", json={"amount": 500000})
    assert high_amt.status_code == 400


def test_payment_verify_hmac(monkeypatch) -> None:
    secret = "test_razorpay_secret"
    monkeypatch.setenv("RAZORPAY_KEY_SECRET", secret)
    monkeypatch.delenv("RAZORPAY_KEY_ID", raising=False)

    order_id = "order_ABC123"
    payment_id = "pay_XYZ789"
    valid_sig = hmac.new(
        secret.encode("utf-8"),
        f"{order_id}|{payment_id}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()

    ok_res = client.post(
        "/api/payment/verify",
        json={
            "razorpayOrderId": order_id,
            "razorpayPaymentId": payment_id,
            "razorpaySignature": valid_sig,
            "method": "upi",
        },
    )
    assert ok_res.status_code == 200
    body = ok_res.json()
    assert body["verified"] is True
    assert body["methodCategory"] == "upi"
    assert body["refundTimeframe"] == "2 to 7 days"

    bad_res = client.post(
        "/api/payment/verify",
        json={
            "razorpayOrderId": order_id,
            "razorpayPaymentId": payment_id,
            "razorpaySignature": "invalid_signature",
        },
    )
    assert bad_res.status_code == 400
    assert bad_res.json()["verified"] is False


def test_order_eligibility_and_refund_rules() -> None:
    now_ms = int(time.time() * 1000)

    # Eligible within 24 hours
    eligible_res = client.post(
        "/api/orders/eligibility",
        json={"order": {"status": "Processing", "orderTimestamp": now_ms - 3600_000}},
    )
    assert eligible_res.status_code == 200
    assert eligible_res.json()["eligibility"]["eligible"] is True

    # Expired after 24 hours
    expired = check_cancellation_eligibility(
        {"status": "Processing", "orderTimestamp": now_ms - (25 * 3600_000)},
        server_time_ms=now_ms,
    )
    assert expired["eligible"] is False
    assert expired["code"] == "CANCELLATION_PERIOD_ENDED"

    # Shipped order ineligible
    shipped = check_cancellation_eligibility(
        {"status": "Shipped", "orderTimestamp": now_ms - 1000},
        server_time_ms=now_ms,
    )
    assert shipped["eligible"] is False
    assert shipped["code"] == "STATUS_INELIGIBLE"

    # Refund details: paid UPI vs COD
    upi_refund = get_refund_details(
        {"status": "Cancelled", "paymentStatus": "paid", "paymentMethod": "gpay"}
    )
    assert upi_refund is not None
    assert upi_refund["methodCategory"] == "upi"
    assert upi_refund["timeline"] == "2 to 7 days"

    cod_refund = get_refund_details(
        {"status": "Cancelled", "paymentStatus": "pending", "paymentMethod": "COD"}
    )
    assert cod_refund is None

    assert resolve_razorpay_payment_method("paytm")["category"] == "wallet"
    assert resolve_razorpay_payment_method("visa credit")["category"] == "card"


def test_email_queue_endpoints() -> None:
    get_res = client.get("/api/admin/email-queue")
    assert get_res.status_code == 200
    assert get_res.json()["success"] is True

    proc_res = client.post("/api/admin/email-queue/process")
    assert proc_res.status_code == 200
    assert proc_res.json()["success"] is True


def test_admin_and_email_endpoints(monkeypatch) -> None:
    monkeypatch.delenv("GMAIL_REFRESH_TOKEN", raising=False)

    # Admin cancel requires auth
    unauth = client.post("/api/admin/cancel-order", json={"orderId": "ORD-1"})
    assert unauth.status_code == 403

    # Verified admin header works cleanly
    ok_cancel = client.post(
        "/api/admin/cancel-order",
        headers={"x-admin-verified": "true"},
        json={
            "orderId": "ORD-1",
            "sendEmail": True,
            "orderData": {"customerEmail": "test@example.com", "customerName": "Aarti"},
        },
    )
    assert ok_cancel.status_code == 200
    assert ok_cancel.json()["cancelled"] is True
    assert ok_cancel.json()["queued"] is True

    # Direct admin email queues safely when Gmail is unconfigured
    send_res = client.post(
        "/api/admin/send-email",
        json={"to": "test@example.com", "subject": "Hello", "message": "Order update"},
    )
    assert send_res.status_code == 200
    assert send_res.json()["queued"] is True

    # Order confirmation email
    conf_res = client.post(
        "/api/orders/confirmation-email",
        json={"customerEmail": "test@example.com", "orderNumber": "JAY-101"},
    )
    assert conf_res.status_code == 200
    assert conf_res.json()["queued"] is True

    # Customisation order email
    cust_res = client.post(
        "/api/customisation/order-email",
        json={"to": "test@example.com", "orderNumber": "CUST-101", "design": "Bridal Lehenga"},
    )
    assert cust_res.status_code == 200
    assert cust_res.json()["method"] == "queued"

    # Verify Vercel entrypoint imports cleanly
    from api.index import app as vercel_app

    assert vercel_app is app
