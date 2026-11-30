"""L-093 数据层（主实现 run.py 使用；第二实现 replicate.py 不 import 本文件）。

把快照 inputs.json.gz 变成：交易日历、每只转债的逐日收盘 / 溢价率 / 转股价值、最后交易日 L_b、
「含票息、退市后转现金」的单只财富指数 W[d, b]、对照指数与现金。口径见 SPEC 第 1–2 节。
"""
import gzip
import json
import pathlib
import re

import numpy as np
import pandas as pd

HERE = pathlib.Path(__file__).resolve().parent
START_CAL = "2017-06-01"
END_DATE = "2026-11-27"
# 信用事件转债 → 404 退债代码（SPEC 1.4）；404005 普利退债截至取数日没有成交数据，按最后交易日收盘计终值
SUCCESSOR = {"128100": "404002", "123015": "404001", "128085": "404003", "110072": "404004", "123099": "404005"}
FINAL_DAYS = 10   # 最后交易日前 10 个交易日内不再入选
STALE_DAYS = 5    # 连续 5 个交易日收盘不变视为停牌，不入选


def load_snapshot():
    """读快照，并把列式压缩的逐日数据还原成 [日期, 收盘, 转股价, 转股价值（由收盘与溢价率还原）, 溢价率 %] 行。"""
    with gzip.open(HERE / "inputs.json.gz", "rt", encoding="utf-8") as fh:
        snap = json.load(fh)
    dates = snap["dates"]

    def dec(xs, sc):
        out, run = [], None
        for x in xs:
            if x is None:
                out.append(None)
                continue
            run = x if run is None else run + x
            out.append(run / sc)
        return out

    daily = {}
    for c, v in snap.pop("cb_daily_cols").items():
        ds, run = [], 0
        for k, x in enumerate(v["d"]):
            run = x if k == 0 else run + x
            ds.append(dates[run])
        cl, cp, pr = dec(v["c"], 1000), dec(v["p"], 100), dec(v["r"], 100)
        daily[c] = [[d, a, b, None if (a is None or r is None) else a / (1 + r / 100), r] for d, a, b, r in zip(ds, cl, cp, pr)]
    snap["cb_daily"] = daily
    return snap


def coupon_schedule(row):
    """票面利率表（每 100 元面值的票息），按「第 k 年」顺序；解析失败返回空表。"""
    txt = row.get("INTEREST_RATE_EXPLAIN") or ""
    rates = [float(x) for x in re.findall(r"(\d+(?:\.\d+)?)\s*%", txt)]
    # 期限 = 起息日到到期日的年数（四舍五入）；BOND_EXPIRE 字段对部分老券是剩余年限，不用
    vd, ed = row.get("VALUE_DATE"), row.get("EXPIRE_DATE")
    if not vd or not ed:
        return []
    years = round((pd.Timestamp(ed[:10]) - pd.Timestamp(vd[:10])).days / 365.25)
    if years <= 0 or len(rates) < years:
        return []
    return rates[:years]


class Data:
    def __init__(self, snap=None):
        snap = snap or load_snapshot()
        self.snap = snap
        idx = pd.Series({d: c for d, c in snap["cs_000832"]}, dtype=float)
        idx.index = pd.to_datetime(idx.index)
        em = pd.Series({d: c for d, c in snap["em_000832"]}, dtype=float)
        em.index = pd.to_datetime(em.index)
        # 交易日历 = 000832 有收盘（中证官网或东财）且转债逐日数据里出现过的日子
        # （中证官网接口会在查询起始日 / 节假日返回行，例如 2018-06-18；东财 K 线缺 2018-12-26）
        cal = em.index.union(idx.index).intersection(pd.to_datetime(snap["dates"]))
        cal = cal[(cal >= START_CAL) & (cal <= END_DATE)]
        self.cal = cal
        self.pos = {d: i for i, d in enumerate(cal)}
        self.h832 = idx.reindex(cal).combine_first(em.reindex(cal)).ffill()   # 中证官网为主，缺日用东财补
        self.h832_em = em.reindex(cal).ffill()
        h300 = pd.Series({d: c for d, c in snap["cs_H00300"]}, dtype=float)
        h300.index = pd.to_datetime(h300.index)
        self.h300 = h300.reindex(cal).ffill()
        sh = pd.Series({d: v for d, v in snap["shibor_3m"]}, dtype=float)
        sh.index = pd.to_datetime(sh.index)
        sh = sh.reindex(sh.index.union(cal)).ffill().reindex(cal)
        self.cash_rate = sh / 100.0                        # 年化
        self.cash_daily = (sh / 100.0).shift(1).bfill() / 252.0
        self.cash_idx = (1 + self.cash_daily).cumprod()
        self._bonds(snap)

    def _bonds(self, snap):
        cal, pos = self.cal, self.pos
        lst = {r["SECURITY_CODE"]: r for r in snap["cb_list"]}
        self.lst = lst
        first404 = {}
        for c, rows in snap["cb_daily"].items():
            if c.startswith("404"):
                lr = lst.get(c, {}).get("LISTING_DATE")
                vals = [r for r in rows if r[1] is not None and (lr is None or r[0] >= lr[:10])]
                if vals:
                    first404[c] = (vals[0][0], float(vals[0][1]))
        self.first404 = first404
        codes = sorted(c for c in snap["cb_daily"] if not c.startswith("404") and lst.get(c, {}).get("LISTING_DATE"))
        nd, nb = len(cal), len(codes)
        close = np.full((nd, nb), np.nan)
        prem = np.full((nd, nb), np.nan)
        cval = np.full((nd, nb), np.nan)
        cpn = np.zeros((nd, nb))
        last = np.full(nb, -1, dtype=int)       # L_b 在日历中的位置（-1 = 窗口前就结束）
        first = np.full(nb, -1, dtype=int)
        alive_end = np.zeros(nb, dtype=bool)   # 到数据末仍在交易
        self.info = []
        for j, c in enumerate(codes):
            r = lst[c]
            ld = r["LISTING_DATE"][:10]
            rows = sorted((x for x in snap["cb_daily"][c] if x[0] >= ld and x[1] is not None), key=lambda x: x[0])
            # 最后交易日 L_b：收盘价最后一次变化的日期（之后的行是停牌 / 摘牌后的沿用值）
            lb = None
            prev = None
            for x in rows:
                if prev is None or x[1] != prev:
                    lb = x[0]
                prev = x[1]
            if lb is None:
                continue
            for x in rows:
                if x[0] > lb:
                    break
                d = pd.Timestamp(x[0])
                if d not in pos:
                    continue
                i = pos[d]
                close[i, j] = float(x[1])
                prem[i, j] = np.nan if x[4] is None else float(x[4])
                cval[i, j] = np.nan if x[3] is None else float(x[3])
            # 前向填充交易日历里缺的日子（个别日期接口缺行）
            col = pd.Series(close[:, j]).ffill()
            ilb = pos.get(pd.Timestamp(lb))
            if ilb is None:
                # L_b 不在交易日历内（窗口前结束或非交易日）
                ilb = int(np.searchsorted(cal.values, np.datetime64(lb), side="right") - 1)
            if ilb < 0:
                continue
            col[ilb + 1:] = np.nan
            close[:, j] = col.values
            il = int(np.searchsorted(cal.values, np.datetime64(ld), side="left"))
            first[j] = il
            last[j] = ilb
            alive_end[j] = ilb >= nd - 1 - STALE_DAYS
            # 票息：起息日周年日（最后一年除外，含在到期价里），记在周年日当天或之后的第一个交易日
            sched = coupon_schedule(r)
            vd = r.get("VALUE_DATE")
            if sched and vd:
                vd = pd.Timestamp(vd[:10])
                for k, rate in enumerate(sched[:-1], start=1):
                    try:
                        pay = vd.replace(year=vd.year + k)
                    except ValueError:
                        pay = vd.replace(year=vd.year + k, day=28)
                    ip = int(np.searchsorted(cal.values, np.datetime64(pay), side="left"))
                    if il < ip <= ilb and ip < nd:
                        cpn[ip, j] += rate
            self.info.append(c)
        self.codes = codes
        self.close, self.prem, self.cval, self.cpn = close, prem, cval, cpn
        self.first, self.last, self.alive_end = first, last, alive_end
        self.scale = np.array([float(lst[c].get("ACTUAL_ISSUE_SCALE") or 0) for c in codes])
        # 单只财富指数 W：含票息逐日收益；L_b 次日按终值调整后转现金
        nd, nb = close.shape
        W = np.full((nd, nb), np.nan)
        cd = self.cash_daily.values
        self.term_adj = np.ones(nb)
        for j, c in enumerate(codes):
            i0, i1 = first[j], last[j]
            if i1 < 0 or i1 < i0:
                continue
            i0 = max(i0, 0)
            p = close[i0:i1 + 1, j]
            g = np.ones(len(p))
            g[1:] = (p[1:] + cpn[i0 + 1:i1 + 1, j]) / p[:-1]
            w = np.cumprod(g)
            W[i0:i1 + 1, j] = w
            if c in SUCCESSOR and SUCCESSOR[c] in self.first404 and not alive_end[j]:
                self.term_adj[j] = self.first404[SUCCESSOR[c]][1] / p[-1]
            if i1 + 1 < nd:
                tail = np.cumprod(1 + cd[i1 + 1:])
                W[i1 + 1:, j] = w[-1] * self.term_adj[j] * tail
        self.W = W

    # 资格（SPEC 2.2）
    def eligible(self, i):
        """第 i 个交易日收盘排序时可入选的列位置。"""
        c = self.close
        # 数据末仍在交易的转债没有已知的最后交易日，不受 FINAL_DAYS 限制
        lastx = np.where(self.alive_end, 10 ** 9, self.last)
        ok = (self.first <= i) & (lastx - i >= FINAL_DAYS) & ~np.isnan(c[i]) & ~np.isnan(self.prem[i])
        # 停牌：截至 i 连续 STALE_DAYS + 1 个交易日收盘不变
        if i >= STALE_DAYS:
            win = c[i - STALE_DAYS:i + 1]
            ok &= ~np.all(win == win[-1], axis=0)
        return np.where(ok)[0]

    def month_ends(self, start="2017-12", end="2026-10"):
        s = pd.Series(range(len(self.cal)), index=self.cal)
        me = s.groupby(self.cal.to_period("M")).max()
        me = me[(me.index >= pd.Period(start)) & (me.index <= pd.Period(end))]
        return [int(v) for v in me.values]
