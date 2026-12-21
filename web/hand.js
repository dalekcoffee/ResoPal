// The hero's "hand of cards": three Palify cards fanned like a held hand. Every few seconds a new
// card is drawn in on the right, the others shift one slot left, and the leftmost drops away.
//
// Why the pool is what it is: every card from every set below, but only its TOP printing (BEST_ART
// order, the same rule as the review screen's "Best artwork" button). Any card whose best printing
// is listed in a snapshot's `landscape` array is skipped - sideways art would be cropped on a portrait
// card. Codes come only from the committed data/pool-*.json snapshots, never typed here.
//
// The host element must have NO template children: the page renders through React, which leaves
// imperatively appended children alone only inside an element it renders empty.
// Add new sets here. A set with no data/pool-<set>.json yet (404 / bad JSON) is skipped silently.
const SETS = ['bp01', 'bp02', 'td01', 'td02', 'td03', 'td04'];
// Best-first. index.html's allBest uses the same order and the two must stay in step.
export const BEST_ART = ['SSS', 'SSP', 'TSP', 'SP', 'OSR', 'SR', 'TSR', 'RR', 'R', 'U', 'C', 'TD'];
const SLOTS = [-16, 0, 16];           // fan rotation per slot, left to right
const PIVOT = '50% 165%';             // grip point well below the cards
const EASE = 'cubic-bezier(.2,.7,.3,1)';
const MS = 1100, PAUSE = 5000;

// One entry per base card: the code of its best printing. Ties keep the earlier, and the base
// (non-variant) printing is listed first so it wins them. Unknown rarities (PR/S promos) rank last.
export function bestPerBase(d) {
  const side = new Set(d.landscape || []);
  const rank = r => { const i = BEST_ART.indexOf(r); return i < 0 ? BEST_ART.length : i; };
  const groups = new Map();
  for (const [rarity, list] of Object.entries(d.byRarity || {})) for (const c of list) {
    if (!groups.has(c.base)) groups.set(c.base, []);
    groups.get(c.base).push({ code: c.code, base: c.base, variant: !!c.variant, rarity });
  }
  const out = [];
  for (const [base, ps] of groups) {
    ps.sort((x, y) => x.variant - y.variant);
    let best = ps[0];
    for (const p of ps) if (rank(p.rarity) < rank(best.rarity)) best = p;
    if (side.has(best.code) || side.has(base)) continue;
    out.push(best.code);
  }
  return out;
}

async function loadPool() {
  const all = [];
  await Promise.all(SETS.map(async s => {
    try {
      const r = await fetch(`data/pool-${s}.json`);
      if (r.ok) all.push(...bestPerBase(await r.json()));
    } catch (e) { /* a missing snapshot just shrinks the pool */ }
  }));
  return all;
}

function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

function injectStyle() {
  if (document.getElementById('rp-hand-style')) return;
  const st = document.createElement('style'); st.id = 'rp-hand-style';
  st.textContent = '@keyframes rp-hand-sway{from{transform:rotate(-2.5deg) translateY(0)}to{transform:rotate(2.5deg) translateY(-6px)}}' +
    '.rp-hand-sway{animation:rp-hand-sway 7s ease-in-out infinite alternate}' +
    '@media (prefers-reduced-motion:reduce){.rp-hand-sway{animation:none}}';
  document.head.appendChild(st);
}

export function startHand(el) {
  let dead = false, timer = null, wrap = null, deck = [], cards = [], busy = false, pool = [];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const tf = (deg, extra = '') => `rotate(${deg}deg) ${extra}`.trim();
  const next = () => { if (!deck.length) deck = shuffle(pool.slice()); return deck.pop(); };

  // Resolve with a card element once its art has loaded; try other codes if one fails.
  async function draw() {
    for (let i = 0; i < 8 && !dead; i++) {
      const code = next();
      if (!code || cards.some(c => c.code === code)) continue;
      const img = new Image(); img.draggable = false; img.alt = '';
      img.src = `https://palify.org/cards/w512/${code}.webp`;
      img.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover';
      try { await img.decode(); } catch (e) { continue; }
      const node = document.createElement('div');
      node.style.cssText = `position:absolute;left:50%;top:18%;width:200px;height:280px;margin-left:-100px;border-radius:15px;overflow:hidden;box-shadow:0 30px 66px rgba(3,6,18,.75);border:1px solid rgba(255,255,255,.12);background:linear-gradient(150deg,#2a1832,#141a3a);transform-origin:${PIVOT};opacity:0;will-change:transform,opacity`;
      node.appendChild(img);
      return { code, node };
    }
    return null;
  }

  function place(c, slot, opacity) {
    c.node.style.transition = `transform ${MS}ms ${EASE}, opacity ${MS}ms ${EASE}`;
    c.node.style.transform = tf(SLOTS[slot], slot === 1 ? 'scale(1.04)' : '');
    c.node.style.zIndex = slot + 1;
    c.node.style.opacity = opacity;
  }

  function remove(c) {
    let done = false; const go = () => { if (!done) { done = true; c.node.remove(); } };
    c.node.addEventListener('transitionend', go, { once: true }); setTimeout(go, MS + 300);
  }

  async function cycle() {
    if (dead || busy) return;
    busy = true;
    const fresh = await draw();
    if (dead) return;
    if (fresh) {
      // Drawn in from off to the right and below, then fanned into the right slot.
      fresh.node.style.transition = 'none';
      fresh.node.style.transform = tf(38, 'translateY(60px)');
      wrap.appendChild(fresh.node); void fresh.node.offsetWidth;
      const old = cards.shift();
      cards.push(fresh);
      cards.forEach((c, i) => place(c, i, 1));
      if (reduce) { old.node.remove(); } else {
        old.node.style.transition = `transform ${MS}ms ${EASE}, opacity ${MS}ms ${EASE}`;
        old.node.style.transform = tf(-40, 'translate(-60px,140px)');
        old.node.style.opacity = 0; remove(old);
      }
    }
    busy = false;
    schedule();
  }

  function schedule() { clearTimeout(timer); if (!dead && !document.hidden) timer = setTimeout(cycle, PAUSE); }
  const onVis = () => { if (document.hidden) clearTimeout(timer); else if (!busy) schedule(); };

  (async () => {
    pool = await loadPool();
    if (dead || !pool.length) return;
    deck = shuffle(pool.slice());
    const first = [];
    for (let i = 0; i < 3; i++) { const c = await draw(); if (c) { cards.push(c); first.push(c); } }
    if (dead || cards.length < 3) { cards.forEach(c => c.node.remove()); cards = []; return; }
    injectStyle();
    wrap = document.createElement('div');
    wrap.className = 'rp-hand-sway';
    // Same grip point as the cards' pivot: top 18% of the 420px box + 165% of 280px = ~128% down.
    wrap.style.cssText = 'position:absolute;inset:0;transform-origin:50% 128%';
    el.appendChild(wrap);
    cards.forEach((c, i) => { c.node.style.transition = 'none'; wrap.appendChild(c.node); place(c, i, 0); });
    void wrap.offsetWidth;
    requestAnimationFrame(() => cards.forEach((c, i) => place(c, i, 1)));
    document.addEventListener('visibilitychange', onVis);
    schedule();
  })();

  return {
    stop() {
      dead = true; clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVis);
      if (wrap) wrap.remove();
      cards.forEach(c => c.node.remove()); cards = [];
    }
  };
}
