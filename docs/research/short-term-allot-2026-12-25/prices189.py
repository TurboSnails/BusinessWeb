"""Secondary source check. Public daily convertible bond candles, not equity data."""

from fetch189 import CACHE, HERE, chosen, gzip, json, time, write


def run():
    import akshare as ak

    x = json.loads(gzip.decompress((HERE / "issues.json.gz").read_bytes()))["rows"]
    q = {}
    for r in x:
        k = r["SECURITY_CODE"]
        if k.startswith("404") or not (
            chosen(r["SECURITY_START_DATE"][:10]) or k in ["111003", "113646", "127012", "127026"]
        ):
            continue
        sym = ("sh" if k.startswith("11") else "sz") + k
        f = CACHE / ("sina-" + k + ".json")
        if not f.exists():
            time.sleep(2.2)
            try:
                z = ak.bond_cb_daily_sina(symbol=sym)
                s = {
                    str(v.date): [float(v.close), float(v.volume)]
                    for v in z.itertuples()
                    if r["LISTING_DATE"][:10] <= str(v.date) <= "2023-09-28"
                }
                a = {"symbol": sym, "prices": dict(sorted(s.items())[:2])}
            except (OSError, ValueError, KeyError, IndexError, TypeError) as exc:
                a = {"symbol": sym, "error": type(exc).__name__, "prices": {}}
            f.write_text(json.dumps(a, allow_nan=False))
        q[k] = json.loads(f.read_text())
        print(k, len(q[k]["prices"]), q[k].get("error"), flush=True)
    write("sina", q)


if __name__ == "__main__":
    run()
