# L-087 CLARIFY-1：接口原始响应留档（2026-12-01，只作证据，不改 SPEC、不改任何读数）

依据 `docs/research/THIRD-PARTY-SOURCE-RISK-2026-12-01.md` 第三节建议 1：L-087 的数据源（东财全市场快照、跌停股池）已写进冻结的 SPEC，不能换源，能做的是把当天实际收到的数据留下来，接口事后改口径或读数被质疑时有据可查。

1. **留什么**：`scripts/limitdown-forward-record.mjs` 本次写入了新读数或新的 H00300 收盘时，把当天计算实际用到的接口响应原样（解析后的 JSON，不删字段、不改值）压缩保存：交易日历（东财 1.000300 日线）；当天读数用到时的全市场收盘快照全部分页与跌停股池（旁证）；本次取到时的中证 H00300 收盘。没有新写入的运行（休市日、当天已记、`--probe` 探测）不留档；只多记了漏记日也不留（没有数据）。
2. **放哪**：`data-raw/limitdown-forward/raw/YYYY-MM-DD.json.gz`（日期 = 最近已收盘交易日），gzip 压缩的 JSON：`{ ledger, date, fetchedAt, responses: [{ url, fetchedAt, body }] }`。由工作流 `limitdown-forward.yml` 与 `public/data/limitdown-forward/l087.json` 一起提交。同一天已有留档时不覆盖（先到先得），只有当天读数是本次第一次写入时才覆盖（此前同一天只留过指数收盘）。体积约每个交易日 200 KB（全市场约 5,900 行 × 8 字段，60 页）。
3. **只作证据，不是输入**：留档写在读数计算和记录写入之后，任何读数、触发、仓位、净值都不读它；补录、重算都不从留档取数（SPEC 规定漏记不补录，不变）。留档写失败只在 Actions 日志里发 warning，前推记录照常写入，退出码含义不变（0 / 1 / 2 与脚本头注释相同）。
4. **不改的**：SPEC 的规则、数据源、跌停占比口径、门槛（5%、20 个交易日、50%）、成本与判定条件全部不变；已写入的读数、漏记日、指数收盘照旧只追加、由 `frozenViolations` 保护；`l087.json` 的计算值不受影响。同日 `l087.json` 加了统一外壳（顶层 `schemaVersion`、`source`、`asOf` 等字段，见 `scripts/lib/dataset-specs/forward.mjs`），冻结内容逐字不变。
