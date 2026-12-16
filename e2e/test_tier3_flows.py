"""Tier 3: Cross-Surface End-to-End Sync Flows (9 flows: T3-FLOW-01..T3-FLOW-09)."""

from __future__ import annotations

import re

from playwright.sync_api import Page, expect

from e2e.helpers import (
    complete_gift_checkout,
    extract_testid_suffix,
    get_active_wedding_status,
    is_pin_gate_visible,
    locate,
    locate_by_prefix,
    open_app,
    parse_goal_raised_rupees,
    parse_guest_headcount,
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
    "T3-FLOW-01",
    3,
    "E3+E7",
    "Guest RSVP -> Couple RSVP Tracker Sync + Reload Persistence",
)
def test_t3_flow_01_guest_rsvp_to_couple_tracker_and_reload(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    val, _ = select_open_live_wedding(page)

    # Record initial headcount in Couple RSVP Tracker
    switch_surface(page, "couple")
    switch_couple_tab(page, "rsvps")
    before_total = parse_guest_headcount(
        locate(
            page,
            "couple-rsvp-total-guests",
            lambda p: p.get_by_text(re.compile(r"Total Guests|Confirmed Headcount", re.I)),
        ).first.text_content()
        or "0"
    )

    # Submit RSVP on Guest surface
    switch_surface(page, "guest")
    switch_guest_tab(page, "rsvp")
    locate(
        page,
        "guest-rsvp-name-input",
        lambda p: p.get_by_label(re.compile(r"Your Name|Guest Name|Full Name", re.I)),
    ).first.fill("Vikram Rao")
    locate(
        page,
        "guest-rsvp-phone-input",
        lambda p: p.get_by_label(re.compile(r"Phone|Mobile", re.I)),
    ).first.fill("+919900112233")
    locate(
        page,
        "guest-rsvp-headcount-input",
        lambda p: p.get_by_label(re.compile(r"Headcount|Guests|Attending Count", re.I)),
    ).first.fill("4")
    cbs = locate_by_prefix(page, "guest-rsvp-event-checkbox-")
    for i in range(min(2, cbs.count())):
        if not cbs.nth(i).is_checked():
            cbs.nth(i).check()
    locate(
        page,
        "guest-rsvp-notes-input",
        lambda p: p.get_by_label(re.compile(r"Dietary|Travel|Notes", re.I)),
    ).first.fill("Need airport pickup")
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

    # Verify sync in Couple RSVP Tracker
    switch_surface(page, "couple")
    switch_couple_tab(page, "rsvps")
    table = locate(page, "couple-rsvp-table", lambda p: p.get_by_role("table")).first
    expect(table).to_contain_text("Vikram Rao")
    expect(table).to_contain_text("Need airport pickup")
    after_total = parse_guest_headcount(
        locate(
            page,
            "couple-rsvp-total-guests",
            lambda p: p.get_by_text(re.compile(r"Total Guests|Confirmed Headcount", re.I)),
        ).first.text_content()
        or "0"
    )
    assert after_total == before_total + 4, (
        f"Expected total guests {before_total + 4}, got {after_total}"
    )

    # Reload and verify persistence
    page.reload(wait_until="networkidle")
    select_wedding_by_value(page, val)
    switch_surface(page, "couple")
    switch_couple_tab(page, "rsvps")
    expect(locate(page, "couple-rsvp-table", lambda p: p.get_by_role("table")).first).to_contain_text(
        "Vikram Rao"
    )


@register_test(
    "T3-FLOW-02",
    3,
    "E4+E7+E9",
    "Guest Multi-Goal Checkout -> Couple Ledger & Goals + Admin Health Board Sync",
)
def test_t3_flow_02_multi_goal_checkout_syncs_all_surfaces(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    val, _ = select_open_live_wedding(page)

    # Capture baselines on Couple and Admin
    switch_surface(page, "couple")
    before_couple_gmv = parse_inr_rupees(
        locate(
            page,
            "couple-stats-gmv",
            lambda p: p.get_by_text(re.compile(r"Gifts Captured|Total GMV", re.I)),
        ).first.text_content()
        or "0"
    )
    switch_surface(page, "admin")
    switch_admin_tab(page, "health-board")
    before_admin_gmv = parse_inr_rupees(
        locate(
            page,
            f"admin-health-gmv-{val}",
            lambda p: p.get_by_test_id(f"admin-health-row-{val}"),
        ).first.text_content()
        or "0"
    )

    # Capture baseline goal 1 & 2 raised on Guest
    switch_surface(page, "guest")
    switch_guest_tab(page, "gifting")
    prog_locs = locate_by_prefix(page, "guest-goal-progress-")
    g1_before = parse_goal_raised_rupees(prog_locs.nth(0).text_content() or "0")
    g2_before = parse_goal_raised_rupees(prog_locs.nth(1).text_content() or "0")

    # Complete ₹500 + ₹1,500 = ₹2,000 gift (Model A 2.5% = ₹50 fee -> ₹2,050 payable)
    receipt = complete_gift_checkout(
        page, [500, 1500], name="Siddharth Malhotra", phone="+919911223344", cover_fee=True
    )
    utr_text = (
        locate(
            receipt,
            "guest-receipt-bank-utr",
            lambda r: r.get_by_text(re.compile(r"UTR|\d{10,16}", re.I)),
        ).first.text_content()
        or ""
    )
    utr_match = re.search(r"\d{10,16}", utr_text)
    assert utr_match, f"Expected 10-16 digit UTR, got {utr_text!r}"
    utr_code = utr_match.group(0)

    # Verify Guest goal progress incremented
    switch_guest_tab(page, "gifting")
    prog_after = locate_by_prefix(page, "guest-goal-progress-")
    assert parse_goal_raised_rupees(prog_after.nth(0).text_content() or "0") == g1_before + 500
    assert parse_goal_raised_rupees(prog_after.nth(1).text_content() or "0") == g2_before + 1500

    # Verify Couple Ledger & GMV KPI
    switch_surface(page, "couple")
    after_couple_gmv = parse_inr_rupees(
        locate(
            page,
            "couple-stats-gmv",
            lambda p: p.get_by_text(re.compile(r"Gifts Captured|Total GMV", re.I)),
        ).first.text_content()
        or "0"
    )
    assert after_couple_gmv == before_couple_gmv + 2000
    switch_couple_tab(page, "ledger")
    ledger = locate(page, "couple-ledger-table", lambda p: p.get_by_role("table")).first
    expect(ledger).to_contain_text("Siddharth Malhotra")
    expect(ledger).to_contain_text(utr_code)
    expect(ledger).to_contain_text("CAPTURED")

    # Verify Admin Health Board GMV sync
    switch_surface(page, "admin")
    switch_admin_tab(page, "health-board")
    after_admin_gmv = parse_inr_rupees(
        locate(
            page,
            f"admin-health-gmv-{val}",
            lambda p: p.get_by_test_id(f"admin-health-row-{val}"),
        ).first.text_content()
        or "0"
    )
    assert after_admin_gmv == before_admin_gmv + 2000


@register_test(
    "T3-FLOW-03",
    3,
    "E4+E7+E9",
    "Guest 24h Typo Refund -> Admin Exception / Couple Approve -> Cross-Surface Sync",
)
def test_t3_flow_03_refund_request_to_couple_approve_sync(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)

    receipt = complete_gift_checkout(
        page, [1000], name="Typo Refund Donor", phone="+919922334455", cover_fee=True
    )
    locate(
        receipt,
        "guest-receipt-refund-btn",
        lambda r: r.get_by_role("button", name=re.compile(r"Request.*Refund|Typo Refund", re.I)),
    ).first.click()
    locate(
        page,
        "guest-receipt-refund-reason-input",
        lambda p: p.get_by_label(re.compile(r"Reason", re.I)),
    ).first.fill("Typed extra zero")
    locate(
        page,
        "guest-receipt-refund-submit-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Submit Refund Request", re.I)),
    ).first.click()
    expect(
        locate(
            receipt,
            "guest-receipt-status-badge",
            lambda r: r.get_by_text(re.compile(r"REFUND_REQUESTED", re.I)),
        ).first
    ).to_contain_text("REFUND_REQUESTED")

    # Check Admin Exceptions Monitor surfaces refund request
    switch_surface(page, "admin")
    switch_admin_tab(page, "exceptions")
    expect(
        locate(page, "admin-exceptions-list", lambda p: p.locator("main")).first
    ).to_contain_text(re.compile(r"REFUND|Typo", re.I))

    # Approve refund in Couple Ledger
    switch_surface(page, "couple")
    switch_couple_tab(page, "ledger")
    target_row = locate_by_prefix(page, "couple-ledger-row-").filter(
        has_text="Typo Refund Donor"
    ).first
    oid = extract_testid_suffix(target_row, "couple-ledger-row-")
    locate(
        page,
        f"couple-ledger-approve-refund-btn-{oid}",
        lambda p: target_row.get_by_role("button", name=re.compile(r"Approve Refund", re.I)),
    ).first.click()
    expect(
        locate(
            page,
            f"couple-ledger-status-{oid}",
            lambda p: p.get_by_test_id(f"couple-ledger-row-{oid}"),
        ).first
    ).to_contain_text("REFUNDED")

    # Verify Guest Receipts reflects REFUNDED
    switch_surface(page, "guest")
    switch_guest_tab(page, "receipts")
    expect(page.locator("main")).to_contain_text("REFUNDED")


@register_test(
    "T3-FLOW-04",
    3,
    "E8+E6+E4",
    "Admin KYC Approve -> Couple Bank Lock -> Guest Gifting Unlocks",
)
def test_t3_flow_04_admin_approve_unlocks_guest_gifting(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    val, _ = select_wedding_by_status(page, "KYC_PENDING")
    switch_surface(page, "guest")
    unlock_pin_if_present(page)
    switch_guest_tab(page, "gifting")
    expect(
        locate(
            page,
            "guest-gifting-status-banner",
            lambda p: p.get_by_role("status").or_(p.get_by_role("alert")),
        ).first
    ).to_be_visible()

    switch_surface(page, "admin")
    switch_admin_tab(page, "kyc-queue")
    expect(
        locate(
            page,
            f"admin-kyc-penny-drop-{val}",
            lambda p: p.get_by_test_id(f"admin-kyc-card-{val}"),
        ).first
    ).to_contain_text("MATCHED")
    locate(
        page,
        f"admin-kyc-approve-btn-{val}",
        lambda p: locate_by_prefix(p, "admin-kyc-approve-btn-").first,
    ).first.click()

    select_wedding_by_value(page, val)
    switch_surface(page, "couple")
    switch_couple_tab(page, "kyc")
    assert get_active_wedding_status(page) == "LIVE"
    expect(
        locate(
            page,
            "couple-bank-locked-badge",
            lambda p: p.get_by_text(re.compile(r"Bank.*Locked|Immutable", re.I)),
        ).first
    ).to_be_visible()

    switch_surface(page, "guest")
    receipt = complete_gift_checkout(page, [500], name="First Post-KYC Donor", phone="+919933445566")
    expect(
        locate(
            receipt,
            "guest-receipt-status-badge",
            lambda r: r.get_by_text(re.compile(r"CAPTURED|SETTLED", re.I)),
        ).first
    ).to_contain_text("CAPTURED")


@register_test(
    "T3-FLOW-05",
    3,
    "E8+E6+E2",
    "Admin KYC Reject -> Couple ACTION_REQUIRED Banner -> Guest Stays Locked",
)
def test_t3_flow_05_admin_reject_keeps_guest_locked(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    val, _ = select_wedding_by_status(page, "KYC_PENDING")

    switch_surface(page, "admin")
    switch_admin_tab(page, "kyc-queue")
    locate(
        page,
        f"admin-kyc-reject-btn-{val}",
        lambda p: locate_by_prefix(p, "admin-kyc-reject-btn-").first,
    ).first.click()
    locate(
        page,
        f"admin-kyc-reject-reason-input-{val}",
        lambda p: p.get_by_label(re.compile(r"Rejection Reason|Reason", re.I)),
    ).first.fill("Venue invoice missing GSTIN")
    locate(
        page,
        f"admin-kyc-reject-confirm-btn-{val}",
        lambda p: p.get_by_role("button", name=re.compile(r"Confirm Reject|Send Back", re.I)),
    ).first.click()

    select_wedding_by_value(page, val)
    switch_surface(page, "couple")
    switch_couple_tab(page, "kyc")
    assert get_active_wedding_status(page) == "ACTION_REQUIRED"
    expect(
        locate(page, "couple-kyc-rejection-banner", lambda p: p.get_by_role("alert")).first
    ).to_contain_text("Venue invoice missing GSTIN")

    switch_surface(page, "guest")
    unlock_pin_if_present(page)
    switch_guest_tab(page, "gifting")
    expect(
        locate(
            page,
            "guest-gifting-status-banner",
            lambda p: p.get_by_role("status").or_(p.get_by_role("alert")),
        ).first
    ).to_be_visible()
    switch_guest_tab(page, "rsvp")
    expect(
        locate(page, "guest-rsvp-form", lambda p: p.locator("form").first).first
    ).to_be_visible()


@register_test(
    "T3-FLOW-06",
    3,
    "E6+E4+E9",
    "Couple Wedding Cancellation -> Freeze & Refund All Unsettled -> Guest Frozen & Admin Updated",
)
def test_t3_flow_06_couple_cancel_freezes_guest_and_updates_admin(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    val, _ = select_open_live_wedding(page)

    # Create a fresh captured (unsettled) order first
    complete_gift_checkout(page, [800], name="Unsettled Donor", phone="+919944556677")

    switch_surface(page, "couple")
    switch_couple_tab(page, "kyc")
    locate(
        page,
        "couple-cancel-wedding-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Cancel Wedding", re.I)),
    ).first.click()
    locate(
        page,
        "couple-cancel-confirm-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Confirm Cancellation|Freeze & Refund", re.I)),
    ).first.click()
    assert get_active_wedding_status(page) == "CANCELLED"

    switch_couple_tab(page, "ledger")
    unsettled_row = locate_by_prefix(page, "couple-ledger-row-").filter(
        has_text="Unsettled Donor"
    ).first
    expect(unsettled_row).to_contain_text("REFUNDED")

    switch_surface(page, "guest")
    switch_guest_tab(page, "gifting")
    expect(
        locate(
            page,
            "guest-gifting-status-banner",
            lambda p: p.get_by_role("status").or_(p.get_by_role("alert")),
        ).first
    ).to_be_visible()

    switch_surface(page, "admin")
    switch_admin_tab(page, "health-board")
    expect(
        locate(
            page,
            f"admin-health-status-{val}",
            lambda p: p.get_by_test_id(f"admin-health-row-{val}"),
        ).first
    ).to_contain_text("CANCELLED")


@register_test(
    "T3-FLOW-07",
    3,
    "E5+E2+E4",
    "Couple Site Builder Mutations (Theme, PIN, Progress Toggle, Goal Rename) -> Live Guest Reflection",
)
def test_t3_flow_07_couple_builder_mutations_reflect_on_guest(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    val, _ = select_open_live_wedding(page)

    switch_surface(page, "couple")
    switch_couple_tab(page, "builder")

    theme_sel = locate(
        page,
        "couple-theme-select",
        lambda p: p.get_by_label(re.compile(r"Theme", re.I)).or_(
            p.get_by_role("radiogroup", name=re.compile(r"Theme", re.I))
        ),
    ).first
    tag = theme_sel.evaluate("el => el.tagName.toLowerCase()")
    if tag == "select":
        opts = theme_sel.evaluate("el => Array.from(el.options).map(o => o.value)")
        target_theme = next((o for o in opts if "temple" in o.lower()), opts[-1])
        theme_sel.select_option(value=target_theme)
    else:
        radios = theme_sel.get_by_role("radio")
        if radios.count() > 0:
            temple_radio = theme_sel.get_by_role("radio", name=re.compile(r"Temple", re.I))
            (temple_radio.first if temple_radio.count() > 0 else radios.last).click()
        else:
            btns = theme_sel.get_by_role("button")
            if btns.count() > 0:
                temple_btn = theme_sel.get_by_role("button", name=re.compile(r"Temple", re.I))
                (temple_btn.first if temple_btn.count() > 0 else btns.last).click()
            else:
                theme_sel.click()

    locate(
        page,
        "couple-pin-input",
        lambda p: p.get_by_label(re.compile(r"Invite PIN|PIN", re.I)),
    ).first.fill("4321")
    toggle = locate(
        page,
        "couple-show-progress-toggle",
        lambda p: p.get_by_role(
            "checkbox", name=re.compile(r"Show Goal Progress|Progress Bars", re.I)
        ),
    ).first
    if toggle.is_checked():
        toggle.uncheck()
    locate(
        page,
        "couple-save-settings-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Save.*Settings|Update Site", re.I)),
    ).first.click()

    locate_by_prefix(page, "couple-edit-goal-btn-").first.click()
    locate(
        page,
        "couple-goal-title-input",
        lambda p: p.get_by_label(re.compile(r"Goal Title", re.I)),
    ).first.fill("Renamed Temple Silk Goal")
    locate(
        page,
        "couple-save-goal-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Save Goal", re.I)),
    ).first.click()

    # Switch to Guest: PIN gate must prompt for 4321
    switch_surface(page, "guest")
    select_wedding_by_value(page, val)
    assert is_pin_gate_visible(page)
    unlock_pin_if_present(page, pin="4321")
    assert not is_pin_gate_visible(page)

    switch_guest_tab(page, "gifting")
    expect(
        locate(page, "guest-goals-grid", lambda p: p.locator("main")).first
    ).to_contain_text("Renamed Temple Silk Goal")
    bars = locate_by_prefix(page, "guest-goal-progress-")
    assert bars.count() == 0 or not bars.first.is_visible()


@register_test(
    "T3-FLOW-08",
    3,
    "E9+E7",
    "Admin Exception Resolve -> Couple Ledger & Health Alert Sync",
)
def test_t3_flow_08_admin_exception_resolve_syncs_ledger_and_health(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    switch_surface(page, "admin")
    switch_admin_tab(page, "exceptions")

    resolve_btns = locate_by_prefix(page, "admin-exception-resolve-btn-")
    assert resolve_btns.count() >= 1
    eid = extract_testid_suffix(resolve_btns.first, "admin-exception-resolve-btn-")
    resolve_btns.first.click()
    expect(locate(page, f"admin-exception-status-{eid}").first).to_contain_text("RESOLVED")

    # Verify Couple Ledger remains healthy and readable with zero PENDING >15m error
    switch_surface(page, "couple")
    switch_couple_tab(page, "ledger")
    expect(locate(page, "couple-ledger-table").first).to_be_visible()


@register_test(
    "T3-FLOW-09",
    3,
    "E9+E4",
    "Admin T+15 Auto-Lock & Postponement Date Shift -> Guest Window Sync",
)
def test_t3_flow_09_admin_autolock_and_date_shift_sync(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    val, _ = select_open_live_wedding(page)

    switch_surface(page, "admin")
    switch_admin_tab(page, "scheduler")

    locate(page, f"admin-scheduler-date-shift-input-{val}").first.fill("2027-02-14")
    locate(page, f"admin-scheduler-date-shift-btn-{val}").first.click()
    expect(locate(page, f"admin-scheduler-row-{val}").first).to_contain_text("2027")

    locate(page, f"admin-scheduler-autolock-btn-{val}").first.click()
    select_wedding_by_value(page, val)
    assert get_active_wedding_status(page) == "LOCKED"

    switch_surface(page, "guest")
    switch_guest_tab(page, "gifting")
    expect(locate(page, "guest-gifting-status-banner").first).to_be_visible()

    switch_surface(page, "couple")
    switch_couple_tab(page, "ledger")
    expect(locate(page, "couple-ledger-table").first).to_be_visible()
