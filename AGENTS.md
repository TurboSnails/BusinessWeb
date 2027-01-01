# BusinessWeb 协作约定

## 项目技能

用户输入 `ha` 时读[总入口](.agents/skills/ha/SKILL.md)，指定 `ha-*` 时按[命令手册](docs/skills/README.md)读取对应入口和原技能。原命令仍可用，商机和策略研究继续遵守下文的专用流程。

按任务查找 [技能目录](.agents/skills/README.md)。使用 `design-principles`、`project-goals` 和 `empirical-research` 时，阅读本仓库代码，以 `docs/elemental/` 为决策文档和校验器的根目录，避免把已有的策略研究与登记簿当作决策笔记。见[使用说明](docs/ai-skills.md#项目决策三件套)。

## 商机研究

- **挖商机、判断一个生意想法、更新自由之路「找生意」，或换电脑后接着做**：动手前先读 `.agents/skills/opportunity-mining/SKILL.md`。研究记录在私有仓库 BizLode，新机会先进 BizLode，再上网站。
- **改 `src/data/opportunities.json` 之前**，先读 `.agents/skills/opportunity-mining/references/publish.md`：哪些能公开，哪些不能。本仓库是公开的，推上去就收不回来。
- **提交之前**跑 `node .agents/skills/opportunity-mining/scripts/opportunity.mjs check`，**推送之前**跑同一条加 `--push`，返回 0 才继续。提交说明同样不写人和地点。

## 发布

- **只推 `main`。** 推送后两站自动更新：
  - GitHub Pages：`.github/workflows/pages.yml` 从 `main` 测试并发布。
  - Vercel（主站，含 `/api`）：生产分支是 `deploy`。`main` 上的提交通过 Pages 工作流的 test、check、build 后，`.github/workflows/deploy-branch.yml` 才把 `deploy` 快进到最近一个通过的提交：含代码改动时检查通过即推；只改数据（`public/data/**`、`data-raw/**` 等）时由每 30 分钟的排程补推，间隔至少 60 分钟。`main` 本身不触发 Vercel 部署（`vercel.json` 的 `git.deploymentEnabled`）。
- **`deploy` 只由这个工作流写入。** 检查没过就不会上线，先修检查。人工应急：`gh workflow run deploy-branch.yml -f force=true`，会跳过检查直接推 `main` 头。
- **核对发布**：`git ls-remote origin main deploy`，两个 SHA 相同即已同步；不同时看「Sync deploy branch for Vercel」最近一次运行写的原因。页面内容以线上实际打开为准（Vercel 对缺失文件也返回 200）。
- **额度**：Vercel Hobby 每天 100 次部署，被跳过的构建也计数。一次会话里的多项改动攒成两三次推送。
- 规则、间隔参数、两站差距与回退办法：`docs/data-maintenance.md`「部署预算」。

## 策略研究

- **挖策略、回测、给旧策略换参数，或换电脑恢复研究环境**：动手前先读 `.agents/skills/strategy-mining/SKILL.md`。收益数字只在 `python -m labkit` 登记、冻结之后产生；登记簿 `docs/research/LEDGER.md` 的新行只由 `labkit register` 写。
