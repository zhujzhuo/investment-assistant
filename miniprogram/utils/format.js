// 公共格式化工具（与网页版 app.js 口径一致：涨红跌绿，人民币默认）
function num(v, d) {
  if (v === null || v === undefined || (typeof v === 'number' && isNaN(v))) return '—';
  return Number(v).toFixed(d === undefined ? 2 : d);
}

function pct(v, d) {
  if (v === null || v === undefined || (typeof v === 'number' && isNaN(v))) return '—';
  return Number(v).toFixed(d === undefined ? 2 : d) + '%';
}

// 涨跌配色：中国股市惯例，涨红跌绿
function cls(v) {
  if (v === null || v === undefined || v === 0 || isNaN(v)) return 'c-flat';
  return v > 0 ? 'c-up' : 'c-down';
}

function signedPct(v, d) {
  if (v === null || v === undefined || isNaN(v)) return '—';
  return (v > 0 ? '+' : '') + pct(v, d);
}

function esc(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// 去除 HTML 标签（数据源里部分字段带 <b> 等标记）
function stripTag(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

function fmtCode(c) {
  return String(c || '')
    .replace(/^sh/, '').replace(/^sz/, '').replace(/^hk/, '').toUpperCase() + (String(c || '').indexOf('hk') === 0 ? '.HK' : '');
}

function grade(v) {
  return v >= 8 ? 'S' : v >= 7 ? 'A' : v >= 6 ? 'B' : 'C';
}

// 估值分位 → 文字
function pctLabel(p) {
  if (p === null || p === undefined || isNaN(p)) return '—';
  if (p <= 20) return '显著低估';
  if (p <= 40) return '偏低';
  if (p <= 60) return '合理';
  if (p <= 80) return '偏高';
  return '显著高估';
}

function pctColor(p) {
  if (p === null || p === undefined || isNaN(p)) return 'c-flat';
  if (p <= 20) return 'c-up';      // 低估 → 红（机会）
  if (p <= 40) return 'c-up';
  if (p <= 60) return 'c-flat';
  return 'c-down';                  // 高估 → 绿（谨慎）
}

module.exports = {
  num: num,
  pct: pct,
  cls: cls,
  signedPct: signedPct,
  esc: esc,
  stripTag: stripTag,
  fmtCode: fmtCode,
  grade: grade,
  pctLabel: pctLabel,
  pctColor: pctColor
};
