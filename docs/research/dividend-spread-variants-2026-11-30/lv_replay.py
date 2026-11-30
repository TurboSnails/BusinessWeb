"""L-110 预注册事先回放（已见数据，描述）：每个月末起算满 36 个月的窗口，按 SPEC 第 5 节门槛判定。"""
import contextlib, io, json
import numpy as np, pandas as pd
with contextlib.redirect_stdout(io.StringIO()):
    import lv_fuse as L
E = L.E
CAL = E.CAL
def window_stats(r, i0, i1, lvw, hsw):
    nav = r["nav"][i0-1:i1+1] / r["nav"][i0-1]
    yrs = (CAL[i1] - CAL[i0-1]).days / 365.25
    ann = nav[-1] ** (1/yrs) - 1
    mdd = (nav / np.maximum.accumulate(nav) - 1).min()
    return ann, mdd
def static(i0, i1, a, h):
    rets = a*(L.RLV[i0:i1+1]-0.002/252) + h*(L.RHS[i0:i1+1]-E.FEE) + (1-a-h)*E.RF
    nav = np.concatenate([[1], np.cumprod(1+rets)])
    yrs = (CAL[i1] - CAL[i0-1]).days / 365.25
    return nav[-1]**(1/yrs)-1
me = pd.Series(CAL, index=CAL).groupby(CAL.to_period("M")).max()
starts = [d for d in me if d >= pd.Timestamp("2013-12-31")]
out = {"C1": [], "C2": []}
H = L.RUNS["一直持有沪深300"]
for k, name in (("C1", "LV-F2：红利低波 30/50/70% + 其余影子"), ("C2", "LV-MIX50：50% 红利低波 + 50% 影子做沪深300")):
    r = L.RUNS[name]
    for s in starts:
        endm = (s.to_period("M") + 36)
        if endm not in me.index: break
        i0 = E.POS[s] + 1; i1 = E.POS[me[endm]]
        a, m = window_stats(r, i0, i1, 0, 0)
        ha, hm = window_stats(H, i0, i1, 0, 0)
        st = static(i0, i1, r["lv"][i0-1:i1].mean(), r["hs"][i0-1:i1].mean())
        big = hm <= -0.20
        if a < ha - 0.01 or m < hm or a < st - 0.01: v = "不成立"
        elif a > ha and m - hm >= 0.10 and a >= st and big: v = "确认"
        elif a > ha and a >= st and m >= hm and not big: v = "暂未证伪"
        else: v = "不确定"
        out[k].append({"start": str(s.date()), "verdict": v, "ann": a, "hAnn": ha, "mdd": m, "hMdd": hm, "static": st})
summary = {k: pd.Series([x["verdict"] for x in v]).value_counts().to_dict() for k, v in out.items()}
summary["windows"] = len(out["C1"])
by_year = {k: {} for k in out}
for k, v in out.items():
    for x in v:
        by_year[k].setdefault(x["start"][:4], []).append(x["verdict"])
(E.HERE / "lv-replay.json").write_text(json.dumps({"status": "事先回放（已见数据，描述）", "summary": summary, "windows": out}, ensure_ascii=False, indent=2) + "\n")
print(json.dumps(summary, ensure_ascii=False))
for k in by_year:
    print(k, {y: pd.Series(v).value_counts().to_dict() for y, v in by_year[k].items()})
