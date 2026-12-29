import json
import os
import re
import sys
import urllib.request
from playwright.sync_api import sync_playwright

SOURCE_URL = "https://krassemble.org/kangwon-gangneung"
TARGET_URL = os.environ.get("TARGET_URL", "https://student-assembly-quorum.pages.dev").rstrip("/")
ADMIN_PIN = os.environ.get("QUORUM_ADMIN_PIN", "")
UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0.0.0 Safari/537.36"
)


def parse_onsite(text: str) -> tuple[int | None, str]:
    # Matches "참석\n91명\n10:33 기준" or similar nearby layouts
    m = re.search(r"참석\s*[\n\r]+\s*([\d,]+)\s*명(?:\s*[\n\r]+\s*([^\n\r]*기준))?", text)
    if m:
        return int(m.group(1).replace(",", "")), (m.group(2) or "").strip()
    m2 = re.search(r"([\d,]+)\s*명\s*[\n\r]+\s*(\d{1,2}:\d{2}\s*기준)", text)
    if m2:
        return int(m2.group(1).replace(",", "")), m2.group(2).strip()
    return None, ""


def get_current_onsite() -> int | None:
    req = urllib.request.Request(f"{TARGET_URL}/api/state", headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=20) as r:
        return int(json.loads(r.read().decode())["onsite"])


def update_onsite(value: int, ref_time: str = "") -> dict:
    body = {"pin": ADMIN_PIN, "value": value}
    if ref_time:
        body["refTime"] = ref_time
    payload = json.dumps(body).encode()
    req = urllib.request.Request(
        f"{TARGET_URL}/api/admin/onsite",
        data=payload,
        method="POST",
        headers={"User-Agent": UA, "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read().decode())


def main() -> int:
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(
            user_agent=UA,
            locale="ko-KR",
            timezone_id="Asia/Seoul",
            viewport={"width": 1280, "height": 800},
        )
        page = context.new_page()
        resp = page.goto(SOURCE_URL, wait_until="domcontentloaded", timeout=30000)
        print("HTTP status:", resp.status if resp else None)
        page.wait_for_timeout(4000)
        title = page.title()
        body_text = page.inner_text("body")
        browser.close()

    print("Page title:", title)
    if "Just a moment" in title or "Attention Required" in title or "Cloudflare" in body_text[:400]:
        print("BLOCKED: Cloudflare challenge detected")
        return 2

    count, ref_time = parse_onsite(body_text)
    print(f"Parsed count={count}, ref_time={ref_time!r}")
    if count is None:
        print("PARSE_FAILED. Sample text:")
        print(body_text[:1000])
        return 3

    current = get_current_onsite()
    print(f"Current DB onsite={current}")
    if current == count:
        print("NO_CHANGE")
        return 0

    if not ADMIN_PIN:
        print("DRY_RUN: QUORUM_ADMIN_PIN not set; skipping POST")
        return 0

    res = update_onsite(count, ref_time)
    print("UPDATED:", res)
    return 0


if __name__ == "__main__":
    sys.exit(main())
