#!/usr/bin/env python3
"""把投资数据网「价值分析」页导出的 PB / PE-TTM Excel 转成指数全景「导入 CSV」格式（仅本地自用）。

用法：
    .venv/bin/python touzid_pb_csv.py                     # 默认读 ~/Downloads/*-pb-*.xlsx 与 *-pettm-*.xlsx
    .venv/bin/python touzid_pb_csv.py a.xlsx b.xlsx -o out.csv

- PB 图导出取 PB 列，PE-TTM 图导出取 PE 列（导入时整列替换该指数的对应字段，其余字段不动）；PS/股息率导出会被拒绝。
- PE 只补缺：数据包里已有 PE 的指数（中证/官方等来源）不收 PE 导出，除非加 --replace-pe。
- PE ≤ 0（成分股合计亏损期）与 PE > 500（盈利接近 0，市盈率失真，图上会压扁其余走势）、PB ≤ 0 一律跳过，不参与分位。
- 导出文件的「代码」列（如 sz399673、cs930050、csH30184、HKHSHCI）去掉前两位、US.DJI 去掉「US.」后对上指数全景代码（US.INX 即标普500 → SPX）。
- 同一指数同一字段有多个导出文件时只用最新（修改时间最晚）的那个。
- 输出列：code,name,date + 实际出现的 pe/pb。数据只给自己导入页面用，不进仓库、不公开发布。
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import glob
import json
import os
import re
import statistics
import sys
import zipfile
import xml.etree.ElementTree as ET

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
DEFAULT_GLOBS = [os.path.expanduser("~/Downloads/*-pb-*.xlsx"), os.path.expanduser("~/Downloads/*-pettm-*.xlsx")]
FIELD_ORDER = ["pe", "pb"]
PE_MAX = 500.0  # 盈利不到市值 0.2%：与亏损期一样不反映估值高低
US_ALIASES = {"INX": "SPX"}  # 投资数据网标普500代码 US.INX → 指数全景 SPX.US
DEFAULT_OUT = os.path.expanduser("~/Downloads/指数全景-PB导入.csv")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


class ExportError(ValueError):
    """导出文件不能用（格式不对、不是 PB/PE、代码对不上）。"""


def _col_index(ref: str) -> int:
    letters = re.match(r"[A-Z]+", ref).group(0)
    n = 0
    for ch in letters:
        n = n * 26 + (ord(ch) - 64)
    return n - 1


def read_xlsx_rows(path: str) -> list[list[str]]:
    """读第一个工作表为字符串二维表（只用标准库）。"""
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        shared: list[str] = []
        if "xl/sharedStrings.xml" in names:
            for si in ET.fromstring(z.read("xl/sharedStrings.xml")).iter(NS + "si"):
                shared.append("".join(t.text or "" for t in si.iter(NS + "t")))
        sheets = sorted(n for n in names if re.fullmatch(r"xl/worksheets/sheet\d+\.xml", n))
        if not sheets:
            raise ExportError("不是有效的 Excel 文件（找不到工作表）")
        rows: list[list[str]] = []
        for r in ET.fromstring(z.read(sheets[0])).iter(NS + "row"):
            cells: dict[int, str] = {}
            for c in r.findall(NS + "c"):
                v, inline = c.find(NS + "v"), c.find(NS + "is")
                if v is not None:
                    text = v.text or ""
                    if c.get("t") == "s":
                        text = shared[int(text)]
                elif inline is not None:
                    text = "".join(t.text or "" for t in inline.iter(NS + "t"))
                else:
                    text = ""
                cells[_col_index(c.get("r"))] = text.strip()
            if cells:
                rows.append([cells.get(i, "") for i in range(max(cells) + 1)])
        return rows


def index_lookup() -> dict[str, tuple[str, str]]:
    """6 位（或 H 开头）代码 → (指数全景代码, 名称)。"""
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import fetch_data  # noqa: E402  只读 INDICES 常量，不联网

    out: dict[str, tuple[str, str]] = {}
    for m in fetch_data.INDICES:
        out[m["code"].split(".")[0].upper()] = (m["code"], m["name"])
    return out


def existing_pe_codes() -> set[str]:
    """数据包里已有 PE 观测的指数代码（读 data/manifest.json；读不到时返回空集）。"""
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "manifest.json")
    try:
        with open(path, encoding="utf-8") as f:
            indices = json.load(f).get("indices") or {}
    except (OSError, ValueError):
        return set()
    return {c for c, node in indices.items() if ((node.get("availability") or {}).get("pe") or {}).get("count")}


def symbol_key(symbol: str) -> str:
    """导出「代码」→ 指数全景代码前缀：US.DJI → DJI；sz399673/csH30184/HKHSHCI → 去掉前两位。"""
    if symbol.upper().startswith("US."):
        key = symbol[3:].upper()
        return US_ALIASES.get(key, key)
    return symbol[2:].upper()


def parse_export(path: str, lookup: dict[str, tuple[str, str]]) -> dict:
    rows = read_xlsx_rows(path)
    if not rows:
        raise ExportError("文件为空")
    header = rows[0]
    if "日期" not in header or "代码" not in header:
        raise ExportError("表头没有「日期」「代码」列，不像投资数据网价值分析导出")
    pb_cols = [i for i, h in enumerate(header) if h == "PB" or h.startswith("PB-")]
    pe_cols = [i for i, h in enumerate(header) if h == "PE-TTM" or h.startswith("PE-TTM-")]
    if pb_cols:
        field, i_val = "pb", pb_cols[0]
    elif pe_cols:
        field, i_val = "pe", pe_cols[0]
    else:
        other = [h for h in header if h.startswith(("PE", "PS", "股息"))]
        hint = "（这是 " + "/".join(other) + " 导出，请在「市净率(PB)」或「滚动市盈率(PE-TTM)」图上点导出EXCEL）" if other else ""
        raise ExportError("没有 PB 或 PE-TTM 列" + hint)
    i_date, i_code = header.index("日期"), header.index("代码")
    symbols = {r[i_code] for r in rows[1:] if i_code < len(r) and r[i_code]}
    if len(symbols) != 1:
        raise ExportError("「代码」列应只有一只指数，实际 %d 个：%s" % (len(symbols), ", ".join(sorted(symbols)[:5])))
    symbol = symbols.pop()
    key = symbol_key(symbol)
    if key not in lookup:
        raise ExportError("代码 %s 不在指数全景的指数清单里" % symbol)
    code, name = lookup[key]
    obs: dict[str, float] = {}
    skipped = nonpos = toohigh = 0
    for r in rows[1:]:
        d = r[i_date] if i_date < len(r) else ""
        raw = r[i_val] if i_val < len(r) else ""
        try:
            v = float(raw)
        except ValueError:
            skipped += 1
            continue
        if not DATE_RE.match(d) or v != v or v in (float("inf"), float("-inf")):
            skipped += 1
            continue
        if not v > 0:
            skipped += 1
            nonpos += 1
            continue
        if field == "pe" and v > PE_MAX:
            skipped += 1
            toohigh += 1
            continue
        obs[d] = v
    if not obs:
        raise ExportError("没有有效的 %s 数值" % field.upper())
    dates = sorted(obs)
    gaps = [(dt.date.fromisoformat(b) - dt.date.fromisoformat(a)).days for a, b in zip(dates, dates[1:])]
    return {
        "path": path, "symbol": symbol, "code": code, "name": name, "field": field, "obs": obs,
        "skipped": skipped, "nonpos": nonpos, "toohigh": toohigh,
        "first": dates[0], "last": dates[-1], "median_gap": statistics.median(gaps) if gaps else 0,
        "mtime": os.path.getmtime(path),
    }


def build(paths: list[str], lookup: dict[str, tuple[str, str]], keep_pe: set[str] | None = None):
    """返回 (按代码+字段选定的导出列表, 被跳过的较旧文件, 错误列表)。

    keep_pe：已有 PE 的指数代码；这些指数的 PE 导出记为错误、不输出（只补缺，不替换原来源 PE）。"""
    parsed, errors = [], []
    for p in paths:
        try:
            parsed.append(parse_export(p, lookup))
        except (ExportError, zipfile.BadZipFile, ET.ParseError, KeyError, IndexError) as e:
            errors.append((p, str(e) or e.__class__.__name__))
    chosen: dict[str, dict] = {}
    older: list[dict] = []
    for e in sorted(parsed, key=lambda e: e["mtime"]):
        if e["field"] == "pe" and keep_pe and e["code"] in keep_pe:
            errors.append((e["path"], "%s 数据包已有 PE，只补缺不替换（确需替换加 --replace-pe）" % e["name"]))
            continue
        k = (e["code"], e["field"])
        if k in chosen:
            older.append(chosen[k])
        chosen[k] = e
    return [chosen[k] for k in sorted(chosen, key=lambda k: (k[0], FIELD_ORDER.index(k[1])))], older, errors


def write_csv(exports: list[dict], out: str) -> int:
    """同一指数的 PE、PB 按日期并到一行；某字段当天没有值留空（导入页面空单元格不当 0）。返回行数。"""
    fields = [f for f in FIELD_ORDER if any(e["field"] == f for e in exports)]
    by_code: dict[str, dict] = {}
    for e in exports:
        g = by_code.setdefault(e["code"], {"name": e["name"], "rows": {}})
        for d, v in e["obs"].items():
            g["rows"].setdefault(d, {})[e["field"]] = v
    n = 0
    tmp = out + ".tmp"
    with open(tmp, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["code", "name", "date"] + fields)
        for code in sorted(by_code):
            g = by_code[code]
            for d in sorted(g["rows"]):
                vals = g["rows"][d]
                w.writerow([code, g["name"], d] + [repr(vals[f]) if f in vals else "" for f in fields])
                n += 1
    os.replace(tmp, out)
    return n


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("files", nargs="*", help="导出的 xlsx；省略时读 " + "、".join(DEFAULT_GLOBS))
    ap.add_argument("-o", "--out", default=DEFAULT_OUT)
    ap.add_argument("--replace-pe", action="store_true", help="允许替换数据包里已有的 PE（默认只补缺）")
    a = ap.parse_args(argv)
    paths = a.files or sorted(p for g in DEFAULT_GLOBS for p in glob.glob(g))
    if not paths:
        print("没找到导出文件（%s）" % "、".join(DEFAULT_GLOBS), file=sys.stderr)
        return 2
    exports, older, errors = build(paths, index_lookup(), None if a.replace_pe else existing_pe_codes())
    for p, msg in errors:
        print("跳过 %s：%s" % (os.path.basename(p), msg), file=sys.stderr)
    for e in older:
        print("跳过 %s：%s %s 有更新的导出文件" % (os.path.basename(e["path"]), e["name"], e["field"].upper()), file=sys.stderr)
    if not exports:
        print("没有可用的 PB/PE 导出", file=sys.stderr)
        return 1
    today = dt.date.today()
    for e in exports:
        years = (today - dt.date.fromisoformat(e["first"])).days / 365.25
        notes = []
        if e["median_gap"] > 3:
            notes.append("非按日（中位间隔 %g 天），建议选「日」重新导出" % e["median_gap"])
        if years < 10:
            notes.append("不足 10 年（%.1f 年）" % years)
        if e["nonpos"]:
            notes.append("跳过 %d 行 ≤0（亏损期）" % e["nonpos"])
        if e["toohigh"]:
            notes.append("跳过 %d 行 PE>%g（盈利接近 0）" % (e["toohigh"], PE_MAX))
        if e["skipped"] - e["nonpos"] - e["toohigh"]:
            notes.append("跳过 %d 行空值" % (e["skipped"] - e["nonpos"] - e["toohigh"]))
        print("%-11s %-8s %s %5d 行  %s ~ %s  最新 %s  %s" % (
            e["code"], e["name"], e["field"].upper(), len(e["obs"]), e["first"], e["last"], e["obs"][e["last"]], "；".join(notes)))
    n = write_csv(exports, a.out)
    print("已写出 %s：%d 只指数，%d 个字段导出，%d 行" % (a.out, len({e["code"] for e in exports}), len(exports), n))
    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main())
