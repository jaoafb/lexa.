from pathlib import Path
from tempfile import TemporaryDirectory
import json
import unittest

from collection_transport import EvidenceTransport
from daily_collection import exit_status, run
from official_http import SourceFetchError
from official_html import ARTICLE_RANGE, parse_html
from camara_sources import CAMARA_IDS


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
        self.assertEqual(camara_ids, set(CAMARA_IDS))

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
