"""缠论触发器作黑盒，交易逐日用股数和现金独立结算。"""
from collections import defaultdict
from unittest.mock import patch

import numpy as np
import pandas as pd
from signals_mid import chan_events, triggers


def m2_signals(m):
    with patch.object(pd.DataFrame, "to_parquet", side_effect=RuntimeError("禁止写外部缓存")):
        df = chan_events("b3", freq="D", confirm="lock")
    assert df.known_date.max() <= m.days[-1]
    grouped = defaultdict(list)
    for r in df.itertuples():
        if r.code in m.codes:
            grouped[m.days.get_loc(r.known_date)].append(m.codes.get_loc(r.code))
    return {t:np.unique(js) for t,js in grouped.items()}


def template(m):
    sig = np.zeros_like(m.base)
    strength = np.full_like(m.adj, np.nan)
    for a in range(0,len(m.col),200):
        sl = slice(a,a+200)
        c = pd.DataFrame(m.last[:,sl])
        ma50,ma150,ma200 = (c.rolling(n).mean() for n in (50,150,200))
        yr = c.rolling(250)
        sig[:,sl] = ((c>ma50) & (ma50>ma150) & (ma150>ma200) &
                     (ma200>ma200.shift(20)) & (c>=1.30*yr.min()) &
                     (c>=.75*yr.max())).to_numpy() & m.base[:,sl]
        strength[250:,sl] = (m.last[250:,sl] / m.last[:-250,sl] - 1)
    for t in range(m.start,m.n):
        valid = m.base[t] & np.isfinite(strength[t])
        if valid.any():
            sig[t] &= strength[t]>=np.quantile(strength[t,valid],.70)
        else:
            sig[t] = False
    sig[:m.start] = False
    return sig


def ledger(m,t,j,i,exit_price,sold,actions,mult):
    entry = t+1
    px0 = float(m.open[entry,j])
    def buy_rate(k):
        return m.fees[k,0] + mult*m.slip[k,j]
    def sell_rate(k):
        return m.fees[k,1] + mult*m.slip[k,j]
    initial = (1-buy_rate(entry))/px0
    core = 2*initial/3
    lot = initial-core
    cash = 0.
    waiting = False
    exposure_sum = 0.
    for k in range(entry+1,i+1):
        # 昨开盘至今开盘资金实际在股仓的比例。
        marked = (core+lot)*float(m.last[k-1,j])
        exposure_sum += marked/(cash+marked) if marked>0 else 0.
        if k >= entry+60:
            continue
        action = actions.get(k)
        if action == "sell" and lot>0 and m.sell[k,j]:
            px = float(m.open[k,j])
            old_lot = lot
            cash += lot*px*(1-sell_rate(k))
            lot = 0.
        if action == "buy" and lot == 0:
            waiting = True
        if waiting and m.buy[k,j]:
            px = float(m.open[k,j])
            lot = min(old_lot, cash*(1-buy_rate(k))/px)
            cash -= lot*px/(1-buy_rate(k))
            waiting = False
    proceeds = exit_price * (1-sell_rate(i) if sold else 1.)
    fixed = initial*proceeds - 1
    net = (core+lot)*proceeds + cash-1
    static = exposure_sum/(i-entry)*fixed
    return net, fixed, static


def use_m1(m,stats):
    sig = template(m)
    for j in m.col:
        starts = np.flatnonzero(sig[:,j])
        if not len(starts):
            continue
        part = "explore" if m.explore[j] else "validate"
        eligible = m.universe(part)[0]
        close = m.adj[:,j]
        sell_signal,buy_signal = triggers(None,None,close,"main")
        free = m.start
        for t in starts:
            if t < free:
                continue
            free = t+61
            if not eligible[t,j] or t+61>=m.n:
                stats.count("M1",part,t,1)
                continue
            if not m.buy[t+1,j]:
                stats.add("M1",part,t,1,[0],[0],[0],[False],static=[0])
                continue
            i, px, sold = m.settlement(t,np.array([j]),60)
            if not np.isfinite(px[0]):
                stats.count("M1",part,t,1)
                continue
            # 触发器先按信号时钟更新，无论卖出是否成交；
            # 实盘的待回补委托在涨停或停牌时继续等待。
            actions = {}
            sell_day = None
            for k in range(t+1,t+60):
                if sell_day is None and sell_signal[k]:
                    actions[k+1] = "sell"
                    sell_day = k
                elif sell_day is not None and (buy_signal[k] or k>=sell_day+20):
                    actions[k+1] = "buy"
                    sell_day = None
            free = max(free, int(i[0]))
            base, hold, static = ledger(m,t,j,int(i[0]),px[0],sold[0],actions,1)
            wide, hold_wide,_ = ledger(m,t,j,int(i[0]),px[0],sold[0],actions,2)
            stats.add("M1",part,t,1,[base],[hold],[wide],[True],double_bench=[hold_wide],static=[static])
