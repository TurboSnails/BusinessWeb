"""Archive Yahoo US fund bars. Run with an empty cache directory to refresh."""

import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
BASE = HERE.parent / "short-term-world-turn-2026-12-27"
sys.path.insert(0, str(BASE))
# isort: split
import fetch280 as source

SYMBOLS = {
    "CN": "ASHR",
    "HK": "EWH",
    "TW": "EWT",
    "JP": "EWJ",
    "KR": "EWY",
    "AU": "EWA",
    "IN": "INDA",
    "US": "SPY",
}


def capture(cache):
    cache.mkdir(exist_ok=True, parents=True)
    source.cache = cache
    source.MARKETS = {k: (v, None, None) for k, v in SYMBOLS.items()}
    with ThreadPoolExecutor(max_workers=3) as pool:
        data = dict(pool.map(source.download, SYMBOLS.values()))
    import gzip
    import json

    (HERE / "us.json.gz").write_bytes(
        gzip.compress(json.dumps(data, separators=(",", ":")).encode(), mtime=0)
    )


if __name__ == "__main__":
    capture(Path(sys.argv[1]))
