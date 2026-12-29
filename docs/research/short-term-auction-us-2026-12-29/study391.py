"""L-391. Offline US Treasury dealer awards and ETF settlements. Returns in bp."""
import gzip
import json
import re
from collections import defaultdict
from datetime import date
from hashlib import sha256
from math import sqrt
from pathlib import Path
from statistics import mean, median

from scipy.stats import t

HERE = Path(__file__).resolve().parent
DATA = HERE.parent / "short-term-bond-end-2026-12-25/data"
AUCTIONS = HERE.parent / "short-term-auction-2026-12-25/auctions.json.gz"
CAL = DATA / "calendar.json.gz"
CASH = DATA / "cash.json.gz"
FUNDS = {30: "TLT", 10: "IEF"}
FEE = .0005


def read(path):
    return json.loads(gzip.decompress(path.read_bytes()))


def events(raw, term):
    history = defaultdict(list)
    out = []
    for row in sorted(raw, key=lambda r: r["auction_date"]):
        auction = row["auction_date"]
        if not "2008-05" <= auction < "2026-10":
            continue
        if row["floating_rate"] != "No" or row["inflation_index_security"] != "No":
            continue
        y, m = re.fullmatch(r"(\d+)-Year(?: (\d+)-Month)?", row["security_term"]).groups()
        if int(y) + int(int(m or 0) > 0) != term:
            continue
        if any(row[f] in (None, "", "null") for f in
               ("primary_dealer_accepted", "pdf_filenm_comp_results", "pdf_filenm_announcemt")):
            continue
        issue = row["issue_date"]
        if not row["announcemt_date"] < auction < issue:
            continue
        kind = row["reopening"]
        assert kind in ("Yes", "No") and (not out or out[-1]["auction"] < auction)
        dealer, supply = int(row["primary_dealer_accepted"]), int(row["offering_amt"])
        ratio = dealer / supply
        assert 0 <= ratio <= 1
        past = history[kind]
        base = median(past[-6:]) if len(past) >= 6 else None
        out.append(dict(auction=auction, issue=issue, cusip=row["cusip"], reopening=kind,
                        result=row["pdf_filenm_comp_results"], dealer=dealer, supply=supply,
                        ratio=ratio, median6=base, high=None if base is None else ratio > base))
        past.append(ratio)
    return out


def returns(q, cash, i, j, fee=0, field=1):
    dist = sum(cash[i + 1:j + 1])
    return 1e4 * ((q[j][field] * (1 - fee) + dist) / (q[i][field] * (1 + fee)) - 1)


def price(rows, days, quotes, dividends):
    pos = {d: i for i, d in enumerate(days)}
    assert days == sorted(pos)
    assert {d for d in dividends if days[0] <= d <= days[-1]} <= set(days)
    q = [quotes[d] for d in days]
    cash = [dividends.get(d, 0) for d in days]
    for d, (op, cl, hi, lo, vol, adj) in zip(days, q, strict=True):
        if not (0 < lo <= op <= hi and lo <= cl <= hi and vol > 0 and adj > 0):
            raise ValueError(d)
    last = -1
    for r in rows:
        i = pos[r["issue"]]
        j = i + 5
        assert i > last and j + 1 < len(days)
        last = j
        r.update(exit=days[j], buy=q[i][1], sell=q[j][1], div=sum(cash[i+1:j+1]),
                 pre=returns(q, cash, pos[r["auction"]], i),
                 gross=returns(q, cash, i, j), net=returns(q, cash, i, j, FEE),
                 double=returns(q, cash, i, j, 2 * FEE),
                 late=returns(q, cash, i + 1, j + 1, FEE, 0),
                 lateGross=returns(q, cash, i + 1, j + 1, 0, 0),
                 adjNet=1e4 * (q[j][5] * (1 - FEE) / (q[i][5] * (1 + FEE)) - 1))
        r["marks"] = [1 + returns(q, cash, i, k) / 1e4 for k in range(i, j)]
        r["marks"] = [v / (1 + FEE) for v in r["marks"]] + [1 + r["net"] / 1e4]


def account(rows):
    wealth = peak = 100000.
    dd = 0
    for r in rows:
        if r["high"]:
            for mark in r["marks"]:
                peak = max(peak, wealth * mark)
                dd = max(dd, 1 - wealth * mark / peak)
            wealth *= r["marks"][-1]
            r["balanceUSD"] = wealth
    start, end = rows[0]["issue"], rows[-1]["exit"]
    years = (date.fromisoformat(end) - date.fromisoformat(start)).days / 365.2425
    return dict(start=start, end=end, endUSD=wealth, maxDrawdownPct=100*dd,
                cagrPct=100*((wealth/100000)**(1/years)-1))


def match(rows):
    def key(r):
        return r["issue"][:4], r["reopening"]
    controls = defaultdict(list)
    for r in rows:
        if r["high"] is False:
            controls[key(r)].append(r)
    for r in rows:
        if not r["high"]:
            continue
        peers = controls[key(r)]
        r["controls"] = [p["issue"] for p in peers]
        if peers:
            ref = mean(p["gross"] for p in peers)
            r.update(ref=ref, diff=r["net"] - ref, same=r["net"] - mean(p["net"] for p in peers),
                     preDiff=r["pre"] - mean(p["pre"] for p in peers),
                     doubleDiff=r["double"] - ref,
                     lateDiff=r["late"] - mean(p["lateGross"] for p in peers))


def inference(rows):
    avg = mean(r["diff"] for r in rows)
    residual = defaultdict(float)
    for r in rows:
        residual[r["issue"][:4]] += r["diff"] - avg
    g = len(residual)
    se = sqrt(sum(z*z for z in residual.values()) * g/(g-1))/len(rows)
    width = float(t.ppf(.975, g-1))*se
    return dict(years=g, t=avg/se, p=float(t.sf(avg/se, g-1)), ci95=[avg-width, avg+width])


def summary(rows):
    paired = [r for r in rows if r["controls"]]
    return dict(n=len(rows), net=mean(r["net"] for r in rows), matched=len(paired),
                pairedNet=mean(r["net"] for r in paired),
                diff=mean(r["diff"] for r in paired))


def analyze(rows):
    match(rows)
    signals = [r for r in rows if r["high"]]
    paired = [r for r in signals if r["controls"]]
    unmatched = [r for r in signals if not r["controls"]]
    trim = sorted(paired, key=lambda r: r["diff"])[:-5]
    return dict(**summary(signals), **inference(paired), account=account(rows),
                eligible=len(rows), gross=mean(r["gross"] for r in signals),
                unmatched=len(unmatched),
                unmatchedNet=mean(r["net"] for r in unmatched) if unmatched else None,
                wins=sum(r["net"] > 0 for r in signals),
                winPct=100*mean(r["net"] > 0 for r in signals),
                worst=min(r["net"] for r in signals),
                best=max(r["net"] for r in signals),
                adjNet=mean(r["adjNet"] for r in signals),
                exDividend=sum(r["div"] > 0 for r in signals),
                refExDividend=sum(r["div"] > 0 for r in rows if not r["high"]),
                early=summary([r for r in signals if r["issue"] < "2018"]),
                late=summary([r for r in signals if r["issue"] >= "2018"]),
                recent=summary([r for r in signals if r["issue"] >= "2022"]),
                noTop5=mean(r["diff"] for r in trim),
                controlsUsed=len({d for r in paired for d in r["controls"]}),
                **{f: mean(r[f] for r in paired) for f in
                   ("ref", "doubleDiff", "lateDiff", "same", "pre", "preDiff")})


def passes(s):
    return (s["matched"] >= 60 and s["matched"] >= .8*s["n"]
            and s["net"] >= 10 and s["diff"] >= 10 and s["t"] >= 3 and s["holm"] <= .05
            and min(s["early"]["matched"], s["late"]["matched"]) >= 20
            and all(min(s[k]["net"], s[k]["diff"]) > 0 for k in ("early", "late", "recent"))
            and min(s["doubleDiff"], s["lateDiff"], s["noTop5"]) > 0
            and s["account"]["endUSD"] > 100000)


def run():
    auction_rows = read(AUCTIONS)["rows"]
    days = [d for d in read(CAL)["days"]["XNYS"] if "2008-05" <= d < "2026-11"]
    cash = read(CASH)
    paths = [AUCTIONS, CAL, CASH]
    stats, trades = {}, {}
    for term, fund in FUNDS.items():
        paths.append(DATA / (fund+".json.gz"))
        quotes = read(paths[-1])
        assert not quotes["events"].get("splits")
        all_rows = events(auction_rows, term)
        eligible = [r for r in all_rows if r["high"] is not None]
        price(eligible, days, quotes["rows"], cash[fund]["div"])
        stats[fund] = dict(auctions=len(all_rows), **analyze(eligible))
        trades[fund] = all_rows
    prev = 0
    for i, s in enumerate(sorted(stats.values(), key=lambda r: r["p"])):
        s["holm"] = prev = min(1, max(prev, (len(stats)-i)*s["p"]))
        s["observe"] = passes(s)
    return dict(stats=stats, unit="Returns in bp. Account in USD, percentages use Pct.",
                inputs={p.name: sha256(p.read_bytes()).hexdigest() for p in paths}), trades


if __name__ == "__main__":
    results, trades = run()
    (HERE/"results.json").write_text(json.dumps(results, indent=2, allow_nan=False) + "\n")
    details = json.dumps(trades, separators=(",", ":"), allow_nan=False).encode()
    (HERE/"trades.json.gz").write_bytes(gzip.compress(details, mtime=0))
