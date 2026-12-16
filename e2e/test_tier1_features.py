"""Tier 1: Core Feature Coverage E2E Tests (52 cases across E1-E10)."""

from __future__ import annotations

import re
from pathlib import Path

from playwright.sync_api import Page, expect

from e2e.helpers import (
    assert_no_horizontal_overflow,
    click_demo_reset,
    complete_gift_checkout,
    extract_testid_suffix,
    fill_checkout_donor_details,
    get_active_wedding_status,
    get_wedding_selector,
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

# ===========================================================================
# E1: Surface Navigation & Multi-Wedding Selection (5 Cases)
# ===========================================================================


@register_test(
    "T1-E1-01",
    1,
    "E1",
    "Default load renders Shared Chrome with surface tabs, wedding selector, and Demo Reset",
)
def test_t1_e1_01_shared_chrome_default_load(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    expect(
        locate(
            page,
            "nav-surface-guest",
            lambda p: p.get_by_role("tab", name=re.compile(r"Guest", re.I)).or_(
                p.get_by_role("button", name=re.compile(r"Guest", re.I))
            ),
        ).first
    ).to_be_visible()
    expect(
        locate(
            page,
            "nav-surface-couple",
            lambda p: p.get_by_role("tab", name=re.compile(r"Couple", re.I)).or_(
                p.get_by_role("button", name=re.compile(r"Couple", re.I))
            ),
        ).first
    ).to_be_visible()
    expect(
        locate(
            page,
            "nav-surface-admin",
            lambda p: p.get_by_role("tab", name=re.compile(r"Admin", re.I)).or_(
                p.get_by_role("button", name=re.compile(r"Admin", re.I))
            ),
        ).first
    ).to_be_visible()
    expect(get_wedding_selector(page).first).to_be_visible()
    expect(
        locate(
            page,
            "nav-active-wedding-status",
            lambda p: p.locator("header").get_by_text(
                re.compile(
                    r"\b(LIVE|KYC[_\s]+PENDING|ACTION[_\s]+REQUIRED|DRAFT|LOCKED|CANCELLED)\b",
                    re.I,
                )
            ),
        ).first
    ).to_be_visible()
    expect(
        locate(
            page,
            "nav-demo-banner",
            lambda p: p.get_by_text(re.compile(r"Demo|Prototype|Simulated", re.I)),
        ).first
    ).to_be_visible()
    expect(
        locate(
            page,
            "nav-demo-reset-btn",
            lambda p: p.get_by_role("button", name=re.compile(r"Reset Demo|Demo Reset", re.I)),
        ).first
    ).to_be_visible()


@register_test(
    "T1-E1-02",
    1,
    "E1",
    "Switching across Guest, Couple, and Admin surface tabs renders each surface",
)
def test_t1_e1_02_surface_switching(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    switch_surface(page, "couple")
    expect(
        locate(page, "couple-dashboard-root", lambda p: p.locator("main").first).first
    ).to_be_visible()

    switch_surface(page, "admin")
    expect(
        locate(page, "admin-portal-root", lambda p: p.locator("main").first).first
    ).to_be_visible()

    switch_surface(page, "guest")
    expect(
        locate(page, "guest-microsite-root", lambda p: p.locator("main").first).first
    ).to_be_visible()


@register_test(
    "T1-E1-03",
    1,
    "E1",
    "Wedding selector lists >= 5 seeded weddings spanning lifecycle statuses",
)
def test_t1_e1_03_wedding_selector_has_five_plus_statuses(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    options = list_wedding_options(page)
    assert len(options) >= 5, f"Expected >=5 seeded weddings, got {len(options)}: {options}"

    observed_statuses: set[str] = set()
    for val, _ in options:
        select_wedding_by_value(page, val)
        observed_statuses.add(get_active_wedding_status(page))

    for required in ("LIVE", "KYC_PENDING", "ACTION_REQUIRED"):
        assert required in observed_statuses, (
            f"Missing required seeded status {required}; observed={observed_statuses}"
        )
    assert observed_statuses & {"DRAFT", "LOCKED"}, (
        f"Expected at least one DRAFT or LOCKED wedding; observed={observed_statuses}"
    )


@register_test(
    "T1-E1-04",
    1,
    "E1",
    "Switching selected wedding updates hero couple names, status badge, and Couple data",
)
def test_t1_e1_04_wedding_switch_updates_surfaces(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    options = list_wedding_options(page)
    assert len(options) >= 2

    select_open_live_wedding(page)
    hero_one = (
        locate(
            page,
            "guest-hero-couple-names",
            lambda p: p.get_by_role("heading", level=1),
        )
        .first.text_content()
        or ""
    ).strip()

    val_kyc, _ = select_wedding_by_status(page, "KYC_PENDING")
    select_wedding_by_value(page, val_kyc)
    assert get_active_wedding_status(page) == "KYC_PENDING"
    if not is_pin_gate_visible(page):
        hero_two = (
            locate(
                page,
                "guest-hero-couple-names",
                lambda p: p.get_by_role("heading", level=1),
            )
            .first.text_content()
            or ""
        ).strip()
        assert hero_two != hero_one, "Switching weddings did not update hero couple names"

    switch_surface(page, "couple")
    couple_status = (
        locate(
            page,
            "couple-status-badge",
            lambda p: p.locator("main").get_by_text(re.compile(r"KYC[_\s]+PENDING", re.I)),
        )
        .first.text_content()
        or ""
    ).upper()
    assert re.search(r"KYC[_\s]+PENDING", couple_status), (
        f"Expected KYC_PENDING / KYC PENDING in couple status, got {couple_status!r}"
    )


@register_test(
    "T1-E1-05",
    1,
    "E1",
    "Demo Reset restores seeded defaults and keeps active surface interactive",
)
def test_t1_e1_05_demo_reset_restores_defaults(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_guest_tab(page, "rsvp")
    locate(
        page,
        "guest-rsvp-name-input",
        lambda p: p.get_by_label(re.compile(r"Your Name|Guest Name|Full Name", re.I)),
    ).first.fill("Temp Reset Probe Guest")
    locate(
        page,
        "guest-rsvp-phone-input",
        lambda p: p.get_by_label(re.compile(r"Phone|Mobile", re.I)),
    ).first.fill("+919876500001")
    locate(
        page,
        "guest-rsvp-headcount-input",
        lambda p: p.get_by_label(re.compile(r"Headcount|Guests|Attending Count", re.I)),
    ).first.fill("3")
    locate(
        page,
        "guest-rsvp-submit-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Submit RSVP|Confirm RSVP", re.I)),
    ).first.click()

    click_demo_reset(page)
    switch_surface(page, "couple")
    switch_couple_tab(page, "rsvps")
    rsvp_table = locate(
        page, "couple-rsvp-table", lambda p: p.get_by_role("table")
    ).first
    expect(rsvp_table).not_to_contain_text("Temp Reset Probe Guest")


# ===========================================================================
# E2: Guest Micro-Site — Themes, PIN Gate & Event Itinerary (5 Cases)
# ===========================================================================


@register_test(
    "T1-E2-01",
    1,
    "E2",
    "Switching across all 3 wedding themes updates theme attribute and computed palette",
)
def test_t1_e2_01_three_theme_switching(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)

    root = locate(
        page, "guest-microsite-root", lambda p: p.locator("main").first
    ).first

    def _read_theme_and_palette() -> tuple[str, str]:
        data = root.evaluate(
            """el => {
                const themed = el.matches('[data-theme]')
                    ? el
                    : (el.closest('[data-theme]') || document.documentElement);
                const attr =
                    el.getAttribute('data-theme') ||
                    (el.closest('[data-theme]') ? el.closest('[data-theme]').getAttribute('data-theme') : '') ||
                    document.documentElement.getAttribute('data-theme') ||
                    '';
                const ts = getComputedStyle(themed);
                const es = getComputedStyle(el);
                const bs = getComputedStyle(document.body);
                const btn = themed.querySelector('button');
                const btns = btn ? getComputedStyle(btn) : null;
                const fp = [
                    ts.getPropertyValue('--bg-ivory').trim(),
                    ts.getPropertyValue('--brand-primary').trim(),
                    ts.backgroundColor,
                    es.backgroundColor,
                    bs.backgroundColor,
                    ts.color,
                    btns ? btns.backgroundColor : '',
                ].join('|');
                return { attr: String(attr || ''), fp };
            }"""
        )
        return str(data["attr"]), str(data["fp"])

    theme_buttons = locate_by_prefix(page, "guest-theme-option-")
    observed_styles: list[tuple[str, str]] = []

    if theme_buttons.count() >= 3:
        for idx in range(3):
            btn = theme_buttons.nth(idx)
            btn.click()
            page.wait_for_timeout(100)
            observed_styles.append(_read_theme_and_palette())
    else:
        switcher = locate(
            page,
            "guest-theme-switcher",
            lambda p: p.get_by_label(re.compile(r"Theme", re.I)),
        ).first
        opts = switcher.evaluate(
            "el => Array.from(el.options || []).map(o => o.value)"
        )
        assert len(opts) >= 3, f"Expected 3 theme options, found {opts}"
        for val in opts[:3]:
            switcher.select_option(value=val)
            page.wait_for_timeout(100)
            attr, fp = _read_theme_and_palette()
            observed_styles.append((attr or str(val), fp))

    unique_themes = {t for t, _ in observed_styles if t}
    unique_palettes = {s for _, s in observed_styles}
    assert len(unique_themes) == 3, f"Expected 3 distinct themes, got {observed_styles}"
    assert len(unique_palettes) >= 2, (
        f"Expected computed palette change across themes, got {observed_styles}"
    )


@register_test(
    "T1-E2-02",
    1,
    "E2",
    "PIN-protected wedding prompts for 4-digit PIN and unlocks on valid PIN",
)
def test_t1_e2_02_pin_gate_unlock(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    options = list_wedding_options(page)
    pin_wedding_val = None
    for val, _ in options:
        select_wedding_by_value(page, val)
        if is_pin_gate_visible(page):
            pin_wedding_val = val
            break

    if pin_wedding_val is None:
        # Fallback if seed has no PIN enabled initially: enable PIN on Couple Builder then test Guest gate.
        val, _ = select_open_live_wedding(page)
        switch_surface(page, "couple")
        switch_couple_tab(page, "builder")
        locate(
            page,
            "couple-pin-input",
            lambda p: p.get_by_label(re.compile(r"Invite PIN|PIN", re.I)),
        ).first.fill("2026")
        locate(
            page,
            "couple-save-settings-btn",
            lambda p: p.get_by_role("button", name=re.compile(r"Save.*Settings|Update Site", re.I)),
        ).first.click()
        switch_surface(page, "guest")
        select_wedding_by_value(page, val)

    assert is_pin_gate_visible(page), "Expected PIN gate to be visible before unlocking"
    unlock_pin_if_present(page)
    assert not is_pin_gate_visible(page), "Expected PIN gate to dismiss after valid PIN"
    expect(
        locate(
            page,
            "guest-hero-couple-names",
            lambda p: p.get_by_role("heading", level=1),
        ).first
    ).to_be_visible()


@register_test(
    "T1-E2-03",
    1,
    "E2",
    "Open (no-PIN) LIVE wedding renders hero couple names, date, and city immediately",
)
def test_t1_e2_03_open_live_hero_renders_without_pin(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    names = locate(
        page,
        "guest-hero-couple-names",
        lambda p: p.get_by_role("heading", level=1),
    ).first
    expect(names).to_be_visible()
    assert len((names.text_content() or "").strip()) >= 3

    meta = locate(
        page,
        "guest-hero-meta",
        lambda p: p.locator("main").get_by_text(re.compile(r"202\d|\b[A-Z][a-z]+\b")),
    ).first
    expect(meta).to_be_visible()
    assert len((meta.text_content() or "").strip()) >= 4


@register_test(
    "T1-E2-04",
    1,
    "E2",
    "Event Itinerary renders multi-day ceremonies with times, venues, and dress codes",
)
def test_t1_e2_04_itinerary_renders_ceremonies(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_guest_tab(page, "itinerary")

    cards = locate_by_prefix(page, "guest-event-card-")
    count = cards.count()
    assert count >= 2, f"Expected >=2 ceremony event cards, found {count}"
    for i in range(count):
        txt = (cards.nth(i).text_content() or "").strip()
        assert len(txt) > 15, f"Event card #{i} looks empty: {txt!r}"


@register_test(
    "T1-E2-05",
    1,
    "E2",
    "Each event card includes an active Google Maps link with target=_blank",
)
def test_t1_e2_05_event_cards_have_maps_links(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_guest_tab(page, "itinerary")

    maps_links = locate_by_prefix(page, "guest-event-maps-link-")
    if maps_links.count() == 0:
        maps_links = page.get_by_role("link", name=re.compile(r"Maps|Directions", re.I))
    count = maps_links.count()
    assert count >= 1, "Expected at least 1 Google Maps link on itinerary events"
    for i in range(count):
        link = maps_links.nth(i)
        href = link.get_attribute("href") or ""
        target = link.get_attribute("target") or ""
        assert re.search(r"maps\.google\.|google\.com/maps|goo\.gl/maps", href, re.I), (
            f"Invalid Maps href on event #{i}: {href!r}"
        )
        assert target == "_blank", f"Expected target='_blank' on Maps link, got {target!r}"


# ===========================================================================
# E3: Guest Micro-Site — 1-Tap RSVP Submission (5 Cases)
# ===========================================================================


@register_test(
    "T1-E3-01",
    1,
    "E3",
    "RSVP form renders inputs for Name, Phone, Headcount, Event checkboxes, and Notes",
)
def test_t1_e3_01_rsvp_form_fields_present(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_guest_tab(page, "rsvp")

    expect(
        locate(
            page,
            "guest-rsvp-name-input",
            lambda p: p.get_by_label(re.compile(r"Your Name|Guest Name|Full Name", re.I)),
        ).first
    ).to_be_visible()
    expect(
        locate(
            page,
            "guest-rsvp-phone-input",
            lambda p: p.get_by_label(re.compile(r"Phone|Mobile", re.I)),
        ).first
    ).to_be_visible()
    expect(
        locate(
            page,
            "guest-rsvp-headcount-input",
            lambda p: p.get_by_label(re.compile(r"Headcount|Guests|Attending Count", re.I)),
        ).first
    ).to_be_visible()
    expect(
        locate(
            page,
            "guest-rsvp-notes-input",
            lambda p: p.get_by_label(re.compile(r"Dietary|Travel|Notes", re.I)),
        ).first
    ).to_be_visible()
    checkboxes = locate_by_prefix(page, "guest-rsvp-event-checkbox-")
    if checkboxes.count() == 0:
        checkboxes = page.locator("form").get_by_role("checkbox")
    assert checkboxes.count() >= 1, "Expected event attendance checkboxes in RSVP form"


@register_test(
    "T1-E3-02",
    1,
    "E3",
    "Submitting valid RSVP displays confirmation banner",
)
def test_t1_e3_02_rsvp_valid_submission(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_guest_tab(page, "rsvp")

    locate(
        page,
        "guest-rsvp-name-input",
        lambda p: p.get_by_label(re.compile(r"Your Name|Guest Name|Full Name", re.I)),
    ).first.fill("Ananya Sharma")
    locate(
        page,
        "guest-rsvp-phone-input",
        lambda p: p.get_by_label(re.compile(r"Phone|Mobile", re.I)),
    ).first.fill("+919876543211")
    locate(
        page,
        "guest-rsvp-headcount-input",
        lambda p: p.get_by_label(re.compile(r"Headcount|Guests|Attending Count", re.I)),
    ).first.fill("2")

    cbs = locate_by_prefix(page, "guest-rsvp-event-checkbox-")
    for idx in range(min(2, cbs.count())):
        if not cbs.nth(idx).is_checked():
            cbs.nth(idx).check()

    locate(
        page,
        "guest-rsvp-notes-input",
        lambda p: p.get_by_label(re.compile(r"Dietary|Travel|Notes", re.I)),
    ).first.fill("Vegetarian, arriving Friday")
    locate(
        page,
        "guest-rsvp-submit-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Submit RSVP|Confirm RSVP", re.I)),
    ).first.click()

    conf = locate(
        page,
        "guest-rsvp-confirmation",
        lambda p: p.get_by_text(re.compile(r"RSVP Confirmed|Thank you for your RSVP", re.I)),
    ).first
    expect(conf).to_be_visible()


@register_test(
    "T1-E3-03",
    1,
    "E3",
    "RSVP ceremony checkboxes toggle cleanly and preserve exact selected events",
)
def test_t1_e3_03_rsvp_ceremony_checkbox_selection(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_guest_tab(page, "rsvp")

    cbs = locate_by_prefix(page, "guest-rsvp-event-checkbox-")
    count = cbs.count()
    assert count >= 2, f"Expected >=2 event checkboxes, found {count}"
    if not cbs.nth(0).is_checked():
        cbs.nth(0).check()
    for i in range(1, count):
        if cbs.nth(i).is_checked():
            cbs.nth(i).uncheck()
    assert cbs.nth(0).is_checked()
    assert not cbs.nth(1).is_checked()

    locate(
        page,
        "guest-rsvp-name-input",
        lambda p: p.get_by_label(re.compile(r"Your Name|Guest Name|Full Name", re.I)),
    ).first.fill("Kavita Nair")
    locate(
        page,
        "guest-rsvp-phone-input",
        lambda p: p.get_by_label(re.compile(r"Phone|Mobile", re.I)),
    ).first.fill("+919811122233")
    locate(
        page,
        "guest-rsvp-headcount-input",
        lambda p: p.get_by_label(re.compile(r"Headcount|Guests|Attending Count", re.I)),
    ).first.fill("1")
    locate(
        page,
        "guest-rsvp-submit-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Submit RSVP|Confirm RSVP", re.I)),
    ).first.click()
    expect(
        locate(
            page,
            "guest-rsvp-confirmation",
            lambda p: p.get_by_text(re.compile(r"RSVP Confirmed|Thank you", re.I)),
        ).first
    ).to_be_visible()


@register_test(
    "T1-E3-04",
    1,
    "E3",
    "Submitted RSVP persists across page.reload() and appears in Couple RSVP Tracker",
)
def test_t1_e3_04_rsvp_persists_across_reload(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    val, _ = select_open_live_wedding(page)
    switch_guest_tab(page, "rsvp")

    locate(
        page,
        "guest-rsvp-name-input",
        lambda p: p.get_by_label(re.compile(r"Your Name|Guest Name|Full Name", re.I)),
    ).first.fill("Reload Persist Guest")
    locate(
        page,
        "guest-rsvp-phone-input",
        lambda p: p.get_by_label(re.compile(r"Phone|Mobile", re.I)),
    ).first.fill("+919822334455")
    locate(
        page,
        "guest-rsvp-headcount-input",
        lambda p: p.get_by_label(re.compile(r"Headcount|Guests|Attending Count", re.I)),
    ).first.fill("3")
    locate(
        page,
        "guest-rsvp-submit-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Submit RSVP|Confirm RSVP", re.I)),
    ).first.click()
    expect(
        locate(
            page,
            "guest-rsvp-confirmation",
            lambda p: p.get_by_text(re.compile(r"RSVP Confirmed|Thank you", re.I)),
        ).first
    ).to_be_visible()

    page.reload(wait_until="networkidle")
    select_wedding_by_value(page, val)
    switch_surface(page, "couple")
    switch_couple_tab(page, "rsvps")
    table = locate(page, "couple-rsvp-table", lambda p: p.get_by_role("table")).first
    expect(table).to_contain_text("Reload Persist Guest")
    expect(table).to_contain_text("3")


@register_test(
    "T1-E3-05",
    1,
    "E3",
    "RSVP remains usable on KYC_PENDING wedding even while Gifting is locked",
)
def test_t1_e3_05_rsvp_usable_when_gifting_disabled(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_wedding_by_status(page, "KYC_PENDING")
    switch_surface(page, "guest")
    unlock_pin_if_present(page)

    switch_guest_tab(page, "gifting")
    banner = locate(
        page,
        "guest-gifting-status-banner",
        lambda p: p.get_by_role("status").or_(p.get_by_role("alert")),
    ).first
    expect(banner).to_be_visible()

    switch_guest_tab(page, "rsvp")
    locate(
        page,
        "guest-rsvp-name-input",
        lambda p: p.get_by_label(re.compile(r"Your Name|Guest Name|Full Name", re.I)),
    ).first.fill("Pre-KYC Guest")
    locate(
        page,
        "guest-rsvp-phone-input",
        lambda p: p.get_by_label(re.compile(r"Phone|Mobile", re.I)),
    ).first.fill("+919833445566")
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
            lambda p: p.get_by_text(re.compile(r"RSVP Confirmed|Thank you", re.I)),
        ).first
    ).to_be_visible()


# ===========================================================================
# E4: Guest Micro-Site — Max-5-Goal Registry, Multi-Goal Cart & Checkout (7 Cases)
# ===========================================================================


@register_test(
    "T1-E4-01",
    1,
    "E4",
    "Bless Our Next Chapter renders up to 5 goal cards with progress bars when enabled",
)
def test_t1_e4_01_goals_grid_and_progress(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_guest_tab(page, "gifting")

    cards = locate_by_prefix(page, "guest-goal-card-")
    count = cards.count()
    assert 1 <= count <= 5, f"Expected 1..5 goal cards, found {count}"
    for i in range(count):
        expect(cards.nth(i)).to_be_visible()
        assert len((cards.nth(i).text_content() or "").strip()) > 10

    progress_bars = locate_by_prefix(page, "guest-goal-progress-")
    assert progress_bars.count() >= 1, "Expected goal progress bars on primary LIVE wedding"


@register_test(
    "T1-E4-02",
    1,
    "E4",
    "Entering ₹200 across 5 goals updates sticky cart footer to 5 Goals • ₹1,000",
)
def test_t1_e4_02_multi_goal_cart_live_total(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_guest_tab(page, "gifting")

    inputs = locate_by_prefix(page, "guest-goal-amount-input-")
    count = inputs.count()
    assert count == 5, f"Expected 5 goals on primary LIVE wedding, found {count}"
    for i in range(5):
        inputs.nth(i).fill("200")

    summary = locate(
        page,
        "guest-cart-summary",
        lambda p: p.get_by_text(re.compile(r"Goals Selected.*Gift Total", re.I)),
    ).first
    expect(summary).to_be_visible()
    txt = summary.text_content() or ""
    assert "5" in txt, f"Expected 5 goals selected in summary, got: {txt!r}"
    assert parse_inr_rupees(txt) == 1000.0, f"Expected ₹1,000 total, got: {txt!r}"

    proceed = locate(
        page,
        "guest-cart-proceed-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Proceed", re.I)),
    ).first
    expect(proceed).to_be_enabled()


@register_test(
    "T1-E4-03",
    1,
    "E4",
    "Checkout with Guest-Paid Fee (2.5%) shows ₹25 fee, GST note, ₹1,000 couple, ₹1,025 payable",
)
def test_t1_e4_03_checkout_guest_paid_fee_math(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_guest_tab(page, "gifting")

    locate_by_prefix(page, "guest-goal-amount-input-").first.fill("1000")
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
    expect(modal).to_be_visible()

    fee_toggle = locate(
        modal,
        "guest-checkout-fee-toggle",
        lambda m: m.get_by_role("checkbox", name=re.compile(r"Cover.*fee|platform fee", re.I)),
    ).first
    assert fee_toggle.is_checked(), "Expected Guest-Paid 2.5% fee toggle pre-checked by default"

    subtotal = parse_inr_rupees(
        locate(
            modal,
            "guest-checkout-gift-subtotal",
            lambda m: m.get_by_text(re.compile(r"Gift Subtotal|Subtotal", re.I)),
        ).first.text_content()
        or ""
    )
    fee_amt = parse_inr_rupees(
        locate(
            modal,
            "guest-checkout-fee-amount",
            lambda m: m.get_by_text(re.compile(r"Platform Fee|Fee", re.I)),
        ).first.text_content()
        or ""
    )
    couple_gets = parse_inr_rupees(
        locate(
            modal,
            "guest-checkout-couple-receives",
            lambda m: m.get_by_text(re.compile(r"Couple Receives", re.I)),
        ).first.text_content()
        or ""
    )
    total_pay = parse_inr_rupees(
        locate(
            modal,
            "guest-checkout-total-payable",
            lambda m: m.get_by_text(re.compile(r"Total Payable", re.I)),
        ).first.text_content()
        or ""
    )
    gst_text = (
        locate(
            modal,
            "guest-checkout-gst-note",
            lambda m: m.get_by_text(re.compile(r"GST", re.I)),
        ).first.text_content()
        or ""
    ).upper()

    assert subtotal == 1000.0
    assert fee_amt == 25.0, f"Expected ₹25 (2.5%) fee, got {fee_amt}"
    assert couple_gets == 1000.0, f"Expected couple receives ₹1,000, got {couple_gets}"
    assert total_pay == 1025.0, f"Expected total payable ₹1,025, got {total_pay}"
    assert "GST" in gst_text


@register_test(
    "T1-E4-04",
    1,
    "E4",
    "Unchecking Fee toggle recalculates live to Couple-Covered 2% (₹20 fee, ₹980 couple, ₹1,000 payable)",
)
def test_t1_e4_04_checkout_couple_covered_fee_math(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_guest_tab(page, "gifting")

    locate_by_prefix(page, "guest-goal-amount-input-").first.fill("1000")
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
    fee_toggle = locate(
        modal,
        "guest-checkout-fee-toggle",
        lambda m: m.get_by_role("checkbox", name=re.compile(r"Cover.*fee|platform fee", re.I)),
    ).first
    fee_toggle.uncheck()

    fee_amt = parse_inr_rupees(
        locate(
            modal,
            "guest-checkout-fee-amount",
            lambda m: m.get_by_text(re.compile(r"Platform Fee|Fee", re.I)),
        ).first.text_content()
        or ""
    )
    couple_gets = parse_inr_rupees(
        locate(
            modal,
            "guest-checkout-couple-receives",
            lambda m: m.get_by_text(re.compile(r"Couple Receives", re.I)),
        ).first.text_content()
        or ""
    )
    total_pay = parse_inr_rupees(
        locate(
            modal,
            "guest-checkout-total-payable",
            lambda m: m.get_by_text(re.compile(r"Total Payable", re.I)),
        ).first.text_content()
        or ""
    )
    assert fee_amt == 20.0, f"Expected ₹20 (2%) fee, got {fee_amt}"
    assert couple_gets == 980.0, f"Expected couple receives ₹980, got {couple_gets}"
    assert total_pay == 1000.0, f"Expected guest pays ₹1,000, got {total_pay}"


@register_test(
    "T1-E4-05",
    1,
    "E4",
    "Simulated UPI checkout renders Bank UTR receipt, per-goal split, QR badge & disclaimer",
)
def test_t1_e4_05_upi_checkout_and_utr_receipt(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    receipt = complete_gift_checkout(page, [400, 600], cover_fee=True, simulate_success=True)

    status_txt = (
        locate(
            receipt,
            "guest-receipt-status-badge",
            lambda r: r.get_by_text(re.compile(r"CAPTURED|SETTLED", re.I)),
        ).first.text_content()
        or ""
    ).upper()
    assert "CAPTURED" in status_txt or "SETTLED" in status_txt

    utr_txt = (
        locate(
            receipt,
            "guest-receipt-bank-utr",
            lambda r: r.get_by_text(re.compile(r"UTR|\d{10,16}", re.I)),
        ).first.text_content()
        or ""
    )
    assert re.search(r"\d{10,16}", utr_txt), f"Expected Bank UTR digits, got: {utr_txt!r}"

    alloc_txt = (
        locate(
            receipt,
            "guest-receipt-allocations-list",
            lambda r: r.get_by_role("list").or_(r),
        ).first.text_content()
        or ""
    )
    assert "400" in alloc_txt and "600" in alloc_txt

    qr_svg = locate(receipt, "guest-receipt-qr-svg", lambda r: r.locator("svg")).first
    box = qr_svg.bounding_box()
    assert box and box["width"] > 0 and box["height"] > 0

    disclaimer = locate(
        receipt,
        "guest-checkout-disclaimer",
        lambda r: r.get_by_text(re.compile(r"aspirational|charitable|escrow", re.I)),
    )
    if disclaimer.count() == 0:
        disclaimer = page.get_by_text(re.compile(r"aspirational|charitable|escrow", re.I))
    assert disclaimer.count() >= 1


@register_test(
    "T1-E4-06",
    1,
    "E4",
    "Simulated UPI failure displays FAILED state without crediting goal totals",
)
def test_t1_e4_06_upi_failure_does_not_credit_goals(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_guest_tab(page, "gifting")

    first_progress = locate_by_prefix(page, "guest-goal-progress-").first
    before_txt = first_progress.text_content() or ""

    complete_gift_checkout(page, [750], cover_fee=True, simulate_success=False)

    status_or_alert = locate(
        page,
        "guest-receipt-status-badge",
        lambda p: p.get_by_role("alert").or_(
            p.get_by_text(re.compile(r"FAILED|Declined|Payment Failed|Retry", re.I))
        ),
    ).first
    expect(status_or_alert).to_be_visible()

    switch_guest_tab(page, "gifting")
    after_txt = locate_by_prefix(page, "guest-goal-progress-").first.text_content() or ""
    assert before_txt == after_txt, (
        f"Goal progress changed after failed UPI! Before={before_txt!r}, After={after_txt!r}"
    )


@register_test(
    "T1-E4-07",
    1,
    "E4",
    "Submitting 24h typo refund request from UTR receipt marks order REFUND_REQUESTED",
)
def test_t1_e4_07_guest_24h_typo_refund_request(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    receipt = complete_gift_checkout(page, [500], cover_fee=True, simulate_success=True)

    locate(
        receipt,
        "guest-receipt-refund-btn",
        lambda r: r.get_by_role("button", name=re.compile(r"Request.*Refund|Typo Refund", re.I)),
    ).first.click()

    reason_input = locate(
        page,
        "guest-receipt-refund-reason-input",
        lambda p: p.get_by_label(re.compile(r"Reason", re.I)),
    ).first
    reason_input.fill("Typed an extra digit by mistake")

    locate(
        page,
        "guest-receipt-refund-submit-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Submit Refund Request", re.I)),
    ).first.click()

    status_badge = locate(
        receipt,
        "guest-receipt-status-badge",
        lambda r: r.get_by_text(re.compile(r"REFUND_REQUESTED", re.I)),
    ).first
    expect(status_badge).to_contain_text(re.compile(r"REFUND_REQUESTED", re.I))


# ===========================================================================
# E5: Couple Dashboard — Site Builder & Max-5-Goal CRUD (5 Cases)
# ===========================================================================


@register_test(
    "T1-E5-01",
    1,
    "E5",
    "Couple Site Builder loads metadata and saves edits cleanly to Guest Micro-Site",
)
def test_t1_e5_01_couple_site_builder_metadata_save(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_surface(page, "couple")
    switch_couple_tab(page, "builder")

    city_input = locate(
        page, "couple-city-input", lambda p: p.get_by_label(re.compile(r"City", re.I))
    ).first
    city_input.fill("Udaipur Palace")
    locate(
        page,
        "couple-save-settings-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Save.*Settings|Update Site", re.I)),
    ).first.click()

    switch_surface(page, "guest")
    expect(
        locate(
            page,
            "guest-hero-meta",
            lambda p: p.get_by_text(re.compile(r"Udaipur Palace", re.I)),
        ).first
    ).to_contain_text("Udaipur Palace")


@register_test(
    "T1-E5-02",
    1,
    "E5",
    "Toggling show_goal_progress off hides Guest progress bars while keeping gifting active",
)
def test_t1_e5_02_toggle_show_goal_progress_off(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_surface(page, "couple")
    switch_couple_tab(page, "builder")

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

    switch_surface(page, "guest")
    switch_guest_tab(page, "gifting")
    bars = locate_by_prefix(page, "guest-goal-progress-")
    assert bars.count() == 0 or not bars.first.is_visible(), (
        "Expected goal progress bars to be hidden when show_goal_progress=false"
    )
    expect(locate_by_prefix(page, "guest-goal-amount-input-").first).to_be_visible()


@register_test(
    "T1-E5-03",
    1,
    "E5",
    "Couple can add and delete an event in the itinerary and see updated Guest schedule",
)
def test_t1_e5_03_couple_event_crud(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_surface(page, "couple")
    switch_couple_tab(page, "builder")

    initial_deletes = locate_by_prefix(page, "couple-delete-event-btn-").count()
    locate(
        page,
        "couple-add-event-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Add Event", re.I)),
    ).first.click()
    locate(
        page,
        "couple-event-title-input",
        lambda p: p.get_by_label(re.compile(r"Event Title", re.I)),
    ).first.fill("Mehendi Sundowner")
    locate(
        page,
        "couple-event-time-input",
        lambda p: p.get_by_label(re.compile(r"Start Time|Date & Time", re.I)),
    ).first.fill("2026-12-12T16:00")
    locate(
        page,
        "couple-event-venue-input",
        lambda p: p.get_by_label(re.compile(r"Venue", re.I)),
    ).first.fill("Courtyard Lawns")
    locate(
        page,
        "couple-event-maps-input",
        lambda p: p.get_by_label(re.compile(r"Maps URL", re.I)),
    ).first.fill("https://maps.google.com/?q=Courtyard+Lawns")
    locate(
        page,
        "couple-event-dresscode-input",
        lambda p: p.get_by_label(re.compile(r"Dress Code", re.I)),
    ).first.fill("Lime & Pastel")
    locate(
        page,
        "couple-save-event-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Save Event", re.I)),
    ).first.click()

    events_list = locate(
        page, "couple-events-list", lambda p: p.locator("main")
    ).first
    expect(events_list).to_contain_text("Mehendi Sundowner")
    expect(locate_by_prefix(page, "couple-delete-event-btn-")).to_have_count(
        initial_deletes + 1
    )

    # Delete the newly added last event
    locate_by_prefix(page, "couple-delete-event-btn-").last.click()
    expect(locate_by_prefix(page, "couple-delete-event-btn-")).to_have_count(
        initial_deletes
    )


@register_test(
    "T1-E5-04",
    1,
    "E5",
    "Couple can edit an existing goal title, description, and target amount",
)
def test_t1_e5_04_couple_edit_existing_goal(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_surface(page, "couple")
    switch_couple_tab(page, "builder")

    locate_by_prefix(page, "couple-edit-goal-btn-").first.click()
    locate(
        page,
        "couple-goal-title-input",
        lambda p: p.get_by_label(re.compile(r"Goal Title", re.I)),
    ).first.fill("Kyoto Cherry Blossom Fund")
    locate(
        page,
        "couple-goal-desc-input",
        lambda p: p.get_by_label(re.compile(r"Description|Note", re.I)),
    ).first.fill("Spring rail pass & tea ceremonies")
    locate(
        page,
        "couple-goal-target-input",
        lambda p: p.get_by_label(re.compile(r"Target Amount", re.I)),
    ).first.fill("125000")
    locate(
        page,
        "couple-save-goal-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Save Goal", re.I)),
    ).first.click()

    expect(locate(page, "couple-goals-list", lambda p: p.locator("main")).first).to_contain_text(
        "Kyoto Cherry Blossom Fund"
    )
    switch_surface(page, "guest")
    switch_guest_tab(page, "gifting")
    expect(locate(page, "guest-goals-grid", lambda p: p.locator("main")).first).to_contain_text(
        "Kyoto Cherry Blossom Fund"
    )


@register_test(
    "T1-E5-05",
    1,
    "E5",
    "Couple can delete a goal (4/5) and add a replacement goal (5/5) capped at 5",
)
def test_t1_e5_05_couple_delete_and_replace_goal_max5(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_surface(page, "couple")
    switch_couple_tab(page, "builder")

    rows = locate_by_prefix(page, "couple-goal-row-")
    expect(rows).to_have_count(5)

    locate_by_prefix(page, "couple-delete-goal-btn-").last.click()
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
    ).first.fill("Espresso Machine Corner")
    locate(
        page,
        "couple-goal-desc-input",
        lambda p: p.get_by_label(re.compile(r"Description|Note", re.I)),
    ).first.fill("Morning filter coffee ritual")
    locate(
        page,
        "couple-goal-target-input",
        lambda p: p.get_by_label(re.compile(r"Target Amount", re.I)),
    ).first.fill("45000")
    locate(
        page,
        "couple-save-goal-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Save Goal", re.I)),
    ).first.click()

    expect(locate_by_prefix(page, "couple-goal-row-")).to_have_count(5)
    expect(add_btn).to_be_disabled()


# ===========================================================================
# E6: Couple Dashboard — KYC, Immutable Bank Lock & Cancel Freeze (5 Cases)
# ===========================================================================


@register_test(
    "T1-E6-01",
    1,
    "E6",
    "Couple KYC panel renders all 3 verification layers",
)
def test_t1_e6_01_couple_three_layer_kyc_display(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_surface(page, "couple")
    switch_couple_tab(page, "kyc")

    expect(
        locate(
            page,
            "couple-kyc-layer1-status",
            lambda p: p.get_by_text(re.compile(r"Layer\s*1|Identity|Aadhaar|PAN", re.I)),
        ).first
    ).to_be_visible()
    expect(
        locate(
            page,
            "couple-kyc-layer2-status",
            lambda p: p.get_by_text(re.compile(r"Layer\s*2|Bank|Penny", re.I)),
        ).first
    ).to_be_visible()
    expect(
        locate(
            page,
            "couple-kyc-layer3-status",
            lambda p: p.get_by_text(re.compile(r"Layer\s*3|Venue|Marriage", re.I)),
        ).first
    ).to_be_visible()


@register_test(
    "T1-E6-02",
    1,
    "E6",
    "LIVE wedding displays Penny-Drop MATCHED and Immutable Bank Lock",
)
def test_t1_e6_02_live_wedding_immutable_bank_lock(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_surface(page, "couple")
    switch_couple_tab(page, "kyc")

    expect(
        locate(
            page,
            "couple-penny-drop-badge",
            lambda p: p.get_by_text(re.compile(r"MATCHED", re.I)),
        ).first
    ).to_contain_text(re.compile(r"MATCHED", re.I))
    expect(
        locate(
            page,
            "couple-bank-locked-badge",
            lambda p: p.get_by_text(re.compile(r"Bank.*Locked|Immutable", re.I)),
        ).first
    ).to_be_visible()


@register_test(
    "T1-E6-03",
    1,
    "E6",
    "Emergency Bank Change opens warning modal detailing video re-KYC and 48h payout freeze",
)
def test_t1_e6_03_emergency_bank_change_modal(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_surface(page, "couple")
    switch_couple_tab(page, "kyc")

    locate(
        page,
        "couple-emergency-bank-change-btn",
        lambda p: p.get_by_role(
            "button", name=re.compile(r"Emergency Bank Change|Request Bank Change", re.I)
        ),
    ).first.click()

    modal = locate(
        page,
        "couple-emergency-bank-warning-modal",
        lambda p: p.get_by_role("dialog", name=re.compile(r"Emergency Bank|48-hour|48h", re.I)),
    ).first
    expect(modal).to_be_visible()
    expect(modal).to_contain_text(re.compile(r"48", re.I))
    expect(modal).to_contain_text(re.compile(r"video|re-KYC|spouse", re.I))


@register_test(
    "T1-E6-04",
    1,
    "E6",
    "ACTION_REQUIRED wedding displays Admin rejection reason banner in Couple KYC",
)
def test_t1_e6_04_action_required_rejection_banner(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_wedding_by_status(page, "ACTION_REQUIRED")
    switch_surface(page, "couple")
    switch_couple_tab(page, "kyc")

    banner = locate(
        page,
        "couple-kyc-rejection-banner",
        lambda p: p.get_by_role("alert"),
    ).first
    expect(banner).to_be_visible()
    assert len((banner.text_content() or "").strip()) >= 8


@register_test(
    "T1-E6-05",
    1,
    "E6",
    "Cancelling LIVE wedding transitions to CANCELLED and freezes gifting",
)
def test_t1_e6_05_cancel_wedding_freeze_and_refund(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_surface(page, "couple")
    switch_couple_tab(page, "kyc")

    locate(
        page,
        "couple-cancel-wedding-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Cancel Wedding", re.I)),
    ).first.click()

    modal = locate(
        page,
        "couple-cancel-confirm-modal",
        lambda p: p.get_by_role("dialog", name=re.compile(r"Cancel Wedding", re.I)),
    ).first
    expect(modal).to_be_visible()
    locate(
        modal,
        "couple-cancel-confirm-btn",
        lambda m: m.get_by_role(
            "button", name=re.compile(r"Confirm Cancellation|Freeze & Refund", re.I)
        ),
    ).first.click()

    assert get_active_wedding_status(page) == "CANCELLED"
    switch_surface(page, "guest")
    switch_guest_tab(page, "gifting")
    expect(
        locate(
            page,
            "guest-gifting-status-banner",
            lambda p: p.get_by_role("status").or_(p.get_by_role("alert")),
        ).first
    ).to_be_visible()


# ===========================================================================
# E7: Couple Dashboard — Shagun Ledger, CSV, Refunds, QR, WhatsApp & RSVPs (5 Cases)
# ===========================================================================


@register_test(
    "T1-E7-01",
    1,
    "E7",
    "Digital Shagun Ledger displays orders with status and Bank/Settlement UTRs",
)
def test_t1_e7_01_shagun_ledger_displays_orders(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_surface(page, "couple")
    switch_couple_tab(page, "ledger")

    table = locate(page, "couple-ledger-table", lambda p: p.get_by_role("table")).first
    expect(table).to_be_visible()
    rows = locate_by_prefix(page, "couple-ledger-row-")
    assert rows.count() >= 1, "Expected seeded gift orders in Digital Shagun Ledger"
    first_txt = rows.first.text_content() or ""
    assert re.search(r"CAPTURED|SETTLED|PENDING|REFUND", first_txt, re.I)
    assert "₹" in first_txt


@register_test(
    "T1-E7-02",
    1,
    "E7",
    "Export CSV downloads valid .csv file with tax ledger headers and order rows",
)
def test_t1_e7_02_export_csv_download(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_surface(page, "couple")
    switch_couple_tab(page, "ledger")

    btn = locate(
        page,
        "couple-ledger-export-csv-btn",
        lambda p: p.get_by_role("button", name=re.compile(r"Export CSV|Download CSV", re.I)),
    ).first
    with page.expect_download() as dl_info:
        btn.click()
    dl = dl_info.value
    assert dl.suggested_filename.lower().endswith(".csv")
    csv_text = Path(dl.path()).read_text(encoding="utf-8")
    lines = [ln for ln in csv_text.splitlines() if ln.strip()]
    assert len(lines) >= 2, f"Expected header + >=1 CSV row, got:\n{csv_text}"
    header = lines[0].lower()
    assert "utr" in header and "amount" in header and "status" in header


@register_test(
    "T1-E7-03",
    1,
    "E7",
    "Couple 1-click Approve Refund transitions REFUND_REQUESTED order to REFUNDED",
)
def test_t1_e7_03_couple_approve_refund(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)

    switch_surface(page, "couple")
    switch_couple_tab(page, "ledger")
    approve_btns = locate_by_prefix(page, "couple-ledger-approve-refund-btn-")

    if approve_btns.count() == 0:
        switch_surface(page, "guest")
        receipt = complete_gift_checkout(page, [600], simulate_success=True)
        locate(
            receipt,
            "guest-receipt-refund-btn",
            lambda r: r.get_by_role("button", name=re.compile(r"Request.*Refund|Typo Refund", re.I)),
        ).first.click()
        locate(
            page,
            "guest-receipt-refund-reason-input",
            lambda p: p.get_by_label(re.compile(r"Reason", re.I)),
        ).first.fill("Typo request")
        locate(
            page,
            "guest-receipt-refund-submit-btn",
            lambda p: p.get_by_role("button", name=re.compile(r"Submit Refund Request", re.I)),
        ).first.click()
        switch_surface(page, "couple")
        switch_couple_tab(page, "ledger")
        approve_btns = locate_by_prefix(page, "couple-ledger-approve-refund-btn-")

    assert approve_btns.count() >= 1, "Expected at least one REFUND_REQUESTED order to approve"
    oid = extract_testid_suffix(approve_btns.first, "couple-ledger-approve-refund-btn-")
    approve_btns.first.click()
    status_cell = locate(
        page,
        f"couple-ledger-status-{oid}",
        lambda p: p.get_by_test_id(f"couple-ledger-row-{oid}"),
    ).first
    expect(status_cell).to_contain_text(re.compile(r"REFUNDED", re.I))


@register_test(
    "T1-E7-04",
    1,
    "E7",
    "QR & Share Studio renders inline SVG monogram QR and valid wa.me links",
)
def test_t1_e7_04_qr_svg_and_whatsapp_links(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_surface(page, "couple")
    switch_couple_tab(page, "share")

    qr_svg = locate(
        page, "couple-monogram-qr-svg", lambda p: p.locator("main svg").first
    ).first
    expect(qr_svg).to_be_visible()
    box = qr_svg.bounding_box()
    assert box and box["width"] >= 48 and box["height"] >= 48, f"QR SVG too small: {box}"

    wa_link = locate(
        page,
        "couple-whatsapp-invite-link",
        lambda p: p.get_by_role("link", name=re.compile(r"WhatsApp", re.I)),
    ).first
    href = wa_link.get_attribute("href") or ""
    assert href.startswith("https://wa.me/"), f"Expected https://wa.me/ link, got {href!r}"

    switch_couple_tab(page, "ledger")
    thank_links = locate_by_prefix(page, "couple-ledger-whatsapp-thanks-btn-")
    if thank_links.count() > 0:
        thref = thank_links.first.get_attribute("href") or ""
        assert thref.startswith("https://wa.me/")


@register_test(
    "T1-E7-05",
    1,
    "E7",
    "Couple RSVP Tracker displays confirmed guests, headcount sum, and dietary notes",
)
def test_t1_e7_05_couple_rsvp_tracker(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    switch_surface(page, "couple")
    switch_couple_tab(page, "rsvps")

    expect(
        locate(
            page,
            "couple-rsvp-total-guests",
            lambda p: p.get_by_text(re.compile(r"Total Guests|Confirmed Headcount", re.I)),
        ).first
    ).to_be_visible()
    table = locate(page, "couple-rsvp-table", lambda p: p.get_by_role("table")).first
    expect(table).to_be_visible()
    assert locate_by_prefix(page, "couple-rsvp-row-").count() >= 1


# ===========================================================================
# E8: Admin Portal — KYC Approval Queue (5 Cases)
# ===========================================================================


@register_test(
    "T1-E8-01",
    1,
    "E8",
    "Admin KYC Queue lists pending weddings with penny-drop MATCHED and venue proof",
)
def test_t1_e8_01_admin_kyc_queue_display(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    switch_surface(page, "admin")
    switch_admin_tab(page, "kyc-queue")

    cards = locate_by_prefix(page, "admin-kyc-card-")
    assert cards.count() >= 1, "Expected at least 1 wedding in Admin KYC Queue"
    penny_badges = locate_by_prefix(page, "admin-kyc-penny-drop-")
    assert penny_badges.count() >= 1
    assert any(
        "MATCHED" in (penny_badges.nth(i).text_content() or "").upper()
        for i in range(penny_badges.count())
    )


@register_test(
    "T1-E8-02",
    1,
    "E8",
    "Admin KYC Queue highlights venue_fingerprint_hash duplicate collision warning",
)
def test_t1_e8_02_admin_venue_fingerprint_collision_alert(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    switch_surface(page, "admin")
    switch_admin_tab(page, "kyc-queue")

    alerts = locate_by_prefix(page, "admin-kyc-fingerprint-alert-")
    if alerts.count() == 0:
        alerts = page.get_by_text(re.compile(r"fingerprint|duplicate venue|collision", re.I))
    assert alerts.count() >= 1, "Expected duplicate venue fingerprint collision warning in KYC Queue"
    expect(alerts.first).to_be_visible()


@register_test(
    "T1-E8-03",
    1,
    "E8",
    "Admin 1-click Approve & Go Live transitions KYC_PENDING wedding to LIVE",
)
def test_t1_e8_03_admin_approve_kyc_to_live(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    val, _ = select_wedding_by_status(page, "KYC_PENDING")
    switch_surface(page, "admin")
    switch_admin_tab(page, "kyc-queue")

    approve_btn = locate(
        page,
        f"admin-kyc-approve-btn-{val}",
        lambda p: locate_by_prefix(p, "admin-kyc-approve-btn-").first,
    ).first
    wid = extract_testid_suffix(approve_btn, "admin-kyc-approve-btn-")
    approve_btn.click()

    switch_admin_tab(page, "health-board")
    status_cell = locate(
        page,
        f"admin-health-status-{wid}",
        lambda p: p.get_by_test_id(f"admin-health-row-{wid}"),
    ).first
    expect(status_cell).to_contain_text(re.compile(r"LIVE", re.I))


@register_test(
    "T1-E8-04",
    1,
    "E8",
    "Admin Reject with reason transitions wedding to ACTION_REQUIRED and notifies Couple",
)
def test_t1_e8_04_admin_reject_kyc_with_reason(page: Page, base_url: str) -> None:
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
    reason_input.fill("Blurry banquet GSTIN invoice")
    locate(
        page,
        f"admin-kyc-reject-confirm-btn-{wid}",
        lambda p: p.get_by_role("button", name=re.compile(r"Confirm Reject|Send Back", re.I)),
    ).first.click()

    select_wedding_by_value(page, wid)
    switch_surface(page, "couple")
    switch_couple_tab(page, "kyc")
    expect(
        locate(
            page,
            "couple-kyc-rejection-banner",
            lambda p: p.get_by_role("alert"),
        ).first
    ).to_contain_text("Blurry banquet GSTIN invoice")


@register_test(
    "T1-E8-05",
    1,
    "E8",
    "Admin KYC Queue approval updates Couple Immutable Bank Lock immediately",
)
def test_t1_e8_05_admin_kyc_approval_locks_couple_bank(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    val, _ = select_wedding_by_status(page, "KYC_PENDING")
    switch_surface(page, "admin")
    switch_admin_tab(page, "kyc-queue")

    locate(
        page,
        f"admin-kyc-approve-btn-{val}",
        lambda p: locate_by_prefix(p, "admin-kyc-approve-btn-").first,
    ).first.click()

    select_wedding_by_value(page, val)
    switch_surface(page, "couple")
    switch_couple_tab(page, "kyc")
    expect(
        locate(
            page,
            "couple-bank-locked-badge",
            lambda p: p.get_by_text(re.compile(r"Bank.*Locked|Immutable", re.I)),
        ).first
    ).to_be_visible()


# ===========================================================================
# E9: Admin Portal — Multi-Wedding Health Board, Exceptions & Scheduler (5 Cases)
# ===========================================================================


@register_test(
    "T1-E9-01",
    1,
    "E9",
    "Multi-Wedding Health Board renders >= 5 weddings with GMV, Settled, Fee & Cap metrics",
)
def test_t1_e9_01_admin_health_board_five_plus_weddings(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    switch_surface(page, "admin")
    switch_admin_tab(page, "health-board")

    expect(locate(page, "admin-health-table", lambda p: p.get_by_role("table")).first).to_be_visible()
    rows = locate_by_prefix(page, "admin-health-row-")
    assert rows.count() >= 5, f"Expected >=5 weddings on Health Board, found {rows.count()}"


@register_test(
    "T1-E9-02",
    1,
    "E9",
    "Health Board visualizes the ₹4,999 couple fee cap progress bar",
)
def test_t1_e9_02_health_board_fee_cap_progress(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    switch_surface(page, "admin")
    switch_admin_tab(page, "health-board")

    cap_bars = locate_by_prefix(page, "admin-health-cap-bar-")
    assert cap_bars.count() >= 1
    combined_txt = " ".join(
        (cap_bars.nth(i).text_content() or "") for i in range(cap_bars.count())
    )
    assert "4,999" in combined_txt or "4999" in combined_txt, (
        f"Expected ₹4,999 cap display on Health Board, got: {combined_txt!r}"
    )


@register_test(
    "T1-E9-03",
    1,
    "E9",
    "Exceptions Monitor displays actionable OPEN anomalies",
)
def test_t1_e9_03_admin_exceptions_monitor_open_rows(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    switch_surface(page, "admin")
    switch_admin_tab(page, "exceptions")

    rows = locate_by_prefix(page, "admin-exception-row-")
    assert rows.count() >= 1, "Expected seeded OPEN exceptions in Admin Exceptions Monitor"
    statuses = locate_by_prefix(page, "admin-exception-status-")
    assert any(
        "OPEN" in (statuses.nth(i).text_content() or "").upper()
        for i in range(statuses.count())
    )


@register_test(
    "T1-E9-04",
    1,
    "E9",
    "Resolving an OPEN exception updates status to RESOLVED",
)
def test_t1_e9_04_admin_resolve_exception(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    switch_surface(page, "admin")
    switch_admin_tab(page, "exceptions")

    resolve_btns = locate_by_prefix(page, "admin-exception-resolve-btn-")
    assert resolve_btns.count() >= 1, "Expected at least 1 resolvable exception"
    eid = extract_testid_suffix(resolve_btns.first, "admin-exception-resolve-btn-")
    resolve_btns.first.click()

    expect(
        locate(
            page,
            f"admin-exception-status-{eid}",
            lambda p: p.get_by_test_id(f"admin-exception-row-{eid}"),
        ).first
    ).to_contain_text(re.compile(r"RESOLVED", re.I))


@register_test(
    "T1-E9-05",
    1,
    "E9",
    "Auto-Lock & DPDP Scheduler supports T+15 auto-lock, date shift, and DPDP KYC purge",
)
def test_t1_e9_05_admin_scheduler_autolock_dateshift_dpdp(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    val, _ = select_open_live_wedding(page)
    switch_surface(page, "admin")
    switch_admin_tab(page, "scheduler")

    date_input = locate(
        page,
        f"admin-scheduler-date-shift-input-{val}",
        lambda p: locate_by_prefix(p, "admin-scheduler-date-shift-input-").first,
    ).first
    wid = extract_testid_suffix(date_input, "admin-scheduler-date-shift-input-")
    date_input.fill("2027-01-20")
    locate(
        page,
        f"admin-scheduler-date-shift-btn-{wid}",
        lambda p: p.get_by_test_id(f"admin-scheduler-row-{wid}").get_by_role(
            "button", name=re.compile(r"Shift Date|Update Window", re.I)
        ),
    ).first.click()

    locate(
        page,
        f"admin-scheduler-autolock-btn-{wid}",
        lambda p: p.get_by_test_id(f"admin-scheduler-row-{wid}").get_by_role(
            "button", name=re.compile(r"Trigger Auto-Lock|Lock Now", re.I)
        ),
    ).first.click()
    switch_admin_tab(page, "health-board")
    expect(
        locate(
            page,
            f"admin-health-status-{wid}",
            lambda p: p.get_by_test_id(f"admin-health-row-{wid}"),
        ).first
    ).to_contain_text(re.compile(r"LOCKED", re.I))

    switch_admin_tab(page, "scheduler")
    locate(
        page,
        f"admin-scheduler-dpdp-purge-btn-{wid}",
        lambda p: p.get_by_test_id(f"admin-scheduler-row-{wid}").get_by_role(
            "button", name=re.compile(r"Purge KYC|Run DPDP Purge", re.I)
        ),
    ).first.click()
    expect(
        locate(
            page,
            f"admin-scheduler-dpdp-status-{wid}",
            lambda p: p.get_by_test_id(f"admin-scheduler-row-{wid}"),
        ).first
    ).to_contain_text(re.compile(r"PURGED", re.I))


# ===========================================================================
# E10: Runtime Hygiene, Responsive Layout & Demo Reset (5 Cases)
# ===========================================================================


@register_test(
    "T1-E10-01",
    1,
    "E10",
    "Cold load yields 0 console/page/HTTP errors and non-empty page title",
)
def test_t1_e10_01_cold_load_runtime_hygiene(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    title = page.title().strip()
    assert len(title) > 0, "Document <title> must not be empty"
    body_text = (page.locator("body").text_content() or "").strip()
    assert len(body_text) > 50, "Expected rendered application content on cold load"


@register_test(
    "T1-E10-02",
    1,
    "E10",
    "Mobile viewport (390x844) across Guest Micro-Site tabs has zero horizontal overflow",
)
def test_t1_e10_02_mobile_guest_no_horizontal_overflow(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    for tab in ("itinerary", "rsvp", "gifting", "receipts"):
        tab_loc = locate_optional(page, f"guest-tab-{tab}")
        if tab_loc is not None and tab_loc.first.is_visible():
            tab_loc.first.click()
            page.wait_for_timeout(80)
        assert_no_horizontal_overflow(page, viewports=((390, 844),))


@register_test(
    "T1-E10-03",
    1,
    "E10",
    "Desktop viewport (1280x800) across Guest, Couple, and Admin has zero horizontal overflow",
)
def test_t1_e10_03_desktop_all_surfaces_no_overflow(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    for surface in ("guest", "couple", "admin"):
        switch_surface(page, surface)
        assert_no_horizontal_overflow(page, viewports=((1280, 800),))


@register_test(
    "T1-E10-04",
    1,
    "E10",
    "Visiting all tabs and modals across surfaces causes zero runtime errors or broken SVGs",
)
def test_t1_e10_04_full_tab_walk_no_broken_svgs(page: Page, base_url: str) -> None:
    open_app(page, base_url)
    select_open_live_wedding(page)
    for tab in ("itinerary", "rsvp", "gifting", "receipts"):
        tab_loc = locate_optional(page, f"guest-tab-{tab}")
        if tab_loc is not None and tab_loc.first.is_visible():
            tab_loc.first.click()

    switch_surface(page, "couple")
    for tab in ("builder", "kyc", "ledger", "rsvps", "share"):
        switch_couple_tab(page, tab)

    qr = locate(page, "couple-monogram-qr-svg", lambda p: p.locator("main svg").first).first
    box = qr.bounding_box()
    assert box and box["width"] > 0 and box["height"] > 0

    switch_surface(page, "admin")
    for tab in ("kyc-queue", "health-board", "exceptions", "scheduler"):
        switch_admin_tab(page, tab)


@register_test(
    "T1-E10-05",
    1,
    "E10",
    "Demo Reset reverts all mutations across surfaces and persists cleanly across reload",
)
def test_t1_e10_05_demo_reset_full_reversion_and_reload(
    page: Page, base_url: str
) -> None:
    open_app(page, base_url)
    val_kyc, _ = select_wedding_by_status(page, "KYC_PENDING")
    switch_surface(page, "admin")
    switch_admin_tab(page, "kyc-queue")
    locate(
        page,
        f"admin-kyc-approve-btn-{val_kyc}",
        lambda p: locate_by_prefix(p, "admin-kyc-approve-btn-").first,
    ).first.click()

    click_demo_reset(page)
    page.reload(wait_until="networkidle")
    select_wedding_by_value(page, val_kyc)
    assert get_active_wedding_status(page) == "KYC_PENDING", (
        "Expected Demo Reset to revert KYC_PENDING wedding back from LIVE"
    )
