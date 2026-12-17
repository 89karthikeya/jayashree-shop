"""Vercel Python Serverless Entrypoint exposing the FastAPI application."""

from python_backend.app import app

__all__ = ["app"]
