"""Tier 2: Boundary & Corner Case E2E Tests (24 cases across E2-E8)."""

from __future__ import annotations

import re

from playwright.sync_api import Page, expect

from e2e.helpers import (
    complete_gift_checkout,
    discover_active_wedding_pin,
    discover_near_cap_live_wedding,
    extract_testid_suffix,
    fill_checkout_donor_details,
    get_active_wedding_status,
    is_pin_gate_visible,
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


def _ensure_pin_gated_wedding_for_test(page: Page) -> str:
    """Select a PIN-gated wedding and ensure its valid 4-digit PIN is known and gate is locked."""
    for val, _ in list_wedding_options(page):
        select_wedding_by_value(page, val)
        if is_pin_gate_visible(page):
            discovered = discover_active_wedding_pin(page)
            if re.fullmatch(r"\d{4}", discovered):
                return discovered
            # One-way pinHash keeps couple-pin-input empty; set deterministic PIN '4821'.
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
            switch_surface(page, "guest")
            select_wedding_by_value(page, val)
            assert is_pin_gate_visible(page), "Expected PIN gate to remain locked before test"
            return "4821"

    val, _ = select_open_live_wedding(page)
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
    switch_surface(page, "guest")
    select_wedding_by_value(page, val)
    return "4821"


# ===========================================================================
# E2 Boundaries (2 Cases)
# ===========================================================================


@register_test(
    "T2-E2-01",
    2,
    "E2",
    "Invalid 4-digit PIN keeps micro-site locked and displays error alert",
)
def test_t2_e2_01_invalid_pin_rejected(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    valid_pin = _ensure_pin_gated_wedding_for_test(page)
    wrong_pin = "9999" if valid_pin != "9999" else "0000"

    locate(
        page,
        "guest-pin-input",
        lambda p: p.get_by_label(re.compile(r"PIN|Invite PIN", re.I)),
    ).first.fill(wrong_pin)
    locate(
        page,
        "guest-pin-submit-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Unlock|Enter|Verify PIN", re.I)),
    ).first.click()

    expect(
        locate(
            page,
            "guest-pin-error",
            lambda p: p.get_by_role("alert").or_(
                p.get_by_text(re.compile(r"Invalid PIN|Incorrect PIN", re.I))
            ),
        ).first
    ).to_be_visible()
    assert is_pin_gate_visible(page), "Micro-site should remain locked after wrong PIN"


@register_test(
    "T2-E2-02",
    2,
    "E2",
    "Non-4-digit PIN ('12' / 'abcd') fails validation and stays locked",
)
def test_t2_e2_02_non_four_digit_pin_blocked(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    _ensure_pin_gated_wedding_for_test(page)

    pin_input = locate(
        page,
        "guest-pin-input",
        lambda p: p.get_by_label(re.compile(r"PIN|Invite PIN", re.I)),
    ).first
    submit_btn = locate(
        page,
        "guest-pin-submit-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Unlock|Enter|Verify PIN", re.I)),
    ).first

    for bad in ("12", "abcd"):
        pin_input.fill(bad)
        if submit_btn.is_enabled():
            submit_btn.click()
        assert is_pin_gate_visible(page), f"PIN gate must remain locked for {bad!r}"


# ===========================================================================
# E3 Boundaries (5 Cases)
# ===========================================================================


@register_test(
    "T2-E3-01",
    2,
    "E3",
    "RSVP headcount 0 or -1 triggers validation error and blocks submission",
)
def test_t2_e3_01_rsvp_headcount_zero_blocked(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_guest_tab(page, "rsvp")

    locate(
        page,
        "guest-rsvp-name-input",
        lambda p: p.get_by_label(re.compile(r"Your Name|Guest Name|Full Name", re.I)),
    ).first.fill("Boundary Zero")
    locate(
        page,
        "guest-rsvp-phone-input",
        lambda p: p.get_by_label(re.compile(r"Phone|Mobile", re.I)),
    ).first.fill("+919876543200")
    hc = locate(
        page,
        "guest-rsvp-headcount-input",
        lambda p: p.get_by_label(re.compile(r"Headcount|Guests|Attending Count", re.I)),
    ).first
    submit = locate(
        page,
        "guest-rsvp-submit-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Submit RSVP|Confirm RSVP", re.I)),
    ).first

    for bad_val in ("0", "-1"):
        hc.fill(bad_val)
        submit.click()
        conf = locate_optional(
            page,
            "guest-rsvp-confirmation",
            lambda p: p.get_by_text(re.compile(r"RSVP Confirmed|Thank you for your RSVP", re.I)),
        )
        assert conf is None or not conf.first.is_visible(), (
            f"Headcount {bad_val} should not confirm RSVP"
        )


@register_test(
    "T2-E3-02",
    2,
    "E3",
    "RSVP headcount 21 (exceeds max 20) triggers validation error and blocks submission",
)
def test_t2_e3_02_rsvp_headcount_above_20_blocked(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_guest_tab(page, "rsvp")

    locate(
        page,
        "guest-rsvp-name-input",
        lambda p: p.get_by_label(re.compile(r"Your Name|Guest Name|Full Name", re.I)),
    ).first.fill("Boundary TwentyOne")
    locate(
        page,
        "guest-rsvp-phone-input",
        lambda p: p.get_by_label(re.compile(r"Phone|Mobile", re.I)),
    ).first.fill("+919876543201")
    locate(
        page,
        "guest-rsvp-headcount-input",
        lambda p: p.get_by_label(re.compile(r"Headcount|Guests|Attending Count", re.I)),
    ).first.fill("21")
    locate(
        page,
        "guest-rsvp-submit-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Submit RSVP|Confirm RSVP", re.I)),
    ).first.click()

    conf = locate_optional(
        page,
        "guest-rsvp-confirmation",
        lambda p: p.get_by_text(re.compile(r"RSVP Confirmed|Thank you for your RSVP", re.I)),
    )
    assert conf is None or not conf.first.is_visible(), (
        "Headcount 21 should be blocked (max 20)"
    )


@register_test(
    "T2-E3-03",
    2,
    "E3",
    "RSVP boundary headcounts 1 and 20 are both accepted and recorded",
)
def test_t2_e3_03_rsvp_headcount_1_and_20_accepted(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_guest_tab(page, "rsvp")

    name_in = locate(
        page,
        "guest-rsvp-name-input",
        lambda p: p.get_by_label(re.compile(r"Your Name|Guest Name|Full Name", re.I)),
    ).first
    phone_in = locate(
        page,
        "guest-rsvp-phone-input",
        lambda p: p.get_by_label(re.compile(r"Phone|Mobile", re.I)),
    ).first
    hc_in = locate(
        page,
        "guest-rsvp-headcount-input",
        lambda p: p.get_by_label(re.compile(r"Headcount|Guests|Attending Count", re.I)),
    ).first
    submit_btn = locate(
        page,
        "guest-rsvp-submit-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Submit RSVP|Confirm RSVP", re.I)),
    ).first

    name_in.fill("Solo Guest One")
    phone_in.fill("+919811100001")
    hc_in.fill("1")
    submit_btn.click()
    expect(
        locate(
            page,
            "guest-rsvp-confirmation",
            lambda p: p.get_by_text(re.compile(r"RSVP Confirmed|Thank you for your RSVP", re.I)),
        ).first
    ).to_be_visible()

    name_in.fill("Family Group Twenty")
    phone_in.fill("+919811100020")
    hc_in.fill("20")
    submit_btn.click()
    expect(
        locate(
            page,
            "guest-rsvp-confirmation",
            lambda p: p.get_by_text(re.compile(r"RSVP Confirmed|Thank you for your RSVP", re.I)),
        ).first
    ).to_be_visible()

    switch_surface(page, "couple")
    switch_couple_tab(page, "rsvps")
    table = locate(page, "couple-rsvp-table", lambda p: p.get_by_role("table")).first
    expect(table).to_contain_text("Solo Guest One")
    expect(table).to_contain_text("Family Group Twenty")


@register_test(
    "T2-E3-04",
    2,
    "E3",
    "RSVP empty name or invalid phone ('123') fails validation",
)
def test_t2_e3_04_rsvp_empty_name_or_invalid_phone_blocked(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_guest_tab(page, "rsvp")

    locate(
        page,
        "guest-rsvp-name-input",
        lambda p: p.get_by_label(re.compile(r"Your Name|Guest Name|Full Name", re.I)),
    ).first.fill("")
    locate(
        page,
        "guest-rsvp-phone-input",
        lambda p: p.get_by_label(re.compile(r"Phone|Mobile", re.I)),
    ).first.fill("123")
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

    conf = locate_optional(
        page,
        "guest-rsvp-confirmation",
        lambda p: p.get_by_text(re.compile(r"RSVP Confirmed|Thank you for your RSVP", re.I)),
    )
    assert conf is None or not conf.first.is_visible()
    err = locate_optional(page, "guest-rsvp-error", lambda p: p.get_by_role("alert"))
    if err is not None:
        expect(err.first).to_be_visible()


@register_test(
    "T2-E3-05",
    2,
    "E3",
    "Duplicate RSVP phone on same wedding upserts cleanly without duplicate corruption",
)
def test_t2_e3_05_rsvp_duplicate_phone_upserts(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_guest_tab(page, "rsvp")

    phone = "+919899887766"
    name_in = locate(
        page,
        "guest-rsvp-name-input",
        lambda p: p.get_by_label(re.compile(r"Your Name|Guest Name|Full Name", re.I)),
    ).first
    phone_in = locate(
        page,
        "guest-rsvp-phone-input",
        lambda p: p.get_by_label(re.compile(r"Phone|Mobile", re.I)),
    ).first
    hc_in = locate(
        page,
        "guest-rsvp-headcount-input",
        lambda p: p.get_by_label(re.compile(r"Headcount|Guests|Attending Count", re.I)),
    ).first
    submit_btn = locate(
        page,
        "guest-rsvp-submit-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Submit RSVP|Confirm RSVP", re.I)),
    ).first

    name_in.fill("Meenakshi First")
    phone_in.fill(phone)
    hc_in.fill("2")
    submit_btn.click()
    expect(
        locate(
            page,
            "guest-rsvp-confirmation",
            lambda p: p.get_by_text(re.compile(r"RSVP Confirmed|Thank you for your RSVP", re.I)),
        ).first
    ).to_be_visible()

    name_in.fill("Meenakshi Updated")
    phone_in.fill(phone)
    hc_in.fill("5")
    submit_btn.click()
    expect(
        locate(
            page,
            "guest-rsvp-confirmation",
            lambda p: p.get_by_text(re.compile(r"RSVP Confirmed|Thank you for your RSVP", re.I)),
        ).first
    ).to_be_visible()

    switch_surface(page, "couple")
    switch_couple_tab(page, "rsvps")
    rows = locate_by_prefix(page, "couple-rsvp-row-").filter(has_text="9899887766")
    if rows.count() == 0:
        rows = locate(
            page, "couple-rsvp-table", lambda p: p.get_by_role("table")
        ).first.locator("tr").filter(has_text=re.compile(r"Meenakshi", re.I))
    assert rows.count() == 1, f"Expected upserted single RSVP row, found {rows.count()}"
    expect(rows.first).to_contain_text("5")


# ===========================================================================
# E4 Boundaries (14 Cases)
# ===========================================================================


@register_test(
    "T2-E4-01",
    2,
    "E4",
    "Empty or ₹0 cart keeps Proceed disabled or cart footer hidden",
)
def test_t2_e4_01_empty_cart_cannot_proceed(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_guest_tab(page, "gifting")

    inputs = locate_by_prefix(page, "guest-goal-amount-input-")
    assert inputs.count() >= 1, "Expected goal amount inputs on LIVE wedding gifting tab"
    for i in range(inputs.count()):
        inputs.nth(i).fill("0")

    btn = locate_optional(
        page,
        "guest-cart-proceed-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Proceed", re.I)),
    )
    if btn is not None and btn.first.is_visible():
        expect(btn.first).to_be_disabled()
    else:
        assert btn is None or not btn.first.is_visible()

    modal = locate_optional(
        page,
        "guest-checkout-modal",
        lambda p: p.get_by_role("dialog", name=re.compile(r"Checkout|Gift|Blessing", re.I)),
    )
    assert modal is None or not modal.first.is_visible(), (
        "Checkout modal must stay absent when cart total is ₹0"
    )


@register_test(
    "T2-E4-02",
    2,
    "E4",
    "Negative (-500) goal input is clamped/rejected and cannot produce negative cart total",
)
def test_t2_e4_02_negative_goal_input_rejected(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_guest_tab(page, "gifting")

    first_input = locate_by_prefix(page, "guest-goal-amount-input-").first
    expect(first_input).to_be_visible()
    first_input.fill("-500")
    raw_val = (first_input.input_value() or "").strip()

    summary = locate_optional(
        page,
        "guest-cart-summary",
        lambda p: p.get_by_text(re.compile(r"Goals Selected.*Gift Total", re.I)),
    )
    if summary is not None and summary.first.is_visible():
        summary_txt = summary.first.text_content() or ""
        assert not re.search(r"-\s*₹|₹\s*-", summary_txt), (
            f"Negative currency displayed in cart summary: {summary_txt!r}"
        )

    btn = locate_optional(
        page,
        "guest-cart-proceed-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Proceed", re.I)),
    )
    if raw_val.startswith("-") or raw_val in {"", "0"}:
        if btn is not None and btn.first.is_visible():
            expect(btn.first).to_be_disabled()
        else:
            assert btn is None or not btn.first.is_visible()
    else:
        assert raw_val.isdigit() and int(raw_val) >= 0, (
            f"Expected clamped non-negative input after '-500', got {raw_val!r}"
        )

    modal = locate_optional(
        page,
        "guest-checkout-modal",
        lambda p: p.get_by_role("dialog", name=re.compile(r"Checkout|Gift|Blessing", re.I)),
    )
    assert modal is None or not modal.first.is_visible()


@register_test(
    "T2-E4-03",
    2,
    "E4",
    "Minimum ₹1 gift allocation succeeds cleanly with valid paise fee math",
)
def test_t2_e4_03_minimum_one_rupee_gift(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    receipt = complete_gift_checkout(page, [1], cover_fee=True, simulate_success=True)
    expect(
        locate(
            receipt,
            "guest-receipt-status-badge",
            lambda r: r.get_by_text(re.compile(r"CAPTURED|SETTLED", re.I)),
        ).first
    ).to_contain_text(re.compile(r"CAPTURED|SETTLED", re.I))
    txt = receipt.text_content() or ""
    assert "NaN" not in txt


@register_test(
    "T2-E4-04",
    2,
    "E4",
    "Exact ₹10,000 gift proceeds straight to UPI without triggering >₹10k typo modal",
)
def test_t2_e4_04_exact_10000_skips_typo_modal(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_guest_tab(page, "gifting")

    locate_by_prefix(page, "guest-goal-amount-input-").first.fill("10000")
    locate(
        page,
        "guest-cart-proceed-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Proceed", re.I)),
    ).first.click()
    fill_checkout_donor_details(page, name="Exact TenK", phone="+919844400010")
    locate(
        page,
        "guest-checkout-pay-upi-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Pay .* via UPI", re.I)),
    ).first.click()

    typo = locate_optional(
        page,
        "guest-typo-modal",
        lambda p: p.get_by_role("dialog", name=re.compile(r"Confirm.*Amount|Typo|Double-Check", re.I)),
    )
    assert typo is None or not typo.first.is_visible(), (
        "Exact ₹10,000 gift should NOT trigger >₹10,000 typo modal"
    )
    expect(
        locate(
            page,
            "guest-upi-polling-view",
            lambda p: p.get_by_text(re.compile(r"Confirming with your bank|UPI Intent", re.I)),
        ).first
    ).to_be_visible()


@register_test(
    "T2-E4-05",
    2,
    "E4",
    "₹10,001 gift triggers typo confirmation modal with Edit Amount and Confirm branches",
)
def test_t2_e4_05_above_10000_triggers_typo_modal(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_guest_tab(page, "gifting")

    locate_by_prefix(page, "guest-goal-amount-input-").first.fill("10001")
    locate(
        page,
        "guest-cart-proceed-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Proceed", re.I)),
    ).first.click()
    fill_checkout_donor_details(page, name="Typo Trigger", phone="+919844400011")
    pay_btn = locate(
        page,
        "guest-checkout-pay-upi-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Pay .* via UPI", re.I)),
    ).first
    pay_btn.click()

    typo = locate(
        page,
        "guest-typo-modal",
        lambda p: p.get_by_role("dialog", name=re.compile(r"Confirm.*Amount|Typo|Double-Check", re.I)),
    ).first
    expect(typo).to_be_visible()

    locate(
        typo,
        "guest-typo-edit-btn",
        lambda m: m.get_by_role("button", name=re.compile(r"Edit Amount|Go Back", re.I)),
    ).first.click()
    expect(
        locate(
            page,
            "guest-checkout-modal",
            lambda p: p.get_by_role("dialog", name=re.compile(r"Checkout|Gift|Blessing", re.I)),
        ).first
    ).to_be_visible()

    pay_btn.click()
    expect(typo).to_be_visible()
    locate(
        typo,
        "guest-typo-confirm-btn",
        lambda m: m.get_by_role("button", name=re.compile(r"Yes, Proceed|Confirm Amount", re.I)),
    ).first.click()
    expect(
        locate(
            page,
            "guest-upi-polling-view",
            lambda p: p.get_by_text(re.compile(r"Confirming with your bank|UPI Intent", re.I)),
        ).first
    ).to_be_visible()


@register_test(
    "T2-E4-06",
    2,
    "E4",
    "Single gift > ₹50,000 (₹50,001) without PAN is blocked; with valid PAN is permitted",
)
def test_t2_e4_06_single_gift_above_50000_requires_pan(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_guest_tab(page, "gifting")

    locate_by_prefix(page, "guest-goal-amount-input-").first.fill("50001")
    locate(
        page,
        "guest-cart-proceed-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Proceed", re.I)),
    ).first.click()
    fill_checkout_donor_details(
        page, name="Over FiftyK", phone="+919844400051", pan=None, accept_consent=True
    )

    pan_section = locate(
        page,
        "guest-checkout-pan-section",
        lambda p: p.get_by_label(re.compile(r"PAN", re.I)),
    ).first
    expect(pan_section).to_be_visible()

    pay_btn = locate(
        page,
        "guest-checkout-pay-upi-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Pay .* via UPI", re.I)),
    ).first
    if pay_btn.is_enabled():
        pay_btn.click()
        err = locate_optional(
            page,
            "guest-checkout-pan-error",
            lambda p: p.get_by_role("alert"),
        ) or locate_optional(
            page,
            "guest-checkout-error",
            lambda p: p.get_by_role("alert"),
        )
        if err is not None:
            expect(err.first).to_be_visible()
        expect(
            locate(
                page,
                "guest-checkout-modal",
                lambda p: p.get_by_role("dialog", name=re.compile(r"Checkout|Gift|Blessing", re.I)),
            ).first
        ).to_be_visible()
    else:
        expect(pay_btn).to_be_disabled()

    # Providing valid PAN permits ₹50,001 (below ₹2,00,000 cumulative cap)
    locate(
        page,
        "guest-checkout-pan-input",
        lambda p: p.get_by_label(re.compile(r"PAN", re.I)),
    ).first.fill("ABCDE1234F")
    expect(pay_btn).to_be_enabled()
    pay_btn.click()
    typo = locate_optional(
        page,
        "guest-typo-modal",
        lambda p: p.get_by_role("dialog", name=re.compile(r"Confirm.*Amount|Typo|Double-Check", re.I)),
    )
    if typo is not None and typo.first.is_visible():
        locate(
            typo.first,
            "guest-typo-confirm-btn",
            lambda m: m.get_by_role("button", name=re.compile(r"Yes, Proceed|Confirm Amount", re.I)),
        ).first.click()
    expect(
        locate(
            page,
            "guest-upi-polling-view",
            lambda p: p.get_by_text(re.compile(r"Confirming with your bank|UPI Intent", re.I)),
        ).first
    ).to_be_visible()


@register_test(
    "T2-E4-07",
    2,
    "E4",
    "Exact ₹50,000 single gift for new donor phone is permitted",
)
def test_t2_e4_07_exact_50000_single_gift_permitted(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    receipt = complete_gift_checkout(
        page,
        [50000],
        name="Exact FiftyK",
        phone="+919844400050",
        confirm_typo_modal=True,
        simulate_success=True,
    )
    expect(locate(receipt, "guest-receipt-status-badge").first).to_contain_text(
        re.compile(r"CAPTURED|SETTLED", re.I)
    )


@register_test(
    "T2-E4-08",
    2,
    "E4",
    "Cumulative gifts > ₹50,000 by same phone require Donor PAN before checkout proceeds",
)
def test_t2_e4_08_cumulative_over_50000_requires_pan(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    donor_phone = "+919855500055"

    complete_gift_checkout(
        page,
        [35000],
        name="Donor Cumulative",
        phone=donor_phone,
        confirm_typo_modal=True,
        simulate_success=True,
    )

    switch_guest_tab(page, "gifting")
    locate_by_prefix(page, "guest-goal-amount-input-").first.fill("20000")
    locate(
        page,
        "guest-cart-proceed-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Proceed", re.I)),
    ).first.click()
    fill_checkout_donor_details(page, name="Donor Cumulative", phone=donor_phone)

    pan_section = locate(
        page,
        "guest-checkout-pan-section",
        lambda p: p.get_by_label(re.compile(r"PAN", re.I)),
    ).first
    expect(pan_section).to_be_visible()

    pay_btn = locate(
        page,
        "guest-checkout-pay-upi-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Pay .* via UPI", re.I)),
    ).first
    if pay_btn.is_enabled():
        pay_btn.click()
        err = locate_optional(
            page,
            "guest-checkout-pan-error",
            lambda p: p.get_by_role("alert"),
        )
        if err is not None and err.first.is_visible():
            expect(err.first).to_be_visible()
    else:
        expect(pay_btn).to_be_disabled()

    # Must remain blocked until PAN is filled
    expect(
        locate(
            page,
            "guest-checkout-modal",
            lambda p: p.get_by_role("dialog", name=re.compile(r"Checkout|Gift|Blessing", re.I)),
        ).first
    ).to_be_visible()


@register_test(
    "T2-E4-09",
    2,
    "E4",
    "Invalid Donor PAN ('INVALID12') rejected vs valid ('ABCDE1234F') accepted",
)
def test_t2_e4_09_donor_pan_format_validation(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    donor_phone = "+919855500059"

    complete_gift_checkout(
        page,
        [35000],
        name="PAN Tester",
        phone=donor_phone,
        confirm_typo_modal=True,
        simulate_success=True,
    )

    switch_guest_tab(page, "gifting")
    locate_by_prefix(page, "guest-goal-amount-input-").first.fill("20000")
    locate(
        page,
        "guest-cart-proceed-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Proceed", re.I)),
    ).first.click()
    fill_checkout_donor_details(
        page, name="PAN Tester", phone=donor_phone, pan="INVALID12"
    )
    pay_btn = locate(
        page,
        "guest-checkout-pay-upi-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Pay .* via UPI", re.I)),
    ).first
    if pay_btn.is_enabled():
        pay_btn.click()
    else:
        expect(pay_btn).to_be_disabled()

    pan_err = locate(
        page,
        "guest-checkout-pan-error",
        lambda p: p.get_by_role("alert"),
    ).first
    expect(pan_err).to_be_visible()

    locate(
        page,
        "guest-checkout-pan-input",
        lambda p: p.get_by_label(re.compile(r"PAN", re.I)),
    ).first.fill("ABCDE1234F")
    expect(pay_btn).to_be_enabled()
    pay_btn.click()
    typo = locate_optional(
        page,
        "guest-typo-modal",
        lambda p: p.get_by_role("dialog", name=re.compile(r"Confirm.*Amount|Typo|Double-Check", re.I)),
    )
    if typo is not None and typo.first.is_visible():
        locate(
            typo.first,
            "guest-typo-confirm-btn",
            lambda m: m.get_by_role("button", name=re.compile(r"Yes, Proceed|Confirm Amount", re.I)),
        ).first.click()
    expect(
        locate(
            page,
            "guest-upi-polling-view",
            lambda p: p.get_by_text(re.compile(r"Confirming with your bank|UPI Intent", re.I)),
        ).first
    ).to_be_visible()


@register_test(
    "T2-E4-10",
    2,
    "E4",
    "Cumulative gifts > ₹2,00,000 by same phone blocked by PMLA cumulative cap",
)
def test_t2_e4_10_cumulative_over_200000_blocked(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    donor_phone = "+919866600200"

    # 4 x ₹50,000 = ₹2,00,000 cumulative
    for idx in range(4):
        pan_arg = "ABCDE1234F" if idx >= 1 else None
        complete_gift_checkout(
            page,
            [50000],
            name="Whale Donor",
            phone=donor_phone,
            pan=pan_arg,
            confirm_typo_modal=True,
            simulate_success=True,
        )

    switch_guest_tab(page, "gifting")
    locate_by_prefix(page, "guest-goal-amount-input-").first.fill("1000")
    locate(
        page,
        "guest-cart-proceed-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Proceed", re.I)),
    ).first.click()
    fill_checkout_donor_details(
        page, name="Whale Donor", phone=donor_phone, pan="ABCDE1234F"
    )
    pay_btn = locate(
        page,
        "guest-checkout-pay-upi-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Pay .* via UPI", re.I)),
    ).first
    if pay_btn.is_enabled():
        pay_btn.click()
    else:
        expect(pay_btn).to_be_disabled()

    err = locate(
        page, "guest-checkout-error", lambda p: p.get_by_role("alert")
    ).first
    expect(err).to_be_visible()
    expect(err).to_contain_text(re.compile(r"2,00,000|200,000|200000|cumulative|cap", re.I))


@register_test(
    "T2-E4-11",
    2,
    "E4",
    "Missing DPDP/Terms consent checkbox blocks UPI payment submission",
)
def test_t2_e4_11_missing_consent_blocks_checkout(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_guest_tab(page, "gifting")

    locate_by_prefix(page, "guest-goal-amount-input-").first.fill("500")
    locate(
        page,
        "guest-cart-proceed-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Proceed", re.I)),
    ).first.click()
    fill_checkout_donor_details(page, accept_consent=False)

    pay_btn = locate(
        page,
        "guest-checkout-pay-upi-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Pay .* via UPI", re.I)),
    ).first
    if pay_btn.is_enabled():
        pay_btn.click()
        expect(
            locate(
                page,
                "guest-checkout-modal",
                lambda p: p.get_by_role("dialog", name=re.compile(r"Checkout|Gift|Blessing", re.I)),
            ).first
        ).to_be_visible()
    else:
        expect(pay_btn).to_be_disabled()


@register_test(
    "T2-E4-12",
    2,
    "E4",
    "Odd auspicious gift ₹1,001 formats cleanly without floating-point artifacts",
)
def test_t2_e4_12_odd_amount_1001_clean_paise_math(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_guest_tab(page, "gifting")

    locate_by_prefix(page, "guest-goal-amount-input-").first.fill("1001")
    locate(
        page,
        "guest-cart-proceed-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Proceed", re.I)),
    ).first.click()
    modal = locate(
        page,
        "guest-checkout-modal",
        lambda p: p.get_by_role("dialog", name=re.compile(r"Checkout|Gift|Blessing", re.I)),
    ).first

    fee_text_a = (
        locate(
            modal,
            "guest-checkout-fee-amount",
            lambda m: m.get_by_text(re.compile(r"Platform Fee|Fee", re.I)),
        ).first.text_content()
        or ""
    )
    assert not re.search(r"\.\d{3,}", fee_text_a), f"Float precision artifact: {fee_text_a!r}"
    assert abs(parse_inr_rupees(fee_text_a) - 25.03) <= 0.05

    locate(
        modal,
        "guest-checkout-fee-toggle",
        lambda m: m.get_by_role("checkbox", name=re.compile(r"Cover.*fee|platform fee", re.I)),
    ).first.uncheck()
    fee_text_b = (
        locate(
            modal,
            "guest-checkout-fee-amount",
            lambda m: m.get_by_text(re.compile(r"Platform Fee|Fee", re.I)),
        ).first.text_content()
        or ""
    )
    assert not re.search(r"\.\d{3,}", fee_text_b), f"Float precision artifact: {fee_text_b!r}"
    assert abs(parse_inr_rupees(fee_text_b) - 20.02) <= 0.02


@register_test(
    "T2-E4-13",
    2,
    "E4",
    "Couple ₹4,999 fee cap clamps crossing Model B fee and waives next Model B fee",
)
def test_t2_e4_13_couple_4999_fee_cap_boundary(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    wid, initial_fee = discover_near_cap_live_wedding(page)
    select_wedding_by_value(page, wid)
    switch_surface(page, "guest")
    unlock_pin_if_present(page)

    headroom = 4999.0 - initial_fee
    # Perform enough ₹50,000 Model B gifts (2% = ₹1,000 fee each) to cross ₹4,999
    gifts_needed = max(1, int((headroom / 1000.0) + 1.5))
    for i in range(gifts_needed):
        complete_gift_checkout(
            page,
            [50000],
            name=f"Cap Crossing {i}",
            phone=f"+91987770010{i}",
            cover_fee=False,
            confirm_typo_modal=True,
            simulate_success=True,
        )

    # Next Model B gift should see ₹0 fee (WAIVED_CAP_REACHED)
    switch_guest_tab(page, "gifting")
    locate_by_prefix(page, "guest-goal-amount-input-").first.fill("5000")
    locate(
        page,
        "guest-cart-proceed-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Proceed", re.I)),
    ).first.click()
    modal = locate(
        page,
        "guest-checkout-modal",
        lambda p: p.get_by_role("dialog", name=re.compile(r"Checkout|Gift|Blessing", re.I)),
    ).first
    locate(
        modal,
        "guest-checkout-fee-toggle",
        lambda m: m.get_by_role("checkbox", name=re.compile(r"Cover.*fee|platform fee", re.I)),
    ).first.uncheck()

    fee_txt = (
        locate(
            modal,
            "guest-checkout-fee-amount",
            lambda m: m.get_by_text(re.compile(r"Platform Fee|Fee", re.I)),
        ).first.text_content()
        or ""
    )
    assert parse_inr_rupees(fee_txt) == 0.0, f"Expected ₹0 waived fee after cap, got {fee_txt!r}"


@register_test(
    "T2-E4-14",
    2,
    "E4",
    "Gifting inputs/checkout are disabled with clear status banner on non-LIVE weddings",
)
def test_t2_e4_14_gifting_disabled_on_non_live_weddings(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    non_live_checked = 0
    for val, _ in list_wedding_options(page):
        select_wedding_by_value(page, val)
        st = get_active_wedding_status(page)
        if st in {"DRAFT", "KYC_PENDING", "ACTION_REQUIRED", "LOCKED", "CANCELLED"}:
            non_live_checked += 1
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
            proceed = locate_optional(
                page,
                "guest-cart-proceed-btn",
                lambda p: p.get_by_role("button", name=re.compile(r"Proceed", re.I)),
            )
            if proceed is not None and proceed.first.is_visible():
                expect(proceed.first).to_be_disabled()
    assert non_live_checked >= 2, f"Expected >=2 non-LIVE weddings, checked {non_live_checked}"


# ===========================================================================
# E5 Boundaries (2 Cases)
# ===========================================================================


@register_test(
    "T2-E5-01",
    2,
    "E5",
    "Hard 5-goal ceiling: 5th goal succeeds and 6th goal creation is blocked",
)
def test_t2_e5_01_hard_5_goal_ceiling(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_surface(page, "couple")
    switch_couple_tab(page, "builder")

    # Ensure we reach 5 active goals
    rows = locate_by_prefix(page, "couple-goal-row-")
    while rows.count() < 5:
        locate(
            page,
            "couple-add-goal-btn",
            lambda p: p.get_by_role("button", name=re.compile(r"Add Goal", re.I)),
        ).first.click()
        locate(
            page,
            "couple-goal-title-input",
            lambda p: p.get_by_label(re.compile(r"Goal Title", re.I)),
        ).first.fill(f"Goal {rows.count() + 1}")
        locate(
            page,
            "couple-goal-desc-input",
            lambda p: p.get_by_label(re.compile(r"Description|Note", re.I)),
        ).first.fill("Milestone description")
        locate(
            page,
            "couple-goal-target-input",
            lambda p: p.get_by_label(re.compile(r"Target Amount", re.I)),
        ).first.fill("25000")
        locate(
            page,
            "couple-save-goal-btn",
            lambda p: p.get_by_role("button", name=re.compile(r"Save Goal", re.I)),
        ).first.click()
        rows = locate_by_prefix(page, "couple-goal-row-")

    expect(rows).to_have_count(5)
    add_btn = locate(
        page,
        "couple-add-goal-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Add Goal", re.I)),
    ).first
    expect(add_btn).to_be_disabled()
    limit_banner = locate_optional(
        page,
        "couple-goal-limit-banner",
        lambda p: p.get_by_text(re.compile(r"Maximum 5 goals|5-goal limit", re.I)),
    )
    if limit_banner is not None:
        expect(limit_banner.first).to_be_visible()


@register_test(
    "T2-E5-02",
    2,
    "E5",
    "Deleting a goal from 5 restores capacity to 4 and allows creating a 5th",
)
def test_t2_e5_02_goal_deletion_restores_capacity(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_surface(page, "couple")
    switch_couple_tab(page, "builder")

    expect(locate_by_prefix(page, "couple-goal-row-")).to_have_count(5)
    locate_by_prefix(page, "couple-delete-goal-btn-").first.click()
    expect(locate_by_prefix(page, "couple-goal-row-")).to_have_count(4)

    add_btn = locate(
        page,
        "couple-add-goal-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Add Goal", re.I)),
    ).first
    expect(add_btn).to_be_enabled()
    add_btn.click()
    locate(
        page,
        "couple-goal-title-input",
        lambda p: p.get_by_label(re.compile(r"Goal Title", re.I)),
    ).first.fill("Restored Fifth Goal")
    locate(
        page,
        "couple-goal-desc-input",
        lambda p: p.get_by_label(re.compile(r"Description|Note", re.I)),
    ).first.fill("Back to max 5")
    locate(
        page,
        "couple-goal-target-input",
        lambda p: p.get_by_label(re.compile(r"Target Amount", re.I)),
    ).first.fill("30000")
    locate(
        page,
        "couple-save-goal-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Save Goal", re.I)),
    ).first.click()
    expect(locate_by_prefix(page, "couple-goal-row-")).to_have_count(5)


# ===========================================================================
# E8 Boundary (1 Case)
# ===========================================================================


@register_test(
    "T2-E8-01",
    2,
    "E8",
    "Admin KYC Reject with empty reason is blocked until non-empty reason is entered",
)
def test_t2_e8_01_admin_reject_empty_reason_blocked(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    val, _ = select_wedding_by_status(page, "KYC_PENDING")
    switch_surface(page, "admin")
    switch_admin_tab(page, "kyc-queue")

    reject_btn = locate(
        page,
        f"admin-kyc-reject-btn-{val}",
        lambda p: locate_by_prefix(p, "admin-kyc-reject-btn-").first,
    ).first
    wid = extract_testid_suffix(reject_btn, "admin-kyc-reject-btn-")
    reject_btn.click()

    reason_input = locate(
        page,
        f"admin-kyc-reject-reason-input-{wid}",
        lambda p: p.get_by_label(re.compile(r"Rejection Reason|Reason", re.I)),
    ).first
    reason_input.fill("   ")
    confirm_btn = locate(
        page,
        f"admin-kyc-reject-confirm-btn-{wid}",
        lambda p: p.get_by_role("button", name=re.compile(r"Confirm Reject|Send Back", re.I)),
    ).first
    if confirm_btn.is_enabled():
        confirm_btn.click()
        # Wedding must remain in KYC queue (not transitioned to ACTION_REQUIRED)
        expect(
            locate(
                page,
                f"admin-kyc-card-{wid}",
                lambda p: locate_by_prefix(p, "admin-kyc-card-").first,
            ).first
        ).to_be_visible()
    else:
        expect(confirm_btn).to_be_disabled()
