// Random equipment generation (no inventory logic here). Content comes from data/items.json.
import { ELEMENTS } from './gameState.js';
let DATA = null, SPELLS = [];
const pick = a => a[Math.floor(Math.random() * a.length)];
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

export function setItemData(items, spells) {
  DATA = items && items.rarities && items.slots && items.bonuses ? items : null;
  SPELLS = spells || [];
}
function rollRarity(depth) {
  const w = DATA.rarities.map(r => Math.max(1, r.weight + (r.depthShift || 0) * depth));
  let t = Math.random() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < w.length; i++) if ((t -= w[i]) < 0) return i;
  return 0;
}
function makeStat(key, rarityIdx) {
  const b = DATA.bonuses[key];
  const v = b.values[Math.min(rarityIdx, b.values.length - 1)];
  if (b.perSpell && SPELLS.length) {
    const sp = pick(SPELLS);
    return { stat: 'cost_' + sp.id, v, line: b.label.replace('{v}', v).replace('{spell}', sp.name), suffix: b.suffix };
  }
  return { stat: key, v, line: b.label.replace('{v}', v), suffix: b.suffix };
}
function iconFor(sd, noun, rarityIdx) {
  if (sd.icons) return sd.icons[noun];
  if (sd.iconSets) { const set = sd.iconSets[noun]; return set && pick(set[Math.min(rarityIdx, set.length - 1)]); } // e.g. shoes: several icons per noun, art tier by rarity
  if (!sd.iconTemplate || !sd.iconStyles) return undefined; // e.g. weapons: art style depends on the noun, art tier on the rarity
  const tiers = (DATA.rarityTiers || [[1]])[rarityIdx] || [1];
  return sd.iconTemplate.replace('{style}', pick(sd.iconStyles[noun])).replace('{tier}', pick(tiers));
}
// A trait with `variants` rolls one variant per item (e.g. the Flask trait picks Weaken, Burn or Poison) and fills {n} (from `amounts`, by rarity) and {status}/{Status}.
function resolveTrait(t, idx) {
  if (!t.variants) return t;
  const v = pick(t.variants), n = (t.amounts || [])[idx] ?? 1, Cap = v.status[0].toUpperCase() + v.status.slice(1);
  const txt = x => String(x).replace(/\{n\}/g, n).replace(/\{status\}/g, v.status).replace(/\{Status\}/g, Cap);
  const rules = JSON.parse(JSON.stringify(t.rules).replace(/"\{n\}"/g, n).replace(/\{status\}/g, v.status));
  return { ...t, id: `${t.id}_${v.status}`, name: txt(v.name || t.name), text: txt(t.text), rules };
}
// Rolls the "abilities" of an item: random bonus effects plus (sometimes) a synergy trait. Used for new items and for rerolls.
function rollAbilities(slot, idx, baseKey) {
  const r = DATA.rarities[idx];
  const pool = Object.keys(DATA.bonuses).filter(k => k !== baseKey && (DATA.bonuses[k].minRarity || 0) <= idx);
  const effects = [];
  while (effects.length < r.effects && pool.length) effects.push(makeStat(pool.splice(rnd(0, pool.length - 1), 1)[0], idx));
  // Synergy trait: a rule-bearing effect (statuses / triggers / element conversion) that combines with other gear and relics.
  const pool2 = (DATA.traits || []).filter(t => (!t.slots || t.slots.includes(slot)) && (t.minRarity || 0) <= idx);
  const trait = pool2.length && Math.random() < ((DATA.traitChance || [])[idx] || 0) ? resolveTrait(pick(pool2), idx) : null;
  return { effects, trait };
}
const buildStats = (base, effects) => { const stats = {}; [base, ...effects].forEach(s => { stats[s.stat] = (stats[s.stat] || 0) + s.v; }); return stats; };
const buildName = (r, element, noun, base, effects, trait) => `${r.adj} ${element ? ELEMENTS[element].word + ' ' : ''}${noun} ${trait ? trait.name : (effects[0] || base).suffix}`;
const buildLines = (element, base, effects, trait) => [...(element ? [`${ELEMENTS[element].icon} ${ELEMENTS[element].name} affinity`] : []), base.line, ...(trait ? ['🧬 ' + trait.text] : []), ...effects.map(e => '✦ ' + e.line)];
const abilitySig = (keys, traitId) => JSON.stringify([[...keys].sort(), traitId || null]);

// Reroll an item's abilities (its bonus effects and synergy trait). Slot, rarity, art, element, base stat and value stay the same.
// Returns a new item (the original is untouched), or null if the item can't be rerolled.
export function rerollAbilities(item) {
  if (!DATA || !item || !item.base || !item.noun) return null;
  const idx = item.rarity, r = DATA.rarities[idx], base = item.base;
  const before = abilitySig(Object.keys(item.stats).filter(k => k !== base.stat), item.trait);
  let roll; for (let i = 0; i < 12; i++) { roll = rollAbilities(item.slot, idx, DATA.slots[item.slot].base); if (abilitySig(roll.effects.map(e => e.stat), roll.trait && roll.trait.id) !== before) break; } // try to actually change something
  const { effects, trait } = roll;
  return { ...item, stats: buildStats(base, effects), rules: trait ? JSON.parse(JSON.stringify(trait.rules)) : undefined, trait: trait ? trait.id : undefined,
    name: buildName(r, item.element, item.noun, base, effects, trait), lines: buildLines(item.element, base, effects, trait) };
}
export function generateItem(depth = 0, slot) {
  if (!DATA) return { name: 'Plain Staff', slot: slot || 'weapon', rarity: 0, rarityName: 'Common', description: 'A simple item.', stats: { spellDamage: 1 }, lines: ['Spell Damage +1'], value: 10 };
  slot = slot || pick(Object.keys(DATA.slots));
  const sd = DATA.slots[slot], idx = rollRarity(depth), r = DATA.rarities[idx];
  const base = makeStat(sd.base, idx);
  const { effects, trait } = rollAbilities(slot, idx, sd.base);
  const noun = pick(sd.nouns);
  const element = Math.random() < ((DATA.affinityChance || [])[idx] || 0) ? pick(Object.keys(ELEMENTS)) : null; // elemental affinity (set bonuses)
  return {
    icon: iconFor(sd, noun, idx), element, name: buildName(r, element, noun, base, effects, trait), slot, rarity: idx, rarityName: r.name,
    description: `${/^[aeiou]/i.test(r.name) ? 'An' : 'A'} ${r.name.toLowerCase()} ${noun.toLowerCase()} ${pick(DATA.flavor)}`,
    stats: buildStats(base, effects), rules: trait ? JSON.parse(JSON.stringify(trait.rules)) : undefined, trait: trait ? trait.id : undefined,
    lines: buildLines(element, base, effects, trait), value: rnd(...r.value),
    noun, base // kept so the abilities can be rerolled later
  };
}
