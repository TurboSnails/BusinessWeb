# 全站蒲公英独立设计评审

## Blocker

1. **补齐 GitHub Pages 直达入口。** `prepare-pages.mjs` 只从页面注册表和补充清单建入口，预渲染只遍历 sitemap。当前清单缺全部 80 篇 ETF 笔记、26 个平台子路由，公司索引另有 330 条未进 sitemap，直达或刷新会收到 404。让 Pages 从索引补建内部 SPA 路径，剥离查询和锚点，保留 sitemap 的 SEO 筛选。验收覆盖带 `/BusinessWeb/` 的直达、刷新和 HTTP 200。见 `scripts/prepare-pages.mjs:7–24`、`scripts/generate-sitemap.mjs:11–33`、`scripts/prerender-routes.mjs:119–139`。
2. **公开产物必须按来源放行正文。** `FirstBook` 的文件清单含审稿、修订等过程文档，Sitemap 只放行 done/draft。页面注册表还含知识库、站长同步所在的计划页和本机网格记录页。避免通配扫描、HTML 注释及运行时页面。仅从显式公开记录提取白名单字段，统一校验正常和降级产物的条目、分片与边。计划、网格等工具只收公共入口元数据，排除 `#owner-sync` 和用户记录。见 `src/pages/FirstBook.tsx:150–172`、`scripts/generate-sitemap.mjs:15–18`、`src/data/siteMap.ts:35–42,284–310`、`src/pages/MyPlan.tsx:39,453`、`src/pages/BlogIndex.tsx:26,72`。

## Should-fix

3. **按页面实际契约生成深链。** 宏观大师读 `?view=top`，公司库部分视图用 `m`、`n`、`v`。书的 `#chapter-section-N` 已存在，编号只计算原始 `##`，从 0 开始。让 `###` 块继承上级锚点，章首及 ETF 笔记落到文章入口。用浏览器验证异步滚动。策略和平台页签抽出纯数据，研究组件映射留在 UI。见 `src/pages/MacroMasters.tsx:39–49`、`src/pages/ResearchNotes.tsx:103–110`、`src/pages/FirstBook.tsx:283–290`、`src/components/MarkdownView.tsx:106–114`、`src/components/ScrollToHash.tsx:24–47`、`src/pages/StrategyLab.tsx:160,427`、`src/pages/VerifiedStrategies.tsx:30–55`。
4. **补齐正文口径。** 四个市场 JSON 共 1,317 行，遗漏手工及纳指研究。沿用 `resolveMarket().merge()`。固态快照只有公司元数据和行情财务，正文来自 `solidCompanyReport`，可选结论及已有小节。补收静态博主文章与已发布静态博客，云端文章沿用排除规则。见 `scripts/build-company-index.mjs:22–35`、`src/data/companyCore.ts:553–572`、`src/pages/SolidStateCompany.tsx:12–16,39`、`src/data/solidState/companyResearch.ts:11,87`、`src/pages/BloggerViews.tsx:19`、`scripts/generate-blog-catalog.mjs:6–11`。
5. **先测冷加载，再定分片。** 实测源字节为书 0.60 MB、ETF 1.33 MB、大师 0.14 MB、主题公司选定字段 JSON 0.63 MB。合并口径下公司四个文本字段单独约 2.09 MB，已超过单片预算。651 条主题公司元数据样本约 45 KB gzip。本机近似子串扫描 p95 约 2 ms，未计下载、解析和移动端渲染。公司按市场拆片并限制并发，归一化一次。若首个全文查询须覆盖所有种类，验收应测全部冷请求、解析耗时与低端机响应。见 `scripts/generate-sitemap.mjs:15–29`、`src/data/companyCore.ts:553–572`、`src/utils/dataJson.ts:111–133`。
6. **让构建和降级可验证。** Vercel 执行 `npm run build`，Pages 单独走 `build:pages`，开发走 `predev`。裁剪只处理 `dist/research`，Pages 准备脚本只写 HTML。CI 先测试后构建，测试应在临时目录生成产物。正式构建校验覆盖率和预算并报错，运行时缺文件仍搜旧页面及公司。清掉过期分片，按内容哈希发布分片并最后写清单，用内容日期或空值保持确定性。若新增仅由生成脚本读取的 `docs/` 输入，更新 Vercel 忽略规则。见 `vercel.json:4–6`、`package.json:7,20,23–31`、`.github/workflows/pages.yml:34,52,71`、`scripts/prune-dist-archive.mjs:18–27`、`scripts/prepare-pages.mjs:17–24`、`scripts/vercel-ignore-build.sh:21–35`。
7. **收窄边来源并统一公司节点引用。** §3.5 的目录扫描会把同目录页面、条件导航和旧重定向误归属给页面，也会漏掉动态链接。例见 `src/App.tsx:92,197` 与 `src/pages/StrategyLab.tsx:327–337,443`、`src/pages/IndustryLandscape.tsx:223`。首版保留明确父子关系、已解析 Markdown 链接及可核验的结构化引用。公司库节点在前端合成，用稳定 ID 接合边端点，按市场加代码匹配，图例区分层级与引用。见 `src/data/siteMap.ts:77–85,367`、`src/data/futureTrendsResearch.ts:28–37`。

## Nice-to-have

8. **保持知识库场景默认行为。** 场景会按节点重建标签、重启模拟，暂停后仍有渲染循环。复用时保证分类回调和输入引用稳定，分页逻辑留在各自页面，窄屏先显示可搜索列表并按需开启 3D。保留知识库默认文案，回归未解锁、聚焦分页、退化及减少动效。见 `src/features/knowledge/GardenScene.tsx:43–58`、`src/features/knowledge/KnowledgeGarden.tsx:29–54`、`src/features/knowledge/gardenEngine.ts:181–196,245–264`。
