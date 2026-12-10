"""Optional local Chromium test (Python Playwright, Chromium installed). Synthetic data only."""
import os
import uuid
from playwright.sync_api import sync_playwright, expect

base = os.getenv("ETAX_TEST_URL", "http://127.0.0.1:3000")
assert base.startswith(("http://127.0.0.1:", "http://localhost:"))
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    page = browser.new_page(viewport={"width": 390, "height": 844})
    page.goto(base)
    expect(page.get_by_text("Sign in to your account")).to_be_visible()
    page.get_by_text("New Taxpayer? Register Account").click()
    page.locator("input[name=fullName]").fill("Synthetic Browser User")
    page.locator("input[name=email]").fill(f"{uuid.uuid4()}@example.test")
    page.locator("input[name=phone]").fill("082" + str(uuid.uuid4().int % 10_000_000).zfill(7))
    page.locator("input[name=password]").fill("Synthetic browser password")
    page.locator("input[name=popiaConsent]").check()
    page.get_by_role("button", name="Continue securely").click()
    expect(page.get_by_text("Verify your cellphone")).to_be_visible()
    page.get_by_role("button", name="Verify and sign in").click()
    expect(page.get_by_text("Welcome back — choose your tax return")).to_be_visible()
    page.get_by_role("button", name="Open assessment and continue").click()
    expect(page.get_by_role("heading", name="My Tax Profile")).to_be_visible()
    expect(page.get_by_text("Profile loaded")).to_be_visible()
    page.get_by_label("How did you earn income?").select_option("employed")
    page.get_by_label("Tax residency during this year").select_option("resident")
    page.get_by_label("Rental income").check()
    expect(page.get_by_text("Profile saved")).to_be_visible()
    expect(page.get_by_text("Rental agreements, income and expense records")).to_be_visible()
    expect(page.get_by_text("A specialist review is needed", exact=False)).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "Mobile horizontal overflow"
    page.reload()
    expect(page.get_by_text("Welcome back — choose your tax return")).to_be_visible()
    page.get_by_role("button", name="Open assessment and continue").click()
    expect(page.get_by_text("Profile loaded")).to_be_visible()
    expect(page.get_by_label("Rental income")).to_be_checked()
    page.set_viewport_size({"width": 1280, "height": 800})
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "Desktop horizontal overflow"
    browser.close()
print("PASS: Chromium registration, OTP, profile autosave, persistence and mobile/desktop overflow.")
