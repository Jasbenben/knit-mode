# knit-mode in other engines

The look has five parts:
1. A stitch pattern shader with bump and darker gaps.
2. Shell fuzz and a backlit rim.
3. A yarn palette.
4. Plush faces.
5. Yarn effects (pom-poms, strands).

The GLSL in knit.js (`knitStitch`, `knitLobe`, the shell fibre test) ports almost line for line.

## Unity (URP / HDRP)

- **Stitch shader.** Shader Graph.
  - Triplanar in object space: use the Triplanar node with a Custom Function that evaluates the V-stitch height (`knitStitch` from knit.js), or use UVs when the mesh is cleanly unwrapped.
  - Feed the height to Normal From Height, and darken albedo by `0.52 + 0.48 * smoothstep(0, 0.55, h)`.
  - Use roughness 1 and a Fresnel node into Emission for the soft rim (stronger when the main light is behind the object).
- **Fuzz.** Render 3–5 extra passes of the mesh with the vertices pushed along the normal (`_Layer * _FuzzLength`). Clip round fibres that get thinner per layer. In URP, use a Renderer Feature or a multi-pass shader; or use the "Fur" samples from Unity's URP examples.
- **Colours.** Snap `_BaseColor` to the nearest palette colour (a small C# script on load).
- **Plush faces.** Replace eye meshes with a button prefab (a flattened cylinder with a two-hole decal), and the mouth with a stitched `LineRenderer` or a decal.
- **Effects.** Use a mesh-particle `ParticleSystem` of fuzzy spheres with collision and bounce 0.6 for pom-poms. For yarn strands, use a `LineRenderer` or `TrailRenderer` with a twisted-ply texture, and animate its points in a coil.
- **Light.** A warm key with soft shadows, a cool fill and a backlight.

## Unreal

- **Stitch material.** A material function evaluating the stitch height (a Custom node with the GLSL ported to HLSL), with WorldAlignedTexture-style triplanar blending in local space, and Normal From Height. Use the Cloth shading model with Fuzz Color for the sheen.
- **Fuzz.** The Groom system is heavy. Shell layers work better: duplicate the mesh in a few instanced static mesh layers with World Position Offset along the normal, and a masked material that clips fibres.
- **Effects.** Niagara: a mesh renderer with pom-pom spheres, collision and bounce. Ribbon renderers with a ply texture for yarn strands (fire, beams).
- **Plush faces.** Socket a button mesh to the head bone.

## Godot 4

- **Shader.** A spatial shader: `knitStitch` in GDShader with triplanar weights from `NORMAL` (object space via a varying), and `NORMAL_MAP` from the height derivative. Use `SHEEN` or a rim via `RIM` and `RIM_TINT`.
- **Fuzz.** `next_pass` materials (one per shell layer) that push `VERTEX += NORMAL * layer * fuzz` and `discard` fibres.
- **Effects.** `GPUParticles3D` with sphere meshes and collision for pom-poms. A `Path3D` with a `CSGPolygon3D` or a generated tube for yarn strands.

## Babylon.js

- **Shader.** A `ShaderMaterial` or `NodeMaterial` with the GLSL from knit.js. Babylon's `FurMaterial` (in materials library) gives shells for the fuzz.
- **Effects.** `SolidParticleSystem` for pom-poms, and `MeshBuilder.CreateTube` (updatable) for strands.

## PlayCanvas

- **Shader.** Override the `diffusePS` and `normalMapPS` chunks with the stitch code.
- **Fuzz.** Duplicate mesh instances with a vertex offset per layer.

## 2D engines (Phaser, PixiJS, Godot 2D)

- **Sprites.** Fill each sprite with a stitch pattern: draw rows of V shapes with a `Graphics` object, or apply a fragment filter that evaluates `knitStitch` in screen or local space and multiplies the sprite colour.
- **Fuzz.** Add a soft fuzzy outline (a 2 px noisy outer glow).
- **Effects.** Swap particles for little pom-pom circles that bounce, and draw beams as wavy multi-strand curves.
