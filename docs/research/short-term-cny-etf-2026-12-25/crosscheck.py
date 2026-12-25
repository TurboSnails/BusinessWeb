"""Verify every primary entry and exit with Tencent raw quotes. Ignore all other dates."""
import gzip
import json
import subprocess
from pathlib import Path
from statistics import mean
from time import sleep

HERE = Path(__file__).resolve().parent
RAW = HERE.parent/"etf-adjust-audit-2026-11-30"/"inputs-raw.json.gz"


def fetch():
    out = {}
    for code in ["510300", "512100", "510500"]:
        symbol = "sh"+code
        quotes = {}
        for year in range(2017, 2027):
            url = (f"https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param={symbol},day,"
                   f"{year}-01-01,{year}-03-15,100,")
            body = subprocess.check_output(["curl","-fsS","--compressed","--max-time","15","--retry","2",
                                            "--retry-all-errors",url])
            for r in json.loads(body)["data"][symbol]["day"]:
                quotes[r[0]] = float(r[2])
            sleep(.3)
        out[code] = quotes
        print(code, len(quotes), flush=True)
    return out


def verify(quotes):
    raw = json.loads(gzip.decompress(RAW.read_bytes()))
    result = json.loads((HERE/"results.json").read_text())
    stats = {}
    used = {}
    for code, a in result.items():
        net = []
        for row in a["years"]:
            start, end = row["entry"], row["exit"]
            legs = []
            for c in ["510300", code]:
                px = quotes[c]
                ref = {r[0]:r[2] for r in raw["kline"][c+"_fqt0"]}
                for d in [start,end]:
                    assert px[d] == ref[d], (c, d, px[d], ref[d])
                    used.setdefault(c, {})[d] = px[d]
                actions = raw["fhsp"][c]
                assert not any(start < r["date"] <= end for r in actions["splits"])
                cash = sum(r["per10"]/10 for r in actions["dividends"] if start < r["ex"] <= end)
                legs.append((px[end]+cash)/px[start])
            # Start with one currency unit invested in 510300, pay four fees.
            shares = .999/(1.001*quotes[code][start])
            final = shares * quotes[code][start] * legs[1] * .999 / 1.001
            net.append(final-legs[0])
        stats[code] = dict(cash_dividend_net=mean(net), exclude_best_two=mean(sorted(net)[:-2]),
                           max_abs_diff=max(abs(x-y["net"]) for x,y in zip(net,a["years"])))
    return dict(quotes=used, stats=stats)


if __name__ == "__main__":
    check = verify(fetch())
    (HERE/"check.json").write_text(json.dumps(check, indent=2)+"\n")
