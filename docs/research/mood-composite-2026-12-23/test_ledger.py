"""合成数据自检：python test_ledger.py（不读真实行情）。"""
import numpy as np
import ledger as L

a = L.account(np.array([1, 1, 0, .5]), np.array([.01, -.02, .03, .04]), .001)
assert np.allclose(a, [.009, -.02, -.001, .0195]), a
assert abs(L.path_stats(np.array([.1, -.5, .2]))["mdd"] + .5) < 1e-12
rng = np.random.default_rng(1)
z = rng.normal(size=4000)
assert abs(L.hac_t(z, 0) - z.mean() / z.std() * np.sqrt(4000)) < 1e-9
# 没有择时能力时 p 应接近均匀；有能力时应能检出
ps, sh = [], []
for _ in range(120):
    r = rng.normal(0, .015, 1500)
    w = np.repeat(rng.random(300) > .5, 5).astype(float)
    ps.append(L.block_p((w - .5) * r, 199)); sh.append(L.shift_p(w, r))
print("无效时 p<0.05 占比", np.mean(np.array(ps) < .05), "平移", np.mean(np.array(sh) < .05), "中位", np.median(ps), np.median(sh))
assert np.mean(np.array(ps) < .05) < .12 and .35 < np.median(ps) < .65
w = np.repeat(rng.random(300) > .5, 5).astype(float); r = rng.normal(0, .015, 1500) + (w - .5) * .004
print("有效时", L.hac_t((w - .5) * r), L.block_p((w - .5) * r, 999), L.shift_p(w, r))
print("ok")
