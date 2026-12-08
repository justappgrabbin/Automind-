import fs from 'node:fs';
import path from 'node:path';
import type {
  AiProviderId,
  CatalogAppItem,
  GitHubAppFileEntry,
  InstalledOsApp,
  OsAppCategory,
  PaperToCodeResult,
} from '../src/types/linuxvm.ts';
import { callOutboundAi } from './aiRouter.ts';
import { navigateBrowserUrl } from './browserEngine.ts';
import {
  deleteVmFile,
  executeVmCommand,
  getVmQuota,
  initVmFilesystem,
  readVmFile,
  resolveVmPath,
  sanitizeSlug,
  vmEvents,
  writeVmFile,
} from './vmEngine.ts';

const OS_APPS_REGISTRY_PATH = '/workspace/os_apps_registry.json';

export interface CatalogAppDefinition extends CatalogAppItem {
  html: string;
}

// =========================================================================
// 1. Curated Mobile-First Touch-Friendly Games & Utility Apps
// =========================================================================

const GAME_2048_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<title>2048 — LinuxVM</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  body { margin: 0; min-height: 100vh; background: #0B1120; color: #F1F5F9; font-family: system-ui, -apple-system, sans-serif; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 16px; touch-action: none; }
  .wrap { width: 100%; max-width: 390px; }
  .top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px; gap: 10px; }
  h1 { margin: 0; font-size: 28px; font-weight: 800; letter-spacing: -0.02em; }
  .scores { display: flex; gap: 8px; }
  .score-box { background: #111827; border: 1px solid #1E293B; border-radius: 10px; padding: 6px 12px; text-align: center; min-width: 72px; }
  .score-label { font-size: 10px; text-transform: uppercase; color: #94A3B8; letter-spacing: 0.06em; }
  .score-val { font-size: 18px; font-weight: 700; font-variant-numeric: tabular-nums; }
  .board { background: #111827; border: 1px solid #1E293B; border-radius: 14px; padding: 10px; display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; aspect-ratio: 1; user-select: none; }
  .cell { border-radius: 10px; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 24px; font-variant-numeric: tabular-nums; background: #0F172A; color: #F8FAFC; transition: transform 0.08s ease; }
  .c2 { background: #1E293B; color: #E2E8F0; }
  .c4 { background: #334155; color: #F8FAFC; }
  .c8 { background: #2563EB; color: #FFF; }
  .c16 { background: #1D4ED8; color: #FFF; }
  .c32 { background: #0891B2; color: #FFF; }
  .c64 { background: #0D9488; color: #FFF; }
  .c128 { background: #059669; color: #FFF; font-size: 21px; }
  .c256 { background: #D97706; color: #FFF; font-size: 21px; }
  .c512 { background: #EA580C; color: #FFF; font-size: 21px; }
  .c1024 { background: #DC2626; color: #FFF; font-size: 18px; }
  .c2048 { background: #7C3AED; color: #FFF; font-size: 18px; }
  .controls { display: flex; align-items: center; justify-content: space-between; margin-top: 14px; gap: 10px; }
  button { min-height: 44px; padding: 0 16px; border-radius: 10px; border: 1px solid #334155; background: #1E293B; color: #F8FAFC; font-weight: 600; font-size: 14px; cursor: pointer; }
  button.primary { background: #3B82F6; border-color: #3B82F6; }
  .hint { font-size: 12px; color: #94A3B8; }
  .status { margin-top: 10px; text-align: center; font-size: 13px; color: #38BDF8; min-height: 20px; }
</style>
</head>
<body>
<div class="wrap">
  <div class="top">
    <h1>2048</h1>
    <div class="scores">
      <div class="score-box"><div class="score-label">Score</div><div class="score-val" id="score">0</div></div>
      <div class="score-box"><div class="score-label">Best</div><div class="score-val" id="best">0</div></div>
    </div>
  </div>
  <div class="board" id="board"></div>
  <div class="controls">
    <span class="hint">Swipe or use Arrow keys</span>
    <button class="primary" id="newBtn">New Game</button>
  </div>
  <div class="status" id="status"></div>
</div>
<script>
let grid = [], score = 0, best = 0;
const boardEl = document.getElementById('board');
const scoreEl = document.getElementById('score');
const bestEl = document.getElementById('best');
const statusEl = document.getElementById('status');

function init() {
  grid = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  score = 0;
  statusEl.textContent = '';
  spawn(); spawn();
  render();
}

function spawn() {
  const empty = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (grid[r][c] === 0) empty.push([r, c]);
  if (!empty.length) return;
  const [r, c] = empty[Math.floor(Math.random() * empty.length)];
  grid[r][c] = Math.random() < 0.9 ? 2 : 4;
}

function slideLine(line) {
  const arr = line.filter(v => v !== 0);
  let gained = 0;
  for (let i = 0; i < arr.length - 1; i++) {
    if (arr[i] === arr[i + 1]) {
      arr[i] *= 2;
      gained += arr[i];
      arr.splice(i + 1, 1);
    }
  }
  while (arr.length < 4) arr.push(0);
  return { arr, gained };
}

function move(dir) {
  let moved = false;
  for (let i = 0; i < 4; i++) {
    let line = [];
    for (let j = 0; j < 4; j++) {
      if (dir === 'left') line.push(grid[i][j]);
      if (dir === 'right') line.push(grid[i][3 - j]);
      if (dir === 'up') line.push(grid[j][i]);
      if (dir === 'down') line.push(grid[3 - j][i]);
    }
    const { arr, gained } = slideLine(line);
    score += gained;
    for (let j = 0; j < 4; j++) {
      const prev = dir === 'left' ? grid[i][j] : dir === 'right' ? grid[i][3 - j] : dir === 'up' ? grid[j][i] : grid[3 - j][i];
      if (prev !== arr[j]) moved = true;
      if (dir === 'left') grid[i][j] = arr[j];
      if (dir === 'right') grid[i][3 - j] = arr[j];
      if (dir === 'up') grid[j][i] = arr[j];
      if (dir === 'down') grid[3 - j][i] = arr[j];
    }
  }
  if (moved) {
    if (score > best) best = score;
    spawn();
    render();
    checkState();
  }
}

function checkState() {
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
    if (grid[r][c] === 2048) { statusEl.textContent = 'You reached 2048!'; return; }
    if (grid[r][c] === 0) return;
    if (r < 3 && grid[r][c] === grid[r + 1][c]) return;
    if (c < 3 && grid[r][c] === grid[r][c + 1]) return;
  }
  statusEl.textContent = 'No moves left — tap New Game to play again.';
}

function render() {
  boardEl.innerHTML = '';
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      const v = grid[r][c];
      const div = document.createElement('div');
      div.className = 'cell' + (v ? ' c' + Math.min(v, 2048) : '');
      div.textContent = v || '';
      boardEl.appendChild(div);
    }
  }
  scoreEl.textContent = score;
  bestEl.textContent = best;
}

window.addEventListener('keydown', (e) => {
  const map = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
  if (map[e.key]) { e.preventDefault(); move(map[e.key]); }
});

let sx = 0, sy = 0;
boardEl.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
boardEl.addEventListener('touchend', (e) => {
  const dx = e.changedTouches[0].clientX - sx;
  const dy = e.changedTouches[0].clientY - sy;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
  move(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
});
document.getElementById('newBtn').addEventListener('click', init);
init();
</script>
</body>
</html>`;

const GAME_SNAKE_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<title>Snake Arcade — LinuxVM</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; background: #0B1120; color: #F1F5F9; font-family: system-ui, -apple-system, sans-serif; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 14px; touch-action: none; }
  .wrap { width: 100%; max-width: 380px; }
  .bar { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
  h1 { margin: 0; font-size: 22px; font-weight: 700; }
  .stat { font-family: ui-monospace, monospace; font-size: 14px; color: #34D399; }
  canvas { width: 100%; aspect-ratio: 1; background: #090E1A; border: 1px solid #1E293B; border-radius: 14px; display: block; }
  .dpad { margin-top: 14px; display: grid; grid-template-columns: repeat(3, 64px); justify-content: center; gap: 8px; }
  .dpad button { height: 52px; border-radius: 12px; border: 1px solid #334155; background: #111827; color: #F8FAFC; font-size: 18px; font-weight: 700; cursor: pointer; }
  .dpad button:active { background: #10B981; color: #052E16; }
  .row { display: flex; justify-content: space-between; align-items: center; margin-top: 10px; }
  .restart { min-height: 44px; padding: 0 16px; border-radius: 10px; border: none; background: #10B981; color: #042F2E; font-weight: 700; cursor: pointer; }
</style>
</head>
<body>
<div class="wrap">
  <div class="bar">
    <h1>Snake Arcade</h1>
    <div class="stat">Score: <span id="sc">0</span> · Best: <span id="hi">0</span></div>
  </div>
  <canvas id="cv" width="360" height="360"></canvas>
  <div class="row">
    <span style="font-size:12px;color:#94A3B8" id="msg">Swipe, Arrow keys, or D-pad</span>
    <button class="restart" id="btn">Restart</button>
  </div>
  <div class="dpad">
    <div></div><button data-d="up">▲</button><div></div>
    <button data-d="left">◀</button><button data-d="down">▼</button><button data-d="right">▶</button>
  </div>
</div>
<script>
const cv = document.getElementById('cv'), ctx = cv.getContext('2d');
const scEl = document.getElementById('sc'), hiEl = document.getElementById('hi'), msgEl = document.getElementById('msg');
const N = 18, S = cv.width / N;
let snake, dir, nextDir, food, score = 0, best = 0, alive = true, timer;

function reset() {
  snake = [{ x: 9, y: 9 }, { x: 8, y: 9 }, { x: 7, y: 9 }];
  dir = { x: 1, y: 0 }; nextDir = { x: 1, y: 0 };
  score = 0; alive = true;
  msgEl.textContent = 'Swipe, Arrow keys, or D-pad';
  placeFood();
  scEl.textContent = score;
  clearInterval(timer);
  timer = setInterval(tick, 125);
  draw();
}

function placeFood() {
  do {
    food = { x: Math.floor(Math.random() * N), y: Math.floor(Math.random() * N) };
  } while (snake.some(s => s.x === food.x && s.y === food.y));
}

function setDir(d) {
  if (d === 'up' && dir.y !== 1) nextDir = { x: 0, y: -1 };
  if (d === 'down' && dir.y !== -1) nextDir = { x: 0, y: 1 };
  if (d === 'left' && dir.x !== 1) nextDir = { x: -1, y: 0 };
  if (d === 'right' && dir.x !== -1) nextDir = { x: 1, y: 0 };
}

function tick() {
  if (!alive) return;
  dir = nextDir;
  const head = { x: snake[0].x + dir.x, y: snake[0].y + dir.y };
  if (head.x < 0 || head.y < 0 || head.x >= N || head.y >= N || snake.some(s => s.x === head.x && s.y === head.y)) {
    alive = false;
    msgEl.textContent = 'Game Over — tap Restart';
    draw();
    return;
  }
  snake.unshift(head);
  if (head.x === food.x && head.y === food.y) {
    score += 10;
    if (score > best) best = score;
    scEl.textContent = score; hiEl.textContent = best;
    placeFood();
  } else {
    snake.pop();
  }
  draw();
}

function draw() {
  ctx.fillStyle = '#090E1A';
  ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.strokeStyle = '#111827';
  for (let i = 0; i <= N; i++) {
    ctx.beginPath(); ctx.moveTo(i * S, 0); ctx.lineTo(i * S, cv.height); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i * S); ctx.lineTo(cv.width, i * S); ctx.stroke();
  }
  ctx.fillStyle = '#F43F5E';
  ctx.beginPath(); ctx.arc(food.x * S + S / 2, food.y * S + S / 2, S * 0.38, 0, Math.PI * 2); ctx.fill();
  snake.forEach((seg, i) => {
    ctx.fillStyle = i === 0 ? '#34D399' : '#10B981';
    ctx.fillRect(seg.x * S + 2, seg.y * S + 2, S - 4, S - 4);
  });
}

window.addEventListener('keydown', (e) => {
  const m = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
  if (m[e.key]) { e.preventDefault(); setDir(m[e.key]); }
});
document.querySelectorAll('[data-d]').forEach(b => b.addEventListener('click', () => setDir(b.dataset.d)));
let tx = 0, ty = 0;
cv.addEventListener('touchstart', e => { tx = e.touches[0].clientX; ty = e.touches[0].clientY; }, { passive: true });
cv.addEventListener('touchend', e => {
  const dx = e.changedTouches[0].clientX - tx, dy = e.changedTouches[0].clientY - ty;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 20) return;
  setDir(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
});
document.getElementById('btn').addEventListener('click', reset);
reset();
</script>
</body>
</html>`;

const GAME_BRICK_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<title>Brick Breaker — LinuxVM</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; background: #0B1120; color: #F1F5F9; font-family: system-ui, -apple-system, sans-serif; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 14px; touch-action: none; }
  .wrap { width: 100%; max-width: 400px; }
  .bar { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
  h1 { margin: 0; font-size: 20px; }
  .meta { font-family: ui-monospace, monospace; font-size: 13px; color: #38BDF8; }
  canvas { width: 100%; aspect-ratio: 4 / 5; background: #090E1A; border: 1px solid #1E293B; border-radius: 14px; display: block; }
  .foot { margin-top: 12px; display: flex; justify-content: space-between; align-items: center; }
  button { min-height: 44px; padding: 0 18px; border-radius: 10px; border: none; background: #3B82F6; color: #FFF; font-weight: 700; cursor: pointer; }
</style>
</head>
<body>
<div class="wrap">
  <div class="bar"><h1>Brick Breaker</h1><div class="meta">Score <span id="sc">0</span> · Lives <span id="lv">3</span></div></div>
  <canvas id="cv" width="360" height="450"></canvas>
  <div class="foot">
    <span style="font-size:12px;color:#94A3B8" id="st">Drag paddle or move mouse</span>
    <button id="rst">Restart</button>
  </div>
</div>
<script>
const cv = document.getElementById('cv'), ctx = cv.getContext('2d');
const scEl = document.getElementById('sc'), lvEl = document.getElementById('lv'), stEl = document.getElementById('st');
const colors = ['#F43F5E', '#F97316', '#EAB308', '#10B981', '#3B82F6'];
let paddle, ball, bricks, score, lives, running;

function reset() {
  paddle = { x: 140, w: 80, h: 12 };
  ball = { x: 180, y: 380, vx: 3.1, vy: -3.6, r: 7 };
  bricks = [];
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 6; c++) {
      bricks.push({ x: 16 + c * 55, y: 42 + r * 24, w: 48, h: 16, alive: true, color: colors[r] });
    }
  }
  score = 0; lives = 3; running = true;
  scEl.textContent = score; lvEl.textContent = lives; stEl.textContent = 'Drag paddle or move mouse';
}

function setPaddleClient(clientX) {
  const rect = cv.getBoundingClientRect();
  const rel = ((clientX - rect.left) / rect.width) * cv.width;
  paddle.x = Math.max(4, Math.min(cv.width - paddle.w - 4, rel - paddle.w / 2));
}

cv.addEventListener('mousemove', e => setPaddleClient(e.clientX));
cv.addEventListener('touchmove', e => { e.preventDefault(); setPaddleClient(e.touches[0].clientX); }, { passive: false });
cv.addEventListener('touchstart', e => setPaddleClient(e.touches[0].clientX), { passive: true });
document.getElementById('rst').addEventListener('click', reset);

function loop() {
  ctx.fillStyle = '#090E1A';
  ctx.fillRect(0, 0, cv.width, cv.height);
  if (running) {
    ball.x += ball.vx; ball.y += ball.vy;
    if (ball.x < ball.r || ball.x > cv.width - ball.r) ball.vx *= -1;
    if (ball.y < ball.r) ball.vy *= -1;
    if (ball.y + ball.r >= 412 && ball.y <= 426 && ball.x >= paddle.x && ball.x <= paddle.x + paddle.w) {
      ball.vy = -Math.abs(ball.vy);
      ball.vx = ((ball.x - (paddle.x + paddle.w / 2)) / (paddle.w / 2)) * 4.5;
    }
    if (ball.y > cv.height + 12) {
      lives--; lvEl.textContent = lives;
      if (lives <= 0) { running = false; stEl.textContent = 'Game Over — tap Restart'; }
      else { ball.x = paddle.x + paddle.w / 2; ball.y = 380; ball.vy = -3.6; }
    }
    let remaining = 0;
    for (const b of bricks) {
      if (!b.alive) continue;
      remaining++;
      if (ball.x + ball.r > b.x && ball.x - ball.r < b.x + b.w && ball.y + ball.r > b.y && ball.y - ball.r < b.y + b.h) {
        b.alive = false; ball.vy *= -1; score += 10; scEl.textContent = score;
      }
    }
    if (remaining === 0) { running = false; stEl.textContent = 'Stage Cleared!'; }
  }
  for (const b of bricks) {
    if (!b.alive) continue;
    ctx.fillStyle = b.color;
    ctx.fillRect(b.x, b.y, b.w, b.h);
  }
  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(paddle.x, 414, paddle.w, paddle.h);
  ctx.fillStyle = '#38BDF8';
  ctx.beginPath(); ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2); ctx.fill();
  requestAnimationFrame(loop);
}

reset();
loop();
</script>
</body>
</html>`;

const APP_NOTEBOOK_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Notebook Pad — LinuxVM</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; background: #0B1120; color: #F1F5F9; font-family: system-ui, -apple-system, sans-serif; display: flex; flex-direction: column; }
  header { padding: 12px 16px; background: #111827; border-bottom: 1px solid #1E293B; display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
  .tabs { display: flex; gap: 6px; }
  button { min-height: 40px; padding: 0 14px; border-radius: 10px; border: 1px solid #334155; background: #1E293B; color: #E2E8F0; font-size: 13px; font-weight: 600; cursor: pointer; }
  button.active { background: #3B82F6; border-color: #3B82F6; color: #FFF; }
  main { flex: 1; display: grid; grid-template-columns: 1fr; }
  @media (min-width: 720px) { main.split { grid-template-columns: 1fr 1fr; } }
  textarea { width: 100%; height: calc(100vh - 66px); border: none; outline: none; resize: none; background: #090E1A; color: #E2E8F0; padding: 18px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 14px; line-height: 1.65; }
  .preview { padding: 18px 22px; overflow-y: auto; height: calc(100vh - 66px); border-left: 1px solid #1E293B; line-height: 1.7; }
  .preview h1, .preview h2, .preview h3 { color: #FFF; margin-top: 1.1em; }
  .preview code { background: #1E293B; padding: 2px 6px; border-radius: 6px; font-family: ui-monospace, monospace; font-size: 0.9em; color: #93C5FD; }
  .preview pre { background: #090E1A; border: 1px solid #1E293B; padding: 12px; border-radius: 10px; overflow-x: auto; }
  .hidden { display: none; }
</style>
</head>
<body>
<header>
  <strong style="font-size:15px">Notebook Pad</strong>
  <div class="tabs">
    <button id="mEdit" class="active">Write</button>
    <button id="mPrev">Preview</button>
    <button id="mSplit">Split</button>
    <button id="btnCopy">Copy MD</button>
  </div>
</header>
<main id="main">
  <textarea id="ed"># Field Notebook

Capture quick notes, experiment logs, and formulas inside LinuxVM.

## Ideas
- Test AutoMind paper-to-code synthesis
- Build a custom canvas mini-game from the Home Screen
- Sync live edits directly to GitHub
</textarea>
  <div id="pv" class="preview hidden"></div>
</main>
<script>
const ed = document.getElementById('ed'), pv = document.getElementById('pv'), main = document.getElementById('main');
const btns = { edit: document.getElementById('mEdit'), prev: document.getElementById('mPrev'), split: document.getElementById('mSplit') };

function esc(s) { return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
function renderMd(md) {
  return md.split('\\n').map(line => {
    const t = esc(line);
    if (t.startsWith('### ')) return '<h3>' + t.slice(4) + '</h3>';
    if (t.startsWith('## ')) return '<h2>' + t.slice(3) + '</h2>';
    if (t.startsWith('# ')) return '<h1>' + t.slice(2) + '</h1>';
    if (t.startsWith('- ')) return '<div>• ' + t.slice(2) + '</div>';
    if (!t.trim()) return '<br/>';
    return '<p>' + t.replace(/\`([^\`]+)\`/g, '<code>$1</code>') + '</p>';
  }).join('');
}

function setMode(m) {
  Object.values(btns).forEach(b => b.classList.remove('active'));
  btns[m].classList.add('active');
  main.classList.toggle('split', m === 'split');
  ed.classList.toggle('hidden', m === 'prev');
  pv.classList.toggle('hidden', m === 'edit');
  pv.innerHTML = renderMd(ed.value);
}

ed.addEventListener('input', () => { pv.innerHTML = renderMd(ed.value); });
btns.edit.onclick = () => setMode('edit');
btns.prev.onclick = () => setMode('prev');
btns.split.onclick = () => setMode('split');
document.getElementById('btnCopy').onclick = () => navigator.clipboard && navigator.clipboard.writeText(ed.value);
pv.innerHTML = renderMd(ed.value);
</script>
</body>
</html>`;

const APP_TIMER_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Focus Timer — LinuxVM</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; background: #0B1120; color: #F1F5F9; font-family: system-ui, -apple-system, sans-serif; display: flex; align-items: center; justify-content: center; padding: 20px; }
  .card { width: 100%; max-width: 360px; background: #111827; border: 1px solid #1E293B; border-radius: 18px; padding: 24px; text-align: center; }
  .presets { display: flex; gap: 8px; justify-content: center; margin-bottom: 20px; }
  .presets button { min-height: 40px; padding: 0 12px; border-radius: 10px; border: 1px solid #334155; background: #0F172A; color: #CBD5E1; font-weight: 600; cursor: pointer; }
  .presets button.active { background: #3B82F6; border-color: #3B82F6; color: #FFF; }
  .clock { font-size: 64px; font-weight: 800; font-variant-numeric: tabular-nums; letter-spacing: -0.03em; margin: 12px 0 24px; }
  .actions { display: flex; gap: 10px; justify-content: center; }
  .actions button { min-height: 46px; flex: 1; border-radius: 12px; border: 1px solid #334155; background: #1E293B; color: #FFF; font-weight: 700; font-size: 15px; cursor: pointer; }
  .actions button.primary { background: #10B981; border-color: #10B981; color: #052E16; }
  .log { margin-top: 20px; text-align: left; font-size: 12px; color: #94A3B8; border-top: 1px solid #1E293B; padding-top: 12px; }
</style>
</head>
<body>
<div class="card">
  <div class="presets">
    <button data-m="25" class="active">25m Focus</button>
    <button data-m="15">15m Sprint</button>
    <button data-m="5">5m Break</button>
  </div>
  <div class="clock" id="clk">25:00</div>
  <div class="actions">
    <button class="primary" id="toggle">Start</button>
    <button id="reset">Reset</button>
  </div>
  <div class="log" id="log">Completed sessions: 0</div>
</div>
<script>
let mins = 25, secs = 25 * 60, running = false, iv = null, done = 0;
const clk = document.getElementById('clk'), tgl = document.getElementById('toggle'), log = document.getElementById('log');
function fmt(s) { return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); }
function render() { clk.textContent = fmt(secs); tgl.textContent = running ? 'Pause' : 'Start'; }
function stop() { running = false; clearInterval(iv); iv = null; render(); }
tgl.onclick = () => {
  if (running) return stop();
  running = true; render();
  iv = setInterval(() => {
    secs--;
    if (secs <= 0) {
      done++; log.textContent = 'Completed sessions: ' + done;
      secs = mins * 60; stop();
    } else render();
  }, 1000);
};
document.getElementById('reset').onclick = () => { stop(); secs = mins * 60; render(); };
document.querySelectorAll('[data-m]').forEach(b => b.onclick = () => {
  document.querySelectorAll('[data-m]').forEach(x => x.classList.remove('active'));
  b.classList.add('active');
  mins = Number(b.dataset.m); stop(); secs = mins * 60; render();
});
render();
</script>
</body>
</html>`;

const APP_GRAPHCALC_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Graph Lab — LinuxVM</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; background: #0B1120; color: #F1F5F9; font-family: system-ui, -apple-system, sans-serif; padding: 16px; display: flex; flex-direction: column; align-items: center; }
  .wrap { width: 100%; max-width: 680px; }
  .row { display: flex; gap: 8px; margin-bottom: 12px; flex-wrap: wrap; }
  input { flex: 1; min-width: 180px; min-height: 44px; padding: 0 12px; border-radius: 10px; border: 1px solid #334155; background: #111827; color: #F8FAFC; font-family: ui-monospace, monospace; font-size: 14px; }
  button { min-height: 44px; padding: 0 14px; border-radius: 10px; border: 1px solid #334155; background: #1E293B; color: #F8FAFC; font-weight: 600; cursor: pointer; }
  button.primary { background: #3B82F6; border-color: #3B82F6; }
  canvas { width: 100%; height: 340px; background: #090E1A; border: 1px solid #1E293B; border-radius: 14px; display: block; }
  .err { margin-top: 8px; font-size: 12px; color: #F87171; min-height: 18px; font-family: ui-monospace, monospace; }
</style>
</head>
<body>
<div class="wrap">
  <div class="row">
    <input id="fn" value="Math.sin(x) * 2 + Math.cos(x * 0.5)" aria-label="Function of x" />
    <button class="primary" id="plot">Plot f(x)</button>
    <button id="zin">Zoom +</button>
    <button id="zout">Zoom -</button>
  </div>
  <canvas id="cv" width="680" height="360"></canvas>
  <div class="err" id="err"></div>
</div>
<script>
const cv = document.getElementById('cv'), ctx = cv.getContext('2d');
const fnInput = document.getElementById('fn'), errEl = document.getElementById('err');
let scale = 42;

function safeEval(expr, x) {
  if (/[^0-9xX+\-*/().,\sA-Za-z_]/.test(expr)) throw new Error('Unsupported characters in expression.');
  if (/(window|document|fetch|eval|Function|constructor|proto)/i.test(expr)) throw new Error('Restricted identifier.');
  const f = new Function('x', 'with (Math) { return (' + expr + '); }');
  return f(x);
}

function draw() {
  errEl.textContent = '';
  const w = cv.width, h = cv.height, cx = w / 2, cy = h / 2;
  ctx.fillStyle = '#090E1A'; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#1E293B'; ctx.lineWidth = 1;
  for (let x = cx % scale; x < w; x += scale) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
  for (let y = cy % scale; y < h; y += scale) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
  ctx.strokeStyle = '#475569'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(0, cy); ctx.lineTo(w, cy); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx, 0); ctx.lineTo(cx, h); ctx.stroke();

  const expr = fnInput.value.trim();
  ctx.strokeStyle = '#38BDF8'; ctx.lineWidth = 2.5;
  ctx.beginPath();
  let started = false;
  try {
    for (let px = 0; px < w; px += 2) {
      const x = (px - cx) / scale;
      const y = safeEval(expr, x);
      if (typeof y !== 'number' || !Number.isFinite(y)) { started = false; continue; }
      const py = cy - y * scale;
      if (!started) { ctx.moveTo(px, py); started = true; } else ctx.lineTo(px, py);
    }
    ctx.stroke();
  } catch (e) {
    errEl.textContent = e.message || String(e);
  }
}

document.getElementById('plot').onclick = draw;
document.getElementById('zin').onclick = () => { scale = Math.min(140, scale * 1.25); draw(); };
document.getElementById('zout').onclick = () => { scale = Math.max(12, scale / 1.25); draw(); };
draw();
</script>
</body>
</html>`;

export const OS_APP_CATALOG: CatalogAppDefinition[] = [
  {
    slug: '2048',
    name: '2048',
    description: 'Touch-swipe & keyboard tile puzzle running natively inside LinuxVM.',
    category: 'game',
    icon: 'grid',
    accentColor: '#3b82f6',
    controlsHint: 'Swipe or Arrow keys',
    html: GAME_2048_HTML,
  },
  {
    slug: 'snake-arcade',
    name: 'Snake Arcade',
    description: 'Classic arcade Snake with swipe gestures and mobile D-pad controls.',
    category: 'game',
    icon: 'gamepad',
    accentColor: '#10b981',
    controlsHint: 'Swipe, D-pad, or Arrows',
    html: GAME_SNAKE_HTML,
  },
  {
    slug: 'brick-breaker',
    name: 'Brick Breaker',
    description: 'Touch-drag Breakout canvas game with multi-row neon bricks.',
    category: 'game',
    icon: 'zap',
    accentColor: '#f59e0b',
    controlsHint: 'Drag paddle on screen',
    html: GAME_BRICK_HTML,
  },
  {
    slug: 'markdown-notebook',
    name: 'Notebook Pad',
    description: 'Clean mobile-first Markdown scratchpad with live split preview.',
    category: 'app',
    icon: 'book',
    accentColor: '#0ea5e9',
    controlsHint: 'Write / Preview / Split',
    html: APP_NOTEBOOK_HTML,
  },
  {
    slug: 'focus-timer',
    name: 'Focus Timer',
    description: 'Pomodoro work & sprint timer with session counter.',
    category: 'app',
    icon: 'clock',
    accentColor: '#14b8a6',
    controlsHint: '25m / 15m / 5m presets',
    html: APP_TIMER_HTML,
  },
  {
    slug: 'graph-calc',
    name: 'Graph Lab',
    description: 'Interactive mathematical function plotter on HTML5 Canvas.',
    category: 'app',
    icon: 'chart',
    accentColor: '#8b5cf6',
    controlsHint: 'Plot f(x) & Zoom',
    html: APP_GRAPHCALC_HTML,
  },
];

// =========================================================================
// 2. Registry Persistence (/workspace/os_apps_registry.json)
// =========================================================================

function saveInstalledApps(apps: InstalledOsApp[]): void {
  writeVmFile(OS_APPS_REGISTRY_PATH, `${JSON.stringify(apps, null, 2)}\n`, 'system');
}

export function listInstalledOsApps(): InstalledOsApp[] {
  initVmFilesystem();
  const { hostPath } = resolveVmPath(OS_APPS_REGISTRY_PATH);
  if (!fs.existsSync(hostPath)) {
    // Seed 2 starter mounted apps (1 game + 1 notebook app) so Home Screen is immediately interactive
    const seeded: InstalledOsApp[] = [];
    for (const starterSlug of ['2048', 'markdown-notebook']) {
      const def = OS_APP_CATALOG.find((c) => c.slug === starterSlug);
      if (def) {
        const workspacePath = `/workspace/www/apps/${def.slug}/index.html`;
        writeVmFile(workspacePath, def.html, 'system');
        const now = new Date().toISOString();
        seeded.push({
          id: `app_${def.slug}`,
          slug: def.slug,
          name: def.name,
          description: def.description,
          category: def.category,
          icon: def.icon,
          accentColor: def.accentColor,
          entryType: 'web',
          serveUrl: `/serve/apps/${def.slug}/index.html`,
          workspacePath,
          mountedOnHome: true,
          hasWebBundle: true,
          createdAt: now,
          updatedAt: now,
        });
      }
    }
    saveInstalledApps(seeded);
    return seeded;
  }

  try {
    const raw = JSON.parse(readVmFile(OS_APPS_REGISTRY_PATH).content);
    return Array.isArray(raw) ? (raw as InstalledOsApp[]) : [];
  } catch {
    return [];
  }
}

export function listCatalogApps(): CatalogAppItem[] {
  return OS_APP_CATALOG.map(({ html: _html, ...meta }) => meta);
}

export function installCatalogApp(slug: string): { app: InstalledOsApp; apps: InstalledOsApp[] } {
  const def = OS_APP_CATALOG.find((c) => c.slug === slug);
  if (!def) {
    throw new Error(`Unknown catalog app: ${slug}`);
  }
  const apps = listInstalledOsApps();
  const workspacePath = `/workspace/www/apps/${def.slug}/index.html`;
  writeVmFile(workspacePath, def.html, 'user');
  const now = new Date().toISOString();
  const existingIdx = apps.findIndex((a) => a.slug === def.slug);
  const entry: InstalledOsApp = {
    id: `app_${def.slug}`,
    slug: def.slug,
    name: def.name,
    description: def.description,
    category: def.category,
    icon: def.icon,
    accentColor: def.accentColor,
    entryType: 'web',
    serveUrl: `/serve/apps/${def.slug}/index.html`,
    workspacePath,
    mountedOnHome: true,
    hasWebBundle: true,
    createdAt: existingIdx >= 0 ? apps[existingIdx].createdAt : now,
    updatedAt: now,
  };
  if (existingIdx >= 0) {
    apps[existingIdx] = entry;
  } else {
    apps.unshift(entry);
  }
  saveInstalledApps(apps);
  return { app: entry, apps };
}

export function toggleAppHomeMount(
  appId: string,
  mountedOnHome: boolean
): { app: InstalledOsApp; apps: InstalledOsApp[] } {
  const apps = listInstalledOsApps();
  const idx = apps.findIndex((a) => a.id === appId || a.slug === appId);
  if (idx < 0) throw new Error(`Installed app not found: ${appId}`);
  apps[idx] = {
    ...apps[idx],
    mountedOnHome,
    updatedAt: new Date().toISOString(),
  };
  saveInstalledApps(apps);
  return { app: apps[idx], apps };
}

export function uninstallOsApp(appId: string): { apps: InstalledOsApp[] } {
  const apps = listInstalledOsApps();
  const target = apps.find((a) => a.id === appId || a.slug === appId);
  if (!target) throw new Error(`Installed app not found: ${appId}`);
  const remaining = apps.filter((a) => a.id !== target.id);
  try {
    const appDir = path.posix.dirname(target.workspacePath);
    if (appDir.startsWith('/workspace/www/apps/')) {
      deleteVmFile(appDir);
    }
  } catch {
    // ignore if already removed
  }
  if (target.repoDir && target.repoDir.startsWith('/workspace/github_apps/')) {
    try {
      deleteVmFile(target.repoDir);
    } catch {
      // ignore
    }
  }
  saveInstalledApps(remaining);
  return { apps: remaining };
}

// =========================================================================
// 3. Self-Building AI App/Game Generator & Live AI App Editor
// =========================================================================

function extractHtmlFromAiResponse(raw: string): string {
  const fenced = raw.match(/```(?:html)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : raw).trim();
  const docIdx = candidate.search(/<!doctype\s+html|<html/i);
  if (docIdx >= 0) return candidate.slice(docIdx).trim();
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>LinuxVM App</title></head>
<body style="margin:0;background:#0B1120;color:#F1F5F9;font-family:system-ui;padding:16px;">
${candidate}
</body>
</html>`;
}

export async function selfBuildOsApp(params: {
  prompt: string;
  name?: string;
  category?: OsAppCategory;
  provider: AiProviderId;
  model: string;
  userApiKey?: string;
}): Promise<{ app: InstalledOsApp; apps: InstalledOsApp[] }> {
  const trimmedPrompt = params.prompt.trim();
  if (!trimmedPrompt) throw new Error('Describe the app or game you want LinuxVM to build.');

  const rawTitle =
    params.name?.trim() ||
    trimmedPrompt
      .replace(/^(build|create|make|generate)\s+(a|an|me)?\s*/i, '')
      .slice(0, 34)
      .trim() ||
    'Custom App';
  const baseSlug = sanitizeSlug(rawTitle).slice(0, 32) || 'custom-app';
  const uniqueSlug = `${baseSlug}-${Date.now().toString(36).slice(-4)}`;

  const systemInstruction = `You are LinuxVM Self-Builder, an expert mobile-first HTML5 & Canvas engineer.
Output ONLY a single, complete, self-contained HTML5 document (starting with <!doctype html>) with inline <style> and <script>.
Requirements:
- Dark slate precision theme (#0B1120 background, #111827 surfaces, #F1F5F9 text, crisp blue/emerald accents).
- Fully playable/interactive immediately on both mobile touchscreens and desktop keyboards/mouse (44px+ buttons, touch-action: none on game canvases).
- Zero external CDN dependencies so it runs reliably inside a sandboxed iframe offline.
- Do not include markdown commentary outside the HTML.`;

  const aiReply = await callOutboundAi({
    provider: params.provider,
    model: params.model,
    systemInstruction,
    prompt: `Build this complete interactive app or game:\n${trimmedPrompt}`,
    userApiKey: params.userApiKey,
  });

  const html = extractHtmlFromAiResponse(aiReply);
  const workspacePath = `/workspace/www/apps/${uniqueSlug}/index.html`;
  writeVmFile(workspacePath, html, 'ai');

  const isGame =
    params.category === 'game' ||
    /\b(game|puzzle|arcade|tetris|pong|chess|snake|minesweeper|flappy|shooter|invaders|breakout|sudoku|tic\s*tac|memory)\b/i.test(
      trimmedPrompt
    );
  const now = new Date().toISOString();
  const app: InstalledOsApp = {
    id: `app_${uniqueSlug}`,
    slug: uniqueSlug,
    name: rawTitle.charAt(0).toUpperCase() + rawTitle.slice(1),
    description: trimmedPrompt.slice(0, 140),
    category: params.category || (isGame ? 'game' : 'self-built'),
    icon: isGame ? 'gamepad' : 'sparkles',
    accentColor: isGame ? '#10b981' : '#3b82f6',
    entryType: 'web',
    serveUrl: `/serve/apps/${uniqueSlug}/index.html`,
    workspacePath,
    mountedOnHome: true,
    hasWebBundle: true,
    createdAt: now,
    updatedAt: now,
  };

  const apps = listInstalledOsApps();
  apps.unshift(app);
  saveInstalledApps(apps);
  return { app, apps };
}

export async function aiEditInstalledApp(params: {
  appId: string;
  instruction: string;
  relPath?: string;
  provider: AiProviderId;
  model: string;
  userApiKey?: string;
}): Promise<{ app: InstalledOsApp; editedPath: string; content: string }> {
  const apps = listInstalledOsApps();
  const idx = apps.findIndex((a) => a.id === params.appId || a.slug === params.appId);
  if (idx < 0) throw new Error(`App not found: ${params.appId}`);
  const app = apps[idx];

  let targetVirtPath = app.workspacePath;
  if (params.relPath && app.repoDir) {
    const cleanRel = validateRelativeRepoPath(params.relPath);
    targetVirtPath = path.posix.join(app.repoDir, cleanRel);
  }

  const currentFile = readVmFile(targetVirtPath);
  const isHtml = targetVirtPath.endsWith('.html') || targetVirtPath.endsWith('.htm');

  const systemInstruction = isHtml
    ? 'You are editing an existing self-contained HTML5 app inside LinuxVM. Return ONLY the complete updated HTML document starting with <!doctype html> with all requested changes applied. Preserve touch and desktop usability.'
    : 'You are editing an existing source file inside a LinuxVM GitHub repository. Return ONLY the complete updated file content inside a single code block or raw text without extra commentary.';

  const aiReply = await callOutboundAi({
    provider: params.provider,
    model: params.model,
    systemInstruction,
    prompt: `File path: ${targetVirtPath}\n\nInstruction: ${params.instruction}\n\nCurrent file content:\n${currentFile.content.slice(0, 28000)}`,
    userApiKey: params.userApiKey,
  });

  let updatedContent: string;
  if (isHtml) {
    updatedContent = extractHtmlFromAiResponse(aiReply);
  } else {
    const fenced = aiReply.match(/```[a-zA-Z0-9_-]*\s*([\s\S]*?)```/);
    updatedContent = (fenced ? fenced[1] : aiReply).trim() + '\n';
  }

  writeVmFile(targetVirtPath, updatedContent, 'ai');

  // If editing a GitHub repo file that is mirrored in /workspace/www/apps/<slug>, sync it live
  if (params.relPath && app.repoDir && app.hasWebBundle) {
    const cleanRel = validateRelativeRepoPath(params.relPath);
    const wwwAppDir = path.posix.dirname(app.workspacePath);
    const mirrorPath = path.posix.join(wwwAppDir, cleanRel);
    const mirrorHost = resolveVmPath(mirrorPath).hostPath;
    if (fs.existsSync(mirrorHost)) {
      writeVmFile(mirrorPath, updatedContent, 'ai');
    }
  }

  apps[idx] = { ...app, updatedAt: new Date().toISOString() };
  saveInstalledApps(apps);
  return { app: apps[idx], editedPath: targetVirtPath, content: updatedContent };
}

// =========================================================================
// 4. Read & Paper-to-Code Notebook Engine
// =========================================================================

function extractJsonObject(raw: string): Record<string, unknown> {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : raw).trim();
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) {
    throw new Error('Model response did not include a JSON object.');
  }
  return JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
}

function buildFallbackPaperDemoHtml(
  title: string,
  summary: string,
  steps: string[],
  stdout: string
): string {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${esc(title)}</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; background: #0B1120; color: #F1F5F9; font-family: system-ui, -apple-system, sans-serif; padding: 18px; line-height: 1.6; }
  .card { max-width: 720px; margin: 0 auto 14px; background: #111827; border: 1px solid #1E293B; border-radius: 14px; padding: 18px; }
  h1 { margin: 0 0 8px; font-size: 20px; }
  h2 { margin: 0 0 8px; font-size: 14px; color: #93C5FD; text-transform: uppercase; letter-spacing: 0.05em; }
  p { color: #CBD5E1; font-size: 14px; margin: 0; }
  ol { margin: 0; padding-left: 20px; color: #CBD5E1; font-size: 14px; }
  pre { background: #090E1A; border: 1px solid #1E293B; border-radius: 10px; padding: 12px; overflow-x: auto; font-size: 12px; color: #34D399; margin: 0; }
</style>
</head>
<body>
  <div class="card"><h1>${esc(title)}</h1><p>${esc(summary)}</p></div>
  <div class="card"><h2>Algorithm Breakdown</h2><ol>${steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol></div>
  <div class="card"><h2>LinuxVM Python 3 Verification Output</h2><pre>${esc(stdout || '(executed cleanly)')}</pre></div>
</body>
</html>`;
}

export async function synthesizePaperToCode(params: {
  url?: string;
  text?: string;
  title?: string;
  provider: AiProviderId;
  model: string;
  userApiKey?: string;
}): Promise<PaperToCodeResult> {
  let paperText = (params.text || '').trim();
  let paperTitle = (params.title || '').trim();
  let sourceUrl = (params.url || '').trim() || undefined;

  if (sourceUrl && !paperText) {
    const page = await navigateBrowserUrl(sourceUrl);
    paperText = page.readerText || page.rawBody;
    if (!paperTitle) paperTitle = page.title;
    sourceUrl = page.finalUrl;
  }

  if (!paperText || paperText.length < 30) {
    throw new Error('Provide a paper URL or paste at least a short abstract/method description.');
  }

  const systemInstruction = `You are a research scientist and systems engineer converting academic papers into runnable Python 3 implementations and interactive visual web demos.
Return ONLY valid JSON with these exact keys:
{
  "title": "Concise paper title (max 64 chars)",
  "summary": "2-3 sentence plain-language summary of the paper's core mechanism",
  "keyAlgorithmSteps": ["Step 1...", "Step 2...", "Step 3...", "Step 4..."],
  "pythonCode": "Complete, runnable Python 3 code using ONLY Python standard library (math, random, json, statistics, etc.) that faithfully implements the core algorithm/simulation from the paper on synthetic data and prints clear quantitative metrics.",
  "interactiveDemoHtml": "Complete self-contained mobile-first HTML5 document (<!doctype html>...) with dark slate theme (#0B1120) and interactive controls/sliders + Canvas or SVG visualization letting the user explore the paper's algorithm live."
}`;

  const raw = await callOutboundAi({
    provider: params.provider,
    model: params.model,
    systemInstruction,
    prompt: `Paper Title Hint: ${paperTitle || '(infer from text)'}\nSource URL: ${sourceUrl || 'manual notebook entry'}\n\nPaper Content:\n${paperText.slice(0, 14000)}`,
    userApiKey: params.userApiKey,
  });

  const parsed = extractJsonObject(raw);
  const finalTitle =
    (typeof parsed.title === 'string' && parsed.title.trim()) ||
    paperTitle ||
    'Research Paper Implementation';
  const summary =
    (typeof parsed.summary === 'string' && parsed.summary.trim()) ||
    'Runnable algorithm implementation synthesized from the research paper.';
  const keyAlgorithmSteps = Array.isArray(parsed.keyAlgorithmSteps)
    ? parsed.keyAlgorithmSteps.map(String).slice(0, 8)
    : ['Parse method specification', 'Run Python 3 implementation in LinuxVM'];
  const pythonCode =
    typeof parsed.pythonCode === 'string' && parsed.pythonCode.trim()
      ? parsed.pythonCode
      : `print("Paper implementation placeholder for ${finalTitle.replace(/"/g, '')}")\n`;

  const slug = `paper-${sanitizeSlug(finalTitle).slice(0, 28)}-${Date.now().toString(36).slice(-4)}`;
  const pythonPath = `/workspace/papers/${slug}/implementation.py`;
  writeVmFile(pythonPath, pythonCode, 'ai');

  // Execute the generated Python implementation inside the real LinuxVM
  const execRes = await executeVmCommand(`python3 ${pythonPath}`, '/workspace');

  const rawDemoHtml =
    typeof parsed.interactiveDemoHtml === 'string' &&
    parsed.interactiveDemoHtml.includes('<html')
      ? parsed.interactiveDemoHtml
      : buildFallbackPaperDemoHtml(
          finalTitle,
          summary,
          keyAlgorithmSteps,
          execRes.stdout || execRes.stderr
        );

  const demoPath = `/workspace/www/apps/${slug}/index.html`;
  writeVmFile(demoPath, rawDemoHtml, 'ai');

  const now = new Date().toISOString();
  const app: InstalledOsApp = {
    id: `app_${slug}`,
    slug,
    name: finalTitle.slice(0, 40),
    description: summary.slice(0, 140),
    category: 'paper',
    icon: 'flask',
    accentColor: '#8b5cf6',
    entryType: 'paper_code',
    serveUrl: `/serve/apps/${slug}/index.html`,
    workspacePath: demoPath,
    mountedOnHome: true,
    hasWebBundle: true,
    paperUrl: sourceUrl,
    pythonPath,
    createdAt: now,
    updatedAt: now,
  };

  const apps = listInstalledOsApps();
  apps.unshift(app);
  saveInstalledApps(apps);

  return {
    title: finalTitle,
    slug,
    sourceUrl,
    summary,
    keyAlgorithmSteps,
    pythonPath,
    pythonCode,
    executionStdout: execRes.stdout,
    executionStderr: execRes.stderr,
    executionExitCode: execRes.exitCode,
    app,
  };
}

// =========================================================================
// 5. Install Apps & Edit Apps Directly From GitHub
// =========================================================================

function parseGitHubRepoSpec(raw: string): { owner: string; repo: string; full: string } {
  const cleaned = raw
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');
  const parts = cleaned.split('/');
  if (parts.length !== 2) {
    throw new Error('GitHub repository must be in owner/repo format (e.g. zjunlp/AutoMind).');
  }
  const [owner, repo] = parts;
  if (!/^[a-zA-Z0-9._-]{1,100}$/.test(owner) || !/^[a-zA-Z0-9._-]{1,100}$/.test(repo)) {
    throw new Error('Invalid GitHub owner or repository name.');
  }
  return { owner, repo, full: `${owner}/${repo}` };
}

function validateRelativeRepoPath(relPath: string): string {
  const norm = path.posix.normalize(relPath.replace(/\\/g, '/').replace(/^\/+/, ''));
  if (!norm || norm === '.' || norm.startsWith('..') || norm.includes('/../') || norm.includes('\0')) {
    throw new Error(`Invalid repository file path: ${relPath}`);
  }
  return norm;
}

function copyWebAssetsFromRepo(repoHostDir: string, webEntrySubdir: string, destWwwVirtDir: string): void {
  const sourceHostDir = webEntrySubdir ? path.join(repoHostDir, webEntrySubdir) : repoHostDir;
  const { hostPath: destHostDir } = resolveVmPath(destWwwVirtDir);
  fs.mkdirSync(destHostDir, { recursive: true });

  let copiedFiles = 0;
  function walk(srcDir: string, dstDir: string, depth: number) {
    if (depth > 4 || copiedFiles > 120) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(srcDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name === '.git' || entry.name === 'node_modules' || entry.isSymbolicLink()) continue;
      const srcPath = path.join(srcDir, entry.name);
      const dstPath = path.join(dstDir, entry.name);
      if (entry.isDirectory()) {
        fs.mkdirSync(dstPath, { recursive: true });
        walk(srcPath, dstPath, depth + 1);
      } else if (entry.isFile()) {
        const stat = fs.statSync(srcPath);
        if (stat.size <= 1024 * 1024) {
          fs.copyFileSync(srcPath, dstPath);
          copiedFiles++;
        }
      }
    }
  }
  walk(sourceHostDir, destHostDir, 0);
}

function buildGitHubRepoLauncherHtml(repoFull: string, branch: string, files: GitHubAppFileEntry[], readmeSnippet: string): string {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const fileList = files
    .filter((f) => f.type === 'file')
    .slice(0, 24)
    .map((f) => `<li><code>${esc(f.path)}</code></li>`)
    .join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${esc(repoFull)} — LinuxVM</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; background: #0B1120; color: #F1F5F9; font-family: system-ui, -apple-system, sans-serif; padding: 18px; line-height: 1.6; }
  .card { max-width: 720px; margin: 0 auto 14px; background: #111827; border: 1px solid #1E293B; border-radius: 14px; padding: 18px; }
  h1 { margin: 0 0 6px; font-size: 20px; }
  .sub { color: #94A3B8; font-size: 13px; font-family: ui-monospace, monospace; margin-bottom: 12px; }
  pre { background: #090E1A; border: 1px solid #1E293B; border-radius: 10px; padding: 12px; overflow-x: auto; font-size: 12px; color: #CBD5E1; white-space: pre-wrap; }
  ul { columns: 2; gap: 16px; padding-left: 18px; font-size: 12px; color: #93C5FD; margin: 0; }
  code { font-family: ui-monospace, monospace; }
</style>
</head>
<body>
  <div class="card">
    <h1>${esc(repoFull)}</h1>
    <div class="sub">Branch: ${esc(branch)} · Cloned in LinuxVM · Use "Edit Code" above to edit & commit back to GitHub</div>
    <pre>${esc(readmeSnippet || 'Repository cloned cleanly inside LinuxVM. Open Edit Code to inspect and modify source files.')}</pre>
  </div>
  <div class="card">
    <strong style="display:block;margin-bottom:8px;font-size:13px">Repository Files</strong>
    <ul>${fileList}</ul>
  </div>
</body>
</html>`;
}

export async function installGitHubApp(params: {
  repo: string;
  branch?: string;
  token?: string;
}): Promise<{ app: InstalledOsApp; apps: InstalledOsApp[]; cloneOutput: string }> {
  const { owner, repo, full } = parseGitHubRepoSpec(params.repo);
  const branch = (params.branch || '').trim();
  if (branch && !/^[a-zA-Z0-9._/-]{1,80}$/.test(branch)) {
    throw new Error('Invalid branch name.');
  }

  // Query GitHub API for default branch + description (works for public repos without token, private with token)
  const ghHeaders: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'LinuxVM-OS/1.0',
  };
  if (params.token?.trim()) {
    ghHeaders.Authorization = `Bearer ${params.token.trim()}`;
  }

  let resolvedBranch = branch || 'main';
  let repoDescription = `GitHub repository ${full} mounted inside LinuxVM.`;
  try {
    const metaRes = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
      headers: ghHeaders,
    });
    if (metaRes.ok) {
      const meta = (await metaRes.json()) as { default_branch?: string; description?: string };
      if (!branch && meta.default_branch) resolvedBranch = meta.default_branch;
      if (meta.description) repoDescription = meta.description.slice(0, 140);
    }
  } catch {
    // proceed with git clone
  }

  const slug = `gh-${sanitizeSlug(repo).slice(0, 26)}`;
  const repoVirtDir = `/workspace/github_apps/${slug}`;
  const { hostPath: repoHostDir } = resolveVmPath(repoVirtDir);

  if (fs.existsSync(repoHostDir)) {
    fs.rmSync(repoHostDir, { recursive: true, force: true });
  }

  const cloneRes = await executeVmCommand(
    `git clone --depth 1 https://github.com/${owner}/${repo}.git ${repoVirtDir}`,
    '/workspace'
  );

  if (cloneRes.exitCode !== 0) {
    throw new Error(cloneRes.stderr || `Failed to clone https://github.com/${full}.git`);
  }

  // Detect if repo contains a static web entry point (index.html)
  const webCandidates = ['', 'public', 'docs', 'dist'];
  let detectedWebSubdir: string | null = null;
  for (const sub of webCandidates) {
    const checkPath = sub ? path.join(repoHostDir, sub, 'index.html') : path.join(repoHostDir, 'index.html');
    if (fs.existsSync(checkPath)) {
      detectedWebSubdir = sub;
      break;
    }
  }

  const wwwVirtDir = `/workspace/www/apps/${slug}`;
  const wwwIndexVirt = `${wwwVirtDir}/index.html`;
  let hasWebBundle = false;

  if (detectedWebSubdir !== null) {
    copyWebAssetsFromRepo(repoHostDir, detectedWebSubdir, wwwVirtDir);
    hasWebBundle = true;
  } else {
    const files = listFilesInsideHostDir(repoHostDir);
    let readme = '';
    for (const rName of ['README.md', 'readme.md', 'README.txt']) {
      const rp = path.join(repoHostDir, rName);
      if (fs.existsSync(rp)) {
        readme = fs.readFileSync(rp, 'utf8').slice(0, 2400);
        break;
      }
    }
    writeVmFile(wwwIndexVirt, buildGitHubRepoLauncherHtml(full, resolvedBranch, files, readme), 'github');
  }

  const now = new Date().toISOString();
  const apps = listInstalledOsApps();
  const existingIdx = apps.findIndex((a) => a.slug === slug);
  const app: InstalledOsApp = {
    id: `app_${slug}`,
    slug,
    name: repo,
    description: repoDescription,
    category: 'github',
    icon: 'github',
    accentColor: '#06b6d4',
    entryType: 'github_repo',
    serveUrl: `/serve/apps/${slug}/index.html`,
    workspacePath: wwwIndexVirt,
    repoDir: repoVirtDir,
    mountedOnHome: true,
    githubRepo: full,
    githubBranch: resolvedBranch,
    hasWebBundle,
    createdAt: existingIdx >= 0 ? apps[existingIdx].createdAt : now,
    updatedAt: now,
  };

  if (existingIdx >= 0) {
    apps[existingIdx] = app;
  } else {
    apps.unshift(app);
  }
  saveInstalledApps(apps);
  vmEvents.emit('fs_updated', { path: repoVirtDir, timestamp: now });

  return {
    app,
    apps,
    cloneOutput: (cloneRes.stdout + '\n' + cloneRes.stderr).trim() || `Cloned ${full}`,
  };
}

function listFilesInsideHostDir(rootHostDir: string): GitHubAppFileEntry[] {
  const result: GitHubAppFileEntry[] = [];
  function walk(dir: string, prefix: string, depth: number) {
    if (depth > 4 || result.length >= 160) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => {
      if (a.isDirectory() && !b.isDirectory()) return -1;
      if (!a.isDirectory() && b.isDirectory()) return 1;
      return a.name.localeCompare(b.name);
    });
    for (const entry of entries) {
      if (entry.name === '.git' || entry.name === 'node_modules' || entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        result.push({ path: rel, size: 0, type: 'directory' });
        walk(full, rel, depth + 1);
      } else if (entry.isFile()) {
        const stat = fs.statSync(full);
        result.push({ path: rel, size: stat.size, type: 'file' });
      }
    }
  }
  walk(rootHostDir, '', 0);
  return result;
}

export function listGitHubAppFiles(appId: string): { app: InstalledOsApp; files: GitHubAppFileEntry[] } {
  const apps = listInstalledOsApps();
  const app = apps.find((a) => a.id === appId || a.slug === appId);
  if (!app) throw new Error(`Installed app not found: ${appId}`);

  if (app.repoDir) {
    const { hostPath } = resolveVmPath(app.repoDir);
    if (!fs.existsSync(hostPath)) {
      throw new Error(`Repository directory missing: ${app.repoDir}`);
    }
    return { app, files: listFilesInsideHostDir(hostPath) };
  }

  // Fallback for regular web/paper apps: list their app directory files
  const dirVirt = path.posix.dirname(app.workspacePath);
  const { hostPath } = resolveVmPath(dirVirt);
  return { app, files: fs.existsSync(hostPath) ? listFilesInsideHostDir(hostPath) : [] };
}

export function readInstalledAppFile(appId: string, relPath: string): { path: string; relPath: string; content: string; size: number } {
  const apps = listInstalledOsApps();
  const app = apps.find((a) => a.id === appId || a.slug === appId);
  if (!app) throw new Error(`Installed app not found: ${appId}`);
  const cleanRel = validateRelativeRepoPath(relPath);
  const baseVirt = app.repoDir || path.posix.dirname(app.workspacePath);
  const virtPath = path.posix.join(baseVirt, cleanRel);
  const file = readVmFile(virtPath);
  return { ...file, relPath: cleanRel };
}

export function saveInstalledAppFile(appId: string, relPath: string, content: string): { path: string; relPath: string; quota: ReturnType<typeof getVmQuota> } {
  const apps = listInstalledOsApps();
  const idx = apps.findIndex((a) => a.id === appId || a.slug === appId);
  if (idx < 0) throw new Error(`Installed app not found: ${appId}`);
  const app = apps[idx];
  const cleanRel = validateRelativeRepoPath(relPath);
  const baseVirt = app.repoDir || path.posix.dirname(app.workspacePath);
  const virtPath = path.posix.join(baseVirt, cleanRel);
  const res = writeVmFile(virtPath, content, 'user');

  // Mirror static web edits to /workspace/www/apps/<slug> when editing a GitHub web app
  if (app.repoDir && app.hasWebBundle) {
    const wwwDir = path.posix.dirname(app.workspacePath);
    const mirrorPath = path.posix.join(wwwDir, cleanRel);
    const mirrorHost = resolveVmPath(mirrorPath).hostPath;
    if (fs.existsSync(mirrorHost) || cleanRel === 'index.html') {
      writeVmFile(mirrorPath, content, 'user');
    }
  }

  apps[idx] = { ...app, updatedAt: new Date().toISOString() };
  saveInstalledApps(apps);
  return { path: res.path, relPath: cleanRel, quota: res.quota };
}

export async function commitGitHubAppFile(params: {
  appId: string;
  relPath: string;
  content: string;
  commitMessage: string;
  token: string;
}): Promise<{ commitSha: string; htmlUrl: string; relPath: string }> {
  if (!params.token?.trim()) {
    throw new Error('GitHub Personal Access Token (repo scope) is required to push commits.');
  }
  const apps = listInstalledOsApps();
  const app = apps.find((a) => a.id === params.appId || a.slug === params.appId);
  if (!app || !app.githubRepo) {
    throw new Error('This app is not linked to a GitHub repository.');
  }
  const { owner, repo } = parseGitHubRepoSpec(app.githubRepo);
  const branch = app.githubBranch || 'main';
  const cleanRel = validateRelativeRepoPath(params.relPath);

  // Save locally first so VM stays in sync
  saveInstalledAppFile(app.id, cleanRel, params.content);

  const encodedPath = cleanRel
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  const contentsUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${encodedPath}`;
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${params.token.trim()}`,
    'User-Agent': 'LinuxVM-OS/1.0',
    'Content-Type': 'application/json',
  };

  // Lookup existing blob SHA if file already exists on branch
  let existingSha: string | undefined;
  const getRes = await fetch(`${contentsUrl}?ref=${encodeURIComponent(branch)}`, { headers });
  if (getRes.ok) {
    const existing = (await getRes.json()) as { sha?: string };
    existingSha = existing.sha;
  }

  const putRes = await fetch(contentsUrl, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      message: params.commitMessage.trim() || `Update ${cleanRel} from LinuxVM OS`,
      content: Buffer.from(params.content, 'utf8').toString('base64'),
      branch,
      ...(existingSha ? { sha: existingSha } : {}),
    }),
  });

  const payload = (await putRes.json().catch(() => ({}))) as {
    message?: string;
    commit?: { sha?: string; html_url?: string };
  };
  if (!putRes.ok) {
    throw new Error(payload.message || `GitHub commit failed (${putRes.status}).`);
  }

  return {
    commitSha: payload.commit?.sha || '',
    htmlUrl: payload.commit?.html_url || `https://github.com/${owner}/${repo}`,
    relPath: cleanRel,
  };
}
