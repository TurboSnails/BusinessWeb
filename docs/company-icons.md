# 公司图标

组件 `src/components/CompanyIcon.tsx` 按 `src/data/companyIcons.json` 的清单显示 `public/company-icons/<市场>-<代码>.webp`；清单里没有的公司显示代码块。图标商标归各公司所有，本站仅作识别用途，不表示合作或背书。

## 来源规则

1. **公司官网自己提供的站点图标**：apple-touch-icon、manifest 图标、边长 48px 以上的 favicon（ico 取最大一张）。同一官网先用 96px 以上或 svg，没有才用 48–95px。官网地址取自维基数据。
2. **维基共享资源里标明公有领域或 CC0 的方形或接近方形标志**：官网没有合格图标、打不开或拒绝访问时使用。自动查找只收长宽比 1.6 以内的；人工指定的可到 2，用于图形与名称上下叠放的标志。横排长字标不收。
3. 不用第三方图库（companiesmarketcap、FMP、Parqet、Logo.dev、Google favicon 等）。
4. 官网返回 403、429、验证码等拒绝自动访问的，放弃官网图标，不换身份、不绕过，只可改用第 2 类来源。已正常给出图标之后才被拒的，立刻停止请求，只用已拿到的。
5. 宁缺毋错：上市记录已结束、公司已解散、名称对不上、一个代码对应不同品牌网址的不收。

规格：128×128 webp，不超过 8KB。透明底或白底的图放在白底上，图形占 76%；本身有底色的铺满。白字透明底、纯色空白、横排长文字、不够 48px 的弃用。下载的文件只在断网的浏览器画布里解码重画，不直接收录原文件。

## 更新

```sh
node scripts/company-icons.mjs sites     # 官网地址（维基数据）；--force 重新查询
node scripts/company-icons.mjs fetch     # 抓图标，每批 55 秒，重复运行到剩余 0
node scripts/company-icons.mjs render    # 检查并重画
node scripts/company-icons.mjs commons   # 给还没有图标的公司查第 2 类来源，每秒一张；之后再跑一次 render
node scripts/company-icons.mjs sheet     # 拼成带公司名的截图，并列出不同官网的近似重复图
node scripts/company-icons.mjs publish   # 写入图标、清单与来源记录，打印覆盖率与缺失原因
```

- 只跑指定公司：加 `--codes us-MSFT,hk-00700`；重抓、重画再加 `--force`。
- 中间文件在 `.local/company-icons/`（不提交），断点续跑靠它；删掉即从头来。
- 画图用本机 Chrome 和 `playwright-core`，位置可用环境变量 `PLAYWRIGHT_PACKAGE` 指定。
- 48–95px 的小图用 `sheet --small` 单独出图；截图里的大小等于网页 42px 在两倍屏上的实际像素，发糊、认不出的不收。
- **发布前必须逐张看截图**，错配、看不清、难看的写进 `rejected` 再运行 `publish`。

## 来源记录

`data-raw/company-icons-sources.json`：`icons` 是每个图标的官网、维基数据条目、图标地址与原文件校验值，由脚本写。其余由人工填写：

| 字段 | 用途 |
| --- | --- |
| `overrides` | 指定维基数据条目，用 `site` 在该条目登记的多个网址里选一个，用 `page` 指定同一注册域名下的子站（主站只有小图时用） |
| `commons` | 指定共享资源里的标志文件，许可仍由脚本核对 |
| `extra` | 公司库之外、沿用另一代码图标的代码，如腾讯 ADR |
| `picks` | 指定用官网的哪一个图标文件 |
| `rejected` | 人工剔除的图标与原因，重跑不会再收 |
