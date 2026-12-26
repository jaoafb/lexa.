"""Daily read-only comparison against the published corpus and monitoring history."""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
import json
from pathlib import Path

from camara_comparison import DIAGNOSTIC_CATEGORIES, summarize_diagnostics
from camara_sources import CAMARA_IDS
from collection_transport import EvidenceTransport
from pilot_official_sources import ROOT, load_js, probe

BASELINE_SCHEMA_VERSION = 2
EXTRACTION_FAILURE_STATUSES = {
    'invalid_document', 'conversion_failed', 'comparison_failed', 'evidence_failed', 'internal_error'
}
DIAGNOSTIC_LABELS = {
    'substantive_legal': 'Alterações jurídicas substantivas',
    'editorial_formatting': 'Diferenças editoriais e de formatação',
    'historical': 'Diferenças históricas',
    'structural': 'Diferenças estruturais',
    'extraction_inconsistency': 'Inconsistências de extração',
    'human_review_required': 'Divergências que exigem revisão humana',
}


def save(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + '.tmp')
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    temporary.replace(path)


def exit_status(report):
    # The artifact keeps every successful result, but a green scheduled run
    # means that all configured legislations were actually compared.
    return int(not report['complete'])


def _result_urls(item):
    urls = []
    for res in item.get('resources') or []:
        responses = res.get('responses') or []
        urls.append(responses[-1]['url'] if responses else res.get('requestedUrl', ''))
    return [u for u in urls if u]


def _result_hashes(item):
    raw_hashes = [res.get('rawSha256') for res in (item.get('resources') or []) if res.get('rawSha256')]
    semantic = item.get('semanticSha256')
    return raw_hashes, semantic


def _has_corpus_divergence(item):
    return bool(item.get('differences')) or bool(item.get('structureDiffers'))


def _load_baseline(path):
    empty = {'schemaVersion': BASELINE_SCHEMA_VERSION, 'updatedAt': None, 'entries': {}}
    if path is None or not path.exists():
        return empty, False, 'missing_or_lost'
    try:
        data = json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return empty, False, 'corrupt_or_incompatible'
    if (not isinstance(data, dict)
            or data.get('schemaVersion') != BASELINE_SCHEMA_VERSION
            or not isinstance(data.get('entries'), dict)):
        return empty, False, 'corrupt_or_incompatible'
    return data, True, 'restored'


def _history_warning(baseline_status):
    if baseline_status == 'restored':
        return None
    if baseline_status == 'corrupt_or_incompatible':
        return (
            'Linha de base histórica corrompida ou incompatível: uma nova linha de base foi estabelecida '
            'nesta execução. Isso NÃO equivale a ausência de alterações legislativas.'
        )
    return (
        'Linha de base histórica ausente ou perdida: uma nova linha de base foi estabelecida '
        'nesta execução. Isso NÃO equivale a ausência de alterações legislativas.'
    )


def _compare_with_history(item, prev_entry, checked):
    has_corpus_div = _has_corpus_divergence(item) if item['status'] == 'compared' else None
    if item['status'] != 'compared':
        return {
            'status': 'check_failed_baseline_preserved',
            'hadPreviousBaseline': prev_entry is not None,
            'unapprovedCorpusDivergence': None,
            'addedArticles': [],
            'modifiedArticles': [],
            'removedArticles': [],
            'officialStructureChanged': None,
            'semanticChanged': None,
            'providerChanged': None,
        }, prev_entry

    curr_articles = item.get('officialArticleDigests') or {}
    curr_struct = item.get('officialStructureSha256')
    curr_sem = item.get('semanticSha256')
    raw_hashes, _ = _result_hashes(item)
    next_entry = {
        'id': item['id'],
        'provider': item.get('provider'),
        'checkedAt': checked,
        'semanticSha256': curr_sem,
        'officialStructureSha256': curr_struct,
        'officialArticleDigests': curr_articles,
        'rawSha256s': raw_hashes,
        'urls': _result_urls(item),
    }
    if prev_entry is None:
        return {
            'status': 'baseline_established',
            'hadPreviousBaseline': False,
            'unapprovedCorpusDivergence': has_corpus_div,
            'addedArticles': [],
            'modifiedArticles': [],
            'removedArticles': [],
            'officialStructureChanged': False,
            'semanticChanged': False,
            'providerChanged': False,
        }, next_entry

    prev_articles = prev_entry.get('officialArticleDigests') or {}
    added = sorted(aid for aid in curr_articles if aid not in prev_articles)
    modified = sorted(aid for aid in curr_articles if aid in prev_articles and prev_articles[aid] != curr_articles[aid])
    removed = sorted(aid for aid in prev_articles if aid not in curr_articles)
    structure_changed = curr_struct != prev_entry.get('officialStructureSha256')
    semantic_changed = curr_sem != prev_entry.get('semanticSha256')
    provider_changed = item.get('provider') != prev_entry.get('provider')
    changed = bool(added or modified or removed or structure_changed or semantic_changed or provider_changed)
    return {
        'status': 'changed_since_last_valid' if changed else 'unchanged_since_last_valid',
        'hadPreviousBaseline': True,
        'unapprovedCorpusDivergence': has_corpus_div,
        'addedArticles': added,
        'modifiedArticles': modified,
        'removedArticles': removed,
        'officialStructureChanged': structure_changed,
        'semanticChanged': semantic_changed,
        'providerChanged': provider_changed,
    }, next_entry


def _summarize(report):
    results = report['results']
    compared = [item for item in results if item['status'] == 'compared']
    report['complete'] = len(compared) == report['expectedComparisons'] and report['expectedComparisons'] > 0
    report['successfulComparisons'] = len(compared)
    report['unchangedComparisons'] = sum(not _has_corpus_divergence(item) for item in compared)
    report['divergentComparisons'] = sum(_has_corpus_divergence(item) for item in compared)
    report['structuralDivergences'] = sum(bool(item.get('structureDiffers')) for item in compared)
    report['structureOnlyDivergences'] = sum(
        not item.get('differences') and bool(item.get('structureDiffers')) for item in compared
    )
    report['unapprovedDivergences'] = report['divergentComparisons']
    report['unavailableSources'] = sum(item['status'] == 'transfer_failed' for item in results)
    report['extractionFailures'] = sum(item['status'] in EXTRACTION_FAILURE_STATUSES for item in results)
    report['availabilityFailures'] = sum(item['status'] != 'compared' for item in results)
    diagnostics = {category: {'occurrences': 0, 'laws': 0} for category in DIAGNOSTIC_CATEGORIES}
    for item in compared:
        counts = item.get('diagnosticCounts') or summarize_diagnostics(
            item.get('differences') or [], structure_differs=bool(item.get('structureDiffers'))
        )
        item['diagnosticCounts'] = counts
        for category in DIAGNOSTIC_CATEGORIES:
            value = counts.get(category, 0)
            diagnostics[category]['occurrences'] += value
            if value > 0:
                diagnostics[category]['laws'] += 1
    report['diagnosticSummary'] = diagnostics
    report['historySummary'] = {
        'baselineEstablished': sum((item.get('history') or {}).get('status') == 'baseline_established' for item in results),
        'unchangedSinceLastValid': sum(
            (item.get('history') or {}).get('status') == 'unchanged_since_last_valid' for item in results
        ),
        'changedSinceLastValid': sum(
            (item.get('history') or {}).get('status') == 'changed_since_last_valid' for item in results
        ),
        'failedBaselinePreserved': sum(
            (item.get('history') or {}).get('status') == 'check_failed_baseline_preserved' for item in results
        ),
        'newlyDetectedDivergentLaws': sum(
            (item.get('history') or {}).get('status') == 'changed_since_last_valid' for item in results
        ),
    }
    report['failures'] = [
        {
            'id': item['id'],
            'provider': item.get('provider'),
            'status': item['status'],
            'reason': item.get('reason') or item.get('evidenceFailure') or item.get('errorType') or 'motivo não registrado',
        }
        for item in results if item['status'] != 'compared'
    ]


def _write_summary(path, report):
    history = report['historySummary']
    baseline_labels = {
        'restored': f"restaurada (`{report['baselineUpdatedAt']}`)",
        'missing_or_lost': 'ausente ou perdida (nova linha de base estabelecida nesta execução)',
        'corrupt_or_incompatible': 'corrompida ou incompatível (nova linha de base estabelecida nesta execução)',
    }
    baseline_note = baseline_labels.get(report['baselineStatus'], report['baselineStatus'])
    lines = [
        '# Conferência diária',
        '',
        f"- Data da coleta (UTC): `{report['checkedAt']}`",
        f"- Total de legislações monitoradas: **{report['expectedComparisons']}**",
        f"- Comparações concluídas: **{report['successfulComparisons']}**",
        f"- Textos sem alterações (artigos e estrutura): **{report['unchangedComparisons']}**",
        f"- Divergências contra o corpus publicado: **{report['divergentComparisons']}** "
        f"(sendo **{report['structuralDivergences']}** com `structureDiffers` e "
        f"**{report['structureOnlyDivergences']}** apenas estruturais)",
        f"- Fontes indisponíveis: **{report['unavailableSources']}**",
        f"- Falhas de extração/interpretação: **{report['extractionFailures']}**",
        '',
        '## Comparação com o histórico de monitoramento (independente do corpus)',
        '',
        f'- Linha de base anterior: {baseline_note}',
        f"- Linha de base estabelecida agora: **{history['baselineEstablished']}**",
        f"- Fonte oficial inalterada desde a última captura válida: **{history['unchangedSinceLastValid']}**",
        f"- Alterações na fonte oficial desde a última captura válida: **{history['changedSinceLastValid']}**",
        f"- Falhas com referência válida anterior preservada: **{history['failedBaselinePreserved']}**",
        '',
    ]
    if report.get('historyWarning'):
        lines += [f"> **Atenção:** {report['historyWarning']}", '']
    lines += [
        'O histórico compara cada fonte oficial diretamente com sua última captura válida '
        '(assinaturas semânticas por artigo e estrutura), independentemente do corpus publicado no Lexa. '
        'Divergências contra o corpus publicado permanecem sinalizadas separadamente como não homologadas. '
        'Nenhuma fonte é substituída ou homologada automaticamente.',
        '',
        '## Diagnóstico das divergências (corpus publicado)',
        '',
        '| Categoria | Ocorrências | Legislações afetadas |',
        '| --- | ---: | ---: |',
    ]
    for category in DIAGNOSTIC_CATEGORIES:
        entry = report['diagnosticSummary'][category]
        lines.append(f"| {DIAGNOSTIC_LABELS[category]} | {entry['occurrences']} | {entry['laws']} |")
    lines.append('')
    if report['failures']:
        lines += ['## Falhas registradas', '', '| Coleção | Fonte | Estado | Motivo |', '| --- | --- | --- | --- |']
        for failure in report['failures']:
            reason = str(failure['reason']).replace('|', '\\|').replace('\n', ' ')
            lines.append(f"| {failure['id']} | {failure['provider']} | {failure['status']} | {reason} |")
        lines.append('')
    lines += [
        '## Resultado por legislação',
        '',
        '| Coleção | Fonte | Resultado | Diferenças (corpus) | Estrutura (corpus) | Histórico (fonte oficial) | URL consultada | SHA-256 (bruto) | SHA-256 (semântico) |',
        '| --- | --- | --- | ---: | --- | --- | --- | --- | --- |',
    ]
    for item in report['results']:
        count = str(len(item['differences'])) if item['status'] == 'compared' else '—'
        struct = ('divergente' if item.get('structureDiffers') else 'ok') if item['status'] == 'compared' else '—'
        hist = (item.get('history') or {}).get('status', '—')
        urls = ', '.join(_result_urls(item)) or '—'
        raw_hashes, semantic = _result_hashes(item)
        raw_col = ', '.join(f'`{h[:12]}`' for h in raw_hashes) or '—'
        sem_col = f'`{semantic[:12]}`' if semantic else '—'
        lines.append(
            f"| {item['id']} | {item['provider']} | {item['status']} | {count} | {struct} | {hist} | {urls} | {raw_col} | {sem_col} |"
        )
    lines += [
        '',
        'HTMLs recebidos, linha de base e metadados de tentativas estão no artefato. '
        'Falhas não significam ausência de alterações e não substituem a última referência válida.',
    ]
    path.write_text('\n'.join(lines) + '\n', encoding='utf-8')


def run(specs, current, directory, *, compare=probe, transport=None, max_workers=3, baseline_path=None):
    # Never overwrite a previous run. Each directory is an independent evidence set.
    directory.mkdir(parents=True, exist_ok=False)
    transport = transport or EvidenceTransport(directory / 'originals')
    prev_baseline, baseline_loaded, baseline_status = _load_baseline(baseline_path)
    prev_entries = prev_baseline.get('entries') or {}
    checked = datetime.now(timezone.utc).isoformat(timespec='seconds')
    daily_specs = [spec for spec in specs if spec.get('daily_camara', True)]
    jobs = [(spec, spec.get('daily_provider', 'camara')) for spec in daily_specs]
    unknown = sorted({spec['id'] for spec, provider in jobs if provider == 'camara'} - set(CAMARA_IDS))
    if unknown:
        raise ValueError('Legislações sem fonte diária da Câmara: ' + ', '.join(unknown))
    report = {
        'schemaVersion': 4,
        'checkedAt': checked,
        'complete': False,
        'comparisonBasis': 'published_corpus_and_independent_official_history',
        'comparisonBases': ['published_corpus', 'monitoring_history'],
        'baselineLoaded': baseline_loaded,
        'baselineStatus': baseline_status,
        'baselineUpdatedAt': prev_baseline.get('updatedAt'),
        'historyWarning': _history_warning(baseline_status),
        'expectedComparisons': len(jobs),
        'successfulComparisons': 0,
        'unchangedComparisons': 0,
        'divergentComparisons': 0,
        'structuralDivergences': 0,
        'structureOnlyDivergences': 0,
        'unapprovedDivergences': 0,
        'unavailableSources': 0,
        'extractionFailures': 0,
        'availabilityFailures': 0,
        'diagnosticSummary': {category: {'occurrences': 0, 'laws': 0} for category in DIAGNOSTIC_CATEGORIES},
        'historySummary': {
            'baselineEstablished': 0,
            'unchangedSinceLastValid': 0,
            'changedSinceLastValid': 0,
            'failedBaselinePreserved': 0,
            'newlyDetectedDivergentLaws': 0,
        },
        'failures': [],
        'results': [],
    }
    save(directory / 'report.json', report)

    def execute(spec, provider):
        job_transport = transport.for_job() if hasattr(transport, 'for_job') else transport
        start = len(job_transport.attempts)
        try:
            result = compare(spec, current[spec['id']], provider, checked, downloader=job_transport)
        except Exception as error:
            # Preserve progress while surfacing unexpected programming/parser failures.
            # Do not expose arbitrary exceptions containing response bodies or secrets.
            result = {'id': spec['id'], 'status': 'internal_error', 'errorType': type(error).__name__}
        result.update(provider=provider, attempts=job_transport.attempts[start:])
        if result['status'] == 'compared' and 'diagnosticCounts' not in result:
            result['diagnosticCounts'] = summarize_diagnostics(
                result.get('differences') or [], structure_differs=bool(result.get('structureDiffers'))
            )
        return result

    by_id = {}
    if max_workers <= 1 or len(jobs) <= 1:
        for spec, provider in jobs:
            result = execute(spec, provider)
            by_id[spec['id']] = result
            report['results'] = [by_id[s['id']] for s, _ in jobs if s['id'] in by_id]
            _summarize(report)
            save(directory / 'report.json', report)
    else:
        with ThreadPoolExecutor(max_workers=min(max_workers, len(jobs))) as executor:
            futures = {executor.submit(execute, spec, provider): spec['id'] for spec, provider in jobs}
            for future in as_completed(futures):
                result = future.result()
                by_id[result['id']] = result
                report['results'] = [by_id[s['id']] for s, _ in jobs if s['id'] in by_id]
                _summarize(report)
                save(directory / 'report.json', report)

    next_entries = dict(prev_entries)
    ordered_results = []
    for spec, _ in jobs:
        item = by_id[spec['id']]
        history, entry = _compare_with_history(item, prev_entries.get(spec['id']), checked)
        item['history'] = history
        if 'officialArticleDigests' in item:
            item['officialArticleCount'] = len(item.pop('officialArticleDigests') or {})
        if entry is not None:
            next_entries[spec['id']] = entry
        ordered_results.append(item)

    report['results'] = ordered_results
    _summarize(report)
    save(directory / 'report.json', report)
    next_baseline = {'schemaVersion': BASELINE_SCHEMA_VERSION, 'updatedAt': checked, 'entries': next_entries}
    save(directory / 'baseline.json', next_baseline)
    if baseline_path is not None:
        save(baseline_path, next_baseline)
    _write_summary(directory / 'summary.md', report)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True, help='Diretório novo para esta execução.')
    parser.add_argument('--summary', type=Path)
    parser.add_argument('--baseline', type=Path, help='Arquivo persistente de linha de base histórica.')
    parser.add_argument('--max-workers', type=int, default=3)
    args = parser.parse_args()
    specs = json.loads((ROOT / 'monitor/sources.json').read_text(encoding='utf-8'))
    current = load_js(ROOT / 'data/official/legislation.js', 'officialImported')
    report = run(specs, current, args.output, max_workers=args.max_workers, baseline_path=args.baseline)
    if args.summary:
        with args.summary.open('a', encoding='utf-8') as stream:
            stream.write((args.output / 'summary.md').read_text(encoding='utf-8'))
    history = report['historySummary']
    print(f"{report['successfulComparisons']}/{report['expectedComparisons']} comparações concluídas "
          f"({report['unchangedComparisons']} sem alterações, {report['divergentComparisons']} com divergências "
          f"[estrutura: {report['structuralDivergences']}], {report['unavailableSources']} indisponíveis, "
          f"{report['extractionFailures']} falhas de extração/interpretação; "
          f"histórico [{report['baselineStatus']}]: {history['baselineEstablished']} baseline, "
          f"{history['unchangedSinceLastValid']} estáveis, "
          f"{history['changedSinceLastValid']} novas/alteradas, "
          f"{history['failedBaselinePreserved']} falhas preservadas).")
    if args.baseline is not None and not report['baselineLoaded'] and report.get('historyWarning'):
        print(f"::warning title=Linha de base histórica::{report['historyWarning']}")
    for item in report['results']:
        if item['status'] != 'compared':
            reason = item.get('reason') or item.get('evidenceFailure') or item.get('errorType') or 'motivo não registrado'
            print(f"::warning title=Fonte {item['id']} ({item['provider']})::{item['status']}: {reason}")
    # Source outages produce a partial, reviewable artifact. A programming failure
    # or a run without any valid comparison remains a failed automation.
    return exit_status(report)


if __name__ == '__main__':
    raise SystemExit(main())
