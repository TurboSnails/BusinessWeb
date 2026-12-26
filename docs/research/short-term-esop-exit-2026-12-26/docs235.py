"""Archive deterministic document checks without using the PDF labels as signals."""

import hashlib
import logging
import re
import time
from concurrent.futures import ThreadPoolExecutor

import pandas as pd

from fetch235 import CACHE, HERE, f, write
from source235 import clean, sample, source

logging.getLogger("pypdf").setLevel(logging.ERROR)


def get(r):
    from pypdf import PdfReader

    file = CACHE / (r["id"] + ".txt")
    if file.exists():
        return
    assert re.fullmatch(r"finalpage/[0-9-]+/[0-9]+\.PDF", r["path"], re.IGNORECASE)
    time.sleep(0.9)
    p = f.load(f.PDF + r["path"])
    pdf = PdfReader(p)
    text = "\n".join(a.extract_text() for a in pdf.pages[:10])
    file.write_text(clean(text))


def check(r):
    path = CACHE / r["path"].split("/")[-1].lower()
    txt = CACHE / (r["id"] + ".txt")
    t = txt.read_text() if txt.exists() else ""
    return {
        "id": r["id"],
        "code": r["code"],
        "date": r["date"],
        "group": r["group"],
        "path": r["path"],
        "sha256": hashlib.sha256(path.read_bytes()).hexdigest()
        if path.exists()
        else "",
        "chars": len(t),
    }


def main():
    targets = {r["id"]: r for r in sample(source()[0])}
    events = pd.read_csv(HERE / "events.csv.gz", dtype={"id": str, "code": str})
    additional = set(events[events.V].id)
    targets.update({r["id"]: r for r in source()[0] if r["id"] in additional})
    assert not additional - set(targets)
    with ThreadPoolExecutor(max_workers=4) as pool:
        jobs = [pool.submit(get, r) for r in targets.values()]
        for job in jobs:
            if job.exception():
                print(job.exception())
    write(HERE / "documents.json.gz", [check(r) for k, r in sorted(targets.items())])


if __name__ == "__main__":
    main()
