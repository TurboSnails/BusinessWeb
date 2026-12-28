"""Extract same-contract intraday quotes, verified against a pinned archive."""

import csv
import gzip
import hashlib
import io
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

P = Path(__file__).resolve().parent
A = P.parent
sys.path[:0] = [
    str(A / "short-term-cny-quotes-2026-12-28"),
    str(A / "short-term-basis-carry-2026-12-27"),
]
from fetch326 import REPO, REV, get
from study278 import SYMBOLS, source


def select(days, f):
    result = []
    for symbol in SYMBOLS:
        codes = sorted(c for c in f if c.startswith(symbol))
        for i, d in enumerate(days[:-1]):
            if (
                d < ("20220906" if symbol == "IM" else "20190422")
                or days[i + 1] > "20250630"
            ):
                continue
            prev = days[i - 1]
            choices = [c for c in codes if c[2:] > d[2:6] and prev in f[c]]
            c = min(choices, key=lambda c: (-f[c][prev]["volume"], c))
            result.append((prev, d, days[i + 1], c, f[c][prev]["volume"] >= 1000))
    return result


def main(cache):
    _, days, _, _, f, _, _ = source()
    needs = {}
    for _, d, n, c, ok in select(days, f):
        if ok:
            needs.setdefault(c, set()).update([d, n])
    index = json.loads(
        get(f"https://api.github.com/repos/{REPO}/git/trees/{REV}?recursive=1")
    )
    assert index["sha"] == REV and not index["truncated"]
    files = {e["path"]: e["sha"] for e in index["tree"]}
    cache.mkdir(exist_ok=True, parents=True)

    def read(c):
        path = f"5min/CFFEX/{c[:2]}/{c}.csv"
        url = f"https://raw.githubusercontent.com/{REPO}/{REV}/{path}"
        file = cache / (c + ".csv")
        if not file.exists():
            file.write_bytes(get(url))
        raw = file.read_bytes()
        assert (
            hashlib.sha1(
                f"blob {len(raw)}\0".encode() + raw, usedforsecurity=False
            ).hexdigest()
            == files[path]
        )
        bars = {}
        for row in csv.reader(io.StringIO(raw.decode("utf-8-sig"))):
            d = row[0][:10].replace("-", "")
            if d in needs[c] and row[0][11:16] in ["14:55", "09:30", "09:35"]:
                bars.setdefault(c + "-" + d, {})[row[0][11:16]] = row[1:7]
        return c, {"url": url, "sha256": hashlib.sha256(raw).hexdigest()}, bars

    sources = {}
    bars = {}
    with ThreadPoolExecutor(4) as pool:
        for c, r, b in pool.map(read, sorted(needs)):
            sources[c] = r
            bars.update(b)
    (P / "sources.json").write_text(json.dumps(sources, indent=2) + "\n")
    (P / "bars.json.gz").write_bytes(
        gzip.compress(json.dumps(bars, separators=(",", ":")).encode(), mtime=0)
    )
    print(len(needs), sum(map(len, needs.values())), len(bars))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
