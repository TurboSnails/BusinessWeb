"""Secondary first-day bars, unadjusted, Tencent."""

from concurrent.futures import ThreadPoolExecutor

from fetch383 import CACHE, ROOT, universe, write


def fetch(key):
    from fallback314 import one

    k, r = key
    return k, one(CACHE, k, r["day"])


if __name__ == "__main__":
    rows = {}
    with ThreadPoolExecutor(3) as pool:
        for k, v in pool.map(fetch, universe().items()):
            rows[k] = v
            if len(rows) % 50 == 0:
                write(CACHE / "bars.gz", rows)
                print(
                    len(rows), sum(bool(a and a[1]) for a in rows.values()), flush=True
                )
    write(ROOT / "bars.json.gz", rows)
