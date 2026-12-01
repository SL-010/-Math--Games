// Relic registry + helpers (no DOM). Content comes from data/relics.json: { relics: [...], combos: [...] }.
// A relic is a passive: its `stats` are added to getStats(). A combo grants extra `stats` when ALL its relic ids are owned.
let RELICS = [], COMBOS = [];
export function setRelicData(d) {
  RELICS = ((d && d.relics) || []).filter(r => r && r.id && r.name && r.stats);
  COMBOS = ((d && d.combos) || []).filter(c => c && Array.isArray(c.ids) && c.ids.length > 1 && c.stats);
}
export const allRelics = () => RELICS;
export const relicById = id => RELICS.find(r => r.id === id);
export const combosFor = id => COMBOS.filter(c => c.ids.includes(id));
export const activeCombos = (owned = []) => COMBOS.filter(c => c.ids.every(i => owned.includes(i)));
export function comboStats(owned = []) {
  const s = {};
  for (const c of activeCombos(owned)) for (const [k, v] of Object.entries(c.stats)) s[k] = (s[k] || 0) + v;
  return s;
}
// n random relics the player doesn't own yet.
export function rollRelicChoices(n, owned = []) {
  const pool = RELICS.filter(r => !owned.includes(r.id));
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  return pool.slice(0, n);
}
