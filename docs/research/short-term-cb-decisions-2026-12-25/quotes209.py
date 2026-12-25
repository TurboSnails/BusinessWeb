"""Fill L-195's post-October 2023 price gap for older convertible bonds."""

import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
CACHE = Path("/tmp/cbd209")
SRC = HERE.parent / "short-term-cb-index-2026-12-25"
sys.path.insert(0, str(SRC))
from pcf207 import m, read, write


def universe():
    return sorted(
        r["SECURITY_CODE"]
        for r in read(m.SNAP)["cb_list"]
        if r["LISTING_DATE"]
        and not r["SECURITY_CODE"].startswith("404")
        and r["VALUE_DATE"] < "2022-11-01"
        and (not r["DELIST_DATE"] or r["DELIST_DATE"] >= "2023-11-01")
    )


def get(k):
    import akshare as ak

    p = CACHE / (k + ".json.gz")
    if p.exists():
        return read(p)
    for delay in [0, 2, 7]:
        time.sleep(delay)
        try:
            df = ak.bond_cb_daily_sina(
                symbol=("sh" if k.startswith("11") else "sz") + k
            )
            rows = sorted(
                [str(x.date), float(x.open), float(x.close), float(x.volume)]
                for x in df.itertuples()
                if "2023-10-01" <= str(x.date) <= "2026-11-27"
            )
            if rows:
                write(p, rows)
                return rows
        except (OSError, ValueError, IndexError, KeyError, TypeError) as exc:
            print(k, repr(exc)[:90], flush=True)
    return []


def main():
    import akshare

    print(akshare.__version__)
    CACHE.mkdir(exist_ok=True)
    import py_mini_racer

    py_mini_racer.MiniRacer().eval("1")
    jobs = {}
    with ThreadPoolExecutor(3) as pool:
        for k in universe():
            if not (CACHE / (k + ".json.gz")).exists():
                time.sleep(0.39)
            jobs[k] = pool.submit(get, k)
    out = {k: f.result() for k, f in jobs.items()}
    print(len(out), [k for k, v in out.items() if not v], flush=True)
    write(HERE / "quotes.json.gz", out)


if __name__ == "__main__":
    main()
