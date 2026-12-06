"""L-137 CLARIFY-4 探索的第二实现：不 import run.py / explore_dce.py。执行 replicate.py 的独立实现，
只在读入期货快照后把新浪大商所行并入（信号月 ≥ 2019-07），C1 部分照常执行但不使用；与 explore-dce.json 对照 C2、70/30、期货腿与 2015 年起。

    research-py/.venv/bin/python -I docs/research/cn-select-frontier-2026-12-06/replicate_dce.py  → 同目录 replication-dce.json
"""
import json
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
src = (HERE / "replicate.py").read_text()
anchor = 'snap = json.loads(gzip.decompress((HERE / "inputs-futures.json.gz").read_bytes()))\n'
assert anchor in src
src = src.replace(anchor, anchor + '''_dce = json.loads(gzip.decompress((HERE / "inputs-dce-sina.json.gz").read_bytes()))
snap["markets"]["DCE_SINA"] = {d: r for d, r in _dce["rows"].items() if d[:7] >= "2019-07" and d in set(snap["dates"])}
''', 1)
src = src[: src.index("# ---------- 对照 ----------")]
ns = {"__file__": str(HERE / "replicate.py"), "__name__": "l137rep_dce"}
exec(compile(src, str(HERE / "replicate.py"), "exec"), ns)
rep = ns["rep"]
ex = json.loads((HERE / "explore-dce.json").read_text())
st = ex["full"]["stats"]
pairs = [("C2.cagr", rep["C2"]["cagr"], st["C2"]["cagr"]), ("C2.mdd", rep["C2"]["mdd"], st["C2"]["mdd"]),
         ("C2.sharpe", rep["C2"]["sharpe"], st["C2"]["sharpe"]), ("B.cagr", rep["B"]["cagr"], st["B"]["cagr"]),
         ("leg.cagr", rep["leg"]["cagr"], ex["legStats"]["withDce"]["cagr"]),
         ("C2.from2015", rep["C2_from2015"]["cagr"], st["C2"]["from2015"])]
rows = [{"name": n, "replicate": a, "main": b, "absDiff": abs(a - b)} for n, a, b in pairs]
mx = max(r["absDiff"] for r in rows)
rows = [{k: (float(v) if k != "name" else v) for k, v in r.items()} for r in rows]
mx = float(mx)
out = {"rows": rows, "maxAbsDiff": mx, "agree": bool(mx < 1e-4)}
(HERE / "replication-dce.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
for r in rows:
    print(f"{r['name']:14s} {r['replicate']:10.5f} {r['main']:10.5f} {r['absDiff']:.2e}")
print("maxAbsDiff", mx)
sys.exit(0 if out["agree"] else 1)
