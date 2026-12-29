"""Freeze end-of-day bars for checking trading suspensions and volume."""
import gzip
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from tempfile import TemporaryDirectory
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "short-term-nikkei-execution-2026-12-29"))
import capture381


def get(pair):
    c, m = pair
    item = capture381.get("sh"+c, m)
    print(c, m, len(item["rows"]), min(item["rows"]), max(item["rows"]), flush=True)
    return item


if __name__ == "__main__":
    pairs = [(c, m) for c in ["513800", "513310"] for m in (60, 15, 5)]
    with TemporaryDirectory(dir=HERE) as tmp, ThreadPoolExecutor(2) as pool:
        capture381.CACHE = Path(tmp)
        data = {c: {} for c, _ in pairs}
        for (c, m), item in zip(pairs, pool.map(get, pairs), strict=True):
            data[c][m] = item
    raw = json.dumps(data, separators=(",", ":")).encode()
    (HERE / "close.json.gz").write_bytes(gzip.compress(raw, mtime=0))
