"""PDFium text / pypdf bookmark adapter for reproducible STJ extraction.

Validation used pypdfium2==5.13.0 and pypdf==6.21.4.
"""
import types

import pypdfium2
from pypdf import PdfReader


class Document:
    def __init__(self, path):
        self.reader = PdfReader(path)
        self.doc = pypdfium2.PdfDocument(path)

    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.doc.close()
        self.reader.close()

    def __len__(self):
        return len(self.doc)

    def get_toc(self):
        def flatten(items, level=1):
            for item in items:
                if isinstance(item, list):
                    yield from flatten(item, level + 1)
                else:
                    yield level, item.title, self.reader.get_destination_page_number(item) + 1
        return list(flatten(self.reader.outline))

    def __getitem__(self, index):
        def get_text(_mode):
            page = self.doc[index]
            textpage = page.get_textpage()
            try:
                return textpage.get_text_range().replace('\r\n', '\n')
            finally:
                textpage.close()
                page.close()
        return types.SimpleNamespace(get_text=get_text)
