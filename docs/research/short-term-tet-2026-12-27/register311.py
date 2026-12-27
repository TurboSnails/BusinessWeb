"""Record the two exploratory probes exactly once."""

import hashlib
import json
import sys

from study311 import BUY, CAL, CN, HERE, PAIRS, SELL, TAPE

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
# isort: split
from factorlab import guard


def register():
    data = json.loads((HERE / "results.json").read_text())
    files = [CN, CAL, TAPE] + [
        HERE / f
        for f in [
            "PLAN.md",
            "CHECK.md",
            "fetch311.py",
            "study311.py",
            "reports.json",
            "results.json",
            "audit311.py",
            "audit.json",
        ]
    ]
    sig = hashlib.sha256(b"".join(f.read_bytes() for f in files)).hexdigest()
    ledger = guard.TrialLedger()
    with ledger.locked():
        for k in PAIRS:
            r = data[k]["stats"]
            stats = {field: r[field] for field in ["n", "net", "wins", "holm", "watch"]}
            factor = "L311_tet_" + k
            old = [a for a in ledger.read("vn") if a["factor"] == factor]
            if old:
                assert (
                    len(old) == 1
                    and old[0]["source_hash"] == sig
                    and old[0]["stats"] == stats
                )
                continue
            params = {
                "pair": PAIRS[k],
                "buy": BUY,
                "sell": SELL,
                "entry": -4,
                "exit": 2,
            }
            cfg = {
                "market": "vn",
                "hold": 6,
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            h = guard.stable_hash
            ledger.append(
                "vn",
                {
                    "event": "evaluate",
                    "mode": "explore",
                    "status": "ok",
                    "factor": factor,
                    "family": "L311-tet",
                    "motivation": "越南春节大盘换中盘六段复核",
                    "source_hash": sig,
                    "params": params,
                    "params_hash": h(params, 64),
                    "config": cfg,
                    "config_hash": h(cfg, 64),
                    "trial_id": factor + "-" + h([params, cfg]),
                    "stats": stats,
                    "note": "L-311 两项探索，指数只作方向模拟，基金不足十二年。",
                },
                _locked=True,
            )
    print("verified", len(PAIRS))


if __name__ == "__main__":
    register()
