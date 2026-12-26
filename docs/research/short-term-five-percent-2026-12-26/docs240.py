"""Reproducible local text extraction, publish hashes and bounded metadata only."""

import hashlib
import re
import time
from concurrent.futures import ThreadPoolExecutor

from pypdf import PdfReader, errors

from fetch240 import CACHE, HERE, f, write
from source240 import clean, draft, source


def extract(a):
    try:
        assert re.fullmatch("finalpage/[0-9-]+/[0-9]+[.]PDF", a["path"], re.IGNORECASE)
        dest = CACHE / (a["id"] + ".txt")
        if not dest.exists():
            time.sleep(0.85)
        path = f.load(f.PDF + a["path"])
        if not dest.exists():
            pdf = PdfReader(path)
            dest.write_text("\n".join(clean(p.extract_text()) for p in pdf.pages))
        return {
            "id": a["id"],
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
            "chars": len(dest.read_text()),
        }
    except (OSError, ValueError, errors.PyPdfError) as ex:
        print(a["id"], str(ex), flush=True)
        return {"id": a["id"], "sha256": None, "chars": 0}


if __name__ == "__main__":
    ready = (HERE / "titles.json.gz").exists()
    rows = source()[0] if ready else draft()
    with ThreadPoolExecutor(max_workers=4) as pool:
        checks = list(pool.map(extract, rows))
    print(len(checks), sum(r["chars"] > 100 for r in checks))
    if ready:
        write(HERE / "documents.json.gz", checks)
