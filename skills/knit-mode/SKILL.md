---
name: knit-mode
description: Turns a whole three.js game into knitted wool. Every surface becomes stockinette stitches with real bumps, fuzz and a soft backlit glow; colours snap to a yarn palette; hard edges get purl-ridge seams; the floor becomes a chunky striped blanket under a knitted sky; characters become plushies with two-hole button eyes, stitched mouths and a loose thread; explosions become bouncing pom-poms and fire or beams become yarn strands that extend, coil and unravel. Keeps 60 fps and adds a toggle key. Use when the user types /knit-mode or asks to make their game look knitted, woolly, crocheted, plush or handmade from yarn. For other engines (Unity, Godot, Unreal, Babylon, PlayCanvas) it explains how to get the same look.
argument-hint: "[toggle key, default N]"
---

# knit-mode

Make the user's game look knitted by a grandma while it stays fully playable at 60 fps.
Only the look changes: never touch game rules, physics, collisions, input or timing.

The engine is [knit.js](knit.js) next to this file (three.js r155 or newer; it imports only `three`). What it does:

- **Stitches.** Stockinette "V" stitches, two slanted lobes per stitch with twisted plies. They have normal bumps, darker gaps between them and a little colour variation per stitch.
  - They follow the UVs when the UVs are clean (even and not stretched), and are triplanar in object space otherwise.
  - Stitch size is set in world units: 0.15 m by default, 0.36 m on the floor, and finer on characters (about 0.09 m on a hero, scaled up for big bosses).
  - Far away the stitches fade to a soft yarn texture instead of flickering, which also saves work.
- **Fuzz.** 2–5 shell layers pushed out along the normals, with round fibres that thin toward the tip, plus a soft bright rim that glows when the light is behind the wool.
- **Yarn colours.** The game's colours snap to a rich, slightly muted yarn palette. Grey prototypes get colours by name, or you write a `colorFor`.
- **Seams.** Hard edges (over 35°) get a twisted purl ridge, like a seam.
- **Blanket and sky.** The floor becomes a chunky striped blanket and the sky a knitted backdrop. Soft, warm studio light (warm key with soft shadows, cool fill, backlight for the glow) replaces the game's own lights while knit is on.
- **Plushies.** Characters get two-hole button eyes in place of their eyes and pupils, a stitched mouth in place of a small mouth mesh, and an optional loose thread dangling from the hem.
- **Effects become yarn.** `knit.pompoms(pos)` is a burst of bouncing, squashing pom-poms. `knit.yarnBeam({...})` makes fire, beams and trails into yarn strands that extend, coil and unravel. See-through and additive effect meshes are hidden while knit is on, so replace them with these.
- **Speed.** About 85 fps at 1080p on an Apple M4 in the test game. It steps its quality down automatically (stitches fade out sooner, fewer fuzz shells) if the average drops under 50 fps. A toggle key switches it on and off and restores everything exactly.

`$ARGUMENTS` may name the toggle key (for example `K` or `F4`). Default: `N`.

## 0. Check the engine

Look at `package.json`, imports and project files.

- **three.js** (including React Three Fiber, Threlte or TresJS on top of three): continue below.
- **Anything else** (Unity, Godot, Unreal, Babylon.js, PlayCanvas, Bevy, a 2D engine): do not edit code. Read [engines.md](engines.md) and give the user the recipe for their engine, adapted to what you see in their project. Then stop.

## 1. Read the game first

Find and note:

1. Where `WebGLRenderer`, `Scene` and the main camera are created, and the render call (`renderer.render(scene, camera)`, an `EffectComposer`, or R3F's automatic render).
2. How objects are named or built (mesh names, parent groups, factory functions, GLTF node names). You will colour by role.
3. The characters: player, NPCs, enemies, bosses. Note their root objects and their eye, pupil and mouth meshes, if any.
4. The floor: a ground plane, terrain or floor tiles.
5. Every effect: explosions, debris, smoke, sparks (these become pom-poms); fire, breath weapons, lasers, beams, trails, ropes (these become yarn strands). Note the spawn and update functions and where the effect starts and points (a mouth, a muzzle, a hand).
6. Which keys the game uses. The toggle key must be free; if `N` is taken, pick a free one and tell the user.
7. The world scale. Is a character about 1.5–2 units tall? If not, set `worldScale` (metres per unit: 0.01 for centimetres). Note the play area's size and centre for the shadow box (`shadowExtent`, `shadowCenter`).

## 2. Take the "before" screenshot

Use [scripts/shoot.mjs](scripts/shoot.mjs). It opens the game in headless Chrome on a virtual clock. The game advances exactly the time you ask for, and `Math.random` is seeded, so before and after match frame for frame.

```bash
# once, if Playwright is missing (it uses the installed Google Chrome when there is one):
npm i -D playwright            # and, only if Chrome is not installed: npx playwright install chromium
# start the dev server in the background on a free port (e.g. npx vite --port 5400 --strictPort), then:
mkdir -p knit-shots
node "${CLAUDE_SKILL_DIR}/scripts/shoot.mjs" --url "http://localhost:PORT/" --out knit-shots/before.png --t 2
```

- **Pick a good moment.** It should show characters, the boss, and an effect going off (fire breath or an explosion), so the after shows the pom-poms and yarn. Try a few `--t` values. Use whatever the game offers: a demo or attract mode, URL flags (`?demo&capture`, combined with `&`), or `--keys "0.2:KeyW:down,1.0:Space,1.4:KeyE"`.
- **Close-ups.** `--eval "game.camera.position.set(3,1.5,3); game.camera.lookAt(3,1,6); game.renderer.render(game.scene, game.camera)"` moves the camera after every frame. This needs the game to expose its objects, for example on `window.game`; add that one line if it doesn't.
- **Errors.** The script prints page errors, console errors and warnings (WebGL ones included) and failed requests.
- **Look.** Look at `before.png` yourself before you move on.

## 3. Install

Copy `"${CLAUDE_SKILL_DIR}/knit.js"` into the project's source folder, e.g. `src/knit.js`.

## 4. Wire it up

```js
import { KnitMode, YARN } from './knit.js';

const knit = new KnitMode(renderer, scene, camera, {
  colorFor,                                  // step 5
  characters: [player.root, boss.root],      // plushies (default: found by name)
  shadowExtent: 30, shadowCenter: [0, 0, -5],   // half-size of the shadow box, and its centre: cover the play area
});
if (new URLSearchParams(location.search).get('knit') !== '0') knit.enable();   // on by default; ?knit=0 shows the original
knit.bindKey('KeyN');

// in the loop, replace  renderer.render(scene, camera)  with:
knit.render(scene, camera);
```

- **EffectComposer:** call `knit.update()` once per frame, then `composer.render()`.
- **React Three Fiber:** create it in a component with `useThree()`, and call `knit.update()` in `useFrame`.
- **Spawned objects:** meshes added later (enemies, pickups, debris) are knitted automatically on the next frame.
- **The game's own lights and background:** leave them. Knit hides the game's directional, ambient and hemisphere lights while it is on (point and spot lights are dimmed) and restores them on `disable()`. Set `lights: false` to keep the game's lights, and `backdrop: false` to keep its sky; each works on its own.
- **Leaving things alone:** custom `ShaderMaterial`s, points, lines, sprites and additive glows are skipped. For anything else, pass `skip: (obj) => …`. A mesh with `userData.knitDone = true` is left as it is.
- **Runtime material changes:** if the game changes a material at runtime (hit flash, team colour), apply it to `knit.materialOf(mesh)` while knit is on.

## 5. Choose yarn colours by role

Write `colorFor(mesh, originalMaterial)`, returning a `YARN` colour, a hex value or `null`:
- `null` snaps the game's own colour to the nearest yarn;
- for grey meshes, `null` guesses by name.

Grey prototypes need this to look like a real knitted toy town.

| Role | Yarn |
|---|---|
| Hero / player | a warm bright body (`honey`, `rose`, `mustard`); `chocolate` feet, `tomato` mittens, a `caramel`, `rust` or `navy` hat. Characters get finer stitches automatically. If a honey or mustard capsule body still looks like a corn cob at phone size, pick `rose`, `denim` or `teal` |
| Boss / monster | a strong colour (`teal`, `plum`, `moss`), with a `mustard` or `cream` belly, `cream` horns, teeth and spikes, and `plum` wings |
| Floor | the blanket stripes (option `blanket`, default `['sage', 'cream', 'mustard']`); paths `oatmeal` |
| Buildings | walls vary per building (`cream`, `blush`, `sky`, `mustard`, `mint`), roofs `tomato`, `navy`, `rust`, `plum`, doors `chocolate`, windows `sky` |
| Trees and plants | leaves `moss`, `forest` or `sage`; trunks and fences `caramel` or `chocolate` |
| Rocks | `dove` or `oatmeal` |
| Metal, props | `charcoal`, with a `mustard` light bulb |

All yarn names: `cream oatmeal honey mustard rust tomato berry rose blush lilac plum navy denim sky teal mint sage moss forest olive caramel chocolate charcoal dove`. Vary neighbours (no two adjacent houses the same colour) and keep characters the brightest things on screen. When many meshes share a name, pick by their parent group:

```js
const WALLS = [YARN.cream, YARN.blush, YARN.sky, YARN.mustard];
function groupIndex(mesh, name) {          // 0, 1, 2… for each object of that name, e.g. each house
  let g = mesh;                            // (the mesh itself, or its nearest parent with that name)
  while (g && g.name !== name) g = g.parent;
  return g && g.parent ? g.parent.children.filter((c) => c.name === name).indexOf(g) : 0;
}
// in colorFor:  if (mesh.name === 'house-walls') return WALLS[groupIndex(mesh, 'house') % WALLS.length];
```

## 6. Plushies

Pass the character roots as `characters`. For each one:
- Meshes named like `eye` become two-hole buttons facing out of the head, sewn on with a cream thread. `pupil`, `iris` and `catchlight` meshes are hidden.
- A small `mouth` or `smile` mesh becomes a stitched smile. A mouth that is big compared with the head it sits on (a dragon's open jaw) stays and is knitted.
- Characters named like hero, player, character or npc get a loose thread at the back of the hem.

If a character's eyes are part of a texture or a single skinned mesh (no separate eye meshes), add two small sphere meshes named `eye-left` and `eye-right` at the eye positions, as children of the head bone. Knit then turns them into buttons. Tell the user you added them.

## 7. Turn effects into yarn

For every effect you found in step 1, keep its trigger, sound, damage and camera shake, but when `knit.enabled` swap the visuals:

```js
// explosions, debris, impacts → pom-poms
if (knit.enabled) knit.pompoms(position, { count: 22, ground: 0 });
else spawnExplosion(position);

// fire, breath, lasers, beams, trails → yarn strands
if (beam?.done) beam = null;                 // knit was toggled off, or the yarn has gone
if (dragon.firing) {
  const { pos, dir } = dragon.mouth();
  if (knit.enabled) {
    if (!beam) beam = knit.yarnBeam({ origin: pos, direction: dir, length: 7 });
    beam?.set(pos, dir);                   // every frame while it lasts
  } else fire.emit(pos, dir, dt);           // the original
} else if (beam) { beam.stop(); beam = null; }   // the yarn goes slack and unravels
```

Options:
- `pompoms(position, { count, colors, speed, size, ground })`. `size` is a pom-pom's diameter in metres (default 0.34, 34 of them). Scale it with the camera distance: about 3% of it, so 0.3 at 10 m and 0.45 at 15 m.
- `yarnBeam({ origin, direction, length, strands, colors, spread, radius, coil })`. A rope or trail is a yarnBeam with `strands: 1`, `spread: 0` and its origin and direction updated every frame.
- `knit.yarnBall({ radius, color })` returns a ball of yarn (a `Group`) for props, rolling boulders or pickups.

## 8. Take the "after" screenshot and look at it

Run exactly the same command as step 2 (same URL, flags, `--t` and `--keys`), writing `after.png`. Also make a 4-second clip from the same URL: `--gif knit-shots/after.gif --t 0.3 --seconds 4 --sheet knit-shots/after-sheet.png`. Then look at it yourself, at phone size:

- **Wool.** It reads as knitted wool at a glance: V stitches visible on walls and characters, chunkier on the floor, with fuzz and a bright rim at silhouettes. It should not look like plain bumpy plastic.
  - If stitches are too small to see at the game's camera distance, raise `stitch` (e.g. 0.22).
  - If they swim or look noisy in motion, lower `fuzz`.
- **Colours.** Rich but soft, with neighbours varied. The game's flat default grey must never survive; soft yarn greys (`dove`, `oatmeal`) are fine for rocks and metal.
- **Characters.** They read as plushies: button eyes and a stitched smile, with no doubled eyes.
- **Effects.** Explosions are pom-poms that bounce, and fire is red and orange yarn that extends, coils and unravels when it stops.
- **Errors.** None in the script's output.
- **Speed.** Measure `node "${CLAUDE_SKILL_DIR}/scripts/shoot.mjs" --url "http://localhost:PORT/?demo&knit=0" --perf 6 --size 1920x1080` and then the same URL without `knit=0`. Keep the game's demo flags on both runs, so effects play. `--perf` ignores `--keys`.
  - Run each measurement twice and use the slower run (it varies by about 15%). Knit should stay well above 60 fps on the dev machine.
  - If p95 is over 16.7 ms, pass `quality: 'medium'` (stitches fade out sooner, 3 fuzz shells) or `'low'`. The cost is mostly per pixel, so a smaller window helps too.
  - Knit also steps down by itself when the average drops under 50 fps.

If anything is off, fix it and shoot again. Show the user both images and the GIF, and tell them the toggle key.

## Options

| Option | Default | What it does |
|---|---|---|
| `stitch` / `groundStitch` / `characterStitch` | 0.15 / 0.36 / 0.09 m | stitch width (characters scale up from `characterStitch` with their height) |
| `colorFor` | null | `(mesh, originalMaterial) => hex \| null` |
| `quality` | 'auto' | `'high'` (5 fuzz shells), `'medium'` (3, stitches fade out sooner), `'low'` (2, sooner still) |
| `fuzz` / `rim` | 0.03 m / 0.9 | fuzz length and backlit glow strength (weaker on the floor) |
| `seams` | true | purl ridges on hard edges |
| `ground` | by name or big flat mesh | `(mesh) => true` for floor meshes |
| `blanket` | `['sage', 'cream', 'mustard']` | floor stripe colours |
| `lights` / `shadows` / `shadowExtent` / `shadowCenter` | true / true / 24 / [0, 0, 0] | studio light; `shadowExtent` is half the width of the shadow box |
| `backdrop` / `sky` | true / 'sky' | knitted sky |
| `characters` / `faces` / `looseThread` / `buttonColor` | by name / true / true / 0x4a3340 | plushies |
| `hideEffects` | true | hide see-through or additive effect meshes while knit is on |
| `skip` | null | `(obj) => true` to leave an object alone |
| `worldScale` | 1 | metres per world unit |
| `clock` | null | `() => seconds`; makes knit a pure function of that clock (video renders) |
