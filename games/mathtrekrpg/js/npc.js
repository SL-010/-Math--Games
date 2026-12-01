// Animated NPC sprites (shop traders, event characters). Sprite data lives in data/traders.json:
//   { traders: [{ id, role: 'shop'|'event', name, quips: {greet,idle,buy,sell}, sheet: {
//       frameWidth, frameHeight, scale, fps, flip, animations: {Name:{src,frames}},
//       base: 'Idle', fidgets: [...], talk: [...], happy: [...] } }] }
// A mounted NPC loops its base animation and, every few seconds, plays a random fidget/talk animation (talking shows a quip).
let TRADERS = [];
const pick = a => a[Math.floor(Math.random() * a.length)];
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
export function setTraderData(d) {
  TRADERS = ((d && d.traders) || []).filter(t => t && t.id && t.sheet && t.sheet.animations && t.sheet.animations[t.sheet.base || 'Idle']);
}
export const getTrader = id => TRADERS.find(t => t.id === id);
export const pickShopTrader = () => { const s = TRADERS.filter(t => t.role === 'shop'); return s.length ? pick(s) : null; };

// el: element that becomes the sprite. opts: { bubble: element for speech, scale, flip, start: animation to play first, cycle: [minMs, maxMs] | false }
export function mountNpc(el, npc, opts = {}) {
  const sh = npc.sheet, scale = opts.scale || sh.scale, fw = sh.frameWidth * scale, fh = sh.frameHeight * scale, base = sh.base || 'Idle';
  const flip = opts.flip !== undefined ? opts.flip : sh.flip, bubble = opts.bubble || null;
  Object.assign(el.style, { width: fw + 'px', height: fh + 'px', backgroundRepeat: 'no-repeat', imageRendering: 'pixelated', transform: flip ? 'scaleX(-1)' : '' });
  Object.values(sh.animations).forEach(a => { new Image().src = a.src; }); // preload
  let name = base, frame = 0, tFrame = null, tCycle = null, tBubble = null;
  const draw = () => {
    const a = sh.animations[name];
    el.style.backgroundImage = `url(${a.src})`; el.style.backgroundSize = `${a.frames * fw}px ${fh}px`; el.style.backgroundPosition = `-${frame * fw}px 0`;
  };
  const stop = () => { clearInterval(tFrame); clearTimeout(tCycle); clearTimeout(tBubble); };
  const play = n => { if (!sh.animations[n]) return; name = n; frame = 0; draw(); };
  const say = (text, ms = 3200) => {
    if (!bubble || !text) return;
    bubble.textContent = text; bubble.classList.add('show');
    clearTimeout(tBubble); tBubble = setTimeout(() => bubble.classList.remove('show'), ms);
  };
  const quip = kind => { const q = (npc.quips || {})[kind]; return q && q.length ? pick(q) : ''; };
  const schedule = () => {
    if (opts.cycle === false) return;
    const [lo, hi] = opts.cycle || [4000, 7000];
    tCycle = setTimeout(() => {
      if (!el.isConnected) return stop();
      const n = pick([...(sh.fidgets || []), ...(sh.talk || [])]); if (n) { play(n); if ((sh.talk || []).includes(n)) say(quip('idle')); }
      schedule();
    }, rnd(lo, hi));
  };
  tFrame = setInterval(() => {
    if (!el.isConnected) return stop(); // scene was replaced
    if (++frame >= sh.animations[name].frames) { frame = 0; if (name !== base) name = base; } // one-shots fall back to the base loop
    draw();
  }, 1000 / (sh.fps || 8));
  play(opts.start && sh.animations[opts.start] ? opts.start : base); schedule();
  return {
    stop, say, play,
    greet: () => { play(pick(sh.talk || [base])); say(quip('greet')); },
    // kind: 'buy' | 'sell' -> happy animation + a quip
    react: kind => { play(pick(sh.happy || sh.talk || [base])); say(quip(kind)); }
  };
}
