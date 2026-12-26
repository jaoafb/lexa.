"""Bounded collection with immutable response evidence; no parsing or publication."""
from datetime import datetime, timezone
from hashlib import sha256
import threading
import time
from urllib.parse import urlsplit

from official_http import SourceFetchError, download_once, public_url


class JobTransport:
    def __init__(self, parent):
        self._parent = parent
        self.attempts = []

    def __call__(self, url, allowed_hosts, *, observe_response):
        return self._parent._fetch(url, allowed_hosts, observe_response=observe_response, attempts=self.attempts)


DEFAULT_HOST_INTERVALS = {'www.planalto.gov.br': 1.0}


class EvidenceTransport:
    def __init__(self, directory, *, download=download_once, sleeper=time.sleep, max_attempts=3, min_interval=0.5,
                 host_intervals=None):
        self.directory = directory
        self.download = download
        self.sleep = sleeper
        self.max_attempts = max_attempts
        self.min_interval = min_interval
        self.host_intervals = DEFAULT_HOST_INTERVALS if host_intervals is None else host_intervals
        self.attempts = []
        self._lock = threading.Lock()
        self._host_locks = {}
        self._last_request = {}

    def for_job(self):
        return JobTransport(self)

    def _pace(self, url):
        host = urlsplit(url).hostname or ''
        interval = self.host_intervals.get(host, self.min_interval)
        with self._lock:
            lock = self._host_locks.setdefault(host, threading.Lock())
        with lock:
            last = self._last_request.get(host)
            if last is not None and interval > 0:
                wait = interval - (time.monotonic() - last)
                if wait > 0:
                    self.sleep(wait)
            elif interval > 0:
                self.sleep(interval)
            self._last_request[host] = time.monotonic()

    def _fetch(self, url, allowed_hosts, *, observe_response, attempts):
        for attempt in range(1, self.max_attempts + 1):
            self._pace(url)
            item = {'url': public_url(url), 'attempt': attempt,
                    'collectedAt': datetime.now(timezone.utc).isoformat(), 'responses': []}
            attempts.append(item)
            if attempts is not self.attempts:
                with self._lock:
                    self.attempts.append(item)

            def observe(target, status, location):
                item['responses'].append({'url': public_url(target), 'status': status})
                observe_response(target, status, location)

            try:
                raw, encoding = self.download(url, allowed_hosts, observe_response=observe)
            except SourceFetchError as error:
                item.update(status='failed', reason=str(error))
                delay = error.retry_after if error.retry_after is not None else min(10, 2 ** attempt)
                if not error.retryable or attempt == self.max_attempts or delay > 30:
                    raise
                self.sleep(delay)
                continue
            except (ValueError, OSError) as error:
                item.update(status='failed', reason=type(error).__name__)
                raise
            digest = sha256(raw).hexdigest()
            with self._lock:
                self.directory.mkdir(parents=True, exist_ok=True)
                path = self.directory / (digest + '.html')
                if path.exists():
                    if path.read_bytes() != raw:
                        raise ValueError('Evidência existente não corresponde ao hash.')
                else:
                    with path.open('xb') as stream:
                        stream.write(raw)
            item.update(status='received', sha256=digest, bytes=len(raw), encoding=encoding,
                        file='originals/' + path.name)
            return raw, encoding

    def __call__(self, url, allowed_hosts, *, observe_response):
        return self._fetch(url, allowed_hosts, observe_response=observe_response, attempts=self.attempts)
