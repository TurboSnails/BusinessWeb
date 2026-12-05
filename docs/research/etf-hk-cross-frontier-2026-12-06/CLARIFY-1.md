# CLARIFY-1（计算后记录，判定不变）

1. **X9 朋友规则移植错误，入库前修正**：主实现第一次运行时，`ratio_timing` 存的是 `numpy.bool_`，而 `timing_gold` 照 JS 原版写 `last_bull is not False` 判牛市。`numpy.bool_(False)` 不是 Python 的 `False` 对象，于是熊市也被当成牛市，X9a / X9b 的平均持仓虚高（约 0.53）。和 L-056 冻结输入上的 JS 原版（`scripts/research/etf-strategy-oos/strategies.mjs`，W 段 H00300 年化 27.248%、平均持仓 0.3774）对照才发现。改为存 Python `bool` 后与 JS 原版逐位一致（差 < 1e-15），并在 `run.py` 加了 `port_check()` 断言，每次运行都核对。这一错误只影响探索格 X9a–X9c；C1、门槛和其余探索格不受影响（第一次运行的 C1 数字与最终版逐位相同）。
2. **页面里「平均仓位」只对有权重的格子有意义**：`summarize()` 只对传入权重的序列算平均仓位，其余（B、H、静态组合）记为 100%，导出时按 SPEC 补全（静态组合 = 100%，K = ā）。
3. SPEC 第 2 节写「现金缺值 2026-10 沿用」：实际第 t 月用 t−1 月利率，2026-10 用 2026-09，有值，不需要沿用；只有 2006-01 一个月沿用了 2005-12。
4. `trend-offense-cn-2026-11-30/inputs-manifest.json` 没有整文件 sha256，`fetch_inputs.py` 对 000300 / 000922 只记了行级 sha256（`sha256_rows`）。
5. X9a 的 PSR / DSR 用月收益（N = 250），夏普按 0 无风险，和规则空仓 0 收益同一口径（SPEC 第 7 节已写）。
