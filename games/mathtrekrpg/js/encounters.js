// Encounter logic (no DOM): enemy picking, rewards, mystery events, merchant stock.
import { state, CONFIG, heal, gainGold, getMaxHp } from './gameState.js';
import { rollRelicChoices } from './relics.js';
import { generateItem, rerollAbilities } from './items.js';
const pick = a => a[Math.floor(Math.random() * a.length)];
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

export function pickEnemy(tier, enemies, level = 1) {
  const pool = enemies.filter(e => e.tier === tier && (e.level || 1) === level); // bosses are per level
  const normal = enemies.filter(e => e.tier !== 'boss');
  return pick(pool.length ? pool : normal.length ? normal : enemies);
}
// Treasure reward: { kind: item|gold|potion|elixir, ... }
export function rollTreasure(depth) {
  const r = Math.random();
  if (r < CONFIG.treasureRelicChance) { const [relic] = rollRelicChoices(1, state.relics); if (relic) return { kind: 'relic', relic }; }
  if (r < 0.4) return { kind: 'item', item: generateItem(depth + 2) };
  if (r < 0.7) return { kind: 'gold', amount: rnd(25, 45) + depth * 5 };
  if (r < 0.9) return { kind: 'potion', amount: rnd(1, 2) };
  return { kind: 'elixir', amount: 1 };
}
export function applyReward(rw) {
  if (rw.kind === 'gold') rw.amount = gainGold(rw.amount); // relics may boost it; the UI then shows the real amount
  if (rw.kind === 'potion') state.potions += rw.amount;
  if (rw.kind === 'elixir') state.elixirs += rw.amount;
}
// Mystery events. choices[].run(depth) -> { text, item?, fight? }; `enabled` greys a choice out.
// A `riddle` event asks a math question instead (win/lose callbacks).
const hurt = n => { state.hp = Math.max(1, state.hp - n); };
const pay = n => { state.gold -= n; };
const hasGold = n => () => state.gold >= n;
// Items that can have their abilities rerolled: equipped gear and backpack items (only items made by generateItem carry the data needed).
export function rerollTargets() {
  return [...Object.entries(state.equipment).filter(([, it]) => it && it.base).map(([slot, item]) => ({ where: 'equip', slot, item })),
    ...(state.backpack || []).map((item, index) => ({ where: 'pack', index, item })).filter(t => t.item.base)];
}
export function replaceTarget(t, item) {
  if (t.where === 'equip') state.equipment[t.slot] = item; else state.backpack[t.index] = item;
  state.hp = Math.min(state.hp, getMaxHp()); // a reroll can change max HP
}
export { rerollAbilities };
// 10% (CONFIG.monsterItemDropChance) chance that a basic enemy drops a gear item.
export const rollMonsterDrop = (depth, enemy) => (enemy && enemy.tier === 'monster' && Math.random() < CONFIG.monsterItemDropChance ? generateItem(depth) : null);
const leave = text => ({ label: 'Walk away', run: () => ({ text }) });
export const MYSTERIES = [
  { title: 'Wishing Well', text: 'A mossy well glints with coins. Toss in 10 gold for a wish?', choices: [
    { label: 'Toss 10 gold', enabled: hasGold(10), run: () => { pay(10); if (Math.random() < 0.5) { const g = gainGold(40); return { text: `The well splashes back ${g} gold!` }; } return { text: 'Only a faint echo. The coin is gone.' }; } },
    leave('You leave the well in peace.')] },
  { title: 'Cursed Idol', text: 'A golden idol hums with dark power.', choices: [
    { label: 'Take it (+45 gold, -10 HP)', run: () => { gainGold(45); hurt(10); return { text: 'The idol burns your hands, but your purse is heavier.' }; } },
    leave('Some treasures are best left alone.')] },
  { title: 'Friendly Sprite', text: 'A sprite flutters over and offers to mend you.', choices: [
    { label: 'Accept healing', run: () => ({ text: `You recover ${heal(15)} HP.` }) }] },
  { title: 'Abandoned Pack', text: 'A traveler\'s pack lies in the road.', choices: [
    { label: 'Search it', run: () => { state.potions += 2; return { text: 'Inside you find 2 health potions.' }; } }] },
  { title: 'Wandering Wizard', text: 'An old wizard offers you a gift from his satchel.', choices: [
    { label: 'Accept the gift', run: d => ({ text: 'He hands you a gleaming piece of equipment.', item: generateItem(d) }) }] },
  { title: 'The Sphinx', text: '"Answer my riddle, mortal, and claim a prize."', riddle: {
    win: d => ({ text: '"Correct," purrs the sphinx, and slides a prize toward you.', item: generateItem(d + 2) }),
    lose: () => { hurt(8); return { text: '"Wrong." Its claws rake you for 8 damage.' }; } } },
  { title: 'Traveling Alchemist', text: 'An alchemist sells an Energy Elixir for 30 gold.', choices: [
    { label: 'Buy elixir (30 gold)', enabled: hasGold(30), run: () => { pay(30); state.elixirs++; return { text: 'You pocket a bubbling Energy Elixir.' }; } },
    leave('"Your loss," shrugs the alchemist.')] },
  { title: 'Fairy Ring', text: 'Mushrooms form a glowing circle. Something stirs inside.', choices: [
    { label: 'Step inside', run: () => { if (Math.random() < 0.5) { state.baseMaxHp += 5; state.hp += 5; return { text: 'The fairies bless you: +5 max HP!' }; } hurt(6); return { text: 'Pranksters! They pinch you for 6 damage.' }; } },
    leave('You walk around the ring.')] },
  { title: 'Wandering Blacksmith', text: 'A smith offers to sharpen your focus for 40 gold: a permanent +1 spell damage.', choices: [
    { label: 'Pay 40 gold', enabled: hasGold(40), run: () => { pay(40); state.bonusStats.spellDamage = (state.bonusStats.spellDamage || 0) + 1; return { text: 'Your spells burn a little brighter. +1 spell damage.' }; } },
    leave('The smith shrugs and moves on.')] },
  { title: 'Ambush!', text: 'Bandits leap from the bushes!', choices: [
    { label: 'Stand and fight', run: () => ({ text: 'You ready your spells!', fight: true }) },
    { label: 'Pay 20 gold to slip away', enabled: hasGold(20), run: () => { pay(20); return { text: 'You toss them a purse and escape.' }; } }] },
  // Events starring Penny the Peddler (npc: id in data/traders.json). `mood: 'happy'` makes her cheer on the result screen.
  { npc: 'penny', title: "Penny's Mystery Satchel", text: 'A peddler waves you over: "Psst! Sealed satchel, 25 gold, no refunds. Could be anything!"', choices: [
    { label: 'Buy the satchel (25 gold)', enabled: hasGold(25), run: d => {
      pay(25); const r = Math.random();
      if (r < 0.45) return { text: 'Inside: a gleaming piece of equipment!', item: generateItem(d + 1), mood: 'happy' };
      if (r < 0.75) { state.potions += 2; return { text: 'Inside: two health potions. Not bad!', mood: 'happy' }; }
      state.gold += 10; return { text: 'Inside: rocks and a note reading "sorry!". Penny feels bad and refunds 10 gold.' }; } },
    leave('Penny shrugs. "Your loss, shopper."')] },
  { npc: 'penny', title: "Penny's Pop Quiz", text: '"Answer one question and the road is free. Get it right and I\'ll even pay you!"', riddle: {
    win: () => { const g = gainGold(rnd(35, 50)); state.elixirs++; return { text: `"Correct!" Penny pays you ${g} gold and tosses you an Energy Elixir.`, mood: 'happy' }; },
    lose: () => { const fee = Math.min(state.gold, 12); pay(fee); return { text: `"Wrong!" Penny charges a ${fee}-gold tutoring fee and waves you on.` }; } } },
  { npc: 'penny', title: "Penny's Broken Cart", text: "Penny's cart has a broken wheel and she looks worn out. \"A little help?\"", choices: [
    { label: 'Share a Health Potion', enabled: () => state.potions > 0, run: d => { state.potions--; return { text: '"You\'re a lifesaver!" Penny digs through her cart and hands you something.', item: generateItem(d + 1), mood: 'happy' }; } },
    { label: 'Help push the cart (-8 HP)', run: () => { hurt(8); const g = gainGold(rnd(30, 45)); return { text: `Heave! The wheel pops back on. Penny presses ${g} gold into your hand.`, mood: 'happy' }; } },
    leave('You nod politely and walk on.')] },
  // `reroll` events let you pick one of your items and reroll its abilities (UI in interface.js showMystery); `available` hides the event when it can't be used.
  { title: 'Wandering Enchanter', reroll: true, available: () => rerollTargets().length > 0,
    text: 'A hooded enchanter offers to unravel and reweave the magic on one of your items. Its abilities will change, and you may keep either version.' },
  { title: 'Lucky Find', text: 'Something shiny peeks out of the grass.', choices: [
    { label: 'Pick it up', run: () => { const g = gainGold(rnd(15, 30)); return { text: `A pouch with ${g} gold!` }; } }] }
];
// Picks an event not yet seen this run (resets once all have appeared).
export function rollMystery() {
  state.seenEvents = state.seenEvents || [];
  let pool = MYSTERIES.filter(m => !state.seenEvents.includes(m.title) && (!m.available || m.available()));
  if (!pool.length) { state.seenEvents = []; pool = MYSTERIES.filter(m => !m.available || m.available()); }
  const ev = pick(pool); state.seenEvents.push(ev.title); return ev;
}
export function makeMerchantStock(depth) {
  const [relic] = rollRelicChoices(1, state.relics);
  return {
    items: Array.from({ length: 3 }, () => { const item = generateItem(depth); return { item, price: item.value * CONFIG.merchantMarkup }; }),
    relic: relic ? { relic, price: CONFIG.relicPrice } : null
  };
}

// Victory upgrades (see CONFIG.victoryUpgrades): pick random distinct options, apply the chosen one to the run.
export function rollUpgradeChoices(n = CONFIG.victoryUpgradeChoices) {
  const pool = [...CONFIG.victoryUpgrades];
  for (let i = pool.length - 1; i > 0; i--) { const j = rnd(0, i); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  return pool.slice(0, n);
}
export function applyUpgrade(u) {
  for (const [k, v] of Object.entries(u.stats)) state.bonusStats[k] = (state.bonusStats[k] || 0) + v;
  if (u.heal) heal(u.heal);
}
// How much of this upgrade you already have (for the "so far" hint on the card).
export const upgradeOwned = u => { const [k, v] = Object.entries(u.stats)[0]; return Math.round((state.bonusStats[k] || 0) / v); };
