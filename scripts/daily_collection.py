"""Daily read-only comparison against the published corpus, with partial results."""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
import json
from pathlib import Path

from collection_transport import EvidenceTransport
from camara_sources import CAMARA_IDS
from pilot_official_sources import ROOT, load_js, probe

EXTRACTION_FAILURE_STATUSES = {
    'invalid_document', 'conversion_failed', 'comparison_failed', 'evidence_failed', 'internal_error'
}


def save(path, value):
    temporary = path.with_suffix('.tmp')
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


def _summarize(report):
    results = report['results']
    compared = [item for item in results if item['status'] == 'compared']
    report['complete'] = len(compared) == report['expectedComparisons'] and report['expectedComparisons'] > 0
    report['successfulComparisons'] = len(compared)
    report['unchangedComparisons'] = sum(len(item.get('differences', [])) == 0 for item in compared)
    report['divergentComparisons'] = sum(len(item.get('differences', [])) > 0 for item in compared)
    report['unavailableSources'] = sum(item['status'] == 'transfer_failed' for item in results)
    report['extractionFailures'] = sum(item['status'] in EXTRACTION_FAILURE_STATUSES for item in results)
    report['availabilityFailures'] = sum(item['status'] != 'compared' for item in results)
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
    lines = [
        '# Conferência diária',
        '',
        f"- Data da coleta (UTC): `{report['checkedAt']}`",
        f"- Total de legislações monitoradas: **{report['expectedComparisons']}**",
        f"- Comparações concluídas: **{report['successfulComparisons']}**",
        f"- Textos sem alterações: **{report['unchangedComparisons']}**",
        f"- Divergências identificadas: **{report['divergentComparisons']}**",
        f"- Fontes indisponíveis: **{report['unavailableSources']}**",
        f"- Falhas de extração/interpretação: **{report['extractionFailures']}**",
        '',
        'Diferenças contra a edição do Lexa, não necessariamente alterações surgidas hoje. '
        'Nenhuma fonte é substituída ou homologada automaticamente.',
        '',
    ]
    if report['failures']:
        lines += ['## Falhas registradas', '', '| Coleção | Fonte | Estado | Motivo |', '| --- | --- | --- | --- |']
        for failure in report['failures']:
            reason = str(failure['reason']).replace('|', '\\|').replace('\n', ' ')
            lines.append(f"| {failure['id']} | {failure['provider']} | {failure['status']} | {reason} |")
        lines.append('')
    lines += [
        '## Resultado por legislação',
        '',
        '| Coleção | Fonte | Resultado | Diferenças | URL consultada | SHA-256 (bruto) | SHA-256 (semântico) |',
        '| --- | --- | --- | ---: | --- | --- | --- |',
    ]
    for item in report['results']:
        count = str(len(item['differences'])) if item['status'] == 'compared' else '—'
        urls = ', '.join(_result_urls(item)) or '—'
        raw_hashes, semantic = _result_hashes(item)
        raw_col = ', '.join(f'`{h[:12]}`' for h in raw_hashes) or '—'
        sem_col = f'`{semantic[:12]}`' if semantic else '—'
        lines.append(f"| {item['id']} | {item['provider']} | {item['status']} | {count} | {urls} | {raw_col} | {sem_col} |")
    lines += [
        '',
        'HTMLs recebidos e metadados de tentativas estão no artefato. '
        'Falhas não significam ausência de alterações. Resultados parciais exigem atenção.',
    ]
    path.write_text('\n'.join(lines) + '\n', encoding='utf-8')


def run(specs, current, directory, *, compare=probe, transport=None, max_workers=3):
    # Never overwrite a previous run. Each directory is an independent evidence set.
    directory.mkdir(parents=True, exist_ok=False)
    transport = transport or EvidenceTransport(directory / 'originals')
    checked = datetime.now(timezone.utc).isoformat(timespec='seconds')
    daily_specs = [spec for spec in specs if spec.get('daily_camara', True)]
    jobs = [(spec, spec.get('daily_provider', 'camara')) for spec in daily_specs]
    unknown = sorted({spec['id'] for spec, provider in jobs if provider == 'camara'} - set(CAMARA_IDS))
    if unknown:
        raise ValueError('Legislações sem fonte diária da Câmara: ' + ', '.join(unknown))
    report = {
        'schemaVersion': 2,
        'checkedAt': checked,
        'complete': False,
        'comparisonBasis': 'published_corpus_not_previous_run',
        'expectedComparisons': len(jobs),
        'successfulComparisons': 0,
        'unchangedComparisons': 0,
        'divergentComparisons': 0,
        'unavailableSources': 0,
        'extractionFailures': 0,
        'availabilityFailures': 0,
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

    report['results'] = [by_id[s['id']] for s, _ in jobs]
    _summarize(report)
    save(directory / 'report.json', report)
    _write_summary(directory / 'summary.md', report)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True, help='Diretório novo para esta execução.')
    parser.add_argument('--summary', type=Path)
    parser.add_argument('--max-workers', type=int, default=3)
    args = parser.parse_args()
    specs = json.loads((ROOT / 'monitor/sources.json').read_text(encoding='utf-8'))
    current = load_js(ROOT / 'data/official/legislation.js', 'officialImported')
    report = run(specs, current, args.output, max_workers=args.max_workers)
    if args.summary:
        with args.summary.open('a', encoding='utf-8') as stream:
            stream.write((args.output / 'summary.md').read_text(encoding='utf-8'))
    print(f"{report['successfulComparisons']}/{report['expectedComparisons']} comparações concluídas "
          f"({report['unchangedComparisons']} sem alterações, {report['divergentComparisons']} com divergências, "
          f"{report['unavailableSources']} indisponíveis, {report['extractionFailures']} falhas de extração/interpretação).")
    for item in report['results']:
        if item['status'] != 'compared':
            reason = item.get('reason') or item.get('evidenceFailure') or item.get('errorType') or 'motivo não registrado'
            print(f"::warning title=Fonte {item['id']} ({item['provider']})::{item['status']}: {reason}")
    # Source outages produce a partial, reviewable artifact. A programming failure
    # or a run without any valid comparison remains a failed automation.
    return exit_status(report)


if __name__ == '__main__':
    raise SystemExit(main())
