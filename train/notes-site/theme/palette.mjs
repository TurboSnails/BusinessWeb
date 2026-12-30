// 【本站新增】把朋友页面写死的 Tailwind 色值，在构建时换成主站「看天色」色板（src/index.css :root）。
// 只在构建产物里替换，朋友的源码一行不动；以后重新同步他的页面，配色自动跟着主站走。
//
// 对应规则：按色系、按色阶一一对应——
//   slate（灰）→ 冷蓝灰；sky / blue / indigo / cyan（强调）→ 群青；
//   red / rose（涨）→ 主站 --up；green / emerald（跌）→ 主站 --down；amber / orange / yellow → 暖黄；
//   teal、purple 映射到青、紫。白色 → 卡片底色 #FFFFFF。
//
// 夜里怎么办（recolorFile）：
//   - CSS（.css、<style> 块、style="…" 属性）里直接换成 var(--color-…)，夜间色阶一覆盖就跟着变；
//   - SVG 属性和 JS 字符串里仍换成白天的十六进制（var() 在那里不一定有效），
//     夜里由 nightSvgOverrides() 生成的 CSS 按属性值接管（样式表优先级高于 SVG 表现属性）。
const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];

/** 白天色阶（与 src/index.css 的变量对齐：500/600 ≈ 主色，700/800 ≈ 深色文字 ink） */
export const OUR_RAMPS = {
  neutral: ['#F5F7FA', '#ECF0F5', '#E0E6EF', '#C6CFDE', '#656F8B', '#5C697D', '#536176', '#43526B', '#2A3452', '#192334', '#101830'],
  accent: ['#EEF3FB', '#E0E9F8', '#C5D5F0', '#9AB5E2', '#6289CD', '#3F6BB8', '#2A5C96', '#285889', '#214E7D', '#1B3566', '#112345'],
  up: ['#FCEDED', '#F8D8D8', '#F1B8BA', '#E88F92', '#DA5D62', '#CC2F36', '#CC2F36', '#A3242B', '#8A1E24', '#6C171C', '#4A0F13'],
  down: ['#E6F4EC', '#D2ECDD', '#A9DCC0', '#75C49A', '#3EA474', '#14794F', '#14794F', '#0E6243', '#0B5037', '#083D2A', '#05291C'],
  warm: ['#FFF6E0', '#FFEDC2', '#FFE09A', '#FFCE66', '#F0A52E', '#C76F00', '#C76F00', '#854800', '#6E3B00', '#572E00', '#3D2000'],
  teal: ['#E7F3F5', '#D3EAED', '#ADD7DD', '#80C0C9', '#4FA7B1', '#3A96A1', '#2B8791', '#1D6A73', '#17565E', '#114248', '#0A2E32'],
  mauve: ['#F3EFFA', '#E8E0F4', '#D3C5E9', '#B9A4DA', '#9A80C6', '#8266B2', '#7A5FA8', '#654C8E', '#523D74', '#40305B', '#2C2140'],
};

/** 夜间色阶：中性色整体反转，其余色系浅级变深底、深级变亮字 */
export const NIGHT_RAMPS = {
  neutral: ['#1C254A', '#222C55', '#303C4D', '#47538A', '#8D99C2', '#A0AEC5', '#B5C2D6', '#C4CFE2', '#D9DFF5', '#F1F5FC', '#F5F7FF'],
  accent: ['#1D2955', '#243468', '#2F427F', '#47609F', '#6C8BD6', '#7C9FF0', '#94C4EE', '#A9D1F5', '#BEDDF7', '#CFDDFF', '#E5EDFF'],
  up: ['#3B2238', '#4A2739', '#6B2F3F', '#94404A', '#E0666A', '#FF7F78', '#FF7F78', '#FFA29C', '#FFB9B4', '#FFD0CC', '#FFE5E3'],
  down: ['#163545', '#184048', '#1F5650', '#2C7560', '#3FAE80', '#4FCB93', '#4FCB93', '#84E0B4', '#A5EAC8', '#C4F2DB', '#E0F9EC'],
  warm: ['#352D3C', '#433536', '#5E4530', '#8A6530', '#D69A3C', '#FFC24D', '#FFC24D', '#FFD27D', '#FFDD9C', '#FFE9BF', '#FFF4DF'],
  teal: ['#17334F', '#1A3D57', '#23535F', '#316F76', '#56B4BF', '#5FBEC8', '#6CC4CD', '#7FD0D8', '#A5DFE4', '#C6EBEE', '#E3F6F7'],
  mauve: ['#2A2554', '#332C62', '#453B78', '#5E4F96', '#9A83C9', '#AC93DC', '#BBA3E8', '#CDB2F2', '#DCCAF6', '#E9DEF9', '#F4EFFC'],
};

/** 色板之外单独保留的两种线色（斐波那契扩展、MACD 卖点）：[变量名, 白天, 夜里] */
const SPARE = [['--train-pink', '#B8447A', '#F394C4'], ['--train-fuchsia', '#9A3FB0', '#E08BEF']];

/** Tailwind v4 默认色板里朋友页面用到的色系（十六进制），按 STEPS 顺序 */
const TAILWIND = {
  slate: ['#f8fafc', '#f1f5f9', '#e2e8f0', '#cbd5e1', '#94a3b8', '#64748b', '#475569', '#334155', '#1e293b', '#0f172a', '#020617'],
  gray: ['#f9fafb', '#f3f4f6', '#e5e7eb', '#d1d5db', '#9ca3af', '#6b7280', '#4b5563', '#374151', '#1f2937', '#111827', '#030712'],
  sky: ['#f0f9ff', '#e0f2fe', '#bae6fd', '#7dd3fc', '#38bdf8', '#0ea5e9', '#0284c7', '#0369a1', '#075985', '#0c4a6e', '#082f49'],
  blue: ['#eff6ff', '#dbeafe', '#bfdbfe', '#93c5fd', '#60a5fa', '#3b82f6', '#2563eb', '#1d4ed8', '#1e40af', '#1e3a8a', '#172554'],
  indigo: ['#eef2ff', '#e0e7ff', '#c7d2fe', '#a5b4fc', '#818cf8', '#6366f1', '#4f46e5', '#4338ca', '#3730a3', '#312e81', '#1e1b4b'],
  cyan: ['#ecfeff', '#cffafe', '#a5f3fc', '#67e8f9', '#22d3ee', '#06b6d4', '#0891b2', '#0e7490', '#155e75', '#164e63', '#083344'],
  red: ['#fef2f2', '#fee2e2', '#fecaca', '#fca5a5', '#f87171', '#ef4444', '#dc2626', '#b91c1c', '#991b1b', '#7f1d1d', '#450a0a'],
  rose: ['#fff1f2', '#ffe4e6', '#fecdd3', '#fda4af', '#fb7185', '#f43f5e', '#e11d48', '#be123c', '#9f1239', '#881337', '#4c0519'],
  green: ['#f0fdf4', '#dcfce7', '#bbf7d0', '#86efac', '#4ade80', '#22c55e', '#16a34a', '#15803d', '#166534', '#14532d', '#052e16'],
  emerald: ['#ecfdf5', '#d1fae5', '#a7f3d0', '#6ee7b7', '#34d399', '#10b981', '#059669', '#047857', '#065f46', '#064e3b', '#022c22'],
  amber: ['#fffbeb', '#fef3c7', '#fde68a', '#fcd34d', '#fbbf24', '#f59e0b', '#d97706', '#b45309', '#92400e', '#78350f', '#451a03'],
  orange: ['#fff7ed', '#ffedd5', '#fed7aa', '#fdba74', '#fb923c', '#f97316', '#ea580c', '#c2410c', '#9a3412', '#7c2d12', '#431407'],
  yellow: ['#fefce8', '#fef9c3', '#fef08a', '#fde047', '#facc15', '#eab308', '#ca8a04', '#a16207', '#854d0e', '#713f12', '#422006'],
  teal: ['#f0fdfa', '#ccfbf1', '#99f6e4', '#5eead4', '#2dd4bf', '#14b8a6', '#0d9488', '#0f766e', '#115e59', '#134e4a', '#042f2e'],
  purple: ['#faf5ff', '#f3e8ff', '#e9d5ff', '#d8b4fe', '#c084fc', '#a855f7', '#9333ea', '#7e22ce', '#6b21a8', '#581c87', '#3b0764'],
  violet: ['#f5f3ff', '#ede9fe', '#ddd6fe', '#c4b5fd', '#a78bfa', '#8b5cf6', '#7c3aed', '#6d28d9', '#5b21b6', '#4c1d95', '#2e1065'],
};

export const FAMILY_TO_RAMP = {
  slate: 'neutral', gray: 'neutral',
  sky: 'accent', blue: 'accent', indigo: 'accent', cyan: 'accent',
  red: 'up', rose: 'up',
  green: 'down', emerald: 'down',
  amber: 'warm', orange: 'warm', yellow: 'warm',
  teal: 'teal',
  purple: 'mauve', violet: 'mauve',
};

/** 朋友页面里不在 Tailwind 色板上的零散色值，按最接近的主站色处理 */
const EXTRA = {
  '#ffffff': '#FFFFFF', '#fff': '#FFFFFF',
  '#eef2f6': '#ECF0F5', '#eef2f7': '#ECF0F5', '#e8edf5': '#ECF0F5', '#dde3ec': '#E0E6EF', '#fafaff': '#F5F7FA',
  '#f8faff': '#F5F7FA', '#fcfdff': '#F5F7FA', '#f4f7fc': '#ECF0F5', '#f5faff': '#F5F7FA', '#f7f9fc': '#F5F7FA',
  '#172033': '#192334', '#667085': '#5C697D', '#f4e4c4': '#FFE09A', '#fffbf2': '#FFF6E0', '#926323': '#854800',
  '#b45353': '#A3242B', '#fdf0ef': '#FCEDED', '#e8f5ef': '#E6F4EC',
  '#168575': '#14794F', '#d84a4a': '#CC2F36',
  '#db2777': '#B8447A', '#c026d3': '#9A3FB0',
};

export const HEX_MAP = (() => {
  const map = new Map(Object.entries(EXTRA));
  for (const [family, hexes] of Object.entries(TAILWIND)) {
    const ours = OUR_RAMPS[FAMILY_TO_RAMP[family]];
    hexes.forEach((hex, i) => map.set(hex, ours[i]));
  }
  return map;
})();

const varLines = (ramps, white) => {
  const lines = [`  --color-white: ${white};`, '  --color-black: #101830;']
  for (const family of Object.keys(TAILWIND)) {
    const ours = ramps[FAMILY_TO_RAMP[family]]
    STEPS.forEach((step, i) => lines.push(`  --color-${family}-${step}: ${ours[i]};`))
  }
  return lines
};

/** Tailwind 工具类引用的 --color-* 变量覆盖，白天和夜里两份（写进 src/styles/our-theme.css 的同一张表） */
export function tailwindVarOverrides() {
  const day = [...varLines(OUR_RAMPS, '#FFFFFF'), ...SPARE.map(([name, light]) => `  ${name}: ${light};`)];
  const night = [...varLines(NIGHT_RAMPS, '#1B2330'), ...SPARE.map(([name, , dark]) => `  ${name}: ${dark};`)];
  return `:root {\n${day.join('\n')}\n}\n:root[data-theme='dark'] {\n${night.join('\n')}\n}\n`;
}

/** 白天十六进制（大写）→ 变量名。每个色系只取一个代表族名；同色的相邻色阶取靠前的 */
const VAR_OF = (() => {
  const map = new Map(SPARE.map(([name, light]) => [light, name]));
  const family = { neutral: 'slate', accent: 'sky', up: 'red', down: 'green', warm: 'amber', teal: 'teal', mauve: 'purple' };
  for (const [ramp, hexes] of Object.entries(OUR_RAMPS)) {
    hexes.forEach((hex, i) => { if (!map.has(hex)) map.set(hex, `--color-${family[ramp]}-${STEPS[i]}`); });
  }
  return map;
})();

/** 夜里给 SVG 表现属性换色。用 :where 保持零优先级：盖得过属性，盖不过页面自己的样式 */
export function nightSvgOverrides() {
  const colors = [...VAR_OF, ['#FFFFFF', '--bg-card'], ['#FFF', '--bg-card']];
  return colors.flatMap(([hex, name]) => ['fill', 'stroke', 'stop-color'].map(prop =>
    `:where(:root[data-theme='dark'] svg [${prop}='${hex}' i]) { ${prop}: var(${name}); }`)).join('\n') + '\n';
}

// 只认独立的色值：前面不是字母数字、& 或 #（避开 &#123; 实体与 id 片段），后面不再跟十六进制字符。
// 8 / 4 位带透明度的写法，换掉颜色部分、保留透明度。
const HEX_RE = /(?<![\w&#])#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![0-9a-fA-F])/g;

function expand3(hex) { return `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`; }

export function recolor(code) {
  return code.replace(HEX_RE, (match, body) => {
    const lower = `#${body.toLowerCase()}`;
    if (body.length === 3 || body.length === 6) {
      const hit = HEX_MAP.get(lower) ?? (body.length === 3 ? HEX_MAP.get(expand3(lower)) : undefined);
      return hit ?? match;
    }
    // 带透明度：#rrggbbaa / #rgba
    const color = body.length === 8 ? `#${body.slice(0, 6).toLowerCase()}` : expand3(`#${body.slice(0, 3).toLowerCase()}`);
    const alpha = body.length === 8 ? body.slice(6) : body[3] + body[3];
    const hit = HEX_MAP.get(color);
    return hit ? `${hit}${alpha}` : match;
  });
}

const mix = (color, percent) => `color-mix(in srgb, ${color} ${percent}%, transparent)`;
// 白色按用途分：当字色时是「实色块上的字」，其余是卡片底
const white = prop => (prop === 'color' ? 'var(--on-accent)' : 'var(--bg-card)');

/** 一条 CSS 声明的值：色值换成变量引用 */
function declarationValue(prop, value) {
  return value
    .replace(/rgba?\(\s*255[\s,]+255[\s,]+255\s*[,/]\s*([\d.]+)(%?)\s*\)/g, (_, a, pct) => mix(white(prop), pct ? Number(a) : Math.round(Number(a) * 100)))
    .replace(/(?<![-\w.])white(?![-\w(])/g, () => white(prop))
    .replace(HEX_RE, (match, body) => {
      const full = body.length <= 4 ? [...body].map(c => c + c).join('') : body;
      const hit = HEX_MAP.get(`#${full.slice(0, 6).toLowerCase()}`);
      if (!hit) return match;
      const color = hit === '#FFFFFF' ? white(prop) : `var(${VAR_OF.get(hit)})`;
      return full.length === 8 ? mix(color, Math.round(parseInt(full.slice(6), 16) / 2.55)) : color;
    });
}

/** CSS 文本（样式表、style 块、style 属性）里的颜色换成变量引用 */
export function recolorCss(css) {
  return css.replace(/(?<![\w-])((?:--)?[a-zA-Z][\w-]*)(\s*:\s*)([^;{}]+)(?=[;}]|$)/g,
    (_, prop, colon, value) => prop + colon + declarationValue(prop, value));
}

/** 按文件类型换色：CSS 部分用变量，其余（SVG 属性、JS 字符串）仍用十六进制 */
export function recolorFile(code, file) {
  if (file.endsWith('.css')) return recolorCss(code);
  const styled = code
    .replace(/(<style[^>]*>)([\s\S]*?)(<\/style>)/g, (_, open, body, close) => open + (file.endsWith('.astro') ? recolorCss(body) : body) + close)
    .replace(/(\sstyle=)(["'])((?:(?!\2)[^\n])*)\2/g, (_, attr, quote, body) => attr + quote + recolorCss(body) + quote);
  return recolor(styled);
}

/** 界面文字改名：朋友页面里的「ETF 复盘」在本站叫「Train 策略」（按钮、提示、报错文案）。 */
export const RELABEL = [['ETF 复盘', 'Train 策略']];

export function relabel(code) {
  return RELABEL.reduce((text, [from, to]) => text.split(from).join(to), code);
}

/** Vite 插件：只处理 Train 自己的源码（notes-site/src 与同步过来的 src、scripts），不碰 node_modules。 */
export function ourPalette({ roots }) {
  const norm = roots.map(r => r.replace(/\\/g, '/').replace(/\/?$/, '/'));
  return {
    name: 'train-our-palette',
    enforce: 'pre',
    transform(code, id) {
      const file = id.split('?')[0].replace(/\\/g, '/');
      if (file.includes('/node_modules/')) return null;
      if (!norm.some(root => file.startsWith(root))) return null;
      if (!/\.(astro|css|ts|mts|js|mjs)$/.test(file)) return null;
      // .astro 里的 style 块编译时是单独的虚拟模块（?astro&type=style…lang.css），内容是纯 CSS
      const next = relabel(recolorFile(code, /[?&]type=style\b|lang\.css$/.test(id) ? `${file}.css` : file));
      return next === code ? null : { code: next, map: null };
    },
  };
}
