/*
 * Brick Breaker - a juicy Breakout / Arkanoid.
 * app.js holds all browser glue: rendering, input, audio, the game loop and
 * the state machine. Pure math lives in engine.js (global BB); hand levels in
 * levels.js (global BB_LEVELS).
 */
(function () {
  'use strict';

  var E = window.BB;
  var HAND = window.BB_LEVELS;
  var STORE_KEY = 'brick-breaker:v1';

  // ---- Playfield geometry (internal coordinate system) ------------------
  var W = 800, H = 600;
  var SIDE = 24, TOP_OFFSET = 56;
  var COLS = E.COLS;                 // 13
  var BRICK_GAP = 5;
  var BRICK_W = (W - 2 * SIDE - (COLS - 1) * BRICK_GAP) / COLS;
  var BRICK_H = 24;
  var ROW_GAP = 5;

  var PADDLE_BASE_W = 108;
  var PADDLE_WIDE_W = 176;
  var PADDLE_H = 15;
  var PADDLE_Y = H - 42;
  var PADDLE_KB_SPEED = 640;         // px/sec for arrow keys

  var BALL_R = 8;
  var BALL_BASE_SPEED = 320;
  var SLOW_FACTOR = 0.58;
  var MAX_BOUNCE_ANGLE = 60;         // degrees off vertical
  var DROP_CHANCE = 0.19;            // chance a broken brick drops a power-up
  var POWERUP_FALL = 155;            // px/sec
  var LASER_SPEED = 620;
  var LASER_COOLDOWN = 0.22;         // seconds

  var DESIGNED = HAND.DESIGNED;

  var POWERUPS = {
    multi:  { label: 'M', color: '#3987e5', name: 'Multiball' },
    wide:   { label: 'W', color: '#199e70', name: 'Wide Paddle' },
    laser:  { label: 'L', color: '#d95926', name: 'Laser Paddle' },
    slow:   { label: 'S', color: '#c98500', name: 'Slow Ball' },
    sticky: { label: 'C', color: '#d55181', name: 'Catch Paddle' },
    life:   { label: '+', color: '#0ca30c', name: 'Extra Life' }
  };

  var BRICK_COLORS = {
    normal: '#3987e5',
    multi2: '#199e70',
    multi3: '#c98500',
    multi4: '#d55181',
    explosive: '#d95926',
    unbreak: '#565651'
  };

  // ---- Persistent storage ----------------------------------------------
  var save = { highScore: 0, bestLevel: 1, muted: false };
  function loadSave() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      var o = JSON.parse(raw);
      if (o && typeof o === 'object') {
        if (typeof o.highScore === 'number') save.highScore = o.highScore;
        if (typeof o.bestLevel === 'number') save.bestLevel = Math.max(1, o.bestLevel | 0);
        if (typeof o.muted === 'boolean') save.muted = o.muted;
      }
    } catch (err) { /* corrupt or unavailable storage: keep defaults */ }
  }
  function persist() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(save)); } catch (err) {}
  }

  // ---- Audio (WebAudio, generated at runtime) ---------------------------
  var Audio = (function () {
    var ctx = null;
    function ensure() {
      if (ctx) return ctx;
      try {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (AC) ctx = new AC();
      } catch (e) { ctx = null; }
      return ctx;
    }
    function resume() { var c = ensure(); if (c && c.state === 'suspended') c.resume(); }
    function tone(freq, dur, type, vol, slideTo) {
      if (save.muted) return;
      var c = ensure();
      if (!c) return;
      var t = c.currentTime;
      var osc = c.createOscillator();
      var g = c.createGain();
      osc.type = type || 'square';
      osc.frequency.setValueAtTime(freq, t);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol || 0.14, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g); g.connect(c.destination);
      osc.start(t); osc.stop(t + dur + 0.02);
    }
    function noise(dur, vol) {
      if (save.muted) return;
      var c = ensure();
      if (!c) return;
      var n = Math.floor(c.sampleRate * dur);
      var buf = c.createBuffer(1, n, c.sampleRate);
      var d = buf.getChannelData(0);
      for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
      var src = c.createBufferSource(); src.buffer = buf;
      var g = c.createGain(); g.gain.value = vol || 0.18;
      var f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1600;
      src.connect(f); f.connect(g); g.connect(c.destination);
      src.start();
    }
    return {
      resume: resume,
      wall: function () { tone(320, 0.05, 'triangle', 0.05); },
      paddle: function () { tone(240, 0.07, 'square', 0.09, 300); },
      brick: function () { tone(520, 0.06, 'square', 0.08, 660); },
      crack: function () { tone(300, 0.05, 'square', 0.06); },
      metal: function () { tone(180, 0.05, 'triangle', 0.05); },
      power: function () { tone(660, 0.09, 'sine', 0.12, 990); tone(990, 0.12, 'sine', 0.08, 1320); },
      laser: function () { tone(880, 0.05, 'sawtooth', 0.05, 500); },
      explode: function () { noise(0.35, 0.22); tone(120, 0.3, 'triangle', 0.12, 50); },
      lose: function () { tone(300, 0.3, 'sawtooth', 0.14, 90); },
      levelup: function () { tone(523, 0.1, 'sine', 0.12); tone(659, 0.1, 'sine', 0.12); setTimeout(function () { tone(784, 0.18, 'sine', 0.12); }, 120); },
      win: function () { [523, 659, 784, 1046].forEach(function (f, i) { setTimeout(function () { tone(f, 0.2, 'sine', 0.12); }, i * 140); }); },
      over: function () { tone(300, 0.4, 'sawtooth', 0.14, 70); setTimeout(function () { tone(200, 0.5, 'sawtooth', 0.12, 50); }, 160); }
    };
  })();

  // ---- Game state -------------------------------------------------------
  var STATE = { MENU: 'menu', PLAYING: 'playing', PAUSED: 'paused', LEVELCLEAR: 'levelclear', GAMEOVER: 'gameover', WINALL: 'winall' };
  var state = STATE.MENU;

  var game = {
    score: 0, lives: 3, level: 1,
    bricks: [], balls: [], powerups: [], lasers: [], particles: [],
    paddle: { x: (W - PADDLE_BASE_W) / 2, y: PADDLE_Y, w: PADDLE_BASE_W, targetW: PADDLE_BASE_W, h: PADDLE_H },
    speed: BALL_BASE_SPEED,
    slowActive: false,
    timers: { wide: 0, laser: 0, slow: 0, sticky: 0, laserCd: 0 },
    shake: 0, shakeMag: 0,
    toast: null, toastT: 0,
    combo: 0, comboT: 0
  };

  var keys = {};
  var canvas, ctx;
  var el = {};

  // ---- Level building ---------------------------------------------------
  function brickX(c) { return SIDE + c * (BRICK_W + BRICK_GAP); }
  function brickY(r) { return TOP_OFFSET + r * (BRICK_H + ROW_GAP); }

  function colorFor(b) {
    if (b.kind === 'unbreak') return BRICK_COLORS.unbreak;
    if (b.kind === 'explosive') return BRICK_COLORS.explosive;
    if (b.kind === 'multi') return BRICK_COLORS['multi' + b.maxHp] || BRICK_COLORS.multi2;
    return BRICK_COLORS.normal;
  }

  function buildBricks(layout) {
    var parsed = E.parseLevel(layout);
    var list = [];
    var byKey = {};
    for (var i = 0; i < parsed.cells.length; i++) {
      var cell = parsed.cells[i];
      var b = {
        r: cell.r, c: cell.c, kind: cell.kind, hp: cell.hp, maxHp: cell.maxHp,
        points: cell.points, dead: false,
        x: brickX(cell.c), y: brickY(cell.r), w: BRICK_W, h: BRICK_H,
        color: colorFor(cell), flash: 0
      };
      list.push(b);
      byKey[cell.r + ',' + cell.c] = b;
    }
    game.bricks = list;
    game._brickMap = byKey;
  }

  function layoutForLevel(n) {
    if (n <= DESIGNED) return HAND.LEVELS[n - 1];
    var rng = E.makeRng(0x9e37 + n * 2654435761);
    return E.generateLevel(n, rng);
  }

  // ---- Ball / paddle helpers -------------------------------------------
  function newBall(x, y, vx, vy) {
    return { x: x, y: y, px: x, py: y, vx: vx || 0, vy: vy || 0, r: BALL_R, stuck: false, offset: 0, trail: [] };
  }
  function speedOf(b) { return Math.hypot(b.vx, b.vy) || currentSpeed(); }
  function currentSpeed() { return game.speed * (game.slowActive ? SLOW_FACTOR : 1); }

  function attachBallToPaddle() {
    var p = game.paddle;
    var b = newBall(p.x + p.w / 2, p.y - BALL_R - 1, 0, 0);
    b.stuck = true; b.offset = 0;
    game.balls = [b];
  }

  function launchStuckBalls() {
    var launched = false;
    for (var i = 0; i < game.balls.length; i++) {
      var b = game.balls[i];
      if (!b.stuck) continue;
      var rv = E.paddleReflect(b.x, game.paddle.x, game.paddle.w, currentSpeed(), MAX_BOUNCE_ANGLE);
      // Avoid a near-vertical, unfair launch.
      if (Math.abs(rv.vx) < currentSpeed() * 0.25) {
        var sign = Math.random() < 0.5 ? -1 : 1;
        var ang = (18 + Math.random() * 12) * Math.PI / 180;
        rv.vx = sign * currentSpeed() * Math.sin(ang);
        rv.vy = -currentSpeed() * Math.cos(ang);
      }
      b.vx = rv.vx; b.vy = rv.vy; b.stuck = false;
      launched = true;
    }
    if (launched) Audio.paddle();
  }

  // ---- Particles / effects ---------------------------------------------
  function burst(x, y, color, count, power) {
    count = count || 10;
    for (var i = 0; i < count; i++) {
      var a = Math.random() * Math.PI * 2;
      var sp = (40 + Math.random() * 180) * (power || 1);
      game.particles.push({
        x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30,
        life: 0.4 + Math.random() * 0.5, max: 0.9, color: color,
        size: 2 + Math.random() * 3
      });
    }
    if (game.particles.length > 700) game.particles.splice(0, game.particles.length - 700);
  }
  function shake(mag) { game.shake = Math.max(game.shake, 0.28); game.shakeMag = Math.max(game.shakeMag, mag); }
  function toast(msg) { game.toast = msg; game.toastT = 1.4; }

  // ---- Brick damage / explosion ----------------------------------------
  function damageBrick(b, fromExplosion) {
    if (b.dead) return;
    if (b.kind === 'unbreak') {
      b.flash = 0.15;
      if (!fromExplosion) { Audio.metal(); burst(b.x + b.w / 2, b.y + b.h / 2, '#8a8a84', 4, 0.5); }
      return;
    }
    b.hp -= 1;
    b.flash = 0.12;
    if (b.hp > 0) {
      Audio.crack();
      burst(b.x + b.w / 2, b.y + b.h / 2, b.color, 4, 0.5);
      return;
    }
    breakBrick(b, fromExplosion);
  }

  function breakBrick(b, fromExplosion) {
    if (b.dead) return;
    b.dead = true;
    game.combo += 1; game.comboT = 1.2;
    var mult = 1 + Math.min(game.combo - 1, 9) * 0.1;
    game.score += Math.round(b.points * mult);
    burst(b.x + b.w / 2, b.y + b.h / 2, b.color, 14, 1.1);
    if (!fromExplosion) Audio.brick();

    if (b.kind === 'explosive') {
      explode(b);
    }
    // Chance to drop a power-up.
    if (Math.random() < DROP_CHANCE) {
      dropPowerup(b.x + b.w / 2, b.y + b.h / 2);
    }
    updateHud();
  }

  function explode(origin) {
    Audio.explode();
    shake(9);
    burst(origin.x + origin.w / 2, origin.y + origin.h / 2, '#f5c243', 26, 1.6);
    var queue = [origin];
    var seen = {};
    seen[origin.r + ',' + origin.c] = true;
    while (queue.length) {
      var cur = queue.shift();
      for (var dr = -1; dr <= 1; dr++) {
        for (var dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          var key = (cur.r + dr) + ',' + (cur.c + dc);
          if (seen[key]) continue;
          var nb = game._brickMap[key];
          if (!nb || nb.dead) continue;
          seen[key] = true;
          if (nb.kind === 'explosive') { queue.push(nb); breakBrick(nb, true); }
          else damageBrick(nb, true);
        }
      }
    }
  }

  function dropPowerup(x, y) {
    var type = E.pickPowerup(Math.random);
    game.powerups.push({ x: x, y: y, w: 26, h: 16, type: type, vy: POWERUP_FALL, spin: 0 });
  }

  function applyPowerup(type) {
    Audio.power();
    var t = game.timers;
    if (type === 'multi') spawnMultiball();
    else if (type === 'wide') { t.wide = 14; game.paddle.targetW = PADDLE_WIDE_W; }
    else if (type === 'laser') { t.laser = 10; }
    else if (type === 'slow') { setSlow(true); t.slow = 9; }
    else if (type === 'sticky') { t.sticky = 14; }
    else if (type === 'life') { game.lives += 1; updateHud(); }
    toast(POWERUPS[type].name);
  }

  function spawnMultiball() {
    var src = null;
    for (var i = 0; i < game.balls.length; i++) { if (!game.balls[i].stuck) { src = game.balls[i]; break; } }
    if (!src) src = game.balls[0];
    if (!src) return;
    var sp = speedOf(src);
    for (var k = 0; k < 2; k++) {
      var ang = (-60 + Math.random() * 120) * Math.PI / 180;
      var nb = newBall(src.x, src.y, sp * Math.sin(ang), -Math.abs(sp * Math.cos(ang)));
      game.balls.push(nb);
    }
  }

  function setSlow(on) {
    if (on === game.slowActive) return;
    var f = on ? SLOW_FACTOR : 1 / SLOW_FACTOR;
    for (var i = 0; i < game.balls.length; i++) {
      game.balls[i].vx *= f; game.balls[i].vy *= f;
    }
    game.slowActive = on;
  }

  function fireLasers() {
    if (game.timers.laser <= 0 || game.timers.laserCd > 0) return;
    var p = game.paddle;
    game.lasers.push({ x: p.x + 8, y: p.y });
    game.lasers.push({ x: p.x + p.w - 8, y: p.y });
    game.timers.laserCd = LASER_COOLDOWN;
    Audio.laser();
  }

  // ---- Input actions ----------------------------------------------------
  function primaryAction() {
    Audio.resume();
    if (state === STATE.PLAYING) {
      launchStuckBalls();
      fireLasers();
    }
  }

  function movePaddleTo(centerX) {
    var p = game.paddle;
    p.x = E.clamp(centerX - p.w / 2, 0, W - p.w);
  }

  // ---- Update loop ------------------------------------------------------
  function update(dt) {
    var p = game.paddle;

    // Smooth paddle width changes (juice).
    p.targetW = game.timers.wide > 0 ? PADDLE_WIDE_W : PADDLE_BASE_W;
    if (Math.abs(p.w - p.targetW) > 0.5) {
      var cx = p.x + p.w / 2;
      p.w += (p.targetW - p.w) * Math.min(1, dt * 12);
      p.x = E.clamp(cx - p.w / 2, 0, W - p.w);
    }

    // Keyboard paddle movement.
    var dir = 0;
    if (keys.left) dir -= 1;
    if (keys.right) dir += 1;
    if (dir !== 0) { p.x = E.clamp(p.x + dir * PADDLE_KB_SPEED * dt, 0, W - p.w); }

    // Timers.
    var t = game.timers;
    ['wide', 'laser', 'sticky'].forEach(function (k) { if (t[k] > 0) t[k] = Math.max(0, t[k] - dt); });
    if (t.slow > 0) { t.slow = Math.max(0, t.slow - dt); if (t.slow === 0) setSlow(false); }
    if (t.laserCd > 0) t.laserCd = Math.max(0, t.laserCd - dt);

    if (game.comboT > 0) { game.comboT -= dt; if (game.comboT <= 0) game.combo = 0; }
    if (game.toastT > 0) game.toastT -= dt;
    if (game.shake > 0) game.shake = Math.max(0, game.shake - dt);

    updateBalls(dt);
    updatePowerups(dt);
    updateLasers(dt);
    updateParticles(dt);

    // Level clear?
    if (E.countBreakable(game.bricks) === 0 && state === STATE.PLAYING) {
      onLevelClear();
    }
  }

  function updateBalls(dt) {
    // Keep stuck balls glued to the paddle.
    var p = game.paddle;
    for (var i = 0; i < game.balls.length; i++) {
      var b = game.balls[i];
      if (b.stuck) { b.x = E.clamp(p.x + p.w / 2 + b.offset, b.r, W - b.r); b.y = p.y - b.r - 1; }
    }
    // Sub-step fast balls to avoid tunnelling.
    var sp = currentSpeed();
    var steps = Math.max(1, Math.ceil(sp * dt / (BRICK_H * 0.5)));
    var sdt = dt / steps;
    for (var s = 0; s < steps; s++) {
      for (var j = 0; j < game.balls.length; j++) {
        var ball = game.balls[j];
        if (!ball.stuck) stepBall(ball, sdt);
      }
      // Drop balls that fell below the floor.
      for (var k = game.balls.length - 1; k >= 0; k--) {
        if (game.balls[k].y - game.balls[k].r > H) game.balls.splice(k, 1);
      }
      if (game.balls.length === 0) { loseLife(); return; }
    }
  }

  function stepBall(ball, dt) {
    ball.px = ball.x; ball.py = ball.y;
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;

    // Trail sampling for a subtle motion streak.
    ball.trail.push({ x: ball.x, y: ball.y });
    if (ball.trail.length > 6) ball.trail.shift();

    // Walls.
    if (ball.x - ball.r < 0) { ball.x = ball.r; ball.vx = Math.abs(ball.vx); Audio.wall(); }
    else if (ball.x + ball.r > W) { ball.x = W - ball.r; ball.vx = -Math.abs(ball.vx); Audio.wall(); }
    if (ball.y - ball.r < 0) { ball.y = ball.r; ball.vy = Math.abs(ball.vy); Audio.wall(); }

    // Bricks: at most one per sub-step for stable resolution.
    for (var i = 0; i < game.bricks.length; i++) {
      var brk = game.bricks[i];
      if (brk.dead) continue;
      var axis = E.collideBallBrick(ball, brk);
      if (axis) {
        if (axis === 'x') ball.vx = -ball.vx; else ball.vy = -ball.vy;
        if (axis === 'x') ball.x = ball.vx < 0 ? brk.x - ball.r - 0.1 : brk.x + brk.w + ball.r + 0.1;
        else ball.y = ball.vy < 0 ? brk.y - ball.r - 0.1 : brk.y + brk.h + ball.r + 0.1;
        damageBrick(brk, false);
        break;
      }
    }

    // Paddle.
    var p = game.paddle;
    if (ball.vy > 0 && E.circleRectHit(ball.x, ball.y, ball.r, p.x, p.y, p.w, p.h)) {
      if (game.timers.sticky > 0) {
        ball.stuck = true;
        ball.offset = E.clamp(ball.x - (p.x + p.w / 2), -p.w / 2 + 6, p.w / 2 - 6);
        ball.vx = 0; ball.vy = 0;
        ball.y = p.y - ball.r - 1;
        Audio.paddle();
      } else {
        var rv = E.paddleReflect(ball.x, p.x, p.w, speedOf(ball), MAX_BOUNCE_ANGLE);
        ball.vx = rv.vx; ball.vy = rv.vy;
        ball.y = p.y - ball.r - 0.1;
        Audio.paddle();
        game.combo = 0; // reset combo on paddle contact
      }
    }
  }

  function updatePowerups(dt) {
    var p = game.paddle;
    for (var i = game.powerups.length - 1; i >= 0; i--) {
      var pu = game.powerups[i];
      pu.y += pu.vy * dt;
      pu.spin += dt * 4;
      if (pu.y - pu.h / 2 > H) { game.powerups.splice(i, 1); continue; }
      if (E.circleRectHit(pu.x, pu.y, pu.h / 2 + 2, p.x, p.y, p.w, p.h) ||
          (pu.y + pu.h / 2 >= p.y && pu.y - pu.h / 2 <= p.y + p.h && pu.x >= p.x && pu.x <= p.x + p.w)) {
        applyPowerup(pu.type);
        burst(pu.x, pu.y, POWERUPS[pu.type].color, 12, 1);
        game.powerups.splice(i, 1);
      }
    }
  }

  function updateLasers(dt) {
    for (var i = game.lasers.length - 1; i >= 0; i--) {
      var l = game.lasers[i];
      l.y -= LASER_SPEED * dt;
      if (l.y < -20) { game.lasers.splice(i, 1); continue; }
      var hit = false;
      for (var j = 0; j < game.bricks.length; j++) {
        var b = game.bricks[j];
        if (b.dead) continue;
        if (l.x >= b.x && l.x <= b.x + b.w && l.y <= b.y + b.h && l.y >= b.y) {
          damageBrick(b, false);
          hit = true;
          break;
        }
      }
      if (hit) game.lasers.splice(i, 1);
    }
  }

  function updateParticles(dt) {
    for (var i = game.particles.length - 1; i >= 0; i--) {
      var pt = game.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) { game.particles.splice(i, 1); continue; }
      pt.vy += 260 * dt; // gravity
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
    }
  }

  // ---- Life / level flow ------------------------------------------------
  function loseLife() {
    game.lives -= 1;
    Audio.lose();
    shake(11);
    updateHud();
    // Clear active field effects for a clean restart.
    game.powerups.length = 0;
    game.lasers.length = 0;
    setSlow(false);
    game.timers.wide = 0; game.timers.laser = 0; game.timers.slow = 0; game.timers.sticky = 0;
    game.paddle.targetW = PADDLE_BASE_W;
    game.combo = 0;
    if (game.lives <= 0) { onGameOver(); return; }
    attachBallToPaddle();
    toast('Ball lost');
  }

  function onLevelClear() {
    state = STATE.LEVELCLEAR;
    recordProgress();
    if (game.level >= DESIGNED && game.level === DESIGNED) {
      // Just cleared the final hand-designed level.
      Audio.win();
      state = STATE.WINALL;
      showOverlay('winall');
      return;
    }
    Audio.levelup();
    showOverlay('levelclear');
  }

  function onGameOver() {
    state = STATE.GAMEOVER;
    Audio.over();
    recordProgress();
    showOverlay('gameover');
  }

  function recordProgress() {
    if (game.score > save.highScore) save.highScore = game.score;
    if (game.level > save.bestLevel) save.bestLevel = game.level;
    persist();
  }

  function loadLevel(n) {
    game.level = n;
    buildBricks(layoutForLevel(n));
    game.speed = E.levelSpeed(BALL_BASE_SPEED, n);
    game.balls = [];
    game.powerups = [];
    game.lasers = [];
    game.particles = [];
    game.slowActive = false;
    game.timers = { wide: 0, laser: 0, slow: 0, sticky: 0, laserCd: 0 };
    game.paddle.w = PADDLE_BASE_W; game.paddle.targetW = PADDLE_BASE_W;
    game.paddle.x = (W - PADDLE_BASE_W) / 2;
    game.combo = 0;
    attachBallToPaddle();
    updateHud();
  }

  function startGame(fromLevel) {
    game.score = 0;
    game.lives = 3;
    loadLevel(fromLevel || 1);
    state = STATE.PLAYING;
    hideOverlays();
    updateHud();
  }

  function nextLevel() {
    startPlayingLevel(game.level + 1);
  }
  function startPlayingLevel(n) {
    loadLevel(n);
    state = STATE.PLAYING;
    hideOverlays();
  }

  function togglePause() {
    if (state === STATE.PLAYING) { state = STATE.PAUSED; showOverlay('pause'); }
    else if (state === STATE.PAUSED) { state = STATE.PLAYING; hideOverlays(); }
  }

  // ---- HUD / overlays ---------------------------------------------------
  function updateHud() {
    el.score.textContent = game.score;
    el.high.textContent = Math.max(save.highScore, game.score);
    el.level.textContent = game.level;
    // Lives as ball glyphs.
    var s = '';
    for (var i = 0; i < Math.min(game.lives, 6); i++) s += '● ';
    if (game.lives > 6) s = '● x' + game.lives;
    el.lives.textContent = s.trim() || '0';
  }

  function hideOverlays() {
    var arr = document.querySelectorAll('.overlay');
    for (var i = 0; i < arr.length; i++) arr[i].classList.remove('show');
  }

  function showOverlay(which) {
    hideOverlays();
    if (which === 'menu') {
      el.menuHigh.textContent = save.highScore;
      el.menuBest.textContent = save.bestLevel;
      if (save.bestLevel > 1) {
        el.btnContinue.style.display = '';
        el.btnContinue.textContent = 'Continue (Level ' + save.bestLevel + ')';
      } else {
        el.btnContinue.style.display = 'none';
      }
      el.ovMenu.classList.add('show');
    } else if (which === 'pause') {
      el.ovPause.classList.add('show');
    } else if (which === 'levelclear') {
      el.lcScore.textContent = game.score;
      el.lcNext.textContent = game.level + 1;
      el.ovLevel.classList.add('show');
    } else if (which === 'gameover') {
      el.goScore.textContent = game.score;
      el.goHigh.textContent = save.highScore;
      el.goLevel.textContent = game.level;
      el.ovOver.classList.add('show');
    } else if (which === 'winall') {
      el.winScore.textContent = game.score;
      el.ovWin.classList.add('show');
    }
  }

  // ---- Rendering --------------------------------------------------------
  function roundRect(c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  var bgTime = 0;
  function render(dt, now) {
    bgTime += dt;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // Screen shake.
    var ox = 0, oy = 0;
    if (game.shake > 0) {
      var m = game.shakeMag * (game.shake / 0.28);
      ox = (Math.random() * 2 - 1) * m;
      oy = (Math.random() * 2 - 1) * m;
    }
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.translate(ox, oy);

    drawBackground();
    drawBricks();
    drawPowerups();
    drawLasers();
    drawParticles();
    drawPaddle();
    drawBalls();
    drawFieldText();

    ctx.restore();
  }

  function drawBackground() {
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#131316');
    g.addColorStop(1, '#0b0b0d');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    // Drifting faint grid.
    ctx.save();
    ctx.globalAlpha = 0.05;
    ctx.strokeStyle = '#f5c243';
    ctx.lineWidth = 1;
    var step = 40;
    var off = (bgTime * 12) % step;
    ctx.beginPath();
    for (var x = -step + off; x < W; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
    for (var y = -step + off; y < H; y += step) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
    ctx.stroke();
    ctx.restore();
    // Side rails.
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    ctx.fillRect(0, 0, 3, H);
    ctx.fillRect(W - 3, 0, 3, H);
  }

  function drawBricks() {
    for (var i = 0; i < game.bricks.length; i++) {
      var b = game.bricks[i];
      if (b.dead) continue;
      var x = b.x, y = b.y, w = b.w, h = b.h;
      ctx.save();
      // Body.
      roundRect(ctx, x, y, w, h, 5);
      ctx.fillStyle = b.color;
      ctx.fill();
      // Top highlight.
      var hi = ctx.createLinearGradient(0, y, 0, y + h);
      hi.addColorStop(0, 'rgba(255,255,255,0.28)');
      hi.addColorStop(0.5, 'rgba(255,255,255,0.05)');
      hi.addColorStop(1, 'rgba(0,0,0,0.18)');
      roundRect(ctx, x, y, w, h, 5);
      ctx.fillStyle = hi;
      ctx.fill();

      if (b.kind === 'unbreak') {
        // Hatched metallic look.
        ctx.strokeStyle = 'rgba(0,0,0,0.25)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (var hx = x + 6; hx < x + w; hx += 8) { ctx.moveTo(hx, y + 2); ctx.lineTo(hx - 6, y + h - 2); }
        ctx.stroke();
      } else if (b.kind === 'explosive') {
        var pulse = 0.5 + 0.5 * Math.sin(bgTime * 6 + b.c);
        ctx.fillStyle = 'rgba(245,194,67,' + (0.4 + 0.4 * pulse) + ')';
        ctx.beginPath();
        ctx.arc(x + w / 2, y + h / 2, 3.5 + pulse * 1.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (b.kind === 'multi' && b.hp < b.maxHp) {
        // Cracks grow as hp drops.
        ctx.strokeStyle = 'rgba(0,0,0,0.5)';
        ctx.lineWidth = 1.5;
        var damage = b.maxHp - b.hp;
        ctx.beginPath();
        ctx.moveTo(x + w * 0.5, y);
        ctx.lineTo(x + w * 0.42, y + h * 0.5);
        ctx.lineTo(x + w * 0.6, y + h);
        if (damage >= 2) { ctx.moveTo(x + w * 0.2, y + h * 0.2); ctx.lineTo(x + w * 0.45, y + h * 0.55); }
        if (damage >= 3) { ctx.moveTo(x + w * 0.8, y + h * 0.2); ctx.lineTo(x + w * 0.55, y + h * 0.5); }
        ctx.stroke();
      }
      // Hit flash.
      if (b.flash > 0) {
        roundRect(ctx, x, y, w, h, 5);
        ctx.fillStyle = 'rgba(255,255,255,' + (b.flash * 3) + ')';
        ctx.fill();
        b.flash = Math.max(0, b.flash - 0.016);
      }
      ctx.restore();
    }
  }

  function drawPaddle() {
    var p = game.paddle;
    ctx.save();
    // Glow when armed.
    if (game.timers.laser > 0) {
      ctx.shadowColor = POWERUPS.laser.color;
      ctx.shadowBlur = 14;
    } else if (game.timers.sticky > 0) {
      ctx.shadowColor = POWERUPS.sticky.color;
      ctx.shadowBlur = 12;
    }
    var grad = ctx.createLinearGradient(0, p.y, 0, p.y + p.h);
    grad.addColorStop(0, '#ffd873');
    grad.addColorStop(1, '#e0a92e');
    roundRect(ctx, p.x, p.y, p.w, p.h, 7);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();
    // Laser tips.
    if (game.timers.laser > 0) {
      ctx.fillStyle = POWERUPS.laser.color;
      roundRect(ctx, p.x + 5, p.y - 5, 6, 6, 2); ctx.fill();
      roundRect(ctx, p.x + p.w - 11, p.y - 5, 6, 6, 2); ctx.fill();
    }
    ctx.restore();
  }

  function drawBalls() {
    for (var i = 0; i < game.balls.length; i++) {
      var b = game.balls[i];
      // Trail.
      for (var tI = 0; tI < b.trail.length; tI++) {
        var tp = b.trail[tI];
        ctx.globalAlpha = (tI / b.trail.length) * 0.35;
        ctx.beginPath();
        ctx.arc(tp.x, tp.y, b.r * (0.4 + tI / b.trail.length * 0.6), 0, Math.PI * 2);
        ctx.fillStyle = '#f5c243';
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      var g = ctx.createRadialGradient(b.x - 2, b.y - 2, 1, b.x, b.y, b.r);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(1, '#d6d5cc');
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fillStyle = g;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawPowerups() {
    for (var i = 0; i < game.powerups.length; i++) {
      var pu = game.powerups[i];
      var meta = POWERUPS[pu.type];
      ctx.save();
      ctx.translate(pu.x, pu.y);
      var sc = 0.9 + 0.1 * Math.sin(pu.spin);
      ctx.scale(sc, 1);
      ctx.shadowColor = meta.color;
      ctx.shadowBlur = 10;
      roundRect(ctx, -pu.w / 2, -pu.h / 2, pu.w, pu.h, 4);
      ctx.fillStyle = meta.color;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#0d0d0d';
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(meta.label, 0, 1);
      ctx.restore();
    }
  }

  function drawLasers() {
    ctx.save();
    ctx.fillStyle = POWERUPS.laser.color;
    ctx.shadowColor = POWERUPS.laser.color;
    ctx.shadowBlur = 8;
    for (var i = 0; i < game.lasers.length; i++) {
      var l = game.lasers[i];
      ctx.fillRect(l.x - 1.5, l.y - 12, 3, 12);
    }
    ctx.restore();
  }

  function drawParticles() {
    for (var i = 0; i < game.particles.length; i++) {
      var pt = game.particles[i];
      ctx.globalAlpha = Math.max(0, pt.life / pt.max);
      ctx.fillStyle = pt.color;
      ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
    }
    ctx.globalAlpha = 1;
  }

  function drawFieldText() {
    // Combo indicator.
    if (game.combo >= 3 && game.comboT > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, game.comboT);
      ctx.fillStyle = '#f5c243';
      ctx.font = 'bold 20px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Combo x' + game.combo, W / 2, 40);
      ctx.restore();
    }
    // Launch hint.
    var stuck = game.balls.length === 1 && game.balls[0].stuck;
    if (stuck && state === STATE.PLAYING) {
      ctx.save();
      ctx.globalAlpha = 0.6 + 0.4 * Math.sin(bgTime * 4);
      ctx.fillStyle = '#c3c2b7';
      ctx.font = '15px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Click or press Space to launch', W / 2, game.paddle.y - 34);
      ctx.restore();
    }
    // Toast.
    if (game.toastT > 0 && game.toast) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, game.toastT);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 22px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(game.toast, W / 2, H / 2 - 40);
      ctx.restore();
    }
  }

  // ---- Main loop --------------------------------------------------------
  var last = 0;
  function frame(now) {
    if (!last) last = now;
    var dt = (now - last) / 1000;
    last = now;
    if (dt > 0.05) dt = 0.05; // clamp big gaps (tab switch)
    if (state === STATE.PLAYING) update(dt);
    render(dt, now);
    requestAnimationFrame(frame);
  }

  // ---- Input wiring -----------------------------------------------------
  function pointerToField(clientX) {
    var rect = canvas.getBoundingClientRect();
    var scaleX = W / rect.width;
    return (clientX - rect.left) * scaleX;
  }

  function bindInput() {
    // Pointer (mouse + touch + pen) controls the paddle.
    canvas.addEventListener('pointermove', function (e) {
      if (state === STATE.PLAYING) movePaddleTo(pointerToField(e.clientX));
    });
    canvas.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      Audio.resume();
      if (state === STATE.PLAYING) { movePaddleTo(pointerToField(e.clientX)); primaryAction(); }
    });

    window.addEventListener('keydown', function (e) {
      var k = e.key;
      if (k === 'ArrowLeft' || k === 'a' || k === 'A') { keys.left = true; e.preventDefault(); }
      else if (k === 'ArrowRight' || k === 'd' || k === 'D') { keys.right = true; e.preventDefault(); }
      else if (k === ' ' || k === 'Spacebar') {
        e.preventDefault();
        if (state === STATE.MENU) startGame(1);
        else if (state === STATE.PLAYING) primaryAction();
        else if (state === STATE.LEVELCLEAR) nextLevel();
        else if (state === STATE.WINALL) nextLevel();
        else if (state === STATE.GAMEOVER) startGame(1);
        else if (state === STATE.PAUSED) togglePause();
      } else if (k === 'p' || k === 'P' || k === 'Escape') {
        if (isHelpOpen()) closeHelp();
        else if (state === STATE.PLAYING || state === STATE.PAUSED) togglePause();
      } else if (k === 'Enter') {
        if (state === STATE.MENU) startGame(1);
        else if (state === STATE.LEVELCLEAR) nextLevel();
        else if (state === STATE.WINALL) nextLevel();
        else if (state === STATE.GAMEOVER) startGame(1);
      } else if (k === 'm' || k === 'M') { toggleMute(); }
      else if (k === 'h' || k === 'H' || k === '?') { toggleHelp(); }
    });
    window.addEventListener('keyup', function (e) {
      var k = e.key;
      if (k === 'ArrowLeft' || k === 'a' || k === 'A') keys.left = false;
      else if (k === 'ArrowRight' || k === 'd' || k === 'D') keys.right = false;
    });

    // Buttons.
    el.btnPlay.addEventListener('click', function () { Audio.resume(); startGame(1); });
    el.btnContinue.addEventListener('click', function () { Audio.resume(); startGame(save.bestLevel); });
    el.btnHelp.addEventListener('click', toggleHelp);
    el.btnHelpClose.addEventListener('click', toggleHelp);
    el.btnResume.addEventListener('click', togglePause);
    el.btnQuit.addEventListener('click', function () { state = STATE.MENU; showOverlay('menu'); });
    el.btnNext.addEventListener('click', nextLevel);
    el.btnRetry.addEventListener('click', function () { Audio.resume(); startGame(1); });
    el.btnMenu.addEventListener('click', function () { state = STATE.MENU; showOverlay('menu'); });
    el.btnEndless.addEventListener('click', nextLevel);
    el.btnWinMenu.addEventListener('click', function () { state = STATE.MENU; showOverlay('menu'); });
    el.btnPauseTop.addEventListener('click', function () { if (state === STATE.PLAYING) togglePause(); });
    el.btnMute.addEventListener('click', toggleMute);
  }

  function toggleMute() {
    save.muted = !save.muted;
    persist();
    el.btnMute.textContent = save.muted ? 'Sound: off' : 'Sound: on';
    el.btnMute.setAttribute('aria-pressed', String(save.muted));
  }

  // Opening help during play must suspend the loop, otherwise the ball keeps
  // moving behind the panel and a reader can lose a life. Resume on close.
  var helpResumesPlay = false;
  function isHelpOpen() { return el.ovHelp.classList.contains('show'); }
  function openHelp() {
    el.ovHelp.classList.add('show');
    if (state === STATE.PLAYING) { helpResumesPlay = true; state = STATE.PAUSED; }
    else { helpResumesPlay = false; }
  }
  function closeHelp() {
    el.ovHelp.classList.remove('show');
    if (helpResumesPlay && state === STATE.PAUSED) state = STATE.PLAYING;
    helpResumesPlay = false;
  }
  function toggleHelp() {
    if (isHelpOpen()) closeHelp(); else openHelp();
  }

  // ---- Boot -------------------------------------------------------------
  function boot() {
    loadSave();
    canvas = document.getElementById('game');
    ctx = canvas.getContext('2d');
    canvas.width = W; canvas.height = H;

    el.score = document.getElementById('score');
    el.high = document.getElementById('high');
    el.level = document.getElementById('level');
    el.lives = document.getElementById('lives');
    el.menuHigh = document.getElementById('menuHigh');
    el.menuBest = document.getElementById('menuBest');
    el.btnPlay = document.getElementById('btnPlay');
    el.btnContinue = document.getElementById('btnContinue');
    el.btnHelp = document.getElementById('btnHelp');
    el.btnHelpClose = document.getElementById('btnHelpClose');
    el.btnResume = document.getElementById('btnResume');
    el.btnQuit = document.getElementById('btnQuit');
    el.btnNext = document.getElementById('btnNext');
    el.btnRetry = document.getElementById('btnRetry');
    el.btnMenu = document.getElementById('btnMenu');
    el.btnEndless = document.getElementById('btnEndless');
    el.btnWinMenu = document.getElementById('btnWinMenu');
    el.btnPauseTop = document.getElementById('btnPauseTop');
    el.btnMute = document.getElementById('btnMute');
    el.ovMenu = document.getElementById('ovMenu');
    el.ovPause = document.getElementById('ovPause');
    el.ovLevel = document.getElementById('ovLevel');
    el.ovOver = document.getElementById('ovOver');
    el.ovWin = document.getElementById('ovWin');
    el.ovHelp = document.getElementById('ovHelp');
    el.lcScore = document.getElementById('lcScore');
    el.lcNext = document.getElementById('lcNext');
    el.goScore = document.getElementById('goScore');
    el.goHigh = document.getElementById('goHigh');
    el.goLevel = document.getElementById('goLevel');
    el.winScore = document.getElementById('winScore');

    el.btnMute.textContent = save.muted ? 'Sound: off' : 'Sound: on';

    bindInput();
    // Seed a menu preview field so the background looks alive.
    loadLevel(1);
    state = STATE.MENU;
    showOverlay('menu');
    updateHud();
    requestAnimationFrame(frame);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  // Expose a tiny hook for headless smoke testing (no-op in normal play).
  window.__BB__ = { get state() { return state; }, get game() { return game; } };
})();
