"""日等权统计，宽带 Bartlett HAC 在完整交易日历上累积。"""
from collections import defaultdict
import numpy as np

H = {"S1":3,"S2":3,"S3":20,"S4":1,"S5":10,"M1":60,"M2":60}


class Summary:
    def __init__(self,m):
        self.m = m
        self.daily = defaultdict(dict)
        self.counts = defaultdict(lambda:defaultdict(int))

        self.events = defaultdict(lambda:defaultdict(int))

    def event(self,rule,part,t):
        self.events[rule,part][int(t)] += 1

    def count(self,rule,part,t,n):
        self.counts[rule,part][int(t)] += int(n)

    def add(self,rule,part,t,n,net,bench,doub,fill,group="",double_bench=None,static=None):
        self.count(rule,part,t,n)
        a,b,c,f = np.broadcast_arrays(net,bench,doub,fill)
        db = b if double_bench is None else np.broadcast_to(double_bench,b.shape)
        st = np.full(a.shape,np.nan) if static is None else np.broadcast_to(static,a.shape)
        ok = np.isfinite(a)&np.isfinite(b)&np.isfinite(c)&np.isfinite(db)
        if not ok.any():
            return
        groups = self.daily[rule,part].setdefault(int(t),{})
        row = groups.setdefault(group,np.zeros(8))
        row += [ok.sum(), f[ok].sum(), a[ok].sum(), b[ok].sum(),
                (c-db)[ok].sum(),np.nansum((a-st)[ok]),np.isfinite(st[ok]).sum(),1]

    def result(self,rule,part):
        m = self.m
        daily = self.daily[rule,part]
        counts = self.counts[rule,part]
        def summary(lo,hi):
            calendar = np.arange(lo,hi)
            vals, daily_t, fills, participants, static = [], [], 0, 0, []
            for t, groups in daily.items():
                if not lo<=t<hi:
                    continue
                groups = np.asarray(list(groups.values()))
                filled = groups[:,1].sum()
                num = groups[:,0]
                vals.append((groups[:,2:5]/num[:,None]).mean(axis=0))
                daily_t.append(t)
                fills += int(filled)
                participants += int(num.sum())
                if groups[:,6].sum():
                    static.append(np.mean(groups[:,5]/groups[:,6]))
            n = len(daily_t)
            out = dict(signals=sum(v for t,v in counts.items() if lo<=t<hi),participating=participants,
                       fills=fills,signal_days=n)
            if rule in ("S3","S5"):
                out["target_stock_signals"] = out["signals"]
                out["signals"] = sum(v for t,v in self.events[rule,part].items() if lo<=t<hi)
            if not n:
                return out | dict(net=None,control=None,difference=None,hac_t=None)
            avg = np.asarray(vals).mean(axis=0)
            diffs = np.asarray(vals)[:,0]-np.asarray(vals)[:,1]
            resid = np.zeros(len(calendar))
            resid[np.asarray(daily_t)-lo] = diffs - diffs.mean()
            bw = H[rule]+20
            var = resid@resid + 2*sum((1-k/(bw+1))*(resid[k:]@resid[:-k]) for k in range(1,min(len(resid),bw+1)))
            out.update(net=avg[0],control=avg[1],difference=avg[0]-avg[1],hac_t=diffs.sum()/np.sqrt(var) if var>0 else None)
            if part=="explore":
                out["double_slippage_difference"]=avg[2]
            if static:
                out["difference_vs_static_exposure"] = np.mean(static)
            return out
        a,b = ((m.start,m.split) if part=="explore" else (m.split,m.n)) if rule in ("S3","S5") else (m.start,m.n)
        return summary(a,b) | {"hac_bandwidth":H[rule]+20,"pre_2017":summary(a,min(b,m.split)),
                               "from_2017":summary(max(a,m.split),b)}
