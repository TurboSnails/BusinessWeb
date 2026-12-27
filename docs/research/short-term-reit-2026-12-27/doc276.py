"""Extract candidate record dates and cash amounts from first three PDF pages."""

import json
import logging
import re
import sys
from pathlib import Path

from fetch276 import notes, universe
from pypdf import PdfReader

logging.getLogger("pypdf").setLevel(logging.ERROR)


def main(cache):
    for c in universe((cache / "list").read_bytes()):
        for r in notes(json.loads((cache / (c + "-verified")).read_bytes())):
            k = r["ID"]
            dest = cache / (k + ".txt")
            p = cache / (k + ".pdf")
            if dest.exists() or not p.exists():
                continue
            b = p.read_bytes()
            text = (
                "".join(x.extract_text() for x in PdfReader(p).pages[:3])
                if b.startswith(b"%PDF")
                else b.decode()
            )
            dest.write_text(
                re.sub(r"\s+", "", text).replace("（", "(").replace("）", ")")
            )


if __name__ == "__main__":
    main(Path(sys.argv[1]))
