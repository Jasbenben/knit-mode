# knit-mode

**A Claude Code skill that turns your whole three.js game into knitted wool, with one command.**

![Before: a plain grey three.js game. After: the same game knitted out of wool](examples/before-after.gif)

## Install

```bash
npx skills add Jasbenben/knit-mode
```

## Use

In your game's folder, start Claude Code and type:

```
/knit-mode
```

Claude reads your game and drops in [`knit.js`](skills/knit-mode/knit.js), which does the following:

- **Every surface becomes real stitches:** stockinette "V" stitches with bumps, darker gaps and a little colour wobble per stitch. They follow your UVs when they're clean and are triplanar otherwise, sized in metres.
- **Wool fuzz:** a halo of fibres made from shell layers, plus a soft rim that glows when the light is behind it.
- **Yarn colours and seams:** colours snap to a rich, slightly muted yarn palette, and hard edges get a purl ridge like a seam.
- **The floor is a chunky striped blanket** under a knitted sky, with soft, warm studio light.
- **Characters become plushies:** two-hole button eyes, a stitched smile and a loose thread dangling from the hem.
- **Effects turn into yarn:** explosions become bouncing pom-poms, and fire and beams become yarn strands that whip out, coil and unravel.

Claude takes before and after screenshots, looks at both and shows you. Press **N** (or the key you chose) to toggle knit on and off; everything is restored exactly.

Knit runs at 75–85 fps at 1080p on an Apple M4 and steps its quality down by itself on slower machines.

Not using three.js? Claude explains how to get the same look in Unity, Unreal, Godot, Babylon.js, PlayCanvas or a 2D engine instead ([engines.md](skills/knit-mode/engines.md)).

| Before | After |
|---|---|
| ![before](examples/before.png) | ![after](examples/after.png) |

More from the same series: [clay-mode](https://github.com/Jasbenben/clay-mode) (stop-motion clay), [crayon-mode](https://github.com/Jasbenben/crayon-mode) (drawn by a five-year-old) and [cake-mode](https://github.com/Jasbenben/cake-mode) (everything is secretly cake).
