"""S5 事前筛选。只返回行业信号和计数；没有买后行情、成交模拟或未来标签。"""
from __future__ import annotations

import argparse

import numpy as np
import pandas as pd
from factorlab import store

FIRST = pd.Timestamp("2009-01-01")
WARM = pd.Timestamp("2008-01-01")
LAST = pd.Timestamp("2023-10-31")
SWITCH = pd.Timestamp("2021-07-30")
RULES = ("main", "probe", "relay", "fade")
FIELDS = ["date", "code", "close_adj", "volume", "amount", "is_st", "limit_up"]


def cutoff(end):
    end = pd.Timestamp(end)
    lock = store.lockbox_start("cn")
    if lock is None or end > LAST or end >= lock or end < FIRST:
        raise ValueError("截止日期必须落在允许的锁箱前研究期")
    return end


def industries(folder, end, codes):
    iv = pd.read_parquet(folder / "industry_pit.parquet", filters=[
        ("avail_date", "<=", end), ("system", "in", ["sw_old", "sw2021"]),
        ("backfilled", "==", False)])
    iv = iv.dropna(subset=["level2_name"]).copy()
    iv["start"] = iv["avail_date"].where(iv.system == "sw_old", iv.avail_date.clip(lower=SWITCH))
    iv["end"] = iv.end_date.fillna(end).clip(upper=end)
    old = iv.system == "sw_old"
    old_stop = pd.Timestamp("2021-07-29")
    iv["end"] = iv.end.mask(old & (iv.end > old_stop), old_stop)
    iv = iv[(iv.start <= iv.end) & (iv.end >= WARM)].copy()
    ix, keys = pd.factorize(iv.system + "/" + iv.level2_name, sort=True)
    iv["gid"] = ix + 1  # 0 表示未知，不发信号
    iv["j"] = codes.get_indexer(iv.code)
    if (iv.j < 0).any():
        raise ValueError("行业表含证券表以外的代码")
    return iv, keys


def group_matrix(iv, days, n_codes):
    groups = np.zeros((len(days), n_codes), dtype=np.int16)
    current = iv[(iv.start <= days[-1]) & (iv.end >= days[0])]
    starts = days.searchsorted(current.start)
    stops = days.searchsorted(current.end, side="right")
    for start, stop, col, gid in zip(starts, stops, current.j, current.gid):
        if groups[start:stop, col].any():
            raise ValueError("同一股票有重叠的行业记录")
        groups[start:stop, col] = gid
    return groups


def daily_features(end=LAST):
    """按年读取，逐个交易日更新状态；前收持股等权涨幅只用于截至 t 的 20 日过滤。"""
    end = cutoff(end)
    folder = store.market_dir("cn")
    codes = pd.Index(pd.read_parquet(folder / "securities.parquet", columns=["code"]).code)
    iv, keys = industries(folder, end, codes)
    n_groups, n_codes = len(keys) + 1, len(codes)
    age = np.zeros(n_codes, dtype=int)
    last_price = np.full(n_codes, np.nan)
    held = np.zeros(n_codes, dtype=bool)
    prior_group = np.zeros(n_codes, dtype=int)
    prior_valid = np.zeros(n_codes, dtype=bool)
    prior_strong = prior_lu = prior_valid.copy()
    prior_amount = np.zeros(n_codes)
    records = []
    for year in range(WARM.year, end.year + 1):
        lo = max(WARM, pd.Timestamp(year, 1, 1))
        hi = min(end, pd.Timestamp(year, 12, 31))
        raw = pd.read_parquet(folder / "prices.parquet", columns=FIELDS,
                              filters=[("date", ">=", lo), ("date", "<=", hi)])
        days = pd.DatetimeIndex(raw.date.unique()).sort_values()
        if days.empty:
            continue
        memberships = group_matrix(iv, days, n_codes)
        raw["j"] = codes.get_indexer(raw.code)
        if raw.j.min() < 0 or raw.duplicated(["date", "j"]).any():
            raise ValueError("证券代码未收录或个股日线重复")
        for groups, (day, bar) in zip(memberships, raw.groupby("date", sort=True), strict=True):
            live = bar[(bar.close_adj > 0) & (bar.volume > 0) & (bar.amount > 0)]
            j = live.j.to_numpy()
            p = live.close_adj.to_numpy()
            change = np.zeros(n_codes)
            change[j] = p / last_price[j] - 1
            age[j] += 1
            valid = np.zeros(n_codes, dtype=bool)
            valid[j] = (age[j] >= 120) & live.is_st.eq(False).fillna(False).to_numpy(bool)
            amount = np.zeros(n_codes)
            amount[j] = live.amount.to_numpy()
            amount[~valid] = 0
            breadth_ok = valid & prior_valid & np.isfinite(change)
            strong = breadth_ok & (change > .05)
            lu = np.zeros(n_codes, dtype=bool)
            lu[j] = live.limit_up.fillna(False).to_numpy(bool)
            lu &= valid
            same = groups == prior_group

            def bins(mask, weights=None):
                return np.bincount(groups[mask], None if weights is None else weights[mask],
                                   minlength=n_groups)

            def ratio(a, b):
                return np.divide(a, b, out=np.full(n_groups, np.nan), where=b > 0)

            N, NB, U = bins(valid), bins(breadth_ok), bins(lu)
            sector_cash = bins(valid, amount)
            prev_cash = np.bincount(prior_group, weights=prior_amount, minlength=n_groups)
            # 昨日行业归属决定今日的等权涨幅。暂停期间持有不动，复牌时计入跳变。
            nh = np.bincount(prior_group[held], minlength=n_groups)
            day_move = ratio(np.bincount(prior_group[held], weights=change[held],
                                         minlength=n_groups), nh)
            old_strong_count = np.bincount(prior_group[prior_strong], minlength=n_groups)
            unique = bins(strong) + old_strong_count - bins(same & strong & prior_strong)
            # 限于连续两天均有交易和行业归属者，避免停牌、转行造成假接棒。
            common = same & valid & prior_valid
            leader = common & prior_lu
            new = common & strong & ~prior_strong & ~prior_lu
            loses_share = ratio(bins(leader, amount), sector_cash) < ratio(bins(leader, prior_amount), prev_cash)
            gains_share = ratio(bins(new, amount), sector_cash) > ratio(bins(new, prior_amount), prev_cash)
            relay = (bins(leader) == 1) & (bins(new) >= 2) & loses_share & gains_share
            ids = bins(lu, np.arange(n_codes) + 1)  # 只在 U=1 时作为股票序号
            unknown_lu = np.zeros(n_codes, dtype=bool)
            unknown_lu[j] = live.limit_up.isna().to_numpy()
            row = pd.DataFrame({
                "n": N, "nb": NB, "u": U, "known_u": bins(valid & unknown_lu) == 0,
                "breadth": ratio(bins(strong), NB), "share": ratio(sector_cash, amount.sum()),
                "day_move": day_move, "unique": unique, "relay": relay, "probe_id": ids,
            }).iloc[1:].copy()
            row.index = keys
            row["known_date"] = day
            records.append(row)
            last_price[j] = p
            held[j] = valid[j]
            prior_group, prior_valid = groups, valid
            prior_strong, prior_lu, prior_amount = strong, lu, amount
    return pd.concat(records).rename_axis("industry").reset_index()


def select_signals(frame):
    rows = []
    for _, x in frame.groupby("industry", sort=True):
        x = x.sort_values("known_date").set_index("known_date").copy()
        ok = (x.n >= 10) & (x.nb >= 10) & x.known_u
        covered = ok.rolling(61).sum().eq(61)
        quiet = x.u.rolling(61).max().lt(3)
        runup = np.expm1(np.log1p(x.day_move).rolling(20).sum())
        base = covered & quiet & runup.lt(.10) & (x.index >= FIRST)
        b = x.breadth.rolling(2).mean() - x.breadth.shift(2).rolling(3).mean()
        ref = x.share.shift(2).rolling(20).median()
        v = x.share.rolling(2).mean() / ref.where(ref > 0)
        broad = b.ge(.10 - 1e-12) & x.unique.ge(3)
        vol = v.ge(1.25 - 1e-12)
        pulse = x.u.eq(1) & x.u.shift().eq(0)
        pos = np.flatnonzero(pulse)
        quick = np.zeros(len(x), dtype=bool)
        p1, p2, p3 = pos[:-2], pos[1:-1], pos[2:]
        ids = x.probe_id.to_numpy()
        quick[p3] = ((p3 - p1 <= 59) & (p3 - p2 < p2 - p1) & (ids[p3] != ids[p2]))
        x["fading"] = (ok & ok.shift(fill_value=False) & x.u.shift().ge(3) & x.u.le(1)
                       & x.breadth.lt(x.breadth.shift()) & x.share.lt(x.share.shift()))
        x["base"], x["broad"], x["vol"] = base, base & broad, base & vol
        x["main"] = base & broad & vol
        x["probe"] = base & vol & quick
        x["relay"] = base & vol & x.u.shift().eq(1) & x.relay
        rows.append(x[["industry", "n", "base", "broad", "vol", "main", "probe", "relay", "fading"]])
    all_days = pd.concat(rows).reset_index()
    # 安静行业 U_{t-1}<3；同日 fading 的行业必然是另一个。
    all_days["fade"] = all_days.main & all_days.groupby("known_date").fading.transform("any")
    return all_days


def events(selected):
    found = []
    for rule in RULES:
        for _, x in selected.groupby("industry"):
            x = x.sort_values("known_date")
            rising = x[rule] & ~x[rule].shift(fill_value=False)
            last = -11
            for i in np.flatnonzero(rising):
                if i - last > 10:
                    r = x.iloc[i]
                    found.append((r.known_date, r.industry, rule, r.n))
                    last = i
    result = pd.DataFrame(found, columns=["known_date", "industry", "rule", "n"])
    result["known_date"] = pd.to_datetime(result.known_date)
    result["n"] = result.n.astype(int)
    return result.sort_values(["known_date", "industry", "rule"], ignore_index=True)


def rotation_signals(end=LAST):
    return events(select_signals(daily_features(end)))


def count(selected, issued):
    for label in ("base", "broad", "vol", *RULES):
        raw = selected[selected[label]]
        print(label, "raw", len(raw), "days", raw.known_date.nunique())
    for rule in RULES:
        part = issued[issued.rule == rule]
        print(rule, "events/dates", [(len(x), x.known_date.nunique()) for x in
              (part, part[part.known_date.dt.year < 2017], part[part.known_date.dt.year >= 2017])],
              "N 10-19/20-39/40+", [int(v) for v in
              pd.cut(part.n, [9, 19, 39, np.inf]).value_counts(sort=False)])
    x = selected[selected.base]
    print("base N 10-19/20-39/40+", pd.cut(x.n, [9, 19, 39, np.inf]).value_counts(sort=False).tolist())


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--end", default=str(LAST.date()))
    cli.add_argument("--verify-prefix", metavar="YYYY-MM-DD")
    args = cli.parse_args()
    selected = select_signals(daily_features(args.end))
    issued = events(selected)
    count(selected, issued)
    if args.verify_prefix:
        stop = cutoff(args.verify_prefix)
        if stop >= cutoff(args.end):
            cli.error("截断日须早于截止日")
        actual = rotation_signals(stop)
        pd.testing.assert_frame_equal(issued[issued.known_date <= stop].reset_index(drop=True), actual)
        print("raw-prefix OK", stop.date(), len(actual))
