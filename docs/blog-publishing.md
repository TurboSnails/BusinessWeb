# 博客内容发布

博客正文来自 `src/content/blog/posts/`，公开目录由 `src/content/blog/manifest.json` 控制。只有状态为 `published` 的文章才会进入浏览器包、博客列表、文章路由、预渲染页面和站点地图。构建命令会自动生成 `src/features/blog/generated-catalog.ts` 与 `generated-manifest.ts`，不要手工编辑这两个文件。

指定的 [gupiaoWS 仓库](https://github.com/danielmoorelumestory/gupiaoWS) 截至 2026-10-13 只有《慢即是快》书稿、专题与修订材料，没有独立博客文章。本站没有把书稿或审稿文件自动当作博客发布。发布第一篇文章时，先明确选定原文、标题、摘要及真正的发布日期，再登记清单。

清单条目示例：

```json
{
  "slug": "my-first-post",
  "title": "文章标题",
  "summary": "用一两句话说明读者能获得什么。",
  "category": "投资",
  "tags": ["方法"],
  "publishedAt": "2026-10-13",
  "updatedAt": "2026-10-15",
  "file": "src/content/blog/posts/my-first-post.md",
  "sourceFile": "blog/my-first-post.md",
  "sourceUrl": "https://github.com/danielmoorelumestory/gupiaoWS/blob/master/blog/my-first-post.md",
  "status": "published"
}
```

`slug` 只用小写英文字母、数字和连字符；`publishedAt` 必须是实际公开日期，不要拿文件修改时间或 Git 提交时间代替。`updatedAt` 只在内容修订时填写。暂不公开的内容可标为 `draft`，但不应把个人敏感材料放入这个公开源码仓库。

如果文章在本地 gupiaoWS checkout 中，在清单中填写 `sourceFile`，然后运行：

```bash
npm run blog:import -- --source /path/to/gupiaoWS
```

导入器只处理清单里已发布且填写了 `sourceFile` 的条目。它会复制 Markdown 和被引用的本地资源，并把已发布文章间的相对 `.md` 链接改成博客路由；未登记的相对 Markdown 链接会报错。若正文直接在本站维护，可省略 `sourceFile`，将文件放到清单指定的 `file` 路径。

运行 `npm run dev` 本地预览，或用 `npm run build` / `npm run build:pages` 检查两种发布目标。构建会验证已发布文章文件存在。删除或撤回文章时，应同步移除以前复制到 `public/blog/assets/<slug>/` 的资源，再重新构建，避免旧资源仍可通过原 URL 访问。

## 在线写作（口令编辑 · 公开 / 私密）

除了上面「构建时打包」的文章，博客还支持在网页上直接写：进入口令页有三种方式：① 在这台设备解锁过一次后，博客页会显示「解锁编辑」（只是本机 localStorage 标记，不含口令，访客设备上没有）；② 新设备上在博客页 1.5 秒内连点 5 下顶部的「LIVE / JOURNAL」；③ 直接打开 `/blog/write#unlock`（`#` 后面的部分不会发到服务器）。输入编辑口令即可。解锁后博客列表出现「写文章」「锁定」和每篇在线文章的「编辑」，文章页出现「编辑文章」。

访客看不到的东西：页面上没有任何编辑入口；直接打开 `/blog/write`、`/blog/<链接名>/edit` 或私密文章，都显示普通的「页面不存在」；接口给访客的数据只有链接名、标题、摘要、栏目、标签、发布与更新时间和正文，不含编号、版本号、草稿创建时间和可见性。写入、私密文章与图片上传都由服务端校验口令。编辑中口令失效时显示口令框（草稿仍在本机），不会变成 404。

- **编辑器**：默认富文本（[Milkdown Crepe](https://milkdown.dev)，所见即所得，输入 `/` 插入标题、列表、表格、代码块、公式），可切到「Markdown 源码」或「发布效果」。存储始终是 Markdown，与构建时文章用同一个渲染器。
- **编辑页布局**：顶部吸顶栏放保存状态与字数、私密/公开切换、查看文章和保存按钮（⌘S / Ctrl+S）；标题与摘要直接写在正文上方；栏目、标签（回车生成）、链接名和删除在右侧「文章设置」，窄屏收进齿轮按钮。保存后留在编辑页，新文章的地址栏自动变成 `/blog/<链接名>/edit`。
- **图片**：富文本里用工具栏的图片按钮、`/` 菜单的「图片」、直接粘贴或拖入；源码模式用「插入图片」或粘贴。上传前在浏览器里压缩（长边 ≤ 1920 像素、转 WebP，只在变小时替换；GIF 原样上传），再凭预签名地址直传 Cloudflare R2，不经过 Vercel 函数。支持 PNG、JPG、GIF、WebP，单张 ≤ 5 MB（压缩后），不收 SVG。富文本编辑器把图片高度比例写在 alt 里（如 `![1.00](地址 "说明")`），渲染时自动改用说明做替代文字。图片地址形如 `<R2_PUBLIC_BASE_URL>/blog/2026/11/<uuid>.webp`；删除文章不会删除图片。
- **可见性**：新文章默认「私密」，只有带口令的请求能读到；访客打开私密文章的链接得到 404，列表里也看不到。改成「公开」后所有人可读，首次公开的时间记为发布日期。
- **防丢稿**：编辑中自动暂存到本机 localStorage；保存时带版本号，别处已改过会提示冲突、不覆盖。
- **口令**：只保存在当前标签页会话（sessionStorage）。

上线需要做这些：

1. 在 Supabase SQL Editor 执行 `supabase/migrations/202611290001_blog_posts.sql`（建文章表）。
2. 在 Vercel 环境变量里设置 `BLOG_WRITE_TOKEN`（至少 32 个字符）。不设置时沿用 `COMPANY_NOTES_WRITE_TOKEN`，即和公司笔记同一个口令。
3. Cloudflare R2（免费 10 GB 存储，读者看图的流量不收费）：
   - 新建 bucket（例如 `businessweb-images`）。
   - 公开访问：在 bucket 的 Settings → Custom Domains 绑定一个托管在 Cloudflare 的域名（例如 `img.你的域名`）。没有域名时可先开 `r2.dev` 地址，但它有限速，只适合测试。
   - CORS：在 bucket 的 Settings → CORS Policy 填：

     ```json
     [
       {
         "AllowedOrigins": ["https://business-web-black.vercel.app", "https://turbosnails.github.io", "http://localhost:5173"],
         "AllowedMethods": ["PUT"],
         "AllowedHeaders": ["Content-Type", "Cache-Control"],
         "MaxAgeSeconds": 3600
       }
     ]
     ```

   - API token：R2 → Manage API tokens → 创建，权限选 Object Read & Write，只限这个 bucket。
   - Vercel 环境变量：`R2_ACCOUNT_ID`（32 位账号 ID）、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`、`R2_BUCKET`、`R2_PUBLIC_BASE_URL`（例如 `https://img.你的域名`）。

接口为 `/api/market-data/blog?action=list|post|unlock|create|update|delete|image`（走聚合函数，不增加 Vercel 函数数量），实现在 `server/blog-posts.ts`（R2 预签名在 `server/s3-presign.ts`，自带 SigV4，不依赖 AWS SDK）。在线文章在运行时加载，不进入预渲染与 sitemap；需要 SEO 的长期文章仍建议走上面的构建时流程。同名链接以构建时文章为准。
