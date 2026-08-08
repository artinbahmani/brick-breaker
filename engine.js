/*
 * engine.js - pure, browser-free game logic for Brick Breaker.
 * Everything here is deterministic and side-effect free so it can be unit
 * tested in node. app.js consumes this via the global BB (browser) or require.
 */
(function (global) {
  'use strict';

  // ---- Brick type table -------------------------------------------------
  // kind: normal | multi | unbreak | explosive
  var TYPE = {
    '1': { kind: 'normal', hp: 1, points: 60 },
    '2': { kind: 'multi', hp: 2, points: 90 },
    '3': { kind: 'multi', hp: 3, points: 130 },
    '4': { kind: 'multi', hp: 4, points: 180 },
    'X': { kind: 'unbreak', hp: 0, points: 0 },
    'E': { kind: 'explosive', hp: 1, points: 150 }
  };

  var COLS = 13;

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  // Deterministic PRNG (mulberry32) so procedural levels are reproducible.
  function makeRng(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Parse an array of layout strings into a flat list of brick descriptors.
  function parseLevel(layout) {
    var cells = [];
    var maxLen = 0;
    for (var r = 0; r < layout.length; r++) {
      var row = layout[r];
      if (row.length > maxLen) maxLen = row.length;
      for (var c = 0; c < row.length; c++) {
        var ch = row[c];
        var t = TYPE[ch];
        if (!t) continue; // '.' or space => empty gap
        cells.push({ r: r, c: c, kind: t.kind, hp: t.hp, maxHp: t.hp, points: t.points, ch: ch });
      }
    }
    return { rows: layout.length, cols: maxLen, cells: cells };
  }

  // Count bricks that still block level completion.
  function countBreakable(cells) {
    var n = 0;
    for (var i = 0; i < cells.length; i++) {
      var b = cells[i];
      if (b.kind !== 'unbreak' && b.hp > 0 && !b.dead) n++;
    }
    return n;
  }

  // Procedural, symmetric level generator. Difficulty scales with `level`.
  function generateLevel(level, rng) {
    rng = rng || Math.random;
    var cols = COLS;
    var half = Math.ceil(cols / 2); // 7 for cols=13, center index = 6
    var rows = clamp(5 + Math.floor(level / 2), 5, 11);
    var diff = clamp(level, 1, 16);
    var t = diff / 16; // 0..1 hardness
    var rowsArr = [];
    for (var r = 0; r < rows; r++) {
      var left = [];
      for (var c = 0; c < half; c++) {
        var roll = rng();
        var pEmpty = 0.14;
        var pUnbreak = (level >= 3 ? 0.05 : 0) * (r < rows - 1 ? 1 : 0.15);
        var pExpl = 0.05 + (r === 0 ? 0.03 : 0);
        var ch;
        if (roll < pEmpty) ch = '.';
        else if (roll < pEmpty + pUnbreak) ch = 'X';
        else if (roll < pEmpty + pUnbreak + pExpl) ch = 'E';
        else {
          var m = rng();
          if (m < 0.12 + 0.45 * t) ch = (rng() < 0.4 ? '3' : '2');
          else ch = '1';
        }
        left.push(ch);
      }
      var full = [];
      for (var cc = 0; cc < cols; cc++) {
        var mc = cc < half ? cc : cols - 1 - cc;
        full.push(left[mc]);
      }
      rowsArr.push(full.join(''));
    }
    // Guarantee the level is actually clearable.
    if (countBreakable(parseLevel(rowsArr).cells) === 0) {
      rowsArr[rows - 1] = new Array(cols + 1).join('1');
    }
    return rowsArr;
  }

  // ---- Collision helpers ------------------------------------------------
  // True if a circle overlaps an axis-aligned rectangle.
  function circleRectHit(cx, cy, r, rx, ry, rw, rh) {
    var nx = clamp(cx, rx, rx + rw);
    var ny = clamp(cy, ry, ry + rh);
    var dx = cx - nx, dy = cy - ny;
    return dx * dx + dy * dy <= r * r;
  }

  // Determine which axis a ball bounces off a brick, using the ball's
  // previous centre to disambiguate side vs top/bottom hits.
  // Returns 'x', 'y', or null (no collision). Ball needs x,y,px,py,r; brick x,y,w,h.
  function collideBallBrick(ball, brick) {
    if (!circleRectHit(ball.x, ball.y, ball.r, brick.x, brick.y, brick.w, brick.h)) return null;
    var left = brick.x, right = brick.x + brick.w, top = brick.y, bottom = brick.y + brick.h;
    var px = ball.px, py = ball.py;
    var fromV = (py <= top) || (py >= bottom);
    var fromH = (px <= left) || (px >= right);
    if (fromV && !fromH) return 'y';
    if (fromH && !fromV) return 'x';
    // Corner / ambiguous: pick the axis of shallower penetration.
    var nx = clamp(ball.x, left, right);
    var ny = clamp(ball.y, top, bottom);
    var dx = ball.x - nx, dy = ball.y - ny;
    return Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
  }

  // Reflection off the paddle: contact point sets the outgoing angle.
  // paddleX is the LEFT edge. Returns a velocity with constant `speed`.
  function paddleReflect(ballX, paddleX, paddleW, speed, maxAngleDeg) {
    var half = paddleW / 2;
    var center = paddleX + half;
    var rel = clamp((ballX - center) / half, -1, 1);
    var angle = rel * (maxAngleDeg * Math.PI / 180);
    return { vx: speed * Math.sin(angle), vy: -Math.abs(speed * Math.cos(angle)) };
  }

  function levelSpeed(base, level) {
    return Math.min(base + (level - 1) * 14, 560);
  }

  // ---- Power-up drop table ---------------------------------------------
  var DROP_TABLE = [
    ['multi', 22], ['wide', 18], ['laser', 16],
    ['slow', 14], ['sticky', 16], ['life', 8]
  ];

  function pickPowerup(rng) {
    rng = rng || Math.random;
    var total = 0, i;
    for (i = 0; i < DROP_TABLE.length; i++) total += DROP_TABLE[i][1];
    var roll = rng() * total;
    for (i = 0; i < DROP_TABLE.length; i++) {
      roll -= DROP_TABLE[i][1];
      if (roll < 0) return DROP_TABLE[i][0];
    }
    return DROP_TABLE[0][0];
  }

  var API = {
    TYPE: TYPE,
    COLS: COLS,
    clamp: clamp,
    makeRng: makeRng,
    parseLevel: parseLevel,
    countBreakable: countBreakable,
    generateLevel: generateLevel,
    circleRectHit: circleRectHit,
    collideBallBrick: collideBallBrick,
    paddleReflect: paddleReflect,
    levelSpeed: levelSpeed,
    DROP_TABLE: DROP_TABLE,
    pickPowerup: pickPowerup
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else global.BB = API;
})(typeof window !== 'undefined' ? window : globalThis);
