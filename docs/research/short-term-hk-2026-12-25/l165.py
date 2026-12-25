"""L-165. Offline replication of PLAN.md, with no configurable strategy parameters."""
from datetime import date
from hashlib import sha256
import json
import math
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
RAW = HERE.parents[2] / "data-raw/hk-short-south/raw"
END = "2026-11-27"
NAMES = ("双高", "双低", "沪高深低", "沪低深高", "沪高且深非高", "深高且沪非高")
HASH = {
    "em-south-deal-002.json": "fa042816fd7569670d589ffcd288285022dd971601b3232df0617140db2b6fca",
    "em-south-deal-004.json": "ce5e59f9994da2973996b04597f33f8e52007897af52338ddb03d3794950d29e",
    "prices/em-2800-fqt0.json": "e065a55fef1cb5e72fdb3d88623941be0e2eaca0b6da6aef3300cf2782e3520e",
    "prices/em-2800-fqt2.json": "d0347cacdbdc44b9de46082fce74cd9c133773dd9fede70a6c073a6d1a0dfbef",
}
# Ex-date, HKD/unit in the study interval. Verification only. Source in RESULTS.md.
OFFICIAL = {
    "2017-10-31": .78, "2018-04-27": .16, "2018-10-31": .79,
    "2019-04-29": .15, "2019-10-31": .78, "2020-04-28": .09, "2020-10-30": .66,
    "2021-04-29": .13, "2021-10-29": .54, "2022-04-28": .08, "2022-10-28": .56,
    "2023-04-28": .10, "2023-10-30": .55, "2024-04-29": .15, "2024-10-30": .62,
    "2025-04-29": .22, "2025-10-30": .55, "2026-04-29": .19, "2026-10-30": .57,
}


def load(name):
    blob = (RAW / name).read_bytes()
    if sha256(blob).hexdigest() != HASH[name]:
        raise ValueError(f"unexpected snapshot: {name}")
    return json.loads(blob)["data"]


def channel(rows, code):
    ratios, excluded, seen = {}, [], set()
    for row in rows:
        day = row["TRADE_DATE"][:10]
        if day in seen or row["MUTUAL_TYPE"] != code:
            raise ValueError(day)
        seen.add(day)
        b, s, net = (row[k] for k in ("BUY_AMT", "SELL_AMT", "NET_DEAL_AMT"))
        if (any(x is None or not math.isfinite(x) for x in (b, s, net))
                or min(b, s) < 0 or b + s <= 0):
            excluded.append(day)
            continue
        if abs(b - s - net) > 1e-7:
            raise ValueError(f"net amount inconsistent: {day}")
        if day <= END:
            ratios[day] = net / (b + s)
    return ratios, excluded


def rank(sh, sz):
    joint = sorted(sh.keys() & sz.keys())
    pair = np.array([(sh[d], sz[d]) for d in joint])
    out = {}
    for i in range(120, len(joint)):
        lo, hi = np.quantile(pair[i-120:i], [.2, .8], axis=0, method="linear")
        a, b = pair[i] > hi
        c, d = pair[i] < lo
        out[joint[i]] = (pair[i], lo, hi, (a and b, c and d, a and d, c and b,
                                           a and not b, b and not a))
    return joint, out


def closes(fqt):
    px = {}
    for line in load(f"prices/em-2800-fqt{fqt}.json")["klines"]:
        day, _, price, *_ = line.split(",")
        if day in px or not 0 < float(price) < math.inf:
            raise ValueError(day)
        if day <= END:
            px[day] = float(price)
    return px


def market(start):
    raw, adj = closes(0), closes(2)
    if raw.keys() != adj.keys() or max(raw) != END:
        raise ValueError("price calendar mismatch")
    days = sorted(raw)
    close = np.array([raw[d] for d in days])
    gap = np.array([adj[d] for d in days]) - close
    div = np.round(np.diff(gap, prepend=gap[0]), 6)
    k = days.index(start)
    if {d: v for d, v in zip(days[k:], div[k:]) if v} != OFFICIAL:
        raise ValueError("ex-date or dividend mismatch")
    # The first signal also needs its previous close for the matched control.
    tr = (close[k:] + div[k:]) / close[k-1:-1]
    sign = np.sign(np.round(close[k:] + div[k:] - close[k-1:-1], 6)).astype(int)
    return days[k:], tr, sign


def windows(tr, eligible, lag):
    # Total-return level at each close. Entry-day dividend belongs to the seller.
    level = np.cumprod(tr)
    gross = np.full(len(tr), np.nan)
    gross[:-lag-5] = level[lag+5:] / level[lag:-5] - 1
    return np.where(eligible, gross, np.nan)


def after_fee(gross, fee):
    return (1 + gross) * (1 - fee) / (1 + fee) - 1


def account(tr, events, lag, fee, years):
    # Five initially equal cash sleeves. Reuse the maturing sleeve on the same
    # close, paying both sides. Each column is an independent sleeve's daily factor.
    factors = np.ones((len(tr), 5))
    live = np.zeros(len(tr), dtype=int)
    for t in np.flatnonzero(events):
        buy, sell = t + lag, t + lag + 5
        sleeve = buy % 5
        factors[buy, sleeve] /= 1 + fee
        factors[buy+1:sell+1, sleeve] *= tr[buy+1:sell+1]
        factors[sell, sleeve] *= 1 - fee
        live[buy:sell] += 1
    nav = np.cumprod(factors, axis=0).mean(axis=1)
    return dict(cagr=nav[-1]**(1 / years) - 1, final=nav[-1],
                mdd=(nav / np.maximum.accumulate(nav) - 1).min(),
                peak_sleeves=int(live.max()), invested_sleeve_days=int(live.sum())), nav


def matched(net, gross, events, groups):
    # Every matched event gets one equal vote. Controls may be reused.
    cells = []
    total = 0
    sums = np.zeros(2)
    for g in np.unique(groups[events]):
        hit = events & (groups == g)
        pool = ~events & (groups == g) & np.isfinite(gross)
        n, m = int(hit.sum()), int(pool.sum())
        avg = gross[pool].mean() if m else None
        cells.append([int(g // 3), int(g % 3 - 1), n, m, avg])
        if m:
            total += n
            sums += [net[hit].sum(), avg * n]
    if not total:
        raise ValueError("no control days")
    return dict(n=total, event_net=sums[0] / total, control_gross=sums[1] / total,
                diff=(sums[0] - sums[1]) / total, cells=cells)


def hac(net, gross, events):
    valid = np.isfinite(gross)
    delta = net[events].mean() - gross[valid].mean()
    # Difference of two ratio estimators. Zero weights on missing days, keeping
    # time in ETF sessions. Both terms at event dates retain covariance.
    z = np.zeros(len(gross))
    z[events] = (net[events] - net[events].mean()) / events.sum()
    z[valid] -= (gross[valid] - gross[valid].mean()) / valid.sum()
    var = z @ z + 2 * sum((1 - k / 11) * (z[:-k] @ z[k:]) for k in range(1, 11))
    se = math.sqrt(var)
    t = delta / se
    return dict(diff=delta, se=se, t=t, p=math.erfc(t / math.sqrt(2)) / 2)


def holm(p):
    order = np.argsort(p)
    adj = np.empty(len(p))
    adj[order] = np.minimum(1, np.maximum.accumulate(np.array(p)[order] * np.arange(len(p), 0, -1)))
    return adj


def summarize(gross, net, events, mask):
    hits = events & mask
    ref = gross[mask & np.isfinite(gross)]
    avg = net[hits].mean()
    return dict(n=int(hits.sum()), gross=gross[hits].mean(), net=avg,
                all_n=len(ref), all_gross=ref.mean(), diff=avg - ref.mean())


def run():
    sh, bad_sh = channel(load("em-south-deal-002.json"), "002")
    sz, bad_sz = channel(load("em-south-deal-004.json"), "004")
    joint, signals = rank(sh, sz)
    days, tr, sign = market(min(signals))
    if set(signals).difference(days):
        raise ValueError("ranked day outside ETF calendar")
    years = (date.fromisoformat(END) - date.fromisoformat(days[0])).days / 365.25
    year = np.array([int(d[:4]) for d in days])
    groups = year * 3 + sign + 1
    valid = np.array([d in signals for d in days])
    flags = np.array([signals[d][3] if d in signals else (False,) * 6 for d in days])
    main, late = (windows(tr, valid, lag) for lag in (1, 2))
    net, costly, later = after_fee(main, .001), after_fee(main, .002), after_fee(late, .001)
    rows, navs = {}, []
    for name, flag in zip(NAMES, flags.T):
        hits = flag & np.isfinite(main)
        delayed_hits = flag & np.isfinite(late)
        row = rows[name] = {"signals": int(flag.sum())}
        for key, gross, ret, hit, lag, fee in [
            ("base", main, net, hits, 1, .001), ("cost", main, costly, hits, 1, .002),
            ("delay", late, later, delayed_hits, 2, .001)
        ]:
            row[key] = summarize(gross, ret, hit, valid)
            acct, nav = account(tr, hit, lag, fee, years)
            row[key]["account"] = acct
            if key == "base":
                navs.append(nav)
        row["pre2022"] = summarize(main, net, hits, year < 2022)
        row["since2022"] = summarize(main, net, hits, year >= 2022)
        row["match"] = matched(net, main, hits, groups)
        row["hac"] = hac(net, main, hits)
    for row, p in zip(rows.values(), holm([r["hac"]["p"] for r in rows.values()])):
        row["hac"]["holm"] = p
        gates = {"count": row["base"]["n"] >= 50,
                 **{k: bool(row[k]["diff"] > 0) for k in
                    ("base", "match", "pre2022", "since2022", "cost", "delay")},
                 "t": bool(row["hac"]["t"] >= 3), "holm": bool(p <= .05)}
        row.update(gates=gates, retain=all(gates.values()))
    audit = dict(first_joint=joint[0], joint=len(joint), first=days[0], end=END,
                 excluded={"002": bad_sh, "004": bad_sz}, sessions=len(days),
                 ranked=len(signals), years=years, dividends_checked=OFFICIAL, hashes=HASH)
    daily = []
    for i, d in enumerate(days):
        rank_data = None
        if valid[i]:
            pair, lo, hi, _ = signals[d]
            rank_data = [*pair, *lo, *hi]
        daily.append([d, tr[i]-1, int(sign[i]), rank_data, "".join(map(str, flags[i].astype(int))),
                      *[x[i] if np.isfinite(x[i]) else None for x in (main, net, costly, late, later)],
                      *[v[i] for v in navs]])
    return (dict(audit=audit, rules=rows),
            dict(columns=["date", "tr_return", "sign", "ratios_lo_hi_SH_SZ", "flags",
                          "gross", "net", "cost_net", "delay_gross", "delay_net", *NAMES],
                 daily=daily))


if __name__ == "__main__":
    summary, detail = run()
    (HERE / "results.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2,
                                                   allow_nan=False) + "\n", encoding="utf-8")
    with (HERE / "daily.json").open("w", encoding="utf-8") as f:
        f.write('{"columns":' + json.dumps(detail["columns"], ensure_ascii=False) + ', "daily":[\n')
        f.write(",\n".join(json.dumps(r, allow_nan=False, separators=(",", ":"))
                            for r in detail["daily"]) + "\n]}\n")
    for name, row in summary["rules"].items():
        print(name, row["base"]["n"], row["base"]["net"], row["hac"], row["retain"])
