"""Pick the contract using only the previous session's official data."""

import csv
import gzip
import hashlib
import io
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

P = Path(__file__).resolve().parent
sys.path.insert(0, str(P.parent / "short-term-cny-quotes-2026-12-28"))
# isort: split
import itertools

from fetch326 import REPO, REV, get
from quotes326 import DAILY


def select():
    days = {}
    with gzip.open(DAILY, "rt") as f:
        for r in csv.DictReader(f):
            if "20190415" <= r["day"] <= "20250630":
                days.setdefault(r["day"], {})[r["code"]] = r
    out = {}
    cal = sorted(days)
    for prev, d in itertools.pairwise(cal):
        if d < "20190422":
            continue
        for prefix, k in [("IF", 300), ("IC", 200)]:
            a = [
                (c, r)
                for c, r in days[prev].items()
                if c.startswith(prefix) and c[2:] > d[2:6]
            ]
            c, r = min(a, key=lambda p: (-int(p[1]["volume"]), p[0]))
            assert c in days[d] and len(c) == 6
            out[c + "-" + d] = {
                "prev": prev,
                "eligible": int(r["volume"]) >= 1000 and float(r["settle"]) * k <= 3e6,
            }
    return out


def main(cache):
    index = json.loads(
        get(f"https://api.github.com/repos/{REPO}/git/trees/{REV}?recursive=1")
    )
    assert not index["truncated"] and index["sha"] == REV
    files = {e["path"]: e for e in index["tree"]}
    cache.mkdir(parents=True, exist_ok=True)
    choice = select()

    def read(c):
        path = f"5min/CFFEX/{c[:2]}/{c}.csv"
        if path not in files:
            return c, {"absent": True}, {}
        url = f"https://raw.githubusercontent.com/{REPO}/{REV}/{path}"
        file = cache / (c + ".csv")
        if not file.exists():
            file.write_bytes(get(url))
        raw = file.read_bytes()
        assert (
            hashlib.sha1(
                f"blob {len(raw)}\0".encode() + raw, usedforsecurity=False
            ).hexdigest()
            == files[path]["sha"]
        )
        data = csv.reader(io.StringIO(raw.decode("utf-8-sig")))
        assert next(data) == [
            "datetime",
            "open",
            "high",
            "low",
            "close",
            "volume",
            "money",
            "open_interest",
        ]
        bars = {}
        for row in data:
            key = c + "-" + row[0][:10].replace("-", "")
            if key in choice:
                bars.setdefault(key, []).append([row[0][11:16], *row[1:7]])
        return c, {"url": url, "sha256": hashlib.sha256(raw).hexdigest()}, bars

    sources = {}
    data = {}
    with ThreadPoolExecutor(4) as pool:
        for c, r, b in pool.map(read, sorted({k[:6] for k in choice})):
            sources[c] = r
            data.update(b)
    (P / "sources.json").write_text(json.dumps(sources, indent=2) + "\n")
    (P / "bars.json.gz").write_bytes(
        gzip.compress(json.dumps(data, separators=(",", ":")).encode(), mtime=0)
    )
    print(
        len(choice),
        sum(v["eligible"] for v in choice.values()),
        len(sources),
        len(data),
        list(choice.keys() - data.keys())[:4],
    )


if __name__ == "__main__":
    main(Path(sys.argv[1]))
