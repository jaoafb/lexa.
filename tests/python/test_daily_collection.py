from pathlib import Path
from tempfile import TemporaryDirectory
import json
import unittest

from camara_comparison import classify_diagnostic_category, summarize_diagnostics
from camara_sources import CAMARA_IDS, CAMARA_PATHS
from collection_transport import EvidenceTransport
from daily_collection import exit_status, run
from official_http import SourceFetchError
from official_html import ARTICLE_RANGE, parse_html


class DailyCollectionTests(unittest.TestCase):
    def test_evidence_transport_preserves_exact_bytes_by_hash(self):
        responses = [SourceFetchError('temporário', retryable=True), (b'<html>Lei</html>', 'utf-8')]

        def download(url, allowed, *, observe_response):
            value = responses.pop(0)
            observe_response(url, 503 if isinstance(value, Exception) else 200, None)
            if isinstance(value, Exception):
                raise value
            return value

        with TemporaryDirectory() as temporary:
            pauses = []
            transport = EvidenceTransport(Path(temporary), download=download, sleeper=pauses.append, min_interval=0.5)
            raw, encoding = transport('https://example.test/lei', {'example.test'}, observe_response=lambda *_: None)
            self.assertEqual((raw, encoding), (b'<html>Lei</html>', 'utf-8'))
            self.assertEqual([item['status'] for item in transport.attempts], ['failed', 'received'])
            evidence = Path(temporary, transport.attempts[-1]['file'].removeprefix('originals/'))
            self.assertEqual(evidence.read_bytes(), raw)
            self.assertEqual(len(pauses), 3)
            self.assertEqual(pauses[1], 2)

    def test_partial_failure_preserves_other_results_and_never_changes_corpus(self):
        specs = [{'id': 'civil'}, {'id': 'penal'}, {'id': 'cpc'}, {'id': 'cdc'}]
        current = {s['id']: {'unchanged': True} for s in specs}
        snapshot = repr(current)

        class Transport:
            attempts = []

        def compare(spec, corpus, provider, checked, downloader):
            self.assertIs(corpus, current[spec['id']])
            if spec['id'] == 'civil':
                raise RuntimeError('parser failure')
            if spec['id'] == 'penal':
                return {'id': 'penal', 'status': 'transfer_failed', 'reason': 'HTTP 503'}
            if spec['id'] == 'cpc':
                return {'id': 'cpc', 'status': 'compared', 'differences': [{'articleId': '1'}],
                        'semanticSha256': 'abc123def456',
                        'resources': [{'requestedUrl': 'https://example.test/cpc', 'rawSha256': '111222333444',
                                       'responses': [{'url': 'https://example.test/cpc', 'status': 200}]}]}
            return {'id': 'cdc', 'status': 'compared', 'differences': [],
                    'semanticSha256': 'fffeee000111',
                    'resources': [{'requestedUrl': 'https://example.test/cdc', 'rawSha256': '555666777888',
                                   'responses': [{'url': 'https://example.test/cdc', 'status': 200}]}]}

        with TemporaryDirectory() as temporary:
            directory = Path(temporary, 'run')
            report = run(specs, current, directory, compare=compare, transport=Transport(), max_workers=2)
            self.assertFalse(report['complete'])
            self.assertEqual(report['expectedComparisons'], 4)
            self.assertEqual(report['successfulComparisons'], 2)
            self.assertEqual(report['unchangedComparisons'], 1)
            self.assertEqual(report['divergentComparisons'], 1)
            self.assertEqual(report['unavailableSources'], 1)
            self.assertEqual(report['extractionFailures'], 1)
            self.assertEqual([r['id'] for r in report['results']], ['civil', 'penal', 'cpc', 'cdc'])
            self.assertEqual([f['id'] for f in report['failures']], ['civil', 'penal'])
            self.assertEqual(report['results'][0]['status'], 'internal_error')
            summary = (directory / 'summary.md').read_text(encoding='utf-8')
            self.assertIn('HTTP 503', summary)
            self.assertIn('https://example.test/cpc', summary)
            self.assertIn('abc123def456', summary)
            self.assertTrue((directory / 'report.json').is_file())
            self.assertEqual(repr(current), snapshot)

    def test_job_transport_isolates_attempts_across_concurrent_jobs(self):
        def download(url, allowed, *, observe_response):
            observe_response(url, 200, None)
            return url.encode('utf-8'), 'utf-8'

        with TemporaryDirectory() as temporary:
            transport = EvidenceTransport(Path(temporary), download=download, sleeper=lambda *_: None, min_interval=0)
            j1, j2 = transport.for_job(), transport.for_job()
            j1('https://example.test/a', {'example.test'}, observe_response=lambda *_: None)
            j2('https://example.test/b', {'example.test'}, observe_response=lambda *_: None)
            self.assertEqual([a['url'] for a in j1.attempts], ['https://example.test/a'])
            self.assertEqual([a['url'] for a in j2.attempts], ['https://example.test/b'])
            self.assertEqual(len(transport.attempts), 2)

    def test_daily_source_map_covers_all_117_published_legislations(self):
        from pilot_official_sources import ROOT

        specs = json.loads((ROOT / 'monitor/sources.json').read_text(encoding='utf-8'))
        self.assertEqual(len(specs), 117)
        daily_specs = [spec for spec in specs if spec.get('daily_camara', True)]
        self.assertEqual(len(daily_specs), 117)
        camara_ids = {spec['id'] for spec in daily_specs if spec.get('daily_provider', 'camara') == 'camara'}
        planalto_ids = {spec['id'] for spec in daily_specs if spec.get('daily_provider') == 'planalto'}
        self.assertEqual(camara_ids, set(CAMARA_IDS))
        self.assertEqual(len(camara_ids), 101)
        self.assertEqual(len(planalto_ids), 16)
        self.assertTrue(camara_ids.isdisjoint(planalto_ids))
        for law_id, paths in CAMARA_PATHS.items():
            for path in paths:
                self.assertNotIn('publicacaooriginal', path, f'{law_id} não deve usar publicacaooriginal')

    def test_structure_only_divergence_is_not_counted_as_unchanged(self):
        specs = [{'id': 'refugiados', 'daily_provider': 'planalto'}]
        current = {'refugiados': {'unchanged': True}}

        class Transport:
            attempts = []

        def compare(spec, corpus, provider, checked, downloader):
            return {
                'id': spec['id'],
                'status': 'compared',
                'differences': [],
                'structureDiffers': True,
                'semanticSha256': 'hash-struct-1',
                'resources': [{'requestedUrl': 'https://example.test/refugiados', 'rawSha256': 'raw-1',
                               'responses': [{'url': 'https://example.test/refugiados', 'status': 200}]}],
            }

        with TemporaryDirectory() as temporary:
            report = run(specs, current, Path(temporary, 'run'), compare=compare, transport=Transport(), max_workers=1)
            self.assertTrue(report['complete'])
            self.assertEqual(report['unchangedComparisons'], 0)
            self.assertEqual(report['divergentComparisons'], 1)
            self.assertEqual(report['structuralDivergences'], 1)
            self.assertEqual(report['structureOnlyDivergences'], 1)
            self.assertEqual(report['diagnosticSummary']['structural'], {'occurrences': 1, 'laws': 1})

    def test_diagnostic_categories_classify_all_six_types(self):
        def version(text):
            return {'title': None, 'paragraphs': [{'runs': [{'text': text, 'deleted': False}]}]}

        diffs = [
            {'articleId': '1', 'kind': 'published_future_effect', 'before': None, 'after': version('Art. 1º Nova lei.')},
            {'articleId': '2', 'kind': 'editorial_representation', 'before': version('Art. 2º A.'), 'after': version('Art. 2° A.')},
            {'articleId': '3', 'kind': 'text_review', 'before': version('Art. 3º Texto. (Redação dada pela Lei nº 1, de 2020)'),
             'after': version('Art. 3° Texto.')},
            {'articleId': '4', 'kind': 'historical_difference', 'before': version('Art. 4º A.'), 'after': version('Art. 4º A.')},
            {'articleId': '5', 'kind': 'text_review', 'before': version('Art. 5º objetivo precípuo.'),
             'after': version('Art. 5º objetivoprecípuo.')},
            {'articleId': '6', 'kind': 'text_review', 'before': version('Art. 6º Redação antiga.'),
             'after': version('Art. 6º Redação diferente.')},
            {'articleId': '7', 'kind': 'unmatched', 'before': version('Art. 7º Antigo.'), 'after': None},
            {'articleId': '8', 'kind': 'unmatched', 'before': None, 'after': version('Art. 8º Novo.')},
            {'articleId': '9', 'kind': 'text_review', 'before': version('Art. 9º Texto ativo.'),
             'after': version('Art. 9º (Revogado pela Lei nº 2, de 2024)')},
        ]
        self.assertEqual(
            [classify_diagnostic_category(d) for d in diffs],
            [
                'substantive_legal',
                'editorial_formatting',
                'editorial_formatting',
                'historical',
                'extraction_inconsistency',
                'human_review_required',
                'human_review_required',
                'substantive_legal',
                'substantive_legal',
            ],
        )
        summary = summarize_diagnostics(diffs, structure_differs=True)
        self.assertEqual(summary, {
            'substantive_legal': 3,
            'editorial_formatting': 2,
            'historical': 1,
            'structural': 1,
            'extraction_inconsistency': 1,
            'human_review_required': 2,
        })

    def test_historical_baseline_cycle_and_recovery_after_partial_failure(self):
        specs = [{'id': 'civil'}, {'id': 'cpc'}]
        current = {s['id']: {'unchanged': True} for s in specs}

        class Transport:
            attempts = []

        def make_diff(article_id, text):
            return {
                'articleId': article_id,
                'kind': 'text_review',
                'before': {'title': None, 'paragraphs': [{'runs': [{'text': f'Art. {article_id}º Lexa.', 'deleted': False}]}]},
                'after': {'title': None, 'paragraphs': [{'runs': [{'text': text, 'deleted': False}]}]},
            }

        def make_compare(mode):
            def compare(spec, corpus, provider, checked, downloader):
                if mode == 'partial_failure' and spec['id'] == 'cpc':
                    return {'id': 'cpc', 'status': 'transfer_failed', 'reason': 'HTTP 503'}
                if spec['id'] == 'civil':
                    official_articles = {'1': 'art-1-v1', '2': 'art-2-v1'}
                    official_struct = 'civil-struct-1'
                    sem = 'civil-sem-1'
                    diffs = [make_diff('1', 'Art. 1º Oficial.')]
                    struct_differs = False
                    if mode == 'corpus_changed_only':
                        # Lexa published corpus changed completely, but official source is identical.
                        diffs = []
                        struct_differs = True
                    elif mode == 'official_changed':
                        official_articles = {'2': 'art-2-v2', '3': 'art-3-v1'}
                        official_struct = 'civil-struct-2'
                        sem = 'civil-sem-2'
                        diffs = [make_diff('2', 'Art. 2º Novo oficial.')]
                    return {
                        'id': 'civil',
                        'status': 'compared',
                        'differences': diffs,
                        'structureDiffers': struct_differs,
                        'semanticSha256': sem,
                        'officialArticleDigests': official_articles,
                        'officialStructureSha256': official_struct,
                        'resources': [],
                    }
                return {
                    'id': 'cpc',
                    'status': 'compared',
                    'differences': [make_diff('10', 'Art. 10º Oficial.')],
                    'structureDiffers': False,
                    'semanticSha256': 'cpc-sem-1',
                    'officialArticleDigests': {'10': 'art-10-v1'},
                    'officialStructureSha256': 'cpc-struct-1',
                    'resources': [],
                }
            return compare

        with TemporaryDirectory() as temporary:
            baseline = Path(temporary, 'state', 'baseline.json')
            r1 = run(specs, current, Path(temporary, 'r1'), compare=make_compare('initial'),
                     transport=Transport(), max_workers=1, baseline_path=baseline)
            self.assertFalse(r1['baselineLoaded'])
            self.assertEqual(r1['baselineStatus'], 'missing_or_lost')
            self.assertIsNotNone(r1['historyWarning'])
            self.assertEqual(r1['historySummary']['baselineEstablished'], 2)
            self.assertEqual(r1['unapprovedDivergences'], 2)
            self.assertTrue(all(x['history']['unapprovedCorpusDivergence'] for x in r1['results']))
            self.assertNotIn('officialArticleDigests', r1['results'][0])
            self.assertEqual(r1['results'][0]['officialArticleCount'], 2)

            # Corpus changed (differences cleared, structureDiffers flipped), official source unchanged:
            # monitoring history MUST stay unchanged_since_last_valid with zero false alerts.
            r2 = run(specs, current, Path(temporary, 'r2'), compare=make_compare('corpus_changed_only'),
                     transport=Transport(), max_workers=1, baseline_path=baseline)
            self.assertTrue(r2['baselineLoaded'])
            self.assertEqual(r2['baselineStatus'], 'restored')
            self.assertIsNone(r2['historyWarning'])
            self.assertEqual(r2['historySummary']['unchangedSinceLastValid'], 2)
            self.assertEqual(r2['historySummary']['changedSinceLastValid'], 0)
            self.assertEqual(r2['structureOnlyDivergences'], 1)
            self.assertEqual(r2['unapprovedDivergences'], 2)
            self.assertEqual(r2['results'][0]['history']['status'], 'unchanged_since_last_valid')
            self.assertTrue(r2['results'][0]['history']['unapprovedCorpusDivergence'])

            r3 = run(specs, current, Path(temporary, 'r3'), compare=make_compare('partial_failure'),
                     transport=Transport(), max_workers=1, baseline_path=baseline)
            self.assertFalse(r3['complete'])
            self.assertEqual(r3['historySummary']['failedBaselinePreserved'], 1)
            self.assertEqual(r3['results'][1]['history']['status'], 'check_failed_baseline_preserved')
            saved = json.loads(baseline.read_text(encoding='utf-8'))
            self.assertEqual(saved['schemaVersion'], 2)
            self.assertEqual(saved['entries']['cpc']['semanticSha256'], 'cpc-sem-1')
            self.assertEqual(saved['entries']['cpc']['officialArticleDigests'], {'10': 'art-10-v1'})

            r4 = run(specs, current, Path(temporary, 'r4'), compare=make_compare('official_changed'),
                     transport=Transport(), max_workers=1, baseline_path=baseline)
            self.assertTrue(r4['complete'])
            self.assertEqual(r4['historySummary']['changedSinceLastValid'], 1)
            self.assertEqual(r4['historySummary']['unchangedSinceLastValid'], 1)
            civil_hist = r4['results'][0]['history']
            self.assertEqual(civil_hist['status'], 'changed_since_last_valid')
            self.assertEqual(civil_hist['addedArticles'], ['3'])
            self.assertEqual(civil_hist['modifiedArticles'], ['2'])
            self.assertEqual(civil_hist['removedArticles'], ['1'])
            self.assertTrue(civil_hist['officialStructureChanged'])
            self.assertTrue(civil_hist['semanticChanged'])
            self.assertEqual(r4['results'][1]['history']['status'], 'unchanged_since_last_valid')

    def test_missing_or_corrupt_baseline_signals_history_loss(self):
        specs = [{'id': 'civil'}]
        current = {'civil': {'unchanged': True}}

        class Transport:
            attempts = []

        def compare(spec, corpus, provider, checked, downloader):
            return {
                'id': 'civil',
                'status': 'compared',
                'differences': [],
                'structureDiffers': False,
                'semanticSha256': 'sem-1',
                'officialArticleDigests': {'1': 'd-1'},
                'officialStructureSha256': 'st-1',
                'resources': [],
            }

        with TemporaryDirectory() as temporary:
            missing = Path(temporary, 'missing.json')
            r_missing = run(specs, current, Path(temporary, 'run-missing'), compare=compare,
                            transport=Transport(), max_workers=1, baseline_path=missing)
            self.assertFalse(r_missing['baselineLoaded'])
            self.assertEqual(r_missing['baselineStatus'], 'missing_or_lost')
            self.assertIn('NÃO equivale a ausência de alterações', r_missing['historyWarning'])
            self.assertEqual(r_missing['historySummary']['unchangedSinceLastValid'], 0)
            self.assertEqual(r_missing['historySummary']['baselineEstablished'], 1)
            summary_missing = (Path(temporary, 'run-missing') / 'summary.md').read_text(encoding='utf-8')
            self.assertIn('> **Atenção:**', summary_missing)

            corrupt = Path(temporary, 'corrupt.json')
            corrupt.write_text('{not valid json', encoding='utf-8')
            r_corrupt = run(specs, current, Path(temporary, 'run-corrupt'), compare=compare,
                            transport=Transport(), max_workers=1, baseline_path=corrupt)
            self.assertFalse(r_corrupt['baselineLoaded'])
            self.assertEqual(r_corrupt['baselineStatus'], 'corrupt_or_incompatible')
            self.assertIn('corrompida ou incompatível', r_corrupt['historyWarning'])
            self.assertEqual(r_corrupt['historySummary']['unchangedSinceLastValid'], 0)

            legacy = Path(temporary, 'legacy.json')
            legacy.write_text(json.dumps({'schemaVersion': 1, 'entries': {}}), encoding='utf-8')
            r_legacy = run(specs, current, Path(temporary, 'run-legacy'), compare=compare,
                           transport=Transport(), max_workers=1, baseline_path=legacy)
            self.assertFalse(r_legacy['baselineLoaded'])
            self.assertEqual(r_legacy['baselineStatus'], 'corrupt_or_incompatible')
            self.assertEqual(r_legacy['historySummary']['baselineEstablished'], 1)

    def test_dir_block_boundary_and_pair_revocation_range_regressions(self):
        doc = parse_html(b'<p>"Texto citado."</DIR>&nbsp;&nbsp;Art. 33. Nova norma.</p>', 'utf-8')
        texts = [''.join(r['text'] for r in b).strip() for b in doc['blocks']]
        self.assertEqual(texts, ['"Texto citado."', 'Art. 33. Nova norma.'])
        self.assertIsNotNone(ARTICLE_RANGE.match('Art. 458 e 459 (Revogados pela Lei nº 8.236, de 20/9/1991)'))
        self.assertIsNotNone(ARTICLE_RANGE.match('Arts. 116 e 117. (Revogados pela Medida Provisória nº 1.089)'))
        self.assertIsNone(ARTICLE_RANGE.match('Art. 1 e 2 desta Lei tratam do tema.'))

    def test_existing_run_directory_is_never_overwritten(self):
        with TemporaryDirectory() as temporary:
            directory = Path(temporary, 'existing')
            directory.mkdir()
            with self.assertRaises(FileExistsError):
                run([], {}, directory)

    def test_only_complete_daily_coverage_has_success_exit_status(self):
        report = {'complete': False, 'successfulComparisons': 1, 'expectedComparisons': 2, 'results': [
            {'id': 'civil', 'provider': 'planalto', 'status': 'transfer_failed'},
            {'id': 'civil', 'provider': 'camara', 'status': 'compared'},
        ]}
        self.assertEqual(exit_status(report), 1)
        report['complete'] = True
        report['successfulComparisons'] = 2
        report['results'][0]['status'] = 'compared'
        self.assertEqual(exit_status(report), 0)


if __name__ == '__main__':
    unittest.main()
