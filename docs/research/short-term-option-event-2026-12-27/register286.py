"""Register the six scheduled macro announcement trials once each."""

import hashlib
import json
import sys

from events286 import RULES
from panel286 import ARCHIVE, CAL, HERE

ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab import guard


def register():
    files = [
        ARCHIVE / "sources.json",
        ARCHIVE / "fetch229.py",
        CAL,
        HERE.parent / "short-term-putwrite-2026-12-27/extract285.py",
        HERE.parent / "short-term-putwrite-2026-12-27/daily285.py",
    ]
    files += [
        HERE / k
        for k in [
            "PLAN.md",
            "CHECK.md",
            "calendar.json",
            "calendar286.py",
            "panel286.py",
            "panel.json.gz",
            "events286.py",
            "stats286.py",
            "results.json",
            "trades.json.gz",
            "nav.json.gz",
            "daily286.py",
            "daily.json.gz",
            "cross.json",
            "audit286.py",
            "audit.json",
        ]
    ]
    source = hashlib.sha256(b"".join(p.read_bytes() for p in files)).hexdigest()
    results = json.loads((HERE / "results.json").read_text())
    assert list(results) == RULES
    ledger = guard.TrialLedger()
    with ledger.locked():
        prior = {
            r["factor"]: r
            for r in ledger.read("cn")
            if r.get("family") == "L286-macro-straddle"
        }
        for k, r in results.items():
            params = {"rule": k}
            cfg = {
                "market": "cn",
                "hold": "one_or_two",
                "plan": str((HERE / "PLAN.md").relative_to(ROOT)),
            }
            name = "L286_" + k
            stats = {
                "n": r["n"],
                "net": r["mean"][0] / 10000,
                "peer_diff": r["mean"][1] / 10000,
                "holm": r["holm"],
                "watch": r["observe"],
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
                    "family": "L286-macro-straddle",
                    "motivation": "统计局 CPI、PMI 公布前买入跨式，持有至公告后首个交易日开盘",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-286 六项探索，三类股指期权。分母为事前期货结算价 × 100，普通日配对作对照。已用历史。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
