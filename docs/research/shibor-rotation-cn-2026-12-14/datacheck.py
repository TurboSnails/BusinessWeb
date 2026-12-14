"""L-145 数据核对（冻结前；只计数与比对原始值，不算收益、不算信号方向）。输出 DATA-CHECK.md。"""
import gzip, json, os
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "../../.."))
D = json.loads(gzip.decompress(open(os.path.join(HERE, "inputs.json.gz"), "rb").read()))
cal = [d for d, _ in D["csi_H00300"]]
cs = set(cal)
L = ["# L-145 DATA-CHECK（冻结前，只计数与比对原始值）", "", "| 键 | 行数 | 起 | 止 | 起点后缺 A 股交易日 | 非 A 股交易日行 |", "|---|---:|---|---|---:|---:|"]
for k, rows in D.items():
    ds = [d for d, _ in rows]
    s = set(ds)
    miss = sum(1 for d in cal if d >= ds[0] and d not in s)
    extra = sum(1 for d in ds if d not in cs)
    L.append(f"| {k} | {len(rows)} | {ds[0]} | {ds[-1]} | {miss} | {extra} |")
# 月末 Shibor 报价日与月末交易日的距离
me = [d for i, d in enumerate(cal) if i < len(cal) - 1 and cal[i + 1][:7] != d[:7] and d >= "2006-10-01"]
sd = sorted(d for d, _ in D["shibor_3m"])
import bisect
gaps = []
for m in me:
    j = bisect.bisect_right(sd, m) - 1
    gaps.append((m, sd[j]))
far = [(m, s) for m, s in gaps if m != s]
L += ["", f"月末交易日（2006-10 起）{len(me)} 个；当日就有 Shibor 报价的 {len(me) - len(far)} 个；其余取之前最近一次报价：" + ("、".join(f"{m}←{s}" for m, s in far) or "无")]
# 与旧快照重叠比对（原始值，不算收益）
def cmp(name, a, b):
    da, db = dict(a), dict(b)
    common = sorted(set(da) & set(db))
    diff = [d for d in common if abs(da[d] - db[d]) > 1e-6 * max(1, abs(db[d]))]
    L.append(f"- {name}：共同日期 {len(common)}，不同 {len(diff)}" + (f"（例 {diff[:3]}）" if diff else ""))
L += ["", "## 与站内已冻结快照的重叠比对", ""]
mc = json.load(open(os.path.join(ROOT, "docs/research/money-credit-cn-2026-11-30/inputs.json")))["series"]
cmp("Shibor 3M 对 L-082 inputs.json（AkShare）", D["shibor_3m"], mc["shibor_3m"]["rows"])
cmp("H00300 对 L-082 inputs.json", D["csi_H00300"], [[d, v] for d, v in mc["idx_H00300"]["rows"]])
rg = json.loads(gzip.decompress(open(os.path.join(ROOT, "docs/research/rotation-generalize-2026-11-30/inputs.json.gz"), "rb").read()))
cmp("H00922 对 L-106 rotation-generalize", D["csi_H00922"], rg["csi_H00922"])
to = json.loads(gzip.decompress(open(os.path.join(ROOT, "docs/research/trend-offense-cn-2026-11-30/inputs.json.gz"), "rb").read()))
cmp("399606 对 L-094 trend-offense cni_399606", D["cni_399606"], to["cni_399606"])
cmp("H00905 对 L-094 trend-offense", D["csi_H00905"], to["csi_H00905"])
open(os.path.join(HERE, "DATA-CHECK.md"), "w").write("\n".join(L) + "\n")
print("\n".join(L))
