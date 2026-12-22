// 【本站新增】把朋友页面写死的 Tailwind 色值，在构建时换成主站「暖白与松绿」色板（src/index.css :root）。
// 只在构建产物里替换，朋友的源码一行不动；以后重新同步他的页面，配色自动跟着主站走。
//
// 对应规则：按色系、按色阶一一对应——
//   slate（灰）→ 主站暖灰；sky / blue / indigo / cyan（强调）→ 主站绿 accent；
//   red / rose（涨）→ 主站 --up；green / emerald（跌）→ 主站 --down；amber / orange / yellow → 主站暖色；
//   teal、purple 映射到主站的青灰、褐灰。白色 → 卡片底色 #FFFFFF。
const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];

/** 主站色阶（与 src/index.css 的变量对齐：500/600 ≈ 主色，700/800 ≈ 深色文字 ink） */
export const OUR_RAMPS = {
  neutral: ['#FCFAF7', '#F6F3EE', '#EDE7E0', '#E3DED7', '#968E86', '#756D65', '#706861', '#524A44', '#352F2B', '#2E2925', '#22221E'],
  accent: ['#EFF6F2', '#E2EEE8', '#CADDD4', '#A2BFB2', '#749C8C', '#598575', '#457462', '#3D6D5A', '#315F4F', '#2F4537', '#22322A'],
  up: ['#F8EAE6', '#F4DDD7', '#EBC4BA', '#E0A396', '#D2786A', '#C4503F', '#C4503F', '#A8402F', '#8E3426', '#6E281D', '#561F17'],
  down: ['#EAF4EC', '#D8EBDD', '#B5D9BF', '#8CC39C', '#5FAE7C', '#3F9A62', '#3F9A62', '#2A6B45', '#235A3A', '#1B452D', '#143422'],
  warm: ['#FBF3E4', '#F6E6CC', '#EDD3A8', '#E8C77A', '#D9A441', '#DB713F', '#DB713F', '#9C4D25', '#723C20', '#5A2F19', '#472514'],
  teal: ['#EDF4F2', '#DCEAE7', '#BED8D3', '#9CC2BB', '#7EAEA6', '#6E9C94', '#5E8C84', '#4E766F', '#3F615B', '#314C47', '#253935'],
  mauve: ['#F5F1EC', '#EBE3DA', '#DCD0C3', '#C5B6A6', '#A99786', '#8C7B6B', '#7A6A5B', '#66584B', '#53473C', '#42382F', '#322A23'],
};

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
  '#eef2f6': '#F6F3EE', '#e8edf5': '#EFE9DC', '#dde3ec': '#EDE7E0', '#fafaff': '#FDFBF5',
  '#f8faff': '#FBF9F5', '#fcfdff': '#FDFCF9', '#f4f7fc': '#F6F3EE', '#f5faff': '#F8F5EF', '#f7f9fc': '#F8F5EF',
  '#168575': '#3F8F6E', '#d84a4a': '#C4503F',
};

export const HEX_MAP = (() => {
  const map = new Map(Object.entries(EXTRA));
  for (const [family, hexes] of Object.entries(TAILWIND)) {
    const ours = OUR_RAMPS[FAMILY_TO_RAMP[family]];
    hexes.forEach((hex, i) => map.set(hex, ours[i]));
  }
  return map;
})();

/** Tailwind 工具类引用的 --color-* 变量覆盖（写进 src/styles/our-theme.css 的同一张表） */
export function tailwindVarOverrides() {
  const lines = ['  --color-white: #FFFFFF;', '  --color-black: #22221E;'];
  for (const family of Object.keys(TAILWIND)) {
    const ours = OUR_RAMPS[FAMILY_TO_RAMP[family]];
    STEPS.forEach((step, i) => lines.push(`  --color-${family}-${step}: ${ours[i]};`));
  }
  return `:root {\n${lines.join('\n')}\n}\n`;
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
      const next = relabel(recolor(code));
      return next === code ? null : { code: next, map: null };
    },
  };
}
