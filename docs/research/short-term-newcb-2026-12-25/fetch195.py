"""Archive Sina daily convertible-bond quotes through October 2023."""

import gzip
import json
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
SNAP = HERE.parent / "cbond-double-low-2026-11-30/inputs.json.gz"
CACHE = Path("/tmp/newcb195")
CUT = "2023-10-31"


def save(file, obj):
    raw = json.dumps(
        obj, ensure_ascii=False, allow_nan=False, separators=(",", ":")
    ).encode()
    file.write_bytes(gzip.compress(raw, mtime=0))


def fetch(row):
    import akshare as ak

    code = row["SECURITY_CODE"]
    path = CACHE / (code + ".json.gz")
    if path.exists():
        return True
    symbol = ("sh" if row["SECUCODE"].endswith(".SH") else "sz") + code
    try:
        z = ak.bond_cb_daily_sina(symbol=symbol)
        q = [
            [str(r.date), float(r.open), float(r.close), float(r.volume)]
            for r in z.itertuples()
            if max("2017-06-01", row["LISTING_DATE"][:10]) <= str(r.date) <= CUT
        ]
        if q:
            save(path, sorted(q))
            return True
    except (OSError, ValueError, TypeError, IndexError, KeyError) as exc:
        print(code, type(exc).__name__, flush=True)
    return False


def main():
    import akshare  # noqa: F401

    CACHE.mkdir(exist_ok=True)
    snap = json.loads(gzip.decompress(SNAP.read_bytes()))
    pool = {
        r["SECURITY_CODE"]: r
        for r in snap["cb_list"]
        if r["LISTING_DATE"]
        and r["LISTING_DATE"][:10] <= "2023-09-15"
        and not r["SECURITY_CODE"].startswith("404")
        and r["SECURITY_CODE"] in snap["cb_daily_cols"]
        and (
            r["LISTING_DATE"][:10] >= "2017-01-01"
            or any(
                x is not None for x in snap["cb_daily_cols"][r["SECURITY_CODE"]]["c"]
            )
        )
    }
    print("symbols", len(pool), flush=True)
    with ThreadPoolExecutor(max_workers=3) as ex:
        jobs = []
        for code, r in sorted(pool.items()):
            if not (CACHE / (code + ".json.gz")).exists():
                time.sleep(0.47)
            jobs.append(ex.submit(fetch, r))
        print("received", sum(j.result() for j in jobs), flush=True)
    out = {
        k: json.loads(gzip.decompress(p.read_bytes()))
        for k in sorted(pool)
        if (p := CACHE / (k + ".json.gz")).exists()
    }
    print("missing", sorted(set(pool) - set(out)), flush=True)
    save(HERE / "quotes.json.gz", out)


if __name__ == "__main__":
    main()
