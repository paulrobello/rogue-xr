# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.5", "pillow==13.0.0", "resvg-py==0.5.0"]
# ///
"""Render original salon cartoons as woven rugs and leaded lancets."""

import json
from hashlib import sha256
from io import BytesIO
from pathlib import Path

import numpy as np
import resvg_py
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "assets-source/props/salon-rugs"
OUTPUT = ROOT / "public/assets/props/salon-kit"
RUG = (1024, 768)
LANCET = (512, 1280)


def border(band: str, knot: str) -> str:
    """Turn the braid at each of four corner bosses."""
    runs = []
    for x, y, angle, count in [
        (52, 52, 0, 14),
        (972, 52, 90, 10),
        (972, 716, 180, 14),
        (52, 716, 270, 10),
    ]:
        knots = "".join(
            f'<use xlink:href="#braid" x="{64 * i}"/>' for i in range(count)
        )
        runs.append(
            f'<g transform="translate({x} {y}) rotate({angle})"><g transform="translate(12 0)">{knots}</g></g>'
        )
    bosses = "".join(
        f'<use xlink:href="#boss" x="{x}" y="{y}"/>'
        for x in (52, 972)
        for y in (52, 716)
    )
    return f"""
    <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"
         width="1024" height="768" stroke-linejoin="round">
    <defs>
      <g id="braid">
        <path fill="#946137" d="M0 0Q16 -30 32 -16T64 0Q49 30 32 16T0 0"/>
        <path fill="#c79452" d="M0 0Q16 30 32 16T64 0Q49 -30 32 -16T0 0"/>
        <path fill="{band}" d="M6 0Q32 -28 58 0Q32 28 6 0"/>
        <path fill="{knot}" stroke="#d4a764" stroke-width="2" d="M17 0L32 -10L47 0L32 10Z"/>
        <path fill="#f0c581" d="M27 0L32 -5L37 0L32 5Z"/>
        <circle r="4" fill="#d3a05a"/>
      </g>
      <g id="boss">
        <path fill="#402b22" stroke="#c39354" stroke-width="3" d="M-35 -14L-14 -35H14L35 -14V14L14 35H-14L-35 14Z"/>
        <path fill="{knot}" stroke="#a26d39" stroke-width="4" d="M-24 -24H24V24H-24Z"/>
        <path fill="#d2a55e" d="M0 -31L7 -12L21 -21L12 -7L31 0L12 7L21 21L7 12L0 31L-7 12L-21 21L-12 7L-31 0L-12 -7L-21 -21L-7 -12Z"/>
        <circle r="11" fill="{band}"/><circle r="6" fill="#e2b66d"/>
      </g>
    </defs>
    <g fill="none">
      <rect x="41" y="41" width="942" height="686" stroke="#34241d" stroke-width="82"/>
      <rect x="43" y="43" width="938" height="682" stroke="#9b693e" stroke-width="72"/>
      <rect x="43" y="43" width="938" height="682" stroke="#593322" stroke-width="64"/>
      <rect x="52" y="52" width="920" height="664" stroke="#c39959" stroke-width="56"/>
      <rect x="52" y="52" width="920" height="664" stroke="{band}" stroke-width="48"/>
      <rect x="17" y="17" width="990" height="734" stroke="#d0a166" stroke-width="5" stroke-dasharray="4 5"/>
      <rect x="88" y="88" width="848" height="592" stroke="#af7944" stroke-width="3"/>
    </g>
    {"".join(runs)}{bosses}
    </svg>"""


def render(svg: str) -> Image.Image:
    data = resvg_py.svg_to_bytes(svg_string=svg, zoom=2, skip_system_fonts=True)
    return Image.open(BytesIO(data)).convert("RGBA")


def weave(art: Image.Image, seed: int) -> Image.Image:
    rng = np.random.default_rng(seed)
    width, height = RUG

    def dye(cols: int, rows: int) -> np.ndarray:
        field = Image.fromarray(rng.standard_normal((rows, cols), dtype=np.float32))
        return np.asarray(field.resize(RUG, Image.Resampling.BICUBIC))

    # A knot strays slightly from its cartoon. Keep the displacement correlated
    # across a few adjacent stitches so the mip chain doesn't pick up white noise.
    y, x = np.indices((height, width))
    dy = np.rint(1.3 * dye(190, 90) + dye(15, 9)).astype(int)
    dx = np.rint(1.1 * dye(100, 205) + dye(15, 9)).astype(int)
    cloth = np.asarray(art.convert("RGB"))
    yy = (2 * y + dy).clip(0, 2 * height - 2)
    xx = (2 * x + dx).clip(0, 2 * width - 2)
    wool = sum(
        cloth[yy + j, xx + i].astype(np.float32) * 0.25 for i in (0, 1) for j in (0, 1)
    )
    twill = np.cos(np.pi * (x + y // 2) / 2) + 0.6 * np.cos(np.pi * y / 2)
    nap = (
        4 * dye(24, 18)
        + 3 * dye(6, 155)
        + 2 * dye(260, 42)
        + 3 * twill
        + 4 * dye(width, height)
    )
    wool += (0.55 + wool / 160) * nap[..., None]
    return Image.fromarray(wool.clip(0, 255).astype(np.uint8))


def glazing(jewel: str) -> str:
    """The visible head is a semicircle of radius 256, centred at (256, 256)."""
    side = "".join(
        f'<path d="M18 {y}H57"/><path fill="{jewel}" d="M37 {y + 9}L55 {y + 50}L37 {y + 91}L19 {y + 50}Z"/>'
        for y in range(256, 1256, 100)
    )
    arch = "".join(
        f'<path transform="rotate({angle} 0 256)" fill="{jewel}" d="M0 16L38 39L0 56L-38 39Z"/>'
        for angle in range(-80, 81, 20)
    )
    return f"""
    <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"
         width="512" height="1280" viewBox="-256 0 512 1280" stroke="#372323" stroke-width="6" stroke-linejoin="round">
      <defs>
        <pattern id="quarries" width="176" height="240" patternUnits="userSpaceOnUse">
          <rect width="176" height="240" fill="#ffc369" stroke="none"/>
          <path stroke="none" fill="#eeb15e" d="M0 0H88L0 120Z M176 240H88L176 120Z"/>
          <path fill="#ffdc89" d="M88 0L176 120L88 240L0 120Z"/>
          <path d="M0 0V240M176 0V240M0 0H176M0 240H176"/>
          <path fill="#e6974e" d="M88 -28L108 0L88 28L68 0ZM88 212L108 240L88 268L68 240ZM-20 120L0 92L20 120L0 148ZM156 120L176 92L196 120L176 148Z"/>
        </pattern>
        <g id="side">{side}</g>
      </defs>
      <rect x="-256" width="512" height="1280" fill="#322020"/>
      <path fill="#db8941" d="M-246 1269V256A246 246 0 0 1 246 256V1269Z"/>
      <path fill="#ffca67" d="M-234 1256V256A234 234 0 0 1 234 256V1256Z"/>
      <use xlink:href="#side" transform="translate(-256 0)"/>
      <use xlink:href="#side" transform="translate(256 0) scale(-1 1)"/>
      {arch}
      <path fill="{jewel}" d="M-202 1237V256A202 202 0 0 1 202 256V1237Z"/>
      <path fill="url(#quarries)" d="M-187 1219V256A187 187 0 0 1 187 256V1219Z"/>
    </svg>"""


def glass(art: Image.Image, seed: int) -> Image.Image:
    """Break up transmitted colour with ripples, inclusions and thick edges."""
    rng = np.random.default_rng(seed)

    def ripples(cols: int, rows: int) -> np.ndarray:
        field = Image.fromarray(rng.standard_normal((rows, cols), dtype=np.float32))
        return np.asarray(field.resize(LANCET, Image.Resampling.BICUBIC))

    panel = art.convert("RGB").resize(LANCET, Image.Resampling.LANCZOS)
    lead = Image.fromarray((np.asarray(panel).max(axis=2) < 85).astype(np.uint8) * 255)
    edge = np.asarray(lead.filter(ImageFilter.GaussianBlur(5)), dtype=np.float32) / 255
    ripple = (
        0.10 * ripples(17, 30)
        + 0.05 * ripples(29, 167)
        + 0.055 * ripples(120, 315)
        + 0.03 * ripples(*LANCET)
    )
    transmission = np.clip(1.01 - 1.2 * edge + ripple, 0.66, 1.3)
    color = np.asarray(panel, dtype=np.float32) * transmission[..., None]
    return Image.fromarray(color.clip(0, 255).astype(np.uint8))


def digest(path: Path) -> str:
    return sha256(path.read_bytes()).hexdigest()


def main() -> None:
    OUTPUT.mkdir(exist_ok=True, parents=True)
    sheet = Image.new("RGB", (3 * 512, 384 + 640), "#251a17")
    assets = []
    for i, (name, band, knot, jewel) in enumerate(
        [
            ("observatory", "#292630", "#535470", "#445c9c"),
            ("music", "#502329", "#923f39", "#b33440"),
            ("glasshouse", "#24362a", "#815036", "#31835a"),
        ]
    ):
        for kind, size in (("rug", RUG), ("lancet", LANCET)):
            source = SOURCE / (f"{name}.svg" if kind == "rug" else f"{name}-lancet.svg")
            art = render(source.read_text(encoding="utf-8"))
            if kind == "rug":
                art.alpha_composite(render(border(band, knot)))
                image = weave(art, 3378 + i)
                pos = (i * 512, 0)
            else:
                art = Image.alpha_composite(render(glazing(jewel)), art)
                image = glass(art, 9171 + i)
                pos = (i * 512 + 128, 384)
            assert art.getchannel("A").getextrema() == (255, 255)
            dest = OUTPUT / f"{name}-{kind}.webp"
            image.save(dest, quality=90, method=6)
            with Image.open(dest) as decoded:
                decoded.load()
                assert decoded.mode == "RGB" and decoded.size == size
                sheet.paste(
                    decoded.resize(
                        (size[0] // 2, size[1] // 2), Image.Resampling.LANCZOS
                    ),
                    pos,
                )
            assets.append(
                {
                    "path": dest.relative_to(ROOT).as_posix(),
                    "source": source.relative_to(ROOT).as_posix(),
                    "sourceSha256": digest(source),
                    "sha256": digest(dest),
                    "bytes": dest.stat().st_size,
                    "width": size[0],
                    "height": size[1],
                    "mode": "RGB",
                }
            )
            print(dest.name, dest.stat().st_size, digest(dest))
    sheet.save(SOURCE / "review.jpg", quality=93, subsampling=0)
    script = Path(__file__).resolve()
    record = {
        "generator": script.relative_to(ROOT).as_posix(),
        "generatorSha256": digest(script),
        "origin": "Original vector drawings and procedural surfaces for Clockwork Spire. No third-party art or paid generation.",
        "colorSpace": "sRGB",
        "assets": assets,
    }
    (SOURCE / "provenance.json").write_text(
        json.dumps(record, indent=2) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    main()
