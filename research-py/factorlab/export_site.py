"""把因子实验室的状态导出成网站用的 public/data/factorlab.json（网站本身不跑 Python）。

内容：各市场数据概况（来自 MANIFEST）、试验登记簿计数、锁箱与解封状态、引擎校验摘要、各轮挖掘的结果。
不导出任何锁箱期数据或单个试验的收益序列。

用法：cd research-py && uv run python -m factorlab.export_site
"""

from __future__ import annotations

import importlib.util
import json
import re
from collections import Counter, defaultdict
from datetime import date, datetime, timezone
from pathlib import Path

from . import store
from .guard import MODES, matches_trial_metadata, trial_key

ROOT = Path(__file__).resolve().parents[2]
LEDGER = Path(__file__).resolve().parents[1] / "factor-ledger"
LOCKBOX = Path(__file__).resolve().parent / "lockbox.json"
ROUNDS = ROOT / "docs/research/factorlab/rounds"
OUT = ROOT / "public/data/factorlab.json"
# 统一外壳读写（scripts/dataset_envelope.py，规则登记在 scripts/lib/dataset-specs/us.mjs）
ENVELOPE = ROOT / "scripts/dataset_envelope.py"

MARKETS = [
    ("cn", "A 股", "日线（腾讯 + 新浪乘法复权因子），含退市股；巨潮点时 ST、行业、总股本"),
    ("hk", "港股", "日线（腾讯 + 新浪复权），只含当前上市股"),
    ("us", "美股个股", "日线（Yahoo，已还原拆股），只含当前上市股"),
    ("us_kf", "美国因子组合", "Ken French 数据库，组合级、由提供方处理退市"),
]
DATASET_MARKETS = [market for market, *_ in MARKETS] + ["us_sec"]
GRADE = {"A": "无幸存者偏差", "B": "有幸存者偏差（只含当前上市）", "C": "组合级，视同无偏"}
# L-042 的预注册使用组合级专用确认脚本，不写 evaluate 确认事件。
# docs/research/style-rotation-2026-11-28/confirm/PREREG-confirm.md
CUSTOM_CONFIRMATION_BATCHES = {("us_kf", "L042-2026Q4")}

# 引擎校验摘要（详见 docs/research/factorlab/VALIDATION.md）
VALIDATION = [
    {"market": "us", "check": "美股 12−1 月动量多空 vs Ken French 动量因子 UMD", "value": 0.91, "unit": "同月相关",
     "note": "错开 ±1 个月约为 0，时间对齐正确"},
    {"market": "cn", "check": "A 股规模因子多空 vs CH-4（Liu–Stambaugh–Yuan）SMB", "value": 0.93, "unit": "同月相关",
     "note": "反转、低波、低换手有效，动量无效，与公认规律一致"},
    {"market": "hk", "check": "港股股票池逐年收益 vs 大盘", "value": None, "unit": "",
     "note": "2006 +69%、2008 −46%、2009 +77%，与大盘一致；动量有效、短期反转无效"},
]


def _manifest(m: str) -> dict | None:
    try:
        manifest = store.read_manifest(m)
        return manifest if isinstance(manifest, dict) else None
    except (OSError, ValueError):
        return None


def data_summary() -> list[dict]:
    out = []
    for m, label, desc in MARKETS:
        man = _manifest(m)
        if not man:
            continue
        downloaded = man.get("downloaded_at")
        out.append({"market": m, "label": label, "desc": desc, "rows": man.get("rows"),
                    "securities": man.get("securities"), "coverage": man.get("coverage"),
                    "grade": man.get("survivorship"), "gradeText": GRADE.get(man.get("survivorship"), ""),
                    "downloadedAt": downloaded[:10] if isinstance(downloaded, str) else ""})
    pit = store.root() / "us_sec" / "pit"
    if pit.exists():
        n = sum(1 for _ in pit.glob("CIK*.parquet"))
        out.append({"market": "us_sec", "label": "美股财报（SEC）", "desc": "XBRL 点时财报，按申报日 + 1 个工作日生效",
                    "rows": None, "securities": n, "coverage": ["2009", "至今"], "grade": "A",
                    "gradeText": "含已退市公司的申报", "downloadedAt": datetime.fromtimestamp(
                        pit.stat().st_mtime, timezone.utc).date().isoformat()})
    return out


def _read_ledgers() -> tuple[dict[str, list[dict]], bool]:
    ledgers = {}
    invalid = False
    for p in sorted(LEDGER.glob("*.jsonl")):
        try:
            records = [json.loads(line) for line in p.read_text(encoding="utf-8").splitlines() if line.strip()]
        except (OSError, ValueError):
            invalid = True
            continue
        if not all(isinstance(record, dict) for record in records):
            invalid = True
            continue
        ledgers[p.stem] = records
    return ledgers, invalid


def ledger_summary(ledgers: dict[str, list[dict]] | None = None) -> dict:
    if ledgers is None:
        ledgers, _ = _read_ledgers()
    per = {}
    for market, recs in ledgers.items():
        evals = [r for r in recs if r.get("event", "evaluate") == "evaluate" or "stats" in r]
        ok = [r for r in evals if r.get("status") == "ok"]
        identities = [trial_key(r) for r in ok]
        timestamps = [r["ts"] for r in recs if isinstance(r.get("ts"), str)]
        per[market] = {
            "records": len(recs),
            "trials": len(ok),
            "distinct": len({key for key in identities if all(field is None or _public_id(field) for field in key)}),
            "byMode": dict(Counter(r["mode"] for r in ok if r.get("mode") in MODES)),
            "factors": sorted({r["factor"] for r in ok if _public_id(r.get("factor"))}),
            "last": max(timestamps, default=None),
        }
    return per


def _public_id(value) -> bool:
    return isinstance(value, str) and bool(re.fullmatch(r"\w[\w.-]*", value))


def _confirmation_status(market: str, batch: str, identity: tuple, evidence: list) -> str:
    successes = 0
    for ledger_market, record in evidence:
        declared_market = record.get("market")
        declared_batch = record.get("batch_id")
        if market not in (ledger_market, declared_market):
            continue
        # 同名因子可以在别批出现；没有批号的成功登记无法安全归属。
        if _public_id(declared_batch) and declared_batch != batch:
            continue
        if (ledger_market != market or declared_market != market or declared_batch != batch
                or trial_key(record) != identity or record.get("test_override") is True
                or (record.get("factor_kind") == "registered" and not matches_trial_metadata(record))):
            return "invalid"
        successes += 1
    if successes > 1:
        return "invalid"
    return "confirmed" if successes == 1 else "pending"


def guard_summary(ledger_snapshot: tuple[dict[str, list[dict]], bool] | None = None) -> dict:
    ledgers, unavailable = _read_ledgers() if ledger_snapshot is None else ledger_snapshot
    cfg = json.loads(LOCKBOX.read_text(encoding="utf-8"))
    try:
        unseals = json.loads((LEDGER / "unseals.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        unseals = None
    if not isinstance(unseals, list):
        unseals = []
        unavailable = True

    markets = cfg.get("markets", {})
    groups = defaultdict(list)
    used = Counter()
    batches = Counter()
    for u in unseals:
        if not isinstance(u, dict) or not _public_id(u.get("market")) or u["market"] not in markets:
            unavailable = True
            continue
        market, batch = u["market"], u.get("batch_id")
        candidates = u.get("candidates")
        batches[market] += 1
        if isinstance(candidates, list):
            used[market] += len(candidates)
        if not _public_id(batch):
            unavailable = True
            continue
        groups[market, batch].append(u)

    evidence = defaultdict(list)
    for market, records in ledgers.items():
        for record in records:
            if (record.get("event") == "evaluate" and record.get("mode") == "confirm"
                    and record.get("status") == "ok" and _public_id(record.get("factor"))):
                evidence[record["factor"]].append((market, record))

    confirmations = []
    custom_batches = []
    for (market, batch), entries in groups.items():
        if (market, batch) in CUSTOM_CONFIRMATION_BATCHES:
            custom_batches.append({"market": market, "batchId": batch})
            unavailable |= len(entries) != 1
            continue
        unavailable |= market not in ledgers
        identities = []
        invalid_batch = len(entries) != 1
        for entry in entries:
            candidates = entry.get("candidates")
            if not isinstance(candidates, list) or not candidates or entry.get("test_override") is True:
                unavailable = True
                invalid_batch = True
                continue
            for candidate in candidates:
                identity = trial_key(candidate) if isinstance(candidate, dict) else ()
                if not identity or not all(_public_id(field) for field in identity):
                    unavailable = True
                    invalid_batch = True
                    continue
                identities.append(identity)

        invalid_batch |= len({identity[0] for identity in identities}) != len(identities)
        for identity in dict.fromkeys(identities):
            factor, source_hash, params_hash, config_hash = identity
            status = "invalid" if invalid_batch else _confirmation_status(market, batch, identity, evidence[factor])
            confirmations.append({
                "market": market, "batchId": batch, "factor": factor, "sourceHash": source_hash,
                "paramsHash": params_hash, "configHash": config_hash, "status": status,
            })

    return {
        "budget": cfg.get("budget_candidates"),
        "exploreFrac": cfg.get("explore_frac"),
        "embargoMonths": cfg.get("embargo_months"),
        "markets": {market: {**window, "used": used[market], "batches": batches[market]}
                    for market, window in markets.items()},
        "confirmations": confirmations,
        "customBatches": custom_batches,
        "confirmationsUnavailable": unavailable,
    }


def rounds_summary() -> list[dict]:
    """每轮一个 docs/research/factorlab/rounds/R*.json（由研究脚本写，可缺）；没有 JSON 时只给计划文件。"""
    out = []
    def _num(md):
        m = re.match(r"R(\d+)", md.stem)
        return (int(m.group(1)) if m else 10**9, md.stem)

    for md in sorted(ROUNDS.glob("R*.md"), key=_num):
        js = md.with_suffix(".json")
        item = {"id": md.stem.split("-")[0], "file": f"docs/research/factorlab/rounds/{md.name}", "status": "进行中"}
        if js.exists():
            item.update(json.loads(js.read_text(encoding="utf-8")))
        out.append(item)
    return out


def multiple_testing_summary() -> dict:
    """多重检验摘要。发生错误时只公开可用性。"""
    try:
        from .multiple import build, site_summary
        return site_summary(build())
    except Exception:  # noqa: BLE001 — 导出页不能因审计失败而整页空白
        return {"error": "多重检验摘要暂不可用。", "unavailable": True}


def _download_date(row: dict) -> date | None:
    value = row.get("downloadedAt")
    if isinstance(value, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        try:
            return date.fromisoformat(value)
        except ValueError:
            pass
    return None


def _merge_data(fresh: list[dict]) -> list[dict]:
    """本机清单缺失或过旧时，沿用已有 factorlab.json 的数据集。"""
    try:
        old = json.loads(OUT.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        old = {}
    if not isinstance(old, dict):
        old = {}
    # 数据集清单：接入统一外壳后叫 datasets（旧文件叫 data）
    old_data = old.get("datasets", old.get("data"))
    old_rows = old_data if isinstance(old_data, list) else []
    by = {d["market"]: {**d, "retained": True} for d in old_rows
          if isinstance(d, dict) and _public_id(d.get("market"))}
    for d in fresh:
        market = d["market"]
        if market in by:
            downloaded_at = _download_date(d)
            previous_date = _download_date(by[market])
            if downloaded_at is None or (previous_date is not None and downloaded_at < previous_date):
                continue
        by[market] = {k: v for k, v in d.items() if k != "retained"}
    out = [by[m] for m in DATASET_MARKETS if m in by]
    out.extend(v for k, v in by.items() if k not in DATASET_MARKETS)
    return out


def build() -> dict:
    data = _merge_data(data_summary())
    dataset_markets = {d["market"] for d in data}
    ledger_snapshot = _read_ledgers()
    return {
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "datasets": data,
        "missingDatasets": [market for market in DATASET_MARKETS if market not in dataset_markets],
        "validation": VALIDATION,
        "ledger": ledger_summary(ledger_snapshot[0]),
        "guard": guard_summary(ledger_snapshot),
        "rounds": rounds_summary(),
        "multipleTesting": multiple_testing_summary(),
    }


def _envelope():
    """按文件路径加载 scripts/dataset_envelope.py（不把 scripts/ 加进 sys.path，免得同名模块互相遮挡）。"""
    spec = importlib.util.spec_from_file_location("dataset_envelope", ENVELOPE)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def main() -> None:
    d = build()
    # 写载荷后由 node 按登记规则补外壳；除生成时间外内容没变时保留原文件
    _envelope().write_enveloped(OUT, d, indent=2)
    mt = "有" if d.get("multipleTesting") and not d["multipleTesting"].get("unavailable") else "无"
    print(f"已写 {OUT.relative_to(ROOT)}：{len(d['datasets'])} 个数据集，登记簿 {sum(v['trials'] for v in d['ledger'].values())} 次试验，多重检验摘要 {mt}")


if __name__ == "__main__":
    main()
