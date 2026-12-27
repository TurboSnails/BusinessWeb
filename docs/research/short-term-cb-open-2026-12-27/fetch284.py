"""Use the archived Sina request schema, keeping just the original PA sales."""

import sys
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
U = HERE.parent / "short-term-cb-exit-2026-12-27"
sys.path.insert(0, str(HERE.parent / "short-term-cb-fill-2026-12-25"))
from fetch199 import CACHE, fetch, read, write


def main():
    CACHE.mkdir(parents=True, exist_ok=True)
    jobs = defaultdict(list)
    for month in read(U / "events.json.gz")["PA"]:
        for r in month["trades"]:
            jobs[r["code"]].append(r["day"])
    out = {}
    with ThreadPoolExecutor(4) as pool:
        pending = {}
        for scale in (60, 15, 5):
            for k, ds in sorted(jobs.items()):
                if not list(CACHE.glob(f"??{k}_{scale}.json")):
                    time.sleep(0.32)
                pending[scale, k] = pool.submit(fetch, (scale, k, ds))
            for (s, k), j in pending.items():
                if j.done():
                    out[f"{s}-{k}"] = j.result()
            write(HERE / "bars.json.gz", out)
            print(
                scale,
                len(out),
                sum(v["rows"] > 0 for v in out.values() if "rows" in v),
                flush=True,
            )
        write(
            HERE / "bars.json.gz",
            {f"{s}-{k}": j.result() for (s, k), j in pending.items()},
        )


if __name__ == "__main__":
    main()
