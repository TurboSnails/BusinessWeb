"""Archive limited intraday evidence for existing new-regime sales."""

import sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

from run293 import HERE, m

sys.path.insert(0, str(HERE.parent / "short-term-cb-fill-2026-12-25"))
from fetch199 import CACHE, fetch

if __name__ == "__main__":
    wanted = defaultdict(list)
    for mo in m.read(HERE / "events.json.gz")["P"]:
        for z in mo["trades"]:
            if z["day"] >= m.CHANGE and "sell" in z:
                wanted[z["code"]].append(z["day"])
    CACHE.mkdir(parents=True, exist_ok=True)
    jobs = [
        (scale, k, days) for scale in (60, 30) for k, days in sorted(wanted.items())
    ]
    with ThreadPoolExecutor(3) as pool:
        results = {
            f"{job[0]}-{job[1]}": data
            for job, data in zip(jobs, pool.map(fetch, jobs), strict=True)
        }
    m.write(HERE / "bars.json.gz", results)
    print(len(results))
