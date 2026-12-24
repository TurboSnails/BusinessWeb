"""public/data 数据文件统一外壳的 Python 读写工具（规范见 src/utils/datasetEnvelope.ts 文件头）。

与 scripts/lib/dataset-envelope.mjs 同一识别规则：顶层同时有 source / generatedAt / frequency /
expectedLagDays / status 才算带外壳；有 data 键时载荷是 data，否则是整个对象（外壳字段并列在顶层）。
旧文件（没有外壳）原样读写，Python 脚本不自行编造外壳——频率、单位等由 scripts/lib/dataset-specs.mjs 统一维护。

用法（脚本位于 scripts/ 下时可直接 import）：
    from dataset_envelope import read_dataset, rewrap, write_json
    doc, rows = read_dataset(path)          # doc 是原文件内容，rows 是载荷
    ...修改 rows...
    write_json(path, rewrap(doc, rows, asOf='2026-11-27'))

新接入外壳的文件（规则已在 dataset-specs.mjs 登记）用 write_enveloped：先写旧格式载荷，再调
node scripts/migrate-dataset-envelope.mjs 按登记规则补外壳（数据日等由 JS 规则推算，Python 不另写一套）。
"""
import copy
import datetime as dt
import json
import subprocess
from pathlib import Path

MIGRATE = Path(__file__).resolve().parent / 'migrate-dataset-envelope.mjs'

MARKER_KEYS = ('source', 'generatedAt', 'frequency', 'expectedLagDays', 'status')
META_KEYS = ('schemaVersion', 'source', 'asOf', 'asOfByMarket', 'generatedAt', 'frequency', 'expectedLagDays', 'calendar', 'units', 'currency', 'status')


def is_envelope(doc):
    return isinstance(doc, dict) and all(k in doc for k in MARKER_KEYS)


def payload(doc):
    """载荷：带外壳且有 data 时取 data，否则原样。
    带外壳时返回副本：调用方原地修改载荷不会改到 doc，rewrap 才能判断内容是否变化。"""
    if is_envelope(doc):
        return copy.deepcopy(doc['data'] if 'data' in doc else doc)
    return doc


def read_dataset(path):
    """返回 (原文件内容, 载荷)。"""
    doc = json.loads(Path(path).read_text())
    return doc, payload(doc)


def read_payload(path):
    return read_dataset(path)[1]


def now_iso():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')


def _stable(doc):
    """比较内容时忽略生成时间与来源取数时间（与 dataset-envelope.mjs 的 sameDatasetContent 一致）。"""
    view = {k: v for k, v in doc.items() if k != 'generatedAt'}
    if isinstance(view.get('source'), list):
        view['source'] = [{**s, 'fetchedAt': None} if isinstance(s, dict) else s for s in view['source']]
    return json.dumps(view, ensure_ascii=False, sort_keys=True)


def rewrap(previous, data, **overrides):
    """用原文件的外壳包回新载荷：保留频率、单位等，overrides 覆盖 asOf / status 等。
    内容（除生成时间、取数时间外）有变化时生成时间改为现在，没变化时沿用原值，避免无意义的提交。
    原文件没有外壳时原样返回 data（不编造外壳）。"""
    if not is_envelope(previous):
        return data
    meta = {k: previous.get(k) for k in META_KEYS if k != 'asOfByMarket' or k in previous}
    meta.update(overrides)
    if 'data' in previous:
        out = {**meta, 'data': data}
    else:
        out = {**meta, **{k: v for k, v in data.items() if k not in META_KEYS}}
    if 'generatedAt' not in overrides and _stable(out) != _stable(previous):
        out['generatedAt'] = now_iso()
    return out


def max_date(values):
    dates = [v[:10] for v in values if isinstance(v, str) and len(v) >= 10]
    return max(dates) if dates else None


MARKET_OF = {'cn': 'cn', 'hk': 'hk', 'us': 'us', 'adr': 'us', 'ndx': 'us'}


def market_dates(entries):
    """按市场的最新数据日 {cn, hk, us}，与 scripts/lib/dataset-envelope.mjs 的 marketIsoDates 同一口径。
    entries：[('cn:600519', '2026-12-23'), …]；某市场没有任何日期时为 None，没有该市场的条目时不列。"""
    dates = {}
    for key, date in entries:
        market = MARKET_OF.get(key.split(':')[0])
        if market:
            dates[market] = max_date([dates.get(market), date])
    return {m: dates[m] for m in ('cn', 'hk', 'us') if m in dates}


def write_json(path, value, compact=False, indent=2):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + '.tmp')
    if compact:
        text = json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(',', ':'))
    else:
        text = json.dumps(value, ensure_ascii=False, allow_nan=False, indent=indent)
    temporary.write_text(text + '\n')
    temporary.replace(path)


def write_enveloped(path, data, compact=False, indent=2):
    """写 data（旧格式载荷），再按 dataset-specs.mjs 的登记规则补外壳。
    除生成时间、取数时间外内容和原文件相同时恢复原文件（不产生无意义的提交）。需要本机有 node。"""
    path = Path(path)
    previous = path.read_text() if path.exists() else None
    write_json(path, payload(data) if is_envelope(data) else data, compact=compact, indent=indent)
    subprocess.run(['node', str(MIGRATE), str(path.resolve())], check=True, stdout=subprocess.DEVNULL)
    if previous is not None:
        try:
            old = json.loads(previous)
        except ValueError:
            return
        if is_envelope(old) and _stable(old) == _stable(json.loads(path.read_text())):
            path.write_text(previous)


def write_output(path, data, compact=False, indent=2):
    """输出在仓库 public/data 下时按登记规则加外壳（write_enveloped），否则（临时目录等）原样写旧格式。
    临时文件名可能与顶层文件同名（如 cn.json），不能按文件名套规则，由调用方（如 rebuild-company-valuations.mjs）替换后再加外壳。"""
    path = Path(path)
    if (Path(__file__).resolve().parents[1] / 'public' / 'data') in path.resolve().parents:
        write_enveloped(path, data, compact=compact, indent=indent)
    else:
        write_json(path, data, compact=compact, indent=indent)
