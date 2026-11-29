# 部署说明

## 获取中国指数数据

由于新浪财经 API 的 CORS 限制，需要后端代理服务才能获取中国指数数据。

### 开发环境

开发环境已配置 Vite 代理，直接运行 `npm run dev` 即可使用。

### 生产环境部署

#### 方案1：部署到 Vercel（推荐）

1. 将代码推送到 GitHub
2. 访问 [Vercel](https://vercel.com)
3. 导入 GitHub 仓库
4. Vercel 会自动检测并部署，包括 `api/china-stock.js` serverless 函数
5. 部署完成后，中国指数数据即可正常显示

#### 方案2：部署到 Netlify

1. 创建 `netlify/functions/china-stock.js`（参考 `api/china-stock.js`）
2. 在 Netlify 中部署项目
3. 配置函数路由

#### 方案3：GitHub Pages + 单独代理服务

如果使用 GitHub Pages，需要单独部署一个代理服务：

1. 创建一个简单的 Node.js 代理服务（可部署到 Vercel、Railway、Render 等）
2. 更新 `src/services/api.ts` 中的生产环境 URL
3. 确保代理服务设置了正确的 CORS 头

### 当前配置

- **开发环境**：使用 Vite proxy (`/api/proxy`)
- **生产环境**：使用相对路径 (`/api/china-stock`)，需要部署到支持 serverless 函数的平台

### 测试代理

部署后，可以访问以下 URL 测试代理是否工作：
- `https://your-domain.vercel.app/api/china-stock?symbol=sh000001`

应该返回新浪财经的原始数据。


## 研究存档不随网站部署

`public/research/` 里的数据刷新快照（`data-refresh-*`）、综合估值输入（`comprehensive-valuation-*`）和林奇输入（`lynch-inputs-*`）只保留在仓库：数据脚本和测试仍从 `public/` 读取，但构建后由 `scripts/prune-dist-archive.mjs` 从 `dist` 删除（约 146 MB），页面上指向它们的「来源」链接改为 GitHub 上的同一文件。规则只有一份，在 `src/features/research/archive.ts`（`ARCHIVE_PREFIXES`）；新增不需要随站部署的存档类型时改这里。页面运行时读取的目录（如 `future-trends-2026-10-09`）和需要渲染的研究报告不在此列。

## 站内链接检查

Vercel 与 GitHub Pages 对找不到的地址都会回退成首页 HTML（状态码 200），失效的站内链接从外面看不出来。`scripts/check-links.mjs` 在构建产物上检查所有预渲染页面里的站内链接：有扩展名的必须是 `dist` 里存在的文件，其余必须匹配 `src/App.tsx` 的路由或有对应的 `index.html`。Pages 工作流在 `build:pages` 之后运行它（`--base /BusinessWeb/`），发现失效链接即构建失败；本地构建后可用 `npm run check:links`。
