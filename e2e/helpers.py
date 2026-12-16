"""Core E2E infrastructure helpers using pure Python 3.11 stdlib + playwright.sync_api."""

from __future__ import annotations

import functools
import http.server
import os
import re
import socketserver
import threading
import time
import urllib.parse
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Iterable, Literal, Optional

from playwright.sync_api import Locator, Page, expect

SurfaceName = Literal["guest", "couple", "admin"]

# ---------------------------------------------------------------------------
# Test Registry
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class TestCase:
    id: str
    tier: int
    area: str
    name: str
    fn: Callable[[Page, str], None]


_REGISTRY: list[TestCase] = []


def register_test(
    test_id: str, tier: int, area: str, name: str
) -> Callable[[Callable[[Page, str], None]], Callable[[Page, str], None]]:
    """Decorator registering an E2E test function in deterministic order."""

    def decorator(fn: Callable[[Page, str], None]) -> Callable[[Page, str], None]:
        for existing in _REGISTRY:
            if existing.id == test_id:
                raise ValueError(f"Duplicate test ID registered: {test_id}")
        _REGISTRY.append(
            TestCase(id=test_id, tier=tier, area=area, name=name, fn=fn)
        )
        return fn

    return decorator


def get_registered_tests() -> list[TestCase]:
    """Return all registered tests ordered by tier then registration order."""
    return sorted(_REGISTRY, key=lambda t: (t.tier, _REGISTRY.index(t)))


# ---------------------------------------------------------------------------
# Local SPA Static HTTP Server (Explicit MIME Map + SPA Route Fallback)
# ---------------------------------------------------------------------------

ASSET_EXTENSIONS = {
    ".js",
    ".mjs",
    ".cjs",
    ".css",
    ".html",
    ".htm",
    ".svg",
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".webp",
    ".ico",
    ".woff",
    ".woff2",
    ".ttf",
    ".otf",
    ".eot",
    ".json",
    ".map",
    ".wasm",
    ".txt",
    ".xml",
    ".csv",
}


class SpaStaticHandler(http.server.SimpleHTTPRequestHandler):
    """Static HTTP handler with deterministic Windows MIME types and SPA fallback."""

    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        "": "application/octet-stream",
        ".html": "text/html; charset=utf-8",
        ".htm": "text/html; charset=utf-8",
        ".js": "application/javascript; charset=utf-8",
        ".mjs": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".svg": "image/svg+xml",
        ".woff2": "font/woff2",
        ".woff": "font/woff",
        ".json": "application/json; charset=utf-8",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".ico": "image/x-icon",
        ".map": "application/json; charset=utf-8",
        ".wasm": "application/wasm",
    }

    def log_message(self, format: str, *args: object) -> None:
        # Suppress noisy HTTP access logs during test execution.
        return

    def _resolve_candidate(self) -> tuple[str, Path, bool]:
        parsed = urllib.parse.urlsplit(self.path)
        clean_path = urllib.parse.unquote(parsed.path)
        translated = Path(self.translate_path(clean_path))
        if translated.is_dir():
            index_candidate = translated / "index.html"
            if index_candidate.is_file():
                return clean_path, index_candidate, True
        if translated.is_file():
            return clean_path, translated, True
        return clean_path, translated, False

    def _is_asset_request(self, clean_path: str) -> bool:
        suffix = Path(clean_path).suffix.lower()
        if suffix in ASSET_EXTENSIONS:
            return True
        if clean_path.startswith("/assets/"):
            return True
        return False

    def _handle_spa_fallback(self, head_only: bool) -> None:
        clean_path, _, exists = self._resolve_candidate()
        if exists:
            if head_only:
                super().do_HEAD()
            else:
                super().do_GET()
            return

        if self._is_asset_request(clean_path):
            self.send_error(404, f"Missing static asset: {clean_path}")
            return

        root_index = Path(self.directory) / "index.html"
        if not root_index.is_file():
            self.send_error(404, "SPA index.html not found")
            return

        payload = root_index.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        if not head_only:
            self.wfile.write(payload)

    def do_GET(self) -> None:
        self._handle_spa_fallback(head_only=False)

    def do_HEAD(self) -> None:
        self._handle_spa_fallback(head_only=True)


class _ThreadingTCPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


class SpaStaticServer:
    """Context-managed ephemeral localhost HTTP server on 127.0.0.1:0."""

    def __init__(self, dist_dir: Path) -> None:
        self.dist_dir = Path(dist_dir).resolve()
        self._server: Optional[_ThreadingTCPServer] = None
        self._thread: Optional[threading.Thread] = None
        self.port: int = 0

    @property
    def base_url(self) -> str:
        if not self.port:
            raise RuntimeError("SpaStaticServer has not been started")
        return f"http://127.0.0.1:{self.port}"

    def start(self) -> str:
        if not self.dist_dir.is_dir():
            raise FileNotFoundError(f"Static directory does not exist: {self.dist_dir}")
        handler = functools.partial(SpaStaticHandler, directory=str(self.dist_dir))
        self._server = _ThreadingTCPServer(("127.0.0.1", 0), handler)
        self.port = int(self._server.server_address[1])
        self._thread = threading.Thread(target=self._server.serve_forever, daemon=True)
        self._thread.start()
        return self.base_url

    def stop(self) -> None:
        if self._server is not None:
            self._server.shutdown()
            self._server.server_close()
            self._server = None
        if self._thread is not None:
            self._thread.join(timeout=2.0)
            self._thread = None

    def __enter__(self) -> "SpaStaticServer":
        self.start()
        return self

    def __exit__(self, exc_type: object, exc: object, tb: object) -> None:
        self.stop()


# ---------------------------------------------------------------------------
# Runtime Hygiene Guards (console.error, pageerror, local HTTP >= 400)
# ---------------------------------------------------------------------------


@dataclass
class PageGuard:
    """Attaches to a Playwright Page and traps runtime console/page/HTTP errors."""

    base_origin: str
    console_errors: list[str] = field(default_factory=list)
    page_errors: list[str] = field(default_factory=list)
    http_errors: list[str] = field(default_factory=list)
    _attached: bool = False

    @classmethod
    def origin_of(cls, url: str) -> str:
        parts = urllib.parse.urlsplit(url)
        return f"{parts.scheme}://{parts.netloc}".lower()

    def attach(self, page: Page) -> "PageGuard":
        if self._attached:
            return self
        self._attached = True
        target_origin = self.origin_of(self.base_origin)

        def on_console(msg: object) -> None:
            msg_type = getattr(msg, "type", "")
            if msg_type == "error":
                loc = getattr(msg, "location", {}) or {}
                loc_str = loc.get("url", "")
                line = loc.get("lineNumber", "")
                text = getattr(msg, "text", str(msg))
                self.console_errors.append(
                    f"console.error: {text} ({loc_str}:{line})"
                )

        def on_pageerror(err: object) -> None:
            self.page_errors.append(f"pageerror: {err}")

        def on_response(res: object) -> None:
            status = getattr(res, "status", 0)
            url = getattr(res, "url", "")
            if status >= 400 and self.origin_of(url) == target_origin:
                self.http_errors.append(f"HTTP {status}: {url}")

        page.on("console", on_console)
        page.on("pageerror", on_pageerror)
        page.on("response", on_response)
        return self

    def is_clean(self) -> bool:
        return (
            not self.console_errors
            and not self.page_errors
            and not self.http_errors
        )

    def reset(self) -> None:
        self.console_errors.clear()
        self.page_errors.clear()
        self.http_errors.clear()

    def summary(self) -> dict[str, list[str]]:
        return {
            "console_errors": list(self.console_errors),
            "page_errors": list(self.page_errors),
            "http_errors": list(self.http_errors),
        }

    def assert_clean(self, context_label: str = "") -> None:
        if self.is_clean():
            return
        prefix = f"[{context_label}] " if context_label else ""
        details = []
        if self.console_errors:
            details.append("Console Errors:\n  - " + "\n  - ".join(self.console_errors))
        if self.page_errors:
            details.append("Uncaught Page Errors:\n  - " + "\n  - ".join(self.page_errors))
        if self.http_errors:
            details.append("Local HTTP >= 400:\n  - " + "\n  - ".join(self.http_errors))
        raise AssertionError(
            f"{prefix}Browser runtime hygiene check failed:\n" + "\n".join(details)
        )


def assert_no_horizontal_overflow(
    page: Page,
    viewports: Iterable[tuple[int, int]] = ((390, 844), (1280, 800)),
    restore_viewport: bool = True,
) -> None:
    """Assert zero horizontal scroll overflow across target viewports."""
    original_vp = page.viewport_size
    try:
        for width, height in viewports:
            page.set_viewport_size({"width": width, "height": height})
            page.wait_for_timeout(60)
            metrics = page.evaluate(
                """() => ({
                    scrollWidth: document.documentElement.scrollWidth,
                    clientWidth: document.documentElement.clientWidth,
                    innerWidth: window.innerWidth,
                })"""
            )
            sw = int(metrics["scrollWidth"])
            cw = int(metrics["clientWidth"])
            if sw > cw:
                raise AssertionError(
                    f"Horizontal overflow detected at viewport {width}x{height}: "
                    f"scrollWidth={sw} > clientWidth={cw} (innerWidth={metrics['innerWidth']})"
                )
    finally:
        if restore_viewport and original_vp:
            page.set_viewport_size(original_vp)
            page.wait_for_timeout(40)


def assert_no_clipped_horizontal_overflow(
    page: Page,
    viewports: Iterable[tuple[int, int]] = ((390, 844),),
    restore_viewport: bool = True,
) -> None:
    """Assert zero document overflow and zero off-screen clipped element rects outside .overflow-x-auto."""
    original_vp = page.viewport_size
    try:
        for width, height in viewports:
            page.set_viewport_size({"width": width, "height": height})
            page.wait_for_timeout(80)
            metrics = page.evaluate(
                """() => {
                    const sw = document.documentElement.scrollWidth;
                    const cw = document.documentElement.clientWidth;
                    const offenders = [];
                    const els = document.body.querySelectorAll('*');
                    for (const el of els) {
                        if (el.closest('.overflow-x-auto')) continue;
                        if (el.classList && el.classList.contains('sr-only')) continue;
                        const cs = getComputedStyle(el);
                        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
                        const r = el.getBoundingClientRect();
                        if (r.width <= 1 && r.height <= 1) continue;
                        if (r.width === 0 || r.height === 0) continue;
                        if (r.right > cw + 2) {
                            offenders.push({
                                tag: el.tagName.toLowerCase(),
                                testid: el.getAttribute('data-testid') || '',
                                cls: String(el.className || '').slice(0, 80),
                                right: Math.round(r.right),
                                text: (el.textContent || '').trim().slice(0, 50),
                            });
                            if (offenders.length >= 10) break;
                        }
                    }
                    return { scrollWidth: sw, clientWidth: cw, offenders };
                }"""
            )
            sw = int(metrics["scrollWidth"])
            cw = int(metrics["clientWidth"])
            if sw > cw:
                raise AssertionError(
                    f"Horizontal scroll overflow at {width}x{height}: scrollWidth={sw} > clientWidth={cw}"
                )
            offenders = metrics["offenders"]
            if offenders:
                raise AssertionError(
                    f"Clipped horizontal overflow detected at {width}x{height} (clientWidth={cw}): "
                    f"{offenders}"
                )
    finally:
        if restore_viewport and original_vp:
            page.set_viewport_size(original_vp)
            page.wait_for_timeout(40)


# ---------------------------------------------------------------------------
# Resilient Locator Helpers (Canonical data-testid + Semantic/ARIA Fallbacks)
# ---------------------------------------------------------------------------


def locate(
    root: Page | Locator,
    testid: str,
    fallback_fn: Optional[Callable[[Page | Locator], Locator]] = None,
    timeout_ms: int = 2500,
) -> Locator:
    """Resolve canonical data-testid first; seamlessly fall back to semantic ARIA/label locator."""
    deadline = time.monotonic() + (timeout_ms / 1000.0)
    primary = root.get_by_test_id(testid)
    if primary.count() > 0:
        return primary
    if fallback_fn is not None:
        fb = fallback_fn(root)
        if fb.count() > 0:
            return fb
    while time.monotonic() < deadline:
        if primary.count() > 0:
            return primary
        if fallback_fn is not None:
            fb = fallback_fn(root)
            if fb.count() > 0:
                return fb
        time.sleep(0.05)
    return primary


def locate_optional(
    root: Page | Locator,
    testid: str,
    fallback_fn: Optional[Callable[[Page | Locator], Locator]] = None,
) -> Optional[Locator]:
    """Return matching Locator immediately if present, else None."""
    primary = root.get_by_test_id(testid)
    if primary.count() > 0:
        return primary
    if fallback_fn is not None:
        fb = fallback_fn(root)
        if fb.count() > 0:
            return fb
    return None


def locate_by_prefix(root: Page | Locator, testid_prefix: str) -> Locator:
    """Return locator matching all elements whose data-testid starts with prefix."""
    return root.locator(f'[data-testid^="{testid_prefix}"]')


def extract_testid_suffix(loc: Locator, prefix: str) -> str:
    """Extract the entity ID suffix from an element's data-testid attribute."""
    tid = loc.get_attribute("data-testid") or ""
    if tid.startswith(prefix):
        return tid[len(prefix) :]
    return tid


# ---------------------------------------------------------------------------
# App Lifecycle, Navigation & Dynamic Entity Discovery Helpers
# ---------------------------------------------------------------------------


def open_app(page: Page, base_url: str) -> None:
    """Load the prototype app cleanly and wait for interactive shell."""
    page.goto(base_url, wait_until="networkidle")
    root = locate(
        page,
        "nav-surface-tabs",
        lambda p: p.get_by_role("tablist").or_(p.locator("header, nav").first),
        timeout_ms=8000,
    )
    expect(root.first).to_be_visible()


def reset_app_storage_and_reload(page: Page, base_url: str) -> None:
    """Clear browser storage and reload cleanly (test isolation helper)."""
    page.evaluate("() => { localStorage.clear(); sessionStorage.clear(); }")
    open_app(page, base_url)


def click_demo_reset(page: Page) -> None:
    """Click the UI Demo Reset button and handle optional confirmation dialog/modal."""
    dialog_seen = False

    def handle_dialog(dialog: object) -> None:
        nonlocal dialog_seen
        dialog_seen = True
        dialog.accept()

    page.once("dialog", handle_dialog)
    btn = locate(
        page,
        "nav-demo-reset-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Reset Demo|Demo Reset", re.I)),
    )
    expect(btn.first).to_be_visible()
    btn.first.click()
    page.wait_for_timeout(150)

    if not dialog_seen:
        confirm_btn = locate_optional(
            page,
            "nav-demo-reset-confirm-btn",
            lambda p: p.get_by_role("dialog").get_by_role(
                "button", name=re.compile(r"Confirm|Reset|Yes", re.I)
            ),
        )
        if confirm_btn is not None and confirm_btn.first.is_visible():
            confirm_btn.first.click()
            page.wait_for_timeout(150)


def switch_surface(page: Page, surface: SurfaceName) -> None:
    """Switch between Guest Micro-Site, Couple Dashboard, and Admin Portal."""
    labels = {
        "guest": re.compile(r"Guest", re.I),
        "couple": re.compile(r"Couple", re.I),
        "admin": re.compile(r"Admin", re.I),
    }
    btn = locate(
        page,
        f"nav-surface-{surface}",
        lambda p: p.get_by_role("tab", name=labels[surface]).or_(
            p.get_by_role("button", name=labels[surface])
        ),
    )
    expect(btn.first).to_be_visible()
    btn.first.click()

    expected_roots = {
        "guest": ("guest-microsite-root", lambda p: p.locator("main").first),
        "couple": ("couple-dashboard-root", lambda p: p.locator("main").first),
        "admin": ("admin-portal-root", lambda p: p.locator("main").first),
    }
    tid, fb = expected_roots[surface]
    expect(locate(page, tid, fb, timeout_ms=5000).first).to_be_visible()


def get_wedding_selector(page: Page) -> Locator:
    return locate(
        page,
        "nav-wedding-selector",
        lambda p: p.get_by_label(re.compile(r"Wedding|Select Wedding", re.I)).or_(
            p.get_by_role("combobox")
        ),
    )


def list_wedding_options(page: Page) -> list[tuple[str, str]]:
    """Return list of (option_value, option_label) pairs from the wedding selector."""
    selector = get_wedding_selector(page).first
    expect(selector).to_be_visible()
    tag = selector.evaluate("el => el.tagName.toLowerCase()")
    if tag == "select":
        options = selector.evaluate(
            """el => Array.from(el.options).map(o => [o.value, (o.textContent || '').trim()])"""
        )
        return [(str(v), str(t)) for v, t in options]
    selector.click()
    opts = page.get_by_role("option")
    count = opts.count()
    result = []
    for i in range(count):
        txt = (opts.nth(i).text_content() or "").strip()
        val = opts.nth(i).get_attribute("data-value") or txt
        result.append((val, txt))
    page.keyboard.press("Escape")
    return result


def select_wedding_by_value(page: Page, value: str) -> None:
    selector = get_wedding_selector(page).first
    expect(selector).to_be_visible()
    tag = selector.evaluate("el => el.tagName.toLowerCase()")
    if tag == "select":
        selector.select_option(value=value)
    else:
        selector.click()
        page.get_by_role("option").filter(has_text=value).first.click()
    page.wait_for_timeout(120)


def get_active_wedding_status(page: Page) -> str:
    badge = locate(
        page,
        "nav-active-wedding-status",
        lambda p: p.locator("header").get_by_text(
            re.compile(
                r"\b(LIVE|KYC[_\s]+PENDING|ACTION[_\s]+REQUIRED|DRAFT|LOCKED|CANCELLED)\b",
                re.I,
            )
        ),
    )
    txt = (badge.first.text_content() or "").strip().upper()
    m = re.search(
        r"\b(LIVE|KYC[_\s]+PENDING|ACTION[_\s]+REQUIRED|DRAFT|LOCKED|CANCELLED)\b", txt
    )
    return re.sub(r"\s+", "_", m.group(1)) if m else txt


def select_wedding_by_status(
    page: Page, target_status: str, index: int = 0
) -> tuple[str, str]:
    """Dynamically select the Nth wedding matching target_status without hardcoding IDs."""
    target_upper = target_status.upper()
    options = list_wedding_options(page)
    matches: list[tuple[str, str]] = []
    for val, label in options:
        select_wedding_by_value(page, val)
        status = get_active_wedding_status(page)
        if status == target_upper:
            matches.append((val, label))
            if len(matches) - 1 == index:
                return (val, label)
    raise AssertionError(
        f"Could not find wedding #{index} with status '{target_status}'. "
        f"Available options: {options}"
    )


def select_wedding_by_label_regex(page: Page, pattern: str) -> tuple[str, str]:
    rx = re.compile(pattern, re.I)
    for val, label in list_wedding_options(page):
        if rx.search(label):
            select_wedding_by_value(page, val)
            return val, label
    raise AssertionError(f"No wedding option matching /{pattern}/i")


def is_pin_gate_visible(page: Page) -> bool:
    gate = locate_optional(
        page,
        "guest-pin-gate",
        lambda p: p.get_by_role("region", name=re.compile(r"PIN|Invite Code", re.I)).or_(
            p.get_by_role("dialog", name=re.compile(r"PIN|Invite Code", re.I))
        ),
    )
    return gate is not None and gate.first.is_visible()


def discover_active_wedding_pin(page: Page) -> str:
    """Discover the active wedding's PIN from Couple Site Builder (returns '' if one-way hashed)."""
    switch_surface(page, "couple")
    tab = locate_optional(
        page,
        "couple-tab-builder",
        lambda p: p.get_by_role("tab", name=re.compile(r"Site Builder|Builder|Goals", re.I)),
    )
    if tab is not None and tab.first.is_visible():
        tab.first.click()
    pin_input = locate(
        page,
        "couple-pin-input",
        lambda p: p.get_by_label(re.compile(r"Invite PIN|PIN", re.I)),
    )
    pin_val = (pin_input.first.input_value() or "").strip()
    switch_surface(page, "guest")
    return pin_val


def _submit_guest_pin(page: Page, pin: str) -> None:
    pin_input = locate(
        page,
        "guest-pin-input",
        lambda p: p.get_by_label(re.compile(r"PIN|Invite PIN", re.I)),
    )
    pin_input.first.fill(pin)
    submit_btn = locate(
        page,
        "guest-pin-submit-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Unlock|Enter|Verify PIN", re.I)),
    )
    submit_btn.first.click()
    page.wait_for_timeout(150)


def unlock_pin_if_present(page: Page, pin: Optional[str] = None) -> None:
    """If the Guest Micro-Site is behind a PIN gate, probe/set PIN and unlock."""
    if not is_pin_gate_visible(page):
        return

    if pin is not None and pin.strip():
        candidates = [pin.strip()]
    else:
        discovered = discover_active_wedding_pin(page)
        candidates = []
        if re.fullmatch(r"\d{4}", discovered):
            candidates.append(discovered)
        if "1212" not in candidates:
            candidates.append("1212")

    for candidate in candidates:
        if not is_pin_gate_visible(page):
            return
        _submit_guest_pin(page, candidate)
        if not is_pin_gate_visible(page):
            return

    if pin is None and is_pin_gate_visible(page):
        switch_surface(page, "couple")
        switch_couple_tab(page, "builder")
        locate(
            page,
            "couple-pin-input",
            lambda p: p.get_by_label(re.compile(r"Invite PIN|PIN", re.I)),
        ).first.fill("4821")
        locate(
            page,
            "couple-save-settings-btn",
            lambda p: p.get_by_role("button", name=re.compile(r"Save.*Settings|Update Site", re.I)),
        ).first.click()
        page.wait_for_timeout(150)
        switch_surface(page, "guest")
        if is_pin_gate_visible(page):
            _submit_guest_pin(page, "4821")

    assert not is_pin_gate_visible(page), (
        "PIN gate remained locked after attempting unlock candidates"
    )


def select_open_live_wedding(page: Page) -> tuple[str, str]:
    """Select a LIVE wedding and ensure any PIN gate is unlocked (preferring no-PIN LIVE)."""
    options = list_wedding_options(page)
    live_candidates: list[tuple[str, str]] = []
    switch_surface(page, "guest")
    for val, label in options:
        select_wedding_by_value(page, val)
        if get_active_wedding_status(page) == "LIVE":
            live_candidates.append((val, label))
            if not is_pin_gate_visible(page):
                return val, label
    if live_candidates:
        val, label = live_candidates[0]
        select_wedding_by_value(page, val)
        unlock_pin_if_present(page)
        return val, label
    raise AssertionError("No LIVE wedding found in seeded dataset")


def switch_guest_tab(
    page: Page, tab_key: Literal["itinerary", "rsvp", "gifting", "receipts"]
) -> None:
    patterns = {
        "itinerary": re.compile(r"Itinerary|Schedule|Events", re.I),
        "rsvp": re.compile(r"RSVP", re.I),
        "gifting": re.compile(r"Bless Our Next Chapter|Gifts|Registry|Gifting", re.I),
        "receipts": re.compile(r"Receipts|Transparency", re.I),
    }
    tab = locate(
        page,
        f"guest-tab-{tab_key}",
        lambda p: p.get_by_role("tab", name=patterns[tab_key]).or_(
            p.get_by_role("button", name=patterns[tab_key])
        ),
    )
    expect(tab.first).to_be_visible()
    tab.first.click()
    page.wait_for_timeout(100)


def switch_couple_tab(
    page: Page, tab_key: Literal["builder", "kyc", "ledger", "rsvps", "share"]
) -> None:
    patterns = {
        "builder": re.compile(r"Site Builder|Builder|Goals", re.I),
        "kyc": re.compile(r"KYC|Verification|Bank", re.I),
        "ledger": re.compile(r"Ledger|Shagun", re.I),
        "rsvps": re.compile(r"RSVP", re.I),
        "share": re.compile(r"QR|Share|WhatsApp", re.I),
    }
    tab = locate(
        page,
        f"couple-tab-{tab_key}",
        lambda p: p.get_by_role("tab", name=patterns[tab_key]).or_(
            p.get_by_role("button", name=patterns[tab_key])
        ),
    )
    expect(tab.first).to_be_visible()
    tab.first.click()
    page.wait_for_timeout(100)


def switch_admin_tab(
    page: Page,
    tab_key: Literal["kyc-queue", "health-board", "exceptions", "scheduler"],
) -> None:
    patterns = {
        "kyc-queue": re.compile(r"KYC Queue|Approval Queue", re.I),
        "health-board": re.compile(r"Health Board|Live Board|Multi-Wedding", re.I),
        "exceptions": re.compile(r"Exceptions|Reconciliation", re.I),
        "scheduler": re.compile(r"Scheduler|Auto-Lock|DPDP", re.I),
    }
    tab = locate(
        page,
        f"admin-tab-{tab_key}",
        lambda p: p.get_by_role("tab", name=patterns[tab_key]).or_(
            p.get_by_role("button", name=patterns[tab_key])
        ),
    )
    expect(tab.first).to_be_visible()
    tab.first.click()
    page.wait_for_timeout(100)


# ---------------------------------------------------------------------------
# Money Parsing & Common Domain Helpers
# ---------------------------------------------------------------------------


def parse_inr_rupees(text: str) -> float:
    """Parse formatted INR rupee string (e.g. '₹1,00,000.50') into float rupees."""
    cleaned = text.replace("\u00a0", " ")
    m = re.search(r"₹\s*([0-9][0-9,]*(?:\.[0-9]+)?)", cleaned)
    if not m:
        m = re.search(r"([0-9][0-9,]*(?:\.[0-9]+)?)", cleaned)
    if not m:
        raise ValueError(f"Could not parse INR amount from text: {text!r}")
    return float(m.group(1).replace(",", ""))


def parse_couple_cap_used_rupees(
    text: str,
    aria_value: Optional[str] = None,
    aria_max: Optional[str] = None,
) -> Optional[float]:
    """Parse couple fees charged against ₹4,999 cap, resilient to label/text order."""
    if aria_value is not None and aria_value.strip():
        try:
            aval = float(aria_value.replace(",", "").strip())
            if aria_max is not None and aria_max.strip():
                amax = float(aria_max.replace(",", "").strip())
                if amax == 4999.0:
                    return aval
                if amax == 499900.0:
                    return aval / 100.0
        except ValueError:
            pass

    cleaned = text.replace("\u00a0", " ")
    m_ratio = re.search(
        r"₹\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*/\s*₹\s*4,?999\b", cleaned
    )
    if m_ratio:
        return float(m_ratio.group(1).replace(",", ""))

    for m_amt in re.finditer(r"₹\s*([0-9][0-9,]*(?:\.[0-9]+)?)", cleaned):
        val = float(m_amt.group(1).replace(",", ""))
        if val < 4999.0:
            return val
    return None


def parse_guest_headcount(text: str) -> int:
    """Parse confirmed guest headcount from `couple-rsvp-total-guests` readout."""
    cleaned = text.replace("\u00a0", " ")
    m_after = re.search(
        r"(\d+)\s*(?:total\s+guests?|confirmed\s+guests?|guests?|attending|headcount)\b",
        cleaned,
        re.I,
    )
    if m_after:
        return int(m_after.group(1))
    m_before = re.search(
        r"(?:total\s+guests?|confirmed\s+headcount|headcount|guests?)\s*[:\-]?\s*(\d+)",
        cleaned,
        re.I,
    )
    if m_before:
        return int(m_before.group(1))
    return int(parse_inr_rupees(cleaned))


def parse_goal_raised_rupees(text: str) -> float:
    """Parse raised rupee amount from `guest-goal-progress-*`, resilient to label order."""
    cleaned = text.replace("\u00a0", " ")
    m_raised = re.search(
        r"raised\s*[:\-]?\s*₹\s*([0-9][0-9,]*(?:\.[0-9]+)?)", cleaned, re.I
    )
    if m_raised:
        return float(m_raised.group(1).replace(",", ""))
    m_ratio = re.search(
        r"₹\s*([0-9][0-9,]*(?:\.[0-9]+)?)\s*(?:/|of)\s*₹", cleaned, re.I
    )
    if m_ratio:
        return float(m_ratio.group(1).replace(",", ""))
    return parse_inr_rupees(cleaned)


def discover_near_cap_live_wedding(page: Page) -> tuple[str, float]:
    """Find a LIVE wedding with non-zero couple fees < ₹4,999 via Admin Health Board."""
    switch_surface(page, "admin")
    switch_admin_tab(page, "health-board")
    rows = locate_by_prefix(page, "admin-health-row-")
    count = rows.count()
    best_id = ""
    best_fee = -1.0
    for i in range(count):
        row = rows.nth(i)
        wid = extract_testid_suffix(row, "admin-health-row-")
        status_cell = locate_optional(page, f"admin-health-status-{wid}")
        status_txt = (
            (status_cell.first.text_content() if status_cell else row.text_content()) or ""
        ).upper()
        if "LIVE" not in status_txt:
            continue

        fee_val: Optional[float] = None
        cap_cell = locate_optional(page, f"admin-health-cap-bar-{wid}")
        if cap_cell is not None:
            aria_val = cap_cell.first.get_attribute("aria-valuenow")
            aria_max = cap_cell.first.get_attribute("aria-valuemax")
            if aria_val is None:
                pb = cap_cell.first.locator('[role="progressbar"]')
                if pb.count() > 0:
                    aria_val = pb.first.get_attribute("aria-valuenow")
                    aria_max = pb.first.get_attribute("aria-valuemax")
            fee_val = parse_couple_cap_used_rupees(
                cap_cell.first.text_content() or "",
                aria_value=aria_val,
                aria_max=aria_max,
            )

        if fee_val is None:
            fee_cell = locate_optional(page, f"admin-health-fee-earned-{wid}")
            if fee_cell is not None:
                fee_val = parse_couple_cap_used_rupees(fee_cell.first.text_content() or "")

        if fee_val is None:
            fee_val = parse_couple_cap_used_rupees(row.text_content() or "")

        if fee_val is not None and 0 < fee_val < 4999.0 and fee_val > best_fee:
            best_fee = fee_val
            best_id = wid
    if not best_id:
        raise AssertionError("No LIVE wedding approaching ₹4,999 fee cap found on Health Board")
    return best_id, best_fee


def fill_checkout_donor_details(
    page: Page,
    *,
    name: str = "Rohan Deshmukh",
    phone: str = "+919820012345",
    email: str = "rohan@example.com",
    relationship: str = "College Friend",
    blessing: str = "Wishing you both endless joy!",
    pan: Optional[str] = None,
    cover_fee: Optional[bool] = None,
    accept_consent: bool = True,
) -> None:
    """Populate the Guest Checkout modal fields cleanly."""
    modal = locate(
        page,
        "guest-checkout-modal",
        lambda p: p.get_by_role("dialog", name=re.compile(r"Checkout|Gift|Blessing", re.I)),
    )
    expect(modal.first).to_be_visible()

    locate(
        modal.first,
        "guest-checkout-name-input",
        lambda m: m.get_by_label(re.compile(r"Full Name|Your Name|Donor Name", re.I)),
    ).first.fill(name)
    locate(
        modal.first,
        "guest-checkout-phone-input",
        lambda m: m.get_by_label(re.compile(r"Phone|Mobile", re.I)),
    ).first.fill(phone)

    email_loc = locate_optional(
        modal.first,
        "guest-checkout-email-input",
        lambda m: m.get_by_label(re.compile(r"Email", re.I)),
    )
    if email_loc is not None and email_loc.first.is_visible():
        email_loc.first.fill(email)

    rel_loc = locate_optional(
        modal.first,
        "guest-checkout-relationship-input",
        lambda m: m.get_by_label(re.compile(r"Relationship", re.I)),
    )
    if rel_loc is not None and rel_loc.first.is_visible():
        tag = rel_loc.first.evaluate("el => el.tagName.toLowerCase()")
        if tag == "select":
            try:
                rel_loc.first.select_option(label=relationship)
            except Exception:
                rel_loc.first.select_option(index=0)
        else:
            rel_loc.first.fill(relationship)

    bless_loc = locate_optional(
        modal.first,
        "guest-checkout-blessing-input",
        lambda m: m.get_by_label(re.compile(r"Blessing|Message", re.I)),
    )
    if bless_loc is not None and bless_loc.first.is_visible():
        bless_loc.first.fill(blessing)

    if cover_fee is not None:
        fee_toggle = locate(
            modal.first,
            "guest-checkout-fee-toggle",
            lambda m: m.get_by_role(
                "checkbox", name=re.compile(r"Cover.*fee|platform fee", re.I)
            ),
        ).first
        if fee_toggle.is_checked() != cover_fee:
            fee_toggle.click()

    if pan is not None:
        pan_input = locate(
            modal.first,
            "guest-checkout-pan-input",
            lambda m: m.get_by_label(re.compile(r"PAN", re.I)),
        )
        expect(pan_input.first).to_be_visible()
        pan_input.first.fill(pan)

    consent_cb = locate(
        modal.first,
        "guest-checkout-consent-checkbox",
        lambda m: m.get_by_role(
            "checkbox", name=re.compile(r"consent|terms|aspirational", re.I)
        ),
    ).first
    if accept_consent and not consent_cb.is_checked():
        consent_cb.check()
    elif not accept_consent and consent_cb.is_checked():
        consent_cb.uncheck()


def complete_gift_checkout(
    page: Page,
    allocations: list[int],
    *,
    name: str = "Rohan Deshmukh",
    phone: str = "+919820012345",
    pan: Optional[str] = None,
    cover_fee: Optional[bool] = True,
    confirm_typo_modal: bool = True,
    simulate_success: bool = True,
) -> Locator:
    """Allocate amounts to goals, go through checkout/UPI, and return receipt or UPI view."""
    switch_guest_tab(page, "gifting")
    amount_inputs = locate_by_prefix(page, "guest-goal-amount-input-")
    count = amount_inputs.count()
    assert count >= len(allocations), (
        f"Expected at least {len(allocations)} goal amount inputs, found {count}"
    )
    for idx, amt in enumerate(allocations):
        amount_inputs.nth(idx).fill(str(amt))

    proceed_btn = locate(
        page,
        "guest-cart-proceed-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Proceed", re.I)),
    ).first
    expect(proceed_btn).to_be_enabled()
    proceed_btn.click()

    fill_checkout_donor_details(
        page, name=name, phone=phone, pan=pan, cover_fee=cover_fee, accept_consent=True
    )

    pay_btn = locate(
        page,
        "guest-checkout-pay-upi-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Pay .* via UPI", re.I)),
    ).first
    expect(pay_btn).to_be_enabled()
    pay_btn.click()

    total_gift = sum(allocations)
    if total_gift > 10000 and confirm_typo_modal:
        typo_modal = locate(
            page,
            "guest-typo-modal",
            lambda p: p.get_by_role(
                "dialog", name=re.compile(r"Confirm.*Amount|Typo|Double-Check", re.I)
            ),
            timeout_ms=3000,
        )
        if typo_modal.count() > 0 and typo_modal.first.is_visible():
            locate(
                typo_modal.first,
                "guest-typo-confirm-btn",
                lambda m: m.get_by_role(
                    "button", name=re.compile(r"Yes, Proceed|Confirm Amount", re.I)
                ),
            ).first.click()

    upi_view = locate(
        page,
        "guest-upi-polling-view",
        lambda p: p.get_by_text(re.compile(r"Confirming with your bank|UPI Intent", re.I)),
        timeout_ms=5000,
    )
    expect(upi_view.first).to_be_visible()

    if simulate_success:
        sim_btn = locate(
            page,
            "guest-upi-simulate-success-btn",
            lambda p: p.get_by_role(
                "button", name=re.compile(r"Simulate UPI Success|Complete Payment", re.I)
            ),
        ).first
        sim_btn.click()
        receipt = locate(
            page,
            "guest-receipt-view",
            lambda p: p.get_by_role("region", name=re.compile(r"Receipt|UTR", re.I)),
            timeout_ms=5000,
        )
        expect(receipt.first).to_be_visible()
        return receipt.first
    else:
        fail_btn = locate(
            page,
            "guest-upi-simulate-fail-btn",
            lambda p: p.get_by_role(
                "button", name=re.compile(r"Simulate.*Fail|Decline", re.I)
            ),
        ).first
        fail_btn.click()
        failure_status = locate(
            page,
            "guest-receipt-status-badge",
            lambda p: p.get_by_role("alert").or_(
                p.get_by_text(re.compile(r"FAILED|Declined|Payment Failed", re.I))
            ),
            timeout_ms=5000,
        ).first
        expect(failure_status).to_be_visible()
        return failure_status
