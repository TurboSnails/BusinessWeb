"""A 股事件研究（逐笔窗口）。

约定（R16「主力痕迹」研究，docs/research/zhuli-orderflow-2026-12-08/）：
- 事件 = (code, known_date)：known_date 当日收盘后（或当日公告）信息才公开；
- 成交：known_date 之后第一个交易日开盘买入；当日停牌或开盘价 ≥ 涨停价（基准价 × (1 + 比例) 取到分；含一字涨停）→ 记为「买不进」，不顺延；
- 持有 H 个交易日：第 entry+H 个交易日开盘卖出；该日停牌或开盘价 ≤ 跌停价 → 顺延到下一个能卖的交易日（最多 20 天）；
- 成本：佣金 + 过户费 + 当日印花税（backtest.cost_model）+ 按 t 之前 20 日成交额中位数分档的滑点（backtest.slippage_model），买卖各一次；
- 对照：同一 known_date、同一「流通市值五分位 × 过去 20 日涨幅五分位」格子里全部合格股票，同样 t+1 开盘买（买不进的剔除）、
  持有 H 日开盘卖的平均毛收益；主读数 = 事件净收益 − 对照毛收益（对照不扣成本 = 与「什么都不做、拿着同类股票」比）；
- 合格股票池：上市满 120 个交易日、非 ST、当日未停牌且有成交、t 之前 20 日成交额中位数 ≥ 300 万、剔除当日合格股票里流通市值最小 30%；
- 锁箱：只用 store.read_prices 默认截断后的数据；探索 / 截面验证按 guard.split_codes；卖出日须早于锁箱起点前 1 个月（embargo）。
"""
from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import pandas as pd

from . import store
from .backtest import cost_model, slippage_model
from .evaluate import nw_tstat
from .guard import TrialLedger, split_codes, stable_hash

FIELDS = ["open", "open_adj", "close_adj", "ref_close", "limit_ratio", "limit_up", "is_suspended", "is_st",
          "mcap_float", "amount", "volume"]
SOURCE_HASH = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()


def _bool(df: pd.DataFrame) -> np.ndarray:
    return df.fillna(False).astype(bool).to_numpy()


def _qcut_rows(x: np.ndarray, mask: np.ndarray, q: int = 5) -> np.ndarray:
    """逐行在 mask 内按分位分成 1..q；mask 外为 0。"""
    out = np.zeros(x.shape, dtype=np.int8)
    for i in range(x.shape[0]):
        m = mask[i] & np.isfinite(x[i])
        n = m.sum()
        if n < q * 5:
            continue
        r = x[i, m].argsort().argsort()
        out[i, np.where(m)[0]] = (r * q // n + 1).astype(np.int8)
    return out


@dataclass
class EventPanel:
    market: str = "cn"
    part: str = "explore"          # explore / validate / all
    min_list_days: int = 120
    min_amount: float = 3e6
    drop_small_pct: float = 0.3
    embargo_days: int = 31
    _ctrl: dict = field(default_factory=dict, repr=False)

    def __post_init__(self):
        panel = store.load_panel(self.market, FIELDS)   # 默认截掉锁箱
        codes = panel["close_adj"].columns
        keep = split_codes(codes, self.part) if self.part in ("explore", "validate") else codes
        panel = {k: v.reindex(columns=keep) for k, v in panel.items()}
        self.days = panel["close_adj"].index
        self.codes = pd.Index(keep)
        self.col = {c: i for i, c in enumerate(self.codes)}
        cut = store.lockbox_start(self.market)
        self.last_exit = (cut - pd.Timedelta(days=self.embargo_days)) if cut is not None else self.days[-1]

        close = panel["close_adj"].to_numpy(float)
        self.open = panel["open"].to_numpy(float)
        self.open_adj = panel["open_adj"].to_numpy(float)
        self.close_adj = close
        # 涨跌停价 = 基准价 × (1 ± 比例) 四舍五入到分（与 sources/cn.py 同口径）；比例缺失（无涨跌幅日）不限制
        ref = panel["ref_close"].to_numpy(float)
        ratio = panel["limit_ratio"].to_numpy(float)
        lu = np.floor(ref * (1 + ratio) * 100 + 0.5) / 100
        ld = np.floor(ref * (1 - ratio) * 100 + 0.5) / 100
        self.close_limit_up = _bool(panel["limit_up"])   # 当日收盘封涨停
        susp = _bool(panel["is_suspended"]) | ~(panel["volume"].fillna(0).to_numpy(float) > 0)
        st = _bool(panel["is_st"])
        self.can_buy = ~susp & np.isfinite(self.open_adj) & ~(np.isfinite(lu) & (self.open >= lu - 0.0049))
        self.can_sell = ~susp & np.isfinite(self.open_adj) & ~(np.isfinite(ld) & (self.open <= ld + 0.0049))
        amt = panel["amount"]
        self.adv = amt.rolling(20, min_periods=10).median().shift(1).to_numpy(float)
        listed = np.cumsum(np.isfinite(close), axis=0)
        elig = (listed >= self.min_list_days) & ~st & ~susp & np.isfinite(close) & (np.nan_to_num(self.adv) >= self.min_amount)
        mcap = panel["mcap_float"].to_numpy(float)
        elig &= np.isfinite(mcap)
        # 剔除合格股票里流通市值最小 drop_small_pct
        for i in range(elig.shape[0]):
            m = elig[i]
            if m.sum() > 50:
                thr = np.nanquantile(mcap[i, m], self.drop_small_pct)
                elig[i] &= mcap[i] >= thr
        self.elig = elig
        self.size_q = _qcut_rows(mcap, elig)
        ret20 = close / np.roll(close, 20, axis=0) - 1
        ret20[:20] = np.nan
        self.ret20 = ret20
        self.ret_q = _qcut_rows(ret20, elig)
        self.mcap = mcap
        self.costs = cost_model(self.market)
        self.slip = slippage_model(self.market)

    # ------------------------------------------------------------ 对照
    def control(self, H: int) -> np.ndarray:
        """返回 (日期, 25 格) 的对照平均毛收益：t+1 开盘买、t+1+H 开盘卖。"""
        if H in self._ctrl:
            return self._ctrl[H]
        T = len(self.days)
        g = np.full(self.open_adj.shape, np.nan)
        g[: T - 1 - H] = self.open_adj[1 + H:] / self.open_adj[1: T - H] - 1
        buy_ok = np.zeros_like(self.can_buy)
        buy_ok[:-1] = self.can_buy[1:]
        lab = (self.size_q.astype(int) - 1) * 5 + (self.ret_q.astype(int) - 1)
        ok = self.elig & buy_ok & np.isfinite(g) & (self.size_q > 0) & (self.ret_q > 0)
        out = np.full((T, 25), np.nan)
        for i in range(T):
            m = ok[i]
            if m.sum() < 100:
                continue
            s = np.bincount(lab[i, m], weights=g[i, m], minlength=25)
            n = np.bincount(lab[i, m], minlength=25)
            with np.errstate(invalid="ignore", divide="ignore"):
                out[i] = np.where(n >= 5, s / n, np.nan)
        self._ctrl[H] = out
        return out

    # ------------------------------------------------------------ 执行
    def run(self, events: pd.DataFrame, H: int, require_eligible: bool = True) -> pd.DataFrame:
        """events: 列 code, known_date（可另带任意标签列，原样保留）。返回逐笔结果表。"""
        ctrl = self.control(H)
        ev = events.copy()
        ev["known_date"] = pd.to_datetime(ev["known_date"])
        ev = ev[ev["code"].isin(self.col)]
        t_pos = self.days.searchsorted(ev["known_date"].to_numpy(), side="right") - 1   # 最后一个 ≤ known_date 的交易日
        rows = []
        T = len(self.days)
        for (idx, r), ti in zip(ev.iterrows(), t_pos):
            j = self.col[r["code"]]
            rec = {"_idx": idx, "t": self.days[ti] if ti >= 0 else pd.NaT, "status": ""}
            ie = ti + 1
            if ti < 0 or ie >= T:
                rec["status"] = "out_of_range"; rows.append(rec); continue
            if require_eligible and not self.elig[ti, j]:
                rec["status"] = "ineligible"; rows.append(rec); continue
            if not self.can_buy[ie, j]:
                rec["status"] = "no_fill"; rows.append(rec); continue
            ix = ie + H
            while ix < T and ix <= ie + H + 20 and not self.can_sell[ix, j]:
                ix += 1
            if ix >= T or self.days[min(ix, T - 1)] > self.last_exit:
                rec["status"] = "past_cutoff"; rows.append(rec); continue
            px_out = self.open_adj[ix, j]
            delisted = False
            if not np.isfinite(px_out):
                seg = self.close_adj[ie: ix + 1, j]
                px_out = seg[np.isfinite(seg)][-1]
                delisted = True
            gross = px_out / self.open_adj[ie, j] - 1
            b_rate, _ = self.costs.rates(self.days[ie])
            _, s_rate = self.costs.rates(self.days[ix])
            b_rate += float(self.slip.rate(np.array([self.adv[ie, j]]))[0])
            s_rate += float(self.slip.rate(np.array([self.adv[min(ix, T - 1), j]]))[0])
            net = (1 + gross) * (1 - b_rate) * (1 - s_rate) - 1
            sq, rq = int(self.size_q[ti, j]), int(self.ret_q[ti, j])
            c = ctrl[ti, (sq - 1) * 5 + (rq - 1)] if sq > 0 and rq > 0 else np.nan
            rec.update(status="ok", entry=self.days[ie], exit=self.days[ix], gross=gross, net=net, cost=gross - net,
                       ctrl=c, ex_gross=gross - c, ex_net=net - c, size_q=sq, ret_q=rq, delisted=delisted,
                       hold_days=ix - ie)
            rows.append(rec)
        res = pd.DataFrame(rows).set_index("_idx")
        return ev.join(res, how="left")


def summarize(res: pd.DataFrame, H: int, col: str = "ex_net") -> dict:
    """逐笔结果 → 统计。t 值：先按信号日平均，再对日期序列做 Newey–West（滞后 H）。"""
    ok = res[res["status"] == "ok"].dropna(subset=[col])
    n_all = len(res)
    out = {"n_events": int(n_all), "n_ok": int(len(ok)),
           "status": res["status"].value_counts().to_dict()}
    tried = res[res["status"].isin(["ok", "no_fill"])]
    out["no_fill_rate"] = float((tried["status"] == "no_fill").mean()) if len(tried) else np.nan
    if len(ok) < 30:
        out["note"] = "样本不足 30"
        return out
    by_day = ok.groupby("t")[col].mean().sort_index()
    out.update({
        "mean_gross": float(ok["gross"].mean()), "mean_net": float(ok["net"].mean()),
        "mean_ctrl": float(ok["ctrl"].mean()), "mean_cost": float(ok["cost"].mean()),
        "mean_ex_gross": float(ok["ex_gross"].mean()), "mean_ex_net": float(ok["ex_net"].mean()),
        "median_ex_net": float(ok["ex_net"].median()), "hit_ex_net": float((ok["ex_net"] > 0).mean()),
        "hit_net": float((ok["net"] > 0).mean()),
        "n_days": int(len(by_day)), "day_mean": float(by_day.mean()), "t_nw": float(nw_tstat(by_day.to_numpy(), lag=max(H, 1))),
    })
    seg = {}
    for name, m in {"<2017": ok["t"] < "2017-01-01", "2017+": ok["t"] >= "2017-01-01"}.items():
        s = ok[m]
        if len(s) >= 20:
            d = s.groupby("t")[col].mean()
            seg[name] = {"n": int(len(s)), "mean": float(s[col].mean()), "t_nw": float(nw_tstat(d.to_numpy(), lag=max(H, 1)))}
    out["segments"] = seg
    size = {}
    for name, qs in {"small(1-2)": (1, 2), "mid(3)": (3,), "large(4-5)": (4, 5)}.items():
        s = ok[ok["size_q"].isin(qs)]
        if len(s) >= 20:
            size[name] = {"n": int(len(s)), "mean": float(s[col].mean())}
    out["size"] = size
    out["by_year"] = {int(y): round(float(v), 5) for y, v in ok.groupby(ok["t"].dt.year)[col].mean().items()}
    return out


def record(name: str, params: dict, mode: str, H: int, stats: dict, family: str, motivation: str, note: str = "",
           market: str = "cn", signal_source: str = "") -> dict:
    """事件研究记入试验登记簿（与 evaluate 同一本，event='evaluate'）。"""
    cfg = {"engine": "events.v1", "H": H, "execution": "t+1 open", "control": "size5 x ret20_5 same-day",
           "universe": "list>=120,nonST,adv20>=3e6,drop_small 30%"}
    rec = {"event": "evaluate", "mode": mode, "factor": name, "family": family, "motivation": motivation,
           "source_hash": hashlib.sha256((SOURCE_HASH + signal_source).encode()).hexdigest(),
           "params": params, "params_hash": stable_hash(params, 64), "config": cfg, "config_hash": stable_hash(cfg, 64),
           "trial_id": f"{name}-{stable_hash([params, cfg, mode])}", "stats": json.loads(json.dumps(stats, default=float)),
           "note": note}
    return TrialLedger().append(market, rec)
