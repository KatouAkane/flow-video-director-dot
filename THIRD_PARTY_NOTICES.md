# Third-Party & Motion-Pack License Notices

The Flow Video Director plugin, Python production pipeline, and Studio Web Board are licensed under the **PolyForm Noncommercial License 1.0.0** (see [LICENSE](./LICENSE)).

To ensure user-rendered motion cards and exported videos remain unencumbered for creators, bundled self-contained HTML/CSS/JS motion packs and external dependencies maintain clean-room separation:

1. **Offline Code Motion Packs (`skills/flow-director/packs/pack_01_tvc_macro`, `pack_02_product_launch`, `pack_03_narrative_cinema`)**: Each pack includes its own standalone `MIT` license (`pack_*/LICENSE`) covering the motion card template assets rendered into user video outputs.
2. **Python & Node.js Build/Runtime Dependencies**: Permissively licensed (`MIT` / `BSD-3-Clause` / `HPND`) libraries including `Pillow`, `NumPy`, `esbuild`, and `typescript`.
3. **Optional External Media Binaries**: Portable `FFmpeg` (invoked as a separate CLI process via `setup_tools.ps1` / system `PATH`) and `realesrgan-ncnn-vulkan` (`MIT`).

## Optional tools and clean-room workflow references

No third-party source, models or credentials are bundled by these integrations.

- HyperFrames (Apache-2.0), GSAP (Webflow No-Charge Standard License) and Auto-Editor (Unlicense) remain external. Check the installed versions and their terms before use.
- Video ShotCraft, OpenMotion and img2threejs (Apache-2.0), SeeCut, gbro and MengTo/Skills (MIT) informed the original recipe descriptions, including Video-to-Shader.
- [google-colab-cli](https://github.com/googlecolab/google-colab-cli) is an optional external client. Users supply their own authenticated runtime.
- [Remotion](https://www.remotion.dev/pricing) is opt-in and plan-only. Individuals and teams of up to three may use it free. Commercial companies with four or more people must purchase a Remotion License. It is neither bundled nor a default dependency.
