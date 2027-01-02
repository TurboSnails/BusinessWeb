"""L-044 草稿的只读复核。仅用 R9 已公布的统计量做功效近似，不解码 KF 文件。"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import sys
from datetime import date
from pathlib import Path
from statistics import NormalDist, mean

ROOT = Path(__file__).resolve().parents[1]
ROUNDS = ROOT.parent / "docs/research/factorlab/rounds"
R9 = {
    "R9_us_kf.py": "56aab8e72376d0bd3e3a053f60813760349b592bb02d8e00995586a7f8b4e9fc",
    "R9-detail.json": "f209b97f5491d96622326cff28756ee06ad9e60a7618bc10418a302528164645",
    "R9-2026-11-28.md": "3e33e3257ff68d816ab486627ebdb87bd65dfd34eeffbf82a31a0dd208dce89b",
    "R9-2026-11-28.json": "3292f3928fa5b053616450234c8a49d3ce32845e6b05d445ef10117a80ccce6f",
}
PARQUET = "767b1b9666a307e42edc02f4f16ebf470c9ee6382075b20d4ee80f1cd8839c10"
ZIPS = {
    "Portfolios_Formed_on_RESVAR": "b1702ba01a9de7ce7d4ee21c7ddbace93df5da791a6ebfa67998959fe232b9b2",
    "Portfolios_Formed_on_E-P": "cf609cb700cb8b4d63aa40d6b06a1579b956213adb59c83bb4d6523b9e359a28",
    "Portfolios_Formed_on_NI": "341cff586603b6bf9b89f5d03e5e8996618eaf83d7309ca95598744a9208f970",
    "Portfolios_Formed_on_AC": "98d4733e85d23a841503d151c67d559d2b2f79029bf4443e8d29af65f82ad723",
    "F-F_Research_Data_Factors": "b03d39e4bb253dda0f14893db3b78e64b40b8d6549a0fc0fd4111dae84c98618",
}
NAMES = ("L044_COMBO4", "L044_RESVAR", "L044_EP", "L044_NI")
QUARTER = "2027Q1"
WINDOW = {"start": "2023-11-01", "end": "2026-11-30"}
NORMAL = NormalDist()


def read_r9(folder: Path) -> tuple[dict, list[dict]]:
    """只解析哈希已核对的汇总，不导入旧脚本（它会整表读取）。"""
    files = {}
    for name, expected in R9.items():
        payload = (folder / name).read_bytes()
        if hashlib.sha256(payload).hexdigest() != expected:
            raise ValueError(f"{name} 与 R9 记录不符")
        if name.endswith(".json"):
            files[name] = json.loads(payload)
    detail = files["R9-detail.json"]["detail"]
    combo = detail["combo_lockbox_eligible"]
    eligible = [c for c in detail["candidates"] if c["pass123"] and c["G4_kept"] and not c["lockbox_seen"]]
    eligible.sort(key=lambda c: c["post"]["alpha_t"], reverse=True)
    selected = ["4 因子等权组合", *(c["name"] for c in eligible[:3])]
    if (detail["window"] != ["1963-07", "2023-10"] or combo["members"] != [5, 3, 8, 4]
            or [c["id"] for c in eligible] != [3, 8, 5, 4]
            or files["R9-2026-11-28.json"]["candidates"]["us_kf"] != selected):
        raise ValueError("R9 探索期、四腿组合或晋级顺序不符")
    return combo, eligible


def check_kf(folder: Path) -> dict:
    """只核对草稿的 202609 版本。清单覆盖不能证明锁箱内逐月逐列无缺。"""
    manifest = json.loads((folder / "MANIFEST.json").read_text(encoding="utf-8"))
    if manifest["market"] != "us_kf" or manifest["coverage"][-1] != "2026-09-30":
        raise ValueError("KF 市场或清单终点不符")
    start = date.fromisoformat(WINDOW["start"])
    end = date.fromisoformat(manifest["coverage"][-1])
    files = {"portfolios.parquet": PARQUET}
    for dataset, expected in ZIPS.items():
        item = manifest["datasets"][dataset]
        first = date.fromisoformat(item["start"])
        weights = item["weightings"]
        if (item["sha256"] != expected or item["created_from"] != "This file was created using the 202609 CRSP database."
                or first > date(1963, 7, 31) or item["end"] != end.isoformat()
                or not isinstance(weights, list) or "vw" not in weights or item["missing_cells"] != 0):
            raise ValueError(f"{dataset} 的版本、覆盖或加权口径不符")
        count = (end.year - first.year) * 12 + end.month - first.month + 1
        if item["portfolios"] <= 0 or count * item["portfolios"] * len(weights) != item["rows"]:
            raise ValueError(f"{dataset} 的清单行数与月份、组合数及加权方式不符")
        files[f"raw/{dataset}_CSV.zip"] = expected
    for name, expected in files.items():
        with (folder / name).open("rb") as source:
            actual = hashlib.file_digest(source, "sha256").hexdigest()
        if manifest["sha256"][name] != expected or actual != expected:
            raise ValueError(f"{name} 与草稿版本或清单不符")
    months = (end.year - start.year) * 12 + end.month - start.month + 1
    return {"verified_files": len(files), "from": start.strftime("%Y-%m"), "through": end.strftime("%Y-%m"),
            "nominal_months": months}


def check_batch(config: dict, history: list) -> dict:
    """检查指定季度的账面余量。解封时仍须由 guard 在持锁状态下重查。"""
    if config["markets"]["us_kf"] != WINDOW or config["embargo_months"] != 1:
        raise ValueError("us_kf 锁箱窗口或隔离期已变")
    if not isinstance(history, list):
        raise ValueError("解封记录必须是数组")
    rows = [row for row in history if row["market"] == "us_kf"]
    if any(row["quarter"] == QUARTER or row["batch_id"] == "2027Q1-us" for row in rows):
        raise ValueError("us_kf 同季或同名批次已使用")
    used = sum(len(row["candidates"]) for row in rows)
    budget = config["budget_candidates"]
    if type(budget) is not int or used + len(NAMES) > budget:
        raise ValueError("us_kf 剩余名额不足")
    if (budget != 24 or len(rows) != 1 or rows[0]["batch_id"] != "L042-2026Q4"
            or rows[0]["quarter"] != "2026Q4" or rows[0]["interval"] != list(WINDOW.values())
            or rows[0]["test_override"] is not False
            or sorted(c["factor"] for c in rows[0]["candidates"]) != ["L042_R1", "L042_R2"]):
        raise ValueError("us_kf 历史批次或预算与独立性审计不符")
    return {"quarter": QUARTER, "used": used, "proposed": len(NAMES), "budget": budget}


def power(anchor: dict, effect: float, months: int) -> dict:
    """假定真实效应为 m*、标准误固定，估计单个候选同时满足幅度及显著性的概率界。"""
    alpha, t, n = (anchor[k] for k in ("alpha_ann", "alpha_t", "n"))
    if not all(math.isfinite(x) and x > 0 for x in (alpha, t, n, effect, months)):
        raise ValueError("功效估算须用正且有限的 R9 输入")
    se = alpha / t * math.sqrt(n / months)
    floor = effect / 2

    def probability(cutoff: float) -> float:
        critical = max(floor, NORMAL.inv_cdf(1 - cutoff) * se)
        return NORMAL.cdf((effect - critical) / se)

    return {"months": months, "m_star": effect, "floor": floor, "se": se,
            "magnitude_only": NORMAL.cdf((effect - floor) / se),
            "lower": probability(0.05 / len(NAMES)), "upper": probability(0.05)}


def draft_effects(eligible: list[dict]) -> list[float]:
    """D1 取发表后估计，D2(a) 用四个成分的平均。AC 只进入 U1。"""
    singles = [c["post"]["alpha_ann"] for c in eligible]
    return [mean(singles), *singles[:3]]


def scenarios(folder: Path) -> dict:
    combo, eligible = read_r9(folder)
    # D2(a) 不同起点的成分均值只能定幅度，误差尺度取同窗的组合统计量。
    post = [combo["post2000"], *(c["post"] for c in eligible[:3])]
    full = [combo["full"], *(c["full"] for c in eligible[:3])]
    effects = draft_effects(eligible)
    half = [c["alpha_ann"] / 2 for c in full]
    cases = {
        "draft": (post, effects),
        "combo_post2000": (post[:1], [combo["post2000"]["alpha_ann"]]),
        "half_full": (full, half),
        "singles_min": (post, [effects[0], *(min(a, b) for a, b in zip(effects[1:], half[1:], strict=True))]),
    }
    return {case: {name: [power(anchor, effect, m) for m in (35, 36, 37)]
                   for name, anchor, effect in zip(NAMES[:len(anchors)], anchors, values, strict=True)}
            for case, (anchors, values) in cases.items()}


def check_local() -> dict:
    config = json.loads((ROOT / "factorlab/lockbox.json").read_text(encoding="utf-8"))
    history = json.loads((ROOT / "factor-ledger/unseals.json").read_text(encoding="utf-8"))
    return {"batch": check_batch(config, history), "manifest_coverage": check_kf(ROOT / "factor-data/us_kf")}


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--public-only", action="store_true", help="仅复现公开汇总近似，不检查私有文件和名额")
    args = parser.parse_args(argv)
    try:
        report = {"stage": "draft", "unseal_authorized": False, "rolling_power_done": False,
                  "approximation": scenarios(ROUNDS)}
        if not args.public_only:
            report.update(check_local())
    except (OSError, ValueError, KeyError, TypeError, IndexError) as error:
        print(f"L-044 草稿复核未通过，停止准备。{error}", file=sys.stderr)
        return 3
    print(json.dumps(report, ensure_ascii=False, allow_nan=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
