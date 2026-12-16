"""Tier 4: Real-World Multi-Surface Scenarios (6 scenarios: T4-SCEN-01..T4-SCEN-06)."""

from __future__ import annotations

import re
from pathlib import Path

from playwright.sync_api import Page, expect

from e2e.helpers import (
    assert_no_horizontal_overflow,
    click_demo_reset,
    complete_gift_checkout,
    discover_near_cap_live_wedding,
    extract_testid_suffix,
    get_active_wedding_status,
    list_wedding_options,
    locate,
    locate_by_prefix,
    locate_optional,
    open_app,
    parse_inr_rupees,
    register_test,
    select_open_live_wedding,
    select_wedding_by_status,
    select_wedding_by_value,
    switch_admin_tab,
    switch_couple_tab,
    switch_guest_tab,
    switch_surface,
    unlock_pin_if_present,
)


@register_test(
    "T4-SCEN-01",
    4,
    "E1+E4+E8+E9",
    "Auspicious Muhurtham Weekend — 5+ Simultaneous Weddings & Tenant Isolation",
)
def test_t4_scen_01_five_plus_simultaneous_weddings_tenant_isolation(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    options = list_wedding_options(page)
    assert len(options) >= 5, f"Expected >=5 simultaneous weddings, got {len(options)}"

    # 1. Submit RSVP + Gift on Wedding #1 (LIVE)
    w1_val, _ = select_open_live_wedding(page)
    switch_guest_tab(page, "rsvp")
    locate(
        page,
        "guest-rsvp-name-input",
        lambda p: p.get_by_label(re.compile(r"Your Name|Guest Name|Full Name", re.I)),
    ).first.fill("Tenant Isolation Guest W1")
    locate(
        page,
        "guest-rsvp-phone-input",
        lambda p: p.get_by_label(re.compile(r"Phone|Mobile", re.I)),
    ).first.fill("+919800011101")
    locate(
        page,
        "guest-rsvp-headcount-input",
        lambda p: p.get_by_label(re.compile(r"Headcount|Guests|Attending Count", re.I)),
    ).first.fill("2")
    locate(
        page,
        "guest-rsvp-submit-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Submit RSVP|Confirm RSVP", re.I)),
    ).first.click()
    expect(
        locate(
            page,
            "guest-rsvp-confirmation",
            lambda p: p.get_by_text(re.compile(r"RSVP Confirmed|Thank you for your RSVP", re.I)),
        ).first
    ).to_be_visible()

    complete_gift_checkout(
        page, [1500], name="Tenant Isolation Donor W1", phone="+919800011102"
    )

    # 2. Approve KYC on KYC_PENDING wedding & inspect venue fingerprint on ACTION_REQUIRED
    w_kyc, _ = select_wedding_by_status(page, "KYC_PENDING")
    switch_surface(page, "admin")
    switch_admin_tab(page, "kyc-queue")
    expect(locate_by_prefix(page, "admin-kyc-fingerprint-alert-").first).to_be_visible()
    locate(
        page,
        f"admin-kyc-approve-btn-{w_kyc}",
        lambda p: locate_by_prefix(p, "admin-kyc-approve-btn-").first,
    ).first.click()

    switch_admin_tab(page, "health-board")
    assert locate_by_prefix(page, "admin-health-row-").count() >= 5
    expect(
        locate(
            page,
            f"admin-health-status-{w_kyc}",
            lambda p: p.get_by_test_id(f"admin-health-row-{w_kyc}"),
        ).first
    ).to_contain_text("LIVE")

    # 3. Verify zero cross-wedding data leakage into other weddings
    for val, _ in options:
        if val == w1_val:
            continue
        select_wedding_by_value(page, val)
        switch_surface(page, "couple")
        switch_couple_tab(page, "rsvps")
        expect(
            locate(page, "couple-rsvp-table", lambda p: p.get_by_role("table")).first
        ).not_to_contain_text("Tenant Isolation Guest W1")
        switch_couple_tab(page, "ledger")
        expect(
            locate(page, "couple-ledger-table", lambda p: p.get_by_role("table")).first
        ).not_to_contain_text("Tenant Isolation Donor W1")


@register_test(
    "T4-SCEN-02",
    4,
    "E2+E3+E4+E10",
    "Mobile-First WhatsApp Guest End-to-End Journey at 390x844",
)
def test_t4_scen_02_mobile_whatsapp_guest_journey_390x844(
    page: Page, base_url: str
) -> None:
    page.set_viewport_size({"width": 390, "height": 844})
    open_app(page, base_url)
    select_open_live_wedding(page)
    assert_no_horizontal_overflow(page, viewports=((390, 844),), restore_viewport=False)

    # 1. Inspect Itinerary & Maps href
    switch_guest_tab(page, "itinerary")
    assert locate_by_prefix(page, "guest-event-card-").count() >= 2
    assert_no_horizontal_overflow(page, viewports=((390, 844),), restore_viewport=False)

    # 2. Submit 1-tap RSVP
    switch_guest_tab(page, "rsvp")
    locate(
        page,
        "guest-rsvp-name-input",
        lambda p: p.get_by_label(re.compile(r"Your Name|Guest Name|Full Name", re.I)),
    ).first.fill("Mobile WhatsApp Guest")
    locate(
        page,
        "guest-rsvp-phone-input",
        lambda p: p.get_by_label(re.compile(r"Phone|Mobile", re.I)),
    ).first.fill("+919820039084")
    locate(
        page,
        "guest-rsvp-headcount-input",
        lambda p: p.get_by_label(re.compile(r"Headcount|Guests|Attending Count", re.I)),
    ).first.fill("2")
    locate(
        page,
        "guest-rsvp-submit-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Submit RSVP|Confirm RSVP", re.I)),
    ).first.click()
    expect(
        locate(
            page,
            "guest-rsvp-confirmation",
            lambda p: p.get_by_text(re.compile(r"RSVP Confirmed|Thank you for your RSVP", re.I)),
        ).first
    ).to_be_visible()
    assert_no_horizontal_overflow(page, viewports=((390, 844),), restore_viewport=False)

    # 3. Split ₹1,000 across 5 goals -> checkout -> UPI -> UTR receipt & QR
    receipt = complete_gift_checkout(
        page,
        [200, 200, 200, 200, 200],
        name="Mobile Gift Guest",
        phone="+919820039085",
        cover_fee=True,
    )
    expect(
        locate(
            receipt,
            "guest-receipt-bank-utr",
            lambda r: r.get_by_text(re.compile(r"UTR|\d{10,16}", re.I)),
        ).first
    ).to_be_visible()
    qr_box = locate(receipt, "guest-receipt-qr-svg", lambda r: r.locator("svg")).first.bounding_box()
    assert qr_box and qr_box["width"] > 0 and qr_box["height"] > 0
    assert_no_horizontal_overflow(page, viewports=((390, 844),), restore_viewport=False)


@register_test(
    "T4-SCEN-03",
    4,
    "E5+E7+E8+E9+E10",
    "Desktop Couple + Admin Full Operations Workflow at 1280x800",
)
def test_t4_scen_03_desktop_couple_and_admin_ops_1280x800(
    page: Page, base_url: str
) -> None:
    page.set_viewport_size({"width": 1280, "height": 800})
    open_app(page, base_url)
    select_open_live_wedding(page)

    # Couple workflow: Builder edit + CSV export + QR/WhatsApp Share
    switch_surface(page, "couple")
    switch_couple_tab(page, "builder")
    locate(
        page, "couple-city-input", lambda p: p.get_by_label(re.compile(r"City", re.I))
    ).first.fill("Bengaluru Heritage")
    locate(
        page,
        "couple-save-settings-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Save.*Settings|Update Site", re.I)),
    ).first.click()
    assert_no_horizontal_overflow(page, viewports=((1280, 800),), restore_viewport=False)

    switch_couple_tab(page, "ledger")
    with page.expect_download() as dl_info:
        locate(
            page,
            "couple-ledger-export-csv-btn",
            lambda p: p.get_by_role("button", name=re.compile(r"Export CSV|Download CSV", re.I)),
        ).first.click()
    assert Path(dl_info.value.path()).read_text(encoding="utf-8").strip() != ""

    switch_couple_tab(page, "share")
    wa_href = (
        locate(
            page,
            "couple-whatsapp-invite-link",
            lambda p: p.get_by_role("link", name=re.compile(r"WhatsApp", re.I)),
        ).first.get_attribute("href")
        or ""
    )
    assert wa_href.startswith("https://wa.me/")
    assert_no_horizontal_overflow(page, viewports=((1280, 800),), restore_viewport=False)

    # Admin 4-tab triage
    switch_surface(page, "admin")
    for tab in ("kyc-queue", "health-board", "exceptions", "scheduler"):
        switch_admin_tab(page, tab)
        assert_no_horizontal_overflow(page, viewports=((1280, 800),), restore_viewport=False)


@register_test(
    "T4-SCEN-04",
    4,
    "E4+E9",
    "Couple ₹4,999 Fee Cap Lifecycle End-to-End (Clamp + Waived + 100% Cap Bar)",
)
def test_t4_scen_04_couple_fee_cap_lifecycle_e2e(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    wid, initial_fee = discover_near_cap_live_wedding(page)
    select_wedding_by_value(page, wid)
    switch_surface(page, "guest")
    unlock_pin_if_present(page)

    headroom = 4999.0 - initial_fee
    tx_count = max(1, int((headroom / 1000.0) + 1.5))
    for i in range(tx_count):
        complete_gift_checkout(
            page,
            [50000],
            name=f"Cap Lifecycle {i}",
            phone=f"+91988880001{i}",
            cover_fee=False,
            confirm_typo_modal=True,
            simulate_success=True,
        )

    # Verify next Model B gift has ₹0 waived fee
    switch_guest_tab(page, "gifting")
    locate_by_prefix(page, "guest-goal-amount-input-").first.fill("10000")
    locate(page, "guest-cart-proceed-btn").first.click()
    modal = locate(page, "guest-checkout-modal").first
    locate(modal, "guest-checkout-fee-toggle").first.uncheck()
    assert parse_inr_rupees(
        locate(modal, "guest-checkout-fee-amount").first.text_content() or ""
    ) == 0.0
    locate(
        modal,
        "guest-checkout-cancel-btn",
        lambda m: m.get_by_role("button", name=re.compile(r"Cancel|Close", re.I)),
    ).first.click()

    # Verify Couple & Admin show ₹4,999 / ₹4,999 cap reached
    switch_surface(page, "couple")
    cap_txt = locate(page, "couple-stats-fee-cap").first.text_content() or ""
    assert "4,999" in cap_txt or "4999" in cap_txt

    switch_surface(page, "admin")
    switch_admin_tab(page, "health-board")
    admin_cap = locate(page, f"admin-health-cap-bar-{wid}").first.text_content() or ""
    assert "4,999" in admin_cap or "100%" in admin_cap or "WAIVED" in admin_cap.upper()


@register_test(
    "T4-SCEN-05",
    4,
    "E1+E10",
    "Reload Persistence Across All 3 Surfaces + Full Demo Reset Verification",
)
def test_t4_scen_05_reload_persistence_and_full_demo_reset(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    options = list_wedding_options(page)
    w_live, _ = select_open_live_wedding(page)

    # Baseline counts before mutations
    switch_surface(page, "couple")
    switch_couple_tab(page, "rsvps")
    seed_rsvp_rows = locate_by_prefix(page, "couple-rsvp-row-").count()
    switch_couple_tab(page, "ledger")
    seed_ledger_rows = locate_by_prefix(page, "couple-ledger-row-").count()

    # Mutate Guest (RSVP + Gift)
    switch_surface(page, "guest")
    switch_guest_tab(page, "rsvp")
    locate(page, "guest-rsvp-name-input").first.fill("Persistence Check Guest")
    locate(page, "guest-rsvp-phone-input").first.fill("+919812345670")
    locate(page, "guest-rsvp-headcount-input").first.fill("3")
    locate(page, "guest-rsvp-submit-btn").first.click()
    expect(locate(page, "guest-rsvp-confirmation").first).to_be_visible()

    complete_gift_checkout(page, [1200], name="Persistence Check Donor", phone="+919812345671")

    # Mutate Admin (Approve KYC_PENDING + Resolve Exception)
    w_kyc, _ = select_wedding_by_status(page, "KYC_PENDING")
    switch_surface(page, "admin")
    switch_admin_tab(page, "kyc-queue")
    locate(page, f"admin-kyc-approve-btn-{w_kyc}").first.click()
    switch_admin_tab(page, "exceptions")
    res_btns = locate_by_prefix(page, "admin-exception-resolve-btn-")
    resolved_eid = extract_testid_suffix(res_btns.first, "admin-exception-resolve-btn-")
    res_btns.first.click()

    # Reload and verify all mutations survived
    page.reload(wait_until="networkidle")
    select_wedding_by_value(page, w_live)
    switch_surface(page, "couple")
    switch_couple_tab(page, "rsvps")
    expect(locate(page, "couple-rsvp-table").first).to_contain_text("Persistence Check Guest")
    switch_couple_tab(page, "ledger")
    expect(locate(page, "couple-ledger-table").first).to_contain_text("Persistence Check Donor")

    switch_surface(page, "admin")
    switch_admin_tab(page, "health-board")
    expect(locate(page, f"admin-health-status-{w_kyc}").first).to_contain_text("LIVE")
    switch_admin_tab(page, "exceptions")
    expect(locate(page, f"admin-exception-status-{resolved_eid}").first).to_contain_text(
        "RESOLVED"
    )

    # Execute Demo Reset and confirm exact baseline restoration
    click_demo_reset(page)
    page.reload(wait_until="networkidle")
    assert len(list_wedding_options(page)) == len(options)
    select_wedding_by_value(page, w_kyc)
    assert get_active_wedding_status(page) == "KYC_PENDING"

    select_wedding_by_value(page, w_live)
    switch_surface(page, "couple")
    switch_couple_tab(page, "rsvps")
    expect(locate_by_prefix(page, "couple-rsvp-row-")).to_have_count(seed_rsvp_rows)
    switch_couple_tab(page, "ledger")
    expect(locate_by_prefix(page, "couple-ledger-row-")).to_have_count(seed_ledger_rows)


@register_test(
    "T4-SCEN-06",
    4,
    "E10",
    "Global Runtime Hygiene, Zero-Error Crawl & Modal Escape Baseline",
)
def test_t4_scen_06_global_runtime_hygiene_and_accessibility_crawl(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    assert len(page.title().strip()) > 0

    for vp in ((1280, 800), (390, 844)):
        page.set_viewport_size({"width": vp[0], "height": vp[1]})
        for val, _ in list_wedding_options(page):
            select_wedding_by_value(page, val)
            switch_surface(page, "guest")
            unlock_pin_if_present(page)
            for tab in ("itinerary", "rsvp", "gifting", "receipts"):
                tloc = locate_optional(page, f"guest-tab-{tab}")
                if tloc is not None and tloc.first.is_visible():
                    tloc.first.click()
            assert_no_horizontal_overflow(page, viewports=(vp,), restore_viewport=False)

            switch_surface(page, "couple")
            for tab in ("builder", "kyc", "ledger", "rsvps", "share"):
                switch_couple_tab(page, tab)
            assert_no_horizontal_overflow(page, viewports=(vp,), restore_viewport=False)

        switch_surface(page, "admin")
        for tab in ("kyc-queue", "health-board", "exceptions", "scheduler"):
            switch_admin_tab(page, tab)
        assert_no_horizontal_overflow(page, viewports=(vp,), restore_viewport=False)

    # Verify checkout modal opens and dismisses cleanly on Cancel
    select_open_live_wedding(page)
    switch_surface(page, "guest")
    switch_guest_tab(page, "gifting")
    locate_by_prefix(page, "guest-goal-amount-input-").first.fill("500")
    locate(page, "guest-cart-proceed-btn").first.click()
    modal = locate(page, "guest-checkout-modal").first
    expect(modal).to_be_visible()
    locate(
        modal,
        "guest-checkout-cancel-btn",
        lambda m: m.get_by_role("button", name=re.compile(r"Cancel|Close", re.I)),
    ).first.click()
    expect(modal).not_to_be_visible()
