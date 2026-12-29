"""Exercise the built dashboard with mock responses and no network access.

Build dashboard/ first. Run with uv run --with playwright tests/dashboard_logs_e2e.py
using local Chrome or a Playwright-managed Chromium installation.
"""
import json
import shutil
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

DIST = Path(__file__).resolve().parents[1] / "dist"
ORIGIN = "https://console.test"
DEVICE = {
    "id": 1, "name": "Edge-1", "isOnline": True, "is_online": True,
    "created_at": "2026-12-01T00:00:00", "version": "0.1.41",
    "totalBytesSent": 0, "totalBytesReceived": 0,
}
LOGS = [
    {"timestamp": "2026-12-29T09:27:34.650581434+00:00", "level": "INFO",
     "message": f"connected 192.0.2.1:{port}"}
    for port in range(100)
] + [
    {"timestamp": "unknown-time", "level": "WARN", "message": "long " + "x" * 500},
    {"timestamp": "2026-12-29T17:29:10+08:00", "level": "ERROR", "message": "timeout\nretry"},
]


def check(browser, width, admin):
    page = browser.new_page(
        viewport={"width": width, "height": 740}, timezone_id="Asia/Shanghai",
        permissions=["clipboard-read", "clipboard-write"],
    )
    user = {"username": "test", "id": 1, "is_admin": admin}
    page.add_init_script(f"localStorage.token='fixture'; localStorage.user='{json.dumps(user)}'")
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    offline = dict(DEVICE, id=2, name="Edge-2", isOnline=False, is_online=False)
    fixtures = {
        "/api/auth/me": user, "/api/nodes": [DEVICE, offline], "/api/clients": [DEVICE, offline],
        "/api/system/latest-version": {"latestVersion": "0.1.41"},
        "/api/users/1/quota-info": {"total_quota_gb": None},
        "/api/nodes/1/logs": {"logs": LOGS[-100:]}, "/api/clients/1/logs": LOGS,
    }

    def respond(route):
        url = urlsplit(route.request.url)
        path = url.path
        if url.hostname != "console.test" or route.request.method != "GET":
            errors.append("Unexpected request " + path)
            route.abort()
        elif path in fixtures:
            value = fixtures[path]
            if path == "/api/nodes/1/logs":
                assert admin and url.query == "lines=100"
            if value is None:
                route.fulfill(json={"success": False, "message": "获取日志失败"})
            else:
                route.fulfill(json={"success": True, "data": value})
        elif path in ("/nodes", "/clients"):
            route.fulfill(path=DIST / "index.html")
        elif path.startswith("/assets/") or path == "/favicon.svg":
            route.fulfill(path=DIST / path.lstrip("/"))
        else:
            errors.append("Unexpected path " + path)
            route.abort()

    page.route("**/*", respond)
    for resource in ("nodes", "clients"):
        page.goto(ORIGIN + "/" + resource)
        expect(page.locator("tbody tr")).to_have_count(2)
        buttons = page.get_by_role("button", name="查看日志")
        if not admin:
            expect(page.get_by_text("批量更新")).to_have_count(0)
            if resource == "nodes":
                expect(buttons).to_have_count(0)
                continue
        expect(buttons.nth(1)).to_be_disabled()
        buttons.first.click()
        dialog = page.get_by_role("dialog")
        viewport = dialog.get_by_role("region", name="日志内容")
        expect(viewport.locator(":scope > div")).to_have_count(100 if resource == "nodes" else len(LOGS))
        assert viewport.evaluate("e => e.scrollHeight - e.clientHeight - e.scrollTop < 1")
        assert viewport.evaluate("e => e.scrollWidth === e.clientWidth")
        assert dialog.evaluate("e => e.getBoundingClientRect().width <= innerWidth")
        expect(viewport).to_contain_text("2026-12-29 17:27:34.650")
        expect(viewport).to_contain_text("unknown-time")
        expect(viewport).to_contain_text("2026-12-29 17:29:10.000")
        # Regression: timestamps and INFO labels must remain readable if the brand color changes.
        assert viewport.evaluate("""el => {
          const background = getComputedStyle(el).backgroundColor;
          el.style.setProperty('--primary', '0 100% 50%');
          // Tailwind v4 emits oklch and color-mix values, use the browser to composite in sRGB.
          const ctx = document.createElement('canvas').getContext('2d', {willReadFrequently: true});
          const rgb = (...layers) => {
            ctx.clearRect(0, 0, 1, 1);
            for (const color of layers) {
              ctx.fillStyle = color;
              ctx.fillRect(0, 0, 1, 1);
            }
            return Array.from(ctx.getImageData(0, 0, 1, 1).data);
          };
          const luminance = color => color.slice(0, 3).reduce((sum, c, i) => {
            const v = c / 255;
            return sum + [0.2126, 0.7152, 0.0722][i] *
              (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
          }, 0);
          return background === getComputedStyle(el).backgroundColor &&
            Array.from(el.firstElementChild.children).every(span => {
              const style = getComputedStyle(span);
              const bg = rgb(background, style.backgroundColor);
              const lum = [luminance(bg), luminance(rgb(style.color))];
              return (Math.max(...lum) + 0.05) / (Math.min(...lum) + 0.05) >= 4.5;
            });
        }""")
        dialog.get_by_label("日志级别").select_option("ERROR")
        search = dialog.get_by_role("searchbox")
        search.fill("no-match")
        expect(viewport).to_contain_text("没有符合筛选条件")
        search.fill("TIMEOUT")
        dialog.get_by_text("复制结果").click()
        page.wait_for_function("async () => (await navigator.clipboard.readText()).includes('timeout')")
        assert page.evaluate("navigator.clipboard.readText()") == "2026-12-29T17:29:10+08:00 ERROR timeout\nretry"

        endpoint = f"/api/{resource}/1/logs"
        fixtures[endpoint] = None
        dialog.get_by_role("button", name="刷新日志").click()
        expect(dialog.get_by_role("alert")).to_contain_text("刷新失败")
        expect(viewport).to_contain_text("timeout")
        fixtures[endpoint] = {"logs": []} if resource == "nodes" else []
        dialog.get_by_text("重试").click()
        expect(viewport).to_contain_text("暂无日志")
        page.keyboard.press("Escape")
        expect(dialog).to_have_count(0)
        expect(buttons.first).to_be_focused()
    page.close()
    assert not errors, errors


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=shutil.which("google-chrome"))
        for size, is_admin in [(1440, True), (375, True), (320, False)]:
            check(browser, size, is_admin)
            print(f"OK width={size} admin={is_admin}")
        browser.close()
