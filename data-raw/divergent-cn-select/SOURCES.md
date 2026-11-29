# L-076 原始数据来源

用途：`docs/research/divergent-cn-select-2026-11-30/`（L-076 发散再研究，C1 全市场董监高净买入广度）。`raw/` 只留本机，不入库（本目录 `.gitignore`）。

## 巨潮数据中心「高管持股变动明细」p_sysapi1030（买 B / 卖 S）

| 项 | 内容 |
|---|---|
| URL | `POST https://webapi.cninfo.com.cn/api/sysapi/p_sysapi1030?sdate=YYYY-MM-DD&edate=YYYY-MM-DD&varytype=B\|S`（与 L-054 `data-raw/insider-buyback-cn/fetch/dl_cninfo.py` 相同的接口与分段；本目录 `dl_cninfo.py` 是其原样副本） |
| 请求头 | `User-Agent: Mozilla/5.0`、站点 Referer / Origin、akshare 自带 `cninfo.js` 生成的 `Accept-EncKey`；无 cookie、无个人信息；≥ 1.2 秒 / 次 |
| 分段 | 2005Q1 至 2023-10-31，按季度，买卖各 76 段，共 152 个文件；按变动截止日 ENDDATE 过滤。**2023-11-01 以后（factorlab cn 锁箱期）没有下载** |
| 下载时间 | 2026-11-29 21:37 起（UTC，即北京时间 2026-11-30 05:37 起），152 个文件、147,075 行（与 L-054 记录的行数完全相同），逐文件「实际行数 = 接口自报总数」；见 `raw/cninfo_p_sysapi1030/_log.json`（每个文件的 URL、行数、接口自报总数、SHA-256、时间） |
| 校验值 | 逐文件 SHA-256 清单 `docs/research/divergent-cn-select-2026-11-30/cninfo-sha256.txt`（入库）；清单本身的 SHA-256 `00b364b7a0f8f799c532f5f1be54895941c554547dee3b64bf77c8c47b345189`（亦见 `signal-meta.json`）；派生 `signal-monthly.csv` SHA-256 `5669c8da308840bd4f220f88ae5d70daac6bc7a1bb79172de66e2664306054cb` |
| 已知问题 | **不含退市股**（L-054 记录 3,964 个代码中退市股为 0；2008 年后退市的 281 只缺失）→ 幸存者偏差等级 B；2006 年记录大多是股改对价、来自定期报告（筛选「竞价交易 / 二级市场买卖」后基本剔除，且 C1 自 2007-06 起算） |

## 派生（入库）

- `docs/research/divergent-cn-select-2026-11-30/signal-monthly.csv`：每个月末决策日一行；1 / 3 / 6 个月窗口（按公告日）的净买入公司数、净卖出公司数、净买入比，以及 L-054 E1 / E2 事件在 (上月末决策日, 本月末决策日] 内的个数。由 `build_signal.py` 生成，不读任何收益。SHA-256 见 `signal-meta.json`。
