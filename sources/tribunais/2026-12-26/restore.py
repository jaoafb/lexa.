#!/usr/bin/env python3
"""Restore exact official tribunal source bytes, verifying every SHA-256."""
import argparse
import hashlib
import io
import json
import pathlib
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent


def verified(data, evidence):
    if len(data) != evidence['bytes'] or hashlib.sha256(data).hexdigest() != evidence['sha256']:
        raise ValueError(f"Integrity mismatch: {evidence['name']}")
    return data


def restore(output):
    manifest = json.loads((ROOT / 'manifest.json').read_text(encoding='utf-8'))
    output.mkdir(parents=True, exist_ok=True)
    for source in manifest['files']:
        storage = source['storage']
        parts = [verified((ROOT / part['name']).read_bytes(), part) for part in storage['parts']]
        data = b''.join(parts)
        if storage['format'] == 'zip':
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                data = archive.read(source['name'])
        data = verified(data, source)
        path = output / source['name']
        if path.exists():
            verified(path.read_bytes(), source)
        else:
            path.write_bytes(data)
        print(f"OK {source['name']} {source['sha256']}")


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=pathlib.Path)
    restore(parser.parse_args().output)
