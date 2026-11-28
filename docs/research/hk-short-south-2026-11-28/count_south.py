"""数事件（不算收益）：港股通南向每日净买入（东财 RPT_MUTUAL_DEAL_HISTORY，MUTUAL_TYPE=006 南向合计）。
用法：python3 -I count_south.py <raw 目录>
只输出信号触发次数与按年分布；不读任何价格或收益。"""
import json, sys, collections, os, statistics
raw = sys.argv[1]
d = json.load(open(os.path.join(raw, "em-south-deal-006.json")))
rows = sorted(((x["TRADE_DATE"][:10], x.get("NET_DEAL_AMT"), x.get("DEAL_AMT")) for x in d["data"]))
null_days = [r[0] for r in rows if r[1] is None]
rows = [r for r in rows if r[1] is not None]
dates = [r[0] for r in rows]; net = [float(r[1]) for r in rows]; amt = [float(r[2]) if r[2] is not None else None for r in rows]
out = {"source": "em-south-deal-006.json", "n_days": len(rows), "first": dates[0], "last": dates[-1], "null_net_days": null_days}
# 按年：交易日数、净流出日数、净流入合计（亿元，原始单位百万元 ÷ 100）
by = collections.defaultdict(lambda: {"days": 0, "out_days": 0, "net_sum_yi": 0.0})
for dt, v in zip(dates, net):
    y = dt[:4]; by[y]["days"] += 1; by[y]["out_days"] += v < 0; by[y]["net_sum_yi"] += v / 100
for y in by: by[y]["net_sum_yi"] = round(by[y]["net_sum_yi"], 1)
out["by_year"] = dict(sorted(by.items()))
def episodes(flag):
    """连续为真的段落：返回 (起, 止, 天数)"""
    eps, start = [], None
    for i, f in enumerate(flag):
        if f and start is None: start = i
        if (not f) and start is not None: eps.append((dates[start], dates[i - 1], i - start)); start = None
    if start is not None: eps.append((dates[start], dates[-1], len(flag) - start))
    return eps
# E1：20 日累计净买入 < 0
s20 = [None] * len(net)
for i in range(19, len(net)): s20[i] = sum(net[i - 19:i + 1])
e1 = episodes([x is not None and x < 0 for x in s20])
# E2：连续 5 个交易日净流出
run = 0; f2 = []
for v in net:
    run = run + 1 if v < 0 else 0; f2.append(run >= 5)
e2 = episodes(f2)
# E3：20 日累计净买入 / 过去 250 日日均成交额（DEAL_AMT）低于自身过去 250 日的 10% 分位（实时、只用过去）
e3flag = [False] * len(net)
ratio = [None] * len(net)
for i in range(len(net)):
    if s20[i] is None or i < 250: continue
    a = [x for x in amt[i - 249:i + 1] if x]
    if not a: continue
    ratio[i] = s20[i] / statistics.mean(a)
for i in range(len(net)):
    if ratio[i] is None: continue
    hist = [r for r in ratio[max(0, i - 250):i] if r is not None]
    if len(hist) < 120: continue
    q = sorted(hist)[int(0.10 * len(hist))]
    e3flag[i] = ratio[i] < q
e3 = episodes(e3flag)
def yr(eps, min_gap=0):
    c = collections.Counter(e[0][:4] for e in eps); return dict(sorted(c.items()))
out["E1_20d_net_lt0"] = {"episodes": len(e1), "days": sum(e[2] for e in e1), "by_year_start": yr(e1), "list": e1}
out["E2_5consec_outflow"] = {"episodes": len(e2), "by_year_start": yr(e2), "list": e2}
out["E3_20d_norm_below_p10_trailing250"] = {"episodes": len(e3), "days": sum(e[2] for e in e3), "by_year_start": yr(e3)}
# E1 合并：间隔 < 20 个交易日的段合并后计独立段
def merge(eps, gap=20):
    if not eps: return []
    idx = {d: i for i, d in enumerate(dates)}; m = [list(eps[0])]
    for a, b, n in eps[1:]:
        if idx[a] - idx[m[-1][1]] < gap: m[-1][1] = b; m[-1][2] += n
        else: m.append([a, b, n])
    return m
m1 = merge(e1); out["E1_merged_gap20"] = {"episodes": len(m1), "by_year_start": yr(m1), "list": m1}
m3 = merge(e3); out["E3_merged_gap20"] = {"episodes": len(m3), "by_year_start": yr(m3)}
json.dump(out, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "count-south.json"), "w"), ensure_ascii=False, indent=1)
print(json.dumps({k: (v if k in ("by_year",) else {kk: vv for kk, vv in v.items() if kk != "list"} if isinstance(v, dict) else v) for k, v in out.items()}, ensure_ascii=False, indent=1))
