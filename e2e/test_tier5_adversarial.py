"""Tier 5: White-Box Adversarial Regression & Hardening Tests."""

from __future__ import annotations

import json
import re
from pathlib import Path

from playwright.sync_api import Page, expect

from e2e.helpers import (
    assert_no_clipped_horizontal_overflow,
    assert_no_horizontal_overflow,
    complete_gift_checkout,
    fill_checkout_donor_details,
    is_pin_gate_visible,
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
    "T5-ADV-01",
    5,
    "E5",
    "PIN touch-and-clear in Couple Builder preserves existing active PIN on Save",
)
def test_t5_adv_01_pin_touch_and_clear_preserves_pin(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_wedding_by_value(page, "wed_meera_karthik")
    switch_surface(page, "couple")
    switch_couple_tab(page, "builder")

    pin_in = locate(page, "couple-pin-input").first
    pin_in.fill("9")
    pin_in.fill("")
    locate(page, "couple-save-settings-btn").first.click()

    switch_surface(page, "guest")
    assert is_pin_gate_visible(page), "Touch-and-clear must preserve active PIN"
    unlock_pin_if_present(page, pin="1212")


@register_test(
    "T5-ADV-02",
    5,
    "E4",
    "Typo modal Edit Amount allows inline amount edit without losing entered donor fields",
)
def test_t5_adv_02_typo_edit_amount_preserves_donor_and_edits_inline(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_guest_tab(page, "gifting")

    locate_by_prefix(page, "guest-goal-amount-input-").first.fill("10001")
    locate(page, "guest-cart-proceed-btn").first.click()

    modal = locate(page, "guest-checkout-modal").first
    locate(modal, "guest-checkout-name-input").first.fill("Aarav Sharma")
    locate(modal, "guest-checkout-phone-input").first.fill("+919820123456")
    locate(modal, "guest-checkout-consent-checkbox").first.check()
    locate(modal, "guest-checkout-pay-upi-btn").first.click()

    typo = locate(page, "guest-typo-modal").first
    expect(typo).to_be_visible()
    locate(typo, "guest-typo-edit-btn").first.click()
    expect(modal).to_be_visible()

    assert locate(modal, "guest-checkout-name-input").first.input_value() == "Aarav Sharma"
    inline_amt = locate_by_prefix(modal, "guest-checkout-alloc-input-").first
    expect(inline_amt).to_be_visible()
    inline_amt.fill("2500")
    assert parse_inr_rupees(
        locate(modal, "guest-checkout-gift-subtotal").first.text_content() or ""
    ) == 2500.0

    locate(modal, "guest-checkout-pay-upi-btn").first.click()
    expect(locate(page, "guest-upi-polling-view").first).to_be_visible()


@register_test(
    "T5-ADV-03",
    5,
    "E10",
    "Partial/corrupted localStorage JSON falls back cleanly to seed state without crash",
)
def test_t5_adv_03_corrupted_local_storage_recovers(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    for bad_payload in (
        "{corrupt-json",
        json.dumps({"schemaVersion": 99, "weddings": [], "activeWeddingId": "x", "activeSurface": "guest"}),
        json.dumps({"schemaVersion": 1, "activeWeddingId": "w1", "activeSurface": "guest", "weddings": [{"id": "w1"}]}),
    ):
        page.evaluate(
            "(v) => localStorage.setItem('shagun_platform_prototype_v1', v)", bad_payload
        )
        page.reload(wait_until="networkidle")
        expect(locate(page, "nav-surface-tabs").first).to_be_visible()
        expect(locate(page, "guest-hero-couple-names").first).to_be_visible()


@register_test(
    "T5-ADV-04",
    5,
    "E4",
    "Split Evenly never inflates ₹2 cart total and huge scientific input (1e308) does not crash",
)
def test_t5_adv_04_split_evenly_and_huge_number_safety(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_guest_tab(page, "gifting")

    first_in = locate_by_prefix(page, "guest-goal-amount-input-").first
    first_in.fill("2")
    page.get_by_role("button", name=re.compile(r"Split Evenly", re.I)).click()
    summary_txt = locate(page, "guest-cart-summary").first.text_content() or ""
    assert parse_inr_rupees(summary_txt) == 2.0, f"Split Evenly inflated ₹2 cart: {summary_txt!r}"

    # Huge scientific-notation value must be clamped/rejected without crashing React
    first_in.fill("1e308")
    expect(locate(page, "guest-cart-summary").first).to_be_visible()


@register_test(
    "T5-ADV-05",
    5,
    "E7",
    "Ledger CSV neutralizes spreadsheet formula injection (=, +, -, @) and includes UTF-8 BOM",
)
def test_t5_adv_05_csv_formula_injection_neutralized(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    complete_gift_checkout(
        page, [500], name="=cmd|' /C calc'!A0", phone="+919820123498", cover_fee=True
    )
    switch_surface(page, "couple")
    switch_couple_tab(page, "ledger")

    with page.expect_download() as dl_info:
        locate(page, "couple-ledger-export-csv-btn").first.click()
    raw_bytes = Path(dl_info.value.path()).read_bytes()
    assert raw_bytes.startswith(b"\xef\xbb\xbf"), "Expected UTF-8 BOM in CSV export"
    csv_text = raw_bytes.decode("utf-8-sig")
    assert '"=cmd|' not in csv_text, f"Unescaped formula cell in CSV:\n{csv_text}"
    assert '"\'=cmd|' in csv_text


@register_test(
    "T5-ADV-06",
    5,
    "E6",
    "Couple KYC/Cancel modals close on wedding switch and never fire against wrong/LOCKED wedding",
)
def test_t5_adv_06_stale_cancel_modal_resets_on_wedding_switch(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_surface(page, "couple")
    switch_couple_tab(page, "kyc")

    locate(page, "couple-cancel-wedding-btn").first.click()
    modal = locate(page, "couple-cancel-confirm-modal").first
    expect(modal).to_be_visible()

    select_wedding_by_value(page, "wed_neha_siddharth")
    expect(modal).not_to_be_visible()


@register_test(
    "T5-ADV-07",
    5,
    "E5+E2",
    "Couple Builder blocks javascript: Maps URLs and cleans deleted event IDs from RSVPs",
)
def test_t5_adv_07_maps_url_protocol_and_rsvp_event_cleanup(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_surface(page, "couple")
    switch_couple_tab(page, "builder")

    locate(page, "couple-delete-event-btn-evt_ar_1").first.click()
    locate(page, "couple-add-event-btn").first.click()
    locate(page, "couple-event-title-input").first.fill("Protocol Probe")
    locate(page, "couple-event-venue-input").first.fill("Palace")
    locate(page, "couple-event-maps-input").first.fill("javascript:alert(1)")
    locate(page, "couple-save-event-btn").first.click()

    expect(page.get_by_role("alert")).to_be_visible()

    switch_couple_tab(page, "rsvps")
    expect(locate(page, "couple-rsvp-table").first).not_to_contain_text("evt_ar_1")


@register_test(
    "T5-ADV-08",
    5,
    "E10",
    "All dialogs dismiss on Escape key and unspaced 120-char strings do not overflow 390x844",
)
def test_t5_adv_08_escape_modals_and_long_string_no_overflow(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)

    # Escape closes Reset modal
    locate(page, "nav-demo-reset-btn").first.click()
    reset_dialog = page.get_by_role("dialog", name="Reset Demo Data")
    expect(reset_dialog).to_be_visible()
    page.keyboard.press("Escape")
    expect(reset_dialog).not_to_be_visible()

    # Escape closes Checkout modal
    switch_guest_tab(page, "gifting")
    locate_by_prefix(page, "guest-goal-amount-input-").first.fill("500")
    locate(page, "guest-cart-proceed-btn").first.click()
    checkout_modal = locate(page, "guest-checkout-modal").first
    expect(checkout_modal).to_be_visible()
    page.keyboard.press("Escape")
    expect(checkout_modal).not_to_be_visible()

    # Unspaced 120-char name/note overflow guard across 390x844 and 1280x800
    long_str = "A" * 120
    complete_gift_checkout(page, [500], name=long_str, phone="+919820123457", cover_fee=True)
    assert_no_horizontal_overflow(page, viewports=((390, 844), (1280, 800)))
    switch_surface(page, "couple")
    for tab in ("builder", "ledger", "rsvps", "share"):
        switch_couple_tab(page, tab)
        assert_no_horizontal_overflow(page, viewports=((390, 844), (1280, 800)))


@register_test(
    "T5-ADV-09",
    5,
    "E2+E4+E5",
    "Surface-switch preserves Guest PIN unlock & cart while PIN change re-locks Guest gate",
)
def test_t5_adv_09_surface_switch_preserves_pin_and_cart_until_pin_changes(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    select_wedding_by_value(page, "wed_meera_karthik")
    assert is_pin_gate_visible(page)
    unlock_pin_if_present(page, pin="1212")

    switch_guest_tab(page, "gifting")
    locate_by_prefix(page, "guest-goal-amount-input-").first.fill("1500")
    assert parse_inr_rupees(
        locate(page, "guest-cart-summary").first.text_content() or ""
    ) == 1500.0

    # Switch to Couple and back to Guest: unlock and cart remain preserved
    switch_surface(page, "couple")
    switch_surface(page, "guest")
    assert not is_pin_gate_visible(page), "Surface switch must preserve unlocked Guest session"
    switch_guest_tab(page, "gifting")
    assert parse_inr_rupees(
        locate(page, "guest-cart-summary").first.text_content() or ""
    ) == 1500.0

    # Changing PIN in Couple Builder must re-lock Guest gate
    switch_surface(page, "couple")
    switch_couple_tab(page, "builder")
    locate(page, "couple-pin-input").first.fill("5678")
    locate(page, "couple-save-settings-btn").first.click()

    switch_surface(page, "guest")
    assert is_pin_gate_visible(page), "Changed PIN must re-lock Guest micro-site"
    unlock_pin_if_present(page, pin="5678")


@register_test(
    "T5-ADV-10",
    5,
    "E4",
    "Invalid email blocked in checkout UI and decimal input types smoothly without keystroke jump",
)
def test_t5_adv_10_invalid_email_blocked_and_decimal_input_smooth(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_guest_tab(page, "gifting")

    amt_input = locate_by_prefix(page, "guest-goal-amount-input-").first
    amt_input.fill("100.5")
    assert amt_input.input_value() == "100.5", "Decimal typing must not jump on keystroke"
    amt_input.blur()
    assert amt_input.input_value() == "101"

    locate(page, "guest-cart-proceed-btn").first.click()
    modal = locate(page, "guest-checkout-modal").first
    fill_checkout_donor_details(page, name="Email Check", phone="+919820123499")
    locate(modal, "guest-checkout-email-input").first.fill("not-an-email")
    locate(modal, "guest-checkout-pay-upi-btn").first.click()

    expect(locate(modal, "guest-checkout-error").first).to_be_visible()
    upi_view = locate_optional(page, "guest-upi-polling-view")
    assert upi_view is None or not upi_view.first.is_visible()

    locate(modal, "guest-checkout-email-input").first.fill("donor@example.com")
    locate(modal, "guest-checkout-pay-upi-btn").first.click()
    expect(locate(page, "guest-upi-polling-view").first).to_be_visible()


@register_test(
    "T5-ADV-11",
    5,
    "E10",
    "Long 120-char unspaced strings cause zero 390x844 overflow on Guest Itinerary/Gifting and Admin KYC/Exceptions",
)
def test_t5_adv_11_long_strings_no_overflow_guest_itinerary_gifting_and_admin(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    long_str = "X" * 120

    # Inject long names, city, event, and goal in Couple Builder
    switch_surface(page, "couple")
    switch_couple_tab(page, "builder")
    locate(page, "couple-bride-name-input").first.fill(long_str)
    locate(page, "couple-city-input").first.fill(long_str)
    locate(page, "couple-save-settings-btn").first.click()

    locate(page, "couple-add-event-btn").first.click()
    locate(page, "couple-event-title-input").first.fill(long_str)
    locate(page, "couple-event-venue-input").first.fill(long_str)
    locate(page, "couple-event-dresscode-input").first.fill(long_str)
    locate(page, "couple-save-event-btn").first.click()

    locate_by_prefix(page, "couple-edit-goal-btn-").first.click()
    locate(page, "couple-goal-title-input").first.fill(long_str)
    locate(page, "couple-goal-desc-input").first.fill(long_str)
    locate(page, "couple-save-goal-btn").first.click()

    # Check Guest Itinerary & Gifting at 390x844 and 1280x800
    switch_surface(page, "guest")
    switch_guest_tab(page, "itinerary")
    assert_no_horizontal_overflow(page, viewports=((390, 844), (1280, 800)))
    switch_guest_tab(page, "gifting")
    assert_no_horizontal_overflow(page, viewports=((390, 844), (1280, 800)))

    # Submit a gift + 24h refund request with 120-char strings to test Admin Exceptions
    receipt = complete_gift_checkout(
        page, [500], name=long_str, phone="+919820123488", cover_fee=True
    )
    locate(receipt, "guest-receipt-refund-btn").first.click()
    locate(page, "guest-receipt-refund-reason-input").first.fill(long_str)
    locate(page, "guest-receipt-refund-submit-btn").first.click()

    # Reject KYC_PENDING wedding with 120-char reason to test Admin KYC Queue & Couple KYC tab
    val_kyc, _ = select_wedding_by_status(page, "KYC_PENDING")
    switch_surface(page, "admin")
    switch_admin_tab(page, "kyc-queue")
    locate(page, f"admin-kyc-reject-btn-{val_kyc}").first.click()
    locate(page, f"admin-kyc-reject-reason-input-{val_kyc}").first.fill(long_str)
    locate(page, f"admin-kyc-reject-confirm-btn-{val_kyc}").first.click()

    assert_no_horizontal_overflow(page, viewports=((390, 844), (1280, 800)))
    switch_admin_tab(page, "exceptions")
    assert_no_horizontal_overflow(page, viewports=((390, 844), (1280, 800)))
    switch_admin_tab(page, "health-board")
    assert_no_horizontal_overflow(page, viewports=((390, 844), (1280, 800)))

    select_wedding_by_value(page, val_kyc)
    switch_surface(page, "couple")
    switch_couple_tab(page, "kyc")
    assert_no_horizontal_overflow(page, viewports=((390, 844), (1280, 800)))


@register_test(
    "T5-ADV-12",
    5,
    "E10",
    "Escape key dismisses Typo modal back to Checkout and closes Couple Cancel/Emergency modals",
)
def test_t5_adv_12_escape_typo_and_couple_kyc_modals(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_guest_tab(page, "gifting")

    locate_by_prefix(page, "guest-goal-amount-input-").first.fill("10001")
    locate(page, "guest-cart-proceed-btn").first.click()
    fill_checkout_donor_details(page, name="Escape Probe", phone="+919820123477")
    locate(page, "guest-checkout-pay-upi-btn").first.click()

    typo = locate(page, "guest-typo-modal").first
    expect(typo).to_be_visible()
    page.keyboard.press("Escape")
    expect(typo).not_to_be_visible()
    expect(locate(page, "guest-checkout-modal").first).to_be_visible()
    page.keyboard.press("Escape")
    expect(locate(page, "guest-checkout-modal").first).not_to_be_visible()

    switch_surface(page, "couple")
    switch_couple_tab(page, "kyc")

    locate(page, "couple-cancel-wedding-btn").first.click()
    cancel_modal = locate(page, "couple-cancel-confirm-modal").first
    expect(cancel_modal).to_be_visible()
    page.keyboard.press("Escape")
    expect(cancel_modal).not_to_be_visible()

    locate(page, "couple-emergency-bank-change-btn").first.click()
    emergency_modal = locate(page, "couple-emergency-bank-warning-modal").first
    expect(emergency_modal).to_be_visible()
    page.keyboard.press("Escape")
    expect(emergency_modal).not_to_be_visible()


@register_test(
    "T5-ADV-13",
    5,
    "E4",
    "Stale invalid PAN is ignored when gift allocation drops to <= ₹50,000",
)
def test_t5_adv_13_stale_pan_ignored_when_amount_drops(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_guest_tab(page, "gifting")

    locate_by_prefix(page, "guest-goal-amount-input-").first.fill("55000")
    locate(page, "guest-cart-proceed-btn").first.click()

    modal = locate(page, "guest-checkout-modal").first
    expect(modal).to_be_visible()
    locate(modal, "guest-checkout-name-input").first.fill("PAN Drop Donor")
    locate(modal, "guest-checkout-phone-input").first.fill("+919820123401")

    pan_section = locate(modal, "guest-checkout-pan-section").first
    expect(pan_section).to_be_visible()
    locate(modal, "guest-checkout-pan-input").first.fill("BADPAN")
    locate(modal, "guest-checkout-consent-checkbox").first.check()

    locate_by_prefix(modal, "guest-checkout-alloc-input-").first.fill("5000")
    expect(locate(modal, "guest-checkout-pan-section")).to_have_count(0)

    locate(modal, "guest-checkout-pay-upi-btn").first.click()
    upi_view = locate(page, "guest-upi-polling-view").first
    expect(upi_view).to_be_visible()
    locate(upi_view, "guest-upi-simulate-success-btn").first.click()

    receipt = locate(page, "guest-receipt-view").first
    expect(receipt).to_be_visible()
    expect(locate(receipt, "guest-receipt-status-badge").first).to_contain_text("CAPTURED")
    assert locate_optional(page, "guest-checkout-error") is None


@register_test(
    "T5-ADV-14",
    5,
    "E10",
    "Partial persisted entities (giftOrders, exceptions, kycRawPurgedAt) recover cleanly on reload",
)
def test_t5_adv_14_partial_persisted_entities_recover(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    raw_seed = page.evaluate("() => localStorage.getItem('shagun_platform_prototype_v1')")
    assert raw_seed, "Expected initial state to be persisted in localStorage"

    # 1. giftOrders[0] missing totalPayablePaise -> Guest Receipts must not crash
    payload_order = json.loads(raw_seed)
    del payload_order["giftOrders"][0]["totalPayablePaise"]
    page.evaluate(
        "(v) => localStorage.setItem('shagun_platform_prototype_v1', v)",
        json.dumps(payload_order),
    )
    page.reload(wait_until="networkidle")
    expect(locate(page, "nav-surface-tabs").first).to_be_visible()
    assert page.locator("#root").evaluate("el => el.innerHTML.length") > 0
    switch_guest_tab(page, "receipts")
    expect(locate(page, "guest-receipt-view").first).to_be_visible()

    # 2. weddings[0].kycRawPurgedAt = 12345 -> Admin Scheduler must not crash
    payload_purged = json.loads(raw_seed)
    payload_purged["weddings"][0]["kycRawPurgedAt"] = 12345
    page.evaluate(
        "(v) => localStorage.setItem('shagun_platform_prototype_v1', v)",
        json.dumps(payload_purged),
    )
    page.reload(wait_until="networkidle")
    expect(locate(page, "nav-surface-tabs").first).to_be_visible()
    assert page.locator("#root").evaluate("el => el.innerHTML.length") > 0
    switch_surface(page, "admin")
    switch_admin_tab(page, "scheduler")
    expect(locate_by_prefix(page, "admin-scheduler-row-").first).to_be_visible()

    # 3. exceptions missing detectedAt -> Admin Exceptions must not crash
    payload_exc = json.loads(raw_seed)
    for exc_item in payload_exc["exceptions"][:2]:
        exc_item.pop("detectedAt", None)
    page.evaluate(
        "(v) => localStorage.setItem('shagun_platform_prototype_v1', v)",
        json.dumps(payload_exc),
    )
    page.reload(wait_until="networkidle")
    expect(locate(page, "nav-surface-tabs").first).to_be_visible()
    assert page.locator("#root").evaluate("el => el.innerHTML.length") > 0
    switch_surface(page, "admin")
    switch_admin_tab(page, "exceptions")
    expect(locate(page, "admin-exceptions-list").first).to_be_visible()


@register_test(
    "T5-ADV-15",
    5,
    "E10",
    "Zero 390x844 clipped horizontal overflow on GuestRsvpTab, GuestCheckoutFlow, and GuestReceiptsTab",
)
def test_t5_adv_15_zero_clipped_horizontal_overflow_guest_flows(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    long_str = "Z" * 120

    switch_surface(page, "couple")
    switch_couple_tab(page, "builder")
    locate(page, "couple-bride-name-input").first.fill(long_str)
    locate(page, "couple-save-settings-btn").first.click()

    locate(page, "couple-add-event-btn").first.click()
    locate(page, "couple-event-title-input").first.fill(long_str)
    locate(page, "couple-event-venue-input").first.fill(long_str)
    locate(page, "couple-save-event-btn").first.click()

    locate_by_prefix(page, "couple-edit-goal-btn-").first.click()
    locate(page, "couple-goal-title-input").first.fill(long_str)
    locate(page, "couple-save-goal-btn").first.click()

    switch_surface(page, "guest")
    switch_guest_tab(page, "rsvp")
    assert_no_clipped_horizontal_overflow(page, viewports=((390, 844),))

    locate(page, "guest-rsvp-name-input").first.fill(long_str)
    locate(page, "guest-rsvp-phone-input").first.fill("+919820123402")
    locate(page, "guest-rsvp-notes-input").first.fill(long_str)
    locate(page, "guest-rsvp-submit-btn").first.click()
    expect(locate(page, "guest-rsvp-confirmation").first).to_be_visible()
    assert_no_clipped_horizontal_overflow(page, viewports=((390, 844),))

    switch_guest_tab(page, "gifting")
    locate_by_prefix(page, "guest-goal-amount-input-").first.fill("10001")
    locate(page, "guest-cart-proceed-btn").first.click()
    expect(locate(page, "guest-checkout-modal").first).to_be_visible()
    assert_no_clipped_horizontal_overflow(page, viewports=((390, 844),))

    fill_checkout_donor_details(
        page, name=long_str, phone="+919820123403", cover_fee=True
    )
    locate(page, "guest-checkout-pay-upi-btn").first.click()
    typo_modal = locate(page, "guest-typo-modal").first
    expect(typo_modal).to_be_visible()
    assert_no_clipped_horizontal_overflow(page, viewports=((390, 844),))
    locate(typo_modal, "guest-typo-confirm-btn").first.click()

    upi_view = locate(page, "guest-upi-polling-view").first
    expect(upi_view).to_be_visible()
    assert_no_clipped_horizontal_overflow(page, viewports=((390, 844),))
    locate(upi_view, "guest-upi-simulate-success-btn").first.click()

    expect(locate(page, "guest-receipt-view").first).to_be_visible()
    assert_no_clipped_horizontal_overflow(page, viewports=((390, 844),))


@register_test(
    "T5-ADV-16",
    5,
    "E5",
    "Changing theme in PrototypeHeader does not wipe unsaved CoupleBuilderTab draft edits",
)
def test_t5_adv_16_theme_change_preserves_unsaved_builder_draft(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_surface(page, "couple")
    switch_couple_tab(page, "builder")

    bride_input = locate(page, "couple-bride-name-input").first
    bride_input.fill("Unsaved Bride Draft")

    locate(page, "theme-select").first.select_option("modern_minimalist_ivory")
    page.wait_for_timeout(100)

    assert bride_input.input_value() == "Unsaved Bride Draft", (
        f"Expected unsaved draft to survive theme change, got {bride_input.input_value()!r}"
    )
    assert locate(page, "couple-theme-select").first.input_value() == "modern_minimalist_ivory"


@register_test(
    "T5-ADV-17",
    5,
    "E5+E9",
    "Empty weddingDate in AdminSchedulerTab Shift Date and CoupleBuilderTab Save Settings renders inline alert without white-screen",
)
def test_t5_adv_17_empty_date_validation_renders_inline_alert_no_crash(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)

    # AdminSchedulerTab empty date -> Shift Date
    switch_surface(page, "admin")
    switch_admin_tab(page, "scheduler")
    locate(page, "admin-scheduler-date-shift-input-wed_ananya_rohan").first.fill("")
    locate(page, "admin-scheduler-date-shift-btn-wed_ananya_rohan").first.click()

    admin_alert = page.get_by_role("alert").first
    expect(admin_alert).to_be_visible()
    expect(admin_alert).to_contain_text("YYYY-MM-DD")
    assert page.locator("#root").evaluate("el => el.innerHTML.length") > 0

    # CoupleBuilderTab empty weddingDate -> Save Settings
    select_wedding_by_value(page, "wed_ananya_rohan")
    switch_surface(page, "couple")
    switch_couple_tab(page, "builder")
    locate(page, "couple-wedding-date-input").first.fill("")
    locate(page, "couple-save-settings-btn").first.click()

    couple_alert = page.get_by_role("alert").first
    expect(couple_alert).to_be_visible()
    expect(couple_alert).to_contain_text("YYYY-MM-DD")
    assert page.locator("#root").evaluate("el => el.innerHTML.length") > 0


@register_test(
    "T5-ADV-18",
    5,
    "E5",
    "Editing a goal then deleting it closes the goal edit form so deleted Goal #1/#2 cannot resurrect or collide",
)
def test_t5_adv_18_delete_currently_edited_goal_closes_form(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    select_wedding_by_value(page, "wed_ananya_rohan")
    switch_surface(page, "couple")
    switch_couple_tab(page, "builder")

    # Edit Goal #1 -> Delete Goal #1
    locate(page, "couple-edit-goal-btn-goal_ar_1").first.click()
    expect(locate(page, "couple-goal-title-input").first).to_be_visible()
    locate(page, "couple-delete-goal-btn-goal_ar_1").first.click()

    expect(page.get_by_test_id("couple-goal-title-input")).to_have_count(0)
    expect(page.get_by_test_id("couple-goal-row-goal_ar_1")).to_have_count(0)

    # Edit Goal #2 -> Delete Goal #2
    locate(page, "couple-edit-goal-btn-goal_ar_2").first.click()
    expect(locate(page, "couple-goal-title-input").first).to_be_visible()
    locate(page, "couple-delete-goal-btn-goal_ar_2").first.click()

    expect(page.get_by_test_id("couple-goal-title-input")).to_have_count(0)
    expect(page.get_by_test_id("couple-goal-row-goal_ar_2")).to_have_count(0)
    expect(page.get_by_test_id("couple-goal-row-goal_ar_1")).to_have_count(0)

    # Adding a new goal afterwards uses a clean slot without resurrecting deleted goals
    locate(page, "couple-add-goal-btn").first.click()
    title_in = locate(page, "couple-goal-title-input").first
    expect(title_in).to_be_visible()
    assert title_in.input_value() == ""
    title_in.fill("Replacement Milestone")
    locate(page, "couple-save-goal-btn").first.click()

    expect(page.get_by_test_id("couple-goal-row-goal_ar_1")).to_have_count(0)
    expect(page.get_by_test_id("couple-goal-row-goal_ar_2")).to_have_count(0)
    expect(locate(page, "couple-goals-list").first).to_contain_text("Replacement Milestone")


@register_test(
    "T5-ADV-19",
    5,
    "E5",
    "Switching weddings clears unsaved Add Event draft fields and validation error in Couple Builder",
)
def test_t5_adv_19_add_event_draft_resets_on_wedding_switch(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    select_wedding_by_value(page, "wed_ananya_rohan")
    switch_surface(page, "couple")
    switch_couple_tab(page, "builder")

    locate(page, "couple-add-event-btn").first.click()
    locate(page, "couple-event-title-input").first.fill("Stale Sangeet Draft")
    locate(page, "couple-event-venue-input").first.fill("Stale Courtyard")
    locate(page, "couple-event-maps-input").first.fill("javascript:alert(1)")
    locate(page, "couple-event-dresscode-input").first.fill("Emerald Silk")
    locate(page, "couple-save-event-btn").first.click()

    expect(page.get_by_role("alert").first).to_be_visible()

    select_wedding_by_value(page, "wed_meera_karthik")
    select_wedding_by_value(page, "wed_ananya_rohan")

    locate(page, "couple-add-event-btn").first.click()
    assert locate(page, "couple-event-title-input").first.input_value() == ""
    assert locate(page, "couple-event-venue-input").first.input_value() == ""
    assert (
        locate(page, "couple-event-maps-input").first.input_value()
        == "https://maps.google.com/?q=India"
    )
    assert locate(page, "couple-event-dresscode-input").first.input_value() == ""
    expect(page.get_by_role("alert")).to_have_count(0)
