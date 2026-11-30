"""L-109 附录 2（探索，已见）：MIX50 与股债息差通道融合。底仓由息差决定，其余跟影子择时。"""
import contextlib, io, json
import numpy as np
with contextlib.redirect_stdout(io.StringIO()):
    import erp_channel as E

zc = E.zc.to_numpy()
e, m, up = E.ec.to_numpy(), E.mc.to_numpy(), (E.mid + E.K * E.sd).reindex(E.CAL, method="ffill").to_numpy()

def cheap_hold():
    out = np.full(E.N, 0.5); on = False
    for i in range(E.N):
        if np.isnan(m[i]): continue
        if e[i] >= up[i]: on = True
        elif e[i] < m[i]: on = False
        out[i] = 1.0 if on else 0.5
    return out

bases = {
    "MIX50（对照）": np.full(E.N, 0.5),
    "F1 只认便宜：z≥+1 底仓 100%，否则 50%": np.where(zc >= 1, 1.0, 0.5),
    "F2 窄幅倾斜：z≥+1 70% / 中间 50% / z≤−1 30%": np.where(zc >= 1, 0.7, np.where(zc > -1, 0.5, 0.3)),
    "F3 碰上轨后底仓 100% 直到跌回中轨，否则 50%": cheap_hold(),
    "P2 ±1σ 三档（上一轮）": np.where(zc >= 1, 1.0, np.where(zc > -1, 0.5, 0.0)),
}
runs = {k: E.run(np.nan_to_num(v, nan=0.5)) for k, v in bases.items()}
runs = {"一直持有": E.RUNS["HOLD"], **runs}
res = {k: {w: E.ev(r, *E.WINDOWS[w]) for w in E.WINDOWS} for k, r in runs.items()}
cr = {k: {c: E.ev(r, *E.CRASHES[c])["total"] for c in E.CRASHES} for k, r in runs.items()}
(E.HERE / "fuse-results.json").write_text(json.dumps({"status": "探索（已见）", "windows": res, "crashes": cr}, ensure_ascii=False, indent=2) + "\n")
for k in res:
    print(k); print("   ", " | ".join(f"{w} {res[k][w]['annual']*100:.2f}/{res[k][w]['mdd']*100:.1f} 仓{res[k][w]['avgPosition']*100:.0f}" for w in E.WINDOWS))
    print("    危机", " | ".join(f"{c} {cr[k][c]*100:.1f}" for c in E.CRASHES))
