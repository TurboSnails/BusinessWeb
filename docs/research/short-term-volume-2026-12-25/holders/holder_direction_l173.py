"""L-173 仅事后核对董监高本人净方向。原始行和股票日明细不落盘。"""
from collections import Counter
from datetime import timedelta
from decimal import Decimal, InvalidOperation
import json
from pathlib import Path
import unicodedata

import numpy as np
import pandas as pd
import pyarrow.parquet as pq
from scipy.stats import t as student

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
EXCHANGE = ROOT / "data-raw/insider-buyback-cn/raw/exchange_insider"
PRICES = ROOT / "research-py/factor-data/cn/prices.parquet"
START, END = "2010-01-04", "2023-08-15"
ROLES = {"董事", "独立董事", "监事", "高级管理人员", "高管", "董秘"}
COLUMNS = ["code", "date", "open", "close", "volume", "is_suspended"]


def source_rows(ex):
    for month in pd.period_range(START, END, freq="M"):
        folder = EXCHANGE / ex / str(month)
        meta = json.loads((folder / "_meta.json").read_text(encoding="utf8"))
        count = 0
        for page in sorted(folder.glob("p*.json")):
            obj = json.loads(page.read_text(encoding="utf8"))
            rows = obj["result"] if ex == "sse" else obj[0]["data"]
            count += len(rows)
            yield from rows
        if not meta["complete"] or count != meta["total"]:
            raise ValueError(f"Incomplete {ex} month {month}")


def person(value):
    return unicodedata.normalize("NFKC", value or "").strip()


def number(value):
    try:
        return Decimal(str(value).replace(",", ""))
    except InvalidOperation:
        return None


def select_rows(ex, rows):
    """按 L054 的字段组合去重，只传递代码、实际变动日、整数股。"""
    seen, kept, audit = set(), [], Counter()
    sh = ex == "sse"
    for row in rows:
        day = row["CHANGE_DATE" if sh else "jyrq"][:10]
        if not START <= day <= END:
            continue
        audit["in_period"] += 1
        reason = row["CHANGE_REASON" if sh else "bdyy"]
        if reason not in {"二级市场买卖", "竞价交易"}:
            audit["other_reason"] += 1
            continue
        code = row["COMPANY_CODE" if sh else "zqdm"]
        if (sh and row["STOCK_TYPE"] != "A股") or (not sh and not code.startswith(("00", "30"))):
            audit["other_share_type"] += 1
            continue
        if not sh and row.get("gxlb") != "本人":
            audit["not_self_or_unknown"] += 1
            continue
        role = row["DUTY" if sh else "zw"]
        if not ROLES.intersection((role or "").split("、")):
            audit["other_role"] += 1
            continue
        who, trader = (row["NAME"], row["NAME"]) if sh else (row["ggxm"], row["gdxm"])
        if not person(who) or person(who) != person(trader):
            audit["identity_uncertain"] += 1
            continue
        units = number(row["CHANGE_NUM" if sh else "bdgs"])
        if units is None or not units.is_finite():
            raise ValueError("Invalid share amount")
        shares = units * (1 if sh else 10000)
        if shares != int(shares):
            raise ValueError("Fractional share")
        price = number(row["CURRENT_AVG_PRICE" if sh else "bdjj"])
        key = (code, day, who, trader, role, shares, price, reason, (row.get("FORM_DATE") or "")[:10])
        if key in seen:
            audit["duplicate"] += 1
            continue
        seen.add(key)
        kept.append((code, day, int(shares)))
    audit["kept"] = len(kept)
    return kept, dict(audit)


def net_days(rows):
    df = pd.DataFrame(rows, columns=["code", "date", "shares"])
    df["date"] = pd.to_datetime(df.date)
    net = df.groupby(["code", "date"], as_index=False).shares.sum()
    events = net.loc[net.shares != 0, ["code", "date"]].copy()
    events["buy"] = net.shares > 0
    return events.reset_index(drop=True), int((net.shares == 0).sum())


def signals(events, prices):
    """交易日历取全市场日期并集。缺行、非交易日不顺延，停牌不跳过。"""
    calendar = pd.DatetimeIndex(prices.date.unique()).sort_values()
    end = calendar.get_indexer(events.date)
    indices = end[:, None] - np.arange(10, -1, -1)
    keys = pd.MultiIndex.from_arrays([
        np.repeat(events.code.to_numpy(), 11), calendar.take(indices.clip(min=0).ravel())
    ])
    values = prices.set_index(["code", "date"], verify_integrity=True).reindex(keys)
    op, close, vol = (values[c].to_numpy(float).reshape(-1, 11) for c in ["open", "close", "volume"])
    valid = (indices >= 0) & values.is_suspended.eq(False).fillna(False).to_numpy(bool).reshape(-1, 11)
    for v in (op, close, vol):
        valid &= np.isfinite(v) & (v > 0)
    up, down = close[:, 1:] > op[:, 1:], close[:, 1:] < op[:, 1:]
    more, less = vol[:, 1:] > vol[:, :-1], vol[:, 1:] < vol[:, :-1]
    nu, nd = up.sum(1), down.sum(1)
    vu = np.where(up, vol[:, 1:], 0).sum(1)
    vd = np.where(down, vol[:, 1:], 0).sum(1)
    valid3, valid11 = valid[:, -3:].all(1), valid.all(1)
    mixed = valid11 & (nu >= 3) & (nd >= 3)
    return events.assign(
        valid3=valid3, valid11=valid11, mixed=mixed,
        P0=valid3 & down[:, -2] & less[:, -2] & up[:, -1] & more[:, -1],
        P2=mixed & (3 * (up & more).sum(1) >= 2 * nu)
        & (3 * (down & less).sum(1) >= 2 * nd) & (10 * vu * nd >= 13 * vd * nu),
    )


def match(events):
    parts = []
    for _, group in events.groupby(events.date.dt.year):
        lo, hi = group.date.min() - timedelta(days=45), group.date.max()
        if hi > pd.Timestamp(END):
            raise ValueError("Outside diagnostic period")
        prices = pq.read_table(PRICES, columns=COLUMNS,
                               filters=[("date", ">=", lo), ("date", "<=", hi)]).to_pandas()
        if prices.loc[prices.date < group.date.min(), "date"].nunique() < 10:
            raise ValueError("Insufficient calendar padding")
        parts.append(signals(group, prices))
    return pd.concat(parts, ignore_index=True)


def ratio(num, den):
    return num / den if den else None


def frequencies(frame, signal):
    buy, hit = frame.buy, frame[signal]
    b, s = int(buy.sum()), int((~buy).sum())
    bh, sh = int((buy & hit).sum()), int((~buy & hit).sum())
    return dict(net_buy=b, net_sell=s, buy_hits=bh, sell_hits=sh,
                hit_given_buy=ratio(bh, b), hit_given_sell=ratio(sh, s),
                buy_given_hit=ratio(bh, bh + sh), base_buy=ratio(b, b + s))


def paired(frame, signal):
    both = frame.groupby(["code", "buy"])[signal].mean().unstack().reindex(columns=[True, False]).dropna()
    diff = both[True] - both[False]
    n = len(diff)
    result = dict(companies=n, buy_rate=None, sell_rate=None, difference=None,
                  ci95=None, t=None, p_two_sided=None)
    if n:
        result.update(buy_rate=float(both[True].mean()), sell_rate=float(both[False].mean()),
                      difference=float(diff.mean()))
    if n >= 2 and diff.std() > 0:
        se = diff.std() / np.sqrt(n)
        t = diff.mean() / se
        width = student.ppf(.975, n - 1) * se
        result.update(ci95=[float(diff.mean() - width), float(diff.mean() + width)],
                      t=float(t), p_two_sided=float(2 * student.sf(abs(t), n - 1)))
    return result


def summary(frame, signal):
    return dict(overall=frequencies(frame, signal), paired=paired(frame, signal),
                by_year={str(year): frequencies(g, signal) for year, g in frame.groupby(frame.date.dt.year)},
                by_exchange={ex: frequencies(g, signal) for ex, g in frame.groupby("exchange")})


def main():
    rows, audit = [], {}
    for ex in ("sse", "szse"):
        trades, audit[ex] = select_rows(ex, source_rows(ex))
        rows.extend(trades)
    events, zeros = net_days(rows)
    matched = match(events)
    matched["exchange"] = np.where(matched.code.str.startswith("6"), "sse", "szse")
    report = dict(plan="9e8fed47a", period=[START, END], source_rows=audit, zero_net_days=zeros,
                  nonzero_days=len(events), net_buy_days=int(events.buy.sum()), stocks=int(events.code.nunique()),
                  P0=summary(matched[matched.valid3], "P0"), P2=summary(matched[matched.valid11], "P2"),
                  P2_min3_each=summary(matched[matched.mixed], "P2"))
    (HERE / "holder_direction_l173.json").write_text(
        json.dumps(report, ensure_ascii=False, allow_nan=False, indent=2) + "\n", encoding="utf8")


if __name__ == "__main__":
    main()
