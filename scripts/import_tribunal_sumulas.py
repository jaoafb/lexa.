#!/usr/bin/env python3
"""Extract official Súmulas (STJ, STF, TST) and OJs (TST SBDI-1, SBDI-1T, SBDI-2, SDC)
into Lexa's archive/official legislation format, preserving provenance and SHA-256.
"""
import argparse
import csv
import hashlib
import json
import pathlib
import re
import sys
from collections import defaultdict

ROOT = pathlib.Path(__file__).resolve().parent.parent
STF_URL = 'https://jurisprudencia.stf.jus.br/pages/search?base=sumulas'


def sha256_file(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda: f.read(65536), b''):
            h.update(chunk)
    return h.hexdigest()


def clean_ws(text: str) -> str:
    return re.sub(r'[ \t]+', ' ', text.replace('\xad', '').replace('\r', '')).strip()


def capture_date(captured_at):
    """Document the actual evidence date rather than the original PR's date."""
    from datetime import date
    return date.fromisoformat(captured_at[:10]).strftime('%d/%m/%Y')


def slugify(text: str) -> str:
    import unicodedata
    s = unicodedata.normalize('NFD', text).encode('ascii', 'ignore').decode('ascii').lower()
    s = re.sub(r'[^a-z0-9]+', '-', s).strip('-')
    return s or 'geral'


def make_note(text: str, heading: bool = False) -> dict:
    return {'runs': [{'text': clean_ws(text), 'deleted': False}], 'heading': heading}


def make_para(text: str) -> dict:
    return {'runs': [{'text': clean_ws(text), 'deleted': False}]}


def extract_stf(csv_path, captured_at) -> dict:
    digest = sha256_file(csv_path)
    with csv_path.open(encoding='utf-8-sig', newline='') as f:
        rows = list(csv.DictReader(f, delimiter=';'))

    by_num = {}
    for row in rows:
        titulo = (row.get('Título') or '').strip()
        m = re.match(r'^Súmula\s+(\d+)$', titulo)
        if not m:
            continue
        num = int(m.group(1))
        enunciado = clean_ws(row.get('Enunciado') or '')
        if not enunciado:
            continue
        situacao = clean_ws(row.get('Situação') or '')
        ramo = clean_ws(row.get('Ramo do direito') or '') or 'Geral'
        orgao = clean_ws(row.get('Órgão julgador') or '')
        data_aprov = clean_ws(row.get('Data de aprovação') or '')
        fonte = clean_ws(row.get('Fonte de Publicação') or '')
        obs = clean_ws(row.get('Observação') or '')
        url = clean_ws(row.get('Título URL') or '')

        status = 'cancelled' if ('cancel' in situacao.lower() or 'superad' in situacao.lower()) else 'as_provided'
        notes = []
        meta_parts = []
        if ramo:
            meta_parts.append(f'Ramo do Direito: {ramo}')
        if situacao:
            meta_parts.append(f'Situação: {situacao}')
        if orgao:
            meta_parts.append(f'Órgão julgador: {orgao}')
        if data_aprov:
            meta_parts.append(f'Data de aprovação: {data_aprov}')
        if meta_parts:
            notes.append(make_note('Dados da edição', heading=True))
            notes.append(make_note(' · '.join(meta_parts)))
        if fonte:
            notes.append(make_note('Fonte de publicação', heading=True))
            notes.append(make_note(fonte))
        if obs:
            notes.append(make_note('Observação', heading=True))
            notes.append(make_note(obs))

        by_num[num] = {
            'num': num,
            'ramo': ramo,
            'article': {
                'id': str(num),
                'number': str(num),
                'scope': 'main',
                'kind': 'sumula',
                'title': ramo,
                'status': status,
                **({'statusLabel': situacao} if status == 'cancelled' and situacao else {}),
                **({'url': url} if url.startswith('https://') else {}),
                'paragraphs': [make_para(enunciado)],
                'notes': notes,
            },
        }

    # Build sections by Ramo do Direito (ordered by frequency desc, then alphabetical)
    by_ramo = defaultdict(list)
    for num in sorted(by_num):
        by_ramo[by_num[num]['ramo']].append(by_num[num]['article'])

    sections = []
    articles = []
    for ramo in sorted(by_ramo.keys(), key=lambda r: (-len(by_ramo[r]), r)):
        sec_id = 'ramo-' + slugify(ramo)
        sections.append({'id': sec_id, 'scope': 'main', 'title': ramo})
        for art in sorted(by_ramo[ramo], key=lambda a: int(a['number'])):
            art['sectionId'] = sec_id
            articles.append(art)

    cancelled_count = sum(1 for a in articles if a['status'] == 'cancelled')
    return {
        'id': 'stf',
        'source': {
            'kind': 'official_html',
            'provider': 'stf',
            'url': STF_URL,
            'capturedAt': captured_at,
            'sha256': digest,
            'sourceFormat': 'csv',
            'sourceFiles': [{'name': csv_path.name, 'sha256': digest}],
            'edition': f'STF · exportação oficial em {capture_date(captured_at)}',
            'coverage': f'{len(articles)} súmulas não vinculantes do STF organizadas em {len(sections)} ramos do Direito ({cancelled_count} canceladas/superadas indicadas).',
            'reviewStatus': 'Enunciados, ramos do Direito, situações e observações extraídos da exportação oficial do portal de jurisprudência do STF.',
        },
        'sections': sections,
        'introductions': [],
        'articles': articles,
    }


def stj_heading_status(raw_text, number):
    """Only the entry's own heading can establish its editorial status.

    A reference to a different cancelled súmula must not change this one.
    """
    heading = raw_text.partition('Enunciado:')[0]
    found = re.search(rf'(?im)^SÚMULA\s+{number}\s*\(\s*SÚMULA\s+(CANCELADA|REVOGADA)\s*\)', heading)
    return found.group(1).capitalize() if found else ''


def split_stj_cancel_history(block, is_inactive):
    """Keep explicit editorial cancellation/revocation announcements as notes."""
    if not is_inactive:
        return block, ''
    marker = re.search(
        r'\n(?=(?:A (?:Corte Especial|Primeira Seção|Segunda Seção|Terceira Seção),|Julgando\b|Na sessão\b))',
        block, re.I,
    )
    if marker and re.search(r'\b(?:CANCELAMENTO|CANCELOU|REVOGAÇÃO|REVOGOU)\b', block[marker.start():], re.I):
        return block[:marker.start()], block[marker.start():].strip()
    return block, ''


def extract_stj(main_pdf, cancel_pdf, captured_at, *, open_pdf=None) -> dict:
    if open_pdf is None:
        import fitz
        open_pdf = fitz.open
    digest = sha256_file(main_pdf)

    # First read cancelled numbers + cancellation notes from VerbetesCanceladasSTJ_asc.pdf
    cancelled_nums = set()
    with open_pdf(cancel_pdf) as cdoc:
        for _, title, _ in cdoc.get_toc():
            m = re.search(r'Súmula\s+(\d+)', title)
            if m:
                cancelled_nums.add(int(m.group(1)))

    entries = {}
    with open_pdf(main_pdf) as doc:
        toc = doc.get_toc()
        # Filter TOC entries for Súmula N
        sum_toc = []
        for level, title, page in toc:
            m = re.search(r'Súmula\s+(\d+)', title)
            if m:
                num = int(m.group(1))
                lines = [l.strip() for l in title.splitlines() if l.strip()]
                ramo_tema = lines[1] if len(lines) > 1 else 'GERAL'
                sum_toc.append((num, ramo_tema, page))

        for idx, (num, ramo_tema, start_page) in enumerate(sum_toc):
            end_page = sum_toc[idx + 1][2] - 1 if idx + 1 < len(sum_toc) else len(doc)
            # Enunciado + metadata are always on the first 1-2 pages of each súmula
            chunk_pages = range(start_page - 1, min(end_page, start_page + 1))
            raw_text = '\n'.join(doc[p].get_text('text') for p in chunk_pages)
            # Remove footer lines
            raw_text = raw_text.replace('\r\n', '\n')
            raw_text = re.sub(r'(?im)^INTEIRO TEOR DAS\s+SÚMULAS(?:\s+Súmula \d+)?\s*\nscon\.stj\.jus\.br/SCON/sumstj/\s*\d+', '', raw_text)

            header_status = stj_heading_status(raw_text, num)
            is_cancelled = num in cancelled_nums or bool(header_status)

            # Parse Enunciado: between "Enunciado:" and "Referências Legislativas:" / "Órgão Julgador:"
            m_enun = re.search(
                r'Enunciado:\s*\n(.*?)(?:\n(?:Referências Legislativas:|Órgão Julgador:|Data da decisão:|Fonte:|Excerto dos Precedentes))',
                raw_text,
                re.S,
            )
            enun_block, cancellation_note = split_stj_cancel_history(m_enun.group(1), is_cancelled) if m_enun else ('', '')
            enunciado = clean_ws(enun_block.replace('\n', ' '))
            if not enunciado:
                continue
            enunciado, revision_note = split_stj_revision(enunciado)

            def extract_field(label, stops):
                pat = rf'{re.escape(label)}\s*\n(.*?)(?:\n(?:{"|".join(re.escape(s) for s in stops)}))'
                m = re.search(pat, raw_text, re.S)
                return clean_ws(m.group(1).replace('\n', ' ')) if m else ''

            orgao = extract_field('Órgão Julgador:', ['Data da decisão:', 'Fonte:', 'Excerto dos Precedentes'])
            data_dec = extract_field('Data da decisão:', ['Fonte:', 'Excerto dos Precedentes'])
            fonte = extract_field('Fonte:', ['Excerto dos Precedentes', 'Precedentes Originários'])
            refs_leg = extract_field('Referências Legislativas:', ['Órgão Julgador:', 'Data da decisão:', 'Fonte:'])

            ramo_main = ramo_tema.split(' - ')[0].strip().title() if ' - ' in ramo_tema else ramo_tema.strip().title()
            # Normalize Portuguese prepositions in Title Case
            ramo_main = re.sub(r'\b(De|Do|Da|Dos|Das|E)\b', lambda m: m.group(1).lower(), ramo_main)
            if not ramo_main:
                ramo_main = 'Geral'

            notes = []
            meta = [f'Tema: {ramo_tema}']
            if header_status:
                meta.append(f'Situação no cabeçalho: {header_status}')
            if orgao:
                meta.append(f'Órgão Julgador: {orgao}')
            if data_dec:
                meta.append(f'Data da decisão: {data_dec}')
            notes.append(make_note('Dados da edição', heading=True))
            notes.append(make_note(' · '.join(meta)))
            if fonte:
                notes.append(make_note('Fonte', heading=True))
                notes.append(make_note(fonte))
            if refs_leg:
                notes.append(make_note('Referências legislativas', heading=True))
                notes.append(make_note(refs_leg))
            if revision_note:
                notes.append(make_note('Histórico e notas de revisão', heading=True))
                notes.append(make_note(revision_note))
            if cancellation_note:
                notes.append(make_note('Histórico de cancelamento ou revogação', heading=True))
                notes.append(make_note(cancellation_note.replace('\n', ' ')))

            entries[num] = {
                'num': num,
                'ramo': ramo_main,
                'article': {
                    'id': str(num),
                    'number': str(num),
                    'scope': 'main',
                    'kind': 'sumula',
                    'title': ramo_tema,
                    'status': 'cancelled' if is_cancelled else 'as_provided',
                    **({'statusLabel': header_status} if header_status else {}),
                    'paragraphs': [make_para(enunciado)],
                    'notes': notes,
                },
            }

    by_ramo = defaultdict(list)
    for num in sorted(entries):
        by_ramo[entries[num]['ramo']].append(entries[num]['article'])

    sections = []
    articles = []
    for ramo in sorted(by_ramo.keys(), key=lambda r: (-len(by_ramo[r]), r)):
        sec_id = 'ramo-' + slugify(ramo)
        sections.append({'id': sec_id, 'scope': 'main', 'title': ramo})
        for art in sorted(by_ramo[ramo], key=lambda a: int(a['number'])):
            art['sectionId'] = sec_id
            articles.append(art)

    cancelled_count = sum(1 for a in articles if a['status'] == 'cancelled')
    return {
        'id': 'stj',
        'source': {
            'kind': 'official_html',
            'provider': 'stj',
            'url': 'https://scon.stj.jus.br/SCON/sumstj/',
            'capturedAt': captured_at,
            'sha256': digest,
            'sourceFormat': 'pdf',
            'sourceFiles': [{'name': main_pdf.name, 'sha256': digest}, {'name': cancel_pdf.name, 'sha256': sha256_file(cancel_pdf)}],
            'edition': f'STJ · PDF oficial de Súmulas em {capture_date(captured_at)}',
            'coverage': f'{len(articles)} súmulas do STJ organizadas em {len(sections)} ramos do Direito ({cancelled_count} canceladas ou revogadas indicadas).',
            'reviewStatus': 'Enunciados, ramos do Direito, órgãos julgadores e situações extraídos dos PDFs oficiais do STJ (SumulasSTJ.pdf e VerbetesCanceladasSTJ_asc.pdf).',
        },
        'sections': sections,
        'introductions': [],
        'articles': articles,
    }


def split_stj_revision(text):
    """Separate explicit editorial history markers; preserve the entire suffix."""
    marker = re.search(r'\s+(?:SÚMULA REVISADA:|REDAÇÃO ANTERIOR(?=\s*[:(])|MODIFICAÇÃO DE TEXTO:)', text)
    if not marker:
        return text, ''
    prefix = text[:marker.start()]
    narrative = re.search(
        r'\s+A (?:Corte Especial|Primeira Seção|Segunda Seção|Terceira Seção), na sessão[^\n]*'
        r'deliberou pela (?:ALTERAÇÃO|REVISÃO|MODIFICAÇÃO)[^\n]*$', prefix
    )
    footnote = re.search(r'\s+\(\*\)\s*\.\s*\(\*\)\s*-', prefix)
    cut = min([marker.start(), *[match.start() for match in (narrative, footnote) if match]])
    return text[:cut].rstrip(), text[cut:].lstrip()


# The official RTF also contains headings such as SUM-228ADICIONAL and
# SUM-311BENEFÍCIO, without a space or tab between number and title.
TST_ENTRY = re.compile(r'^(SUM|OJ-[A-Z0-9/\-]+|PN)-(\d+)(?:\s+|(?=[A-ZÁÀÂÃÉÊÍÓÔÕÚÜÇ]))(.+)$')
TST_INCLUDED = {'SUM', 'OJ-SDI1', 'OJ-SDI1T', 'OJ-SDI2', 'OJ-SDC'}
TST_SECTION_BOUNDARY = re.compile(r'^(?:Orientação Jurisprudencial(?: da .+| do .+)?|Precedentes Normativos|Índice Remissivo)$', re.I)


def group_tst_entries(lines):
    """Close the current entry at every section/entry boundary, even excluded families."""
    grouped = defaultdict(list)
    current = None

    def close_entry():
        nonlocal current
        if current:
            grouped[current['prefix']].append(current)
        current = None

    for raw_line in lines:
        s = raw_line.strip()
        if not s or re.fullmatch(r'[A-Z]-\d+|\d+', s):
            continue
        if s.casefold() == 'índice remissivo':
            close_entry()
            break
        if TST_SECTION_BOUNDARY.fullmatch(s):
            close_entry()
            continue
        m = TST_ENTRY.fullmatch(s)
        if m:
            close_entry()
            if m[1] in TST_INCLUDED:
                current = {
                    'prefix': m[1], 'num': int(m[2]), 'header': clean_ws(m[3]),
                    'enun_lines': [], 'hist_lines': [], 'in_hist': False,
                }
        elif current:
            if s.lower().startswith('histórico:'):
                current['in_hist'] = True
                rest = clean_ws(s[len('histórico:'):])
                if rest:
                    current['hist_lines'].append(rest)
            elif current['in_hist']:
                current['hist_lines'].append(clean_ws(s))
            else:
                current['enun_lines'].append(clean_ws(s))
    close_entry()
    return grouped


def extract_tst_collections(tst_rtf, tst_txt, captured_at) -> list:
    digest = sha256_file(tst_rtf)
    grouped = group_tst_entries(tst_txt.read_text(encoding='utf-8').splitlines())

    specs = [
        ('SUM', 'tst', 'sumula', 'Súmulas'),
        ('OJ-SDI1', 'oj-sdi1', 'oj', 'OJs SBDI-1'),
        ('OJ-SDI1T', 'oj-sdi1t', 'oj', 'OJs Transitórias SBDI-1'),
        ('OJ-SDI2', 'oj-sdi2', 'oj', 'OJs SBDI-2'),
        ('OJ-SDC', 'oj-sdc', 'oj', 'OJs SDC'),
    ]

    results = []
    for prefix, cid, kind, group_label in specs:
        raw_items = sorted(grouped.get(prefix, []), key=lambda x: x['num'])
        # Deduplicate by number (keep first occurrence in main text)
        seen = set()
        items = []
        for it in raw_items:
            if it['num'] in seen:
                continue
            seen.add(it['num'])
            items.append(it)

        articles = []
        sections_map = {}
        for it in items:
            num = it['num']
            header = it['header']
            # Detect full cancellation (not partial item cancellation like "itens I, II cancelados")
            low_h = header.lower()
            is_cancelled = (
                '(cancelada' in low_h
                or '(cancelado' in low_h
                or '(cancelamento mantido' in low_h
                or 'cancelada em decorrência' in low_h
                or 'cancelada pela' in low_h
            ) and 'itens ' not in low_h and 'item ' not in low_h

            # Clean display title (before first parenthesis if very long)
            title = header[:140] + ('…' if len(header) > 140 else '')

            notes = []
            paragraphs = [make_para(l) for l in it['enun_lines'] if l]
            if len(header) > 140 or not paragraphs:
                notes.append(make_note('Cabeçalho integral do livro oficial', heading=True))
                notes.append(make_note(header))
            if not paragraphs:
                notes.append(make_note('Nota editorial: o livro oficial não apresenta enunciado separado para esta entrada.'))
            if it['hist_lines']:
                notes.append(make_note('Histórico oficial', heading=True))
                for hl in it['hist_lines']:
                    notes.append(make_note(hl))

            bucket = (num - 1) // 50
            sec_id = f'grupo-{bucket}'
            if sec_id not in sections_map:
                sections_map[sec_id] = (bucket, f'{group_label} {bucket * 50 + 1} a {(bucket + 1) * 50}')

            articles.append({
                'id': str(num),
                'number': str(num),
                'scope': 'main',
                'kind': kind,
                'sectionId': sec_id,
                'title': title,
                'status': 'cancelled' if is_cancelled else 'as_provided',
                'paragraphs': paragraphs,
                'notes': notes,
            })

        sections = [
            {'id': sec_id, 'scope': 'main', 'title': label}
            for sec_id, (_, label) in sorted(sections_map.items(), key=lambda kv: kv[1][0])
        ]
        # Tighten last section title to exact max number
        if sections and articles:
            max_num = max(int(a['number']) for a in articles)
            last_bucket = (max_num - 1) // 50
            sections[-1]['title'] = f'{group_label} {last_bucket * 50 + 1} a {max_num}'

        cancelled_count = sum(1 for a in articles if a['status'] == 'cancelled')
        results.append({
            'id': cid,
            'source': {
                'kind': 'official_html',
                'provider': 'tst',
                'url': 'https://www.tst.jus.br/web/guest/livro-de-sumulas-ojs-e-pns',
                'capturedAt': captured_at,
                'sha256': digest,
                'sourceFormat': 'rtf',
                'sourceFiles': [{'name': tst_rtf.name, 'sha256': digest}, {'name': tst_txt.name, 'sha256': sha256_file(tst_txt)}],
                'edition': 'TST · Livro Oficial de Súmulas, OJs e PNs (2025/2026)',
                'coverage': f'{len(articles)} entradas de {group_label} ({cancelled_count} canceladas indicadas).',
                'reviewStatus': 'Enunciados, títulos e históricos extraídos do Livro Oficial de Súmulas, OJs e PNs disponibilizado pelo TST.',
            },
            'sections': sections,
            'introductions': [],
            'articles': articles,
        })

    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ('stf-csv', 'stj-pdf', 'stj-cancelled-pdf', 'tst-rtf', 'tst-text'):
        parser.add_argument('--' + key, type=pathlib.Path, required=True)
    parser.add_argument('--captured-at', required=True, help='Data ISO da captura documental (ou instante UTC, quando conhecido).')
    parser.add_argument('--stj-backend', choices=('pymupdf', 'pdfium'), default='pymupdf', help='Extrator de texto e índice do PDF do STJ.')
    parser.add_argument('--archive-manifest', help='Caminho de repositório do manifesto de evidências originais.')
    parser.add_argument('--output', type=pathlib.Path, default=ROOT / 'data' / 'official' / 'tribunal-sumulas.js')
    args = parser.parse_args()
    stf = extract_stf(args.stf_csv, args.captured_at)
    print(f"STF: {len(stf['articles'])} súmulas, {len(stf['sections'])} ramos")
    if args.stj_backend == 'pdfium':
        from stj_pdfium_reader import Document
        stj = extract_stj(args.stj_pdf, args.stj_cancelled_pdf, args.captured_at, open_pdf=Document)
    else:
        stj = extract_stj(args.stj_pdf, args.stj_cancelled_pdf, args.captured_at)
    stj['source']['extractionBackend'] = args.stj_backend
    print(f"STJ: {len(stj['articles'])} súmulas, {len(stj['sections'])} ramos")
    tst_cols = extract_tst_collections(args.tst_rtf, args.tst_text, args.captured_at)
    for col in tst_cols:
        print(f"{col['id'].upper()}: {len(col['articles'])} entradas, {len(col['sections'])} seções")

    meta_map = {
        'stj': {
            'short': 'STJ',
            'name': 'Súmulas do STJ',
            'area': 'Súmulas · Superior Tribunal de Justiça',
            'law': f"{len(stj['articles'])} súmulas · organizadas por ramo",
            'description': 'Enunciados das Súmulas do Superior Tribunal de Justiça organizados por ramo do Direito, com indicação das canceladas.',
            'icon': '§',
            'kind': 'sumulas',
            'url': 'https://scon.stj.jus.br/SCON/sumstj/',
        },
        'stf': {
            'short': 'STF',
            'name': 'Súmulas do STF',
            'area': 'Súmulas · Supremo Tribunal Federal',
            'law': f"{len(stf['articles'])} súmulas · organizadas por ramo",
            'description': 'Súmulas não vinculantes do Supremo Tribunal Federal (1 a 736) organizadas por ramo do Direito, com situação e observações.',
            'icon': '§',
            'kind': 'sumulas',
            'url': STF_URL,
        },
        'tst': {
            'short': 'TST',
            'name': 'Súmulas do TST',
            'area': 'Súmulas · Tribunal Superior do Trabalho',
            'law': f"{len(tst_cols[0]['articles'])} súmulas · Livro Oficial",
            'description': 'Enunciados e histórico oficial das Súmulas do Tribunal Superior do Trabalho.',
            'icon': '⚖',
            'kind': 'sumulas',
            'url': 'https://www.tst.jus.br/web/guest/livro-de-sumulas-ojs-e-pns',
        },
        'oj-sdi1': {
            'short': 'OJ-SDI1',
            'name': 'OJs da SBDI-1 do TST',
            'area': 'Súmulas · Tribunal Superior do Trabalho',
            'law': f"{len(tst_cols[1]['articles'])} OJs · SBDI-1",
            'description': 'Orientações Jurisprudenciais da Subseção I Especializada em Dissídios Individuais do TST.',
            'icon': '⚖',
            'kind': 'sumulas',
            'url': 'https://www.tst.jus.br/web/guest/livro-de-sumulas-ojs-e-pns',
        },
        'oj-sdi1t': {
            'short': 'OJ-SDI1T',
            'name': 'OJs Transitórias da SBDI-1 do TST',
            'area': 'Súmulas · Tribunal Superior do Trabalho',
            'law': f"{len(tst_cols[2]['articles'])} OJs · SBDI-1 Transitória",
            'description': 'Orientações Jurisprudenciais Transitórias da Subseção I Especializada em Dissídios Individuais do TST.',
            'icon': '⚖',
            'kind': 'sumulas',
            'url': 'https://www.tst.jus.br/web/guest/livro-de-sumulas-ojs-e-pns',
        },
        'oj-sdi2': {
            'short': 'OJ-SDI2',
            'name': 'OJs da SBDI-2 do TST',
            'area': 'Súmulas · Tribunal Superior do Trabalho',
            'law': f"{len(tst_cols[3]['articles'])} OJs · SBDI-2",
            'description': 'Orientações Jurisprudenciais da Subseção II Especializada em Dissídios Individuais do TST.',
            'icon': '⚖',
            'kind': 'sumulas',
            'url': 'https://www.tst.jus.br/web/guest/livro-de-sumulas-ojs-e-pns',
        },
        'oj-sdc': {
            'short': 'OJ-SDC',
            'name': 'OJs da SDC do TST',
            'area': 'Súmulas · Tribunal Superior do Trabalho',
            'law': f"{len(tst_cols[4]['articles'])} OJs · SDC",
            'description': 'Orientações Jurisprudenciais da Seção Especializada em Dissídios Coletivos do TST.',
            'icon': '⚖',
            'kind': 'sumulas',
            'url': 'https://www.tst.jus.br/web/guest/livro-de-sumulas-ojs-e-pns',
        },
    }

    all_new = [{**meta_map[c['id']], **c} for c in [stj, stf, *tst_cols]]
    if args.archive_manifest:
        for collection in all_new:
            collection['source']['archiveManifest'] = args.archive_manifest
            collection['source']['reviewStatus'] += ' Homologação jurídica humana independente pendente.'
    out_path = args.output
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(
        '// Generated from official STJ, STF, and TST documents by scripts/import_tribunal_sumulas.py.\n'
        'export const tribunalSumulas = '
        + json.dumps(all_new, ensure_ascii=False, separators=(',', ':'))
        + ';\n',
        encoding='utf-8',
    )
    print(f'Wrote {out_path} ({out_path.stat().st_size:,} bytes, {len(all_new)} collections)')


if __name__ == '__main__':
    main()
