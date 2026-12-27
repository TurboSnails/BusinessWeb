"""Download the predetermined sample and separately archive six context documents. No text in archived metadata."""

import csv
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "short-term-drug-2026-12-27"))
import docs317


def fetch(cache):
    docs317.CACHE = cache
    cache.mkdir(exist_ok=True, parents=True)
    with (HERE / "sample.csv").open() as f:
        rows = list(csv.DictReader(f))
    with ThreadPoolExecutor(4) as pool:
        z = list(pool.map(docs317.fetch, rows))
    (HERE / "docs.json").write_text(json.dumps(z, indent=2, ensure_ascii=False) + "\n")
    print(len(z), sum(bool(q.get("codeFound")) for q in z))
    context_ids = {
        "1210399626",
        "1207302349",
        "1210417764",
        "1210429053",
        "1207310091",
        "1207307300",
    }
    extra = []
    for group in json.loads((HERE / "context.json").read_text()):
        for stamp, doc, title, path in group["titles"]:
            if doc in context_ids:
                extra.append(
                    docs317.fetch(
                        {
                            "code": group["params"]["stock"][:6],
                            "id": doc,
                            "kind": "context",
                            "title": title,
                            "path": path,
                            "date": stamp[:10],
                        }
                    )
                )
    assert {r["id"] for r in extra} == context_ids
    (HERE / "case-docs.json").write_text(
        json.dumps(extra, ensure_ascii=False, indent=2) + "\n"
    )


if __name__ == "__main__":
    fetch(Path(sys.argv[1]))
