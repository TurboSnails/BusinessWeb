#!/usr/bin/env python3
"""L-061 核对 A（DIAG.md 第 9 节）：把各模块研究的冻结脚本复制到临时目录重跑，逐字段比对结果文件。

用法：research-py/.venv/bin/python -I docs/research/portfolio-modules-2026-11-29/rerun_frozen.py [仓库根目录]
输出：同目录 rerun-frozen.json（只含比对摘要：字段数、最大差、不一致项；不含任何序列）。
不改仓库里的任何结果文件：脚本在临时目录里按原相对路径重建所需输入后运行。
"""
import hashlib
import json
import math
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else Path(__file__).resolve().parents[3]
HERE = Path(__file__).resolve().parent
PY = str(ROOT / "research-py/.venv/bin/python")
TOL = 1e-9
R = "docs/research/"

COUNTRIES = ["Australia", "Belgium", "Canada", "France", "Germany", "Italy", "Japan",
             "Netherlands", "Norway", "Spain", "Sweden", "Switzerland", "UK"]

JOBS = [
    {"study": "L-055", "modules": ["V22", "MF"],
     "copy": [R + "managed-futures-2026-11-28/run.py"],
     "cmds": [[PY, "-I", "{tmp}/" + R + "managed-futures-2026-11-28/run.py", str(ROOT)]],
     "compare": [R + "managed-futures-2026-11-28/results.json"]},
    {"study": "L-037", "modules": ["SEC"],
     "copy": [R + "sector-rotation-2026-11-26/run.py", R + "sector-rotation-2026-11-26/inputs/processed/kf12_vw.csv",
              R + "sector-rotation-2026-11-26/inputs/processed/etf_month_end_adjclose.csv",
              R + "sector-rotation-2026-11-26/inputs/raw/12_Industry_Portfolios_CSV.zip",
              R + "trend-1871-2026-11-26/inputs/ff-factors.json"],
     "cmds": [[PY, "{tmp}/" + R + "sector-rotation-2026-11-26/run.py"]],
     "compare": [R + "sector-rotation-2026-11-26/results.json"]},
    {"study": "L-026", "modules": ["TILT"],
     "copy": [R + "defensive-tilt-2026-11-26/run.mjs", R + "defensive-tilt-2026-11-26/inputs/industry.json",
              R + "macro-significance-2026-11-25/inputs.json", R + "late-cycle-2026-11-25/results.json"],
     "cmds": [["node", "{tmp}/" + R + "defensive-tilt-2026-11-26/run.mjs"]],
     "compare": [R + "defensive-tilt-2026-11-26/results.json"]},
    {"study": "L-042", "modules": ["STY"],
     "copy": [R + "style-rotation-2026-11-28/run.py"]
     + [R + f"style-rotation-2026-11-28/inputs/{f}" for f in ("legs_dxus.csv", "legs_em.csv", "legs_us.csv", "regional_factors.csv")]
     + [R + "style-rotation-2026-11-28/confirm/run_confirm.py"]
     + [R + f"style-rotation-2026-11-28/confirm/legs_{m}_full.csv" for m in ("dxus", "em", "us")],
     "cmds": [[PY, "{tmp}/" + R + "style-rotation-2026-11-28/run.py"],
              [PY, "{tmp}/" + R + "style-rotation-2026-11-28/confirm/run_confirm.py"]],
     "compare": [R + "style-rotation-2026-11-28/results.json", R + "style-rotation-2026-11-28/confirm/results.json"]},
    {"study": "L-036", "modules": ["BOND", "GOLD"],
     "copy": [R + "trend-momentum-2026-11-26/run.py", R + "trend-1871-2026-11-26/inputs/ff-factors.json",
              "research-py/data/processed/bond5_daily.csv", "research-py/data/processed/gold_daily.csv",
              R + "country-momentum-2026-11-26/inputs/Developed_ex_US_3_Factors.csv"]
     + [R + f"defensive-trend-2026-11-26/inputs/processed/{c}.csv" for c in COUNTRIES],
     "cmds": [[PY, "{tmp}/" + R + "trend-momentum-2026-11-26/run.py"]],
     "compare": [R + "trend-momentum-2026-11-26/results.json"]},
]


def walk(a, b, path, acc):
    if isinstance(a, bool) or isinstance(b, bool) or a is None or b is None or isinstance(a, str) or isinstance(b, str):
        if a != b:
            acc["mismatch"].append(path)
        acc["fields"] += 1
        return
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        acc["fields"] += 1
        if (isinstance(a, float) and math.isnan(a)) or (isinstance(b, float) and math.isnan(b)):
            if not (isinstance(a, float) and isinstance(b, float) and math.isnan(a) and math.isnan(b)):
                acc["mismatch"].append(path)
            return
        d = abs(a - b)
        acc["maxDiff"] = max(acc["maxDiff"], d)
        if d >= TOL:
            acc["mismatch"].append(path)
        return
    if isinstance(a, dict) and isinstance(b, dict):
        if set(a) != set(b):
            acc["mismatch"].append(path + "{keys}")
        for k in sorted(set(a) & set(b)):
            walk(a[k], b[k], f"{path}.{k}", acc)
        return
    if isinstance(a, list) and isinstance(b, list):
        if len(a) != len(b):
            acc["mismatch"].append(path + "[len]")
        for i, (x, y) in enumerate(zip(a, b)):
            walk(x, y, f"{path}[{i}]", acc)
        return
    acc["mismatch"].append(path + "{type}")


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def main():
    out = {"note": "核对 A：冻结脚本在临时目录重跑后逐字段比对（容差 1e-9）", "tolerance": TOL, "jobs": []}
    for job in JOBS:
        tmp = Path(tempfile.mkdtemp(prefix="l061-"))
        try:
            for rel in job["copy"]:
                dst = tmp / rel
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(ROOT / rel, dst)
                if sha(dst) != sha(ROOT / rel):
                    raise SystemExit(f"复制后 SHA 不符：{rel}")
            logs = []
            ok_run = True
            for cmd in job["cmds"]:
                c = [x.replace("{tmp}", str(tmp)) for x in cmd]
                p = subprocess.run(c, cwd=tmp, capture_output=True, text=True)
                logs.append({"cmd": " ".join(Path(x).name if "/" in x else x for x in cmd), "returncode": p.returncode,
                             "stderrTail": p.stderr.strip().splitlines()[-3:] if p.returncode else []})
                ok_run = ok_run and p.returncode == 0
            files = []
            for rel in job["compare"]:
                acc = {"file": rel, "fields": 0, "maxDiff": 0.0, "mismatch": []}
                new = tmp / rel
                if not ok_run or not new.exists():
                    acc["mismatch"].append("（未生成）")
                else:
                    walk(json.loads((ROOT / rel).read_text()), json.loads(new.read_text()), "$", acc)
                acc["mismatchCount"] = len(acc["mismatch"])
                acc["mismatch"] = acc["mismatch"][:20]
                acc["pass"] = acc["mismatchCount"] == 0
                files.append(acc)
            out["jobs"].append({"study": job["study"], "modules": job["modules"], "runs": logs, "files": files,
                                "pass": ok_run and all(f["pass"] for f in files)})
            print(job["study"], "pass" if out["jobs"][-1]["pass"] else "FAIL",
                  [(f["file"].split("/")[-2] + "/" + f["file"].split("/")[-1], f["fields"], f["maxDiff"], f["mismatchCount"]) for f in files])
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
    (HERE / "rerun-frozen.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")


if __name__ == "__main__":
    main()
