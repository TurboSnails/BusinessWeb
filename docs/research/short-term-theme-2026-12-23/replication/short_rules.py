"""从日线构造冰点、周期龙头和行业启动。"""
import numpy as np
import pandas as pd

from market import TURN


def short_signals(m):
    T,J = m.base.shape
    n_sector = len(m.names)
    height = np.zeros(J, dtype=int)
    nonword = np.zeros(J, dtype=int)
    previous_up = np.zeros(J, bool)
    high = np.zeros(T, int)
    stats = np.full((T, 4), np.nan)
    last_boundary = -1
    candidate = None
    cycles = []
    last_start = np.full(n_sector, -1000)
    first = {}
    turn = m.days.searchsorted(TURN)
    for t in range(T):
        base = m.base[t]
        board = m.up[t] & base
        trading = m.traded[t]
        broken = trading & ~board
        # 高度的峰值发生在上一个有行情日。记录峰值当天成交额以解并列。
        if t == 0:
            peak_day = np.full(J, -1)
            peak_amount = np.zeros(J)
        for j in np.flatnonzero(broken & (height >= 5) & (nonword >= 2) & (peak_day > last_boundary)):
            item = (height[j], peak_amount[j], -j)
            if candidate is None or item > candidate:
                candidate = item
        height[broken] = nonword[broken] = 0
        height[board] += 1
        nonword[board] += ~m.one[t,board]
        peak_day[board] = t
        peak_amount[board] = np.nan_to_num(m.amount[t,board])
        high[t] = height[base].max(initial=0)
        if high[t] <= 3:
            if candidate is not None:
                cycles.append((t, -candidate[2]))
            candidate = None
            last_boundary = t
        n = base.sum()
        if n:
            y = previous_up & base & np.isfinite(m.ret[t])
            stats[t] = (board.sum()/n, -(m.down[t]&base).sum()/n,
                        np.mean(m.ret[t,y]) if y.any() else 0., high[t])
        previous_up = board
        covered = base & (m.ind[t] >= 0)
        den = np.bincount(m.ind[t,covered], minlength=n_sector)
        num = np.bincount(m.ind[t,board & covered], minlength=n_sector)
        launched = (num >= 3) & (num >= 3 * stats[t,0] * den)
        new = launched & (last_start < t-60)
        if turn <= t < turn+60 or t < 60:
            new[:] = False
        last_start[launched] = t
        if t >= m.start and new.any():
            j = np.flatnonzero(covered & board & (height == 1) & ~m.one[t])
            first[t] = j[new[m.ind[t,j]]]
    ranked = pd.DataFrame(stats).rolling(250,min_periods=250).rank(pct=True)
    score = ranked.mean(axis=1,skipna=False)
    top = pd.Series(high)
    ice = (score <= score.rolling(250).quantile(.1)) & (top<=3) & (top.shift().rolling(20).max()>=5)
    initial = ice & ~ice.shift().rolling(5,min_periods=1).max().fillna(0).astype(bool)
    ice_days = np.flatnonzero(initial & (np.arange(T) >= m.start))
    leaders = {}
    for t in ice_days:
        candidates = dict.fromkeys(j for c,j in reversed(cycles) if t-120 <= c <= t)
        if len(candidates) >= 2:
            leaders[t] = np.array([list(candidates)[1]])
    windows = {i for t in ice_days for i in range(t, min(t+4,T))}
    return leaders, {t:j for t,j in first.items() if t in windows}, first, ice_days, windows, (
        score > score.rolling(250).median()).to_numpy()


def market_state(m):
    # 每天按市场情绪池内可观测个股收益等权，复合 20 日涨幅和样本标准差。
    valid = m.base & np.isfinite(m.ret)
    sums = np.where(valid,m.ret,0).sum(axis=1,dtype=float)
    r = pd.Series(np.divide(sums,valid.sum(axis=1),out=np.full(m.n,np.nan),where=valid.any(axis=1)))
    roll = r.rolling(20)
    momentum = (1+r).rolling(20).apply(np.prod,raw=True)-1
    vol = roll.std()
    states = np.full(m.n,-1)
    for a,b in [(m.start,m.split),(m.split,m.n)]:
        q = [pd.qcut(x.iloc[a:b],3,labels=False).to_numpy() for x in (momentum, vol)]
        valid = np.isfinite(q[0]) & np.isfinite(q[1])
        states[np.arange(a,b)[valid]] = (3*q[0][valid] + q[1][valid]).astype(int)
    return states


def use_s3(m, ice, windows, recovered, stats):
    elig = m.universe("all")[0]
    state = market_state(m)
    eligible_dates = (state>=0) & ~np.isin(np.arange(m.n),list(windows))
    cache = {}
    def ctrl(k,h):
        key = (k,h)
        if key not in cache:
            j = np.flatnonzero(elig[k])
            gross = m.legs(k,j,h)[0]
            cache[key] = np.nanmean(gross) if np.isfinite(gross).any() else np.nan
        return cache[key]
    free = 0
    for t in ice:
        if t < free:
            continue
        part = "explore" if t < m.split else "validate"
        a,b = (m.start,m.split) if part=="explore" else (m.split,m.n)
        r = np.flatnonzero(recovered[t+1:min(t+21,m.n)])
        h = int(r[0]+1) if len(r) else 20
        free = t+1+h
        j = np.flatnonzero(elig[t])
        _,net,doub,fill = m.legs(t,j,h)
        peers = np.flatnonzero(eligible_dates[a:b] & (state[a:b]==state[t])) + a
        peers = peers[peers+1+h<m.n]
        bench = np.nanmean([ctrl(k,h) for k in peers]) if len(peers) else np.nan
        stats.event("S3",part,t)
        if t+1+h < m.n:
            stats.add("S3",part,t,len(j),net,bench,doub,fill)
        else:
            stats.count("S3",part,t,len(j))


def quiet_industries(m):
    """由日线还原行业规模、涨停数与行业过去 20 日收益。"""
    G = len(m.names)
    sizes = np.zeros((m.n,G),dtype=int)
    boards = np.zeros_like(sizes)
    returns = np.full((m.n,G),np.nan)
    for t in range(m.n):
        members = m.base[t] & (m.ind[t]>=0)
        idx = m.ind[t,members]
        sizes[t] = np.bincount(idx,minlength=G)
        boards[t] = np.bincount(m.ind[t,members & m.up[t]],minlength=G)
        if t:
            # 前收能持有的成分，连续停牌期间继续按前收估值。
            old = m.base[t-1] & (m.ind[t-1]>=0)
            prev = m.ind[t-1,old]
            weights = np.bincount(prev,minlength=G)
            rr = np.nan_to_num(m.ret[t,old],nan=0.)
            total = np.bincount(prev,weights=rr,minlength=G)
            returns[t] = np.divide(total,weights,out=np.full(G,np.nan),where=weights>0)
    peak = pd.DataFrame(boards).rolling(61).max()
    ret = np.expm1(pd.DataFrame(np.log1p(returns)).rolling(20).sum())
    quiet = (peak.to_numpy()<3) & (ret.to_numpy()<.10) & (sizes>0)
    # 归属不可见时缺少涨停数的证据。
    quiet &= pd.DataFrame(sizes>0).rolling(61).min().to_numpy()==1
    return sizes,quiet


def use_s5(m,stats):
    from rotation_signals import daily_features, select_signals, events
    chosen = select_signals(daily_features("2023-10-31"))
    signals = events(chosen)
    signals = signals[signals.rule.eq("main")]
    excluded = {pd.Timestamp(d):set(g.industry) for d,g in chosen[chosen.main].groupby("known_date")}
    sizes,quiet = quiet_industries(m)
    elig = m.universe("all")[0]
    for d,group in signals.groupby("known_date"):
        t = m.days.get_loc(pd.Timestamp(d))
        if t < m.start:
            continue
        part = "explore" if t < m.split else "validate"
        idx = m.ind[t]
        counts = np.bincount(idx[elig[t] & (idx>=0)],minlength=len(m.names))
        possible = np.flatnonzero(quiet[t] & (counts>0) & ~m.names.isin(excluded[pd.Timestamp(d)]))
        for event in group.itertuples():
            stats.event("S5",part,t)
            g = m.names.get_loc(event.industry)
            j = np.flatnonzero(elig[t] & (idx==g))
            distance = np.abs(sizes[t,possible] - sizes[t,g])
            # 名称已排序，以稳定排序打破成员数差相同的并列。
            peers = possible[np.argsort(distance,kind="stable")[:3]]
            refs = []
            for peer in peers:
                c = np.flatnonzero(elig[t] & (idx==peer))
                gross = m.legs(t,c,10)[0]
                if np.isfinite(gross).any():
                    refs.append(np.nanmean(gross))
            _,net,doub,fill = m.legs(t,j,10)
            bench = np.mean(refs) if len(refs)==3 else np.nan
            stats.add("S5",part,t,len(j),net,bench,doub,fill,group=event.industry)
