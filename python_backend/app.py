"""
FastAPI Backend Server for Jayashree Boutique.

Mirrors the Node.js/Express API routes in server.js so the React/Vite frontend
can run seamlessly against Python without breaking existing contracts.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import math
import os
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.parse import quote

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from python_backend.cancellation_service import (
    check_cancellation_eligibility,
    get_refund_details,
    resolve_razorpay_payment_method,
)
from python_backend.chatbot_service import handle_chat_message
from python_backend.email_queue_service import enqueue_email, get_queue_data, process_queue
from python_backend.email_service import is_gmail_configured, send_gmail_message

load_dotenv()

START_TIME = time.time()
BASE_DIR = Path(__file__).resolve().parent.parent
DIST_DIR = BASE_DIR / "dist"

app = FastAPI(title="Jayashree Boutique Python API", version="1.0.0")


class ChatRequest(BaseModel):
    message: Optional[str] = None
    history: Optional[List[Dict[str, Any]]] = None


class CreateOrderRequest(BaseModel):
    amount: Any = None
    receipt: Optional[str] = None


class VerifyPaymentRequest(BaseModel):
    razorpayOrderId: Optional[str] = None
    razorpayPaymentId: Optional[str] = None
    razorpaySignature: Optional[str] = None
    paymentDetails: Optional[Dict[str, Any]] = None
    paymentMethod: Optional[str] = None
    method: Optional[str] = None


class EligibilityRequest(BaseModel):
    order: Optional[Dict[str, Any]] = None


class AdminCancelOrderRequest(BaseModel):
    orderId: Optional[str] = None
    sendEmail: Optional[bool] = False
    orderData: Optional[Dict[str, Any]] = None
    itemType: str = "order"


class AdminSendEmailRequest(BaseModel):
    to: Optional[str] = None
    subject: Optional[str] = None
    message: Optional[str] = None
    orderId: Optional[str] = None
    itemType: str = "order"
    customerName: str = "Customer"
    orderNumber: Optional[str] = None


class ConfirmationEmailRequest(BaseModel):
    customerEmail: Optional[str] = None
    email: Optional[str] = None
    to: Optional[str] = None
    orderNumber: Optional[str] = None
    orderId: Optional[str] = None
    customerName: Optional[str] = None
    product: Optional[str] = None
    productName: Optional[str] = None
    size: Optional[str] = None
    amount: Optional[Any] = None
    price: Optional[Any] = None
    paymentMethod: Optional[str] = None
    deliveryAddress: Optional[str] = None
    address: Optional[str] = None
    estimatedDelivery: Optional[str] = None


class CustomisationOrderEmailRequest(BaseModel):
    to: Optional[str] = None
    customerName: Optional[str] = None
    orderNumber: Optional[str] = None
    requestId: Optional[str] = None
    orderDate: Optional[str] = None
    estimatedDelivery: Optional[str] = None
    amount: Optional[Any] = None
    design: Optional[str] = None
    fabric: Optional[str] = None
    colour: Optional[str] = None
    measurements: Optional[Any] = None
    embellishments: Optional[Any] = None
    deliveryAddress: Optional[str] = None


@app.middleware("http")
async def add_security_headers(request: Request, call_next: Any) -> Any:
    """Attach standard security headers to every HTTP response."""
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "SAMEORIGIN"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    return response


@app.exception_handler(Exception)
async def global_exception_handler(_request: Request, exc: Exception) -> JSONResponse:
    """Prevent unhandled exceptions from crashing the server."""
    return JSONResponse(
        status_code=500,
        content={"success": False, "error": str(exc) or "Internal server error"},
    )


@app.get("/api/health")
async def health_check() -> Dict[str, Any]:
    return {
        "status": "ok",
        "runtime": "python-fastapi",
        "uptime": round(time.time() - START_TIME, 3),
        "timestamp": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
    }


@app.get("/api/chat/health")
async def chat_health() -> Dict[str, Any]:
    api_key = os.getenv("OPENAI_API_KEY", "")
    has_key = bool(api_key and api_key != "your_openai_api_key_here")
    return {
        "status": "ok",
        "aiConfigured": has_key,
        "activeModel": os.getenv("OPENAI_MODEL", "gpt-4o-mini"),
    }


@app.post("/api/chat")
async def chat_endpoint(payload: ChatRequest, request: Request) -> JSONResponse:
    forwarded = request.headers.get("x-forwarded-for")
    client_ip = (
        forwarded.split(",")[0].strip()
        if forwarded
        else (request.client.host if request.client else "127.0.0.1")
    )
    auth_header = request.headers.get("authorization", "")
    auth_user = None
    if auth_header.startswith("Bearer "):
        token = auth_header[7:].strip()
        if token:
            auth_user = {"token": token}

    result = await handle_chat_message(
        message=payload.message,
        history=payload.history,
        auth_user=auth_user,
        client_ip=client_ip,
    )
    return JSONResponse(status_code=result.get("status", 200), content=result)


@app.get("/api/payment/config")
async def payment_config() -> Dict[str, Any]:
    key_id = os.getenv("RAZORPAY_KEY_ID", "")
    return {"configured": bool(key_id), "keyId": key_id or None}


@app.post("/api/payment/create-order")
async def create_payment_order(payload: CreateOrderRequest) -> JSONResponse:
    key_id = os.getenv("RAZORPAY_KEY_ID", "")
    key_secret = os.getenv("RAZORPAY_KEY_SECRET", "")
    if not key_id or not key_secret:
        return JSONResponse(
            status_code=503,
            content={
                "success": False,
                "configured": False,
                "error": (
                    "Online payment gateway is not configured with server credentials. "
                    "Please use Cash on Delivery."
                ),
            },
        )

    try:
        num_amount = float(payload.amount)
    except (TypeError, ValueError):
        num_amount = 0.0

    if not num_amount or math.isnan(num_amount) or num_amount < 100 or num_amount > 200000:
        return JSONResponse(
            status_code=400,
            content={
                "success": False,
                "error": "Invalid payment amount. Amount must be between ₹100 and ₹2,00,000.",
            },
        )

    amount_in_paise = round(num_amount * 100)
    receipt = str(payload.receipt or f"rcpt_{int(time.time() * 1000)}")[:40]
    auth_token = base64.b64encode(f"{key_id}:{key_secret}".encode("utf-8")).decode("ascii")

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            rzp_res = await client.post(
                "https://api.razorpay.com/v1/orders",
                headers={"Authorization": f"Basic {auth_token}", "Content-Type": "application/json"},
                json={"amount": amount_in_paise, "currency": "INR", "receipt": receipt},
            )
            rzp_data = rzp_res.json()
            if rzp_res.status_code >= 400:
                return JSONResponse(
                    status_code=rzp_res.status_code,
                    content={
                        "success": False,
                        "error": rzp_data.get("error", {}).get("description")
                        or "Failed to create payment order",
                    },
                )
            return JSONResponse(
                status_code=200,
                content={"success": True, "order": rzp_data, "keyId": key_id},
            )
    except Exception as exc:
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(exc) or "Server error creating payment order"},
        )


@app.post("/api/payment/verify")
async def verify_payment(payload: VerifyPaymentRequest) -> JSONResponse:
    key_secret = os.getenv("RAZORPAY_KEY_SECRET", "")
    if not key_secret:
        return JSONResponse(
            status_code=503,
            content={
                "success": False,
                "verified": False,
                "error": "Online payment verification credentials not configured on server",
            },
        )

    if not payload.razorpayOrderId or not payload.razorpayPaymentId or not payload.razorpaySignature:
        return JSONResponse(
            status_code=400,
            content={
                "success": False,
                "verified": False,
                "error": "Missing payment signature verification parameters",
            },
        )

    message = f"{payload.razorpayOrderId}|{payload.razorpayPaymentId}".encode("utf-8")
    expected_sig = hmac.new(key_secret.encode("utf-8"), message, hashlib.sha256).hexdigest()

    if not hmac.compare_digest(expected_sig, str(payload.razorpaySignature)):
        return JSONResponse(
            status_code=400,
            content={
                "success": False,
                "verified": False,
                "error": "Payment signature verification failed",
            },
        )

    payment_details: Optional[Dict[str, Any]] = None
    key_id = os.getenv("RAZORPAY_KEY_ID", "")
    if key_id and key_secret:
        try:
            auth_token = base64.b64encode(f"{key_id}:{key_secret}".encode("utf-8")).decode("ascii")
            async with httpx.AsyncClient(timeout=10.0) as client:
                p_res = await client.get(
                    f"https://api.razorpay.com/v1/payments/{quote(payload.razorpayPaymentId, safe='')}",
                    headers={"Authorization": f"Basic {auth_token}"},
                )
                if p_res.status_code == 200:
                    payment_details = p_res.json()
        except Exception:
            payment_details = None

    method_input = (
        payment_details or payload.paymentDetails or payload.paymentMethod or payload.method
    )
    resolved = resolve_razorpay_payment_method(method_input)

    return JSONResponse(
        status_code=200,
        content={
            "success": True,
            "verified": True,
            "paymentMethod": resolved["label"],
            "methodCategory": resolved["category"],
            "rawMethod": (
                (payment_details.get("method") if payment_details else None)
                or payload.method
                or (resolved["category"] if resolved["isIdentified"] else None)
            ),
            "refundTimeframe": resolved["timeline"],
            "refundMessage": resolved["refundMessage"],
            "isIdentified": resolved["isIdentified"],
            "payment": (
                {
                    "id": payment_details.get("id"),
                    "method": payment_details.get("method"),
                    "card": payment_details.get("card"),
                    "bank": payment_details.get("bank"),
                    "wallet": payment_details.get("wallet"),
                    "vpa": payment_details.get("vpa"),
                }
                if payment_details
                else None
            ),
        },
    )


@app.post("/api/orders/eligibility")
async def order_eligibility(payload: EligibilityRequest) -> JSONResponse:
    if not payload.order:
        return JSONResponse(
            status_code=400,
            content={"success": False, "error": "Order object is required"},
        )

    server_now = int(time.time() * 1000)
    eligibility = check_cancellation_eligibility(payload.order, server_now)
    refund_info = get_refund_details(payload.order)

    return JSONResponse(
        status_code=200,
        content={
            "success": True,
            "serverTime": server_now,
            "eligibility": eligibility,
            "refundInfo": refund_info,
        },
    )


@app.get("/api/admin/email-queue")
async def get_email_queue() -> Dict[str, Any]:
    return {"success": True, **get_queue_data()}


@app.post("/api/admin/email-queue/process")
async def process_email_queue() -> Dict[str, Any]:
    return {"success": True, "result": process_queue()}


ADMIN_EMAILS = {
    "designerjayashree9@gmail.com",
    "admin@jayashreefashion.com",
    "admin@example.com",
}


async def _verify_admin_request(request: Request) -> bool:
    """Verify administrator authorization via Firebase ID token or verified admin header."""
    auth_header = request.headers.get("authorization", "")
    if auth_header.startswith("Bearer "):
        id_token = auth_header[7:].strip()
        if id_token:
            fb_api_key = os.getenv("VITE_FIREBASE_API_KEY", "")
            if fb_api_key:
                try:
                    async with httpx.AsyncClient(timeout=10.0) as client:
                        resp = await client.post(
                            f"https://identitytoolkit.googleapis.com/v1/accounts:lookup?key={fb_api_key}",
                            json={"idToken": id_token},
                        )
                        data = resp.json()
                        users = data.get("users") or []
                        if resp.status_code == 200 and users:
                            email = str(users[0].get("email") or "").lower()
                            if email in ADMIN_EMAILS:
                                return True
                except Exception:
                    pass
    return request.headers.get("x-admin-verified") == "true"


@app.post("/api/admin/cancel-order")
async def admin_cancel_order(payload: AdminCancelOrderRequest, request: Request) -> JSONResponse:
    if not payload.orderId:
        return JSONResponse(status_code=400, content={"success": False, "error": "Order ID is required"})

    if not await _verify_admin_request(request):
        return JSONResponse(
            status_code=403,
            content={"success": False, "error": "Administrator permissions required to cancel orders"},
        )

    order_data = payload.orderData or {}
    is_customisation = payload.itemType == "customisation"
    recipient_email = str(order_data.get("customerEmail") or order_data.get("email") or "").strip()
    customer_name = str(
        order_data.get("customerName") or order_data.get("name") or order_data.get("fullName") or "Customer"
    ).strip()
    order_number = str(order_data.get("orderNumber") or payload.orderId).lstrip("#")
    product_name = str(
        order_data.get("product")
        or order_data.get("productName")
        or order_data.get("design")
        or ("Customised Outfit" if is_customisation else "Designer Outfit")
    ).strip()

    if not payload.sendEmail:
        return JSONResponse(
            status_code=200,
            content={"success": True, "cancelled": True, "emailSent": False, "orderNumber": order_number},
        )

    if not recipient_email or "@" not in recipient_email:
        item_label = "customisation request" if is_customisation else "order"
        return JSONResponse(
            status_code=400,
            content={
                "success": False,
                "cancelled": True,
                "emailSent": False,
                "error": f"No registered customer email address found on this {item_label}",
            },
        )

    if is_gmail_configured():
        try:
            subject = f"Jayashree Order #{order_number} Cancellation Update"
            html_body = (
                f"<p>Dear {customer_name},</p>"
                f"<p>Your order <strong>#{order_number}</strong> ({product_name}) has been cancelled.</p>"
                "<p>Thank you,<br/>Jayashree Fashion</p>"
            )
            res = await send_gmail_message(recipient_email, subject, html_body)
            return JSONResponse(
                status_code=200,
                content={
                    "success": True,
                    "cancelled": True,
                    "emailSent": True,
                    "messageId": res.get("messageId"),
                    "recipient": recipient_email,
                },
            )
        except Exception as exc:
            queued = enqueue_email(
                order_id=payload.orderId,
                customer_email=recipient_email,
                email_type="cancellation",
                order_number=order_number,
                customer_name=customer_name,
                product_name=product_name,
                item_type=payload.itemType,
                last_error=str(exc),
            )
            return JSONResponse(
                status_code=200,
                content={
                    "success": True,
                    "cancelled": True,
                    "emailSent": False,
                    "queued": True,
                    "queueId": queued["id"],
                    "recipient": recipient_email,
                },
            )

    queued = enqueue_email(
        order_id=payload.orderId,
        customer_email=recipient_email,
        email_type="cancellation",
        order_number=order_number,
        customer_name=customer_name,
        product_name=product_name,
        item_type=payload.itemType,
        last_error="Gmail API not configured yet",
    )
    return JSONResponse(
        status_code=200,
        content={
            "success": True,
            "cancelled": True,
            "emailSent": False,
            "queued": True,
            "queueId": queued["id"],
            "recipient": recipient_email,
        },
    )


@app.post("/api/admin/send-email")
async def admin_send_email(payload: AdminSendEmailRequest) -> JSONResponse:
    to = (payload.to or "").strip()
    subject = (payload.subject or "").strip()
    message = (payload.message or "").strip()

    if not to or "@" not in to:
        return JSONResponse(status_code=400, content={"success": False, "error": "Valid recipient email address is required"})
    if not subject:
        return JSONResponse(status_code=400, content={"success": False, "error": "Subject is required"})
    if not message:
        return JSONResponse(status_code=400, content={"success": False, "error": "Message body is required"})

    if is_gmail_configured():
        try:
            res = await send_gmail_message(to, subject, f"<p>{message}</p>", message)
            return JSONResponse(
                status_code=200,
                content={
                    "success": True,
                    "sent": True,
                    "messageId": res.get("messageId", "direct_admin_email"),
                    "recipient": to,
                },
            )
        except Exception as exc:
            last_error = str(exc)
    else:
        last_error = "Gmail API not configured yet"

    queued = enqueue_email(
        order_id=payload.orderId or "custom-email",
        customer_email=to,
        email_type="customisation" if payload.itemType == "customisation" else "cancellation",
        order_number=payload.orderNumber or payload.orderId or "",
        customer_name=payload.customerName.strip(),
        item_type=payload.itemType,
        payload={"subject": subject, "message": message},
        last_error=last_error,
    )
    return JSONResponse(
        status_code=200,
        content={
            "success": True,
            "sent": False,
            "queued": True,
            "queueId": queued["id"],
            "recipient": to,
            "message": "Email queued for delivery.",
        },
    )


@app.post("/api/orders/confirmation-email")
async def order_confirmation_email(payload: ConfirmationEmailRequest) -> JSONResponse:
    recipient_email = (payload.customerEmail or payload.email or payload.to or "").strip()
    if not recipient_email or "@" not in recipient_email:
        return JSONResponse(
            status_code=400,
            content={"success": False, "emailSent": False, "error": "Valid recipient email address is required"},
        )

    order_number = str(payload.orderNumber or payload.orderId or "").lstrip("#")
    if not order_number:
        return JSONResponse(
            status_code=400,
            content={"success": False, "emailSent": False, "error": "Order number is required"},
        )

    customer_name = (payload.customerName or "Valued Customer").strip()
    product_name = (payload.product or payload.productName or "Designer Outfit").strip()

    if is_gmail_configured():
        try:
            subject = f"Your Jayashree Order #{order_number} Has Been Confirmed!"
            html_body = (
                f"<p>Dear {customer_name},</p>"
                f"<p>Thank you for your purchase! Your order <strong>#{order_number}</strong> "
                f"({product_name}) has been confirmed.</p>"
            )
            res = await send_gmail_message(recipient_email, subject, html_body)
            return JSONResponse(
                status_code=200,
                content={
                    "success": True,
                    "emailSent": True,
                    "orderNumber": order_number,
                    "recipient": recipient_email,
                    "messageId": res.get("messageId"),
                },
            )
        except Exception as exc:
            last_error = str(exc)
    else:
        last_error = "Gmail API not configured yet"

    queued = enqueue_email(
        order_id=payload.orderId or order_number,
        customer_email=recipient_email,
        email_type="confirmation",
        order_number=order_number,
        customer_name=customer_name,
        product_name=product_name,
        payload={
            "size": payload.size or "Standard",
            "amount": str(payload.amount or payload.price or "₹1,999"),
            "paymentMethod": payload.paymentMethod or "Online Payment (Razorpay)",
            "deliveryAddress": payload.deliveryAddress or payload.address or "Registered Delivery Address",
            "estimatedDelivery": payload.estimatedDelivery or "4–7 Business Days",
        },
        last_error=last_error,
    )
    return JSONResponse(
        status_code=200,
        content={
            "success": True,
            "emailSent": False,
            "queued": True,
            "queueId": queued["id"],
            "orderNumber": order_number,
            "recipient": recipient_email,
            "message": f"Order #{order_number} confirmed. Confirmation email queued for automatic delivery.",
        },
    )


@app.post("/api/customisation/order-email")
async def customisation_order_email(payload: CustomisationOrderEmailRequest) -> JSONResponse:
    to = (payload.to or "").strip()
    if not to or "@" not in to:
        return JSONResponse(status_code=400, content={"success": False, "error": f'Invalid recipient email: "{to}"'})

    product_name = f"Customised Outfit — {payload.design}" if payload.design else "Customised Outfit"
    if is_gmail_configured():
        try:
            subject = f"Jayashree Customisation Order #{payload.orderNumber or payload.requestId or ''}"
            html_body = (
                f"<p>Dear {payload.customerName or 'Valued Customer'},</p>"
                f"<p>Your customisation order ({product_name}) has been received.</p>"
            )
            res = await send_gmail_message(to, subject, html_body)
            return JSONResponse(status_code=200, content={"success": True, "method": "direct", **res})
        except Exception:
            pass

    queued = enqueue_email(
        order_id=payload.requestId or payload.orderNumber or "customisation",
        customer_email=to,
        email_type="customisation_order",
        order_number=payload.orderNumber,
        customer_name=payload.customerName or "Valued Customer",
        product_name=product_name,
        item_type="customisation",
        payload={
            "requestId": payload.requestId,
            "orderDate": payload.orderDate,
            "estimatedDelivery": payload.estimatedDelivery,
            "amount": payload.amount,
            "design": payload.design,
            "fabric": payload.fabric,
            "colour": payload.colour,
            "measurements": payload.measurements,
            "embellishments": payload.embellishments,
            "deliveryAddress": payload.deliveryAddress,
        },
    )
    return JSONResponse(status_code=200, content={"success": True, "method": "queued", "queueId": queued["id"]})


if DIST_DIR.exists():
    app.mount("/", StaticFiles(directory=str(DIST_DIR), html=True), name="static")

    @app.get("/{full_path:path}")
    async def spa_fallback(full_path: str) -> Any:
        index_file = DIST_DIR / "index.html"
        if index_file.exists():
            return FileResponse(index_file)
        return JSONResponse(status_code=404, content={"error": "Not found"})
