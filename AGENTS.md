# BusinessWeb 协作约定

## 发布

- **只推 `main`。** 推送后两站自动更新：
  - GitHub Pages：`.github/workflows/pages.yml` 从 `main` 测试并发布。
  - Vercel（主站，含 `/api`）：生产分支是 `deploy`。`.github/workflows/deploy-branch.yml` 在推到 `main` 后把 `main` 快进到 `deploy`：含代码改动时立即推；只改数据（`public/data/**`、`data-raw/**` 等）时，距上次更新满 60 分钟才推，每 30 分钟有一次排程补推。`main` 本身不触发 Vercel 部署（`vercel.json` 的 `git.deploymentEnabled`）。
- **`deploy` 只由这个工作流写入。** 要立刻发布到 Vercel：`gh workflow run deploy-branch.yml -f force=true`。
- **核对发布**：`git ls-remote origin main deploy` 两个 SHA 相同即已同步；页面内容以线上实际打开为准（Vercel 对缺失文件也返回 200）。
- **额度**：Vercel Hobby 每天 100 次部署，被跳过的构建也计数。一次会话里的多项改动攒成两三次推送。
- 规则、间隔参数、两站差距与回退办法：`docs/data-maintenance.md`「部署预算」。
