"""Independent L-233 replication before control matching. Run with python -B."""

import gzip
import hashlib
import json
import sys
from bisect import bisect_left, bisect_right
from collections import Counter, defaultdict
from datetime import date, timedelta
from pathlib import Path
from statistics import fmean

import numpy as np
import pandas as pd

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
BASE = HERE.parent
STUDY = HERE
sys.path[:0] = [str(STUDY), str(BASE / "short-term-volume-2026-12-25")]
from l173 import raw_tape
from scan import CUT, Market

from source233 import classify

STAGES = {"warning": "W", "active": "A", "finish": "F"}
RULES = "WAFRUV"


def titles():
    payload = (STUDY / "titles.json.gz").read_bytes()
    batches = json.loads(gzip.decompress(payload))
    unique = {}
    for block in batches:
        assert len(block["rows"]) == block["n"]
        for row in block["rows"]:
            assert unique.setdefault(row["id"], row) == row
    accepted, prior = [], defaultdict(list)
    for uid, row in unique.items():
        code = row["stock"]
        day = max(
            date.fromisoformat(row["stamp"][:10]),
            date.fromisoformat(row["path"].split("/")[1]),
        )
        if not date(2017, 5, 27) <= day <= date(2023, 8, 11):
            continue
        stage = STAGES.get(classify(code, row["title"]))
        if stage:
            accepted.append((day, uid, code, stage))
            if stage == "A":
                prior[code].append(day)
    for history in prior.values():
        history.sort()
    return (
        sorted(accepted),
        prior,
        sum(b["n"] for b in batches),
        len(unique),
        hashlib.sha256(payload).hexdigest(),
    )


def repeated(history, day):
    pos = bisect_left(history, day)
    return pos > 0 and history[pos - 1] >= day - timedelta(days=60)


def p2(v, signs):
    if not np.isfinite(v).all():
        return False
    up, down = [], []
    for i, sign in enumerate(signs, 1):
        if sign > 0:
            up.append(i)
        if sign < 0:
            down.append(i)
    return (
        min(len(up), len(down)) >= 3
        and 3 * sum(v[i] > v[i - 1] for i in up) >= 2 * len(up)
        and 3 * sum(v[i] < v[i - 1] for i in down) >= 2 * len(down)
        and 10 * sum(v[up]) * len(down) >= 13 * sum(v[down]) * len(up)
    )


def trade(m, buy, j):
    due = buy + 10
    assert due + 20 <= m.last
    if not m.buy[buy, j]:
        return 0.0, "miss"
    paid = m.o[buy, j] * (1 + m.rb[buy] + m.slip[buy, j])
    for sell in range(due, due + 21):
        if m.next_sell[sell, j] == sell:
            cash = m.o[sell, j] * (1 - m.rs[sell] - m.slip[sell, j])
            return cash / paid - 1, "late" if sell > due else "sold"
    last = m.c[: due + 21, j]
    return last[np.isfinite(last)][-1] / paid - 1, "stuck"


def summarize(rows):
    daily = defaultdict(list)
    for buy, j, net, status in rows:
        daily[buy].append(net)
    avg = fmean(map(fmean, daily.values())) if daily else None
    return len(rows), len(daily), f"{avg:.10%}" if daily else "—"


def first_only(rows):
    last = {}
    for row in rows:
        buy, j = row[:2]
        if j not in last or buy - last[j] >= 20:
            last[j] = buy
            yield row


def run():
    accepted, prior, raw, unique, digest = titles()
    assert CUT <= pd.Timestamp("2023-11-01")
    m = Market()
    assert m.days[-1] < CUT and m.days.is_monotonic_increasing
    volumes, signs = raw_tape(m)
    cal, codes = list(m.days.date), {c: j for j, c in enumerate(m.codes)}
    seen, missing = set(), 0
    rows = {k: [] for k in RULES}
    for day, uid, code, stage in accepted:
        buy = bisect_right(cal, day)
        t = buy - 1
        assert cal[t] <= day < cal[buy]
        if code not in codes:
            missing += 1
            continue
        j = codes[code]
        if (buy, j) in seen:
            continue
        seen.add((buy, j))
        pool = (
            m.pool[t]
            & np.isfinite(volumes[t])
            & np.isfinite(volumes[t - 1])
            & (m.c[t - 1] > 0)
            & np.isfinite(m.c[t - 1])
        )
        if not pool[j]:
            continue
        net, status = trade(m, buy, j)
        assert np.isfinite(net)
        record = buy, j, net, status
        rows[stage].append(record)
        if stage == "A":
            if repeated(prior[code], day):
                rows["R"].append(record)
            mean = np.mean(m.c[t, pool] / m.c[t - 1, pool] - 1)
            if (
                m.c[t, j] / m.c[t - 1, j] - 1 > mean
                and m.amt[t, j] >= 1.5 * m.adv[t, j]
            ):
                rows["U"].append(record)
            if p2(volumes[t - 10 : t + 1, j], signs[t - 9 : t + 1, j]):
                rows["V"].append(record)
    lines = [
        "# L-233 独立复算（未筛三对照）",
        "",
        (
            f"原始 {raw} 条，按 ID 去重 {unique} 条，W/A/F 入选 {len(accepted)} 条，"
            f"代码缺失 {missing} 条，同买入日同股保留最早一条后 {len(seen)} 条，"
            f"合格 {sum(len(rows[k]) for k in 'WAF')} 条。"
        ),
        f"行情读取截止 {cal[-1]}，最晚估值日上限 {cal[m.last]}。",
        "",
        "|规则|n|入场日数|日均净收益|未买入|延卖|滞留|去重后 n|剔除数|去重后日数|去重后日均净收益|",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for k, events in rows.items():
        assert len({e[:2] for e in events}) == len(events)
        assert events == sorted(events, key=lambda e: e[0])
        status = Counter(e[3] for e in events)
        first = list(first_only(events))
        n, days, ret = summarize(first)
        values = [
            k,
            *summarize(events),
            status["miss"],
            status["late"],
            status["stuck"],
            n,
            len(events) - n,
            days,
            ret,
        ]
        lines.append("|" + "|".join(map(str, values)) + "|")
    lines += [
        "",
        (
            "日均净收益为十交易日持有期净收益先同日等权、再跨入场日等权。"
            "买不到记零，延卖最多 20 日，滞留按最近收盘估值。"
            "各规则独立按合格机会去重，与上次保留的同股入场日相距至少 20 个交易日才再计入。"
        ),
        "",
        (
            "标题分类沿用 source233.classify。R 取全部按 ID 去重的 A 标题，"
            "回看 [有效日 − 60 自然日, 有效日)，不要求历史公告可交易。"
            "行情与资格基础数据用 scan.Market 和 L-173 raw_tape，"
            "独立计算交易日、R/U/V、买卖、费用及去重。"
        ),
        "",
        f"titles.json.gz SHA-256 `{digest}`。",
    ]
    output = "\n".join(lines) + "\n"
    (HERE / "REPLAY.md").write_text(output, encoding="utf-8")
    print(output)


if __name__ == "__main__":
    run()
