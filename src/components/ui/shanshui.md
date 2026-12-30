# 山水册页共用组件

样式在 `src/styles/shanshui.css`（所有 `ss-*` 类），变量在 `src/index.css`（`--pine`、`--pine-ink`、`--gold`）。

## InkScene

卷首山水 SVG（远山 + 朱日 + 飞鸟），`<defs>` 渐变 id 用 `useId` 避免冲突。

```tsx
<InkScene sun birds />            // 完整山水
<InkScene sun birds={false} />    // 无飞鸟（栏目页）
<InkScene birds={false} inlineSun />  // 知识图谱解锁框
```

| 参数 | 默认 | 说明 |
|------|------|------|
| `sun` | `true` | 显示朱日 |
| `birds` | `true` | 显示飞鸟 |
| `inlineSun` | `false` | 朱日内嵌 SVG（解锁框用） |

## InkHero

栏目页卷首用 `sub`，完整山水卷首用 `full`。首页单独使用 `src/features/sky` 的 `Lake` 和 `MarketHours`，见 `docs/design/sky.md`。

```tsx
// 完整山水卷首
<InkHero
  title="中午好。"
  date="十二月十五日 · 星期二"
  line="吃饭的时候不看盘…"
  intro="这里是我用规则做投资的笔记本…"
  acts={<>按钮</>}
  couplet={['不盯盘', '不预测']}
  stamp="正念投资"
/>

// 栏目页
<InkHero variant="sub" title="投资" stamp="守正"
  line="按五件事用…" hand="我自己每个月…" birds={false} />

// 博客页（带眉题和 em 标题）
<InkHero variant="sub" className="ss-hero--blog"
  kicker={<p className="ss-hero__date">手记</p>}
  title={<>把思考写下来，<br /><em>把日子过明白。</em></>}
  line="关于投资的耐心…"
  couplet={['', '']}  // 只要朱印，不要对联文字时传空
  stamp="手记"
/>
```

| 参数 | 类型 | 说明 |
|------|------|------|
| `variant` | `'full' \| 'sub'` | 完整卷首 full，栏目页 sub |
| `className` | `string` | 额外类名，如 `ss-hero--blog` |
| `title` | `ReactNode` | h1 内容 |
| `kicker` | `ReactNode` | 眉题（博客页用） |
| `date` | `ReactNode` | 日期行 |
| `line` | `ReactNode` | 副标题 |
| `intro` | `ReactNode` | 简介 |
| `acts` | `ReactNode` | 操作区 |
| `couplet` | `[string, string]` | 竖排对联 |
| `stamp` | `ReactNode` | 朱印文字 |
| `hand` | `ReactNode` | 楷体作者的话 |
| `sun` / `birds` | `boolean` | 场景元素 |

## SectionHead

分区标题（`ss-h`）。

```tsx
<SectionHead title="我最近在研究"
  aside="每条都先写好规则再看结果"
  more={<Link to="...">全部研究 →</Link>} />

<SectionHead title="我的组合" aside="只存在本机" no="一" />
```

| 参数 | 说明 |
|------|------|
| `title` | 标题 |
| `aside` | 楷体旁注 |
| `more` | 右侧链接（ReactNode，自己包 Link） |
| `no` | 朱砂汉字序号（传了用序号代替菱形） |

## EntryCard

入口卡片（`ss-entry`），用在 `<ul className="ss-grid">` 里。

```tsx
<ul className="ss-grid">
  <EntryCard icon={<ChartLine size={19} />}
    title="综合策略" titleHref="/invest/strategy"
    desc="仓位怎么定" main />
  <EntryCard icon={<ListChecks size={19} />}
    title="候选池" titleHref="/candidates"
    desc="候选与研究筛出" count="6 家"
    tabs={[{ label: '研究筛出', to: '/...' }]} />
</ul>
```

| 参数 | 说明 |
|------|------|
| `icon` | 左侧图标 ReactNode |
| `title` / `titleHref` | 标题和链接 |
| `desc` | 一句说明 |
| `tabs` | 页签链接 `[{label, to}]` |
| `main` | 主入口（占两格、深底） |
| `count` | 计数（如 '6 家'） |
| `wide` | 手动占两列 |

## Fold

折叠块（`ss-fold`），summary 自带 Chevron。

```tsx
<Fold summary="其余 2 项">
  <ul className="ss-grid">...</ul>
</Fold>
```
