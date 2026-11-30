"""L-100 页面数据导出：results.json + replication.json → src/features/strategy-lab/data/ah-rotation.json
只有第二实现全部一致（replication.json all_ok）才导出。用法：python3 -I export_ui.py"""
import json, os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
R = json.load(open(os.path.join(HERE, "results.json")))
REP = json.load(open(os.path.join(HERE, "replication.json")))
assert REP["all_ok"], "第二实现不一致，不导出"


def p(x, nd=2):
    return round(100 * x, nd)


def sgn(x):
    return ("+" if x > 0 else "−" if x < 0 else "") + "%.2f" % abs(100 * x)


def fp(x):
    return ("−" if x < 0 else "") + "%.2f%%" % abs(100 * x)


LBL = {"A": "A 篮子", "H": "H 篮子"}


def gate_rows(c):
    G = R[c]; m = G["main"]; B = G["B"]
    rows = [
        {"id": "O1", "label": "O1 年化比 B 多 ≥ 2 个百分点", "pass": G["O1"]["pass"],
         "text": "%s 对 %s（%s），差 %s 个百分点" % (fp(m["C"]["cagr"]), fp(m["B"]["cagr"]), LBL[B], sgn(G["O1"]["diff"]))},
        {"id": "O2", "label": "O2 最大回撤不比 B 深超过 3 个百分点", "pass": G["O2"]["pass"],
         "text": "%s 对 %s，差 %s" % (fp(m["C"]["mdd"]), fp(m["B"]["mdd"]), sgn(G["O2"]["diff"]))},
        {"id": "O3", "label": "O3 夏普不低于两篮中较高者", "pass": G["O3"]["pass"],
         "text": "%.2f 对 %.2f" % (G["O3"]["C"], G["O3"]["max_AH"])},
        {"id": "O4", "label": "O4 年化高于各半", "pass": G["O4"]["pass"],
         "text": "%s 对 %s" % (fp(m["C"]["cagr"]), fp(m["M"]["cagr"]))},
    ]
    h = G["R1"]["halves"]
    rows.append({"id": "R1", "label": "R1 前后两半都多赚", "pass": G["R1"]["pass"],
                 "text": "前半对%s %s、后半对%s %s 个百分点" % (LBL[h[0]["B"]], sgn(h[0]["d_cagr"]), LBL[h[1]["B"]], sgn(h[1]["d_cagr"]))})
    r2 = G["R2"]
    rows.append({"id": "R2", "label": "R2 晚一期（C1 信号晚一个月 / C2 改月中取样）", "pass": r2["pass"],
                 "text": "年化差 %s、回撤差 %s" % (sgn(r2["d_cagr"]), sgn(r2["d_mdd"]))})
    r3 = G["R3"]
    rows.append({"id": "R3", "label": "R3 安慰剂（两个候选 Holm 校正后 p ≤ 0.10）", "pass": r3["pass"],
                 "text": "p %.3f，校正后 %.3f" % (r3["p"], r3["p_holm"])})
    r4 = G["R4"]
    rows.append({"id": "R4", "label": "R4 去掉最好一年仍多赚", "pass": r4["pass"],
                 "text": "去掉 %d 年后差 %s 个百分点" % (r4["best_year"], sgn(r4["d_cagr"]))})
    r5 = G["R5"]
    rows.append({"id": "R5", "label": "R5 成本翻倍后 O1、O2 仍成立", "pass": r5["pass"],
                 "text": "年化差 %s、回撤差 %s" % (sgn(r5["d_cagr"]), sgn(r5["d_mdd"]))})
    r6 = G["R6"]
    rows.append({"id": "R6", "label": "R6 2015 年起仍多赚", "pass": r6["pass"],
                 "text": "%s 对 %s（%s），差 %s" % (fp(r6["C"]["cagr"]), fp(r6["Bs"]["cagr"]), LBL[r6["B"]], sgn(r6["d_cagr"]))})
    return {"verdict": G["verdict"], "B": B, "failed": [r["id"] for r in rows if not r["pass"]], "rows": rows}


def main_block(c):
    m = R[c]["main"]
    return {k: {"cagr": p(v["cagr"]), "mdd": p(v["mdd"]), "sharpe": round(v["sharpe"], 2)} for k, v in m.items() if k != "B"} | {
        "window": R["meta"]["windows"][c]}


seg = R["report"]["segments"]
segments = [{"label": k, **{n: (p(v[n]["cum"], 1) if n in v else None) for n in ("A", "H", "M", "C1", "C2")}} for k, v in seg.items()
            if not k.endswith("年起")]
recent = []
for lab, key in (("2015 年起", None), ("2020 年起", "2020"), ("2023 年起", "2023")):
    if key is None:
        r1, r2 = R["C1"]["R6"], R["C2"]["R6"]
        recent.append({"label": lab, "C1": p(r1["C"]["cagr"]), "C2": p(r2["C"]["cagr"]),
                       "A": None, "H": None})
    else:
        a, b = R["C1"]["recent"][key], R["C2"]["recent"][key]
        recent.append({"label": lab, "C1": p(a["C"]["cagr"]), "C2": p(b["C"]["cagr"]), "A": p(a["A"]["cagr"]), "H": p(a["H"]["cagr"])})
# 2015 年起的 A、H 年化（R6 里 B 只有一个，另一个从分段累计推回年化）
for nm in ("A", "H"):
    cum = seg["2015 年起"][nm]["cum"]; n = seg["2015 年起"][nm]["n"]
    recent[0][nm] = p((1 + cum) ** (12 / n) - 1)

bf = R["report"]["c2_backfill"]
decay = {lab: {k: {"cagr": p(v["cagr"]), "mdd": p(v["mdd"], 1)} for k, v in blk.items()} for lab, blk in bf.items()}
decay["发布后 2013-08–2026-10"] = {k: {"cagr": R["C2"]["main"][k]["cagr"] * 100, "mdd": round(R["C2"]["main"][k]["mdd"] * 100, 1)}
                                for k in ("A", "H", "M")} | {"C2": {"cagr": p(R["C2"]["main"]["C"]["cagr"]),
                                                                 "mdd": p(R["C2"]["main"]["C"]["mdd"], 1)}}
for v in decay["发布后 2013-08–2026-10"].values():
    v["cagr"] = round(v["cagr"], 2)
decay_rows = [{"label": lab, **decay[lab]} for lab in ("2006-02–2013-07 回溯", "发布后 2013-08–2026-10")]

path = R["report"]["c1_states"]["path"]
post = [w for m, w in path if m >= "2015-01"]
states = {"H": p(R["report"]["c1_states"]["H"], 1), "half": p(R["report"]["c1_states"]["half"], 1), "A": p(R["report"]["c1_states"]["A"], 1),
          "post2015H": round(100 * sum(1 for w in post if w == 1) / len(post), 1),
          "post2015half": round(100 * sum(1 for w in post if w == 0.5) / len(post), 1),
          "post2015A": round(100 * sum(1 for w in post if w == 0) / len(post), 1),
          "aMonths": R["report"]["c1_excess_by_state"]["0.0"]["months"],
          "aExcess": round(100 * R["report"]["c1_excess_by_state"]["0.0"]["mean_monthly_excess"], 2)}

dv = R["report"]["dividend_sensitivity"]
DLAB = {"a_不含股息": "不含股息", "b_k=1": "股息代理不校准", "c_H股息扣20%": "H 股股息扣 20%（南向个人）", "d_H股息不放大": "H 股股息不按溢价放大"}
dividend = [{"label": "主口径", "C1": p(R["C1"]["O1"]["diff"]), "C2": p(R["C2"]["O1"]["diff"])}] + [
    {"label": DLAB[k], "C1": p(v["C1"]["d_cagr"]), "C2": p(v["C2"]["d_cagr"])} for k, v in dv.items()]

EXL = {"X1 三分位": "三分位切点", "X2 80/20": "80 / 20 切点", "X3 中位二分": "中位二分（全 H / 全 A）",
       "X4 滚动 60 个月分位": "滚动 5 年分位", "X5 36 个月 z 分数": "36 个月 z 分数 ±1", "X6 信号换 H50066": "信号换上证沪港通 AH 溢价",
       "X7 换篮子（沪深300全收益 / 国企+2828分红）": "篮子换成沪深 300 / 恒生国企", "X8 追强（过去 12 个月较强者）": "追强（持过去 12 个月较强的一篮）",
       "X9 C2 全期（含回溯）": "精明指数全期（含发布前回溯）", "X12 C1 + C2 各半": "C1 与 C2 各半"}
explore = []
for k, v in R["explore"].items():
    if k not in EXL:
        continue
    ref = max(v["A"]["cagr"], v["H"]["cagr"])
    explore.append({"id": k.split(" ")[0], "label": EXL[k], "window": "%s 至 %s" % tuple(v["window"]), "cagr": p(v["cagr"]),
                    "mdd": p(v["mdd"]), "bestBasket": p(ref)})
x10 = R["explore"]["X10 上证50AH优选（价格）对上证50（价格）"]

out = {
    "study": "L-100", "date": "2026-11-30", "prereg": R["meta"]["spec_commit"],
    "main": {"C1": main_block("C1"), "C2": main_block("C2")},
    "gates": {"C1": gate_rows("C1"), "C2": gate_rows("C2")},
    "recent": recent, "segments": segments, "decay": decay_rows, "c1States": states, "dividend": dividend,
    "explore": explore,
    "x10": {"window": "%s 至 %s" % tuple(x10["window"]), "smart": p(x10["AH优选"]["cagr"]), "sse50": p(x10["上证50"]["cagr"])},
    "sanityCorr": round(R["report"]["sanity_corr_AminusH_vs_dlogHSAHP"], 3),
    "hsahpNow": R["report"]["hsahp_month_end"][-1][1],
    "replication": {"items": REP["n_checks"], "maxDiff": REP["max_abs_diff_deterministic"]},
}
dst = os.path.join(ROOT, "src", "features", "strategy-lab", "data", "ah-rotation.json")
json.dump(out, open(dst, "w"), ensure_ascii=False, indent=1)
print("wrote", dst)
