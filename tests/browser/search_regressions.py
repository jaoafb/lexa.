"""Regression tests for PR #77 review fixes: reference precision, consistency, offline partials and safe Enter."""
from pathlib import Path
import functools, http.server, threading
from playwright.sync_api import sync_playwright, expect
from support import chromium_executable

root = Path(__file__).resolve().parents[2]


class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(H, directory=str(root / 'dist')))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f'http://127.0.0.1:{server.server_port}/'

try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=chromium_executable(), args=['--no-sandbox', '--disable-dev-shm-usage'])

        # 1. Reference precision & library -> reader consistency
        context = browser.new_context(viewport={'width': 1280, 'height': 900}, service_workers='block')
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(base)
        search = page.locator('#library-search')

        search.fill('Súmula 13')
        expect(page.locator('#quick-reference a')).to_have_count(4)

        search.fill('Súmula Vinculante 13')
        expect(page.locator('#quick-reference a')).to_have_count(1)
        expect(page.locator('#quick-reference a')).to_have_attribute('href', '#/sv/13')

        search.fill('Súmula Vinculante 13 STJ')
        expect(page.locator('#quick-reference')).to_be_hidden()

        search.fill('Súmula 13 SBDI-1')
        expect(page.locator('#quick-reference')).to_be_hidden()

        search.fill('OJ 13 SBDI-1')
        expect(page.locator('#quick-reference a')).to_have_count(1)
        expect(page.locator('#quick-reference a')).to_have_attribute('href', '#/oj-sdi1/13')

        # Library -> reader consistency with all-words fallback & desktop highlight
        search.fill('moral dano')
        expect(page.locator('#library-results')).to_contain_text('não é frase exata')
        expect(page.locator('#search-group-civil')).to_be_visible()
        civil_first = page.locator('#search-group-civil').locator('..').locator('..').locator('.text-result').first
        href = civil_first.get_attribute('href')
        target_id = href.split('/')[2].split('?')[0]
        civil_first.click()
        expect(page.locator(f'#art-{target_id}')).to_be_visible()
        marks = [m.lower() for m in page.locator(f'#art-{target_id} mark').all_inner_texts()]
        assert 'dano' in marks and 'moral' in marks, marks
        assert not errors, errors
        context.close()

        # 2. Immediate collection cards preserved when index downloads fail offline
        context = browser.new_context(viewport={'width': 1280, 'height': 900}, service_workers='block')
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.route('**/data/search-*.json', lambda route: route.abort())
        page.goto(base)
        search = page.locator('#library-search')
        search.fill('maria da penha')
        card = page.locator('#cards .home-entry[href="#/maria-penha"]')
        expect(card).to_be_visible()
        expect(page.locator('#retry-search')).to_be_visible()
        search.press('Enter')
        expect(card).to_be_focused()
        expect(card).to_be_visible()

        search.fill('lei 11.340')
        expect(card).to_be_visible()
        expect(page.locator('#retry-search')).to_be_visible()
        assert not errors, errors
        context.close()

        # 3. Incomplete reference search does not auto-navigate on Enter
        context = browser.new_context(viewport={'width': 1280, 'height': 900}, service_workers='block')
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.route('**/data/search-stf.*.json', lambda route: route.abort())
        page.route('**/data/search-stj.*.json', lambda route: route.abort())
        page.route('**/data/search-sv.*.json', lambda route: route.abort())
        page.goto(base)
        search = page.locator('#library-search')
        search.fill('sumula 331')
        search.press('Enter')
        expect(page.locator('#library-results')).to_contain_text('Resultado parcial')
        expect(page.locator('#retry-search')).to_be_visible()
        expect(page.locator('#quick-reference a[href="#/tst/331"]')).to_be_visible()
        assert '#/tst/331' not in page.url, page.url
        assert not errors, errors
        context.close()

        browser.close()
        print('Regressões de busca validadas: precisão de referências, consistência leitor, coleções offline imediatas e Enter seguro em busca parcial.')
finally:
    server.shutdown()
    server.server_close()
