"""CLI test runner for the opaque-box Python Playwright E2E suite."""

from __future__ import annotations

import argparse
import contextlib
import ctypes
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import traceback
import urllib.error
import urllib.request
from pathlib import Path
from typing import IO, Any, Iterator, Optional

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from playwright.sync_api import Browser, Playwright, sync_playwright  # noqa: E402

from e2e.helpers import (  # noqa: E402
    PageGuard,
    SpaStaticServer,
    TestCase,
    assert_no_horizontal_overflow,
    get_registered_tests,
)

# Register all 5 tiers of test cases upon import.
from e2e import (  # noqa: E402, F401
    test_tier1_features,
    test_tier2_boundaries,
    test_tier3_flows,
    test_tier4_scenarios,
    test_tier5_adversarial,
)


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _parse_tiers(tier_arg: str) -> set[int]:
    raw = tier_arg.strip().lower()
    if raw == "all":
        return {1, 2, 3, 4, 5}
    tiers: set[int] = set()
    for part in raw.split(","):
        p = part.strip()
        if not p:
            continue
        if p not in {"1", "2", "3", "4", "5"}:
            raise ValueError(f"Invalid --tier value: {part!r}. Use 1,2,3,4,5 or all.")
        tiers.add(int(p))
    if not tiers:
        raise ValueError("No valid tiers specified.")
    return tiers


def _filter_tests(
    tests: list[TestCase], tiers: set[int], substr: Optional[str]
) -> list[TestCase]:
    selected = [t for t in tests if t.tier in tiers]
    if substr:
        needle = substr.lower()
        selected = [
            t
            for t in selected
            if needle in t.id.lower()
            or needle in t.name.lower()
            or needle in t.area.lower()
        ]
    return selected


@contextlib.contextmanager
def _isolated_playwright_cwd() -> Iterator[None]:
    """Run Playwright driver in a temporary CWD so Chromium never drops debug.log in repo root."""
    orig_cwd = os.getcwd()
    with tempfile.TemporaryDirectory(prefix="pw_cwd_") as tmp_cwd:
        try:
            os.chdir(tmp_cwd)
            yield
        finally:
            os.chdir(orig_cwd)


def _launch_browser(
    pw: Playwright, browser_choice: str, headed: bool
) -> tuple[Browser, str]:
    """Launch requested browser with chrome -> chromium -> msedge auto fallback."""
    order = (
        ["chrome", "chromium", "msedge"]
        if browser_choice == "auto"
        else [browser_choice]
    )
    launch_args = ["--disable-logging", "--log-level=3"]
    launch_env = {
        **os.environ,
        "CHROME_LOG_FILE": str(Path(tempfile.gettempdir()) / "playwright_chrome_debug.log"),
    }
    errors: list[str] = []
    for candidate in order:
        try:
            if candidate == "chrome":
                b = pw.chromium.launch(
                    channel="chrome",
                    headless=not headed,
                    args=launch_args,
                    env=launch_env,
                )
                return b, "chrome"
            if candidate == "chromium":
                b = pw.chromium.launch(
                    headless=not headed,
                    args=launch_args,
                    env=launch_env,
                )
                return b, "chromium"
            if candidate == "msedge":
                b = pw.chromium.launch(
                    channel="msedge",
                    headless=not headed,
                    args=launch_args,
                    env=launch_env,
                )
                return b, "msedge"
        except Exception as exc:
            errors.append(f"{candidate}: {exc}")
    raise RuntimeError(
        "Failed to launch any Playwright browser ("
        + ", ".join(order)
        + "):\n  "
        + "\n  ".join(errors)
    )


def _run_npm_build(repo_root: Path) -> None:
    npm_cmd = "npm.cmd" if os.name == "nt" else "npm"
    print(f"[build] Running `{npm_cmd} run build` in {repo_root} ...")
    proc = subprocess.run(
        [npm_cmd, "run", "build"],
        cwd=str(repo_root),
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(
            f"`npm run build` failed with exit code {proc.returncode}:\n"
            f"STDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}"
        )
    print("[build] Build succeeded.")


def _create_win32_kill_on_close_job(proc: subprocess.Popen[str]) -> Optional[int]:
    """Attach a Windows Job Object with KILL_ON_JOB_CLOSE to prevent orphan child trees."""
    if os.name != "nt":
        return None
    try:
        from ctypes import wintypes

        class _IO_COUNTERS(ctypes.Structure):
            _fields_ = [
                ("ReadOperationCount", ctypes.c_uint64),
                ("WriteOperationCount", ctypes.c_uint64),
                ("OtherOperationCount", ctypes.c_uint64),
                ("ReadTransferCount", ctypes.c_uint64),
                ("WriteTransferCount", ctypes.c_uint64),
                ("OtherTransferCount", ctypes.c_uint64),
            ]

        class _JOBOBJECT_BASIC_LIMIT_INFORMATION(ctypes.Structure):
            _fields_ = [
                ("PerProcessUserTimeLimit", ctypes.c_int64),
                ("PerJobUserTimeLimit", ctypes.c_int64),
                ("LimitFlags", wintypes.DWORD),
                ("MinimumWorkingSetSize", ctypes.c_size_t),
                ("MaximumWorkingSetSize", ctypes.c_size_t),
                ("ActiveProcessLimit", wintypes.DWORD),
                ("Affinity", ctypes.c_size_t),
                ("PriorityClass", wintypes.DWORD),
                ("SchedulingClass", wintypes.DWORD),
            ]

        class _JOBOBJECT_EXTENDED_LIMIT_INFORMATION(ctypes.Structure):
            _fields_ = [
                ("BasicLimitInformation", _JOBOBJECT_BASIC_LIMIT_INFORMATION),
                ("IoInfo", _IO_COUNTERS),
                ("ProcessMemoryLimit", ctypes.c_size_t),
                ("JobMemoryLimit", ctypes.c_size_t),
                ("PeakProcessMemoryUsed", ctypes.c_size_t),
                ("PeakJobMemoryUsed", ctypes.c_size_t),
            ]

        kernel32 = ctypes.windll.kernel32
        kernel32.CreateJobObjectW.argtypes = [wintypes.LPVOID, wintypes.LPCWSTR]
        kernel32.CreateJobObjectW.restype = wintypes.HANDLE
        kernel32.SetInformationJobObject.argtypes = [
            wintypes.HANDLE,
            ctypes.c_int,
            wintypes.LPVOID,
            wintypes.DWORD,
        ]
        kernel32.SetInformationJobObject.restype = wintypes.BOOL
        kernel32.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
        kernel32.AssignProcessToJobObject.restype = wintypes.BOOL
        kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
        kernel32.CloseHandle.restype = wintypes.BOOL

        job = kernel32.CreateJobObjectW(None, None)
        if not job:
            return None

        info = _JOBOBJECT_EXTENDED_LIMIT_INFORMATION()
        info.BasicLimitInformation.LimitFlags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        ok_info = kernel32.SetInformationJobObject(
            job, 9, ctypes.byref(info), ctypes.sizeof(info)
        )
        if not ok_info:
            kernel32.CloseHandle(job)
            return None

        proc_handle = getattr(proc, "_handle", None)
        if not proc_handle or not kernel32.AssignProcessToJobObject(job, int(proc_handle)):
            kernel32.CloseHandle(job)
            return None

        return int(job)
    except Exception:
        return None


def _terminate_win32_job(job_handle: int) -> None:
    if os.name != "nt":
        return
    try:
        from ctypes import wintypes

        kernel32 = ctypes.windll.kernel32
        kernel32.TerminateJobObject.argtypes = [wintypes.HANDLE, wintypes.UINT]
        kernel32.TerminateJobObject.restype = wintypes.BOOL
        kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
        kernel32.CloseHandle.restype = wintypes.BOOL
        kernel32.TerminateJobObject(wintypes.HANDLE(job_handle), 1)
        kernel32.CloseHandle(wintypes.HANDLE(job_handle))
    except Exception:
        pass


class _PreviewProcessServer:
    """Context-managed Vite preview process on 127.0.0.1:<free_port>."""

    def __init__(self, repo_root: Path) -> None:
        self.repo_root = repo_root
        self.port = _find_free_port()
        self.base_url = f"http://127.0.0.1:{self.port}"
        self._proc: Optional[subprocess.Popen[str]] = None
        self._job_handle: Optional[int] = None
        self._stdout_file: Optional[IO[str]] = None
        self._stderr_file: Optional[IO[str]] = None

    def _read_and_close_logs(self) -> tuple[str, str]:
        out = ""
        err = ""
        if self._stdout_file is not None:
            try:
                self._stdout_file.flush()
                self._stdout_file.seek(0)
                out = self._stdout_file.read()
            except Exception:
                pass
            try:
                self._stdout_file.close()
            except Exception:
                pass
            self._stdout_file = None
        if self._stderr_file is not None:
            try:
                self._stderr_file.flush()
                self._stderr_file.seek(0)
                err = self._stderr_file.read()
            except Exception:
                pass
            try:
                self._stderr_file.close()
            except Exception:
                pass
            self._stderr_file = None
        return out, err

    def start(self) -> str:
        vite_js = self.repo_root / "node_modules" / "vite" / "bin" / "vite.js"
        if vite_js.is_file():
            cmd = [
                "node",
                str(vite_js),
                "preview",
                "--host",
                "127.0.0.1",
                "--port",
                str(self.port),
            ]
        else:
            npm_cmd = "npm.cmd" if os.name == "nt" else "npm"
            cmd = [
                npm_cmd,
                "run",
                "preview",
                "--",
                "--host",
                "127.0.0.1",
                "--port",
                str(self.port),
            ]

        self._stdout_file = tempfile.TemporaryFile(mode="w+", encoding="utf-8")
        self._stderr_file = tempfile.TemporaryFile(mode="w+", encoding="utf-8")
        self._proc = subprocess.Popen(
            cmd,
            cwd=str(self.repo_root),
            stdout=self._stdout_file,
            stderr=self._stderr_file,
            text=True,
        )
        self._job_handle = _create_win32_kill_on_close_job(self._proc)

        # Bypass HTTP_PROXY/HTTPS_PROXY when polling localhost preview readiness.
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        deadline = time.monotonic() + 20.0
        while time.monotonic() < deadline:
            if self._proc.poll() is not None:
                rc = self._proc.returncode
                out, err = self._read_and_close_logs()
                self.stop()
                raise RuntimeError(
                    f"`vite preview` exited early ({rc}):\n{out}\n{err}"
                )
            try:
                with opener.open(self.base_url, timeout=1.0) as resp:
                    if resp.status < 500:
                        return self.base_url
            except (urllib.error.URLError, TimeoutError):
                time.sleep(0.2)

        out, err = self._read_and_close_logs()
        self.stop()
        raise TimeoutError(
            f"Timed out waiting for preview server at {self.base_url}\n{out}\n{err}"
        )

    def stop(self) -> None:
        if self._job_handle is not None:
            _terminate_win32_job(self._job_handle)
            self._job_handle = None
        elif self._proc is not None and self._proc.poll() is None:
            if os.name == "nt":
                try:
                    subprocess.run(
                        ["taskkill", "/F", "/T", "/PID", str(self._proc.pid)],
                        capture_output=True,
                        check=False,
                        timeout=5.0,
                    )
                except Exception:
                    pass
            if self._proc.poll() is None:
                self._proc.terminate()

        if self._proc is not None:
            try:
                self._proc.wait(timeout=5.0)
            except subprocess.TimeoutExpired:
                self._proc.kill()
                try:
                    self._proc.wait(timeout=2.0)
                except subprocess.TimeoutExpired:
                    pass
            self._proc = None

        self._read_and_close_logs()

    def __enter__(self) -> "_PreviewProcessServer":
        self.start()
        return self

    def __exit__(self, exc_type: object, exc: object, tb: object) -> None:
        self.stop()


def _write_json_report(report: dict[str, Any], target: Optional[str]) -> None:
    if not target:
        return
    serialized = json.dumps(report, indent=2)
    if target == "-":
        print(serialized)
    else:
        out_path = Path(target)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(serialized, encoding="utf-8")


def run_smoke_test(browser_choice: str, headed: bool, timeout_ms: int) -> int:
    """Self-contained pre-M3 validation exercising server, browser, guards, overflow & storage."""
    print("[smoke-test] Running self-contained Playwright & SpaStaticServer smoke test...")
    with tempfile.TemporaryDirectory(prefix="e2e_smoke_") as tmp_dir:
        root = Path(tmp_dir)
        (root / "app.mjs").write_text(
            """
export function bootSmokeApp() {
  const statusEl = document.getElementById("smoke-status");
  const btn = document.getElementById("smoke-save-btn");
  const csvBtn = document.getElementById("smoke-csv-btn");
  localStorage.setItem("smoke_boot", "ok");
  statusEl.textContent = "READY:" + localStorage.getItem("smoke_boot");

  btn.addEventListener("click", () => {
    const cur = Number(localStorage.getItem("smoke_clicks") || "0") + 1;
    localStorage.setItem("smoke_clicks", String(cur));
    statusEl.textContent = "CLICKS:" + cur;
  });

  csvBtn.addEventListener("click", () => {
    const blob = new Blob(["Donor,Amount\\nAsha,1000\\n"], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "smoke.csv";
    a.click();
  });

  if (window.location.search.includes("trigger_errors=1")) {
    console.error("SMOKE_EXPECTED_CONSOLE_ERROR");
    fetch("/missing-asset.js");
    setTimeout(() => {
      throw new Error("SMOKE_EXPECTED_PAGE_ERROR");
    }, 10);
  }
}
""".strip(),
            encoding="utf-8",
        )
        (root / "index.html").write_text(
            """<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="icon" href="data:," />
  <title>E2E Smoke Fixture</title>
  <style>
    body { margin: 0; font-family: sans-serif; padding: 16px; box-sizing: border-box; }
    main { max-width: 100%; }
  </style>
</head>
<body>
  <main data-testid="smoke-root">
    <h1>Smoke Fixture</h1>
    <p id="smoke-status" data-testid="smoke-status">BOOTING</p>
    <button id="smoke-save-btn" data-testid="smoke-save-btn" type="button">Increment</button>
    <button id="smoke-csv-btn" data-testid="smoke-csv-btn" type="button">Download CSV</button>
  </main>
  <script type="module">
    import { bootSmokeApp } from "/app.mjs";
    bootSmokeApp();
  </script>
</body>
</html>
""",
            encoding="utf-8",
        )

        with SpaStaticServer(root) as srv:
            with _isolated_playwright_cwd():
                with sync_playwright() as pw:
                    browser, resolved_name = _launch_browser(pw, browser_choice, headed)
                    try:
                        # 1. Positive verification: ES module (.mjs MIME), DOM, localStorage, reload, CSV, overflow
                        ctx = browser.new_context(viewport={"width": 1280, "height": 800})
                        page = ctx.new_page()
                        page.set_default_timeout(timeout_ms)
                        guard = PageGuard(srv.base_url).attach(page)

                        page.goto(srv.base_url, wait_until="networkidle")
                        assert page.get_by_test_id("smoke-status").text_content() == "READY:ok"
                        page.get_by_test_id("smoke-save-btn").click()
                        assert page.get_by_test_id("smoke-status").text_content() == "CLICKS:1"

                        # Verify SPA fallback returns index.html with 200 on extensionless route
                        page.goto(f"{srv.base_url}/couple/onboarding", wait_until="networkidle")
                        assert page.get_by_test_id("smoke-status").text_content() == "READY:ok"

                        # Verify CSV download capture
                        with page.expect_download() as dl_info:
                            page.get_by_test_id("smoke-csv-btn").click()
                        dl_path = dl_info.value.path()
                        csv_text = Path(dl_path).read_text(encoding="utf-8")
                        assert "Donor,Amount" in csv_text and "Asha,1000" in csv_text

                        # Verify dual-viewport horizontal overflow guard
                        assert_no_horizontal_overflow(page, viewports=((390, 844), (1280, 800)))
                        guard.assert_clean("smoke-positive")
                        ctx.close()

                        # 2. Negative verification: confirm PageGuard catches console.error, pageerror & 404
                        neg_ctx = browser.new_context(viewport={"width": 1280, "height": 800})
                        neg_page = neg_ctx.new_page()
                        neg_page.set_default_timeout(timeout_ms)
                        neg_guard = PageGuard(srv.base_url).attach(neg_page)
                        neg_page.goto(f"{srv.base_url}/?trigger_errors=1", wait_until="networkidle")
                        neg_page.wait_for_timeout(150)

                        assert any("SMOKE_EXPECTED_CONSOLE_ERROR" in e for e in neg_guard.console_errors), (
                            f"Expected console.error trap, got: {neg_guard.console_errors}"
                        )
                        assert any("SMOKE_EXPECTED_PAGE_ERROR" in e for e in neg_guard.page_errors), (
                            f"Expected pageerror trap, got: {neg_guard.page_errors}"
                        )
                        assert any("404" in e and "missing-asset.js" in e for e in neg_guard.http_errors), (
                            f"Expected 404 asset trap, got: {neg_guard.http_errors}"
                        )
                        neg_ctx.close()
                    finally:
                        browser.close()

    print(
        f"[smoke-test] PASS (browser={resolved_name}): .mjs MIME, SPA fallback, "
        "localStorage, CSV download, 390x844/1280x800 overflow, and negative PageGuard traps verified."
    )
    return 0


def run_suite(args: argparse.Namespace) -> int:
    all_tests = get_registered_tests()
    tiers = _parse_tiers(args.tier)
    selected = _filter_tests(all_tests, tiers, args.filter)

    if args.list_tests or args.dry_run:
        tier_counts = {1: 0, 2: 0, 3: 0, 4: 0, 5: 0}
        for t in selected:
            tier_counts[t.tier] += 1
            print(f"[T{t.tier}] {t.id:<10} ({t.area}) — {t.name}")
        print(
            f"\nTotal listed: {len(selected)} "
            f"(T1={tier_counts[1]}, T2={tier_counts[2]}, T3={tier_counts[3]}, T4={tier_counts[4]}, T5={tier_counts[5]})"
        )
        return 0

    if args.smoke_test:
        return run_smoke_test(args.browser, args.headed, args.timeout_ms)

    if not selected:
        print("No tests matched the given --tier / --filter criteria.", file=sys.stderr)
        return 2

    dist_path = Path(args.dist_dir)
    if not dist_path.is_absolute():
        dist_path = (REPO_ROOT / dist_path).resolve()

    if args.build and not args.base_url:
        _run_npm_build(REPO_ROOT)

    server_cm: Any = None
    if args.base_url:
        base_url = args.base_url.rstrip("/")
    elif args.serve_mode == "preview":
        server_cm = _PreviewProcessServer(REPO_ROOT)
    else:
        if not dist_path.is_dir():
            print(
                f"ERROR: Build output directory not found: {dist_path}\n"
                "Run with `--build`, pass `--base-url http://...`, or run `--smoke-test` for pre-build validation.",
                file=sys.stderr,
            )
            return 2
        server_cm = SpaStaticServer(dist_path)

    run_started = time.monotonic()
    results: list[dict[str, Any]] = []
    passed = 0
    failed = 0
    resolved_browser = args.browser

    def _execute_against(url: str) -> None:
        nonlocal passed, failed, resolved_browser
        with _isolated_playwright_cwd():
            with sync_playwright() as pw:
                browser, resolved_browser = _launch_browser(pw, args.browser, args.headed)
                try:
                    print(
                        f"[e2e] Running {len(selected)} test(s) against {url} using {resolved_browser}..."
                    )
                    for tc in selected:
                        t0 = time.monotonic()
                        ctx = browser.new_context(viewport={"width": 1280, "height": 800})
                        page = ctx.new_page()
                        page.set_default_timeout(args.timeout_ms)
                        guard = PageGuard(url).attach(page)
                        err_msg: Optional[str] = None
                        try:
                            tc.fn(page, url)
                            guard.assert_clean(tc.id)
                            status = "passed"
                            passed += 1
                        except Exception as exc:
                            status = "failed"
                            failed += 1
                            err_msg = f"{exc}\n{traceback.format_exc()}"
                            if not guard.is_clean():
                                err_msg += f"\nRuntime Guard Summary: {json.dumps(guard.summary())}"
                            try:
                                shot_dir = Path(tempfile.gettempdir()) / "e2e_failures"
                                shot_dir.mkdir(parents=True, exist_ok=True)
                                page.screenshot(path=str(shot_dir / f"{tc.id}.png"), full_page=True)
                            except Exception:
                                pass
                        finally:
                            ctx.close()

                        dur_ms = int((time.monotonic() - t0) * 1000)
                        mark = "PASS" if status == "passed" else "FAIL"
                        print(f"  [{mark}] [T{tc.tier}] {tc.id} — {tc.name} ({dur_ms} ms)")
                        if err_msg:
                            print(f"         ERROR: {err_msg.splitlines()[0]}", file=sys.stderr)
                        results.append(
                            {
                                "id": tc.id,
                                "tier": tc.tier,
                                "area": tc.area,
                                "name": tc.name,
                                "status": status,
                                "duration_ms": dur_ms,
                                "error": err_msg,
                                "guards": guard.summary(),
                            }
                        )
                finally:
                    browser.close()

    if server_cm is not None:
        with server_cm as srv:
            _execute_against(srv.base_url)
    else:
        _execute_against(base_url)

    total_ms = int((time.monotonic() - run_started) * 1000)
    summary_report = {
        "status": "passed" if failed == 0 else "failed",
        "browser": resolved_browser,
        "duration_ms": total_ms,
        "counts": {
            "total": len(selected),
            "passed": passed,
            "failed": failed,
        },
        "results": results,
    }
    _write_json_report(summary_report, args.json_report)
    print(f"\nSummary: {passed}/{len(selected)} passed, {failed} failed ({total_ms} ms)")
    return 0 if failed == 0 else 1


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Opaque-box Python Playwright E2E Runner (Tiers 1-5)"
    )
    parser.add_argument(
        "--base-url",
        default=None,
        help="Attach to an already-running app URL (skips local server & --build).",
    )
    parser.add_argument(
        "--dist-dir",
        default="dist",
        help="Built static bundle directory to serve (default: dist).",
    )
    parser.add_argument(
        "--build",
        action="store_true",
        help="Run `npm run build` in repo root before serving --dist-dir.",
    )
    parser.add_argument(
        "--serve-mode",
        choices=("http", "preview"),
        default="http",
        help="Local serve mode when --base-url is omitted: http (SpaStaticServer) or preview.",
    )
    parser.add_argument(
        "--browser",
        choices=("auto", "chrome", "chromium", "msedge"),
        default="auto",
        help="Browser choice (auto tries chrome -> chromium -> msedge).",
    )
    parser.add_argument(
        "--tier",
        default="all",
        help="Test tier(s): 1, 2, 3, 4, 5, all, or comma-separated e.g. 1,2.",
    )
    parser.add_argument(
        "--filter",
        default=None,
        help="Case-insensitive substring filter on test ID, area, or description.",
    )
    parser.add_argument(
        "--list-tests",
        action="store_true",
        help="List matching tests and exit 0 without building or launching a browser.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Alias for --list-tests.",
    )
    parser.add_argument(
        "--smoke-test",
        action="store_true",
        help="Run self-contained Playwright + SpaStaticServer + PageGuard verification fixture.",
    )
    parser.add_argument(
        "--json-report",
        default=None,
        help="Write structured JSON test report to PATH (use '-' for stdout).",
    )
    parser.add_argument(
        "--headed",
        action="store_true",
        help="Run browser in headed mode instead of headless.",
    )
    parser.add_argument(
        "--timeout-ms",
        type=int,
        default=10000,
        help="Default Playwright action/expect timeout in milliseconds (default: 10000).",
    )
    return parser


def main(argv: Optional[list[str]] = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        _parse_tiers(args.tier)
    except ValueError as exc:
        parser.error(str(exc))
    return run_suite(args)


if __name__ == "__main__":
    raise SystemExit(main())
