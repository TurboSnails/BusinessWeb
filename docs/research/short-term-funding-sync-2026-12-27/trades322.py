"""Optional same-day public individual trades cross-check. Use a separate cache."""

import json
import sys
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor, as_completed
from pathlib import Path

from fetch322 import HERE, download, tasks
from seconds322 import parse


def obtain(cache, item):
    k, url, a = item
    path = cache / (k + ".source")
    if path.exists() and (cache / (k + ".zip")).exists():
        return k, json.loads(path.read_text())
    _, src = download(cache, (k, url.replace("aggTrades", "trades"), a))
    path.write_text(json.dumps(src))
    return k, src


def main(cache):
    cache.mkdir(parents=True, exist_ok=True)
    sources = {}
    parsed = []
    with ThreadPoolExecutor(5) as fetch, ProcessPoolExecutor(3) as readers:
        for job in as_completed([fetch.submit(obtain, cache, t) for t in tasks()]):
            key, src = job.result()
            sources[key] = src
            parsed.append(readers.submit(parse, cache, key, src["action"], True))
        facts = sorted([f.result() for f in parsed], key=lambda r: r["key"])
    assert all(sources[r["key"]]["sha256"] == r["sha256"] for r in facts)
    (HERE / "trades.json").write_text(
        json.dumps({"sources": sources, "counts": facts}, indent=2, sort_keys=True)
        + "\n"
    )


if __name__ == "__main__":
    main(Path(sys.argv[1]))
