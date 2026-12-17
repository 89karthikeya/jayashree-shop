"""
Gmail API Email Service for Jayashree Boutique.

Sends transactional emails (order confirmation, customisation order,
cancellation, and direct admin emails) via Gmail REST API using OAuth2
refresh tokens, without requiring heavy external SDKs.
"""

from __future__ import annotations

import base64
import os
from email.message import EmailMessage
from typing import Any, Dict, Optional

import httpx


def is_gmail_configured() -> bool:
    """Return True when Gmail OAuth2 credentials are configured."""
    return bool(
        os.getenv("GMAIL_CLIENT_ID")
        and os.getenv("GMAIL_CLIENT_SECRET")
        and os.getenv("GMAIL_REFRESH_TOKEN")
    )


async def _get_access_token() -> str:
    """Exchange OAuth2 refresh token for a short-lived Gmail access token."""
    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.post(
            "https://oauth2.googleapis.com/token",
            data={
                "client_id": os.getenv("GMAIL_CLIENT_ID", ""),
                "client_secret": os.getenv("GMAIL_CLIENT_SECRET", ""),
                "refresh_token": os.getenv("GMAIL_REFRESH_TOKEN", ""),
                "grant_type": "refresh_token",
            },
        )
        data = resp.json()
        if resp.status_code >= 400 or not data.get("access_token"):
            raise RuntimeError(
                data.get("error_description") or data.get("error") or "Failed to refresh Gmail token"
            )
        return str(data["access_token"])


async def send_gmail_message(to: str, subject: str, html_body: str, text_body: Optional[str] = None) -> Dict[str, Any]:
    """Send an email using the Gmail REST API."""
    if not is_gmail_configured():
        raise RuntimeError("Gmail API credentials are not configured")

    sender = os.getenv("GMAIL_SENDER_EMAIL", "designerjayashree9@gmail.com")
    msg = EmailMessage()
    msg["To"] = to
    msg["From"] = f"Jayashree Fashion <{sender}>"
    msg["Subject"] = subject
    msg.set_content(text_body or subject)
    msg.add_alternative(html_body, subtype="html")

    raw = base64.urlsafe_b64encode(msg.as_bytes()).decode("ascii")
    access_token = await _get_access_token()

    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
            headers={"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"},
            json={"raw": raw},
        )
        data = resp.json()
        if resp.status_code >= 400:
            raise RuntimeError(data.get("error", {}).get("message") or "Gmail send failed")
        return {"messageId": data.get("id", "gmail_sent")}
