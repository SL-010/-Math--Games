// Pure combat rules (no DOM). Each action returns a list of events for the UI to display.
import { state, CONFIG, ELEMENTS, getStats, heal, gainGold } from './gameState.js';
import { getRandomQuestion, checkAnswer, answerText } from './questions.js';

// Statuses, triggers and modifiers from items/relics live in effects.js; this file fires triggers at the right moments.
import { fire, effectiveElement, modTotal, getStatus, setStatus, damageEnemy, STATUS_INFO } from './effects.js';

let SPELLS = [];
export const setSpells = s => { SPELLS = s; };
export const getSpells = () => SPELLS;
export const spellElement = sp => effectiveElement(sp); // may be converted by an item/relic rule
const spellCtx = (sp, el) => ({ spell: { element: el, id: sp.id, cost: sp.cost } });
export function spellCost(sp, c) {
  const st = getStats(), el = spellElement(sp);
  return Math.max(1, sp.cost - (st['cost_' + sp.id] || 0) - (st['elemCost_' + el] || 0) + (c ? modTotal('cost', c, spellCtx(sp, el)) : 0));
}
export const potionCost = () => Math.max(0, CONFIG.potionEnergyCost - (getStats().potionEnergyDiscount || 0));
// Enemy abilities (data: enemy.ability = { id, ... } in enemies.json). Logic lives here, text for the UI in interface.js.
const abilityId = c => (c.enemy.ability && c.enemy.ability.id) || '';
// Vegeta's Ki Orb: on every `every`-th turn (2, 4, 6...) an orb covers half of the math problem until you answer (drawn by interface.js).
export const orbActive = c => abilityId(c) === 'orbBlind' && !c.over && c.turn % (c.enemy.ability.every || 2) === 0;
export const stanceActive = c => abilityId(c) === 'counterStance' && c.turn % (c.enemy.ability.every || 3) === 0;
const rollHide = c => { const ps = (c.enemy.ability.primes || [2, 3, 5]).filter(p => p !== c.hide); return ps[Math.floor(Math.random() * ps.length)]; };
const halve = n => (n > 0 ? Math.max(1, Math.floor(n / 2)) : 0);
export function spellDamage(sp, c) { // c (optional) lets chain / ramp / finisher / charge / rule bonuses be previewed
  const st = getStats(), el = spellElement(sp);
  const chain = c && c.lastElement && c.lastElement !== el ? (st.chainDamage || 0) : 0;
  const ramp = c ? (c.spellsCast || 0) * (st.spellRamp || 0) : 0;
  const finisher = c && c.enemy.hp <= c.enemy.maxHp * 0.4 ? (st.finisher || 0) : 0;
  const charge = c ? getStatus(c, 'player', 'charge') : 0, mods = c ? modTotal('damage', c, spellCtx(sp, el)) : 0;
  let total = Math.max(0, sp.damage + (st.spellDamage || 0) + (st['spellDmg_' + sp.id] || 0) + (st['elemDamage_' + el] || 0) + chain + ramp + finisher + charge + mods);
  if (c && stanceActive(c) && !c.stanceSpent) total = halve(total); // Ronin Wasabi: Counter Stance
  if (c && c.hide && spellCost(sp, c) === c.hide) total = halve(total); // Prime Hatchling: Prime Hide
  return total;
}
function checkEnemyDead(c, ev) {
  if (c.enemy.hp <= 0 && !c.over) { c.over = 'win'; ev.push({ text: `🏆 ${c.enemy.name} is defeated!` }); }
  return c.over === 'win';
}
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

export function startCombat(def, depth, level = 1) {
  const scale = (1 + depth * CONFIG.difficultyPerNode) * (1 + (level - 1) * CONFIG.levelScaling);
  const hp = Math.round(def.hp * scale);
  if (def.variants && def.variants.length) { const { id, ...v } = def.variants[rnd(0, def.variants.length - 1)]; def = { ...def, ...v, variant: id }; } // random sprite set
  const [g0, g1] = def.gold || [5, 10];
  const c = {
    pstatus: {},
    enemy: { ...def, hp, maxHp: hp, damage: Math.round(def.damage * scale), weaken: 0, poison: 0, status: {}, armor: Math.round((def.armor || 0) * scale),
      missChance: def.missChance ?? CONFIG.defaultMissChance[def.tier] ?? 0.1 },
    energy: getStats().startEnergy || 0, gained: getStats().startEnergy || 0, answersGiven: 0, answered: false, question: getRandomQuestion(),
    turn: 1, marked: false, stanceSpent: false, hide: 0,
    lastElement: null, streak: 0, spellsCast: 0, over: null, goldReward: Math.round(rnd(g0, g1) * (1 + depth * 0.05) * (1 + (level - 1) * 0.5))
  };
  if (abilityId(c) === 'primeHide') c.hide = rollHide(c);
  const startArmor = getStats().startArmor || 0; // victory upgrade: Battle Ready
  if (startArmor) setStatus(c, 'player', 'armor', getStatus(c, 'player', 'armor') + startArmor);
  c.startEvents = [...(startArmor ? [{ text: `🛡️ You start the fight with ${startArmor} Armor.` }] : []), ...fire(c, 'combatStart')];
  return c;
}
// Chance the enemy's attack misses. Weak enemies miss more; a future `dodgeChance` item stat (percent) adds to it.
export const enemyMissChance = c => Math.min(0.9, c.enemy.missChance + (getStats().dodgeChance || 0) / 100);
// Weaken a spell applies (Ice Bolt's base amount plus any `weakenBonus` from gear/relics).
export const spellWeaken = sp => (sp.enemyAttackReduction ? sp.enemyAttackReduction + (getStats().weakenBonus || 0) : 0);
export function enemyDamage(c) { return Math.max(1, c.enemy.damage + (c.marked ? c.enemy.ability.bonus || 0 : 0) - c.enemy.weaken); }

// One problem per turn (more with `extraAnswers`, e.g. Dueling Pistols). After the last allowed submission the problem is locked until the next turn.
export const answersAllowed = () => 1 + (getStats().extraAnswers || 0);
export function submitAnswer(c, text) {
  if (c.over || c.answered) return [];
  const bonus = (c.answersGiven || 0) > 0; c.answersGiven = (c.answersGiven || 0) + 1; // later questions in a turn give less energy (CONFIG.secondAnswerEnergy)
  const ev = gradeAnswer(c, text, bonus);
  if (!c.over && c.answersGiven < answersAllowed()) { c.answered = false; c.question = getRandomQuestion(); } // another question this turn
  return ev;
}
function gradeAnswer(c, text, bonus) {
  c.answered = true;
  if (!checkAnswer(c.question, text)) {
    c.streak = 0;
    const marked = abilityId(c) === 'reaperMark' && !c.marked; if (marked) c.marked = true;
    const ev = [...[{ fx: 'bad', text: `❌ Wrong! The answer was ${answerText(c.question)}. No energy this turn.` }], ...(marked ? [{ text: `🗡️ Reaper's Mark! ${c.enemy.name}'s next hit deals +${c.enemy.ability.bonus} damage.` }] : []), ...fire(c, 'answerWrong')];
    checkEnemyDead(c, ev); return ev;
  }
  const st = getStats();
  let gain = (bonus ? CONFIG.secondAnswerEnergy : CONFIG.energyPerCorrect) + (st.energyPerCorrect || 0), doubled = false;
  if (Math.random() * 100 < (st.doubleEnergyChance || 0)) { gain *= 2; doubled = true; }
  const streakBonus = Math.min(c.streak, CONFIG.streakMaxStacks) * (st.streakEnergy || 0); // combo: streak
  c.streak++; gain += streakBonus; c.energy += gain; c.gained = (c.gained || 0) + gain;
  const ev = [{ fx: 'ok', text: `✅ Correct! +${gain} energy${bonus ? ' (bonus question)' : ''}${doubled ? ' (double!)' : ''}${streakBonus ? ` (🔗 streak +${streakBonus})` : ''}.`, float: `+${gain}⚡` }, ...fire(c, 'answerCorrect', { amount: gain })];
  checkEnemyDead(c, ev); return ev;
}
export function castSpell(c, id) {
  const sp = SPELLS.find(s => s.id === id);
  if (c.over || !sp || c.energy < spellCost(sp, c)) return [];
  const el = spellElement(sp), st = getStats(), cost = spellCost(sp, c);
  c.energy -= cost;
  const chained = !!(c.lastElement && c.lastElement !== el && st.chainDamage);
  const ramped = (c.spellsCast || 0) * (st.spellRamp || 0), finished = c.enemy.hp <= c.enemy.maxHp * 0.4 ? (st.finisher || 0) : 0, charged = getStatus(c, 'player', 'charge');
  const dmg = spellDamage(sp, c); c.lastElement = el; c.spellsCast = (c.spellsCast || 0) + 1;
  const braced = stanceActive(c) && !c.stanceSpent; if (braced) c.stanceSpent = true;
  setStatus(c, 'player', 'charge', 0); // charge is spent by the spell
  const { dealt, absorbed } = damageEnemy(c, dmg);
  const fxId = el === sp.element ? sp.id : (SPELLS.find(s => s.element === el && s.effect) || sp).id; // converted spells borrow that element's animation
  const conv = el !== sp.element ? ` (${(ELEMENTS[el] || {}).icon || ''} ${(ELEMENTS[el] || {}).name || el})` : '';
  const ev = [{ fx: 'hitEnemy', spell: fxId, text: `🔥 ${sp.name}${conv} hits for ${dealt} damage${absorbed ? ` (🛡️ Armor absorbed ${absorbed})` : ''}!${braced ? ' 🥷 Counter Stance halved it!' : ''}${c.hide && cost === c.hide ? ' 🐲 Prime Hide halved it!' : ''}${chained ? ' 🔗 Chain!' : ''}${ramped ? ` ☢️ Ramp +${ramped}` : ''}${finished ? ` 💀 Finisher +${finished}` : ''}${charged ? ` 🔋 Charge +${charged}` : ''}`, float: dealt ? `-${dealt}` : `🛡️${absorbed}` }];
  const weak = spellWeaken(sp);
  if (weak) {
    c.enemy.weaken += weak; ev.push({ text: `❄️ Weaken +${weak}: ${c.enemy.name}'s next attack deals ${weak} less.` });
    if (c.enemy.hp > 0) ev.push(...fire(c, 'enemyWeakened', { amount: weak }));
  }
  const inf = sp.inflict; // a status this spell applies by default (Arcane Blast: 1 Poison)
  if (inf && c.enemy.hp > 0) {
    const i = STATUS_INFO[inf.status], before = getStatus(c, 'enemy', inf.status), d = setStatus(c, 'enemy', inf.status, before + inf.amount) - before;
    if (d) ev.push({ text: `${i.icon} ${sp.name} applies ${d} ${i.name} to ${c.enemy.name}.` });
  }
  if (st.poison && c.enemy.hp > 0) { c.enemy.poison = (c.enemy.poison || 0) + st.poison; ev.push({ text: `☠️ Poisoned! (${c.enemy.poison} stack${c.enemy.poison > 1 ? 's' : ''})` }); }
  if (c.enemy.hp > 0) ev.push(...fire(c, 'spellCast', { spell: { element: el, id: sp.id, cost, damage: dmg } }));
  checkEnemyDead(c, ev);
  return ev;
}
export function usePotion(c) {
  if (c.over || state.potions < 1 || c.energy < potionCost()) return [];
  c.energy -= potionCost(); state.potions--;
  const healed = heal(CONFIG.potionHeal + (getStats().potionHealing || 0));
  return [{ fx: 'heal', text: `🧪 Potion restores ${healed} HP.`, float: `+${healed}❤️` }, ...fire(c, 'potionDrink')];
}
export function useElixir(c) {
  if (c.over || state.elixirs < 1) return [];
  state.elixirs--; c.energy += CONFIG.elixirEnergy; c.gained = (c.gained || 0) + CONFIG.elixirEnergy;
  return [{ text: `✨ Elixir grants ${CONFIG.elixirEnergy} energy.`, float: `+${CONFIG.elixirEnergy}⚡` }];
}
export function endTurn(c) {
  if (c.over) return [];
  const ev = [...fire(c, 'turnEnd')];
  if (checkEnemyDead(c, ev)) return ev;
  const reserve = getStats().overflowEnergy || 0; // combo: reserve
  if (reserve && c.energy >= CONFIG.overflowThreshold) { c.energy += reserve; ev.push({ text: `🔗 Reserve: +${reserve} energy for holding ${c.energy - reserve} unspent.` }); }
  const ps = getStatus(c, 'enemy', 'poison'); // damage-over-time ticks before the enemy acts
  if (ps > 0) {
    c.enemy.hp = Math.max(0, c.enemy.hp - ps);
    ev.push({ fx: 'hitEnemy', text: `☠️ Poison deals ${ps} damage to ${c.enemy.name}.`, float: `-${ps}` }, ...fire(c, 'poisonTick', { amount: ps }));
    if (c.enemy.hp <= 0 && !c.over) { c.over = 'win'; ev.push({ text: `🏆 ${c.enemy.name} succumbs to poison!` }); return ev; }
    if (checkEnemyDead(c, ev)) return ev;
  }
  const bs = getStatus(c, 'enemy', 'burn');
  if (bs > 0) {
    const { dealt, absorbed } = damageEnemy(c, bs); setStatus(c, 'enemy', 'burn', bs - 1); // Burn is soaked by Armor (only Poison ignores it)
    ev.push({ fx: 'hitEnemy', text: `🔥 Burn deals ${bs} damage to ${c.enemy.name}${absorbed ? ` (🛡️ Armor absorbed ${absorbed})` : ''}.`, float: dealt ? `-${dealt}` : `🛡️${absorbed}` }, ...fire(c, 'burnTick', { amount: bs }));
    if (checkEnemyDead(c, ev)) return ev;
  }
  if (abilityId(c) === 'regrowth' && c.enemy.hp < c.enemy.maxHp) { // Logarithm Lizard: heals a % of max HP each turn
    const a = c.enemy.ability, h = Math.min(c.enemy.maxHp - c.enemy.hp, Math.max(1, a.flat != null ? a.flat : Math.ceil(c.enemy.maxHp * (a.pct || 10) / 100))); c.enemy.hp += h; // `flat` = fixed HP per turn (Commander Radian), else % of max HP
    ev.push({ text: `🌿 ${a.name}: ${c.enemy.name} recovers ${h} HP.`, float: `+${h}🌿` });
  }
  const dmg0 = enemyDamage(c); c.enemy.weaken = 0;
  if (Math.random() < enemyMissChance(c)) { // the attack misses: no damage
    ev.push({ fx: 'miss', text: `💨 ${c.enemy.name} attacks... and misses!` });
    const mg = getStats().missGold || 0, bonus = mg ? gainGold(mg) : 0;
    if (bonus) ev.push({ text: `💰 Relic bonus: +${bonus} gold for the miss!`, float: `+${bonus}🪙` });
    ev.push(...fire(c, 'enemyMiss'));
    if (checkEnemyDead(c, ev)) return ev;
  } else {
    c.marked = false; // Reaper's Mark is spent when the attack lands
    if (abilityId(c) === 'burnAttack') { // Dragon Lord: an attack that doesn't miss sets you ablaze (even if Armor blocks the hit)
      const add = c.enemy.ability.amount || 5; setStatus(c, 'player', 'burn', getStatus(c, 'player', 'burn') + add);
      ev.push({ text: `🔥 ${c.enemy.name} sets you ablaze: +${add} Burn.` });
    }
    let dmg = dmg0; const armor = getStatus(c, 'player', 'armor'), absorbed = Math.min(armor, dmg);
    if (absorbed > 0) { // armor soaks damage first
      setStatus(c, 'player', 'armor', armor - absorbed); dmg -= absorbed;
      ev.push({ ...(dmg <= 0 ? { fx: 'blocked' } : {}), text: `🛡️ Armor absorbs ${absorbed} damage${dmg <= 0 ? ` — ${c.enemy.name}'s attack is blocked!` : '.'}`, float: `🛡️${absorbed}` }, ...fire(c, 'armorAbsorb', { amount: absorbed }));
      if (checkEnemyDead(c, ev)) return ev;
    }
    if (dmg > 0) {
      const hpBefore = state.hp; state.hp = Math.max(0, state.hp - dmg);
      ev.push({ fx: 'hitPlayer', text: `💥 ${c.enemy.name} attacks for ${dmg} damage!`, float: `-${dmg}` });
      if (abilityId(c) === 'lifesteal') { // Minotaurs: heal for the damage that actually reached your HP (not what Armor absorbed)
        const stolen = hpBefore - state.hp, h = Math.min(c.enemy.maxHp - c.enemy.hp, stolen); c.enemy.hp += h;
        if (h > 0) ev.push({ text: `🩸 ${c.enemy.name} drains your health and heals ${h} HP.`, float: `+${h}🩸` });
      }
      if (state.hp <= 0) { c.over = 'lose'; return ev; }
      ev.push(...fire(c, 'damageTaken', { amount: dmg }));
      if (checkEnemyDead(c, ev)) return ev;
    }
  }
  const pb = getStatus(c, 'player', 'burn'); // player Burn: damage equal to its stacks, then loses 1 stack. Armor absorbs it first.
  if (pb > 0) {
    setStatus(c, 'player', 'burn', pb - 1);
    const armor = getStatus(c, 'player', 'armor'), absorbed = Math.min(armor, pb), dmg = pb - absorbed;
    if (absorbed > 0) { setStatus(c, 'player', 'armor', armor - absorbed); ev.push({ text: `🛡️ Armor absorbs ${absorbed} Burn damage.`, float: `🛡️${absorbed}` }); }
    if (dmg > 0) {
      state.hp = Math.max(0, state.hp - dmg);
      ev.push({ fx: 'hitPlayer', text: `🔥 Burn deals ${dmg} damage to you.`, float: `-${dmg}` });
      if (state.hp <= 0) { c.over = 'lose'; return ev; }
      ev.push(...fire(c, 'damageTaken', { amount: dmg }));
      if (checkEnemyDead(c, ev)) return ev;
    }
  }
  setStatus(c, 'player', 'armor', 0); // armor is temporary
  c.turn++; c.gained = 0; c.answersGiven = 0; c.stanceSpent = false; if (abilityId(c) === 'primeHide') c.hide = rollHide(c);
  c.answered = false; c.question = getRandomQuestion();
  ev.push(...fire(c, 'turnStart'));
  checkEnemyDead(c, ev);
  return ev;
}
