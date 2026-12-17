#!/usr/bin/env python3
"""Lightweight repository secret and insecure-config scanner.

Scans text files under --root (or SCAN_ROOT / current directory) for common
hardcoded API keys, private keys, DB credential URIs, and permissive CORS
patterns while masking matched secret previews before printing.
"""

from __future__ import annotations

import argparse
import os
import re
import sys
from pathlib import Path

SKIP_DIRS = {
    ".git",
    "node_modules",
    ".venv",
    "venv",
    "__pycache__",
    "dist",
    "build",
    ".next",
    ".turbo",
}

BINARY_EXTS = {
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".webp",
    ".ico",
    ".pdf",
    ".docx",
    ".xlsx",
    ".pptx",
    ".mp4",
    ".webm",
    ".wav",
    ".mp3",
    ".zip",
    ".gz",
    ".woff",
    ".woff2",
    ".ttf",
    ".exe",
    ".dll",
    ".pyc",
}

PLACEHOLDER_HINTS = (
    "example",
    "placeholder",
    "changeme",
    "your_",
    "your-",
    "dummy",
    "sample",
    "test_only",
    "replace_me",
)

SECRET_RULES: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("private-key-header", re.compile(r"-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----")),
    ("openai-or-sk-key", re.compile(r"\bsk-[A-Za-z0-9]{20,}\b")),
    ("vieneu-api-key", re.compile(r"\bvn_sk_[A-Za-z0-9]{16,}\b")),
    ("github-token", re.compile(r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{30,}\b")),
    ("google-api-key", re.compile(r"\bAIza[0-9A-Za-z\-_]{35}\b")),
    ("aws-access-key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("slack-token", re.compile(r"\bxox[baprs]-[0-9A-Za-z-]{10,}\b")),
    (
        "db-uri-with-password",
        re.compile(r"\b(?:postgres|postgresql|mysql|mongodb(?:\+srv)?|redis)://[^:\s'\"]+:[^@\s'\"]+@[^\s'\"]+"),
    ),
    (
        "hardcoded-secret-assignment",
        re.compile(
            r"""(?i)\b(?:api_key|apikey|secret_key|jwt_secret|access_token|private_key|db_password|password)\b\s*[:=]\s*["']([^"'\n]{12,})["']"""
        ),
    ),
)

CORS_WILDCARD_RE = re.compile(r"""(?i)Access-Control-Allow-Origin['"`:\s=]+\*""")
CORS_CRED_RE = re.compile(r"""(?i)(?:Access-Control-Allow-Credentials['"`:\s=]+true|credentials\s*:\s*true)""")


def mask_value(text: str) -> str:
    """Return a shortened, masked preview so secrets never appear in logs."""
    cleaned = text.strip()
    if len(cleaned) <= 10:
        return "***"
    return f"{cleaned[:4]}...{cleaned[-4:]}"


def is_placeholder(text: str) -> bool:
    """Check whether a matched assignment value looks like documentation or template text."""
    lower = text.lower()
    if any(hint in lower for hint in PLACEHOLDER_HINTS):
        return True
    return "<" in text and ">" in text or "${" in text


def iter_candidate_files(root: Path):
    """Yield non-binary files under root while skipping ignored directories."""
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        for filename in filenames:
            path = Path(dirpath) / filename
            if path.suffix.lower() in BINARY_EXTS:
                continue
            yield path


def scan_file(path: Path, root: Path) -> list[str]:
    """Scan one file and return formatted finding strings."""
    try:
        content = path.read_text(encoding="utf-8")
    except (UnicodeDecodeError, OSError):
        return []

    rel_path = path.relative_to(root).as_posix()
    findings: list[str] = []

    for line_no, line in enumerate(content.splitlines(), start=1):
        for rule_name, pattern in SECRET_RULES:
            match = pattern.search(line)
            if not match:
                continue
            captured = match.group(1) if match.lastindex else match.group(0)
            if rule_name == "hardcoded-secret-assignment" and is_placeholder(captured):
                continue
            findings.append(f"{rel_path}:{line_no} [{rule_name}] {mask_value(captured)}")

    if path.suffix.lower() not in {".md", ".txt"} and CORS_WILDCARD_RE.search(content) and CORS_CRED_RE.search(content):
        findings.append(f"{rel_path}:1 [cors-wildcard-with-credentials] wildcard origin combined with credentials=true")

    return findings


def main() -> int:
    parser = argparse.ArgumentParser(description="Scan repository for leaked secrets and insecure CORS patterns.")
    parser.add_argument(
        "--root",
        default=os.environ.get("SCAN_ROOT", "."),
        help="Root directory to scan (default: SCAN_ROOT env var or current directory).",
    )
    parser.add_argument(
        "--warn-only",
        action="store_true",
        help="Exit with code 0 even when findings are detected.",
    )
    args = parser.parse_args()

    root = Path(args.root).resolve()
    if not root.is_dir():
        print(f"Scan root does not exist or is not a directory: {root}", file=sys.stderr)
        return 2

    all_findings: list[str] = []
    for candidate in iter_candidate_files(root):
        all_findings.extend(scan_file(candidate, root))

    if not all_findings:
        print(f"OK: No hardcoded secrets or wildcard-CORS-with-credentials findings under {root}")
        return 0

    print(f"FOUND {len(all_findings)} potential security issue(s) under {root}:")
    for item in all_findings:
        print(f"  - {item}")

    return 0 if args.warn_only else 1


if __name__ == "__main__":
    raise SystemExit(main())
