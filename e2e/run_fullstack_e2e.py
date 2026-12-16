"""Full-stack end-to-end test against live local Cloudflare Worker + D1 (`wrangler dev --local`)."""

from __future__ import annotations

import hashlib
import hmac
import http.cookiejar
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
from base64 import b64encode
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE_URL = "http://127.0.0.1:8788"
WEBHOOK_SECRET = "dev-webhook-secret"


def http_json(
    opener: urllib.request.OpenerDirector,
    method: str,
    path: str,
    body: dict | None = None,
    headers: dict[str, str] | None = None,
) -> tuple[int, dict]:
    raw = json.dumps(body).encode("utf-8") if body is not None else None
    req_headers = {"Content-Type": "application/json", **(headers or {})}
    req = urllib.request.Request(f"{BASE_URL}{path}", data=raw, method=method, headers=req_headers)
    try:
        with opener.open(req, timeout=10) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read().decode("utf-8"))


def make_opener(*handlers: urllib.request.BaseHandler) -> urllib.request.OpenerDirector:
    return urllib.request.build_opener(urllib.request.ProxyHandler({}), *handlers)


def wait_for_health(proc: subprocess.Popen[str]) -> dict:
    deadline = time.time() + 45
    last_err = None
    opener = make_opener()
    while time.time() < deadline:
        if proc.poll() is not None:
            out = proc.stdout.read() if proc.stdout else ""
            raise RuntimeError(f"wrangler dev exited early ({proc.returncode}):\n{out}")
        try:
            with opener.open(f"{BASE_URL}/api/health", timeout=3) as resp:
                if resp.status == 200:
                    payload = json.loads(resp.read().decode("utf-8"))
                    if payload.get("status") == "ok" and payload.get("db") == "connected":
                        return payload
        except Exception as exc:  # noqa: BLE001
            last_err = exc
        time.sleep(0.5)
    proc.terminate()
    out = proc.stdout.read() if proc.stdout else ""
    raise RuntimeError(f"wrangler dev health check timed out: {last_err}\nLogs:\n{out}")


def main() -> int:
    root = Path(__file__).resolve().parent.parent
    npx_cmd = "npx.cmd" if os.name == "nt" else "npx"

    # Ensure local D1 migrations are applied cleanly
    mig = subprocess.run(
        [npx_cmd, "wrangler", "d1", "migrations", "apply", "varam-db", "--local"],
        cwd=str(root),
        capture_output=True,
        text=True,
        timeout=60,
    )
    if mig.returncode != 0:
        print(mig.stdout)
        print(mig.stderr, file=sys.stderr)
        raise RuntimeError("Failed to apply local D1 migrations")

    proc = subprocess.Popen(
        [npx_cmd, "wrangler", "dev", "--local", "--port", "8788", "--ip", "127.0.0.1"],
        cwd=str(root),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )

    try:
        health = wait_for_health(proc)
        print(f"[fullstack-e2e] /api/health OK: {health}")
        assert health["weddingsCount"] == 6, f"Expected 6 seeded weddings, got {health}"

        # 1. Browser check via Playwright (home + shareable routes + Live D1 toggle + AuthModal)
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1280, "height": 800})
            console_errors: list[str] = []
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("pageerror", lambda err: console_errors.append(str(err)))

            page.goto(BASE_URL, wait_until="networkidle")
            page.locator('[data-testid="nav-api-status"]').wait_for(state="visible", timeout=10000)
            badge_text = page.locator('[data-testid="nav-api-status"]').inner_text()
            assert "D1 Live API Connected" in badge_text, f"Unexpected badge text: {badge_text}"

            # Direct shareable URL route -> /meera-weds-karthik (PIN-protected)
            page.goto(f"{BASE_URL}/meera-weds-karthik", wait_until="networkidle")
            page.locator('[data-testid="guest-pin-input"]').wait_for(state="visible", timeout=10000)

            # Direct shareable URL route -> /ananya-weds-rohan -> toggle Live D1 -> AuthModal login
            page.goto(f"{BASE_URL}/ananya-weds-rohan", wait_until="networkidle")
            page.locator('[data-testid="nav-mode-toggle"]').click()
            assert "Mode: Live D1" in page.locator('[data-testid="nav-mode-toggle"]').inner_text()
            page.locator('[data-testid="nav-auth-btn"]').click()
            page.locator('[data-testid="auth-modal"]').wait_for(state="visible", timeout=5000)
            page.locator('[data-testid="auth-quickfill-couple"]').click()
            page.locator('[data-testid="auth-submit-btn"]').click()
            page.wait_for_timeout(400)
            assert "COUPLE" in page.locator('[data-testid="nav-auth-btn"]').inner_text()

            assert not console_errors, f"Browser console errors: {console_errors}"
            browser.close()
        print("[fullstack-e2e] Browser SPA + Shareable URLs + Live D1 Mode + AuthModal PASS")

        # 2. Guest RSVP -> Multi-goal Order -> HMAC Webhook -> Receipt
        guest_opener = make_opener()
        st_rsvp, rsvp_json = http_json(
            guest_opener,
            "POST",
            "/api/weddings/ananya-weds-rohan/rsvps",
            {
                "guestName": "Fullstack Guest",
                "guestPhone": "9820707070",
                "headcount": 3,
                "attendingEventIds": ["evt_ar_1", "evt_ar_2"],
                "notes": "Live D1 check",
            },
        )
        assert st_rsvp in (200, 201), f"RSVP failed: {st_rsvp} {rsvp_json}"
        assert rsvp_json["rsvp"]["guestPhone"] == "+919820707070"

        st_ord, ord_json = http_json(
            guest_opener,
            "POST",
            "/api/weddings/ananya-weds-rohan/orders",
            {
                "guestName": "Fullstack Donor",
                "guestPhone": "9820707070",
                "guestEmail": "donor@example.in",
                "relationship": "Friend",
                "blessingMessage": "Heartiest congratulations!",
                "feeBearer": "GUEST",
                "consentAccepted": True,
                "allocations": [
                    {"goalId": "goal_ar_1", "amountPaise": 100_000},
                    {"goalId": "goal_ar_2", "amountPaise": 100_000},
                ],
            },
        )
        assert st_ord == 201, f"Order failed: {st_ord} {ord_json}"
        order_id = ord_json["order"]["id"]
        pa_order_id = ord_json["order"]["paOrderId"]
        assert ord_json["order"]["status"] == "PENDING"
        assert ord_json["order"]["totalPayablePaise"] == 205_000

        # Sign HMAC-SHA256 webhook against local dev default secret
        ts = str(int(time.time()))
        wh_body = {
            "orderId": order_id,
            "paOrderId": pa_order_id,
            "paPaymentId": f"cf_pay_e2e_{order_id[-6:]}",
            "bankUtr": "631488776655",
            "outcome": "CAPTURED",
        }
        raw_wh = json.dumps(wh_body)
        digest = hmac.new(
            WEBHOOK_SECRET.encode("utf-8"),
            f"{ts}{raw_wh}".encode("utf-8"),
            hashlib.sha256,
        ).digest()
        sig = b64encode(digest).decode("ascii")
        st_wh, wh_json = http_json(
            guest_opener,
            "POST",
            "/api/webhooks/cashfree",
            wh_body,
            headers={"x-webhook-timestamp": ts, "x-webhook-signature": sig},
        )
        assert st_wh == 200, f"Webhook failed: {st_wh} {wh_json}"
        assert wh_json["order"]["status"] == "CAPTURED"
        assert wh_json["order"]["bankUtr"] == "631488776655"

        st_rec, rec_json = http_json(guest_opener, "GET", f"/api/orders/{order_id}")
        assert st_rec == 200 and rec_json["order"]["status"] == "CAPTURED"
        print("[fullstack-e2e] Guest RSVP + Multi-goal Order + HMAC Webhook + UTR Receipt PASS")

        # 3. Couple login -> Settings patch -> Persistence readback -> Ledger CSV
        couple_jar = http.cookiejar.CookieJar()
        couple_opener = make_opener(urllib.request.HTTPCookieProcessor(couple_jar))
        st_login, login_json = http_json(
            couple_opener,
            "POST",
            "/api/auth/login",
            {"email": "ananya.sharma@example.in", "password": "varam-dev-pass"},
        )
        assert st_login == 200 and login_json["user"]["role"] == "COUPLE"

        st_patch, patch_json = http_json(
            couple_opener,
            "PATCH",
            "/api/couple/weddings/wed_ananya_rohan/settings",
            {"city": "Udaipur, RJ (D1 Verified)"},
        )
        assert st_patch == 200 and patch_json["wedding"]["city"] == "Udaipur, RJ (D1 Verified)"

        st_dash, dash_json = http_json(couple_opener, "GET", "/api/couple/weddings/wed_ananya_rohan")
        assert st_dash == 200
        assert dash_json["wedding"]["city"] == "Udaipur, RJ (D1 Verified)"
        assert any(o["id"] == order_id for o in dash_json["giftOrders"])

        with couple_opener.open(f"{BASE_URL}/api/couple/weddings/wed_ananya_rohan/ledger.csv", timeout=5) as csv_resp:
            assert csv_resp.status == 200
            csv_bytes = csv_resp.read()
            assert csv_bytes.startswith(b"\xef\xbb\xbf"), "Missing UTF-8 BOM in CSV"
        print("[fullstack-e2e] Couple Auth + D1 Settings Persistence + Ledger CSV PASS")

        # 4. Admin login -> Overview + Scheduler Run
        admin_jar = http.cookiejar.CookieJar()
        admin_opener = make_opener(urllib.request.HTTPCookieProcessor(admin_jar))
        st_adm_login, adm_login_json = http_json(
            admin_opener,
            "POST",
            "/api/auth/login",
            {"email": "ops@shagunsetu.example.in", "password": "varam-dev-pass"},
        )
        assert st_adm_login == 200 and adm_login_json["user"]["role"] == "ADMIN"

        st_ov, ov_json = http_json(admin_opener, "GET", "/api/admin/overview")
        assert st_ov == 200 and len(ov_json["weddings"]) == 6

        st_cron, cron_json = http_json(admin_opener, "POST", "/api/admin/scheduler/run", {})
        assert st_cron == 200 and "ranAt" in cron_json
        print("[fullstack-e2e] Admin Auth + Overview + Scheduler Maintenance PASS")
        return 0
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()


if __name__ == "__main__":
    raise SystemExit(main())
