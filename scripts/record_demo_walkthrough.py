import os
import shutil
import sys
import time
from playwright.sync_api import sync_playwright

DEMO_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "demo")
TEMP_VIDEO_DIR = os.path.join(DEMO_DIR, "video_temp")
FINAL_VIDEO_PATH = os.path.join(DEMO_DIR, "recording.webm")
FAILURE_IMG_PATH = os.path.join(DEMO_DIR, "failure.png")

def record():
    os.makedirs(DEMO_DIR, exist_ok=True)
    if os.path.exists(TEMP_VIDEO_DIR):
        shutil.rmtree(TEMP_VIDEO_DIR)
    os.makedirs(TEMP_VIDEO_DIR, exist_ok=True)

    step_description = "Initialization"
    print("Starting Playwright recording...")

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(
            viewport={"width": 1920, "height": 1080},
            record_video_dir=TEMP_VIDEO_DIR,
            record_video_size={"width": 1920, "height": 1080}
        )

        page = context.new_page()

        try:
            # ─────────────────────────────────────────────────────────────
            # STEP 1: Navigate to dashboard & verify zero-state (3 NOT AUDITED cards)
            # ─────────────────────────────────────────────────────────────
            step_description = "Step 1: Dashboard zero-state verification"
            print(f"Executing {step_description}...")
            page.goto("http://localhost:5173", wait_until="networkidle")
            page.wait_for_selector("text=datahub_ml_drift_sentinel", timeout=10000)

            # Confirm 3 model cards exist and all show 'NOT AUDITED'
            not_audited_badges = page.locator("text=NOT AUDITED").all()
            cards = page.locator("text=churn_model").all()
            
            print(f"Found {len(not_audited_badges)} 'NOT AUDITED' badges.")
            if len(not_audited_badges) < 3:
                raise RuntimeError(f"Expected 3 'NOT AUDITED' badges, found {len(not_audited_badges)}. Stale state!")

            page.wait_for_timeout(2000)  # 2s hold

            # ─────────────────────────────────────────────────────────────
            # STEP 2: Click 'Run Audit' on churn_model & wait for audit completion
            # ─────────────────────────────────────────────────────────────
            step_description = "Step 2: Click 'Run Audit' on churn_model"
            print(f"Executing {step_description}...")
            
            # Click the card for churn_model to open its detail page
            churn_card = page.locator("text=churn_model").first
            churn_card.click()

            page.wait_for_selector("h1:has-text('churn_model')", timeout=10000)
            
            # Click 'Run audit' button on model detail page
            run_audit_btn = page.locator("button:has-text('Run audit')")
            run_audit_btn.click()

            # Wait for audit sweep to finish (Root cause callout appears & audit button is enabled)
            print("Waiting for audit sweep to complete...")
            page.wait_for_selector("text=ROOT CAUSE", timeout=15000)
            page.wait_for_selector("button:has-text('Run audit')", timeout=5000)
            page.wait_for_timeout(2000)  # 2s hold

            # ─────────────────────────────────────────────────────────────
            # STEP 3: Hold on results view (lineage, root cause, log)
            # ─────────────────────────────────────────────────────────────
            step_description = "Step 3: Hold on results view"
            print(f"Executing {step_description}...")
            page.wait_for_timeout(2000)  # 2s hold

            # ─────────────────────────────────────────────────────────────
            # STEP 4: Scroll down to Statistical Evidence Breakdown table
            # ─────────────────────────────────────────────────────────────
            step_description = "Step 4: Scroll down to Statistical Evidence Breakdown"
            print(f"Executing {step_description}...")
            table_header = page.locator("h2:has-text('statistical evidence breakdown')")
            table_header.scroll_into_view_if_needed()
            page.wait_for_timeout(2500)  # 2.5s hold

            # ─────────────────────────────────────────────────────────────
            # STEP 5: Scroll up & Click 'Write to DataHub'
            # ─────────────────────────────────────────────────────────────
            step_description = "Step 5: Scroll up & Click 'Write to DataHub'"
            print(f"Executing {step_description}...")
            page.evaluate("window.scrollTo(0, 0)")
            page.wait_for_timeout(500)

            write_btn = page.locator("button:has-text('Write to DataHub')")
            write_btn.click()

            # Wait for review payload view to open
            page.wait_for_selector("text=Review DataHub Governance Evidence Payload", timeout=5000)
            page.wait_for_timeout(2000)  # 2s hold

            # ─────────────────────────────────────────────────────────────
            # STEP 6: Click 'Confirm & Write to DataHub' inside review panel
            # ─────────────────────────────────────────────────────────────
            step_description = "Step 6: Click 'Confirm & Write to DataHub'"
            print(f"Executing {step_description}...")
            
            confirm_btn = page.locator("button:has-text('Confirm & Write to DataHub')")
            confirm_btn.scroll_into_view_if_needed()
            confirm_btn.click()

            # Wait for success written state
            page.wait_for_selector("text=written to datahub", timeout=10000)
            page.wait_for_timeout(2500)  # 2.5s hold

            # ─────────────────────────────────────────────────────────────
            # STEP 7: Click 'Incident report' & wait for slide-in panel
            # ─────────────────────────────────────────────────────────────
            step_description = "Step 7: Click 'Incident report'"
            print(f"Executing {step_description}...")
            
            page.evaluate("window.scrollTo(0, 0)")
            page.wait_for_timeout(500)
            
            incident_btn = page.locator("button:has-text('Incident report')")
            incident_btn.click()

            # Wait for slide-in panel content
            page.wait_for_selector("text=GOVERNANCE INCIDENT AUDIT TRAIL", timeout=5000)
            page.wait_for_timeout(2500)  # 2.5s hold

            # Close sheet
            close_btn = page.locator("button:has-text('Close')").first
            if close_btn.is_visible():
                close_btn.click()
                page.wait_for_timeout(1000)

            # ─────────────────────────────────────────────────────────────
            # STEP 8: Navigate to DataHub UI localhost:9002 asset page
            # ─────────────────────────────────────────────────────────────
            step_description = "Step 8: Navigate to DataHub UI localhost:9002"
            print(f"Executing {step_description}...")

            page.goto("http://localhost:9002", wait_until="domcontentloaded")
            page.wait_for_timeout(2000)

            # Check if login is required
            if "login" in page.url.lower() or page.locator("input[id='username']").is_visible():
                print("Logging in to DataHub UI...")
                page.fill("input[id='username']", "datahub")
                page.fill("input[id='password']", "datahub")
                page.click("button:has-text('Login')")
                page.wait_for_timeout(3000)

            # Dismiss DataHub onboarding tour modal if present
            print("Dismissing onboarding modal...")
            page.keyboard.press("Escape")
            page.evaluate("() => { const t = document.getElementById('___reactour'); if (t) t.remove(); }")
            page.wait_for_timeout(1000)

            # Navigate directly to churn_model asset page
            asset_url = "http://localhost:9002/mlModels/urn:li:mlModel:(urn:li:dataPlatform:custom,churn_model,PROD)"
            print(f"Navigating to {asset_url}...")
            page.goto(asset_url, wait_until="domcontentloaded")
            page.wait_for_timeout(3000)

            # Ensure onboarding modal is dismissed on asset page
            page.keyboard.press("Escape")
            page.evaluate("() => { const t = document.getElementById('___reactour'); if (t) t.remove(); }")
            page.wait_for_timeout(500)

            # Click Properties tab & hold 2 seconds
            print("Clicking Properties tab...")
            props_tab = page.locator(".ant-tabs-tab:has-text('Properties')").first
            if props_tab.is_visible():
                props_tab.click()
                page.wait_for_timeout(2000)

            # Click Incidents tab & hold 3 seconds as final shot
            print("Clicking Incidents tab...")
            incidents_tab = page.locator(".ant-tabs-tab:has-text('Incidents')").first
            if incidents_tab.is_visible():
                incidents_tab.click()
                page.wait_for_timeout(3000)

            print("RECORDING SUCCESSFUL!")

        except Exception as err:
            print(f"ERROR at {step_description}: {err}")
            try:
                page.screenshot(path=FAILURE_IMG_PATH)
            except Exception:
                pass
            print(f"Saved failure screenshot to {FAILURE_IMG_PATH}")
            context.close()
            browser.close()
            sys.exit(1)

        # Close context to save video
        video_path = page.video.path()
        context.close()
        browser.close()

        if video_path and os.path.exists(video_path):
            shutil.move(video_path, FINAL_VIDEO_PATH)
            print(f"Saved final video to {FINAL_VIDEO_PATH}")
        else:
            print("Video path not found!")

if __name__ == "__main__":
    record()
