#!/usr/bin/env python3
"""独立复算通过后，从与复算记录绑定的结果导出卡片数据。"""
import hashlib
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
DESTINATION = HERE.parents[2] / "src/features/strategy-lab/data/sentiment-us.json"
CANDIDATES = ("C1", "C2")
GATES = {
    "D1": "最大回撤至少浅 3 个百分点",
    "D2": "年化收益最多低 0.5 个百分点",
    "D3": "年化收益高于同平均股票比例的固定组合",
    "R1": "前后两半都能减轻回撤，年化最多低 1 个百分点",
    "R2": "晚一个月减仓仍达到两条主门槛",
    "R3": "和错开时点的规则相比，危机表现足够突出",
    "R4": "去掉帮助最大的一段危机仍能减轻回撤",
    "R5": "交易成本翻倍仍达到两条主门槛",
    "R6": "2015 年起回撤更浅，年化最多低 1 个百分点",
}


def points(value):
    number = 100 * value
    if abs(number) < 0.005:
        return "0.00"
    return f"{number:+.2f}"


def differences(window, key):
    return " / ".join(points(window[key][m] - window["B"][m]) for m in ("cagr", "mdd"))


def gate_details(r, key):
    main, windows, stress = r["main"], r["windows"], r["robustness"]
    placebo, omit = stress["R3"][key], stress["R4"][key]
    return {
        "D1": f'{points(main[key]["mdd"] - main["B"]["mdd"])} 个百分点',
        "D2": f'{points(main[key]["cagr"] - main["B"]["cagr"])} 个百分点',
        "D3": f'{points(main[key]["cagr"] - main[f"CONST_{key}"]["cagr"])} 个百分点',
        "R1": f'前半 {differences(windows["H1"], key)}，后半 {differences(windows["H2"], key)}',
        "R2": differences(stress["R2"], key),
        "R3": f'{placebo["atLeastActual"]} 次平移同样好或更好，校正后 p = {placebo["holm"]:.3f}',
        "R4": f'去掉 {omit["start"]} 至 {omit["trough"]}，回撤差 {points(omit["remaining"]["mdd"])} 个百分点',
        "R5": differences(stress["R5"], key),
        "R6": differences(windows["2015"], key),
    }


def main():
    raw = (HERE / "results.json").read_bytes()
    replication = json.loads((HERE / "replication.json").read_text())
    if (replication["matches"] is not True or replication["failed"] or replication["checks"] <= 0
            or not 0 <= replication["maxAbsDiff"] <= 1e-8
            or replication["resultsSha256"] != hashlib.sha256(raw).hexdigest()):
        raise SystemExit("停止导出：当前结果未通过独立复算")
    r = json.loads(raw)
    details = {key: gate_details(r, key) for key in CANDIDATES}
    data = {
        "study": r["study"], "window": r["window"], "months": r["main"]["B"]["n"],
        "main": {key: {k: stats[k] for k in ("cagr", "mdd", "sharpe", "equity")} for key, stats in r["main"].items()},
        "verdicts": {key: row["verdict"] for key, row in r["gates"].items()},
        "gates": [{"id": g, "label": label, **{
            key: {"pass": r["gates"][key]["pass"][g], "detail": details[key][g]} for key in CANDIDATES}}
            for g, label in GATES.items()],
        "recent": [{"start": r["windowBounds"][w][0], **{
            key: {m: r["windows"][w][key][m] for m in ("cagr", "mdd")} for key in ("B", *CANDIDATES)}}
            for w in ("2015", "2020", "2023")],
        "publication": [{"candidate": key, "start": r["windowBounds"][w][0], "detail": differences(r["windows"][w], key)}
                        for key, w in zip(CANDIDATES, ("BW_post", "HJTZ_post"))],
        "events": {"2022": {key: r["events"]["2022"][key] for key in ("B", "C1")}},
    }
    DESTINATION.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    main()
