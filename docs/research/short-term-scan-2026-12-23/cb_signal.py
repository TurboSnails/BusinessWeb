"""候选 C：转债一周相对正股超跌。只出信号、对照名单和能否成交，不算任何收益。

    p = load()                       # 对齐面板，日期 × 转债，截到 2023-10-31
    sig = signals(p)                 # 每周最后一个交易日一行一券：t, j, code, score, beta, group, ...
    ctl = controls2(p, sig)          # 第二对照：同日正股涨跌相近、转债自身没有超跌的券
    f = fills(p, sig)                # 主口径 t+1 开盘买、t+6 开盘卖；price="close" 为报告口径

定义来自 skeptic-R1.md 候选 C，加 data-R2.md 的三处修改：
- 强赎 / 到期只用当时已知的信息：公告日 ≤ t 的强赎公告、发行时即知的到期日；不用事后的最后交易日或摘牌日。
- 超跌 = 转债 5 日涨幅 − β × 转股价值 5 日涨幅；β 是转债日涨幅对转股价值日涨幅的回归斜率（带截距），只用 t 之前 60 日、至少 40 日。
- 取最低 10%，最少 10 只、最多 20 只；可选不足 10 只的周不出信号。
controls2 未采用，run_cb.py 用 PLAN.md 的第二对照定义。
已知限制：下修转股价当周，转股价值跳升而转债涨得少，会被算成「超跌」。定义不改，signals 用 cp_cut 列标出。
"""
from __future__ import annotations

import gzip
import json
import math
import re
import sys
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[3]
CUT = "2023-10-31"
START = "2018-01-01"
SINA = ROOT / "research-py/factor-data/cn/cb/sina_daily.parquet"
SNAP = ROOT / "docs/research/cbond-double-low-2026-11-30/inputs.json.gz"
NOTICES = ROOT / "docs/research/full-rebacktest-2026-12-22/alt/inputs/cb-redemption-notices.json"

MIN_LISTED, MIN_PRICE, H5, BETA_N, BETA_MIN = 60, 90.0, 5, 60, 40
FRAC, MIN_PICK, MAX_PICK, HOLD, MAX_WAIT = 0.1, 10, 20, 5, 20
MATURITY_BUFFER = 30                       # 自然日：离到期不足这么久的不买
CTL_BAND = 0.02
LIMIT_FROM, LIMIT = "2022-08-01", 0.20     # 转债涨跌幅限制
VOL_UNIT = 1.0                             # 新浪成交量 × VOL_UNIT = 张数（依据见 data-R3.md）


def _decode(xs, scale):
    out, run = [], 0
    for v in xs:
        if v is None:
            out.append(np.nan)
        else:
            run += v
            out.append(run / scale)
    return np.array(out, float)


def load(end: str = CUT) -> SimpleNamespace:
    assert end <= CUT, "锁箱：不读 2023-11 以后"
    sys.path.insert(0, str(ROOT / "research-py"))
    from factorlab import store

    stock = store.load_panel("cn", ["open_adj", "close_adj", "close"])
    days = stock["close_adj"].index
    days = days[(days >= "2017-01-01") & (days <= end)]

    with gzip.open(SNAP, "rt", encoding="utf-8") as fh:
        snap = json.load(fh)
    info = {r["SECURITY_CODE"]: r for r in snap["cb_list"]}
    sina = pd.read_parquet(SINA)
    sina["date"] = pd.to_datetime(sina["date"])
    assert sina["date"].max() <= pd.Timestamp(CUT)
    wide = {k: sina.pivot(index="date", columns="code", values=k).reindex(days) for k in ("open", "high", "low", "close", "volume")}
    codes = [c for c in wide["close"].columns if c in info and c in snap["cb_daily_cols"]]
    wide = {k: v[codes] for k, v in wide.items()}

    sdates = pd.to_datetime(snap["dates"])
    snap_close, prem, cprice = (pd.DataFrame(np.nan, index=sdates, columns=codes) for _ in range(3))
    for c in codes:
        x = snap["cb_daily_cols"][c]
        pos = np.cumsum(np.array(x["d"], int))
        col = snap_close.columns.get_loc(c)
        for frame, key, scale in ((snap_close, "c", 1000), (prem, "r", 100), (cprice, "p", 100)):
            frame.iloc[pos, col] = _decode(x[key], scale)
    snap_close, prem, cprice = (f.reindex(days) for f in (snap_close, prem, cprice))

    listing = pd.Series({c: pd.Timestamp(info[c]["LISTING_DATE"][:10]) for c in codes})
    on = pd.DataFrame(days.to_numpy()[:, None] >= listing[codes].to_numpy()[None, :], index=days, columns=codes)
    wide = {k: v.where(on) for k, v in wide.items()}
    prem, cprice, snap_close = prem.where(on), cprice.where(on), snap_close.where(on)

    with open(NOTICES, encoding="utf-8") as fh:
        notices = json.load(fh)["data"]
    notice = pd.Series({c: pd.Timestamp(notices[c][0]) if c in notices and notices[c][0] else pd.NaT for c in codes})
    maturity = {}
    for c in codes:
        r = info[c]
        n = len(re.findall(r"\d+(?:\.\d+)?\s*[%％]", r.get("INTEREST_RATE_EXPLAIN") or ""))
        maturity[c] = pd.Timestamp(r["VALUE_DATE"][:10]) + pd.DateOffset(years=n) if r.get("VALUE_DATE") and n >= 3 else pd.NaT

    stock_of = {c: str(info[c]["CONVERT_STOCK_CODE"]) for c in codes}
    pick = lambda k: stock[k].reindex(index=days, columns=[stock_of[c] for c in codes]).set_axis(codes, axis=1)
    return SimpleNamespace(
        days=days, codes=np.array(codes), stock_of=stock_of,
        open=wide["open"], high=wide["high"], low=wide["low"], close=wide["close"], volume=wide["volume"],
        amount=wide["volume"] * VOL_UNIT * wide["close"],
        premium=prem, conv_price=cprice, conv_value=snap_close / (1 + prem / 100), snap_close=snap_close,
        stock_open=pick("open_adj"), stock_close=pick("close_adj"), stock_close_raw=pick("close"),
        listed_days=wide["close"].notna().cumsum(), notice=notice, maturity=pd.Series(maturity),
    )


def week_ends(days: pd.DatetimeIndex, start: str = START) -> np.ndarray:
    s = pd.Series(np.arange(len(days)), index=days)
    t = s.groupby(days.to_period("W")).last().to_numpy()
    return t[days[t] >= pd.Timestamp(start)]


def tradable(p) -> np.ndarray:
    return (p.volume.to_numpy(float) > 0) & np.isfinite(p.open.to_numpy(float)) & np.isfinite(p.close.to_numpy(float))


def restricted(p, t: int) -> np.ndarray:
    """t 日收盘时已经知道不该买的：强赎公告日 ≤ t，或离到期不足 MATURITY_BUFFER 天。"""
    d = p.days[t]
    called = (p.notice.reindex(p.codes) <= d).to_numpy()
    near = (p.maturity.reindex(p.codes) <= d + pd.Timedelta(days=MATURITY_BUFFER)).to_numpy()
    return called | near


def beta_at(rb: np.ndarray, rs: np.ndarray) -> np.ndarray:
    """rb、rs：(≤60, N) 日涨幅。成对缺失剔除；有效日 < BETA_MIN 或自变量无波动 → NaN。"""
    m = np.isfinite(rb) & np.isfinite(rs)
    n = m.sum(0)
    x, y = np.where(m, rs, 0.0), np.where(m, rb, 0.0)
    with np.errstate(invalid="ignore", divide="ignore"):
        mx, my = x.sum(0) / n, y.sum(0) / n
        sxx = (x * x).sum(0) - n * mx * mx
        b = ((x * y).sum(0) - n * mx * my) / sxx
    return np.where((n >= BETA_MIN) & (sxx > 1e-12), b, np.nan)


def pick_count(n: int) -> int:
    return 0 if n < MIN_PICK else min(max(math.ceil(FRAC * n), MIN_PICK), MAX_PICK)


def _terciles(x: np.ndarray) -> np.ndarray:
    r = x.argsort(kind="stable").argsort()
    return r * 3 // len(x)


def features(p, t: int) -> dict:
    """t 日收盘可知的全部量；不碰 t 之后的任何一行。"""
    lo = max(t - BETA_N - 1, 0)
    cb = p.close.iloc[lo: t + 1].to_numpy(float)
    cv = p.conv_value.iloc[lo: t + 1].to_numpy(float)
    traded = (p.volume.iloc[lo: t + 1].to_numpy(float) > 0)
    with np.errstate(invalid="ignore", divide="ignore"):
        rb = np.where(traded[1:], cb[1:] / cb[:-1] - 1, np.nan)
        rs = cv[1:] / cv[:-1] - 1
        r5b = cb[-1] / cb[-1 - H5] - 1
        r5v = cv[-1] / cv[-1 - H5] - 1
        st = p.stock_close.iloc[t - H5: t + 1].to_numpy(float)
        r5s = st[-1] / st[0] - 1
    beta = beta_at(rb[:-1], rs[:-1])                      # 去掉 t 当天
    score = r5b - beta * r5v
    price = cb[-1]
    prem = p.premium.iloc[t].to_numpy(float)
    ok = (traded[-1] & (p.listed_days.iloc[t].to_numpy() >= MIN_LISTED) & (price >= MIN_PRICE)
          & np.isfinite(prem) & np.isfinite(score) & np.isfinite(r5s) & ~restricted(p, t))
    cp = p.conv_price.iloc[t - H5: t + 1].to_numpy(float)
    return dict(score=score, beta=beta, r5_cb=r5b, r5_cv=r5v, r5_stock=r5s, price=price, premium=prem, eligible=ok,
                cp_cut=cp[-1] < cp[0] * 0.98)


def signals(p, start: str = START) -> pd.DataFrame:
    """选中的券。同时给第一对照的分组 group = 价格三分位 × 3 + 溢价率三分位（在当日全部可选券里分）。"""
    rows = []
    for t in week_ends(p.days, start):
        if t < BETA_N + 1:
            continue
        f = features(p, t)
        j = np.where(f["eligible"])[0]
        k = pick_count(len(j))
        if not k:
            continue
        group = _terciles(f["price"][j]) * 3 + _terciles(f["premium"][j])
        order = np.lexsort((p.codes[j], f["score"][j]))[:k]
        for a in order:
            b = j[a]
            rows.append((t, p.days[t], int(b), p.codes[b], f["score"][b], f["beta"][b], int(group[a]), len(j),
                         bool(f["cp_cut"][b])))
    return pd.DataFrame(rows, columns=["t", "date", "j", "code", "score", "beta", "group", "n_eligible", "cp_cut"])


def groups(p, t: int) -> pd.Series:
    """第一对照用：t 日全部可选券的分组标签（含被选中的，算对照时自行剔除）。"""
    f = features(p, t)
    j = np.where(f["eligible"])[0]
    return pd.Series(_terciles(f["price"][j]) * 3 + _terciles(f["premium"][j]), index=p.codes[j])


def controls2(p, sig: pd.DataFrame) -> pd.DataFrame:
    """未采用，run_cb.py 用 PLAN.md 的定义（超跌值 30%–70% 分位里转债自身 5 日涨幅最接近的 10 只）。

    本函数原定义：未被选中、正股 5 日涨幅相差 ≤ CTL_BAND、超跌分 ≥ 当日中位数。
    """
    rows = []
    for t, g in sig.groupby("t"):
        f = features(p, int(t))
        chosen = np.zeros(len(p.codes), bool)
        chosen[g["j"].to_numpy()] = True
        base = f["eligible"] & ~chosen & (f["score"] >= np.median(f["score"][f["eligible"]]))
        for j in g["j"]:
            for m in np.where(base & (np.abs(f["r5_stock"] - f["r5_stock"][j]) <= CTL_BAND))[0]:
                rows.append((int(t), int(j), int(m), p.codes[m]))
    return pd.DataFrame(rows, columns=["t", "j", "ctl_j", "ctl_code"])


def fills(p, sig: pd.DataFrame, price: str = "open") -> pd.DataFrame:
    """t+1 买、t+1+HOLD 卖（price="open" 主口径，"close" 报告口径）。
    买不进（停牌、无成交、开盘或收盘顶在涨停）不顺延；卖不出顺延最多 MAX_WAIT 日。
    status：ok / no_buy / deferred / no_exit（顺延期内没有可卖日，通常已摘牌，终值由回测处理）/ past（超出数据末）。"""
    px = getattr(p, price).to_numpy(float)
    prev = p.close.shift(1).to_numpy(float)
    ok = tradable(p)
    lim = np.asarray(p.days >= pd.Timestamp(LIMIT_FROM))[:, None]
    with np.errstate(invalid="ignore"):
        buy = ok & ~(lim & (px >= prev * (1 + LIMIT) - 0.005))
        sell = ok & ~(lim & (px <= prev * (1 - LIMIT) + 0.005))
    T = len(p.days)
    out = []
    for t, j in zip(sig["t"], sig["j"]):
        ie, plan = t + 1, t + 1 + HOLD
        if plan >= T:
            out.append((ie, -1, "past"))
        elif not buy[ie, j]:
            out.append((ie, -1, "no_buy"))
        else:
            x = next((i for i in range(plan, min(plan + MAX_WAIT + 1, T)) if sell[i, j]), -1)
            status = "ok" if x == plan else "deferred" if x > 0 else "past" if plan + MAX_WAIT >= T else "no_exit"
            out.append((ie, x, status))
    return pd.concat([sig.reset_index(drop=True), pd.DataFrame(out, columns=["entry", "exit", "status"])], axis=1)


def main() -> None:
    p = load()
    sig = signals(p)
    per = sig.groupby("date").size()
    y = sig["date"].dt.year
    print("转债", len(p.codes), "面板", p.days[0].date(), p.days[-1].date())
    print("信号日", len(per), "笔", len(sig), "每周只数 min/中位/max", per.min(), int(per.median()), per.max())
    print("逐年 信号日", per.groupby(per.index.year).size().to_dict())
    print("逐年 笔", y.value_counts().sort_index().to_dict())
    print("可选只数中位（逐年）", sig.groupby(y)["n_eligible"].median().astype(int).to_dict())
    print("2022-08 前 / 后 信号日", int((per.index < LIMIT_FROM).sum()), int((per.index >= LIMIT_FROM).sum()))
    print("选中时本周下修过转股价的占比 %", round(100 * sig["cp_cut"].mean(), 2))
    for price in ("open", "close"):
        f = fills(p, sig, price)
        s = f["status"].value_counts()
        print(f"成交（{price}）", s.to_dict(), "能买进 %", round(100 * (1 - s.get("no_buy", 0) / len(f)), 2))
    c = controls2(p, sig)
    n = c.groupby(["t", "j"]).size().reindex(pd.MultiIndex.from_frame(sig[["t", "j"]]), fill_value=0)
    print("第二对照成员数 中位", int(n.median()), "一只都没有的占比 %", round(100 * (n == 0).mean(), 2), "不足 3 只 %", round(100 * (n < 3).mean(), 2))


if __name__ == "__main__":
    main()
