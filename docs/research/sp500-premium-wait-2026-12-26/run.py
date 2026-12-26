"""按 README 写定的算法算「贵过 3% 以后要等多久」。只读本目录 inputs.json.gz。
用法：python3 -I run.py"""
import datetime as dt
import gzip
import json
from pathlib import Path
from statistics import mean, median

HERE = Path(__file__).resolve().parent
LINE, MIN_TURNOVER, START, MERGE = 0.03, 1_000_000, "2017-01-01", 5
data = json.loads(gzip.decompress((HERE / "inputs.json.gz").read_bytes()))
day = dt.date.fromisoformat

best: dict[str, tuple[float, str]] = {}
count: dict[str, int] = {}
for code, v in data.items():
    nav = {r[0]: r[1] for r in v["nav"]}
    for d, close, lots in v["px"]:
        if d in nav and close * lots * 100 >= MIN_TURNOVER:
            p = close / nav[d] - 1
            count[d] = count.get(d, 0) + 1
            if d not in best or p < best[d][0]:
                best[d] = (p, code)
dates = sorted(best)
prem = [best[d][0] for d in dates]
sp = {r[0]: r[2] for r in data["513500"]["nav"]}


def waits(pick):
    """每个出发日：(出发, 等了几天或 None, 多买几份的比例)"""
    out, nxt = [], None
    for i in range(len(dates) - 1, -1, -1):
        if prem[i] <= LINE:
            nxt = i
        elif pick(i):
            if nxt is None:
                out.append((dates[i], None, None))
            else:
                more = (1 + prem[i]) * sp[dates[i]] / ((1 + prem[nxt]) * sp[dates[nxt]]) - 1 if dates[i] in sp and dates[nxt] in sp else None
                out.append((dates[i], (day(dates[nxt]) - day(dates[i])).days, more))
    return out[::-1]


def pct(xs, q):
    s = sorted(xs)
    return s[min(len(s) - 1, int(q * len(s)))]


def summary(rows):
    done = [w for _, w, _ in rows if w is not None]
    more = [m for _, _, m in rows if m is not None]
    total = len(rows)
    within = lambda n: round(sum(w <= n for w in done) / total, 3)  # noqa: E731
    return {"startDays": total, "stillWaiting": total - len(done), "medianDays": median(done), "p75": pct(done, .75), "p90": pct(done, .9), "maxDays": max(done),
            "backWithin30OfAll": within(30),  # 分母含还没等到的，是下限
            "moreMedian": round(median(more), 4), "moreMean": round(mean(more), 4), "moreWorst": round(min(more), 4), "moreBest": round(max(more), 4),
            "waitedBetter": round(sum(m > 0 for m in more) / len(more), 3)}


def spells(first):
    out, cur, cheap = [], None, 0
    for i, d in enumerate(dates):
        if d < first:
            continue
        if prem[i] > LINE:
            if cur is None:
                cur = [i, i]
            cur[1], cheap = i, 0
        elif cur:
            cheap += 1
            if cheap >= MERGE:
                out.append(cur)
                cur = None
    if cur:
        out.append(cur)
    rows = []
    for a, b in out:
        end = b + 1 if b + 1 < len(dates) else None
        rows.append({"from": dates[a], "to": dates[b], "backOn": dates[end] if end else None,
                     "days": (day(dates[end or b]) - day(dates[a])).days, "peak": round(max(prem[a:b + 1]), 4), "open": end is None})
    return rows


def last_run():
    """数据末尾这一次：从哪天起一天都没降到 3% 以内"""
    i = len(dates) - 1
    if prem[i] <= LINE:
        return None
    while i and prem[i - 1] > LINE:
        i -= 1
    late = [((1 + prem[k]) * sp[dates[k]]) / ((1 + prem[-1]) * sp[dates[-1]]) - 1 for k in range(i, len(dates) - 1) if dates[k] in sp]
    return {"from": dates[i], "tradingDays": len(dates) - i, "days": (day(dates[-1]) - day(dates[i])).days, "lowest": round(min(prem[i:]), 4), "highest": round(max(prem[i:]), 4),
            "ifBoughtOnLastDay": {"moreMedian": round(median(late), 4), "moreWorst": round(min(late), 4), "waitedBetter": round(sum(m > 0 for m in late) / len(late), 3)}}


main = [i for i, d in enumerate(dates) if d >= START]
res = {
    "asOf": dates[-1], "line": LINE, "from": START, "tradingDays": len(main), "daysAbove": sum(prem[i] > LINE for i in main),
    "latest": {"premium": round(prem[-1], 4), "code": best[dates[-1]][1]},
    "all": summary(waits(lambda i: dates[i] >= START)),
    "before2017Waits": summary(waits(lambda i: dates[i] < START)),
    "like5to7": summary(waits(lambda i: dates[i] >= START and .05 <= prem[i] <= .07)),
    "byYear": {y: {"days": sum(d[:4] == y for d in dates), "above": sum(d[:4] == y and p > LINE for d, p in zip(dates, prem))} for y in sorted({d[:4] for d in dates})},
    "lastRun": last_run(), "onlyOneFundDays": sum(count[dates[i]] == 1 for i in main),
    "spells": spells(START), "before2017": spells("2014-01-01")[: len([s for s in spells("2014-01-01") if s["from"] < START])],
    "cheapestCount": {c: sum(best[d][1] == c for d in dates if d >= START) for c in data},
}
(HERE / "results.json").write_text(json.dumps(res, ensure_ascii=False, indent=1) + "\n")
print(json.dumps(res, ensure_ascii=False, indent=1))
