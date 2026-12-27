"""Cross-check a fixed annual sample against the vendor's two constituent lists."""

import gzip
import json
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests

from fetch289 import ENDPOINT, ROOT


def days():
    with gzip.open(
        ROOT.parent / "short-term-bond-end-2026-12-25/data/calendar.json.gz"
    ) as f:
        cal = json.load(f)["days"]["XSHG"]
    return [min(d for d in cal if d.startswith(f"{y}-06-")) for y in range(2010, 2024)]


def query(d, side, n):
    assert d in days()
    params = {
        "reportName": "RPT_BILLBOARD_DAILYDETAILS" + side,
        "columns": "TRADE_ID,SECURITY_CODE,TRADE_DATE,OPERATEDEPT_CODE,OPERATEDEPT_NAME,EXPLANATION,BUY,SELL,NET",
        "pageSize": 500,
        "pageNumber": n,
        "source": "WEB",
        "client": "WEB",
        "sortColumns": "TRADE_ID,BUY,SELL,OPERATEDEPT_CODE",
        "sortTypes": "1,-1,-1,1",
        "filter": f"(TRADE_DATE='{d}')",
    }
    for i in range(5):
        try:
            time.sleep(0.4)
            r = requests.get(ENDPOINT, params=params, timeout=30)
            r.raise_for_status()
            z = r.json()
            if z.get("result") is None:
                raise ValueError(str(z)[:128])
            return z["result"]
        except (ValueError, requests.RequestException):
            if i == 4:
                raise
            time.sleep(2**i)
    raise RuntimeError


def capture(d):
    cache = Path("/tmp/bw289/detail")
    cache.mkdir(exist_ok=True, parents=True)
    p = cache / (d + ".json")
    if p.exists():
        return json.loads(p.read_text())
    out = {"day": d}
    ids = defaultdict(dict)
    for side in ["BUY", "SELL"]:
        start = query(d, side, 1)
        source = [start] + [query(d, side, n) for n in range(2, start["pages"] + 1)]
        assert all(x["count"] == start["count"] for x in source)
        rows = []
        for record in source:
            for r in record["data"]:
                assert r["TRADE_DATE"][:10] == d
                code = r["SECURITY_CODE"]
                why = r["EXPLANATION"]
                seat = (r["OPERATEDEPT_CODE"], r["OPERATEDEPT_NAME"])
                mapping = ids[code, why]
                ref = mapping.setdefault(seat, len(mapping))
                rows.append(
                    [
                        code,
                        why,
                        ref,
                        seat[1] == "机构专用",
                        r["BUY"],
                        r["SELL"],
                        r["NET"],
                    ]
                )
        assert len(rows) == start["count"]
        out[side] = rows
    p.write_text(json.dumps(out, ensure_ascii=False))
    print(d, len(out["BUY"]), len(out["SELL"]), flush=True)
    return out


def amount(items, org):
    return sum((r[2] - r[3]) * n for r, n in items.items() if not org or r[1])


def merge(rows):
    orders = defaultdict(lambda: {"BUY": Counter(), "SELL": Counter()})
    counts = Counter()
    for day in rows:
        for side in ["BUY", "SELL"]:
            for code, why, seat, inst, buy, sell, net in day[side]:
                counts["lines"] += 1
                counts["missing_side"] += int(buy is None or sell is None)
                b, s = buy or 0, sell or 0
                counts["invalid_net"] += int(net is None or abs(b - s - net) > 0.020001)
                orders[day["day"], code, why][side][seat, inst, b, s] += 1
    return orders, counts


def measure(b, s, org):
    top = sum(t[2] * n for t, n in b.items() if not org or t[1]) - sum(
        t[3] * n for t, n in s.items() if not org or t[1]
    )
    return {"union": amount(b | s, org), "direct": amount(b + s, org), "top": top}


def sign(x):
    return int(x > 0.010001) - int(x < -0.010001)


def audit():
    from seats289 import combine, validate

    _, z, _ = combine(
        validate(json.loads(gzip.decompress((ROOT / "lists.json.gz").read_bytes())))
    )
    raw = json.loads(gzip.decompress((ROOT / "detail.json.gz").read_bytes()))
    assert [d["day"] for d in raw] == days()
    orders, counts = merge(raw)
    z = z[z.day.isin(days())]
    counts["possible"] = len(z)
    records = []
    for r in z.itertuples():
        key = (r.day, r.code, r.why)
        if key not in orders:
            continue
        q = orders[key]
        b, s = q["BUY"], q["SELL"]
        if not b or not s:
            continue
        counts["compared"] += 1
        common = b & s
        counts["withBoth"] += int(bool(common))
        counts["withOrgBoth"] += int(any(x[1] for x in common))
        item = {
            "day": r.day,
            "code": r.code,
            "buy": b.total(),
            "sell": s.total(),
            "cross": common.total(),
        }
        for name, truth in [("org", r.orgNet), ("board", r.boardNet)]:
            item[name] = {"reported": truth}
            for k, v in measure(b, s, name == "org").items():
                item[name][k] = round(v, 2)
                counts[f"{name}_{k}_mismatch"] += int(abs(v - truth) > 0.020001)
                counts[f"{name}_{k}_direction"] += int(sign(v) != sign(truth))
        records.append(item)
    print(counts)
    (ROOT / "detail-audit.json").write_text(
        json.dumps({"stats": counts, "records": records}, indent=2) + "\n"
    )


if __name__ == "__main__":
    import sys

    if "--fetch" in sys.argv:
        with ThreadPoolExecutor(2) as p:
            captured = list(p.map(capture, days()))
        (ROOT / "detail.json.gz").write_bytes(
            gzip.compress(
                json.dumps(
                    captured, ensure_ascii=False, separators=(",", ":")
                ).encode(),
                mtime=0,
            )
        )
    else:
        audit()
