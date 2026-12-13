# /// script
# dependencies = ["numpy==2.5.5", "pillow==13.0.0"]
# ///
"""Generate the periodic, two-metre soffit relief with uv run scripts/assets/build-stone-coffer.py."""

import hashlib
import json
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SIZE = 512


def coffer() -> np.ndarray:
    # Distances are metres. The architrave continues halfway into each adjoining bay.
    y, x = (np.mgrid[:SIZE, :SIZE] + 0.5) * (2 / SIZE) - 1
    u, v = np.maximum(abs(x), abs(y)), np.minimum(abs(x), abs(y))
    octagon = np.maximum(u, (u + v) * np.sqrt(0.5))

    def profile(d: np.ndarray, *knots: tuple[float, float]) -> np.ndarray:
        return np.interp(d, *zip(*knots, strict=True))

    def bead(d: np.ndarray, radius: float, width: float) -> np.ndarray:
        return np.sqrt(np.clip(1 - ((d - radius) / width) ** 2, 0, 1))

    # Recessed field, cavetto, stepped fillets, rounded outer moulding and brass string.
    rim = profile(
        octagon,
        (0.58, 0),
        (0.64, -0.009),
        (0.654, 0.005),
        (0.668, 0.005),
        (0.683, -0.003),
        (0.708, 0.028),
        (0.75, 0.044),
        (0.766, 0.067),
        (0.801, 0.067),
        (0.812, 0.05),
        (0.854, 0.05),
        (0.869, 0.037),
    )
    rim += 0.021 * bead(octagon, 0.833, 0.021)
    brass = bead(octagon, 0.785, 0.009)
    h = rim + 0.006 * brass
    # Four fluted spandrels meet at a small, pinned diamond on each rib crossing.
    corner = 2 - u - v
    h += profile(
        corner,
        (0.18, 0.058),
        (0.2, 0.028),
        (0.23, 0.028),
        (0.24, 0.003),
        (0.26, -0.008),
        (0.29, 0),
    )
    h += 0.013 * bead(corner, 0.38, 0.036) + 0.008 * bead(corner, 0.48, 0.017)
    pin = np.hypot(0.934 - u, 0.934 - v)
    h += 0.017 * bead(pin, 0, 0.031) - 0.007 * bead(pin, 0.038, 0.006)
    brass += (pin < 0.031) + bead(corner, 0.215, 0.009)
    # Eight lancets radiate from the central boss. Each is cut into the field with a raised spine.
    r = np.hypot(x, y)
    theta = np.arctan2(v, u) - np.pi / 8
    blade = np.abs(np.sin(theta) * r) + 0.32 * np.abs(r - 0.34)
    h += profile(
        blade, (0, 0.022), (0.047, 0.01), (0.066, -0.007), (0.076, 0.006), (0.084, 0)
    ) * np.clip((r - 0.145) / 0.05, 0, 1)
    h += 0.013 * bead(r, 0.567, 0.013)
    h += profile(
        r,
        (0, 0.058),
        (0.099, 0.042),
        (0.11, 0.021),
        (0.139, 0.021),
        (0.15, -0.008),
        (0.16, 0),
    )
    brass += bead(r, 0.125, 0.012)
    dx, dy = [
        (np.roll(h, 1, axis) - np.roll(h, -1, axis)) * SIZE / 4 for axis in (1, 0)
    ]
    length = np.sqrt(1 + dx * dx + dy * dy)
    # A local height horizon darkens grooves on either side without baking a light direction.
    cavity = np.zeros_like(h)
    for distance in (3, 12, 28):
        high = sum(
            np.maximum(0, np.roll(h, sign * distance, axis) - h)
            for sign in (-1, 1)
            for axis in (0, 1)
        )
        cavity += high * (1.1 / distance)
    tone = np.clip(0.63 + 2.75 * h - cavity * 12, 0.14, 1)
    rgba = np.stack(
        (brass, 0.5 + 0.5 * dx / length, 0.5 - 0.5 * dy / length, tone), axis=2
    )
    return np.rint(255 * np.clip(rgba, 0, 1)).astype(np.uint8)


def main() -> None:
    tile = coffer()
    for axis in (0, 1):
        a = np.moveaxis(tile.astype(float), axis, 0)
        if np.abs(a[0] - a[-1]).mean() > 1.5 * np.abs(np.diff(a, axis=0)).mean():
            raise ValueError(f"Discontinuous coffer on axis {axis}")
    output = ROOT / "public/assets/props/stone-dungeon-kit/coffer-relief.png"
    Image.fromarray(tile).save(output)
    record = {
        "source": "Original procedural octagonal mouldings and carved lancets, no external inputs",
        "generator": str(Path(__file__).resolve().relative_to(ROOT)),
        "generatorSha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
        "runtime": str(output.relative_to(ROOT)),
        "sha256": hashlib.sha256(output.read_bytes()).hexdigest(),
        "tileMetres": 2.0,
        "size": SIZE,
        "channels": "Linear RGBA8. R brass inlay, GB encoded tangent normal XY (+Y up), A cavity and tint.",
        "ownerApproval": "pending",
    }
    path = ROOT / "assets-source/props/stone-dungeon-kit/coffer-relief.json"
    path.write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
