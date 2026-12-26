#!/usr/bin/env python3
"""Verify multiple personal study notes per article (titles + collapsible balloons) and local JSON backup."""
import functools
import http.server
import json
import threading
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright, expect
from support import chromium_executable

ROOT = Path(__file__).resolve().parents[2]


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def assert_no_overflow(page, label):
    overflow = page.evaluate('document.documentElement.scrollWidth - window.innerWidth')
    assert overflow <= 1, f'Overflow horizontal em {label}: {overflow}px'


def set_theme(page, dark):
    page.evaluate(
        '(d) => { document.documentElement.classList.toggle("dark", d); }',
        dark,
    )


def main():
    server = http.server.ThreadingHTTPServer(
        ('127.0.0.1', 0),
        functools.partial(QuietHandler, directory=str(ROOT / 'dist')),
    )
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f'http://127.0.0.1:{server.server_port}'

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=chromium_executable(), headless=True)
            context = browser.new_context(viewport={'width': 1280, 'height': 900}, accept_downloads=True)
            page = context.new_page()
            errors = []
            page.on('pageerror', lambda err: errors.append(str(err)))

            # 1. Create TWO personal notes on the same article: default title + custom title
            page.goto(base + '/#/cf/5', wait_until='domcontentloaded')
            page.wait_for_selector('#art-5')
            official_before = page.locator('#art-5 .legal-unit').first.inner_text()

            page.locator('[data-note-new="5"]').first.click()
            page.locator('[data-note-input="5"]').fill('Primeira anotação sem título customizado.')
            page.locator('[data-note-save="5"]').click()

            balloons = page.locator('#art-5 [data-note-balloon="5"]')
            assert balloons.count() == 1
            first_title = balloons.nth(0).locator('.balloon-title').inner_text()
            first_date = balloons.nth(0).locator('.balloon-date').inner_text()
            assert first_title == 'Anotação Pessoal', first_title
            assert first_date.startswith('- ') and '/' in first_date and ':' in first_date, first_date
            assert 'Primeira anotação sem título customizado.' in page.locator('#art-5 .article-note-box').first.inner_text()

            # Click balloon to collapse
            balloons.nth(0).click()
            assert page.locator('#art-5 .article-note-box').count() == 0

            # Add second note on the SAME article with custom title + tags
            page.locator('#art-5 .article-note-add-chip').click()
            page.locator('[data-note-title="5"]').fill('Jurisprudência STF')
            page.locator('[data-note-tags="5"]').fill('#OAB, Constitucional')
            page.locator('[data-note-input="5"]').fill('Segunda anotação sobre direitos fundamentais.')
            page.locator('[data-note-save="5"]').click()

            assert balloons.count() == 2
            assert balloons.nth(1).locator('.balloon-title').inner_text() == 'Jurisprudência STF'
            assert '#OAB' in page.locator('#art-5 .article-note-box').inner_text()
            second_date = balloons.nth(1).locator('.balloon-date').inner_text()
            assert second_date.startswith('- ') and '/' in second_date and ':' in second_date, second_date
            assert page.locator('#art-5 .article-note-count').inner_text() == '2'
            assert page.locator('#art-5 .legal-unit').first.inner_text() == official_before

            # 2. Reload: both balloons persist and start collapsed until clicked
            page.reload(wait_until='domcontentloaded')
            page.wait_for_selector('#art-5 [data-note-balloon="5"]')
            assert page.locator('#art-5 [data-note-balloon="5"]').count() == 2
            assert page.locator('#art-5 .article-note-box').count() == 0

            # Click second balloon -> expands that note
            page.locator('#art-5 [data-note-balloon="5"]').nth(1).click()
            assert page.locator('#art-5 .article-note-box').count() == 1
            assert 'Segunda anotação sobre direitos fundamentais.' in page.locator('#art-5 .article-note-box').inner_text()

            # Edit second note
            page.locator('#art-5 [data-note-edit="5"]').click()
            page.locator('[data-note-title="5"]').fill('STF Atualizado')
            page.locator('[data-note-input="5"]').fill('Texto editado da segunda nota.')
            page.locator('[data-note-save="5"]').click()
            assert page.locator('#art-5 [data-note-balloon="5"]').nth(1).locator('.balloon-title').inner_text() == 'STF Atualizado'
            assert 'Texto editado da segunda nota.' in page.locator('#art-5 .article-note-box').inner_text()

            # Also favorite Art. 1 of CF to test filter chips
            page.locator('[data-save="1"]').click()

            # 3. Verify #/favoritos shows both notes, supports filtering and searching by custom title
            page.goto(base + '/#/favoritos', wait_until='domcontentloaded')
            page.wait_for_selector('#favorites-filters:not([hidden])')
            assert page.locator('.favorite-entry').count() == 2

            page.locator('[data-fav-filter="notes"]').click()
            assert page.locator('.favorite-entry').count() == 1
            assert page.locator('.favorite-note-preview').count() == 2
            assert 'STF Atualizado' in page.locator('.favorite-entry').first.inner_text()

            page.locator('#favorites-search').fill('STF Atualizado')
            assert page.locator('.favorite-entry').count() == 1
            page.locator('#favorites-search').fill('')
            page.locator('[data-fav-filter="all"]').click()

            # Tag filter bar & inline tag editor on favorited Art. 1
            tag_filter = page.locator('#favorites-tag')
            tag_filter.select_option('oab')
            assert page.locator('.favorite-entry').count() == 1
            tag_filter.select_option('')
            assert page.locator('.favorite-entry').count() == 2

            page.locator('[data-edit-tags="cf/1"]').click()
            page.locator('[data-tags-input="cf/1"]').fill('OAB, Revisão')
            page.locator('[data-save-tags="cf/1"]').click()
            tag_filter.select_option('oab')
            assert page.locator('.favorite-entry').count() == 2
            tag_filter.select_option('revisao')
            assert page.locator('.favorite-entry').count() == 1
            tag_filter.select_option('')

            # 4. Export backup JSON and verify schema v2
            with page.expect_download() as dl_info:
                page.locator('#backup-export').click()
            download = dl_info.value
            with TemporaryDirectory() as tmp:
                exported_path = Path(tmp) / download.suggested_filename
                download.save_as(exported_path)
                payload = json.loads(exported_path.read_text(encoding='utf-8'))
                assert payload['schemaVersion'] == 2
                assert payload['app'] == 'lexa'
                assert 'cf/1' in payload['saved']
                assert len(payload['notes']['cf/5']) == 2

                # 5. Import another backup and confirm safe merge (keeps existing + adds new)
                incoming_path = Path(tmp) / 'incoming.json'
                incoming_path.write_text(json.dumps({
                    'schemaVersion': 2,
                    'app': 'lexa',
                    'exportedAt': '2026-12-22T12:00:00.000Z',
                    'saved': ['cf/6'],
                    'marks': {'cpp/1': [{'id': 'imp-mark', 'pIndex': 0, 'start': 0, 'end': 3, 'style': 'highlight'}]},
                    'notes': {
                        'cf/5': [{
                            'id': 'imp-1',
                            'title': 'Nota importada',
                            'text': 'Terceira nota no mesmo artigo.',
                            'createdAt': '2026-12-22T12:00:00.000Z',
                            'updatedAt': '2026-12-22T12:00:00.000Z',
                        }],
                    },
                }), encoding='utf-8')
                page.locator('#backup-file').set_input_files(str(incoming_path))
                page.wait_for_function("document.querySelector('#backup-status').textContent.includes('Backup importado')")
                assert page.locator('.favorite-note-preview').count() == 3
                page.get_by_role('button', name='Grifos', exact=True).click()
                page.locator('#favorites-code').select_option('cpp')
                assert page.locator('.favorite-entry').count() == 1
                assert page.locator('.favorite-link').inner_text().startswith('Art. 1')
                page.locator('#favorites-code').select_option('')
                page.get_by_role('button', name='Tudo', exact=True).click()

                # Reject invalid backup cleanly
                bad_path = Path(tmp) / 'bad.json'
                bad_path.write_text('{"schemaVersion": 99}', encoding='utf-8')
                page.locator('#backup-file').set_input_files(str(bad_path))
                page.wait_for_function("document.querySelector('#backup-status').textContent.includes('não reconhecido')")

            # 6. Remove one note without affecting the others, then undo.
            page.locator('[data-remove-note="imp-1"]').click()
            page.wait_for_selector('#favorites-undo')
            assert page.locator('.favorite-note-preview').count() == 2
            page.locator('#favorites-undo').click()
            assert page.locator('.favorite-note-preview').count() == 3

            # 6b. Text selection floating menu: bold, highlight, and selection-linked note
            page.goto(base + '/#/civil/2', wait_until='domcontentloaded')
            page.wait_for_selector('#art-2 .legal-unit[data-p-index="0"]')
            official_civil_2 = page.locator('#art-2 .legal-unit[data-p-index="0"]').inner_text()

            def select_substring(substring):
                found = page.evaluate("""(sub) => {
                    const p = document.querySelector('#art-2 .legal-unit[data-p-index="0"]');
                    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
                    let node;
                    while ((node = walker.nextNode())) {
                        const idx = node.nodeValue.indexOf(sub);
                        if (idx !== -1) {
                            const r = document.createRange();
                            r.setStart(node, idx);
                            r.setEnd(node, idx + sub.length);
                            const sel = window.getSelection();
                            sel.removeAllRanges();
                            sel.addRange(r);
                            document.dispatchEvent(new Event('mouseup'));
                            return true;
                        }
                    }
                    return false;
                }""", substring)
                assert found, f'Substring não encontrada: {substring}'
                page.wait_for_selector('#selection-toolbar:not([hidden])')

            # Apply bold on "personalidade civil"
            select_substring('personalidade civil')
            page.locator('#selection-toolbar [data-sel-action="bold"]').click()
            assert page.locator('#art-2 .user-mark-bold').count() >= 1

            # Apply highlighter on "nascimento com vida"
            select_substring('nascimento com vida')
            page.locator('#selection-toolbar [data-sel-action="highlight"]').click()
            assert page.locator('#art-2 .user-mark-highlight').count() >= 1

            # Create a note linked to "direitos do nascituro"
            select_substring('direitos do nascituro')
            page.locator('#selection-toolbar [data-sel-action="note"]').click()
            assert 'direitos do nascituro' in page.locator('#art-2 .article-note-anchor-preview').inner_text()
            page.locator('[data-note-title="2"]').fill('Teoria concepcionista')
            page.locator('[data-note-input="2"]').fill('Anotação vinculada ao trecho do nascituro.')
            page.locator('[data-note-save="2"]').click()

            # Newly saved note is expanded -> linked excerpt is highlighted (.user-mark-active)
            assert page.locator('#art-2 .user-mark-note.user-mark-active').count() >= 1
            assert page.locator('#art-2 .legal-unit[data-p-index="0"]').inner_text() == official_civil_2

            # Collapse balloon and move mouse away -> active highlight turns off; hover balloon -> active highlight turns back on!
            balloon = page.locator('#art-2 [data-note-balloon="2"]').first
            balloon.click()
            page.mouse.move(5, 5)
            assert page.locator('#art-2 .user-mark-note.user-mark-active').count() == 0
            balloon.hover()
            assert page.locator('#art-2 .user-mark-note.user-mark-active').count() >= 1

            # Reload preserves bold, highlight, and linked note
            page.reload(wait_until='domcontentloaded')
            page.wait_for_selector('#art-2 .user-mark-bold')
            assert page.locator('#art-2 .user-mark-highlight').count() >= 1
            assert page.locator('#art-2 .user-mark-note').count() >= 1
            assert page.locator('#art-2 .legal-unit[data-p-index="0"]').inner_text() == official_civil_2

            # 6c. Clickable legal mentions inside notes with hover preview popover and direct navigation
            page.locator('#art-2 .article-note-add-chip').click()
            page.locator('[data-note-title="2"]').fill('Remissões')
            page.locator('[data-note-input="2"]').fill('Conferir (CC Art. 15) e também SV 13.')
            page.locator('[data-note-save="2"]').click()

            cc15_link = page.locator('#art-2 .article-note-text a.note-ref-link[href="#/civil/15"]')
            assert cc15_link.count() == 1
            assert page.locator('#art-2 .article-note-text a.note-ref-link[href="#/sv/13"]').count() == 1

            # Hover over CC Art. 15 -> preview popover opens with Art. 15 text + "Abrir ao lado"
            cc15_link.hover()
            page.wait_for_selector('#ref-preview-popover:not([hidden]) .ref-preview-body')
            preview_text = page.locator('#ref-preview-popover').inner_text()
            assert 'Art. 15' in preview_text and 'Código Civil' in preview_text, preview_text
            assert 'tratamento médico' in preview_text.lower() or 'intervenção cirúrgica' in preview_text.lower(), preview_text

            # Click "Abrir ao lado" -> opens split reader pinned on the right with CC Art. 15
            page.locator('#ref-preview-popover [data-ref-split-code="civil"]').click()
            page.wait_for_selector('#split-reader-pane:not([hidden]) [data-split-art="15"].is-target')
            assert 'Código Civil' in page.locator('#split-law-title').inner_text()
            assert page.evaluate("document.body.classList.contains('split-reading-active')")

            # Jump inside split reader to SV 13
            page.locator('#split-jump-input').fill('SV 13')
            page.locator('#split-jump-form button[type="submit"]').click()
            page.wait_for_selector('#split-reader-pane [data-split-art="13"].is-target')
            assert 'Súmulas Vinculantes' in page.locator('#split-law-title').inner_text()

            # Close split reader
            page.locator('#split-close').click()
            assert page.locator('#split-reader-pane').is_hidden()

            # Click the mention -> navigates directly to #/civil/15
            cc15_link.click()
            page.wait_for_function("location.hash.includes('/civil/15')")
            page.wait_for_selector('#art-15')

            # A single article card combines the existing star, notes, and both mark styles.
            page.goto(base + '/#/civil/2')
            page.locator('#art-2 [data-save="2"]').click()
            page.goto(base + '/#/favoritos')
            civil_study = page.locator('[data-study-key="civil/2"]')
            expect(civil_study).to_have_count(1)
            expect(civil_study.locator('.study-saved')).to_contain_text('Favorito')
            expect(civil_study.locator('.study-mark')).to_have_count(2)
            note = civil_study.locator('.favorite-note-preview').first
            note.get_by_role('button', name='Editar nota:', exact=False).click()
            long_note = 'Exemplo de anotação de estudo. ' * 15 + 'Termo para revisar depois.'
            note.get_by_role('textbox', name='Nota', exact=True).fill(long_note)
            note.get_by_role('button', name='Salvar nota').click()
            expect(note.locator('p')).not_to_contain_text('Termo para revisar depois.')
            note.get_by_role('button', name='Expandir nota').click()
            expect(note.locator('p')).to_contain_text('Termo para revisar depois.')
            page.locator('#favorites-search').fill('Termo para revisar depois')
            expect(page.locator('.favorite-entry')).to_have_count(1)
            note.get_by_role('link', name='Ir ao trecho').click()
            expect(page.locator('#art-2 .user-mark-note').first).to_be_focused()
            page.go_back()
            expect(page.locator('#favorites-search')).to_have_value('Termo para revisar depois')
            page.locator('#favorites-search').fill('')
            highlight = civil_study.locator('.study-mark').filter(has_text='nascimento com vida')
            highlight.get_by_role('link', name='Ir ao trecho').click()
            expect(page.locator('#art-2 .user-mark-highlight').first).to_be_focused()
            page.go_back()
            highlight.get_by_role('button', name='Remover grifo').click()
            expect(civil_study.locator('.study-mark')).to_have_count(1)
            expect(civil_study.locator('.favorite-note-preview')).to_have_count(2)
            page.locator('#favorites-undo').click()
            expect(civil_study.locator('.study-mark')).to_have_count(2)

            # 7. Mobile 320px light/dark overflow check
            page.set_viewport_size({'width': 320, 'height': 700})
            for dark in (False, True):
                set_theme(page, dark)
                assert_no_overflow(page, f'favoritos-notas-320-dark={dark}')
            page.goto(base + '/#/cf/5', wait_until='domcontentloaded')
            page.wait_for_selector('#art-5 [data-note-balloon="5"]')
            page.locator('#art-5 [data-note-balloon="5"]').first.click()
            for dark in (False, True):
                set_theme(page, dark)
                assert_no_overflow(page, f'leitor-notas-320-dark={dark}')

            assert not errors, f'Erros JS inesperados: {errors}'
            print('PASS múltiplas anotações com títulos, balões expansíveis e backup local.')
            browser.close()
    finally:
        server.shutdown()


if __name__ == '__main__':
    main()
