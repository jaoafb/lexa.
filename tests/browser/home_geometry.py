"""Validate compact library directions, focus and responsive geometry."""
from pathlib import Path
import functools, http.server, threading
from playwright.sync_api import sync_playwright, expect
from support import artifact_path, chromium_executable

root = Path(__file__).resolve().parents[2]

class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args): pass

server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Handler, directory=str(root/'dist')))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f'http://127.0.0.1:{server.server_port}/'
try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=chromium_executable(), args=['--no-sandbox', '--no-proxy-server'])
        for width in (320, 390, 768, 1199, 1200, 1440, 1920):
            for dark in (False, True):
                context = browser.new_context(viewport={'width':width,'height':1000}, service_workers='block', reduced_motion='reduce')
                page = context.new_page();page.goto(base)
                expect(page.locator('.home-entry')).to_have_count(8)
                if dark: page.locator('#theme').click()
                page.evaluate('document.fonts.ready')
                engraving=page.locator('.home-engraving')
                if width<=720:expect(engraving).to_be_hidden()
                else:
                    expect(engraving).to_be_visible()
                    assert page.locator('.home-search').bounding_box()['x']+page.locator('.home-search').bounding_box()['width']<engraving.bounding_box()['x']
                page.keyboard.press('/')
                expect(page.locator('#library-search')).to_be_focused()
                page.locator('#library-search').blur();page.mouse.move(width-1,0)
                if width in (320,390,1440):
                    page.screenshot(path=artifact_path(f'editorial-{width}-{"dark" if dark else "light"}.png'))
                page.locator('[data-path="sumulas"]').press('Enter')
                select=page.locator('#home-area')
                expect(select).to_be_focused()
                expect(page.locator('.home-entry')).to_have_count(8)
                select.select_option('Direito Administrativo')
                expect(page.get_by_role('link',name='LAI Lei de Acesso à Informação')).to_be_visible()
                page.locator('[data-direction="index"]').press('Enter')
                expect(page.locator('[data-direction="index"]')).to_have_attribute('aria-pressed','true')
                initial=page.locator('[data-letter="O"]')
                initial.press('Enter')
                expect(initial).to_be_focused()
                expect(page.locator('.home-entry')).to_have_count(4)
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
                for box in page.locator('.home-alphabet button,.home-mode-control button,.home-entry').evaluate_all('(els)=>els.map(el=>el.getBoundingClientRect().toJSON())'):
                    assert box['width']>=44 and box['height']>=44,box
                context.close()
        browser.close()
    print('Home: atalhos, navegação por área, índice por sigla e teclado; 320–1920 px, claro/escuro.')
finally:
    server.shutdown();server.server_close()
