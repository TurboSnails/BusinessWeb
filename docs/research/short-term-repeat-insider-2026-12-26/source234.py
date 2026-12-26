"""Link to published records in memory. No person identifiers leave the analysis."""

import json
import sys
from collections import Counter
from decimal import ROUND_HALF_UP
from hashlib import sha256
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
HOLDERS = HERE.parent / "short-term-volume-2026-12-25" / "holders"
sys.path.insert(0, str(HOLDERS))
import holder_direction_l173 as src

START, END = "2015-01-01", "2023-08-11"
WARM = "2014-01-01"
RULES = "ASHLBV"


def key(code, who, day, amount, price):
    name = src.person(who)
    shares = src.number(amount)
    p = src.number(price)
    if not name or not shares or not p or p <= 0:
        return None
    unit = 1 if code.startswith("6") else 100
    signed = int((shares / unit).to_integral_value(rounding=ROUND_HALF_UP)) * unit
    cents = int((p * 100).to_integral_value(rounding=ROUND_HALF_UP))
    if not signed or not cents:
        return None
    return code, name, day, signed, cents


def publications():
    folder = src.EXCHANGE.parent / "cninfo_p_sysapi1030"
    sums = (folder / "SHA256SUMS").read_bytes()
    assert (
        sha256(sums).hexdigest()
        == "fb3087916bbb1887d497dea501180ab1f944cad830a0a8b7ac99a1a813c28b72"
    )
    pub = {}
    for line in sums.decode().splitlines():
        path, digest = line.split()
        data = (folder / path).read_bytes()
        assert sha256(data).hexdigest() == digest
        for r in json.loads(data)["records"]:
            d = r["ENDDATE"]
            date = r["DECLAREDATE"] or ""
            if not (WARM <= d <= date <= END and r["F011V"] == "临时公告"):
                continue
            k = key(r["SECCODE"], r["HUMANNAME"], d, r["F006N"], r["F008N"])
            if k:
                pub[k] = min(pub.get(k, date), date)
    return pub


def exchange(ex, records):
    sh = ex == "sse"
    observed = {}
    for r in records:
        d = r["CHANGE_DATE" if sh else "jyrq"][:10]
        if not WARM <= d <= END:
            continue
        code = r["COMPANY_CODE" if sh else "zqdm"]
        role = r["DUTY" if sh else "zw"]
        if not src.ROLES.intersection((role or "").split("、")):
            continue
        if sh:
            if r["STOCK_TYPE"] != "A股" or r["CHANGE_REASON"] != "二级市场买卖":
                continue
            k = key(code, r["NAME"], d, r["CHANGE_NUM"], r["CURRENT_AVG_PRICE"])
        else:
            if (
                not code.startswith(("00", "30"))
                or r["bdyy"] != "竞价交易"
                or r["gxlb"] != "本人"
                or src.person(r["ggxm"]) != src.person(r["gdxm"])
            ):
                continue
            k = key(code, r["ggxm"], d, src.number(r["bdgs"]) * 10000, r["bdjj"])
        if k:
            form = max((r.get("FORM_DATE") or "")[:10], d) if sh else d
            observed[k] = min(observed.get(k, form), form)
    return observed


def link(ex, pub):
    return [
        (*k, max(pub[k], form) if k in pub and form <= END else None)
        for k, form in ex.items()
    ]


def load():
    pub = publications()
    rows = []
    audit = {}
    for ex in ["sse", "szse"]:
        data = link(exchange(ex, src.source_rows(ex)), pub)
        a = Counter()
        for code, _, _, shares, _, date in data:
            side = "buy" if shares > 0 else "sell"
            a[side] += 1
            if date:
                a[side + "_linked"] += 1
        audit[ex] = dict(a)
        rows.extend(data)
    f = pd.DataFrame(rows, columns=["code", "who", "trade", "shares", "cents", "date"])
    for c in ["trade", "date"]:
        f[c] = pd.to_datetime(f[c])
    return f, audit


if __name__ == "__main__":
    print(load()[1])
