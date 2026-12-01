// Loads all JSON content. Missing/invalid files fall back safely instead of crashing.
import { setQuestionBanks } from './questions.js';
import { setItemData } from './items.js';
import { setRelicData } from './relics.js';
import { setTraderData } from './npc.js';
import { setSpells } from './combat.js';

async function loadJSON(path, fallback) {
  try { const r = await fetch(path, { cache: 'no-store' }); if (!r.ok) throw new Error(r.status); return await r.json(); }
  catch (e) { console.warn('Could not load', path, e); return fallback; }
}
export async function loadContent() {
  const [enemies, spells, items, manifest, relics, traders] = await Promise.all([
    loadJSON('data/enemies.json', []), loadJSON('data/spells.json', []),
    loadJSON('data/items.json', null), loadJSON('data/questions/manifest.json', []), loadJSON('data/relics.json', null), loadJSON('data/traders.json', null)
  ]);
  const banks = await Promise.all(manifest.map(f => loadJSON('data/questions/' + f, null)));
  const goodEnemies = enemies.filter(e => e && e.name && e.hp > 0 && e.damage >= 0);
  if (!goodEnemies.length) goodEnemies.push({ id: 'slime', name: 'Slime', tier: 'monster', hp: 20, damage: 4, gold: [8, 14], emoji: '🟢', description: 'A blob.' });
  const goodSpells = spells.filter(s => s && s.id && s.name && s.cost > 0);
  if (!goodSpells.length) goodSpells.push({ id: 'fireball', name: 'Fireball', cost: 2, damage: 8 });
  setSpells(goodSpells); setItemData(items, goodSpells); setQuestionBanks(banks); setRelicData(relics); setTraderData(traders);
  return { enemies: goodEnemies };
}
