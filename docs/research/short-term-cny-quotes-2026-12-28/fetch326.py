"""Five-minute quarterly contract excerpts. Verify each downloaded blob at a fixed revision."""

import csv
import gzip
import hashlib
import io
import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
PREV = HERE.parent / "short-term-cny-fills-2026-12-26"
OLD = HERE.parent / "short-term-cny-spread-2026-12-26"
REPO = "Freddy-Hexas/china-futures-5min-2015-2025"
REV = "1a402721d639432875504a343e2b9ffe9508cd36"


def get(url):
    return subprocess.check_output(
        ["curl", "-fsSL", "--max-time", "35", "--retry", "2", url]
    )


def plans():
    return json.loads((OLD / "results.json").read_text())["runs"]["open"]["rows"]


def keys(w):
    return [a["contract"] + "-" + a[t] for t in ["start", "end"] for a in w["legs"]]


def main(cache):
    cache.mkdir(parents=True, exist_ok=True)
    index = json.loads(
        get(f"https://api.github.com/repos/{REPO}/git/trees/{REV}?recursive=1")
    )
    assert not index["truncated"] and index["sha"] == REV
    files = {e["path"]: e for e in index["tree"]}
    needed = {}
    for r in plans():
        for w in r["windows"].values():
            for k in keys(w):
                c, d = k.split("-")
                needed.setdefault(c, set()).add(d)

    def read(code):
        path = f"5min/CFFEX/{code[:2]}/{code}.csv"
        bars = {code + "-" + d: [] for d in sorted(needed[code])}
        if path not in files:
            return code, {"absent": True}, bars
        url = f"https://raw.githubusercontent.com/{REPO}/{REV}/{path}"
        dest = cache / Path(path).name
        if not dest.exists():
            dest.write_bytes(get(url))
        blob = dest.read_bytes()
        assert len(blob) == files[path]["size"]
        assert (
            hashlib.sha1(
                f"blob {len(blob)}\0".encode() + blob, usedforsecurity=False
            ).hexdigest()
            == files[path]["sha"]
        )
        records = csv.reader(io.StringIO(blob.decode("utf-8-sig")))
        cols = next(records)
        assert cols == [
            "datetime",
            "open",
            "high",
            "low",
            "close",
            "volume",
            "money",
            "open_interest",
        ]
        allrows = list(records)
        for row in allrows:
            assert len(row) == 8
            day = row[0][:10].replace("-", "")
            if day in needed[code]:
                bars[code + "-" + day].append(row)
        return (
            code,
            {
                "url": url,
                "sha256": hashlib.sha256(blob).hexdigest(),
                "gitBlob": files[path]["sha"],
                "rows": len(allrows),
                "first": allrows[0][0],
                "last": allrows[-1][0],
            },
            bars,
        )

    src, tape = {}, {}
    with ThreadPoolExecutor(4) as pool:
        for code, info, bars in pool.map(read, sorted(needed)):
            src[code] = info
            tape.update(bars)
    assert len(src) == 66 and len(tape) == 220
    (HERE / "sources.json").write_text(json.dumps(src, indent=2) + "\n")
    (HERE / "bars.json.gz").write_bytes(
        gzip.compress(json.dumps(tape, separators=(",", ":")).encode(), mtime=0)
    )
    print(
        "present contracts",
        sum("url" in r for r in src.values()),
        "days",
        sum(bool(v) for v in tape.values()),
    )


if __name__ == "__main__":
    main(Path(sys.argv[1]))
