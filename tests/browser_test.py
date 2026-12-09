from playwright.sync_api import sync_playwright
import json, os
from pathlib import Path
out=Path(__file__).resolve().parent
base_url=os.environ.get('DASHBOARD_TEST_URL','http://127.0.0.1:8090')
errors=[]; checks=[]
with sync_playwright() as p:
 browser=p.chromium.launch(headless=True,args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':1440,'height':1100},device_scale_factor=1)
 page.on('pageerror',lambda e:errors.append(str(e)))
 # These UI tests deliberately block Firebase network calls. No live credentials/login.
 page.route('**/*.googleapis.com/**',lambda route:route.abort())
 page.route('**/*.firebaseio.com/**',lambda route:route.abort())
 page.route('**/*.firebasedatabase.app/**',lambda route:route.abort())
 page.goto(base_url,wait_until='domcontentloaded')
 page.locator('#loginForm').wait_for(state='visible')
 checks.append('Login page renders without CDN dependencies')
 page.screenshot(path=str(out/'login-desktop.png'),full_page=True)
 page.locator('#demoButton').click()
 page.locator('#workspace').wait_for(state='visible')
 assert page.locator('#statPending').inner_text()=='2'
 checks.append('Read-only demo loads sample metrics')
 page.screenshot(path=str(out/'overview-desktop.png'),full_page=True)
 for name in ['connection','queue','recipients','setup','overview']:
  page.locator(f'[data-tab="{name}"]').click()
  assert page.locator(f'#view-{name}').is_visible()
 checks.append('All 5 navigation tabs work')
 page.locator('[data-tab="queue"]').click()
 page.locator('#queueFilter').select_option('pending')
 assert page.locator('#queueTable tbody tr').count()==2
 checks.append('Queue status filtering works')
 page.locator('[data-tab="overview"]').click()
 page.locator('#pauseButton').click()
 assert 'Read-only demo' in page.locator('#toast').inner_text()
 checks.append('Demo mutation is blocked explicitly')
 page.locator('[data-tab="recipients"]').click()
 page.locator('#contactName').fill('Test recipient')
 page.locator('#contactPhone').fill('+919876543210')
 page.locator('#contactConsent').check()
 page.locator('#recipientForm button[type="submit"]').click()
 assert 'Read-only demo' in page.locator('#toast').inner_text()
 checks.append('Demo recipient writes are blocked')
 page.set_viewport_size({'width':390,'height':844})
 page.locator('#mobileMenu').click()
 page.locator('[data-tab="overview"]').click()
 assert page.locator('#view-overview').is_visible()
 assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
 page.screenshot(path=str(out/'overview-mobile.png'),full_page=True)
 checks.append('Mobile navigation and viewport overflow check pass')
 page.locator('#leaveDemo').click()
 page.locator('#loginForm').wait_for(state='visible')
 checks.append('Demo exit returns to login')
 browser.close()
assert not errors, errors
result={'checks':checks,'browser_errors':errors,'live_firebase_or_whatsapp_tested':False}
(out/'browser-results.json').write_text(json.dumps(result,indent=2))
print(json.dumps(result,indent=2))
