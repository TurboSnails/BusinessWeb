"""Compare exchange XML with monthly bulletins for both prints and their future."""

import sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

from panel286 import PAIR, read, write

# isort: split
from daily285 import CACHE, get


def main():
    ds = read("trades.json.gz")["events"]
    raw = read("panel.json.gz")["panel"]
    todo = defaultdict(dict)
    for k, t in ds.items():
        for x in t:
            codes = [
                k[:2] + x["ym"] + "-" + side + "-" + str(x["K"]) for side in ["C", "P"]
            ] + [PAIR[k[:2]] + x["ym"]]
            for j, d in [(1, x["B"]), (1 + x["h"], x["E"])]:
                for code, r in zip(codes, raw[k[:2]][x["B"]]["quotes"][j], strict=True):
                    todo[d][code] = [r[0], r[6], r[3], r[4] * 10000]
    if "--fetch" in sys.argv:
        CACHE.mkdir(parents=True, exist_ok=True)
        with ThreadPoolExecutor(4) as pool:
            jobs = {d: pool.submit(get, d, ids) for d, ids in sorted(todo.items())}
            write("daily.json.gz", {d: v.result() for d, v in jobs.items()})
    z = read("daily.json.gz")
    misses = []
    diff = []
    n = 0
    for d, records in todo.items():
        for code, r in records.items():
            if code not in z[d]["rows"]:
                misses.append([d, code])
                continue
            n += 1
            actual = z[d]["rows"][code]
            if any(
                abs(a - b) > tol
                for a, b, tol in zip(actual, r, [1e-6, 1e-6, 0, 1.01], strict=True)
            ):
                diff.append([d, code, actual, r])
    print(len(todo), n, len(misses), len(diff))
    write("cross.json", {"days": len(todo), "n": n, "missing": misses, "diff": diff})


if __name__ == "__main__":
    main()
