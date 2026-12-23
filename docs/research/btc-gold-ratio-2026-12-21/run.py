"""BTC/黄金比值（BTC 能换几盎司黄金）择时探索。规则在运行前写死，见 SPEC.md。

数据：Bitstamp BTC/USD 日收盘（L-039 原始文件 + 2026-12-21 新取）；Yahoo GC=F 黄金期货近月日收盘。
按黄金交易日对齐；信号用当日收盘，次一交易日起持仓；每次切换收 0.2% 成本（卖 0.1% + 买 0.1%）。
"""
import json, glob, math, datetime as dt
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
COST = 0.002


def load_btc():
    px = {}
    files = sorted(glob.glob(str(ROOT / "data-raw/crypto-trend/raw/bitstamp-btcusd-*.json"))) + [str(HERE / "inputs/bitstamp_btcusd_recent.json")]
    for f in files:
        for r in json.load(open(f))["data"]["ohlc"]:
            d = dt.datetime.fromtimestamp(int(r["timestamp"]), dt.timezone.utc).date()
            c = float(r["close"])
            if c > 0:
                px[d] = c
    return px


def load_gold():
    r = json.load(open(HERE / "inputs/yahoo_gc.json"))["chart"]["result"][0]
    out = {}
    for t, c in zip(r["timestamp"], r["indicators"]["quote"][0]["close"]):
        if c:
            out[dt.datetime.fromtimestamp(t, dt.timezone(dt.timedelta(hours=-5))).date()] = float(c)
    return out


btc, gold = load_btc(), load_gold()
dates = sorted(d for d in gold if d in btc)
B = [btc[d] for d in dates]
G = [gold[d] for d in dates]
R = [b / g for b, g in zip(B, G)]
LR = [math.log(x) for x in R]
N = len(dates)


def sma(xs, n, i):
    return sum(xs[i - n + 1:i + 1]) / n if i >= n - 1 else None


# ---------- 信号：1 = 持 BTC，0 = 持黄金 ----------
def sig_band_literal():  # S1 图上两条带（事后画线，只作示意）
    s, st = [], 0
    for r in R:
        if r <= 13: st = 1
        elif r >= 36: st = 0
        s.append(st)
    return s


def sig_zscore(win=1008, lo=-1.0, hi=1.0):  # S2 不偷看：对过去 4 年对数比值的 z 分
    s, st = [], None
    for i in range(N):
        if i < win:
            s.append(None); continue
        w = LR[i - win + 1:i + 1]
        m = sum(w) / win
        sd = (sum((x - m) ** 2 for x in w) / (win - 1)) ** 0.5
        z = (LR[i] - m) / sd
        if st is None: st = 1 if z < 0 else 0
        if z <= lo: st = 1
        elif z >= hi: st = 0
        s.append(st)
    return s


def sig_ma(series, n=200):  # S3 比值 > 200 日均线持 BTC；S4 对照：BTC 美元价 > 200 日均线
    out = []
    for i in range(N):
        m = sma(series, n, i)
        out.append(None if m is None else (1 if series[i] > m else 0))
    return out


def run(sig, start, end, mode="switch"):
    idx = [i for i in range(N) if start <= dates[i] <= end]
    eq, curve, pos_prev, switches, held = 1.0, [], None, 0, 0
    for k in range(1, len(idx)):
        i0, i1 = idx[k - 1], idx[k]
        rb, rg = B[i1] / B[i0] - 1, G[i1] / G[i0] - 1
        if mode == "btc": r = rb
        elif mode == "gold": r = rg
        elif mode == "5050":
            if k == 1 or dates[i0].month != dates[idx[k - 2]].month:
                wb = 0.5
            r = wb * rb + (1 - wb) * rg
            wb = wb * (1 + rb) / (1 + r)
        else:
            p = sig[i0]
            if p is None: return None
            r = rb if p == 1 else rg
            if pos_prev is not None and p != pos_prev:
                r -= COST; switches += 1
            pos_prev = p; held += p
        eq *= 1 + r
        curve.append(eq)
    yrs = (dates[idx[-1]] - dates[idx[0]]).days / 365.25
    peak, mdd = 0, 0
    for v in curve:
        peak = max(peak, v); mdd = min(mdd, v / peak - 1)
    rets = [curve[0] - 1] + [curve[j] / curve[j - 1] - 1 for j in range(1, len(curve))]
    mu = sum(rets) / len(rets); sd = (sum((x - mu) ** 2 for x in rets) / (len(rets) - 1)) ** 0.5
    ppy = len(rets) / yrs
    return dict(cagr=eq ** (1 / yrs) - 1, mdd=mdd, vol=sd * ppy ** 0.5, sharpe=mu / sd * ppy ** 0.5,
                switches=switches, btc_share=held / max(1, len(rets)) if mode == "switch" else None)


SIG = {
    "S1 图上两条带(事后)": sig_band_literal(),
    "S2 4年z分均值回归": sig_zscore(),
    "S3 比值>200日均线": sig_ma(R),
    "S4 对照 BTC价>200日均线": sig_ma(B),
}
PERIODS = [("2016-01-01", "2026-12-21", "全段 2016–今"), ("2016-01-01", "2020-12-31", "前半 2016–2020"),
           ("2021-01-01", "2026-12-21", "后半 2021–今"), ("2020-01-01", "2026-12-21", "2020–今")]

if __name__ == "__main__":
    print(f"数据 {dates[0]} → {dates[-1]}，{N} 个共同交易日；最新比值 {R[-1]:.2f} 盎司")
    for s, e, label in PERIODS:
        s, e = dt.date.fromisoformat(s), dt.date.fromisoformat(e)
        print(f"\n== {label}")
        rows = [("持有 BTC", run(None, s, e, "btc")), ("持有黄金", run(None, s, e, "gold")), ("50/50 月再平衡", run(None, s, e, "5050"))]
        rows += [(k, run(v, s, e)) for k, v in SIG.items()]
        for name, m in rows:
            if m is None: print(f"{name:<22} 信号不足"); continue
            extra = f" 切换{m['switches']:>3}次 BTC占{m['btc_share']:.0%}" if m["btc_share"] is not None else ""
            print(f"{name:<22} 年化{m['cagr']:>7.1%} 回撤{m['mdd']:>7.1%} 波动{m['vol']:>6.1%} 夏普{m['sharpe']:>5.2f}{extra}")
    # 晚一天执行敏感性（全段）
    print("\n== 晚一天执行（全段）")
    s, e = dt.date(2016, 1, 1), dt.date(2026, 12, 21)
    for k, v in SIG.items():
        m = run([None] + v[:-1], s, e)
        print(f"{k:<22} 年化{m['cagr']:>7.1%} 回撤{m['mdd']:>7.1%}")
    # 当前读数
    z = sig_zscore(); print(f"\n当前：比值 {R[-1]:.2f}；S2 {'BTC' if z[-1] else '黄金'}；S3 {'BTC' if SIG['S3 比值>200日均线'][-1] else '黄金'}（200日均线 {sma(R,200,N-1):.2f}）；S4 {'BTC' if SIG['S4 对照 BTC价>200日均线'][-1] else '黄金'}")
    # 比值历次 ≤13 区间后 1 年 BTC/黄金比值变化（事件统计）
    print("\n== 比值首次跌入 ≤13 后 12 个月比值变化（间隔至少 1 年的独立事件）")
    last = None
    for i in range(N):
        if R[i] <= 13 and (i == 0 or R[i - 1] > 13) and (last is None or (dates[i] - last).days > 365) and R[i] > 3:
            j = next((k for k in range(i, N) if (dates[k] - dates[i]).days >= 365), None)
            print(f"{dates[i]} 比值 {R[i]:.1f} → {'未满一年' if j is None else f'{R[j]:.1f}（{R[j]/R[i]-1:+.0%}），期间最低 {min(R[i:j+1]):.1f}'}")
            last = dates[i]
