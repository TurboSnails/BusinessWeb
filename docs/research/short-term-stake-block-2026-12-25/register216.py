"""Log only the five prespecified rules. Original data and method audit included."""

from hashlib import sha256

from source216 import BLOCK, HERE, HOLDER, PRIOR, read
from study216 import RULES, H, base

guard = base.guard


def register():
    paths = sorted(
        p
        for p in HERE.iterdir()
        if p.suffix in {".gz", ".json", ".csv", ".py"}
        or p.name in ("PLAN.md", "CHECK.md")
    )
    paths.extend(
        [
            PRIOR / "stake215.py",
            PRIOR / "events.csv.gz",
            BLOCK / "blocks.json.gz",
            BLOCK / "l182.py",
            HOLDER / "holder_direction_l173.py",
            base.HERE / "l185.py",
            base.BASE / "l171.py",
            base.EARLIER / "scan.py",
            base.EARLIER / "account.py",
            base.OLD / "engine.py",
            base.VOL / "l173.py",
        ]
    )
    source = sha256(b"".join(p.read_bytes() for p in paths)).hexdigest()
    tests = read(HERE / "results.json")["tests"]
    ledger = guard.TrialLedger()
    family = "L216-disclosed-block"
    with ledger.locked():
        prior = {r["factor"]: r for r in ledger.read("cn") if r.get("family") == family}
        for k in RULES:
            stats = {f: tests[k][f] for f in ("n", "dates", "net", "holm", "watch")}
            name = "L216_" + k
            cfg = {
                "market": "cn",
                "hold": H,
                "plan": str((HERE / "PLAN.md").relative_to(base.ROOT)),
            }
            params = {"rule": k, "kind": "screen"}
            if name in prior:
                assert (
                    prior[name]["stats"] == stats
                    and prior[name]["source_hash"] == source
                )
                continue
            ledger.append(
                "cn",
                {
                    "event": "evaluate",
                    "mode": "explore",
                    "factor": name,
                    "family": family,
                    "motivation": "深市董监高及关联人大宗买入披露后跟随十日，区分买方身份和同组卖出",
                    "source_hash": source,
                    "params": params,
                    "params_hash": guard.stable_hash(params, 64),
                    "config": cfg,
                    "config_hash": guard.stable_hash(cfg, 64),
                    "trial_id": name + "-" + guard.stable_hash([params, cfg]),
                    "stats": stats,
                    "note": "L-216 五项大宗跟随探索。折价、形态和旧股重叠只作归因。",
                },
                _locked=True,
            )


if __name__ == "__main__":
    register()
