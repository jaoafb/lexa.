"""Validate the four library tabs, focus and responsive geometry."""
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

def check_rows(page,width):
    rows=page.locator('.home-links > li')
    sizes=rows.evaluate_all('(els)=>els.map(el=>el.getBoundingClientRect().height)')
    assert len(set(sizes))==1 and min(sizes)>=(64 if width<=720 else 72),sizes
    assert page.locator('.home-links').evaluate('el=>parseInt(getComputedStyle(el).gap,10)')==(8 if width<=720 else 16)
    assert rows.locator('.home-entry-name').first.evaluate('el=>getComputedStyle(el).fontSize')=='16px'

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
                expect(page.locator('.home-engraving,.home-paths,#home-tradeoff')).to_have_count(0)
                tabs=page.get_by_role('tab')
                expect(tabs).to_have_text(['Atalhos','Por área','Índice A–Z','Súmulas e OJs'])
                assert tabs.evaluate_all('(els)=>els.every(el=>el.scrollWidth<=el.clientWidth+1 && el.scrollHeight<=el.clientHeight+1)')
                check_rows(page,width)
                rows=page.locator('.home-links > li')
                assert rows.first.bounding_box()['height']==(64 if width<=720 else 72)
                assert rows.first.bounding_box()['x']>=24
                tab_bar=page.get_by_role('tablist').bounding_box()
                heading=page.locator('.home-library-heading').bounding_box()
                assert tab_bar['y']-heading['y']-heading['height']==32
                assert rows.first.bounding_box()['y']-tab_bar['y']-tab_bar['height']==32
                constitution=rows.first
                title=constitution.locator('.home-entry-name').bounding_box()
                amendments=constitution.get_by_role('link',name='Emendas Constitucionais',exact=True)
                expect(amendments).to_have_attribute('href','#/emendas')
                amendment_box=amendments.bounding_box()
                arrow=constitution.locator('svg').bounding_box()
                assert title['x']+title['width']<=amendment_box['x']<arrow['x']
                assert abs(amendment_box['y']+amendment_box['height']/2-arrow['y']-arrow['height']/2)<1
                page.keyboard.press('/')
                expect(page.locator('#library-search')).to_be_focused()
                page.locator('#library-search').blur();page.mouse.move(width-1,0)
                if width in (320,390,1440):
                    page.screenshot(path=artifact_path(f'editorial-{width}-{"dark" if dark else "light"}.png'))
                tabs.first.press('End')
                expect(tabs.last).to_be_focused()
                expect(tabs.last).to_have_attribute('aria-selected','true')
                expect(page.locator('.home-entry')).to_have_count(8)
                check_rows(page,width)
                tabs.last.press('Home')
                expect(tabs.first).to_have_attribute('aria-selected','true')
                tabs.first.press('ArrowRight')
                expect(tabs.nth(1)).to_have_attribute('aria-selected','true')
                page.keyboard.press('Tab')
                select=page.locator('#home-area')
                expect(select).to_be_focused()
                select.select_option('Direito Administrativo')
                expect(page.get_by_role('link',name='LAI Lei de Acesso à Informação')).to_be_visible()
                check_rows(page,width)
                tabs.nth(2).click()
                expect(tabs.nth(2)).to_have_attribute('aria-selected','true')
                initial=page.locator('[data-letter="O"]')
                initial.press('Enter')
                expect(initial).to_be_focused()
                expect(page.locator('.home-entry')).to_have_count(4)
                check_rows(page,width)
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
                for box in page.locator('.home-alphabet button,.home-tabs button,.home-entry').evaluate_all('(els)=>els.map(el=>el.getBoundingClientRect().toJSON())'):
                    assert box['width']>=44 and box['height']>=44,box
                context.close()
        browser.close()
    print('Home: atalhos, navegação por área, índice por sigla e teclado; 320–1920 px, claro/escuro.')
finally:
    server.shutdown();server.server_close()
