/*
 * levels.js - hand-authored level layouts (13 columns wide).
 * Legend: 1 normal | 2/3/4 multi-hit | X unbreakable | E explosive | . gap
 * After these, app.js switches to the procedural generator in engine.js.
 */
(function (global) {
  'use strict';

  var LEVELS = [
    // 1. Warm up: solid friendly rows.
    [
      '1111111111111',
      '1111111111111',
      '1111111111111',
      '1122222221111'
    ],
    // 2. Weave: staggered multi-hit with clear channels.
    [
      '2.2.2.2.2.2.2',
      '.2.2.2.2.2.2.',
      '2.2.2.2.2.2.2',
      '1111111111111',
      '1111111111111'
    ],
    // 3. Pyramid with an explosive crown.
    [
      '......E......',
      '.....222.....',
      '....22122....',
      '...2211122...',
      '..221111122..',
      '.22111111122.'
    ],
    // 4. Fortress: unbreakable frame guarding explosives.
    [
      'XXXXXXXXXXXXX',
      'X11111111111X',
      'X1E1E1E1E1E1X',
      'X11111111111X',
      'X33333333333X'
    ],
    // 5. Grid of tough bricks with an explosive spine.
    [
      '3131313131313',
      '1313131313131',
      '3.E.3.E.3.E.3',
      '1313131313131',
      '3131313131313'
    ],
    // 6. Diamond around an armoured, explosive-guarded core.
    [
      '......1......',
      '.....121.....',
      '....12321....',
      '...1233321...',
      '..123XEX321..',
      '...1233321...',
      '....12321....',
      '.....121.....'
    ]
  ];

  var API = { LEVELS: LEVELS, DESIGNED: LEVELS.length };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else global.BB_LEVELS = API;
})(typeof window !== 'undefined' ? window : globalThis);
