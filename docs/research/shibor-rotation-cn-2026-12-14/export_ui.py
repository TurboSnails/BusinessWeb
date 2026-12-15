"""L-145 页面数据导出：results.json + replication.json → src/features/strategy-lab/data/shibor-rotation-cn.json。
第二实现与主实现不一致（相对差 ≥ 1e-9 或 p 不同、判定不同）时拒绝导出。
用法（仓库根目录）：python3 -I docs/research/shibor-rotation-cn-2026-12-14/export_ui.py
"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "../../.."))
R = json.load(open(os.path.join(HERE, "results.json")))
P = json.load(open(os.path.join(HERE, "replication.json")))
PREREG = "63d30f09e"

# ---------- 核对 ----------
pairs = []


def chk(name, a, b):
    pairs.append((name, a, b))


for n in ("C1", "C2"):
    o, q = R["candidates"][n], P[n]
    for k in ("cagr", "mdd", "final"):
        chk(f"{n}.C.{k}", o["C"][k], q["C"][k])
        chk(f"{n}.B.{k}", o["B"][k], q["B"][k])
    chk(f"{n}.scoreVsH", o["scoreVsH"], q["scoreVsH"])
    chk(f"{n}.scoreVsB", o["scoreVsB"], q["scoreVsB"])
    chk(f"{n}.R3.p", o["R3"]["p"], q["R3"]["p"])
    chk(f"{n}.R3.pHolm", o["R3"]["pHolm"], q["R3"]["pHolm"])
    for i in range(2):
        chk(f"{n}.R1.{i}.C", o["R1"]["halves"][i]["C"]["cagr"], q["R1"]["halves"][i]["C"]["cagr"])
        chk(f"{n}.R1.{i}.B", o["R1"]["halves"][i]["B"]["cagr"], q["R1"]["halves"][i]["B"]["cagr"])
    chk(f"{n}.R2.C", o["R2"]["C"]["cagr"], q["R2"]["C"]["cagr"])
    chk(f"{n}.R4.C", o["R4"]["C"], q["R4"]["C"])
    chk(f"{n}.R4.B", o["R4"]["B"], q["R4"]["B"])
    chk(f"{n}.R5.C", o["R5"]["C"]["cagr"], q["R5"]["C"]["cagr"])
    chk(f"{n}.R6.C", o["R6"]["C"]["cagr"], q["R6"]["C"]["cagr"])
    chk(f"{n}.switches", o["switches"], q["switches"])
    for g in ("G1", "G2", "G3"):
        assert o[g] == q[g], f"{n}.{g} 判定不同"
    for g in ("R1", "R2", "R4", "R5", "R6"):
        assert o[g]["pass"] == q[g]["pass"], f"{n}.{g} 判定不同"
    assert o["verdict"] == q["verdict"], f"{n} 结论不同"
    assert o["R4"]["bestYear"] == q["R4"]["bestYear"]
for k in ("cagr", "mdd"):
    chk("H." + k, R["H"][k], P["H"][k])
max_rel = 0.0
for name, a, b in pairs:
    rel = abs(a - b) / max(1e-12, abs(a))
    if "R3.p" in name:
        assert a == b, f"{name} p 不同 {a} {b}"
    assert rel < 1e-9, f"{name} 不一致 {a} {b}"
    max_rel = max(max_rel, abs(a - b))
assert R["current"]["leg"] == P["current"]["leg"]

pct = lambda x: round(100 * x, 2)  # noqa: E731
C = R["candidates"]
H = R["H"]


def row(key, label, kind, s):
    return {"key": key, "label": label, "kind": kind, "cagr": pct(s["cagr"]), "mdd": -pct(s["mdd"]),
            "sharpe": round(s["sharpe"], 3), "final": round(s["final"], 3)}


main = [
    row("C1", "C1 轮动：创业板 ↔ 中证红利", "确认候选", C["C1"]["C"]),
    row("C2", "C2 轮动：创业板 ↔ 红利低波", "确认候选", C["C2"]["C"]),
    row("B1", "B1 创业板、中证红利各半", "对照", C["C1"]["B"]),
    row("B2", "B2 创业板、红利低波各半", "对照", C["C2"]["B"]),
    row("H", "H 持有沪深 300 全收益", "基准", H),
    row("G", "一直拿创业板指", "单腿", R["holds"]["G"]),
    row("D1", "一直拿中证红利", "单腿", R["holds"]["D1"]),
    row("D2", "一直拿红利低波", "单腿", R["holds"]["D2"]),
]

LABELS = {"G1": "G1 用户目标（对沪深 300：多赚 > 多跌，年化不低于 −1）", "G2": "G2 轮动有用（年化、目标分都胜过两腿各半）",
          "G3": "G3 时机安慰剂（随机挪月份，Holm m = 4）", "R1": "R1 前后两半都成立", "R2": "R2 晚一天执行",
          "R4": "R4 去掉最好一年", "R5": "R5 成本翻倍", "R6": "R6 2018 年起"}


def gate_rows(n):
    o = C[n]
    f = lambda v: f"{v:+.2f}"  # noqa: E731
    dc, dm = pct(o["C"]["cagr"] - H["cagr"]), pct(o["C"]["mdd"] - H["mdd"])
    rows = [
        {"id": "G1", "pass": o["G1"], "text": f"年化多 {dc:.2f}、回撤深 {dm:.2f} 个百分点，目标分 {f(o['scoreVsH'])}"},
        {"id": "G2", "pass": o["G2"], "text": f"年化 {pct(o['C']['cagr']):.2f}% 对 {pct(o['B']['cagr']):.2f}%，目标分 {f(o['scoreVsB'])}"},
        {"id": "G3", "pass": o["G3"], "text": f"p {o['R3']['p']:.3f}，校正后 {o['R3']['pHolm']:.3f}（{o['R3']['K']} 次平移）"},
    ]
    h = o["R1"]["halves"]
    rows.append({"id": "R1", "pass": o["R1"]["pass"], "text": "；".join(
        f"{x['from'][:7]}–{x['to'][:7]} 年化 {pct(x['C']['cagr']):.2f}% 对各半 {pct(x['B']['cagr']):.2f}%" for x in h)})
    rows.append({"id": "R2", "pass": o["R2"]["pass"], "text": f"年化 {pct(o['R2']['C']['cagr']):.2f}%、回撤 −{pct(o['R2']['C']['mdd']):.2f}%"})
    rows.append({"id": "R4", "pass": o["R4"]["pass"], "text": f"去掉 {o['R4']['bestYear']} 年：{pct(o['R4']['C']):.2f}% 对各半 {pct(o['R4']['B']):.2f}%"})
    rows.append({"id": "R5", "pass": o["R5"]["pass"], "text": f"年化 {pct(o['R5']['C']['cagr']):.2f}%、回撤 −{pct(o['R5']['C']['mdd']):.2f}%"})
    r6 = o["R6"]
    rows.append({"id": "R6", "pass": r6["pass"], "text": f"年化 {pct(r6['C']['cagr']):.2f}% 对各半 {pct(r6['B']['cagr']):.2f}%、持有 {pct(r6['H']['cagr']):.2f}%；回撤 −{pct(r6['C']['mdd']):.2f}% 对 −{pct(r6['H']['mdd']):.2f}%"})
    for r in rows:
        r["label"] = LABELS[r["id"]]
    return {"verdict": o["verdict"], "failed": o["failed"], "p": round(o["R3"]["p"], 4), "pHolm": round(o["R3"]["pHolm"], 4), "rows": rows}


V = R["video"]
X1 = R["explore"]
video = {
    "claim": {"rotation": 419.7, "dividend": 162.4, "half": 159.7, "y2026": 10.14},
    "rows": [
        {"label": "C1 轮动（创业板 ↔ 中证红利）", "main": round(100 * V["C1"]["C"], 1), "videoCost": round(100 * X1["X1-C1"]["video"]["C"], 1)},
        {"label": "C2 轮动（创业板 ↔ 红利低波）", "main": round(100 * V["C2"]["C"], 1), "videoCost": round(100 * X1["X1-C2"]["video"]["C"], 1)},
        {"label": "B1 创业板、中证红利各半", "main": round(100 * V["C1"]["B"], 1), "videoCost": round(100 * X1["X1-C1"]["video"]["B"], 1)},
        {"label": "B2 创业板、红利低波各半", "main": round(100 * V["C2"]["B"], 1), "videoCost": round(100 * X1["X1-C2"]["video"]["B"], 1)},
        {"label": "一直拿中证红利", "main": round(100 * V["D1"], 1), "videoCost": None},
        {"label": "一直拿红利低波", "main": round(100 * V["D2"], 1), "videoCost": None},
        {"label": "一直拿创业板指", "main": round(100 * V["G"], 1), "videoCost": None},
        {"label": "持有沪深 300 全收益", "main": round(100 * V["H"], 1), "videoCost": None},
    ],
    "y2026": {"C1": pct(V["C1"]["C2026"] - 1), "C2": pct(V["C2"]["C2026"] - 1), "B1": pct(V["C1"]["B2026"] - 1),
              "H": pct(V["H2026"] - 1), "C1video": pct(X1["X1-C1"]["video"]["C2026"] - 1)},
}

years = sorted(C["C1"]["yearly"]["C"])
yearly = [{"year": y, "C1": pct(C["C1"]["yearly"]["C"][y]), "C2": pct(C["C2"]["yearly"]["C"][y]),
           "B1": pct(C["C1"]["yearly"]["B"][y]), "H": pct(C["C1"]["yearly"]["H"][y]),
           "G": pct(R["holds"]["G"]["yearly"][y]), "D1": pct(R["holds"]["D1"]["yearly"][y])} for y in years]

seg_label = {"2008": "2007-10 至 2008-12（成长腿用中证 500 代替）", "2015": "2015-06 至 2016-01", "2022": "2021-12 至 2024-01"}
crisis = [{"label": seg_label[k], **{kk: -pct(vv) for kk, vv in v.items()}} for k, v in R["crisis"]["segments"].items()]

E = R["explore"]
explore = [
    {"id": "X1", "label": "视频口径 C1：月末当天收盘换、万分之五、不扣持有费", "cagr": pct(E["X1-C1"]["cagr"]), "mdd": -pct(E["X1-C1"]["mdd"]), "ref": pct(E["X1-C1"]["B"]["cagr"]), "refLabel": "各半"},
    {"id": "X1", "label": "视频口径 C2", "cagr": pct(E["X1-C2"]["cagr"]), "mdd": -pct(E["X1-C2"]["mdd"]), "ref": pct(E["X1-C2"]["B"]["cagr"]), "refLabel": "各半"},
    *[{"id": "X2", "label": f"C1 改成和近 {lb} 个月末平均比", "cagr": pct(E[f'X2-{lb}']["cagr"]), "mdd": -pct(E[f'X2-{lb}']["mdd"]), "ref": pct(C["C1"]["B"]["cagr"]), "refLabel": "各半"} for lb in (2, 6, 12)],
    {"id": "X3", "label": "沪深 300 成长 ↔ 中证红利，2007 年起", "cagr": pct(E["X3"]["C"]["cagr"]), "mdd": -pct(E["X3"]["C"]["mdd"]), "ref": pct(E["X3"]["B"]["cagr"]), "refLabel": "各半"},
    {"id": "X4", "label": "中证 500 ↔ 中证红利，2007 年起", "cagr": pct(E["X4"]["C"]["cagr"]), "mdd": -pct(E["X4"]["C"]["mdd"]), "ref": pct(E["X4"]["B"]["cagr"]), "refLabel": "各半"},
    {"id": "X5", "label": "C1 方向变了且差 ≥ 5 个基点才换", "cagr": pct(E["X5"]["cagr"]), "mdd": -pct(E["X5"]["mdd"]), "ref": pct(C["C1"]["B"]["cagr"]), "refLabel": "各半"},
]

LEG = {"G": "成长（创业板）", "D": "红利"}
sig = [{"m": s["m"], "s": s["s"], "mean3": round(s["mean3"], 4), "leg": LEG[s["leg"]]} for s in R["signals"][-12:]]
seg = {n: {k: {kk: {"cagr": pct(vv["cagr"]), "mdd": -pct(vv["mdd"])} for kk, vv in v.items()} for k, v in R["segments"][n].items()} for n in ("C1", "C2")}

out = {
    "id": "L-145", "date": "2026-12-14", "prereg": PREREG, "window": {"start": R["anchor"], "end": R["end"]},
    "main": main, "gates": {"C1": gate_rows("C1"), "C2": gate_rows("C2")},
    "holm": {k: round(v, 4) for k, v in R["holm"]["adj"].items()},
    "switchesPerYear": round(C["C1"]["switchesPerYear"], 2), "growthShare": round(100 * C["C1"]["growthShare"], 1),
    "video": video, "yearly": yearly, "crisis": crisis, "explore": explore, "segments": seg,
    "inverse": {n: {"cagr": pct(v["cagr"]), "mdd": -pct(v["mdd"])} for n, v in R["inverse"].items()},
    "signals": sig, "current": {"m": R["current"]["m"], "s": R["current"]["s"], "mean3": round(R["current"]["mean3"], 4), "leg": LEG[R["current"]["leg"]]},
    "since": {"to": R["since"]["to"], "C1": pct(R["since"]["C1"]["C"]), "B1": pct(R["since"]["C1"]["B"]), "H": pct(R["since"]["H"])},
    "replication": {"fields": len(pairs), "maxDiff": max_rel},
}
dst = os.path.join(ROOT, "src/features/strategy-lab/data/shibor-rotation-cn.json")
json.dump(out, open(dst, "w"), ensure_ascii=False, indent=1)
open(dst, "a").write("\n")
print("exported", dst, "checked", len(pairs), "max abs diff", max_rel)
