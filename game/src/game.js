"use strict";
/* Lumen Labyrinth — an original maze game.
   You are the lantern-bearer of a sunken garden. Gather the moon shards,
   open the gate, and carry the light out before the wraiths dim it.
   Pure canvas + WebAudio, no assets, no network. */

const cv = document.getElementById("game");
const ctx = cv.getContext("2d");
const W = 1280, H = 720;
const FIELD = { x: 36, y: 84, w: 876, h: 600 };
const PANEL = { x: 940, y: 84, w: 304, h: 600 };

const params = new URLSearchParams(location.search);
const SHOT = params.get("shot") || "";
const SEED0 = (parseInt(params.get("seed") || "7", 10) >>> 0) || 7;

function mulberry(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
function fmtTime(s) {
  s = Math.max(0, Math.floor(s));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}

/* ---------------- audio (synthesised, mutable) ---------------- */
const AudioBox = {
  ctx: null, on: true,
  ensure() {
    if (!this.ctx) {
      try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { this.ctx = null; }
    }
    if (this.ctx && this.ctx.state === "suspended") this.ctx.resume();
  },
  tone(freq, dur, type, vol, slideTo) {
    if (!this.on || SHOT) return;
    this.ensure();
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type || "sine"; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(vol || 0.08, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.ctx.destination);
    o.start(t); o.stop(t + dur + 0.02);
  },
  step() { this.tone(190 + Math.random() * 60, 0.05, "triangle", 0.018); },
  bump() { this.tone(90, 0.09, "square", 0.03, 60); },
  shard() { this.tone(880, 0.22, "sine", 0.07); setTimeout(() => this.tone(1318, 0.3, "sine", 0.06), 90); },
  gate() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.tone(f, 0.35, "triangle", 0.07), i * 110)); },
  hurt() { this.tone(220, 0.3, "sawtooth", 0.05, 110); },
  win() { [659, 784, 988, 1318, 1568].forEach((f, i) => setTimeout(() => this.tone(f, 0.45, "triangle", 0.08), i * 140)); },
  lose() { [392, 330, 262, 196].forEach((f, i) => setTimeout(() => this.tone(f, 0.4, "sine", 0.07), i * 160)); },
};

/* ---------------- maze generation ---------------- */
const LEVELS = [
  { name: "The Sunken Garden", cols: 15, rows: 11, shards: 3, wraiths: 1, par: 75, braid: 0.10 },
  { name: "The Hedge Cathedral", cols: 19, rows: 13, shards: 3, wraiths: 2, par: 110, braid: 0.12 },
  { name: "The Moonless Deep", cols: 23, rows: 15, shards: 4, wraiths: 3, par: 150, braid: 0.14 },
];

function genMaze(cols, rows, rng, braid) {
  // cells with walls [N,E,S,W]
  const cells = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++)
    cells.push({ x, y, walls: [true, true, true, true], seen: false });
  const at = (x, y) => (x < 0 || y < 0 || x >= cols || y >= rows) ? null : cells[y * cols + x];
  const DIRS = [[0, -1, 0], [1, 0, 1], [0, 1, 2], [-1, 0, 3]];
  const stack = [at(0, 0)]; at(0, 0).seen = true;
  while (stack.length) {
    const cur = stack[stack.length - 1];
    const opts = DIRS.filter(([dx, dy]) => { const n = at(cur.x + dx, cur.y + dy); return n && !n.seen; });
    if (!opts.length) { stack.pop(); continue; }
    const [dx, dy, w] = opts[Math.floor(rng() * opts.length)];
    const nxt = at(cur.x + dx, cur.y + dy);
    cur.walls[w] = false; nxt.walls[(w + 2) % 4] = false;
    nxt.seen = true; stack.push(nxt);
  }
  // braid: knock out some dead-end walls to make loops worth exploring
  for (const c of cells) {
    const open = c.walls.filter(w => !w).length;
    if (open === 1 && rng() < braid * 4) {
      const closed = DIRS.filter(([dx, dy, w]) => c.walls[w] && at(c.x + dx, c.y + dy));
      if (closed.length) {
        const [dx, dy, w] = closed[Math.floor(rng() * closed.length)];
        c.walls[w] = false; at(c.x + dx, c.y + dy).walls[(w + 2) % 4] = false;
      }
    }
  }
  return { cols, rows, cells, at };
}

function bfs(maze, sx, sy) {
  const dist = new Map(), prev = new Map();
  const key = (x, y) => y * maze.cols + x;
  const q = [[sx, sy]]; dist.set(key(sx, sy), 0);
  const DIRS = [[0, -1, 0], [1, 0, 1], [0, 1, 2], [-1, 0, 3]];
  while (q.length) {
    const [x, y] = q.shift();
    const c = maze.at(x, y);
    for (const [dx, dy, w] of DIRS) {
      if (c.walls[w]) continue;
      const nx = x + dx, ny = y + dy;
      if (!dist.has(key(nx, ny))) {
        dist.set(key(nx, ny), dist.get(key(x, y)) + 1);
        prev.set(key(nx, ny), [x, y]);
        q.push([nx, ny]);
      }
    }
  }
  return { dist, prev, key };
}
function pathTo(maze, sx, sy, tx, ty) {
  const { dist, prev, key } = bfs(maze, sx, sy);
  if (!dist.has(key(tx, ty))) return null;
  const path = []; let cur = [tx, ty];
  while (!(cur[0] === sx && cur[1] === sy)) { path.push(cur); cur = prev.get(key(cur[0], cur[1])); }
  path.reverse(); return path;
}

/* ---------------- game state ---------------- */
const G = {
  screen: "title", // title | play | paused | help | levelclear | win | lose
  level: 0, seed: SEED0, maze: null,
  player: null, wraiths: [], shards: [], exit: null, explored: new Set(),
  hearts: 3, shardsGot: 0, steps: 0, time: 0, totalTime: 0, totalSteps: 0,
  score: 0, banner: "", bannerT: 0, shake: 0, flash: 0, trail: [],
  fireflies: [], keys: {}, clickPath: [], dashCd: 0, invuln: 0, started: false,
  stats: { shards: 0, hits: 0, dashes: 0 },
};

function cellSize() {
  return Math.min(FIELD.w / G.maze.cols, FIELD.h / G.maze.rows);
}
function mazeOrigin() {
  const cs = cellSize();
  return { x: FIELD.x + (FIELD.w - cs * G.maze.cols) / 2, y: FIELD.y + (FIELD.h - cs * G.maze.rows) / 2, cs };
}

function startLevel(idx, keepRun) {
  const L = LEVELS[idx];
  G.level = idx;
  const rng = mulberry(G.seed * 1000 + idx * 77 + 13);
  G.maze = genMaze(L.cols, L.rows, rng, L.braid);
  const start = { x: 0, y: L.rows - 1 };
  const { dist, key } = bfs(G.maze, start.x, start.y);
  // exit = farthest cell from start
  let exit = start, best = -1;
  for (const c of G.maze.cells) {
    const d = dist.get(key(c.x, c.y)) || 0;
    if (d > best) { best = d; exit = { x: c.x, y: c.y }; }
  }
  G.exit = exit; G.exitDist = best;
  // shards at far, spread-out cells
  const far = G.maze.cells
    .filter(c => (dist.get(key(c.x, c.y)) || 0) > best * 0.35 && !(c.x === exit.x && c.y === exit.y))
    .sort((a, b) => (dist.get(key(b.x, b.y)) || 0) - (dist.get(key(a.x, a.y)) || 0));
  G.shards = [];
  for (const c of far) {
    if (G.shards.length >= L.shards) break;
    if (G.shards.every(s => Math.abs(s.x - c.x) + Math.abs(s.y - c.y) >= 5))
      G.shards.push({ x: c.x, y: c.y, got: false, phase: rng() * 6.28 });
  }
  while (G.shards.length < L.shards && far.length) {
    const c = far[Math.floor(rng() * far.length)];
    if (!G.shards.some(s => s.x === c.x && s.y === c.y))
      G.shards.push({ x: c.x, y: c.y, got: false, phase: rng() * 6.28 });
  }
  G.player = { x: start.x, y: start.y, px: start.x, py: start.y, dir: [1, 0], moving: 0, face: 1 };
  G.wraiths = [];
  const spawns = far.slice(0, 24);
  for (let i = 0; i < L.wraiths && spawns.length; i++) {
    const c = spawns[Math.floor(rng() * spawns.length)];
    G.wraiths.push({ x: c.x, y: c.y, px: c.x, py: c.y, t: rng() * 0.6, speed: 0.62 + idx * 0.07, phase: rng() * 6.28 });
  }
  G.explored = new Set(); markExplored();
  G.shardsGot = 0; G.steps = 0; G.time = 0; G.clickPath = []; G.trail = [];
  G.invuln = 0; G.dashCd = 0; G.started = false;
  if (!keepRun) { G.hearts = 3; G.totalTime = 0; G.totalSteps = 0; G.score = 0; G.stats = { shards: 0, hits: 0, dashes: 0 }; }
  G.banner = "Level " + (idx + 1) + " — " + L.name;
  G.bannerT = 2.6;
  G.screen = "play";
}

function markExplored() {
  const p = G.player;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const x = p.x + dx, y = p.y + dy;
    if (G.maze.at(x, y) && Math.abs(dx) + Math.abs(dy) <= 3) G.explored.add(y * G.maze.cols + x);
  }
}
function gateOpen() { return G.shardsGot >= G.shards.length; }

/* ---------------- movement ---------------- */
const DIRMAP = {
  ArrowUp: [0, -1, 0], KeyW: [0, -1, 0],
  ArrowRight: [1, 0, 1], KeyD: [1, 0, 1],
  ArrowDown: [0, 1, 2], KeyS: [0, 1, 2],
  ArrowLeft: [-1, 0, 3], KeyA: [-1, 0, 3],
};
let moveTimer = 0;
function tryMove(dx, dy, w) {
  const p = G.player, c = G.maze.at(p.x, p.y);
  p.dir = [dx, dy]; if (dx) p.face = dx;
  if (c.walls[w]) { AudioBox.bump(); G.shake = Math.max(G.shake, 2); return false; }
  p.x += dx; p.y += dy; G.steps++; G.totalSteps++; G.started = true;
  G.trail.push({ x: p.x, y: p.y, t: 1 });
  if (G.trail.length > 26) G.trail.shift();
  markExplored(); AudioBox.step();
  onEnterCell();
  return true;
}
function onEnterCell() {
  const p = G.player;
  for (const s of G.shards) {
    if (!s.got && s.x === p.x && s.y === p.y) {
      s.got = true; G.shardsGot++; G.stats.shards++; G.score += 150; G.flash = 0.35;
      AudioBox.shard();
      G.banner = gateOpen() ? "The gate is open — carry the light out!" :
        "Moon shard " + G.shardsGot + " of " + G.shards.length;
      G.bannerT = 2.2;
      if (gateOpen()) AudioBox.gate();
    }
  }
  if (p.x === G.exit.x && p.y === G.exit.y) {
    if (gateOpen()) levelCleared();
    else { G.banner = "Sealed. The gate wants " + G.shards.length + " moon shards."; G.bannerT = 2.2; AudioBox.bump(); }
  }
}
function levelCleared() {
  const L = LEVELS[G.level];
  const timeBonus = Math.max(0, Math.round((L.par - G.time) * 4));
  const heartBonus = G.hearts * 100;
  G.lastClear = { timeBonus, heartBonus, time: G.time, steps: G.steps, par: L.par };
  G.score += 400 + timeBonus + heartBonus;
  if (G.level >= LEVELS.length - 1) { G.screen = "win"; AudioBox.win(); }
  else { G.screen = "levelclear"; AudioBox.gate(); }
}
function hurt() {
  if (G.invuln > 0 || G.screen !== "play") return;
  G.hearts--; G.stats.hits++; G.invuln = 1.6; G.shake = 7; G.flash = -0.4;
  AudioBox.hurt();
  G.banner = G.hearts > 0 ? "A wraith dims your lantern!" : "The light goes out…";
  G.bannerT = 2.0;
  if (G.hearts <= 0) { G.screen = "lose"; AudioBox.lose(); }
}

/* ---------------- update ---------------- */
let lastTs = 0;
function update(dt, now) {
  if (G.bannerT > 0) G.bannerT -= dt;
  G.shake = Math.max(0, G.shake - dt * 26);
  G.flash *= Math.pow(0.02, dt);
  if (G.dashCd > 0) G.dashCd -= dt;
  if (G.invuln > 0) G.invuln -= dt;
  for (const t of G.trail) t.t -= dt * 0.25;
  G.trail = G.trail.filter(t => t.t > 0);
  // fireflies drift always (menu ambience too)
  if (!G.fireflies.length) {
    const rng = mulberry(99);
    for (let i = 0; i < 42; i++) G.fireflies.push({ x: rng() * W, y: rng() * H, p: rng() * 6.28, s: 0.4 + rng() });
  }
  for (const f of G.fireflies) { f.x += Math.sin(now / 1600 + f.p) * 9 * dt; f.y += Math.cos(now / 2100 + f.p) * 7 * dt; }

  if (G.screen !== "play") return;
  if (G.started) { G.time += dt; G.totalTime += dt; }

  // smooth player glide toward cell
  const p = G.player;
  const speed = 9.5;
  p.px = lerp(p.px, p.x, 1 - Math.pow(0.0001, dt * speed / 9.5));
  p.py = lerp(p.py, p.y, 1 - Math.pow(0.0001, dt * speed / 9.5));
  if (Math.abs(p.px - p.x) < 0.01) p.px = p.x;
  if (Math.abs(p.py - p.y) < 0.01) p.py = p.y;

  moveTimer -= dt;
  const dashing = (G.keys.ShiftLeft || G.keys.ShiftRight || G.keys.Space) && G.dashCd <= 0;
  const interval = dashing ? 0.085 : 0.155;
  if (moveTimer <= 0) {
    let moved = false;
    for (const code in DIRMAP) {
      if (G.keys[code]) {
        const [dx, dy, w] = DIRMAP[code];
        G.clickPath = [];
        moved = tryMove(dx, dy, w);
        if (moved && dashing) { G.stats.dashes++; }
        break;
      }
    }
    if (!moved && G.clickPath.length) {
      const [nx, ny] = G.clickPath[0];
      const dx = nx - p.x, dy = ny - p.y;
      const w = dx === 1 ? 1 : dx === -1 ? 3 : dy === 1 ? 2 : 0;
      if (tryMove(dx, dy, w)) G.clickPath.shift(); else G.clickPath = [];
      moved = true;
    }
    if (moved) moveTimer = interval;
    else if (Object.keys(DIRMAP).some(c => G.keys[c])) moveTimer = 0.12;
  }

  // wraiths hunt by BFS, a touch slower than you
  for (const wr of G.wraiths) {
    wr.px = lerp(wr.px, wr.x, 1 - Math.pow(0.001, dt));
    wr.py = lerp(wr.py, wr.y, 1 - Math.pow(0.001, dt));
    if (!G.started) continue;
    wr.t -= dt;
    if (wr.t <= 0) {
      wr.t = 1 / wr.speed * 0.42;
      const path = pathTo(G.maze, wr.x, wr.y, p.x, p.y);
      if (path && path.length) { wr.x = path[0][0]; wr.y = path[0][1]; }
    }
    if (wr.x === p.x && wr.y === p.y) hurt();
  }
}

/* ---------------- rendering ---------------- */
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function text(str, x, y, size, color, align, weight, italic) {
  ctx.font = (italic ? "italic " : "") + (weight || "") + " " + size + "px Georgia, serif";
  ctx.fillStyle = color; ctx.textAlign = align || "left"; ctx.textBaseline = "middle";
  ctx.fillText(str, x, y);
}

function drawBackground(now) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, "#12242f"); g.addColorStop(0.55, "#0c1a24"); g.addColorStop(1, "#071118");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // moon + halo
  const mg = ctx.createRadialGradient(712, 50, 6, 712, 50, 170);
  mg.addColorStop(0, "rgba(240,240,214,.5)"); mg.addColorStop(1, "rgba(240,240,214,0)");
  ctx.fillStyle = mg; ctx.fillRect(520, 0, 400, 240);
  ctx.beginPath(); ctx.arc(712, 48, 24, 0, 6.29); ctx.fillStyle = "#f2eed6"; ctx.fill();
  ctx.beginPath(); ctx.arc(703, 41, 20, 0, 6.29); ctx.fillStyle = "#12242f"; ctx.fill();
  // distant hedge silhouettes
  ctx.fillStyle = "rgba(10,26,28,.85)";
  for (let i = 0; i < 9; i++) {
    const x = i * 155 - 30, h = 46 + ((i * 37) % 30);
    ctx.beginPath(); ctx.arc(x + 70, H - 6, 86, Math.PI, 0); ctx.fill();
    ctx.fillRect(x - 16, H - h, 172, h);
  }
  // fireflies
  for (const f of G.fireflies) {
    const a = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(now / 700 + f.p * 3));
    ctx.beginPath(); ctx.arc(f.x, f.y, 1.8 * f.s, 0, 6.29);
    ctx.fillStyle = "rgba(255,214,120," + a.toFixed(3) + ")"; ctx.fill();
  }
}

function drawHeader() {
  text("LUMEN LABYRINTH", 36, 40, 30, "#f0d9a0", "left", "bold");
  text("carry the light out", 36, 66, 15, "#9db3a8", "left", "", true);
  if (G.maze && G.screen !== "title") {
    const L = LEVELS[G.level];
    text("Level " + (G.level + 1) + " · " + L.name, 1244, 40, 19, "#e8e2cf", "right", "bold");
  }
}

function drawMaze(now) {
  const { x: ox, y: oy, cs } = mazeOrigin();
  const m = G.maze;
  // garden bed
  ctx.save();
  rr(FIELD.x - 8, FIELD.y - 8, FIELD.w + 16, FIELD.h + 16, 16);
  ctx.fillStyle = "#0a1c1c"; ctx.fill();
  ctx.strokeStyle = "rgba(240,217,160,.25)"; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.clip();
  // floor tiles: mossy stone checker with per-cell variation
  const rng = mulberry(G.seed * 31 + G.level);
  const jitter = [];
  for (let i = 0; i < m.cols * m.rows; i++) jitter.push(rng());
  for (const c of m.cells) {
    const x = ox + c.x * cs, y = oy + c.y * cs;
    const j = jitter[c.y * m.cols + c.x];
    const explored = G.explored.has(c.y * m.cols + c.x);
    const base = (c.x + c.y) % 2 === 0 ? [17, 38, 36] : [13, 31, 30];
    const dim = explored ? 1 : 0.55;
    ctx.fillStyle = "rgb(" + Math.round((base[0] + j * 10) * dim) + "," +
      Math.round((base[1] + j * 12) * dim) + "," + Math.round((base[2] + j * 8) * dim) + ")";
    ctx.fillRect(x, y, cs + 0.5, cs + 0.5);
    if (explored && j > 0.72) { // tiny flowers in explored moss
      ctx.beginPath(); ctx.arc(x + cs * (0.25 + j * 0.5), y + cs * 0.72, 2.1, 0, 6.29);
      ctx.fillStyle = j > 0.88 ? "rgba(255,183,197,.8)" : "rgba(255,230,150,.75)"; ctx.fill();
    }
  }
  // breadcrumb trail of light
  for (const t of G.trail) {
    ctx.beginPath();
    ctx.arc(ox + (t.x + 0.5) * cs, oy + (t.y + 0.5) * cs, cs * 0.09 * t.t, 0, 6.29);
    ctx.fillStyle = "rgba(255,205,110," + (0.22 * t.t).toFixed(3) + ")"; ctx.fill();
  }
  // exit gate
  drawGate(ox + G.exit.x * cs, oy + G.exit.y * cs, cs, now);
  // shards
  for (const s of G.shards) if (!s.got) drawShard(ox + (s.x + 0.5) * cs, oy + (s.y + 0.5) * cs, cs, now, s.phase);
  // hedges (walls): thick rounded strokes with leaf speckle
  ctx.lineCap = "round";
  for (const c of m.cells) {
    const x = ox + c.x * cs, y = oy + c.y * cs;
    const segs = [];
    if (c.walls[0]) segs.push([x, y, x + cs, y]);
    if (c.walls[3]) segs.push([x, y, x, y + cs]);
    if (c.y === m.rows - 1 && c.walls[2]) segs.push([x, y + cs, x + cs, y + cs]);
    if (c.x === m.cols - 1 && c.walls[1]) segs.push([x + cs, y, x + cs, y + cs]);
    for (const [x1, y1, x2, y2] of segs) {
      ctx.strokeStyle = "#0e2f22"; ctx.lineWidth = cs * 0.34;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      ctx.strokeStyle = "#1e5c3e"; ctx.lineWidth = cs * 0.24;
      ctx.beginPath(); ctx.moveTo(x1, y1 - cs * 0.03); ctx.lineTo(x2, y2 - cs * 0.03); ctx.stroke();
      ctx.strokeStyle = "rgba(94,178,132,.55)"; ctx.lineWidth = cs * 0.055;
      ctx.beginPath(); ctx.moveTo(x1, y1 - cs * 0.09); ctx.lineTo(x2, y2 - cs * 0.09); ctx.stroke();
    }
  }
  // wraiths under the light, player above
  for (const wr of G.wraiths) drawWraith(ox + (wr.px + 0.5) * cs, oy + (wr.py + 0.5) * cs, cs, now, wr.phase);
  drawPlayer(ox + (G.player.px + 0.5) * cs, oy + (G.player.py + 0.5) * cs, cs, now);
  // lantern light + darkness at the edges of vision
  const px = ox + (G.player.px + 0.5) * cs, py = oy + (G.player.py + 0.5) * cs;
  const flick = 1 + Math.sin(now / 130) * 0.02 + Math.sin(now / 47) * 0.012;
  const lg = ctx.createRadialGradient(px, py, cs * 0.4, px, py, cs * 5.2 * flick);
  lg.addColorStop(0, "rgba(255,205,110,.20)");
  lg.addColorStop(0.55, "rgba(255,190,90,.06)");
  lg.addColorStop(1, "rgba(4,10,16,.42)");
  ctx.fillStyle = lg; ctx.fillRect(FIELD.x - 8, FIELD.y - 8, FIELD.w + 16, FIELD.h + 16);
  if (G.flash !== 0) {
    ctx.fillStyle = G.flash > 0 ? "rgba(255,225,150," + (G.flash * 0.5) + ")" :
      "rgba(160,30,40," + (-G.flash * 0.55) + ")";
    ctx.fillRect(FIELD.x - 8, FIELD.y - 8, FIELD.w + 16, FIELD.h + 16);
  }
  ctx.restore();
  // off-screen-ish guide: arrow toward gate when open, toward nearest shard otherwise
  drawGuideArrow(ox, oy, cs, now);
}

function drawGuideArrow(ox, oy, cs, now) {
  let target = null, label = "";
  if (gateOpen()) { target = G.exit; label = "GATE OPEN"; }
  else {
    let bd = 1e9;
    for (const s of G.shards) if (!s.got) {
      const d = Math.abs(s.x - G.player.x) + Math.abs(s.y - G.player.y);
      if (d < bd) { bd = d; target = s; }
    }
    label = "nearest shard";
  }
  if (!target) return;
  const px = ox + (G.player.px + 0.5) * cs, py = oy + (G.player.py + 0.5) * cs;
  const tx = ox + (target.x + 0.5) * cs, ty = oy + (target.y + 0.5) * cs;
  const ang = Math.atan2(ty - py, tx - px);
  const bob = Math.sin(now / 300) * 3;
  const ax = px + Math.cos(ang) * cs * 0.95, ay = py + Math.sin(ang) * cs * 0.95 - cs * 0.55 + bob * 0.4;
  ctx.save(); ctx.translate(ax, ay); ctx.rotate(ang);
  ctx.beginPath(); ctx.moveTo(11, 0); ctx.lineTo(-7, -7); ctx.lineTo(-3, 0); ctx.lineTo(-7, 7); ctx.closePath();
  ctx.fillStyle = gateOpen() ? "#ffd76e" : "rgba(190,225,255,.9)"; ctx.fill();
  ctx.restore();
  text(label, ax, ay - 20, 12.5, gateOpen() ? "#ffd76e" : "#bcd9ea", "center", "bold");
}

function drawGate(x, y, cs, now) {
  const open = gateOpen();
  const cx = x + cs / 2, cy = y + cs / 2;
  if (open) {
    const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, cs * 1.5);
    g.addColorStop(0, "rgba(255,220,130,.75)"); g.addColorStop(1, "rgba(255,220,130,0)");
    ctx.fillStyle = g; ctx.fillRect(x - cs, y - cs, cs * 3, cs * 3);
  }
  // stone arch
  ctx.strokeStyle = open ? "#e8c97a" : "#7d8b8a"; ctx.lineWidth = cs * 0.13; ctx.lineCap = "round";
  ctx.beginPath(); ctx.arc(cx, cy + cs * 0.34, cs * 0.34, Math.PI, 0); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - cs * 0.34, cy + cs * 0.34); ctx.lineTo(cx - cs * 0.34, cy + cs * 0.44);
  ctx.moveTo(cx + cs * 0.34, cy + cs * 0.34); ctx.lineTo(cx + cs * 0.34, cy + cs * 0.44);
  ctx.stroke();
  if (!open) { // bars + lock
    ctx.strokeStyle = "rgba(160,175,175,.85)"; ctx.lineWidth = cs * 0.045;
    for (const off of [-0.18, 0, 0.18]) {
      ctx.beginPath(); ctx.moveTo(cx + cs * off, cy - cs * 0.22); ctx.lineTo(cx + cs * off, cy + cs * 0.4); ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(cx, cy + cs * 0.08, cs * 0.11, 0, 6.29);
    ctx.fillStyle = "#c9a44e"; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy + cs * 0.08, cs * 0.045, 0, 6.29);
    ctx.fillStyle = "#4a3a12"; ctx.fill();
  } else {
    text("EXIT", cx, cy + cs * 0.16, Math.max(11, cs * 0.3), "#fff3cf", "center", "bold");
  }
}

function drawShard(cx, cy, cs, now, phase) {
  const bob = Math.sin(now / 420 + phase) * cs * 0.07;
  const g = ctx.createRadialGradient(cx, cy + bob, 1, cx, cy + bob, cs * 0.75);
  g.addColorStop(0, "rgba(190,225,255,.8)"); g.addColorStop(1, "rgba(190,225,255,0)");
  ctx.fillStyle = g; ctx.fillRect(cx - cs * 0.75, cy + bob - cs * 0.75, cs * 1.5, cs * 1.5);
  ctx.save(); ctx.translate(cx, cy + bob); ctx.rotate(Math.sin(now / 900 + phase) * 0.25);
  ctx.beginPath();
  ctx.moveTo(0, -cs * 0.30); ctx.lineTo(cs * 0.17, 0); ctx.lineTo(0, cs * 0.30); ctx.lineTo(-cs * 0.17, 0);
  ctx.closePath();
  const fg = ctx.createLinearGradient(0, -cs * 0.3, 0, cs * 0.3);
  fg.addColorStop(0, "#ffffff"); fg.addColorStop(0.5, "#a8d8ff"); fg.addColorStop(1, "#5e9fd8");
  ctx.fillStyle = fg; ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,.9)"; ctx.lineWidth = 1.4; ctx.stroke();
  ctx.restore();
}

function drawPlayer(cx, cy, cs, now) {
  const p = G.player;
  const bob = Math.sin(now / 240) * cs * 0.03;
  const blink = G.invuln > 0 && Math.floor(now / 110) % 2 === 0;
  ctx.save();
  if (blink) ctx.globalAlpha = 0.45;
  // shadow
  ctx.beginPath(); ctx.ellipse(cx, cy + cs * 0.38, cs * 0.26, cs * 0.09, 0, 0, 6.29);
  ctx.fillStyle = "rgba(0,0,0,.4)"; ctx.fill();
  // cloak
  const cg = ctx.createLinearGradient(cx, cy - cs * 0.42, cx, cy + cs * 0.4);
  cg.addColorStop(0, "#6b3f85"); cg.addColorStop(1, "#2e1c47");
  ctx.beginPath();
  ctx.moveTo(cx, cy - cs * 0.44 + bob);
  ctx.quadraticCurveTo(cx + cs * 0.34, cy - cs * 0.1 + bob, cx + cs * 0.27, cy + cs * 0.4);
  ctx.quadraticCurveTo(cx, cy + cs * 0.3, cx - cs * 0.27, cy + cs * 0.4);
  ctx.quadraticCurveTo(cx - cs * 0.34, cy - cs * 0.1 + bob, cx, cy - cs * 0.44 + bob);
  ctx.fillStyle = cg; ctx.fill();
  ctx.strokeStyle = "rgba(240,217,160,.5)"; ctx.lineWidth = 1.6; ctx.stroke();
  // face
  ctx.beginPath(); ctx.arc(cx, cy - cs * 0.2 + bob, cs * 0.155, 0, 6.29);
  ctx.fillStyle = "#f4e3c2"; ctx.fill();
  ctx.fillStyle = "#2c2135";
  ctx.beginPath(); ctx.arc(cx - cs * 0.055 + p.face * cs * 0.03, cy - cs * 0.21 + bob, cs * 0.022, 0, 6.29); ctx.fill();
  ctx.beginPath(); ctx.arc(cx + cs * 0.055 + p.face * cs * 0.03, cy - cs * 0.21 + bob, cs * 0.022, 0, 6.29); ctx.fill();
  // scarf
  ctx.strokeStyle = "#e8a13c"; ctx.lineWidth = cs * 0.07; ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(cx - cs * 0.13, cy - cs * 0.06 + bob);
  ctx.quadraticCurveTo(cx, cy + cs * 0.02 + bob, cx + cs * 0.13, cy - cs * 0.06 + bob);
  ctx.stroke();
  // lantern in hand
  const lx = cx + p.face * cs * 0.34, ly = cy + cs * 0.1 + bob + Math.sin(now / 300) * cs * 0.02;
  const lg = ctx.createRadialGradient(lx, ly, 1, lx, ly, cs * 0.85);
  lg.addColorStop(0, "rgba(255,214,120,.55)"); lg.addColorStop(1, "rgba(255,214,120,0)");
  ctx.fillStyle = lg; ctx.fillRect(lx - cs * 0.85, ly - cs * 0.85, cs * 1.7, cs * 1.7);
  rr(lx - cs * 0.09, ly - cs * 0.13, cs * 0.18, cs * 0.26, 3);
  ctx.fillStyle = "#2c2135"; ctx.fill();
  rr(lx - cs * 0.055, ly - cs * 0.09, cs * 0.11, cs * 0.18, 2);
  ctx.fillStyle = "#ffd76e"; ctx.fill();
  ctx.restore();
}

function drawWraith(cx, cy, cs, now, phase) {
  const bob = Math.sin(now / 380 + phase) * cs * 0.08;
  ctx.save();
  ctx.beginPath(); ctx.ellipse(cx, cy + cs * 0.4, cs * 0.24, cs * 0.08, 0, 0, 6.29);
  ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.fill();
  const g = ctx.createLinearGradient(cx, cy - cs * 0.42, cx, cy + cs * 0.42);
  g.addColorStop(0, "rgba(205,225,240,.92)"); g.addColorStop(1, "rgba(120,160,200,.25)");
  ctx.beginPath();
  ctx.moveTo(cx - cs * 0.26, cy + cs * 0.38 + bob);
  ctx.quadraticCurveTo(cx - cs * 0.3, cy - cs * 0.3 + bob, cx, cy - cs * 0.42 + bob);
  ctx.quadraticCurveTo(cx + cs * 0.3, cy - cs * 0.3 + bob, cx + cs * 0.26, cy + cs * 0.38 + bob);
  for (let i = 0; i < 4; i++) {
    const x0 = cx + cs * 0.26 - (i + 0.5) * cs * 0.13;
    ctx.quadraticCurveTo(x0, cy + cs * 0.24 + bob + Math.sin(now / 200 + phase + i) * 2, x0 - cs * 0.065, cy + cs * 0.38 + bob);
  }
  ctx.closePath(); ctx.fillStyle = g; ctx.fill();
  // hollow eyes + mouth
  ctx.fillStyle = "#0d2233";
  ctx.beginPath(); ctx.ellipse(cx - cs * 0.1, cy - cs * 0.16 + bob, cs * 0.045, cs * 0.075, 0, 0, 6.29); ctx.fill();
  ctx.beginPath(); ctx.ellipse(cx + cs * 0.1, cy - cs * 0.16 + bob, cs * 0.045, cs * 0.075, 0, 0, 6.29); ctx.fill();
  ctx.beginPath(); ctx.ellipse(cx, cy + cs * 0.02 + bob, cs * 0.05, cs * 0.08, 0, 0, 6.29); ctx.fill();
  ctx.restore();
}

function drawPanel(now) {
  const x = PANEL.x, y = PANEL.y, w = PANEL.w;
  rr(x, y, w, PANEL.h, 16);
  ctx.fillStyle = "rgba(10,24,30,.88)"; ctx.fill();
  ctx.strokeStyle = "rgba(240,217,160,.28)"; ctx.lineWidth = 1.5; ctx.stroke();
  const L = LEVELS[G.level];
  let cy = y + 36;
  text("THE RUN", x + 24, cy, 15, "#9db3a8", "left", "bold");
  // hearts
  for (let i = 0; i < 3; i++) {
    const hx = x + w - 34 - i * 30;
    ctx.save(); ctx.translate(hx, cy); ctx.scale(1, 1);
    ctx.beginPath();
    ctx.moveTo(0, 8);
    ctx.bezierCurveTo(-13, -3, -7, -13, 0, -6);
    ctx.bezierCurveTo(7, -13, 13, -3, 0, 8);
    ctx.fillStyle = i < G.hearts ? "#e4576b" : "rgba(120,130,130,.35)"; ctx.fill();
    ctx.restore();
  }
  cy += 44;
  const rows = [
    ["Time", fmtTime(G.time) + "  / par " + fmtTime(L.par)],
    ["Steps", String(G.steps)],
    ["Score", String(G.score)],
  ];
  for (const [k, v] of rows) {
    text(k, x + 24, cy, 18, "#cfe0d4", "left");
    text(v, x + w - 24, cy, 20, "#f6ecd2", "right", "bold");
    cy += 34;
  }
  // shards
  cy += 4;
  text("Moon shards", x + 24, cy, 18, "#cfe0d4", "left");
  for (let i = 0; i < G.shards.length; i++) {
    const sx = x + w - 30 - i * 34;
    ctx.save(); ctx.translate(sx, cy);
    ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(8, 0); ctx.lineTo(0, 13); ctx.lineTo(-8, 0); ctx.closePath();
    ctx.fillStyle = i < G.shardsGot ? "#a8d8ff" : "rgba(130,150,160,.3)"; ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,.65)"; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.restore();
  }
  cy += 30;
  text(gateOpen() ? "Gate open — reach the EXIT arch" :
    "Gather " + G.shards.length + " shards to open the gate",
    x + 24, cy, 15.5, gateOpen() ? "#ffd76e" : "#9db3a8", "left", "", true);
  cy += 34;
  // minimap: fills in as you explore
  text("MAP — fills as you explore", x + 24, cy, 14, "#9db3a8", "left", "bold");
  cy += 16;
  const mapW = w - 48, mapH = 252;
  const mcs = Math.min(mapW / G.maze.cols, mapH / G.maze.rows);
  const mx = x + (w - mcs * G.maze.cols) / 2, my = cy;
  rr(mx - 8, my - 8, mcs * G.maze.cols + 16, mcs * G.maze.rows + 16, 10);
  ctx.fillStyle = "rgba(6,16,20,.9)"; ctx.fill();
  ctx.strokeStyle = "rgba(157,179,168,.35)"; ctx.lineWidth = 1; ctx.stroke();
  for (const c of G.maze.cells) {
    const seen = G.explored.has(c.y * G.maze.cols + c.x);
    const px = mx + c.x * mcs, py = my + c.y * mcs;
    ctx.fillStyle = seen ? "#2c5f4c" : "rgba(40,60,58,.35)";
    ctx.fillRect(px, py, mcs, mcs);
    if (!seen) continue;
    ctx.strokeStyle = "#0f2e22"; ctx.lineWidth = Math.max(1.4, mcs * 0.16);
    ctx.beginPath();
    if (c.walls[0]) { ctx.moveTo(px, py); ctx.lineTo(px + mcs, py); }
    if (c.walls[3]) { ctx.moveTo(px, py); ctx.lineTo(px, py + mcs); }
    if (c.walls[2]) { ctx.moveTo(px, py + mcs); ctx.lineTo(px + mcs, py + mcs); }
    if (c.walls[1]) { ctx.moveTo(px + mcs, py); ctx.lineTo(px + mcs, py + mcs); }
    ctx.stroke();
  }
  // map markers
  const dot = (cx, cy2, r, color) => { ctx.beginPath(); ctx.arc(cx, cy2, r, 0, 6.29); ctx.fillStyle = color; ctx.fill(); };
  for (const s of G.shards) if (!s.got && G.explored.has(s.y * G.maze.cols + s.x))
    dot(mx + (s.x + 0.5) * mcs, my + (s.y + 0.5) * mcs, 3.4, "#a8d8ff");
  dot(mx + (G.exit.x + 0.5) * mcs, my + (G.exit.y + 0.5) * mcs, 4.6, gateOpen() ? "#ffd76e" : "#c9a44e");
  text("EXIT", mx + (G.exit.x + 0.5) * mcs, my + (G.exit.y + 0.5) * mcs - 11, 10.5,
    gateOpen() ? "#ffd76e" : "#c9a44e", "center", "bold");
  const pulse = 3.6 + Math.sin(now / 260) * 0.9;
  dot(mx + (G.player.px + 0.5) * mcs, my + (G.player.py + 0.5) * mcs, pulse, "#fff3cf");
  dot(mx + (G.player.px + 0.5) * mcs, my + (G.player.py + 0.5) * mcs, 2, "#e8a13c");
  cy = my + mcs * G.maze.rows + 34;
  // legend / controls
  const lines = [
    ["◆", "#a8d8ff", "moon shard — opens the gate"],
    ["◎", "#ffd76e", "exit arch — carry the light out"],
    ["☁", "#cde1f0", "wraith — dims your lantern"],
  ];
  for (const [glyph, color, label] of lines) {
    text(glyph, x + 30, cy, 16, color, "center", "bold");
    text(label, x + 50, cy, 14.5, "#cfe0d4", "left");
    cy += 26;
  }
  cy += 6;
  text("WASD move · click to walk · Shift dash", x + w / 2, cy, 13.5, "#8fa89b", "center");
}

function drawBanner() {
  if (G.bannerT <= 0 || !G.banner) return;
  const a = clamp(G.bannerT, 0, 1);
  ctx.save(); ctx.globalAlpha = a;
  ctx.font = "italic 21px Georgia, serif";
  const tw = ctx.measureText(G.banner).width;
  rr(FIELD.x + (FIELD.w - tw) / 2 - 22, 96, tw + 44, 40, 20);
  ctx.fillStyle = "rgba(8,18,24,.82)"; ctx.fill();
  ctx.strokeStyle = "rgba(240,217,160,.4)"; ctx.lineWidth = 1.2; ctx.stroke();
  text(G.banner, FIELD.x + FIELD.w / 2, 117, 21, "#f6ecd2", "center", "", true);
  ctx.restore();
}

function overlayPanel(title, sub) {
  ctx.fillStyle = "rgba(4,10,16,.62)"; ctx.fillRect(0, 0, W, H);
  rr(340, 150, 600, 420, 22);
  const g = ctx.createLinearGradient(0, 150, 0, 570);
  g.addColorStop(0, "rgba(16,36,44,.97)"); g.addColorStop(1, "rgba(9,22,30,.97)");
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = "rgba(240,217,160,.45)"; ctx.lineWidth = 2; ctx.stroke();
  text(title, W / 2, 216, 44, "#f0d9a0", "center", "bold");
  if (sub) text(sub, W / 2, 258, 19, "#bcd9ea", "center", "", true);
}

function button(label, cx, cy, w) {
  rr(cx - w / 2, cy - 27, w, 54, 27);
  const g = ctx.createLinearGradient(0, cy - 27, 0, cy + 27);
  g.addColorStop(0, "#f2b04e"); g.addColorStop(1, "#d97f2e");
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = "rgba(255,240,200,.8)"; ctx.lineWidth = 1.6; ctx.stroke();
  text(label, cx, cy + 1, 21, "#3a2408", "center", "bold");
  return { x: cx - w / 2, y: cy - 27, w, h: 54 };
}
let buttons = [];

function drawTitle(now) {
  // a staged maze behind the title
  drawMaze(now); drawPanel(now);
  ctx.fillStyle = "rgba(4,10,16,.55)"; ctx.fillRect(0, 0, W, H);
  text("LUMEN", W / 2, 196, 92, "#f6ecd2", "center", "bold");
  text("LABYRINTH", W / 2, 282, 92, "#f0d9a0", "center", "bold");
  text("Gather the moon shards. Open the gate. Carry the light out —", W / 2, 344, 21, "#e8e2cf", "center", "", true);
  text("before the wraiths dim your lantern.", W / 2, 374, 21, "#e8e2cf", "center", "", true);
  buttons = [button("Begin the run  ▸", W / 2, 452, 300)];
  buttons[0].action = () => { G.seed = SEED0; startLevel(0, false); };
  text("3 gardens · timed & counted · map fills as you explore", W / 2, 512, 16, "#9db3a8", "center");
  text("WASD / arrows · click a path to walk · Shift dash · H help", W / 2, 542, 15, "#8fa89b", "center");
}

function drawHelp() {
  overlayPanel("How to play", "the lantern-bearer's handbook");
  const lines = [
    "Move with WASD or the arrow keys — or click any",
    "reachable path and you will walk there.",
    "",
    "◆  Collect every moon shard to unseal the exit gate.",
    "◎  Step through the EXIT arch to clear the garden.",
    "☁  Wraiths hunt you through the hedges. A touch",
    "     dims your lantern — three touches and it dies.",
    "",
    "Shift / Space dashes. P pauses. R restarts the garden.",
    "Beat par time and keep your hearts for bonus score.",
    "The map only shows where your light has been.",
  ];
  let y = 306;
  for (const ln of lines) { text(ln, W / 2, y, 18.5, "#e8e2cf", "center"); y += 27; }
  buttons = [button("Back", W / 2, 540, 200)];
  buttons[0].action = () => { G.screen = G.helpFrom || "play"; };
}

function statGrid(rows, cy) {
  for (const [k, v] of rows) {
    text(k, W / 2 - 190, cy, 19, "#cfe0d4", "left");
    text(v, W / 2 + 190, cy, 20, "#f6ecd2", "right", "bold");
    cy += 34;
  }
  return cy;
}

function drawLevelClear() {
  drawMaze(performance.now()); drawPanel(performance.now());
  const c = G.lastClear;
  overlayPanel("Garden cleared", LEVELS[G.level].name + " is behind you");
  let y = statGrid([
    ["Time", fmtTime(c.time) + "  (par " + fmtTime(c.par) + ")"],
    ["Steps", String(c.steps)],
    ["Time bonus", "+" + c.timeBonus],
    ["Lantern bonus", "+" + c.heartBonus],
    ["Score", String(G.score)],
  ], 318);
  buttons = [button("Into " + LEVELS[G.level + 1].name + "  ▸", W / 2, y + 36, 420)];
  buttons[0].action = () => startLevel(G.level + 1, true);
}

function drawEnd(win) {
  drawMaze(performance.now()); drawPanel(performance.now());
  overlayPanel(win ? "The light is out" : "The lantern dies",
    win ? "dawn, and the garden lets you go" : "the hedges keep their secret — this time");
  let y = statGrid([
    ["Gardens cleared", win ? "3 of 3" : G.level + " of 3"],
    ["Total time", fmtTime(G.totalTime)],
    ["Total steps", String(G.totalSteps)],
    ["Moon shards", String(G.stats.shards)],
    ["Wraith touches", String(G.stats.hits)],
    ["Final score", String(G.score)],
  ], 306);
  buttons = [button("Run it again  ▸", W / 2, y + 30, 300)];
  buttons[0].action = () => { G.seed = (G.seed + 1) >>> 0; startLevel(0, false); };
}

function drawPaused() {
  drawMaze(performance.now()); drawPanel(performance.now());
  overlayPanel("Paused", "the fireflies wait with you");
  buttons = [button("Resume  ▸", W / 2, 400, 260)];
  buttons[0].action = () => { G.screen = "play"; };
  text("R restarts this garden · H help", W / 2, 470, 16, "#9db3a8", "center");
}

function render(now) {
  ctx.save();
  if (G.shake > 0) ctx.translate((Math.random() - 0.5) * G.shake, (Math.random() - 0.5) * G.shake);
  drawBackground(now);
  drawHeader();
  buttons = [];
  if (G.screen === "title") drawTitle(now);
  else if (G.screen === "help") { drawMaze(now); drawPanel(now); drawHelp(); }
  else if (G.screen === "paused") drawPaused();
  else if (G.screen === "levelclear") drawLevelClear();
  else if (G.screen === "win") drawEnd(true);
  else if (G.screen === "lose") drawEnd(false);
  else { drawMaze(now); drawPanel(now); drawBanner(); }
  ctx.restore();
}

/* ---------------- input ---------------- */
window.addEventListener("keydown", (e) => {
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) e.preventDefault();
  G.keys[e.code] = true; AudioBox.ensure();
  if (e.code === "KeyM") { AudioBox.on = !AudioBox.on; G.banner = "Sound " + (AudioBox.on ? "on" : "off"); G.bannerT = 1.4; }
  if (G.screen === "title" && (e.code === "Enter" || e.code === "Space")) { G.seed = SEED0; startLevel(0, false); }
  else if (G.screen === "play" && e.code === "KeyP") G.screen = "paused";
  else if (G.screen === "paused" && (e.code === "KeyP" || e.code === "Enter")) G.screen = "play";
  else if (e.code === "KeyH" && (G.screen === "play" || G.screen === "paused" || G.screen === "title")) {
    G.helpFrom = G.screen === "title" ? "title" : "play"; G.screen = "help";
  } else if (G.screen === "help" && (e.code === "KeyH" || e.code === "Escape" || e.code === "Enter")) {
    G.screen = G.helpFrom || "play";
  } else if (e.code === "KeyR" && ["play", "paused", "lose"].includes(G.screen)) {
    startLevel(G.level, G.level > 0);
  } else if (e.code === "Enter" && G.screen === "levelclear") startLevel(G.level + 1, true);
  else if (e.code === "Enter" && (G.screen === "win" || G.screen === "lose")) {
    G.seed = (G.seed + 1) >>> 0; startLevel(0, false);
  }
});
window.addEventListener("keyup", (e) => { G.keys[e.code] = false; });

cv.addEventListener("pointerdown", (e) => {
  AudioBox.ensure();
  const r = cv.getBoundingClientRect();
  const mx = (e.clientX - r.left) * W / r.width;
  const my = (e.clientY - r.top) * H / r.height;
  for (const b of buttons) {
    if (mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) { b.action(); return; }
  }
  if (G.screen !== "play") return;
  const { x: ox, y: oy, cs } = mazeOrigin();
  const cx = Math.floor((mx - ox) / cs), cy = Math.floor((my - oy) / cs);
  if (G.maze.at(cx, cy)) {
    const path = pathTo(G.maze, G.player.x, G.player.y, cx, cy);
    if (path && path.length) { G.clickPath = path; G.started = true; }
  }
});

/* ---------------- screenshot staging ---------------- */
function stageShot(kind) {
  G.seed = SEED0;
  if (kind === "title") {
    startLevel(0, false);
    // explore a little so the backdrop feels alive
    const path = pathTo(G.maze, G.player.x, G.player.y, G.shards[0].x, G.shards[0].y) || [];
    for (const [x, y] of path.slice(0, 9)) { G.player.x = x; G.player.y = y; markExplored(); }
    G.player.px = G.player.x; G.player.py = G.player.y;
    G.screen = "title"; G.bannerT = 0;
  } else if (kind === "play") {
    startLevel(1, false);
    G.hearts = 3; G.score = 620;
    // walk to first shard, then partway to the second: real explored map
    let path = pathTo(G.maze, G.player.x, G.player.y, G.shards[0].x, G.shards[0].y) || [];
    for (const [x, y] of path) {
      G.player.x = x; G.player.y = y; G.steps++; markExplored(); G.trail.push({ x, y, t: 0.9 });
    }
    onEnterCell();
    path = pathTo(G.maze, G.player.x, G.player.y, G.shards[1].x, G.shards[1].y) || [];
    for (const [x, y] of path.slice(0, Math.floor(path.length * 0.55))) {
      G.player.x = x; G.player.y = y; G.steps++; markExplored(); G.trail.push({ x, y, t: 0.9 });
    }
    G.player.px = G.player.x; G.player.py = G.player.y;
    // park a wraith a few cells away, in view
    const near = pathTo(G.maze, G.player.x, G.player.y, G.exit.x, G.exit.y) || [];
    if (near.length > 8 && G.wraiths[0]) {
      G.wraiths[0].x = near[8][0]; G.wraiths[0].y = near[8][1];
      G.wraiths[0].px = G.wraiths[0].x; G.wraiths[0].py = G.wraiths[0].y;
    }
    G.time = 47; G.totalTime = 47; G.started = true;
    G.banner = "Moon shard 1 of 3 — the gate still sleeps";
    G.bannerT = 9; G.flash = 0;
    G.screen = "play";
  } else if (kind === "gate") {
    startLevel(1, false);
    G.score = 1180; G.hearts = 2;
    for (const s of G.shards) {
      const path = pathTo(G.maze, G.player.x, G.player.y, s.x, s.y) || [];
      for (const [x, y] of path) { G.player.x = x; G.player.y = y; G.steps++; markExplored(); }
      onEnterCell();
    }
    const path = pathTo(G.maze, G.player.x, G.player.y, G.exit.x, G.exit.y) || [];
    for (const [x, y] of path.slice(0, Math.max(0, path.length - 3))) {
      G.player.x = x; G.player.y = y; G.steps++; markExplored(); G.trail.push({ x, y, t: 0.9 });
    }
    G.player.px = G.player.x; G.player.py = G.player.y;
    G.time = 96; G.totalTime = 96; G.started = true;
    G.banner = "The gate is open — carry the light out!";
    G.bannerT = 9; G.flash = 0;
    G.screen = "play";
  } else if (kind === "win") {
    startLevel(2, false);
    G.score = 3410; G.hearts = 2; G.totalTime = 287; G.totalSteps = 412;
    G.stats = { shards: 10, hits: 1, dashes: 23 };
    for (const s of G.shards) { s.got = true; }
    G.shardsGot = G.shards.length;
    const path = pathTo(G.maze, G.player.x, G.player.y, G.exit.x, G.exit.y) || [];
    for (const [x, y] of path) { G.player.x = x; G.player.y = y; markExplored(); }
    G.player.px = G.player.x; G.player.py = G.player.y;
    G.screen = "win"; G.bannerT = 0;
  }
}

/* ---------------- boot ---------------- */
if (SHOT) stageShot(SHOT);
else { startLevel(0, false); G.screen = "title"; G.bannerT = 0; }

function frame(ts) {
  const dt = Math.min(0.05, lastTs ? (ts - lastTs) / 1000 : 0.016);
  lastTs = ts;
  if (!SHOT) update(dt, ts);
  else { // gentle idle animation for staged shots
    for (const f of G.fireflies) { f.x += Math.sin(ts / 1600 + f.p) * 0.06; f.y += Math.cos(ts / 2100 + f.p) * 0.05; }
    if (!G.fireflies.length) update(0, ts);
  }
  render(ts);
  window.__lumen = G;
requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
