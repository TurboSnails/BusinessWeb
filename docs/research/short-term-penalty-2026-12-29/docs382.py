"""Check the PDFs after scoring. No labels go back into the strategy."""

import csv
import gzip
import json
import re
import sys
from concurrent.futures import ProcessPoolExecutor
from hashlib import sha256
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "short-term-drug-2026-12-27"))
# isort: split
import docs317


def fetch(args):
    r, cache = args
    docs317.CACHE = cache
    info = docs317.fetch(r)
    if "error" not in info:
        s = (cache / (r["id"] + ".txt")).read_text()
        info["mentionsCSRC"] = bool(
            re.search("证券监督管理委员会|证监会|证监局", s[:600])
        )
        info["term"] = bool(
            re.search(
                "行政处罚决定书"
                if r["kind"] == "A"
                else "行政处罚(?:及市场禁入)?事先(?:听证)?告知书",
                re.sub("[《》]", "", s),
            )
        )
    return info


def main(cache):
    cache.mkdir(exist_ok=True, parents=True)
    with gzip.open(HERE / "events.csv.gz", "rt") as f:
        rows = list(csv.DictReader(f))
    order = sorted(
        rows, key=lambda r: (r["kind"], sha256(r["id"].encode()).hexdigest())
    )
    with ProcessPoolExecutor(4) as pool:
        out = list(pool.map(fetch, [(r, cache) for r in order]))
    (HERE / "docs.json").write_text(
        json.dumps(out, ensure_ascii=False, indent=2) + "\n"
    )


if __name__ == "__main__":
    main(Path(sys.argv[1]))
