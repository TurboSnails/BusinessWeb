"""Register the four L-213 exploratory rules, with fixed source hashes."""

import hashlib
import sys

from events213 import RULES
from source213 import HERE, read

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def register():
    files = sorted(
        p
        for p in HERE.iterdir()
        if p.suffix in {".json", ".gz", ".csv", ".py"}
        or p.name in {"PLAN.md", "CHECK.md"}
    )
    files.append(HERE.parent / "etf-adjust-audit-2026-11-30/inputs-raw.json.gz")
    source = hashlib.sha256(b"".join(f.read_bytes() for f in files)).hexdigest()
    results = read("results.json")
    assert list(results) == list(RULES)
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {
            r["factor"]: r
            for r in ledger.read("cn")
            if r.get("family") == "L213-etf-dividend"
        }
        for k, r in results.items():
            params = {"rule": k}
            cfg = {
                "market": "cn",
                "hold": RULES[k][1] - RULES[k][0],
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            name = "L213_" + k
            stats = {
                "n": r["n"],
                "net": r["net"],
                "diff_a": r["A"]["diff"],
                "diff_b": r["B"]["diff"],
                "holm": r["holm"],
                "watch": r["watch"],
            }
            if name in prior:
                assert (
                    prior[name]["source_hash"] == source
                    and prior[name]["stats"] == stats
                )
                continue
            ledger.append(
                "cn",
                {
                    "event": "evaluate",
                    "mode": "explore",
                    "factor": name,
                    "family": "L213-etf-dividend",
                    "motivation": "场内基金分红引发的交易需求能否产生超过净值及同指数基金的短线净收益",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-213 四项境内股票 ETF 分红探索，历史已用。收盘交易、单位净值及同指数产品对照。无独立留出。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
