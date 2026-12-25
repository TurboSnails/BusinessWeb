"""Inspect original unique-issuer assignments before trading returns."""

import re
import sys
from concurrent.futures import ThreadPoolExecutor
from time import sleep

from audit209 import HERE, check, f, write
from events209 import load


def main():
    import pymupdf

    rows = load()
    rows = rows[
        rows.status.isin(["ok", "prelisting", "wrong_pdf"]) & rows.method.eq("unique")
    ]
    assert len(rows) == 208
    jobs = {}
    with ThreadPoolExecutor(3) as pool:
        for r in rows.itertuples():
            if not (f.CACHE / r.path.split("/")[-1].lower()).exists():
                sleep(0.4)
            jobs[r.id] = pool.submit(f.load, f.PDF + r.path)
    output = []
    for r in rows.itertuples():
        try:
            p = jobs[r.id].result()
            item = check(r)
            with pymupdf.open(p) as doc:
                text = re.sub(r"\s+", "", "".join(page.get_text() for page in doc))
            item["codes"] = sorted(set(re.findall(r"(?<!\d)(1[12]\d{4})(?!\d)", text)))
            if not item["found"]:
                print("check", r.id, r.code, item["codes"], r.title, flush=True)
        except (OSError, ValueError) as exc:
            print("missing", r.id, exc, flush=True)
            item = {"id": r.id, "code": r.code, "path": r.path, "error": True}
        output.append(item)
    write(HERE / "unique.json", output)


if __name__ == "__main__":
    if len(sys.argv) > 1:
        sys.path.append(sys.argv[1])
    main()
