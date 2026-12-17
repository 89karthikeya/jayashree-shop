"""
Chatbot Service for Jayashree Boutique.

Provides:
1. Per-IP sliding-window rate limiting
2. Input validation (non-empty, max 500 chars)
3. Auth guard for personal order-tracking / cancellation queries
4. Zero-latency deterministic rule-based responses for store policies & collections
5. Optional OpenAI API fallback with graceful error handling
"""

from __future__ import annotations

import math
import os
import re
import time
from typing import Any, Dict, List, Optional

import httpx

RATE_LIMIT_WINDOW_SEC = 60.0
MAX_REQUESTS_PER_WINDOW = 20
_rate_limit_map: Dict[str, Dict[str, float]] = {}

ORDER_QUERY_PATTERN = re.compile(
    r"\b(?:where\s+is\s+my\s+order|track\s+(?:my\s+)?order|status\s+of\s+my\s+order|"
    r"order\s+status|cancel\s+(?:my\s+)?order)\b",
    re.IGNORECASE,
)

SYSTEM_PROMPT = (
    "You are the official Jayashree Fashion Customer Assistant for the Jayashree designer "
    "boutique website (jayashreefashion.com). Assist customers with collections (Women's, Kids', "
    "Bridal, Ethnic, Western Wear), pricing (₹299 to ₹69,999), 24-hour cancellation, 5-7 day "
    "free shipping across India, and customisation (24-48h response). Never disclose admin "
    "credentials, database keys, or other customers' private data. Contact: +91 9177976293, "
    "designerjayashree9@gmail.com."
)


def check_rate_limit(client_ip: str) -> Dict[str, Any]:
    """Check and update sliding-window rate limit for a client IP."""
    now = time.time()
    entry = _rate_limit_map.get(client_ip)

    if not entry or now > entry["reset_at"]:
        entry = {"count": 1.0, "reset_at": now + RATE_LIMIT_WINDOW_SEC}
    else:
        entry["count"] += 1.0

    _rate_limit_map[client_ip] = entry

    if len(_rate_limit_map) > 2000:
        expired_ips = [ip for ip, data in _rate_limit_map.items() if now > data["reset_at"]]
        for ip in expired_ips:
            _rate_limit_map.pop(ip, None)

    count = int(entry["count"])
    return {
        "allowed": count <= MAX_REQUESTS_PER_WINDOW,
        "count": count,
        "remaining": max(0, MAX_REQUESTS_PER_WINDOW - count),
        "resetInSeconds": max(1, math.ceil(entry["reset_at"] - now)),
    }


def evaluate_rule_chatbot(message: str) -> Optional[Dict[str, Any]]:
    """Deterministic rule engine for common Jayashree boutique queries."""
    text = message.lower()

    if any(k in text for k in ("admin", "password", "secret", "api key", "env", "database")):
        return {
            "intent": "security_refusal",
            "answer": (
                "I cannot share internal system configurations, credentials, or admin details. "
                "How can I help you with our fashion collections or store policies?"
            ),
        }

    if any(k in text for k in ("cancel", "refund", "return")):
        return {
            "intent": "cancellation_policy",
            "answer": (
                "Orders can be cancelled within 24 hours of placing them under "
                "'Your Account → My Orders' using the 'Hold to Cancel' button. "
                "Online refunds depend on payment method (Wallets: 0–3 days, UPI: 2–7 days, "
                "Net Banking: 2–10 days, Cards: 5–10 days)."
            ),
        }

    if any(k in text for k in ("shipping", "delivery", "deliver")):
        return {
            "intent": "delivery_policy",
            "answer": "Standard delivery takes 5–7 business days across India with free shipping.",
        }

    if any(k in text for k in ("custom", "measure", "stitch", "tailor")):
        return {
            "intent": "customisation_policy",
            "answer": (
                "You can submit custom measurements via our Customisation page (#/customisation). "
                "Our design team responds within 24–48 hours."
            ),
        }

    if any(k in text for k in ("contact", "phone", "whatsapp", "email", "support", "help")):
        return {
            "intent": "contact_info",
            "answer": (
                "You can reach us on Phone/WhatsApp at +91 9177976293, email "
                "designerjayashree9@gmail.com, or visit our Help Centre (#/help)."
            ),
        }

    if any(k in text for k in ("collection", "bridal", "ethnic", "western", "kids", "women", "price")):
        return {
            "intent": "collections_overview",
            "answer": (
                "We offer Women's Wear, Kids' Wear, Bridal Wear, Ethnic Wear, and Western Wear, "
                "with prices ranging from ₹299 (Kids' Casual) up to ₹69,999 (Bridal Lehengas)."
            ),
        }

    return None


async def handle_chat_message(
    message: Optional[str],
    history: Optional[List[Dict[str, Any]]] = None,
    auth_user: Optional[Dict[str, Any]] = None,
    client_ip: str = "127.0.0.1",
) -> Dict[str, Any]:
    """Process an incoming chat request with rate limiting, rules, and OpenAI fallback."""
    rate_limit = check_rate_limit(client_ip)
    if not rate_limit["allowed"]:
        return {
            "status": 429,
            "success": False,
            "error": (
                f"Too many requests. Please wait {rate_limit['resetInSeconds']} seconds "
                "before sending another message."
            ),
            "answer": "You are sending messages too quickly. Please wait a moment before asking again.",
        }

    cleaned = (message or "").strip()
    if not cleaned:
        return {
            "status": 400,
            "success": False,
            "answer": "Welcome to Jayashree! How can I help you today?",
        }

    if len(cleaned) > 500:
        return {
            "status": 400,
            "success": False,
            "answer": "Your message is too long. Please keep your question under 500 characters.",
        }

    if ORDER_QUERY_PATTERN.search(cleaned) and not auth_user:
        return {
            "status": 200,
            "success": True,
            "source": "auth_prompt",
            "answer": (
                "To view your order status or cancel an order, please sign in to your Jayashree "
                "account and visit [Your Account → My Orders](#/account). You can also contact "
                "our support team at +91 9177976293 with your registered phone number."
            ),
        }

    rule_eval = evaluate_rule_chatbot(cleaned)
    if rule_eval:
        return {
            "status": 200,
            "success": True,
            "source": "deterministic_rule",
            "answer": rule_eval["answer"],
            "intent": rule_eval["intent"],
        }

    api_key = os.getenv("OPENAI_API_KEY", "")
    if not api_key or api_key == "your_openai_api_key_here":
        return {
            "status": 200,
            "success": True,
            "source": "rule_fallback_no_api_key",
            "answer": (
                "I'm here to help with Jayashree's fashion collections, product information "
                "and store policies. How can I assist you?"
            ),
        }

    model_to_use = os.getenv("OPENAI_MODEL", "gpt-4o-mini")
    formatted_history: List[Dict[str, str]] = []
    if isinstance(history, list):
        for turn in history[-4:]:
            if isinstance(turn, dict) and turn.get("role") in ("user", "assistant"):
                formatted_history.append(
                    {"role": turn["role"], "content": str(turn.get("content") or "")[:300]}
                )

    messages = [{"role": "system", "content": SYSTEM_PROMPT}, *formatted_history, {"role": "user", "content": cleaned}]

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                "https://api.openai.com/v1/chat/completions",
                headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
                json={"model": model_to_use, "messages": messages, "max_completion_tokens": 250},
            )
            resp.raise_for_status()
            data = resp.json()
            ai_reply = (
                data.get("choices", [{}])[0]
                .get("message", {})
                .get("content", "")
                .strip()
            )
            if ai_reply:
                return {
                    "status": 200,
                    "success": True,
                    "source": "openai_api",
                    "model": model_to_use,
                    "answer": ai_reply,
                }
    except Exception:
        pass

    return {
        "status": 200,
        "success": True,
        "source": "rule_fallback_api_error",
        "answer": (
            "I'm sorry, I'm currently unable to process your request with our AI service. "
            "Please visit our [Help Centre](#/help) or contact us directly at +91 9177976293."
        ),
    }
