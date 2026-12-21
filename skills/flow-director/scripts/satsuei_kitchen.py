"""Offline 24 fps photography with held character drawings and continuous optics."""
from io import BytesIO
import math
import os
from pathlib import Path
import tempfile

import numpy as np
from PIL import Image, ImageFilter

from . import fast_assembler, pack_renderer
from .quote_gate import output_path

FPS = 24
DEFAULTS = dict(bloom=.42, bloom_threshold=.68, atmosphere=.28, light_wrap=.55, grain=.24,
                filmic=.48, aberration_px=.75, pan_x=.025, pan_y=.008, zoom=.04, light_change=.18)
PRESETS = {
    "daylight_classroom": dict(bloom=.28, bloom_threshold=.91, atmosphere=.22, light_wrap=.45,
                               grain=.18, filmic=.42, aberration_px=.55, light_change=.12),
    "golden_backlight": dict(bloom=.46, bloom_threshold=.80, atmosphere=.34, light_wrap=.62,
                             grain=.22, filmic=.52, aberration_px=.85, light_change=.22),
}


def _options(settings, preset=None):
    if preset is not None and preset not in PRESETS:
        raise ValueError("invalid_satsuei_preset")
    if settings is None:
        settings = {}
    if type(settings) is not dict or settings.keys() - DEFAULTS.keys():
        raise ValueError("invalid_satsuei_settings")
    values = DEFAULTS | (PRESETS[preset] if preset is not None else {}) | settings
    for key, value in values.items():
        low = -.25 if key in ("pan_x", "pan_y") else 0
        high = 1.5 if key == "aberration_px" else .25 if key.startswith("pan_") else .99 if key == "bloom_threshold" else 1
        if type(value) not in (float, int) or not low <= value <= high:
            raise ValueError("invalid_satsuei_" + key)
    return values


def _load(source, mode):
    if isinstance(source, Image.Image):
        return source.convert(mode)
    with Image.open(source, formats=("PNG",)) as im:
        return im.convert(mode)


def _camera(image, phase, depth, settings):
    w, h = image.size
    px, py = settings["pan_x"], settings["pan_y"]
    # Reserve overscan for the entire pan. The foreground moves faster.
    scale = (1 - 2 * max(abs(px), abs(py))) / (1 + settings["zoom"] * depth * phase)
    x = w * ((1 - scale) / 2 - px * phase * depth)
    y = h * ((1 - scale) / 2 - py * phase * depth)
    return image.transform(image.size, Image.Transform.AFFINE, (scale, 0, x, 0, scale, y),
                           resample=Image.Resampling.BICUBIC)


def _unit(image):
    return np.asarray(image, dtype=np.float32) / 255


def _rgb(array):
    return np.rint(np.clip(array, 0, 1) * 255).astype(np.uint8)


def _optics(bg, cel, phase, rng, cfg):
    w, h = bg.size
    radius = max(1., min(w, h) / 180)
    atmosphere = cfg["atmosphere"]
    soft = bg.filter(ImageFilter.GaussianBlur(radius))
    base = _unit(Image.blend(bg, soft, atmosphere))
    base += (1 - base) * (.12 * atmosphere)
    alpha = _unit(cel.getchannel("A"))[..., None]
    fg = _unit(cel.convert("RGB"))
    light = 1 + cfg["light_change"] * math.sin(math.pi * phase)
    wrap = cfg["light_wrap"]
    if wrap:
        inner = _unit(cel.getchannel("A").filter(ImageFilter.MinFilter(5)))[..., None]
        edge = np.maximum(alpha - inner, 0)
        fg += (1 - fg) * _unit(soft) * edge * wrap * light
    color = base + (fg - base) * alpha
    if wrap and cfg["aberration_px"]:
        for ch, direction in ((0, 1), (2, -1)):
            plane = Image.fromarray(color[..., ch])
            shift = cfg["aberration_px"] * direction
            offset = plane.transform(plane.size, Image.Transform.AFFINE, (1, 0, shift, 0, 1, 0),
                                     resample=Image.Resampling.BILINEAR)
            color[..., ch] += (np.asarray(offset) - color[..., ch]) * edge[..., 0] * wrap
    if cfg["bloom"]:
        thr = cfg["bloom_threshold"]
        highlights = np.clip((fg - thr) / max(1e-4, 1. - thr), 0, 1) * alpha
        glow = Image.fromarray(_rgb(highlights)).filter(ImageFilter.GaussianBlur(2.5 * radius))
        color += (1 - color) * _unit(glow) * min(1, cfg["bloom"] * light)
    if atmosphere:
        x = np.linspace(-1, 1, w, dtype=np.float32)
        y = np.linspace(-1, 1, h, dtype=np.float32)
        color *= 1 - (.24 * atmosphere) * (y[:, None] ** 2 + x ** 2)[..., None]
    if cfg["grain"]:
        color += rng.standard_normal((h, w, 1), dtype=np.float32) * (cfg["grain"] * .024)
    if cfg["filmic"]:
        x = np.clip(color, 0, 1)
        curve = x * (2.51 * x + .03) / (x * (2.43 * x + .59) + .14)
        color = x + (curve - x) * cfg["filmic"]
    return _rgb(color)


def iter_frames(background, characters, *, seed=0, settings=None, preset=None):
    """Yield RGB8 frames. Each cel covers two output frames, never two camera ticks."""
    cfg = _options(settings, preset=preset)
    if type(seed) is not int or not 0 <= seed < 2**64 or not characters:
        raise ValueError("invalid_seed_or_empty_cels")
    bg = _load(background, "RGB")
    rng = np.random.default_rng(seed)
    total = 2 * len(characters)
    for frame_idx in range(total):
        char_idx = frame_idx // 2
        if frame_idx % 2 == 0:
            cel = _load(characters[char_idx], "RGBA")
            if cel.size != bg.size:
                raise ValueError("satsuei_layer_size_mismatch")
        phase = frame_idx / (total - 1)
        yield _optics(_camera(bg, phase, .45, cfg), _camera(cel, phase, 1., cfg), phase, rng, cfg)


def render(background, characters, out, *, seed=0, settings=None, preset=None):
    _options(settings, preset=preset)
    dest = output_path(out)
    movie = dest.suffix.lower() == ".mp4"
    bg = _load(background, "RGB")
    w, h = bg.size
    if movie and (w % 2 or h % 2):
        raise ValueError("MP4 dimensions must be even")
    if not movie and dest.exists():
        raise ValueError("PNG output needs a new directory")
    dest.parent.mkdir(parents=True, exist_ok=True)

    def frames():
        for pixels in iter_frames(bg, characters, seed=seed, settings=settings, preset=preset):
            with BytesIO() as buf:
                Image.fromarray(pixels).save(buf, format="PNG", compress_level=1)
                yield buf.getvalue()

    codec = "png"
    with tempfile.TemporaryDirectory(dir=dest.parent, prefix=".satsuei-") as stage:
        pending = Path(stage) / "frames"
        if movie:
            ffmpeg = fast_assembler.resolve_tool("ffmpeg")
            codec = pack_renderer._probe_encoder(ffmpeg, FPS, w, h)
            pending = Path(stage) / "movie.mp4"
            timeout = 60 + 10 * len(characters)
            if not pack_renderer._encode(ffmpeg, frames(), pending, FPS, codec, timeout=timeout):
                codec = "libx264"
                pending = Path(stage) / "fallback.mp4"
                if not pack_renderer._encode(ffmpeg, frames(), pending, FPS, codec, timeout=timeout):
                    raise OSError("Software H.264 encoding failed")
        else:
            pending.mkdir()
            for i, data in enumerate(frames()):
                (pending / f"{i:06d}.png").write_bytes(data)
        os.replace(pending, output_path(dest))
    receipt = dict(output=str(dest), frames=2 * len(characters), fps=FPS, character_fps=12,
                   width=w, height=h, codec=codec, seed=seed)
    if preset is not None:
        receipt["preset"] = preset
    return receipt
