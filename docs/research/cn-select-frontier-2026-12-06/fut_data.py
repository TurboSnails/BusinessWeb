"""L-137 商品期货数据层（主实现 run.py / feasibility.py 使用；replicate.py 另写不 import）。口径见 SPEC 2.2。"""
import gzip
import json
import math
import pathlib
import re

HERE = pathlib.Path(__file__).resolve().parent
OI_FRAC = 0.05
MIN_N = 9
MIN_OI = 1000


def load():
    snap = json.loads(gzip.decompress((HERE / "inputs-futures.json.gz").read_bytes()))
    dates = snap["dates"]
    by_date = {}
    for mk, dd in snap["markets"].items():
        for d, rows in dd.items():
            by_date.setdefault(d, []).extend(rows)
    months = {}
    for d in dates:
        months.setdefault(d[:7], []).append(d)
    pairs = [(m, ds[0], ds[1]) for m, ds in sorted(months.items()) if len(ds) == 2]  # (月, S, E)
    return by_date, pairs


def contract_ym(symbol, variety, sig_date):
    """合约代码 → 交割年月序号（年*12 + 月 − 1）。郑商所三位年月按不早于信号年的最近十年还原。"""
    m = re.fullmatch(r"([A-Z]+)(\d{3,4})", symbol)
    if not m or m.group(1) != variety:
        return None
    digits = m.group(2)
    sy = int(sig_date[:4])
    if len(digits) == 4:
        y = 2000 + int(digits[:2])
    else:
        y = (sy // 10) * 10 + int(digits[0])
        if y < sy - 1:
            y += 10
    mo = int(digits[-2:])
    if not 1 <= mo <= 12:
        return None
    return y * 12 + mo - 1


def ym_of(date):
    return int(date[:4]) * 12 + int(date[5:7]) - 1


def snapshot(rows, sig_date):
    """单日行情 → {variety: [(ym, symbol, close, settle, vol, oi), ...]}（只留可解析合约）。"""
    out = {}
    for s, v, c, st, vol, oi in rows:
        ym = contract_ym(s, v, sig_date)
        if ym is None:
            continue
        out.setdefault(v, []).append((ym, s, c, st, vol, oi))
    # 同一品种同一交割月出现多行（重复行）时只留持仓量最大的一行
    for v, rows in out.items():
        best = {}
        for r in rows:
            if r[0] not in best or (r[5] or 0) > (best[r[0]][5] or 0):
                best[r[0]] = r
        out[v] = sorted(best.values())
    return out


def px(rec):
    """收盘价（缺或 ≤ 0 用结算价）。"""
    if rec is None:
        return None
    c, st = rec[2], rec[3]
    if c is not None and c > 0:
        return c
    if st is not None and st > 0:
        return st
    return None


def month_signals(by_date, S, E):
    """信号日 S 的品种资格与 carry；E 用于确认持有合约在成交日有价。"""
    m = ym_of(S)
    snapS = snapshot(by_date.get(S, []), S)
    snapE = {r[1]: r for rows in snapshot(by_date.get(E, []), E).values() for r in rows}
    out = {}
    for v, rows in snapS.items():
        cand = [r for r in rows if r[0] >= m + 2 and (r[5] or 0) > 0 and (r[3] or 0) > 0]
        if len(cand) < 2:
            continue
        H = max(cand, key=lambda r: (r[5], -r[0]))
        if H[5] < MIN_OI or not (H[4] or 0) > 0:
            continue  # 流动性：持有合约持仓量 ≥ 1,000 手且信号日有成交
        liq = sorted((r for r in cand if r[5] >= OI_FRAC * H[5]), key=lambda r: r[0])
        if len(liq) < 2:
            continue
        n1, n2 = liq[0], liq[1]
        carry = (math.log(n1[3]) - math.log(n2[3])) * 12 / (n2[0] - n1[0])
        pe = px(snapE.get(H[1]))
        if pe is None:
            continue
        out[v] = {"H": H[1], "N1": n1[1], "N2": n2[1], "carry": carry, "pE": pe}
    return out


def build():
    """返回 [(月, S, E, signals)]，signals 为 month_signals 的结果，并给每个品种补持有收益与 N1 / N2 收益。"""
    by_date, pairs = load()
    res = []
    for k, (m, S, E) in enumerate(pairs):
        sig = month_signals(by_date, S, E)
        res.append([m, S, E, sig])
    # 持有收益：H、N1、N2 从 E_m 到 E_{m+1}
    missing = 0
    for k in range(len(res) - 1):
        E1 = res[k + 1][2]
        nxt = {r[1]: r for rows in snapshot(by_date.get(E1, []), E1).values() for r in rows}
        Ek = res[k][2]
        cur = {r[1]: r for rows in snapshot(by_date.get(Ek, []), Ek).values() for r in rows}
        for v, s in res[k][3].items():
            for key in ("H", "N1", "N2"):
                p0, p1 = px(cur.get(s[key])), px(nxt.get(s[key]))
                if p0 is None or p1 is None:
                    s["r" + key] = 0.0
                    if key == "H":
                        missing += 1
                else:
                    s["r" + key] = p1 / p0 - 1
    for v, s in res[-1][3].items():
        s["rH"] = s["rN1"] = s["rN2"] = None
    return res, missing
