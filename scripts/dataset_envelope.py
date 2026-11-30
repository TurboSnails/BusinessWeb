"""public/data 数据文件统一外壳的 Python 读写工具（规范见 src/utils/datasetEnvelope.ts 文件头）。

与 scripts/lib/dataset-envelope.mjs 同一识别规则：顶层同时有 source / generatedAt / frequency /
expectedLagDays / status 才算带外壳；有 data 键时载荷是 data，否则是整个对象（外壳字段并列在顶层）。
旧文件（没有外壳）原样读写，Python 脚本不自行编造外壳——频率、单位等由 scripts/lib/dataset-specs.mjs 统一维护。

用法（脚本位于 scripts/ 下时可直接 import）：
    from dataset_envelope import read_dataset, rewrap, write_json
    doc, rows = read_dataset(path)          # doc 是原文件内容，rows 是载荷
    ...修改 rows...
    write_json(path, rewrap(doc, rows, asOf='2026-11-27'))
"""
import copy
import datetime as dt
import json
from pathlib import Path

MARKER_KEYS = ('source', 'generatedAt', 'frequency', 'expectedLagDays', 'status')
META_KEYS = ('schemaVersion', 'source', 'asOf', 'generatedAt', 'frequency', 'expectedLagDays', 'calendar', 'units', 'currency', 'status')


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
    meta = {k: previous.get(k) for k in META_KEYS}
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
