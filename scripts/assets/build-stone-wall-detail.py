# /// script
# dependencies = ["numpy==2.5.5", "pillow==13.0.0"]
# ///
"""Build an original periodic, linear 1.25 m limestone detail tile. Run with uv run."""

import hashlib
import json
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SIZE = 512
SEED = 81317


def limestone() -> np.ndarray:
    rng = np.random.default_rng(SEED)
    y, x = np.mgrid[:SIZE, :SIZE] / SIZE

    def noise(nx: int, ny: int, v: np.ndarray = y) -> np.ndarray:
        grid = rng.standard_normal((ny, nx))
        i, j = np.floor(x * nx).astype(int), np.floor(v * ny).astype(int)
        a, b = x * nx - i, v * ny - j
        a, b = a * a * (3 - 2 * a), b * b * (3 - 2 * b)
        top = (1 - a) * grid[j % ny, i] + a * grid[j % ny, (i + 1) % nx]
        bottom = (1 - a) * grid[(j + 1) % ny, i] + a * grid[(j + 1) % ny, (i + 1) % nx]
        return (1 - b) * top + b * bottom

    # Displace sediment beds before sampling so all channels follow the same grain.
    warp = y + 0.024 * noise(3, 4) + 0.005 * noise(11, 8) + 0.002 * noise(46, 35)
    beds = noise(7, 34, warp) + 0.52 * noise(24, 93, warp)
    rock = noise(8, 7) + 0.63 * noise(18, 21) + 0.38 * noise(48, 42)
    grit = noise(127, 116) + 0.55 * noise(244, 230)
    chips = np.clip((noise(56, 53) + 0.29 * grit - 1.36) * 2.1, 0, 1)
    pores = np.clip((grit - 1.42) * 1.9, 0, 1)
    cleft = np.clip(1 - 8 * np.abs(rock + 0.15 * beds), 0, 1) * np.clip(beds, 0, 1)
    # Closely spaced diagonal tools leave broken grooves across isolated dressed patches.
    rake = noise(28, 96, y + 0.5 * x + 0.026 * noise(3, 3))
    cuts = np.clip(1.4 * rake, 0, 1) * np.clip(1.6 * (noise(9, 8) - 0.45), 0, 1)
    flakes = np.clip(4 * (noise(18, 25, warp) + 0.14 * grit - 0.62), 0, 1)
    # Height in texels. The gradual facets, flakes and pockets share a single relief.
    facets = np.abs(noise(21, 19) + 0.09 * grit)
    h = (
        1.8 * rock
        + 0.77 * beds
        + 1.21 * facets
        + 0.11 * grit
        - 1.4 * chips
        - 0.64 * pores
        - cleft
        - 0.91 * cuts
        - 1.27 * flakes
    )
    tone = (
        0.539
        - 0.078 * cuts
        - 0.082 * flakes
        + 0.068 * rock
        + 0.046 * beds
        + 0.022 * grit
        - 0.16 * chips
        - 0.19 * pores
        - 0.21 * cleft
    )
    dx, dy = [(np.roll(h, 1, axis) - np.roll(h, -1, axis)) * 0.5 for axis in (1, 0)]
    length = np.sqrt(1 + dx * dx + dy * dy)
    rgb = np.stack(
        (np.clip(tone, 0.09, 0.87), 0.5 + 0.5 * dx / length, 0.5 - 0.5 * dy / length),
        axis=2,
    )
    return np.rint(255 * rgb).astype(np.uint8)


def main() -> None:
    image = limestone()
    for axis in (0, 1):
        a = np.moveaxis(image.astype(float), axis, 0)
        if np.abs(a[0] - a[-1]).mean() > 1.5 * np.abs(np.diff(a, axis=0)).mean():
            raise ValueError(f"Discontinuous limestone tile on axis {axis}")
    output = ROOT / "public/assets/props/stone-dungeon-kit/limestone-detail.png"
    Image.fromarray(image).save(output)
    record = {
        "source": "Original procedural limestone, no external inputs",
        "generator": "scripts/assets/build-stone-wall-detail.py",
        "generatorSha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
        "seed": SEED,
        "runtime": str(output.relative_to(ROOT)),
        "sha256": hashlib.sha256(output.read_bytes()).hexdigest(),
        "tileMetres": 1.25,
        "size": SIZE,
        "channels": "Linear RGB. R is half the tint and cavity multiplier, GB are encoded tangent normal XY (+Y up).",
        "ownerApproval": "pending",
    }
    path = ROOT / "assets-source/props/stone-dungeon-kit/wall-detail.json"
    path.write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
