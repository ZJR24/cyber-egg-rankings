import { readFileSync, writeFileSync } from 'node:fs';

export function flightFrom(html) {
  const chunks = [];
  const re = /self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g;
  let m;
  while ((m = re.exec(html))) chunks.push(m[1]);
  const joined = chunks.map((c) => JSON.parse(`"${c}"`)).join('');
  return joined.replace(/\\"/g, '"').replace(/\\\\/g, '\\');
}

export function matchOpen(s, openIdx) {
  const open = s[openIdx];
  if (open !== '{' && open !== '[') return -1;
  const close = open === '{' ? '}' : ']';
  let depth = 0, inStr = false, esc = false;
  for (let j = openIdx; j < s.length; j++) {
    const ch = s[j];
    if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === open) depth++;
    else if (ch === close) { depth--; if (depth === 0) return j + 1; }
  }
  return -1;
}

export function arraysUnder(flight, key) {
  const out = [];
  let at = -1;
  while ((at = flight.indexOf(key, at + 1)) !== -1) {
    const v = at + key.length;
    if (flight[v] !== '[') continue;
    const end = matchOpen(flight, v);
    if (end < 0) continue;
    try { out.push(JSON.parse(flight.slice(v, end))); } catch (e) { out.push(null); }
  }
  return out;
}
