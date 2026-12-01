// Question banks (JSON) and answer checking. Independent of combat.
// Each bank file: { topic, title, emoji, symbols?: ['√'], questions: [{ prompt, answer, accepted?, suffix?, display? }] }
// `symbols` makes the UI show insert-buttons (e.g. √) next to the answer box. `display` is how a numeric answer is shown when you miss it.
import { DEV } from './devtools.js';
let banks = [], pool = [], last = null, selected = 'all';
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

export function setQuestionBanks(list) {
  banks = (list || []).filter(b => b && Array.isArray(b.questions)).map(b => ({
    id: String(b.topic || b.title || 'bank'), title: b.title || String(b.topic || 'Questions'), emoji: b.emoji || '📘',
    questions: b.questions.filter(q => q && q.prompt && q.answer !== undefined).map(q => ({ symbols: b.symbols || [], ...q })) // each question knows its bank's symbol buttons
  })).filter(b => b.questions.length);
  setActiveBank(selected);
}
export const getBankList = () => banks.map(b => ({ id: b.id, title: b.title, emoji: b.emoji, count: b.questions.length }));
export const getActiveBank = () => selected;
// 'all' mixes every bank; otherwise only the bank with that id is used.
export function setActiveBank(id) {
  selected = id === 'all' || banks.some(b => b.id === id) ? id : 'all';
  pool = banks.filter(b => selected === 'all' || b.id === selected).flatMap(b => b.questions); last = null;
}
export function getRandomQuestion() {
  if (!pool.length) { const a = rnd(2, 20), b = rnd(2, 20); return { prompt: `${a} + ${b}`, answer: a + b }; }
  let q; do { q = pool[rnd(0, pool.length - 1)]; } while (q === last && pool.length > 1);
  return (last = q);
}
// Text shown in the math box: arithmetic prompts get " = ?", others can set their own `suffix` ("" for none).
export const formatQuestion = q => q.prompt + (q.suffix !== undefined ? q.suffix : ' = ?');

export const answerText = q => String(q.display !== undefined ? q.display : q.answer);

// Safe math evaluator for typed answers: numbers, + - * /, parentheses, fractions, and square roots
// ("√13", "sqrt(13)", "sqrt13"). Implicit multiplication works ("3√2" = 3 x √2). Returns NaN if it isn't valid.
function evalExpr(str) {
  const s = String(str).toLowerCase().replace(/\u2212/g, '-').replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/sqrt|root|\u221a/g, '√').replace(/\s+/g, '');
  const toks = s.match(/\d+(?:\.\d+)?|\.\d+|[√()+\-*\/]/g);
  if (!toks || toks.join('') !== s) return NaN;
  let p = 0;
  const peek = () => toks[p], isNum = t => t !== undefined && /^[\d.]/.test(t);
  const startsFactor = t => isNum(t) || t === '√' || t === '(';
  function atom() {
    const t = toks[p++];
    if (isNum(t)) return Number(t);
    if (t === '(') { const v = expr(); if (toks[p++] !== ')') return NaN; return v; }
    if (t === '√') { const v = atom(); return v >= 0 ? Math.sqrt(v) : NaN; }
    return NaN;
  }
  function factor() { if (peek() === '-') { p++; return -factor(); } if (peek() === '+') { p++; return factor(); } return atom(); }
  function term() {
    let v = factor();
    while (p < toks.length && (peek() === '*' || peek() === '/' || startsFactor(peek()))) {
      if (peek() === '*') { p++; v *= factor(); } else if (peek() === '/') { p++; v /= factor(); } else v *= factor(); // implicit multiply
    }
    return v;
  }
  function expr() { let v = term(); while (peek() === '+' || peek() === '-') { const op = toks[p++]; const r = term(); v = op === '+' ? v + r : v - r; } return v; }
  const v = expr();
  return p === toks.length && isFinite(v) ? v : NaN;
}
// Correct if the text matches an accepted answer, OR evaluates to the same number (so 1/2 = 0.5, √18 = 3√2),
// OR is a rounded or truncated decimal (1-4 places) of a non-terminating answer such as 2/3 or √13.
export function checkAnswer(q, input) {
  if (DEV.active) return true; // dev mode (js/devtools.js): any answer counts
  const t = String(input).trim().toLowerCase().replace(/\u2212/g, '-');
  if (!t) return false;
  const ok = [q.answer, ...(q.accepted || [])].map(x => String(x).trim().toLowerCase());
  if (ok.includes(t)) return true; // text answers like "yes" / "undefined"
  const n = evalExpr(t); if (isNaN(n)) return false;
  const plainDecimal = /^-?\d*\.\d+$/.test(t), places = plainDecimal ? t.split('.')[1].length : 0;
  return ok.some(x => {
    const v = evalExpr(x); if (isNaN(v)) return false;
    if (Math.abs(v - n) < 1e-9) return true;
    const terminating = Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-6;
    if (!plainDecimal || terminating || places < 1 || places > 4) return false;
    const f = 10 ** places;
    return n === Number(v.toFixed(places)) || n === Math.trunc(v * f) / f; // rounded or truncated
  });
}
