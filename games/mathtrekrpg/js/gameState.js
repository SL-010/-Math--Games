import { relicById, comboStats } from './relics.js';
// Central game state + player/inventory helpers. All tunable numbers live in CONFIG.
export const CONFIG = {
  startHp: 80, startGold: 30, startPotions: 2,
  mapLayers: 10, difficultyPerNode: 0.08,
  levels: 4, levelScaling: 0.2, // each extra level multiplies enemy stats by +20%
  defaultMissChance: { monster: 0.2, elite: 0.1, boss: 0.05 }, // used if an enemy has no missChance
  energyPerCorrect: 2, secondAnswerEnergy: 1, // base energy for a bonus question (Dueling Pistols)
  potionEnergyCost: 1, potionHeal: 15, elixirEnergy: 3,
  devMode: true, // dev shortcuts (Alt+N toggles Developer Mode). Set false for release.
  overflowThreshold: 4, streakMaxStacks: 3,
  // Elemental set bonuses: apply per element by number of equipped items with that affinity (cumulative).
  setBonuses: [
    { pieces: 2, stats: { elemDamage: 2 } },
    { pieces: 3, stats: { elemCost: 1 } },
    { pieces: 4, stats: { elemDamage: 3, energyPerCorrect: 1 } }
  ],
  relicPrice: 90, startRelicChoices: 3, eliteRelicChoices: 2, bossRelicChoices: 3, treasureRelicChance: 0.12,
  // Victory upgrades: after beating a normal or elite enemy you pick 1 of 2 random upgrades from this pool (repeats stack).
  // stats go into state.bonusStats; `heal` restores that much HP when taken (used for max health).
  monsterItemDropChance: 0.1, // basic (monster-tier) enemies sometimes drop a gear item, shown on the victory/loot screen
  victoryUpgradeChoices: 2,
  victoryUpgrades: [
    { id: 'vitality', icon: '❤️', name: 'Vitality', desc: '+10 max health.', stats: { maxHp: 10 }, heal: 10 },
    { id: 'fireball', icon: '🔥', name: 'Fireball Mastery', desc: 'Fireball deals +1 damage.', stats: { spellDmg_fireball: 1 } },
    { id: 'icebolt', icon: '❄️', name: 'Ice Bolt Mastery', desc: 'Ice Bolt deals +1 damage.', stats: { spellDmg_icebolt: 1 } },
    { id: 'arcane', icon: '🔮', name: 'Arcane Mastery', desc: 'Arcane Blast deals +4 damage.', stats: { spellDmg_arcaneblast: 4 } },
    { id: 'potion', icon: '🧪', name: 'Potent Brew', desc: 'Potions heal 4 more HP.', stats: { potionHealing: 4 } },
    { id: 'armor', icon: '🛡️', name: 'Battle Ready', desc: 'Start every combat with 5 Armor.', stats: { startArmor: 5 } }
  ],
  backpackSize: 3, // items you can carry without equipping or selling them
  potionPrice: 25, merchantMarkup: 2, restHealPercent: 0.4, restUpgrade: { spellDamage: 2 }
};
export const ELEMENTS = {
  fire: { name: 'Fire', icon: '🔥', word: 'Ember' },
  ice: { name: 'Ice', icon: '❄️', word: 'Frost' },
  arcane: { name: 'Arcane', icon: '🔮', word: 'Runic' }
};
export const SLOTS = ['weapon', 'hat', 'robe', 'shoes'];
export const state = {};

export function newRun() {
  Object.assign(state, {
    hp: CONFIG.startHp, baseMaxHp: CONFIG.startHp, gold: CONFIG.startGold,
    potions: CONFIG.startPotions, elixirs: 0, relics: [], bonusStats: {}, seenEvents: [], level: 1,
    equipment: { weapon: null, hat: null, robe: null, shoes: null }, backpack: [],
    map: null, currentNodeId: null, depth: 0
  });
}
// Elemental affinity sets: how many equipped items share each element.
export function setCounts(equipment = state.equipment) {
  const c = {};
  for (const it of Object.values(equipment)) if (it && it.element) c[it.element] = (c[it.element] || 0) + 1;
  return c;
}
function setBonusStats(counts) {
  const s = {};
  for (const [el, n] of Object.entries(counts)) for (const b of CONFIG.setBonuses) if (n >= b.pieces)
    for (const [k, v] of Object.entries(b.stats)) {
      const key = k === 'elemDamage' || k === 'elemCost' ? `${k}_${el}` : k; // per-element stats
      s[key] = (s[key] || 0) + v;
    }
  return s;
}
const SET_TEXT = {
  elemDamage: (v, e) => `+${v} ${e} spell damage`, elemCost: (v, e) => `${e} spells cost ${v} less`,
  energyPerCorrect: v => `+${v} energy per correct answer`
};
export function describeSets(equipment = state.equipment) {
  return Object.entries(setCounts(equipment)).map(([el, n]) => {
    const E = ELEMENTS[el];
    const active = CONFIG.setBonuses.filter(b => n >= b.pieces).flatMap(b => Object.entries(b.stats).map(([k, v]) => SET_TEXT[k](v, E.name)));
    return `${E.icon} ${E.name} ×${n}: ${active.length ? active.join(', ') : `no bonus yet (${CONFIG.setBonuses[0].pieces} pieces needed)`}`;
  });
}
// Sum of all stats from equipment, permanent upgrades and set bonuses.
export function getStats() {
  const s = { ...state.bonusStats };
  for (const item of Object.values(state.equipment)) {
    if (item) for (const [k, v] of Object.entries(item.stats)) s[k] = (s[k] || 0) + v;
  }
  for (const [k, v] of Object.entries(setBonusStats(setCounts()))) s[k] = (s[k] || 0) + v;
  const owned = state.relics || [];
  for (const id of owned) { const r = relicById(id); if (r) for (const [k, v] of Object.entries(r.stats)) s[k] = (s[k] || 0) + v; }
  for (const [k, v] of Object.entries(comboStats(owned))) s[k] = (s[k] || 0) + v;
  return s;
}
export const getMaxHp = () => state.baseMaxHp + (getStats().maxHp || 0);
export function heal(amount) {
  const before = state.hp;
  state.hp = Math.min(getMaxHp(), state.hp + amount);
  return state.hp - before;
}
export const addGold = n => { state.gold += n; };
// Gold earned from fights/chests/events: boosted by relics (e.g. Golden Vault 1.5x). Returns the amount actually gained.
export function gainGold(n) { const g = Math.round(n * (1 + (getStats().goldPercent || 0) / 100)); state.gold += g; return g; }
export function addRelic(id) {
  if ((state.relics = state.relics || []).includes(id)) return;
  const before = getMaxHp(); state.relics.push(id);
  const diff = getMaxHp() - before; if (diff > 0) state.hp += diff; // max-HP relics also heal that much
}
export function equipItem(item) {
  const old = state.equipment[item.slot];
  state.equipment[item.slot] = item;
  state.hp = Math.min(state.hp, getMaxHp());
  return old;
}
export function sellEquipped(slot) {
  const item = state.equipment[slot];
  if (!item) return 0;
  state.equipment[slot] = null;
  state.hp = Math.min(state.hp, getMaxHp());
  addGold(item.value);
  return item.value;
}

// Backpack: spare items kept without equipping or selling them (size = CONFIG.backpackSize). Not counted in getStats().
export const backpackFull = () => (state.backpack || []).length >= CONFIG.backpackSize;
export function storeInBackpack(item) {
  state.backpack = state.backpack || [];
  if (backpackFull()) return false;
  state.backpack.push(item); return true;
}
// Equip a stored item; whatever it replaces takes its place in the backpack.
export function equipFromBackpack(i) {
  const item = (state.backpack || [])[i]; if (!item) return null;
  const old = equipItem(item);
  if (old) state.backpack[i] = old; else state.backpack.splice(i, 1);
  return old;
}
export function sellFromBackpack(i) {
  const item = (state.backpack || [])[i]; if (!item) return 0;
  state.backpack.splice(i, 1); addGold(item.value); return item.value;
}
