**Live demo: https://artinbahmani.github.io/brick-breaker/**

# Brick Breaker

A juicy Breakout / Arkanoid built with plain HTML, CSS and Canvas. No frameworks, no build step, no external assets. It runs offline and saves your progress in the browser.

## Features

- Angle control: the ball leaves the paddle based on where it lands, so you steer every shot.
- Four brick types: normal, armored multi-hit (with cracks), explosive (destroys neighbors in a chain), and unbreakable steel walls.
- Six hand-designed levels, then an endless run of procedurally generated stages that get harder.
- Six power-ups drop from broken bricks: Multiball, Wide Paddle, Laser Paddle, Slow Ball, Catch (sticky), and Extra Life.
- Particle bursts, screen shake, a score combo system, and a WebAudio soundtrack generated at runtime.
- HUD with score, high score, level and lives, plus start menu, pause, level-clear, game-over and win-all screens.
- Delta-time physics, so the ball moves at the same speed on 60Hz and 120Hz displays.
- High score and best level saved to localStorage.

## How to play

Break every brick on the field to clear a level. Keep at least one ball in play: if the last ball drops past the paddle you lose a life. Steel bricks never break and are not required to finish a level.

## Controls

- Move paddle: mouse / touch, or Left and Right arrow keys (A / D).
- Launch the ball, release a caught ball, and fire the laser: click or Space.
- Pause: P or Esc.
- Mute sound: M. Help: H.

## Run locally

It is fully static. Clone the folder and open `index.html`, or serve it:

```
python3 -m http.server 8000
```

Then visit `http://localhost:8000`.

## Project layout

- `index.html` : markup, HUD and overlay screens.
- `style.css` : dark theme and layout.
- `engine.js` : pure, testable game math (collision, level parsing, procedural generation, PRNG).
- `levels.js` : hand-authored level layouts.
- `app.js` : rendering, input, audio and the game loop.

## License

MIT License. See `LICENSE`.
