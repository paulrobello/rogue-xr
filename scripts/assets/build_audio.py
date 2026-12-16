"""Deterministic audio mastering for Clockwork Spire (P5-T8).

Usage: python3 -I scripts/assets/build_audio.py [--only id,id] [--out DIR] [--music-src DIR]
                                                 [--derived DIR] [--no-provenance]

Sources are immutable (assets-source/audio/sfx/raw/*.mp3, assets-source/audio/music/*.wav).
For each cue: decode to 48 kHz float, trim leading and trailing silence, fade the edges, fold
positional cues to mono, apply ONE linear gain toward the loudness target limited by the true-peak
ceiling, write a lossless float WAV intermediate, encode Ogg Opus, then decode the Opus file and
measure that (integrated LUFS, true peak, momentary max, duration, frames). If the lossy encode
overshoots the ceiling the gain is reduced by the measured overshoot and the encode repeated.
Nothing uses loudnorm, so the build never silently switches to a dynamic ride.

Targets (PRD slice proposal, newly defined here): SFX -16 LUFS integrated, music -18 LUFS, true
peak at most -1.0 dBTP. A cue whose crest factor cannot reach its loudness target under the peak
ceiling is mastered to the ceiling and reported as a deviation, never retargeted.

Music is optional: a cue with no source WAV is skipped (the runtime plays its fallback cue or
silence). The cue list and each cue's loop flag come from assets-source/audio/music/cues.json.
Loops get an equal-power tail-over-head crossfade that retains the start sample position, so the
wrap rejoins the correct material. One-shots are cut to optional start_s/end_s, trimmed of
silence and given a short raised-cosine fade out, so their natural ending is kept.

Outputs: public/assets/audio/{sfx,music}/<id>.ogg, public/assets/audio/report.json,
assets-source/audio/provenance.json, assets-source/audio/derived/<id>.wav (lossless intermediates).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import runpy
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]


def repo_relative(output: bytes) -> str:
    """Tool output with the checkout's absolute path removed, so reports carry no machine paths."""
    return output.decode().strip().replace(f"{ROOT}/", "")
AUDIO_SRC = ROOT / "assets-source" / "audio"
SR = 48000
SFX_LUFS = -16.0
MUSIC_LUFS = -18.0
TRUE_PEAK_CEILING = -1.0
LOUDNESS_TOLERANCE_LU = 1.0
# p99.9 is a noisy estimator and Opus re-quantizes the edges, so a wrap step up to 1.25x of it passes.
# The strict ratio is still reported, and check-audio-loops.py applies its own strict rule.
SEAM_RATIO_LIMIT = 1.25
MONO_CANCELLATION_LIMIT_DB = 1.5
SIDE_SCALES = (1.0, 0.7, 0.5, 0.35, 0.0)
SILENCE_BELOW_PEAK_DB = -50.0
SILENCE_ABS_FLOOR = 10 ** (-80 / 20)


def silence_floor(x: np.ndarray) -> float:
    """Samples below this are silence: 50 dB under the clip's own peak, never above -80 dBFS."""
    return max(float(np.abs(x).max()) * 10 ** (SILENCE_BELOW_PEAK_DB / 20), SILENCE_ABS_FLOOR)
SHORT_CLIP_S = 1.0
MUSIC_CUES_FILE = AUDIO_SRC / "music" / "cues.json"
ONE_SHOT_FADE_OUT_S = 0.25


def music_cues() -> list[dict]:
    """The music cue list (id, loop flag, ...) in first-heard order, shared with the runtime registry."""
    return json.loads(MUSIC_CUES_FILE.read_text())["cues"]
OPUS_KBPS = {"sfx-mono": 64, "sfx-stereo": 96, "music": 128}
SKILL_SCRIPTS = Path.home() / ".claude" / "skills" / "create-game-audio-assets" / "scripts"

FFMPEG = "ffmpeg"


def run(cmd: list[str], **kw) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, capture_output=True, **kw)


def rel(path: Path) -> str:
    return str(path.relative_to(ROOT)) if path.is_relative_to(ROOT) else str(path)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    return sha256_bytes(path.read_bytes())


def decode(path: Path, channels: int = 2) -> np.ndarray:
    """Decode any file to float32 (frames, channels) at 48 kHz."""
    proc = run([FFMPEG, "-nostdin", "-v", "error", "-i", str(path), "-f", "f32le",
                "-ar", str(SR), "-ac", str(channels), "-"])
    if proc.returncode != 0:
        raise SystemExit(f"decode failed for {path}: {proc.stderr.decode()}")
    return np.frombuffer(proc.stdout, dtype="<f4").reshape(-1, channels).copy()


def probe(path: Path) -> dict:
    proc = run(["ffprobe", "-v", "error", "-show_entries",
                "stream=codec_name,sample_rate,channels:format=duration", "-of", "json", str(path)])
    info = json.loads(proc.stdout)
    stream = info["streams"][0]
    return {
        "codec": stream["codec_name"],
        "sample_rate": int(stream["sample_rate"]),
        "channels": int(stream["channels"]),
        "duration_s": round(float(info["format"]["duration"]), 4),
    }


def write_wav_f32(path: Path, data: np.ndarray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    proc = run([FFMPEG, "-nostdin", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR),
                "-ac", str(data.shape[1]), "-i", "-", "-c:a", "pcm_f32le", "-fflags", "+bitexact",
                "-flags:a", "+bitexact", str(path)], input=data.astype("<f4").tobytes())
    if proc.returncode != 0:
        raise SystemExit(f"wav write failed: {proc.stderr.decode()}")


def procedural_clockwork_chime(cue: dict, path: Path) -> None:
    """Write a reproducible struck-bell source with a fundamental and two decaying partials."""
    settings = cue["procedural"]
    t = np.arange(round(float(settings["duration_seconds"]) * SR), dtype=np.float64) / SR
    envelope = np.minimum(1.0, t / 0.004) * np.exp(-4.8 * t)
    fundamental = float(settings["fundamental_hz"])
    signal = envelope * sum(
        amplitude * np.sin(2 * np.pi * fundamental * ratio * t)
        for ratio, amplitude in ((1.0, 0.8), (2.01, 0.28), (3.03, 0.12))
    ) * 0.42
    write_wav_f32(path, signal.astype(np.float32)[:, None])


def procedural_healing_chime(cue: dict, path: Path) -> None:
    """Write a reproducible warm ascending three-note restorative chime."""
    settings = cue["procedural"]
    t = np.arange(round(float(settings["duration_seconds"]) * SR), dtype=np.float64) / SR
    signal = np.zeros_like(t)
    for index, fundamental in enumerate(settings["fundamentals_hz"]):
        start = index * 0.18
        local = np.maximum(0.0, t - start)
        active = (t >= start).astype(np.float64)
        envelope = np.minimum(1.0, local / 0.006) * np.exp(-4.9 * local)
        signal += active * envelope * sum(
            amplitude * np.sin(2 * np.pi * fundamental * ratio * local)
            for ratio, amplitude in ((1.0, 0.8), (2.0, 0.20), (3.01, 0.08))
        ) * 0.30
    write_wav_f32(path, signal.astype(np.float32)[:, None])


def procedural_pendulum_tick(cue: dict, path: Path) -> None:
    """A short wooden knock with the brighter contact of the brass escapement."""
    settings = cue["procedural"]
    t = np.arange(round(settings["duration_seconds"] * SR), dtype=np.float64) / SR
    attack = np.minimum(1.0, t / 0.0015)
    signal = sum(
        level * np.sin(2 * np.pi * frequency * t) * np.exp(-t / decay)
        for frequency, decay, level in settings["partials"]
    )
    write_wav_f32(path, (attack * signal).astype(np.float32)[:, None])


def procedural_dungeon(cue: dict, path: Path) -> None:
    """Create the original deterministic dungeon loop and creature one-shots."""
    settings = cue["procedural"]
    kind = settings["kind"]
    rng = np.random.default_rng(int(settings["seed"]))
    n = round(float(settings["duration_seconds"]) * SR)
    t = np.arange(n, dtype=np.float64) / SR
    y = np.zeros(n, dtype=np.float64)

    def tone(at: float, length: float, hz: float, level: float, decay: float,
             bend: float = 0.0) -> None:
        start = round(at * SR)
        count = min(round(length * SR), n - start)
        if count <= 0:
            return
        local = np.arange(count, dtype=np.float64) / SR
        env = np.minimum(1.0, local / 0.0015) * np.exp(-local / decay)
        phase = 2 * np.pi * (hz * local + bend * local * local / max(length, 1e-6))
        y[start:start + count] += np.sin(phase) * env * level

    def texture(at: float, length: float, level: float, decay: float, smooth: int) -> None:
        start = round(at * SR)
        count = min(round(length * SR), n - start)
        if count <= 0:
            return
        raw = rng.standard_normal(count)
        if smooth > 1:
            raw = np.convolve(raw, np.ones(smooth) / smooth, mode="same")
        env = np.minimum(1.0, np.arange(count) / max(1, round(0.002 * SR)))
        env *= np.exp(-np.arange(count) / max(1.0, decay * SR))
        y[start:start + count] += raw * env * level

    if kind == "torch-crackle":
        # Integer-cycle bed and no event within 0.7 s of either edge keep the source natively loopable.
        bed = 0.012 * np.sin(2 * np.pi * 73 * t) + 0.008 * np.sin(2 * np.pi * 113 * t)
        control_t = np.linspace(0.0, float(settings["duration_seconds"]), 241, endpoint=False)
        control = np.interp(t, control_t, rng.normal(0.0, 1.0, len(control_t)))
        y += bed + control * 0.004
        for at, hz, level in ((0.82, 1850, 0.035), (2.14, 2360, 0.028), (3.73, 1620, 0.032),
                               (5.31, 2780, 0.026), (6.92, 2050, 0.031), (8.44, 2490, 0.027)):
            tone(at, 0.055, hz, level, 0.014)
            texture(at, 0.045, level * 0.42, 0.012, 5)
        y *= 0.85
    elif kind == "chain-wind":
        texture(0.03, 0.62, 0.20, 0.24, 7)
        tone(0.04, 0.64, 92, 0.18, 0.28, -22)
        for at, hz in ((0.17, 620), (0.31, 760), (0.47, 910)):
            tone(at, 0.085, hz, 0.20, 0.035)
            tone(at, 0.10, hz * 1.87, 0.07, 0.028)
        texture(0.64, 0.22, 0.12, 0.08, 3)
        tone(0.86, 0.20, 1180, 0.26, 0.055)
        tone(1.02, 0.30, 154, 0.38, 0.12)
    elif kind == "scarab-scrape":
        texture(0.025, 0.48, 0.22, 0.24, 13)
        tone(0.03, 0.52, 138, 0.19, 0.30, 18)
        tone(0.09, 0.34, 312, 0.10, 0.16, 28)
        for at, hz in ((0.57, 1810), (0.70, 2240), (0.84, 1950)):
            tone(at, 0.075, hz, 0.22, 0.026)
            tone(at, 0.10, hz * 0.53, 0.09, 0.035)
        tone(0.98, 0.20, 280, 0.18, 0.08)
    elif kind == "valvehouse-leak":
        # Continuous dry hiss with a periodic control envelope; integer-period modulation keeps
        # the 9-second endpoints identical enough for a native loop without a crossfade.
        control = 0.72 + 0.18 * np.sin(2 * np.pi * 2 * t / float(settings["duration_seconds"]))
        raw = rng.standard_normal(n)
        smooth = np.convolve(raw, np.ones(31) / 31, mode="same")
        y += (raw * 0.020 + smooth * 0.12) * control
        y += 0.018 * np.sin(2 * np.pi * 141 * t) * control
        y *= 0.78
    else:
        raise ValueError(f"unknown dungeon cue kind: {kind}")
    peak = max(np.max(np.abs(y)), 1e-9)
    write_wav_f32(path, (y / peak * 0.72).astype(np.float32)[:, None])


def procedural_puzzle_door(cue: dict, path: Path) -> None:
    """Deterministic one-shot door cues built from seeded noise, impacts, and resonators."""
    settings = cue["procedural"]
    rng = np.random.default_rng(int(settings["seed"]))
    n = round(float(settings["duration_seconds"]) * SR)
    t = np.arange(n, dtype=np.float64) / SR
    y = np.zeros(n, dtype=np.float64)

    def noise(at: float, length: float, level: float, decay: float, color: float = 0.0) -> None:
        start, count = round(at * SR), min(round(length * SR), n - round(at * SR))
        if count <= 0:
            return
        raw = rng.standard_normal(count)
        if color:
            raw = np.cumsum(raw)
            raw -= raw.mean()
            raw /= max(np.max(np.abs(raw)), 1e-9)
        env = np.exp(-np.arange(count) / max(decay * SR, 1.0))
        y[start:start + count] += raw * env * level

    def tone(at: float, length: float, hz: float, level: float, decay: float = 0.5,
             bend: float = 0.0) -> None:
        start, count = round(at * SR), min(round(length * SR), n - round(at * SR))
        if count <= 0:
            return
        local = np.arange(count) / SR
        env = np.minimum(1.0, local / 0.002) * np.exp(-local / decay)
        phase = 2 * np.pi * (hz * local + bend * local * local / max(length, 1e-6))
        y[start:start + count] += np.sin(phase) * env * level

    kind = settings["kind"]
    if kind == "pressure":
        noise(0.02, 1.55, 0.22, 0.34, 0.0)
        tone(0.10, 1.20, 92, 0.18, 0.55, -18)
        tone(0.04, 0.12, 740, 0.34, 0.035)
        tone(1.42, 0.32, 64, 0.50, 0.10)
    elif kind == "counterweight":
        for at, hz in ((0.08, 185), (0.22, 240), (0.37, 305), (0.54, 370)):
            tone(at, 0.13, hz, 0.25, 0.05)
        noise(0.58, 1.0, 0.20, 0.30, 0.0)
        tone(0.68, 1.0, 72, 0.32, 0.42, 14)
        tone(1.73, 0.30, 58, 0.48, 0.12)
    elif kind == "service":
        tone(0.03, 0.08, 980, 0.46, 0.025)
        tone(0.15, 0.72, 210, 0.22, 0.30, -22)
        tone(0.63, 0.18, 120, 0.34, 0.08)
    elif kind == "thorn":
        noise(0.02, 1.15, 0.14, 0.17, 0.75)
        for at, hz in ((0.11, 430), (0.24, 610), (0.42, 520), (0.65, 690)):
            noise(at, 0.14, 0.16, 0.045, 0.65)
            tone(at, 0.12, hz, 0.14, 0.045, 20)
        tone(0.90, 0.30, 260, 0.22, 0.13)
    elif kind == "ink":
        tone(0.08, 1.25, 180, 0.18, 0.62, 14)
        tone(0.10, 1.10, 270, 0.13, 0.55, 12)
        tone(0.18, 0.75, 620, 0.12, 0.30, 38)
        noise(0.24, 0.95, 0.06, 0.22, 0.9)
        tone(1.24, 0.30, 92, 0.42, 0.11)
    elif kind == "stillwind":
        noise(0.02, 1.92, 0.14, 0.95, 0.0)
        tone(0.02, 1.95, 74, 0.13, 1.5, -34)
        for at in (0.48, 0.86, 1.22, 1.53):
            tone(at, 0.22, 430, 0.15, 0.18, -80)
        tone(1.76, 0.30, 120, 0.34, 0.12)
    elif kind == "mirror":
        tone(0.04, 1.55, 360, 0.19, 0.72, 35)
        tone(0.04, 1.35, 710, 0.13, 0.58, 42)
        tone(0.17, 0.45, 1420, 0.10, 0.25, 80)
        tone(1.32, 0.30, 160, 0.34, 0.13)
    elif kind == "astral":
        tone(0.04, 1.65, 105, 0.22, 0.80, 22)
        tone(0.04, 1.55, 210, 0.15, 0.75, 26)
        noise(0.12, 1.45, 0.11, 0.55, 0.0)
        tone(0.22, 0.16, 520, 0.18, 0.06)
        tone(1.68, 0.30, 68, 0.42, 0.13)
    elif kind == "prism":
        # Three quiet crystalline contacts, then a restrained brass guide slide and seat.
        for at, hz in ((0.06, 1760), (0.23, 1980), (0.41, 2210)):
            tone(at, 0.20, hz, 0.22, 0.12, 90)
            tone(at, 0.26, hz * 1.51, 0.08, 0.10, 120)
        tone(0.58, 0.86, 148, 0.17, 0.62, -24)
        noise(0.58, 0.82, 0.055, 0.48, 0.0)
        tone(1.31, 0.28, 82, 0.40, 0.12)
    elif kind == "dispatch":
        # Hollow capsule clatter, pneumatic release, then ribbed shutter and two lugs.
        for at, hz in ((0.05, 620), (0.18, 760), (0.31, 540)):
            tone(at, 0.12, hz, 0.25, 0.045)
            tone(at, 0.16, hz * 1.93, 0.09, 0.035)
        noise(0.40, 0.74, 0.18, 0.22, 0.0)
        tone(0.40, 0.92, 96, 0.18, 0.46, -10)
        for at, hz in ((0.86, 180), (1.00, 210), (1.14, 240), (1.28, 270)):
            tone(at, 0.18, hz, 0.17, 0.09)
        tone(1.42, 0.25, 118, 0.36, 0.10)
        tone(1.58, 0.18, 145, 0.30, 0.07)
    else:
        raise ValueError(f"unknown puzzle-door cue kind: {kind}")
    peak = max(np.max(np.abs(y)), 1e-9)
    write_wav_f32(path, (y / peak * 0.72).astype(np.float32)[:, None])


def procedural_heavy_fixtures(cue: dict, path: Path) -> None:
    """Create short one-shots for pumps, grilles and heavy mechanical doors."""
    settings = cue["procedural"]
    rng = np.random.default_rng(int(settings["seed"]))
    n = round(float(settings["duration_seconds"]) * SR)
    t = np.arange(n, dtype=np.float64) / SR
    y = np.zeros(n, dtype=np.float64)

    def noise(at: float, length: float, level: float, decay: float, smooth: int = 1) -> None:
        start = round(at * SR)
        count = min(round(length * SR), n - start)
        if count <= 0:
            return
        raw = rng.standard_normal(count)
        if smooth > 1:
            raw = np.convolve(raw, np.ones(smooth) / smooth, mode="same")
        local = np.arange(count, dtype=np.float64) / SR
        env = np.minimum(1.0, local / 0.002) * np.exp(-local / max(decay, 1e-4))
        y[start:start + count] += raw * env * level

    def partial(at: float, length: float, hz: float, level: float, decay: float, bend: float = 0.0) -> None:
        start = round(at * SR)
        count = min(round(length * SR), n - start)
        if count <= 0:
            return
        local = np.arange(count, dtype=np.float64) / SR
        env = np.minimum(1.0, local / 0.001) * np.exp(-local / max(decay, 1e-4))
        phase = 2 * np.pi * (hz * local + bend * local * local / max(length, 1e-6))
        y[start:start + count] += np.sin(phase) * env * level

    kind = settings["kind"]
    if kind == "borrowed-light-receiver":
        # Bright optical proof: two glass resonances resolve into a dry brass snap.
        partial(0.025, 0.24, 1320, 0.34, 0.16)
        partial(0.105, 0.25, 1760, 0.31, 0.14)
        partial(0.025, 0.34, 2640, 0.14, 0.11)
        partial(0.105, 0.30, 3520, 0.12, 0.095)
        noise(0.285, 0.045, 0.18, 0.014, 3)
        partial(0.285, 0.16, 940, 0.23, 0.045)
        partial(0.288, 0.12, 1880, 0.09, 0.032)
        partial(0.32, 0.30, 510, 0.08, 0.12)
    elif kind == "borrowed-light-open":
        # A counterweighted stone leaf slides free, with ratchet teeth and a final footfall.
        for at, hz in ((0.055, 2140), (0.12, 2320), (0.185, 2490), (0.25, 2660)):
            noise(at, 0.042, 0.16, 0.014, 3)
            partial(at, 0.075, hz, 0.10, 0.025)
        noise(0.16, 0.70, 0.30, 0.42, 19)
        partial(0.16, 0.72, 118, 0.24, 0.42)
        partial(0.19, 0.64, 188, 0.13, 0.32)
        for at, hz in ((0.38, 760), (0.53, 710), (0.68, 650)):
            noise(at, 0.055, 0.13, 0.018, 3)
            partial(at, 0.10, hz, 0.085, 0.038)
        noise(0.84, 0.16, 0.13, 0.045, 2)
        partial(0.85, 0.25, 68, 0.25, 0.11)
        partial(0.852, 0.18, 136, 0.11, 0.075)
    elif kind == "pipe-send":
        # Broad, inharmonic contact transient. No sustained oscillator or pitched reply tone.
        noise(0.018, 0.045, 0.36, 0.012, 3)
        noise(0.090, 0.72, 0.13, 0.32, 9)
        noise(0.095, 0.58, 0.07, 0.20, 25)
        for at, hz, level, decay in ((0.018, 1270, 0.12, 0.018), (0.024, 2030, 0.08, 0.012),
                                     (0.050, 870, 0.05, 0.024)):
            partial(at, 0.10, hz, level, decay)
    elif kind == "grille":
        # Wet masonry reflection, abrasive stone travel, then a heavy iron catch.
        noise(0.035, 0.42, 0.12, 0.21, 17)
        partial(0.055, 0.68, 118, 0.20, 0.32)
        partial(0.075, 0.48, 241, 0.09, 0.19)
        noise(0.18, 0.72, 0.16, 0.34, 5)
        noise(0.82, 0.42, 0.19, 0.18, 3)
        partial(0.84, 0.48, 92, 0.38, 0.20)
        partial(0.86, 0.32, 176, 0.16, 0.11)
        noise(1.19, 0.24, 0.12, 0.08, 2)
        partial(1.22, 0.24, 64, 0.28, 0.09)
    elif kind == "reliquary":
        # Dry stone lock: a short brass bolt release, granular slab travel, then a low seat.
        partial(0.04, 0.075, 1540, 0.28, 0.018)
        partial(0.045, 0.11, 2380, 0.12, 0.022)
        noise(0.18, 1.02, 0.26, 0.55, 5)
        noise(0.24, 0.72, 0.14, 0.46, 13)
        partial(0.18, 0.98, 76, 0.15, 0.46)
        partial(0.21, 0.82, 143, 0.08, 0.31)
        for at, hz, level in ((0.31, 520, 0.10), (0.53, 430, 0.08), (0.76, 610, 0.07), (0.98, 360, 0.06)):
            noise(at, 0.12, level, 0.045, 3)
            partial(at, 0.14, hz, level * 0.38, 0.055)
        noise(1.20, 0.20, 0.10, 0.075, 2)
        partial(1.24, 0.30, 58, 0.36, 0.12)
        partial(1.25, 0.22, 116, 0.16, 0.08)
    elif kind == "valvehouse-gate":
        # Air escapes at release, the rail bumps as the grille climbs, then the top stop seats.
        noise(0.0, 1.07, 0.36, 0.70, 6)
        partial(0.014, 0.87, 92, 0.15, 0.4)
        for at, hz in ((0.18, 410), (0.36, 470), (0.54, 530), (0.72, 590), (0.90, 650)):
            noise(at, 0.14, 0.17, 0.08, 4)
            partial(at, 0.18, hz, 0.12, 0.09)
        noise(1.105, 0.18, 0.15, 0.055, 3)
        partial(1.12, 0.34, 77, 0.37, 0.13)
        partial(1.12, 0.24, 161, 0.22, 0.08)
        partial(1.12, 0.16, 616, 0.115, 0.05)
    elif kind == "pendulum-gallery":
        # Two aligned pendulums catch together, then their light bronze hinges travel and seat.
        noise(0.045, 0.045, 0.21, 0.012, 3)
        partial(0.045, 0.10, 1880, 0.13, 0.022)
        partial(0.052, 0.095, 2360, 0.095, 0.020)
        for at, length, level, smooth in ((0.16, 0.76, 0.118, 17), (0.22, 0.78, 0.110, 23)):
            noise(at, length, level, 0.56, smooth)
            partial(at, length, 186, 0.104, 0.53)
            partial(at + 0.018, length * 0.96, 278, 0.050, 0.32)
            partial(at + 0.030, length * 0.90, 412, 0.025, 0.21)
        noise(1.075, 0.12, 0.13, 0.040, 3)
        partial(1.080, 0.19, 2460, 0.15, 0.045)
        partial(1.086, 0.22, 1810, 0.12, 0.055)
        noise(1.135, 0.11, 0.115, 0.038, 3)
        partial(1.140, 0.19, 2220, 0.14, 0.042)
        partial(1.146, 0.22, 1640, 0.11, 0.050)
        partial(1.145, 0.40, 350, 0.028, 0.22)
    elif kind == "reservoir-fill":
        # A narrow brass inlet fills: focused pipe resonance rises under small water bubbles.
        noise(0.035, 0.58, 0.24, 0.24, 9)
        for at, hz, level in ((0.06, 420, 0.10), (0.18, 560, 0.12), (0.31, 720, 0.14),
                              (0.44, 910, 0.16), (0.54, 1080, 0.14)):
            noise(at, 0.028, level, 0.012, 3)
            partial(at, 0.085, hz, level * 0.72, 0.035)
        partial(0.02, 0.60, 168, 0.28, 0.34)
        partial(0.10, 0.50, 336, 0.095, 0.26)
    elif kind == "reservoir-drain":
        # The water level drops through a thin outlet: hollow gurgles descend into suction.
        noise(0.035, 0.52, 0.26, 0.22, 11)
        for at, hz, level in ((0.06, 980, 0.15), (0.17, 760, 0.14), (0.29, 580, 0.13),
                              (0.41, 410, 0.12), (0.51, 285, 0.10)):
            noise(at, 0.035, level, 0.014, 3)
            partial(at, 0.095, hz, level * 0.65, 0.040)
        partial(0.03, 0.58, 118, 0.50, 0.31, -62)
        partial(0.18, 0.46, 236, 0.16, 0.22, -95)
        noise(0.53, 0.10, 0.10, 0.045, 3)
        partial(0.535, 0.16, 82, 0.34, 0.08)
    elif kind == "reservoir-release":
        # Brass fitting snaps first, then the stone shutter scrapes sideways and seats on its stop.
        noise(0.025, 0.040, 0.32, 0.010, 3)
        partial(0.025, 0.095, 1760, 0.27, 0.020)
        partial(0.029, 0.105, 2920, 0.13, 0.018)
        noise(0.11, 0.50, 0.38, 0.30, 13)
        partial(0.11, 0.55, 104, 0.34, 0.31, 18)
        partial(0.13, 0.48, 208, 0.12, 0.22, 26)
        for at, hz in ((0.18, 190), (0.29, 225), (0.40, 260), (0.49, 300)):
            noise(at, 0.050, 0.10, 0.018, 3)
            partial(at, 0.095, hz, 0.06, 0.035)
        noise(0.64, 0.13, 0.15, 0.050, 3)
        partial(0.645, 0.22, 72, 0.32, 0.10)
        partial(0.647, 0.17, 144, 0.13, 0.070)
    else:
        raise ValueError(f"unknown heavy fixture cue kind: {kind}")
    peak = max(np.max(np.abs(y)), 1e-9)
    write_wav_f32(path, (y / peak * 0.72).astype(np.float32)[:, None])


def procedural_dark_circuit(cue: dict, path: Path) -> None:
    """Create the Dark Circuit's dry electrical bridge and toothed lift cues."""
    settings = cue["procedural"]
    rng = np.random.default_rng(int(settings["seed"]))
    n = round(float(settings["duration_seconds"]) * SR)
    y = np.zeros(n, dtype=np.float64)

    def noise(at: float, length: float, level: float, decay: float, smooth: int = 1) -> None:
        start = round(at * SR)
        count = min(round(length * SR), n - start)
        if count <= 0:
            return
        raw = rng.standard_normal(count)
        if smooth > 1:
            raw = np.convolve(raw, np.ones(smooth) / smooth, mode="same")
        local = np.arange(count, dtype=np.float64) / SR
        env = np.minimum(1.0, local / 0.0008) * np.exp(-local / max(decay, 1e-4))
        y[start:start + count] += raw * env * level

    def tone(at: float, length: float, hz: float, level: float, decay: float, bend: float = 0.0) -> None:
        start = round(at * SR)
        count = min(round(length * SR), n - start)
        if count <= 0:
            return
        local = np.arange(count, dtype=np.float64) / SR
        env = np.minimum(1.0, local / 0.0008) * np.exp(-local / max(decay, 1e-4))
        phase = 2 * np.pi * (hz * local + bend * local * local / max(length, 1e-6))
        y[start:start + count] += np.sin(phase) * env * level

    kind = settings["kind"]
    if kind == "bridge":
        tone(0.018, 0.10, 1260, 0.34, 0.024)
        tone(0.020, 0.08, 2180, 0.16, 0.015)
        noise(0.072, 0.060, 0.23, 0.012, 3)
        tone(0.074, 0.10, 3120, 0.14, 0.026, 160)
        tone(0.17, 0.30, 510, 0.10, 0.12)
    elif kind == "grille-circuit":
        noise(0.018, 0.045, 0.38, 0.010, 3)
        tone(0.020, 0.10, 1760, 0.20, 0.024)
        noise(0.08, 0.70, 0.16, 0.36, 9)
        tone(0.08, 0.73, 96, 0.20, 0.42, -8)
        for at, hz in ((0.13, 420), (0.25, 500), (0.37, 580), (0.49, 660), (0.61, 740)):
            noise(at, 0.050, 0.16, 0.014, 3)
            tone(at, 0.11, hz, 0.12, 0.050)
        noise(0.86, 0.10, 0.20, 0.035, 2)
        tone(0.865, 0.25, 78, 0.38, 0.11)
        tone(0.868, 0.18, 155, 0.18, 0.070)
    else:
        raise ValueError(f"unknown dark circuit cue kind: {kind}")
    peak = max(np.max(np.abs(y)), 1e-9)
    write_wav_f32(path, (y / peak * 0.72).astype(np.float32)[:, None])


def procedural_drum_gallery(cue: dict, path: Path) -> None:
    """Create dry, deterministic reed, index, pin, and grille mechanisms for the Drum Gallery."""
    settings = cue["procedural"]
    rng = np.random.default_rng(int(settings["seed"]))
    n = round(float(settings["duration_seconds"]) * SR)
    y = np.zeros(n, dtype=np.float64)

    def partial(at: float, length: float, hz: float, level: float, decay: float, bend: float = 0.0) -> None:
        start = round(at * SR)
        count = min(round(length * SR), n - start)
        if count <= 0:
            return
        local = np.arange(count, dtype=np.float64) / SR
        env = np.minimum(1.0, local / 0.0007) * np.exp(-local / max(decay, 1e-4))
        phase = 2 * np.pi * (hz * local + bend * local * local / max(length, 1e-6))
        y[start:start + count] += np.sin(phase) * env * level

    def grit(at: float, length: float, level: float, decay: float, smooth: int = 1) -> None:
        start = round(at * SR)
        count = min(round(length * SR), n - start)
        if count <= 0:
            return
        raw = rng.standard_normal(count)
        if smooth > 1:
            raw = np.convolve(raw, np.ones(smooth) / smooth, mode="same")
        local = np.arange(count, dtype=np.float64) / SR
        env = np.minimum(1.0, local / 0.0008) * np.exp(-local / max(decay, 1e-4))
        y[start:start + count] += raw * env * level

    kind = settings["kind"]
    if kind.startswith("reed-"):
        # Each reed is a single dry mechanical stab with a different inharmonic brass body.
        base = {"reed-low": 182.0, "reed-mid": 326.0, "reed-high": 574.0}[kind]
        partial(0.012, 0.30, base, 0.48, 0.075, -18.0)
        partial(0.012, 0.24, base * 2.73, 0.22, 0.042, 22.0)
        partial(0.014, 0.18, base * 5.11, 0.10, 0.025, 34.0)
        grit(0.010, 0.030, 0.16, 0.009, 3)
        partial(0.018, 0.12, base * 0.51, 0.11, 0.028)
    elif kind == "index":
        # The quiet wood/brass tick is deliberately shorter and lower than the reeds.
        grit(0.006, 0.028, 0.12, 0.007, 3)
        partial(0.007, 0.060, 980.0, 0.16, 0.014)
        partial(0.007, 0.043, 2040.0, 0.07, 0.010)
        partial(0.010, 0.080, 248.0, 0.13, 0.026)
    elif kind == "pin":
        grit(0.010, 0.040, 0.19, 0.012, 3)
        partial(0.012, 0.20, 680.0, 0.27, 0.034, -30.0)
        partial(0.012, 0.14, 1430.0, 0.12, 0.022)
        partial(0.155, 0.14, 308.0, 0.34, 0.048)
        grit(0.158, 0.055, 0.14, 0.018, 2)
    elif kind == "grille-open":
        # Keep the lift dry and mechanical: short ratchet teeth and two separated latch chunks.
        # A sustained drum undertone made this gate read as a musical hit instead of a grille.
        for at, hz in ((0.080, 1380.0), (0.155, 1490.0), (0.230, 1600.0), (0.305, 1710.0), (0.380, 1820.0)):
            grit(at, 0.030, 0.15, 0.010, 3)
            partial(at, 0.065, hz, 0.11, 0.018)
        grit(0.505, 0.055, 0.27, 0.016, 3)
        partial(0.510, 0.20, 312.0, 0.47, 0.060, -14.0)
        partial(0.514, 0.14, 624.0, 0.17, 0.040)
        grit(0.700, 0.060, 0.24, 0.018, 2)
        partial(0.705, 0.24, 248.0, 0.40, 0.075, -10.0)
        partial(0.710, 0.18, 496.0, 0.14, 0.052)
    else:
        raise ValueError(f"unknown Drum Gallery cue kind: {kind}")
    y = 0.70 * np.tanh(y / 0.70)
    peak = max(np.max(np.abs(y)), 1e-9)
    write_wav_f32(path, (y / peak * 0.72).astype(np.float32)[:, None])


def procedural_armory_awaken(cue: dict, path: Path) -> None:
    """Create a short clockwork ratchet run ending in two seated steel plates."""
    settings = cue["procedural"]
    rng = np.random.default_rng(int(settings["seed"]))
    n = round(float(settings["duration_seconds"]) * SR)
    y = np.zeros(n, dtype=np.float64)

    def hit(at: float, length: float, hz: float, level: float, decay: float, noise_level: float = 0.0) -> None:
        start = round(at * SR)
        count = min(round(length * SR), n - start)
        if count <= 0:
            return
        local = np.arange(count, dtype=np.float64) / SR
        env = np.minimum(1.0, local / 0.0008) * np.exp(-local / decay)
        y[start:start + count] += np.sin(2 * np.pi * hz * local) * env * level
        if noise_level:
            y[start:start + count] += rng.standard_normal(count) * env * noise_level

    # Six dry brass teeth accelerate toward the activation, with no sustained motor bed.
    for at, hz, level in ((0.035, 2360, 0.22), (0.115, 2520, 0.24), (0.190, 2670, 0.26),
                          (0.260, 2820, 0.28), (0.322, 2970, 0.30), (0.378, 3120, 0.32)):
        hit(at, 0.045, hz, level, 0.014, 0.018)
        hit(at + 0.003, 0.032, hz * 0.53, level * 0.30, 0.018)
    # Two distinct steel plate contacts and a light, short room tail.
    hit(0.470, 0.115, 410, 0.52, 0.055, 0.055)
    hit(0.570, 0.135, 335, 0.58, 0.070, 0.050)
    hit(0.585, 0.170, 820, 0.12, 0.100, 0.012)
    hit(0.620, 0.140, 176, 0.10, 0.110, 0.006)
    peak = max(np.max(np.abs(y)), 1e-9)
    write_wav_f32(path, (y / peak * 0.72).astype(np.float32)[:, None])


def procedural_trellis_keeper(cue: dict, path: Path) -> None:
    """Create dry, deterministic metal leaf and shear contacts for the Trellis Keeper."""
    settings = cue["procedural"]
    rng = np.random.default_rng(int(settings["seed"]))
    n = round(float(settings["duration_seconds"]) * SR)
    y = np.zeros(n, dtype=np.float64)

    def contact(at: float, hz: float, level: float, decay: float, noise_level: float = 0.0) -> None:
        start = round(at * SR)
        count = min(round(0.12 * SR), n - start)
        if count <= 0:
            return
        local = np.arange(count, dtype=np.float64) / SR
        env = np.minimum(1.0, local / 0.0008) * np.exp(-local / decay)
        tone = np.sin(2 * np.pi * hz * local) + 0.28 * np.sin(2 * np.pi * hz * 1.91 * local)
        y[start:start + count] += env * tone * level
        if noise_level:
            y[start:start + count] += rng.standard_normal(count) * env * noise_level

    kind = settings["kind"]
    if kind == "trellis-brace":
        contact(0.025, 2350, 0.18, 0.012, 0.018)
        contact(0.095, 2850, 0.14, 0.010, 0.012)
        contact(0.17, 410, 0.42, 0.075, 0.008)
        contact(0.18, 760, 0.22, 0.045)
    elif kind == "trellis-double-cut":
        contact(0.045, 3200, 0.32, 0.010, 0.018)
        contact(0.205, 1850, 0.39, 0.016, 0.022)
        contact(0.207, 510, 0.16, 0.050)
    else:
        raise ValueError(f"unknown Trellis Keeper cue kind: {kind}")
    write_wav_f32(path, (y / max(np.max(np.abs(y)), 1e-9) * 0.72).astype(np.float32)[:, None])


def procedural_spring_workshop(cue: dict, path: Path) -> None:
    """Create dry, original spring-and-iron workshop one-shots with fixed seeded texture."""
    settings = cue["procedural"]
    rng = np.random.default_rng(int(settings["seed"]))
    n = round(float(settings["duration_seconds"]) * SR)
    t = np.arange(n, dtype=np.float64) / SR
    y = np.zeros(n, dtype=np.float64)

    def noise(at: float, length: float, level: float, decay: float, smooth: int = 1) -> None:
        start = round(at * SR)
        count = min(round(length * SR), n - start)
        if count <= 0:
            return
        raw = rng.standard_normal(count)
        if smooth > 1:
            raw = np.convolve(raw, np.ones(smooth) / smooth, mode="same")
        local = np.arange(count, dtype=np.float64) / SR
        env = np.minimum(1.0, local / 0.001) * np.exp(-local / max(decay, 1e-4))
        y[start:start + count] += raw * env * level

    def partial(at: float, length: float, hz: float, level: float, decay: float, bend: float = 0.0) -> None:
        start = round(at * SR)
        count = min(round(length * SR), n - start)
        if count <= 0:
            return
        local = np.arange(count, dtype=np.float64) / SR
        env = np.minimum(1.0, local / 0.0008) * np.exp(-local / max(decay, 1e-4))
        phase = 2 * np.pi * (hz * local + bend * local * local / max(length, 1e-6))
        y[start:start + count] += np.sin(phase) * env * level

    kind = settings["kind"]
    if kind == "door-locked":
        for at, gain in ((0.01, 1.0), (0.207, 0.82)):
            noise(at, 0.062, 0.26 * gain, 0.032, 7)
            for offset, strength in ((0.028, 1.0), (0.065, 0.48), (0.119, 0.67)):
                contact = at + offset
                level = gain * strength
                noise(contact, 0.052, 0.39 * level, 0.017, 3)
                for hz, amp in ((147, 0.33), (321, 0.17), (1093, 0.10), (1761, 0.065)):
                    partial(contact, 0.18, hz, amp * level, 0.042, -8)
    elif kind == "spring-wind":
        noise(0.015, 0.23, 0.15, 0.16, 9)
        partial(0.02, 0.24, 880, 0.16, 0.12, 180)
        for at in (0.07, 0.14, 0.21):
            noise(at, 0.025, 0.18, 0.012, 3)
            partial(at, 0.04, 1680, 0.12, 0.018)
    elif kind == "spring-catch":
        noise(0.01, 0.30, 0.15, 0.20, 11)
        partial(0.02, 0.31, 112, 0.20, 0.22, -22)
        for at, hz in ((0.14, 520), (0.25, 690)):
            noise(at, 0.035, 0.18, 0.014, 3)
            partial(at, 0.08, hz, 0.13, 0.035)
        noise(0.39, 0.08, 0.20, 0.035, 2)
        partial(0.40, 0.15, 86, 0.34, 0.09)
    elif kind == "spring-slip":
        noise(0.012, 0.45, 0.25, 0.22, 5)
        partial(0.02, 0.47, 150, 0.15, 0.24, 32)
        for at, hz in ((0.05, 760), (0.13, 980), (0.20, 1210), (0.28, 1440), (0.36, 1680)):
            noise(at, 0.04, 0.16, 0.014, 3)
            partial(at, 0.07, hz, 0.12, 0.024)
        noise(0.52, 0.10, 0.18, 0.04, 2)
        partial(0.53, 0.18, 108, 0.28, 0.10)
    elif kind == "spring-release":
        noise(0.015, 0.27, 0.18, 0.18, 7)
        partial(0.02, 0.28, 128, 0.16, 0.19, -18)
        for at, hz in ((0.06, 610), (0.13, 760), (0.20, 910)):
            noise(at, 0.035, 0.16, 0.012, 3)
            partial(at, 0.07, hz, 0.11, 0.025)
        noise(0.29, 0.62, 0.23, 0.40, 17)
        partial(0.29, 0.66, 74, 0.22, 0.39)
        partial(0.31, 0.55, 147, 0.11, 0.29)
        for at, hz in ((0.48, 330), (0.64, 390), (0.80, 450)):
            noise(at, 0.10, 0.12, 0.035, 4)
            partial(at, 0.13, hz, 0.09, 0.05)
        noise(0.94, 0.12, 0.20, 0.05, 2)
        partial(0.96, 0.28, 61, 0.40, 0.12)
        partial(0.96, 0.20, 122, 0.18, 0.08)
    else:
        raise ValueError(f"unknown spring cue kind: {kind}")
    if kind == "door-locked":
        y = 0.25 * np.tanh(y / 0.25)
    # Keep the metal contacts distinct while rounding their crest so short cues can reach the
    # shared loudness target without a hard limiter. The low-level bed is mechanical resonance,
    # not ambience, and stays below the pawl/rail transients.
    if kind == "spring-wind":
        y += 0.30 * np.sin(2 * np.pi * 420 * t) * np.exp(-t / 0.24)
    elif kind == "spring-catch":
        y += 0.09 * np.sin(2 * np.pi * 118 * t) * np.exp(-t / 0.42)
    elif kind == "spring-slip":
        y += 0.07 * np.sin(2 * np.pi * 185 * t) * np.exp(-t / 0.48)
    elif kind == "spring-release":
        y += 0.11 * np.sin(2 * np.pi * 92 * t) * np.exp(-t / 0.82)
    y = 0.64 * np.tanh(y / 0.64)
    peak = max(np.max(np.abs(y)), 1e-9)
    write_wav_f32(path, (y / peak * 0.72).astype(np.float32)[:, None])


def procedural_stencil(cue: dict, path: Path) -> None:
    """Create the Shadow Stencil's thin slide and heavy tile release cues."""
    settings = cue["procedural"]
    rng = np.random.default_rng(int(settings["seed"]))
    n = round(float(settings["duration_seconds"]) * SR)
    y = np.zeros(n, dtype=np.float64)

    def noise(at: float, length: float, level: float, decay: float, smooth: int = 1) -> None:
        start = round(at * SR)
        count = min(round(length * SR), n - start)
        if count <= 0:
            return
        raw = rng.standard_normal(count)
        if smooth > 1:
            raw = np.convolve(raw, np.ones(smooth) / smooth, mode="same")
        local = np.arange(count, dtype=np.float64) / SR
        env = np.minimum(1.0, local / 0.0015) * np.exp(-local / max(decay, 1e-4))
        y[start:start + count] += raw * env * level

    def partial(at: float, length: float, hz: float, level: float, decay: float, bend: float = 0.0) -> None:
        start = round(at * SR)
        count = min(round(length * SR), n - start)
        if count <= 0:
            return
        local = np.arange(count, dtype=np.float64) / SR
        env = np.minimum(1.0, local / 0.0008) * np.exp(-local / max(decay, 1e-4))
        phase = 2 * np.pi * (hz * local + bend * local * local / max(length, 1e-6))
        y[start:start + count] += np.sin(phase) * env * level

    if settings["kind"] == "stencil-slide":
        noise(0.025, 0.26, 0.39, 0.21, 9)
        partial(0.025, 0.25, 1850, 0.18, 0.12, 260)
        partial(0.05, 0.19, 2920, 0.09, 0.08, 180)
        partial(0.025, 0.34, 410, 0.42, 0.31, 30)
        partial(0.03, 0.28, 820, 0.14, 0.18, 45)
        for at, hz in ((0.105, 2480), (0.19, 2700), (0.275, 2960)):
            noise(at, 0.024, 0.10, 0.012, 2)
            partial(at, 0.052, hz, 0.07, 0.021)
        noise(0.338, 0.042, 0.13, 0.014, 2)
        partial(0.34, 0.13, 1320, 0.15, 0.036)
        partial(0.342, 0.11, 2640, 0.06, 0.025)
        y = 0.64 * np.tanh(y / 0.64)
    elif settings["kind"] == "stencil-release":
        partial(0.035, 0.10, 1620, 0.22, 0.026)
        partial(0.038, 0.12, 2460, 0.10, 0.022)
        noise(0.12, 0.42, 0.25, 0.27, 17)
        partial(0.12, 0.48, 94, 0.38, 0.30, 14)
        partial(0.14, 0.43, 188, 0.13, 0.22, 20)
        noise(0.20, 0.30, 0.11, 0.22, 5)
        for at, hz in ((0.28, 510), (0.39, 560), (0.50, 620)):
            noise(at, 0.042, 0.085, 0.016, 3)
            partial(at, 0.095, hz, 0.055, 0.038)
        noise(0.62, 0.05, 0.22, 0.012, 2)
        partial(0.622, 0.16, 2050, 0.17, 0.042)
        partial(0.625, 0.14, 3130, 0.08, 0.030)
        noise(0.69, 0.16, 0.20, 0.060, 3)
        partial(0.695, 0.30, 70, 0.42, 0.13)
        partial(0.698, 0.23, 140, 0.16, 0.085)
    else:
        raise ValueError(f"unknown stencil cue kind: {settings['kind']}")
    peak = max(np.max(np.abs(y)), 1e-9)
    write_wav_f32(path, (y / peak * 0.72).astype(np.float32)[:, None])


def procedural_control_foley(cue: dict, path: Path) -> None:
    """Create close, dry brass control contacts with positive mechanical resonances."""
    settings = cue["procedural"]
    rng = np.random.default_rng(int(settings["seed"]))
    n = round(float(settings["duration_seconds"]) * SR)
    y = np.zeros(n, dtype=np.float64)

    def hit(at: float, length: float, hz: float, level: float, decay: float, noise_level: float = 0.0) -> None:
        start = round(at * SR)
        count = min(round(length * SR), n - start)
        if count <= 0:
            return
        local = np.arange(count, dtype=np.float64) / SR
        env = np.minimum(1.0, local / 0.0007) * np.exp(-local / decay)
        phase = 2 * np.pi * (hz * local + 0.08 * hz * local * local / max(length, 1e-6))
        body = np.sin(phase) * level
        if noise_level:
            body += rng.standard_normal(count) * noise_level
        y[start:start + count] += body * env

    kind = settings["kind"]
    if kind == "brass-button-press":
        hit(0.012, 0.09, 1780, 0.24, 0.018, 0.12)
        hit(0.022, 0.16, 420, 0.40, 0.065)
        hit(0.070, 0.12, 2360, 0.18, 0.025, 0.05)
    elif kind == "brass-button-release":
        hit(0.014, 0.10, 2240, 0.25, 0.019, 0.10)
        hit(0.024, 0.18, 510, 0.34, 0.072)
        hit(0.082, 0.10, 1510, 0.15, 0.022, 0.04)
    elif kind == "rotary-dial-detent":
        hit(0.008, 0.08, 2820, 0.22, 0.014, 0.11)
        hit(0.020, 0.16, 920, 0.22, 0.040)
        hit(0.047, 0.08, 1880, 0.16, 0.017, 0.04)
    elif kind == "weighted-lever-throw":
        hit(0.012, 0.12, 980, 0.22, 0.030, 0.10)
        hit(0.060, 0.34, 128, 0.48, 0.20, 0.018)
        hit(0.185, 0.17, 720, 0.24, 0.060, 0.05)
        hit(0.305, 0.24, 380, 0.38, 0.12)
    else:
        raise ValueError(f"unknown control foley cue kind: {kind}")
    y = 0.68 * np.tanh(y / 0.68)
    peak = max(np.max(np.abs(y)), 1e-9)
    write_wav_f32(path, (y / peak * 0.72).astype(np.float32)[:, None])


def encode_opus(src_wav: Path, dest: Path, kbps: int) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    proc = run([FFMPEG, "-nostdin", "-v", "error", "-y", "-i", str(src_wav), "-c:a", "libopus",
                "-b:a", f"{kbps}k", "-vbr", "on", "-application", "audio", "-ar", str(SR),
                "-map_metadata", "-1", "-fflags", "+bitexact", "-flags:a", "+bitexact",
                "-f", "ogg", str(dest)])
    if proc.returncode != 0:
        raise SystemExit(f"opus encode failed: {proc.stderr.decode()}")


def measure(path: Path) -> dict:
    """EBU R128 measurement of a decoded file: integrated, true peak, momentary max."""
    # Digital silence is excluded by the absolute gate, so padding to 1.2 s lets a clip shorter
    # than one 400 ms block report a finite integrated value.
    proc = run([FFMPEG, "-nostdin", "-nostats", "-i", str(path), "-af",
                "apad=whole_dur=1.2,ebur128=peak=true", "-f", "null", "-"])
    text = proc.stderr.decode()
    summary = text[text.rfind("Summary:"):]
    integrated = float(re.search(r"I:\s+(-?[\d.]+|-inf) LUFS", summary).group(1)) if "Summary" in text else float("nan")
    peak_match = re.search(r"Peak:\s+(-?[\d.]+|-inf) dBFS", summary)
    true_peak = float(peak_match.group(1)) if peak_match else float("nan")
    momentary = [float(m) for m in re.findall(r"\bM:\s*(-?\d+\.\d+)", text)]
    return {
        "integrated_lufs": round(integrated, 2),
        "true_peak_dbtp": round(true_peak, 2),
        "momentary_max_lufs": round(max(momentary), 2) if momentary else None,
    }


def trim_silence(x: np.ndarray) -> tuple[np.ndarray, dict]:
    level = np.abs(x).max(axis=1)
    loud = np.flatnonzero(level > silence_floor(x))
    if loud.size == 0:
        return x, {"trimmed_head_ms": 0.0, "trimmed_tail_ms": 0.0}
    head = max(0, int(loud[0]) - int(0.005 * SR))
    tail = min(len(x), int(loud[-1]) + 1 + int(0.010 * SR))
    return x[head:tail], {
        "trimmed_head_ms": round(head / SR * 1000, 1),
        "trimmed_tail_ms": round((len(x) - tail) / SR * 1000, 1),
    }


def fade_edges(x: np.ndarray, fade_in_s: float, fade_out_s: float) -> np.ndarray:
    x = x.copy()
    n_in = min(len(x) // 2, int(fade_in_s * SR))
    n_out = min(len(x) // 2, int(fade_out_s * SR))
    if n_in:
        x[:n_in] *= (0.5 - 0.5 * np.cos(np.linspace(0, np.pi, n_in)))[:, None]
    if n_out:
        x[-n_out:] *= (0.5 + 0.5 * np.cos(np.linspace(0, np.pi, n_out)))[:, None]
    return x


def fold_mono(x: np.ndarray) -> np.ndarray:
    if x.shape[1] == 1:
        return x
    return (0.5 * x[:, :1] + 0.5 * x[:, 1:2]).astype(np.float32)


def mono_cancellation_db(x: np.ndarray) -> float:
    """Power lost when a stereo cue is summed to one speaker; 0 for identical channels."""
    stereo = float(np.mean(x.astype(np.float64) ** 2) * 2)
    fold = float(np.mean(((x[:, 0] + x[:, 1]) / 2).astype(np.float64) ** 2) * 2)
    return 10 * np.log10(stereo / fold) if fold > 0 and stereo > 0 else 0.0


def narrow_side(x: np.ndarray, scale: float) -> np.ndarray:
    mid, side = (x[:, :1] + x[:, 1:2]) / 2, (x[:, :1] - x[:, 1:2]) / 2
    return np.concatenate([mid + side * scale, mid - side * scale], axis=1).astype(np.float32)


def window_db(x: np.ndarray, start: int, n: int) -> float:
    seg = x[start:start + n]
    rms = float(np.sqrt(np.mean(seg.astype(np.float64) ** 2))) if len(seg) else 0.0
    return 20 * np.log10(rms) if rms > 0 else -120.0


def loop_metrics(x: np.ndarray) -> dict:
    """Wrap step against the loop's own sample-to-sample motion, head/tail level, interior dropouts."""
    mono = x.mean(axis=1) if x.ndim == 2 else x
    steps = np.abs(np.diff(mono))
    seam = float(abs(mono[0] - mono[-1]))
    p999 = float(np.quantile(steps, 0.999)) if len(steps) else 0.0
    win = int(0.1 * SR)
    levels = np.array([window_db(mono, s, win) for s in range(0, len(mono) - win + 1, win)])
    edge = 5
    head, tail = float(levels[:edge].max()), float(levels[-edge:].max())
    peak = float(levels.max())
    interior = levels[edge:-edge]
    dropouts = int(np.sum(interior - peak < -24.0)) if len(interior) else 0
    return {
        "wrap_step": round(seam, 6),
        "p999_step": round(p999, 6),
        "seam_ratio": round(seam / p999, 3) if p999 > 0 else 0.0,
        "head_tail_level_diff_db": round(abs(head - tail), 2),
        "interior_dropout_windows": dropouts,
        "pass": bool((p999 == 0 or seam <= SEAM_RATIO_LIMIT * p999) and abs(head - tail) <= 6.0 and dropouts == 0),
    }


def crossfade_loop(x: np.ndarray, start: int, end: int | None, xf: int) -> np.ndarray:
    """Loop body x[start:end] whose head is blended with the material that follows `end`.

    out[:xf] = head*fade_in + x[end:end+xf]*fade_out, so out[-1] -> out[0] continues x[end-1] ->
    x[end] and the loop restarts at the retained start position.
    """
    end = len(x) - xf if end is None else end
    if end + xf > len(x) or end - start <= 2 * xf:
        raise SystemExit("loop crossfade needs material after the loop end")
    body = x[start:end].copy()
    t = np.linspace(0.0, 1.0, xf, endpoint=False)[:, None]
    body[:xf] = body[:xf] * np.sin(t * np.pi / 2) + x[end:end + xf] * np.cos(t * np.pi / 2)
    return body


def solve_gain(measured: dict, target: float) -> float:
    return min(target - measured["integrated_lufs"], TRUE_PEAK_CEILING - measured["true_peak_dbtp"])


def master_and_encode(
    name: str, clip: np.ndarray, kind: str, target: float, derived: Path, dest: Path
) -> dict:
    """Linear gain toward `target`, capped by the ceiling, then measured on the decoded Opus file."""
    channels_kind = "music" if kind == "music" else ("sfx-mono" if clip.shape[1] == 1 else "sfx-stereo")
    flat = derived / f"{name}.pre-gain.wav"
    write_wav_f32(flat, clip)
    pre = measure(flat)
    flat.unlink()
    gain_db = solve_gain(pre, target)
    decoded: np.ndarray | None = None
    final: dict = {}
    for attempt in range(1, 6):
        mastered = (clip * np.float32(10 ** (gain_db / 20))).astype(np.float32)
        wav = derived / f"{name}.wav"
        write_wav_f32(wav, mastered)
        encode_opus(wav, dest, OPUS_KBPS[channels_kind])
        final = measure(dest)
        over = final["true_peak_dbtp"] - TRUE_PEAK_CEILING
        if over <= 0.0:
            break
        gain_db -= over + 0.05
    decoded = decode(dest, clip.shape[1])
    capped = (target - pre["integrated_lufs"]) > (TRUE_PEAK_CEILING - pre["true_peak_dbtp"]) + 1e-6
    deviation = round(final["integrated_lufs"] - target, 2)
    return {
        "intermediate_wav": rel(wav),
        "intermediate_sha256": sha256_file(wav),
        "pre_gain": pre,
        "gain_db": round(gain_db, 2),
        "encode_attempts": attempt,
        "opus_kbps": OPUS_KBPS[channels_kind],
        "measured": final,
        "target_lufs": target,
        "deviation_lu": deviation,
        "loudness_status": "met" if abs(deviation) <= LOUDNESS_TOLERANCE_LU else "deviation",
        "limited_by_true_peak": bool(capped),
        "short_clip_lufs_unreliable": bool(len(decoded) / SR < SHORT_CLIP_S),
        "decoded_frames": int(len(decoded)),
        "decoded_duration_s": round(len(decoded) / SR, 4),
        "decoded_pcm_sha256": sha256_bytes(decoded.astype("<f4").tobytes()),
        "decoded": decoded,
    }


def external_checks(files: list[Path], loops: list[Path], stereo: list[Path]) -> dict:
    out: dict = {}
    loop_script = SKILL_SCRIPTS / "check-audio-loops.py"
    mono_script = SKILL_SCRIPTS / "check-mono-compatibility.py"
    if loops and loop_script.exists():
        proc = run([sys.executable, "-I", str(loop_script), *map(str, loops)])
        out["check-audio-loops"] = {"exit": proc.returncode, "stdout": repo_relative(proc.stdout)}
    if stereo and mono_script.exists():
        proc = run([sys.executable, "-I", str(mono_script), *map(str, stereo)])
        out["check-mono-compatibility"] = {"exit": proc.returncode, "stdout": repo_relative(proc.stdout)}
    return out


def unfold_paper(source: np.ndarray) -> np.ndarray:
    """Two creases opening under tension followed by a softer rustle as the sheet settles."""
    paper = fold_mono(source)[:, 0]
    mix = np.zeros(round(0.92 * SR), dtype=np.float32)
    # Use only the papery transients from the original card recording, before its closing clip tick.
    for onset, start, end, stretch, level in [
        (0.02, 0.010, 0.106, 1.35, 0.40),
        (0.10, 0.295, 0.365, 1.80, 0.48),
        (0.29, 0.105, 0.012, 1.45, 0.81),
        (0.37, 0.285, 0.372, 2.05, 1.00),
        (0.59, 0.368, 0.290, 1.60, 0.39),
        (0.73, 0.035, 0.102, 1.65, 0.18),
    ]:
        count = round(abs(end - start) * SR * stretch)
        transient = np.interp(np.linspace(start * SR, end * SR, count), np.arange(len(paper)), paper)
        transient *= np.sin(np.linspace(0, np.pi, count)) ** 0.65
        offset = round(onset * SR)
        mix[offset:offset + count] += transient * level
    return mix[:, None]


def recorded_foley(cue: dict) -> tuple[np.ndarray, Path, dict]:
    source_dir = AUDIO_SRC / "sfx" / "foley"
    manifest = source_dir / "sources.json"
    sources = json.loads(manifest.read_text())
    recipe = cue["foley"]
    frames = round((cue["duration_seconds"] + recipe.get("crossfade_s", 0)) * SR)
    mix = np.zeros((frames, 2), dtype=np.float32)
    decoded: dict[str, np.ndarray] = {}
    inputs: dict[str, dict] = {}
    for layer in recipe["layers"]:
        key = layer["source"]
        source = sources[key]
        path = source_dir / source["file"]
        if key not in decoded:
            if sha256_file(path) != source["sha256"]:
                raise SystemExit(f"{cue['id']}: recorded source hash changed for {key}")
            decoded[key] = decode(path)
            inputs[key] = {**source, "file": rel(path)}
        samples = decoded[key]
        length = round(layer["duration_s"] * SR)
        start = round(layer["start_s"] * SR)
        at = round(layer["at_s"] * SR)
        positions = start + np.arange(length) * layer.get("speed", 1)
        if positions[-1] >= len(samples) or at + length > frames:
            raise SystemExit(f"{cue['id']}: Foley layer {key} exceeds its source or cue")
        grid = np.arange(len(samples))
        clip = np.column_stack([np.interp(positions, grid, channel) for channel in samples.T]).astype(np.float32)
        clip = fade_edges(clip, 0.002 if at else 0, layer.get("tail_s", 0.04))
        peak = np.max(np.abs(clip))
        if peak <= 0:
            raise SystemExit(f"{cue['id']}: silent Foley layer {key}")
        mix[at:at + length] += clip * (10 ** (layer["peak_dbfs"] / 20) / peak)
    if dynamics := recipe.get("dynamics"):
        threshold = 10 ** (dynamics["threshold_dbfs"] / 20)
        filter_spec = (
            f"acompressor=threshold={threshold}:ratio={dynamics['ratio']}"
            ":attack=0.05:release=26:detection=peak:link=maximum"
        )
        compressed = run([FFMPEG, "-nostdin", "-v", "error", "-f", "f32le",
                          "-ar", str(SR), "-ac", "2", "-i", "pipe:0",
                          "-af", filter_spec, "-f", "f32le", "pipe:1"],
                         input=mix.astype("<f4").tobytes())
        if compressed.returncode:
            raise SystemExit(f"{cue['id']}: Foley transient control failed: {compressed.stderr.decode()}")
        mix = np.frombuffer(compressed.stdout, dtype="<f4").reshape(-1, 2).copy()
    primary = ROOT / next(iter(inputs.values()))["file"]
    return mix, primary, {"method": "recorded Foley", "sources": inputs, "recipe": recipe}


def build_sfx(spec: dict, only: set[str], derived: Path, out: Path) -> dict[str, dict]:
    results: dict[str, dict] = {}
    for cue in spec["cues"]:
        cid = cue["id"]
        if only and cid not in only:
            continue
        if cid in ("panel-solid", "panel-hollow"):
            src = ROOT / "scripts/assets/build-panel-knocks.py"
            clip = runpy.run_path(str(src))["build"](cid, cid == "panel-hollow", out / "sfx")
            dest = out / "sfx" / f"{cid}.ogg"
            results[cid] = {
                "id": cid, "class": cue["class"], "source_file": rel(src),
                "source_sha256": sha256_file(src), "runtime_file": rel(dest),
                "runtime_sha256": clip["sha256"], "runtime_bytes": dest.stat().st_size,
                "runtime_probe": probe(dest), "decoded_duration_s": clip["seconds"],
                "measured": measure(dest), "steps": ["Match the two strikes by onset RMS before Opus encoding"],
                "generation": {"method": "original deterministic modal synthesis"},
            }
            continue
        source_id = "card-draw" if cid == "paper-unfold" else cid
        foley = cue.get("foley")
        if foley:
            clip, src, generation = recorded_foley(cue)
        elif "procedural" in cue:
            src = AUDIO_SRC / "sfx" / "procedural" / f"{cid}.wav"
            if cid == "heal-chime":
                procedural_healing_chime(cue, src)
            elif cid == "pendulum-tick":
                procedural_pendulum_tick(cue, src)
            elif cue["procedural"].get("kind") in {"borrowed-light-receiver", "borrowed-light-open", "pipe-send", "grille", "reliquary", "valvehouse-gate", "pendulum-gallery", "reservoir-fill", "reservoir-drain", "reservoir-release"}:
                procedural_heavy_fixtures(cue, src)
            elif cue["procedural"].get("kind") in {"bridge", "grille-circuit"}:
                procedural_dark_circuit(cue, src)
            elif cue["procedural"].get("kind") in {"reed-low", "reed-mid", "reed-high", "index", "pin", "grille-open"}:
                procedural_drum_gallery(cue, src)
            elif cue["procedural"].get("kind", "").startswith("trellis-"):
                procedural_trellis_keeper(cue, src)
            elif cue["procedural"].get("kind") == "armory-awaken":
                procedural_armory_awaken(cue, src)
            elif cue["procedural"].get("kind", "").startswith(("spring-", "door-locked")):
                procedural_spring_workshop(cue, src)
            elif cue["procedural"].get("kind", "").startswith("stencil-"):
                procedural_stencil(cue, src)
            elif cue["procedural"].get("kind", "").startswith(("brass-button-", "rotary-dial-", "weighted-lever-")):
                procedural_control_foley(cue, src)
            elif cue["procedural"].get("kind", "").startswith(("torch-", "chain-", "scarab-", "valvehouse-leak")):
                procedural_dungeon(cue, src)
            elif cue["procedural"].get("kind"):
                procedural_puzzle_door(cue, src)
            else:
                procedural_clockwork_chime(cue, src)
        else:
            src = AUDIO_SRC / "sfx" / "raw" / f"{source_id}.mp3"
        steps: list[str] = []
        if foley:
            steps.append("Place and level trimmed recordings with the cue's Foley recipe")
            if "dynamics" in foley:
                steps.append("Control isolated peaks in the Foley premix before linear loudness mastering")
        else:
            clip = decode(src, 2)
        if cid == "paper-unfold":
            clip = unfold_paper(clip)
            steps.append("Layer and stretch six dry paper transients into two opening folds and a settling rustle")
        loop_info = None
        if cue["loop"]:
            native = loop_metrics(clip)
            loop_info = {"source": native}
            if foley:
                end = round(cue["duration_seconds"] * SR)
                xf = round(foley["crossfade_s"] * SR)
                clip = crossfade_loop(clip, 0, end, xf)
                steps.append(f"{xf / SR:g} s equal-power tail-over-head crossfade at the loop seam")
            elif not native["pass"]:
                xf = int(0.30 * SR)
                clip = crossfade_loop(clip, 0, None, xf)
                steps.append("equal-power tail-over-head crossfade 300 ms (source wrap failed)")
            else:
                steps.append("loop kept native: source wrap passed")
            trim = {"trimmed_head_ms": 0.0, "trimmed_tail_ms": 0.0}
        else:
            clip, trim = trim_silence(clip)
            steps.append("trim silence more than 50 dB under the clip peak (5 ms head pre-roll, 10 ms tail pad)")
            fade_out = min(0.03, len(clip) / SR * 0.1)
            clip = fade_edges(clip, 0.002, fade_out)
            steps.append(f"fade in 2 ms, fade out {fade_out * 1000:.0f} ms (raised cosine)")
        if cue["class"] == "positional":
            clip = fold_mono(clip)
            steps.append("fold to mono 0.5*L+0.5*R (positional cue)")
        else:
            before = mono_cancellation_db(clip)
            for scale in SIDE_SCALES:
                if mono_cancellation_db(narrow_side(clip, scale)) < MONO_CANCELLATION_LIMIT_DB:
                    break
            if scale != 1.0:
                clip = narrow_side(clip, scale)
                steps.append(f"side channel x{scale} (mono cancellation {before:.1f} dB before, "
                             f"{mono_cancellation_db(clip):.1f} dB after)")
        dest = out / "sfx" / f"{cid}.ogg"
        result = master_and_encode(cid, clip, "sfx", SFX_LUFS, derived, dest)
        decoded = result.pop("decoded")
        if cue["loop"]:
            loop_info["runtime"] = loop_metrics(decoded)
            result["loop"] = loop_info
        result.update({
            "id": cid,
            "class": cue["class"],
            "source_file": rel(src),
            "source_sha256": sha256_file(src),
            "source_probe": probe(src),
            "trim": trim,
            "steps": steps,
            "runtime_file": rel(dest),
            "runtime_sha256": sha256_file(dest),
            "runtime_bytes": dest.stat().st_size,
            "runtime_probe": probe(dest),
        })
        if foley:
            result["generation"] = generation
        elif "procedural" in cue:
            result["generation"] = {
                "method": "deterministic additive synthesis",
                "settings": cue["procedural"],
            }
        results[cid] = result
        print(f"sfx {cid}: {result['measured']['integrated_lufs']} LUFS, "
              f"{result['measured']['true_peak_dbtp']} dBTP ({result['loudness_status']})")
    return results


def build_music(music_src: Path, only: set[str], derived: Path, out: Path) -> dict[str, dict]:
    results: dict[str, dict] = {}
    loops_cfg_path = music_src / "loops.json"
    loops_cfg = json.loads(loops_cfg_path.read_text()) if loops_cfg_path.exists() else {}
    for cue in music_cues():
        mid = cue["id"]
        if only and mid not in only:
            continue
        candidates = sorted(music_src.glob(f"{mid}.*"))
        src = next((p for p in candidates if p.suffix.lower() in {".wav", ".flac", ".mp3"}), None)
        if src is None:
            print(f"music {mid}: no source in {music_src}, skipped (runtime plays silence)")
            continue
        cfg = loops_cfg.get(mid, {})
        clip = decode(src, 2)
        steps: list[str] = []
        if cue["loop"]:
            loud = np.flatnonzero(np.abs(clip).max(axis=1) > silence_floor(clip))
            start = int(cfg.get("loop_start_s", loud[0] / SR if loud.size else 0.0) * SR)
            end = int(cfg["loop_end_s"] * SR) if "loop_end_s" in cfg else None
            xf = int(cfg.get("crossfade_s", 2.0) * SR)
            source_metrics = loop_metrics(clip)
            clip = crossfade_loop(clip, start, end, xf)
            steps.append(
                f"loop body from {start / SR:.3f}s, {xf / SR:.2f}s equal-power tail-over-head crossfade, "
                "start position retained"
            )
        else:
            cut_start = int(cfg.get("start_s", 0.0) * SR)
            cut_end = int(cfg["end_s"] * SR) if "end_s" in cfg else len(clip)
            clip, trim = trim_silence(clip[cut_start:cut_end])
            fade_out_s = float(cfg.get("fade_out_s", ONE_SHOT_FADE_OUT_S))
            clip = fade_edges(clip, 0.002, fade_out_s)
            steps.append(
                f"one-shot cut {cut_start / SR:.3f}s..{cut_end / SR:.3f}s, silence trimmed "
                f"(head {trim['trimmed_head_ms']} ms, tail {trim['trimmed_tail_ms']} ms), "
                f"2 ms fade in, {fade_out_s:.2f}s raised-cosine fade out"
            )
        side_gain = float(cfg.get("side_gain", 1.0))
        if not 0.0 <= side_gain <= 1.0:
            raise SystemExit(f"music {mid}: side_gain must be between 0 and 1")
        if side_gain != 1.0:
            clip = narrow_side(clip, side_gain)
            steps.append(f"side channel x{side_gain:g} for mono compatibility")
        dest = out / "music" / f"{mid}.ogg"
        result = master_and_encode(mid, clip, "music", MUSIC_LUFS, derived, dest)
        decoded = result.pop("decoded")
        if cue["loop"]:
            shape = {"loop": {"source": source_metrics, "runtime": loop_metrics(decoded),
                              "loop_start_s": start / SR, "crossfade_s": xf / SR}}
        else:
            shape = {"one_shot": {"cut_start_s": cut_start / SR, "cut_end_s": cut_end / SR,
                                  "trim": trim, "fade_out_s": fade_out_s}}
        result.update({
            "id": mid,
            "source_file": rel(src),
            "source_sha256": sha256_file(src),
            "source_probe": probe(src),
            **shape,
            "steps": steps,
            "runtime_file": rel(dest),
            "runtime_sha256": sha256_file(dest),
            "runtime_bytes": dest.stat().st_size,
            "runtime_probe": probe(dest),
        })
        results[mid] = result
        shape_note = f"loop pass={result['loop']['runtime']['pass']}" if cue["loop"] else "one-shot"
        print(f"music {mid}: {result['measured']['integrated_lufs']} LUFS, "
              f"{result['measured']['true_peak_dbtp']} dBTP, {shape_note}")
    return results


def tool_versions() -> dict:
    ff = run([FFMPEG, "-version"]).stdout.decode().splitlines()[0]
    opus = run([FFMPEG, "-hide_banner", "-encoders"]).stdout.decode()
    return {"ffmpeg": ff, "libopus_encoder": "libopus" in opus, "numpy": np.__version__,
            "python": sys.version.split()[0]}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--only", default="")
    parser.add_argument("--out", default=str(ROOT / "public" / "assets" / "audio"))
    parser.add_argument("--music-src", default=str(AUDIO_SRC / "music"))
    parser.add_argument("--derived", default=str(AUDIO_SRC / "derived"))
    parser.add_argument("--no-provenance", action="store_true")
    args = parser.parse_args()
    if shutil.which(FFMPEG) is None:
        raise SystemExit("ffmpeg not found on PATH")
    only = {s for s in args.only.split(",") if s}
    out, derived = Path(args.out), Path(args.derived)
    out.mkdir(parents=True, exist_ok=True)
    derived.mkdir(parents=True, exist_ok=True)

    spec = json.loads((AUDIO_SRC / "sfx" / "prompts.json").read_text())
    sfx = build_sfx(spec, only, derived, out)
    music = build_music(Path(args.music_src), only, derived, out)

    loops = [out / "sfx" / f"{k}.ogg" for k, v in sfx.items() if "loop" in v]
    loops += [out / "music" / f"{k}.ogg" for k, v in music.items() if "loop" in v]
    stereo = [out / "sfx" / f"{k}.ogg" for k, v in sfx.items() if v["runtime_probe"]["channels"] == 2]
    stereo += [out / "music" / f"{k}.ogg" for k in music]
    report = {
        "tools": tool_versions(),
        "targets": {"sfx_lufs": SFX_LUFS, "music_lufs": MUSIC_LUFS, "true_peak_dbtp_max": TRUE_PEAK_CEILING,
                    "loudness_tolerance_lu": LOUDNESS_TOLERANCE_LU, "sample_rate": SR,
                    "container": "ogg", "codec": "opus"},
        "sfx": sfx,
        "music": music,
        "music_status": "present" if music else "absent: runtime plays silence",
        "external_checks": external_checks(sorted(set(loops + stereo)), loops, stereo),
    }
    report_path = out / "report.json"
    if only and report_path.exists():
        previous_report = json.loads(report_path.read_text())
        if not music and not loops and not stereo:
            for key in ("music_status", "external_checks"):
                report[key] = previous_report[key]
        for section in ("sfx", "music"):
            preserved = previous_report.get(section, {})
            preserved.update(report.get(section, {}))
            report[section] = preserved
    report_path.write_text(json.dumps(report, indent=2) + "\n")
    if not args.no_provenance:
        log_path = AUDIO_SRC / "sfx" / "generation-log.json"
        generations = json.loads(log_path.read_text())["generations"] if log_path.exists() else []
        provenance = {
            "rights": {
                "provider": "ElevenLabs Sound Effects (eleven_text_to_sound_v2)",
                "plan_reported_by_api": "starter (GET /v1/user/subscription, 2026-11-16)",
                "claim": "Output generated under a paid plan, commercial use intended.",
                "status": "cleared: owner confirms every account plan is paid and covers commercial use",
                "ownerStatement": "Paul, 2026-11-16, in the rogue-xr session: \"D13 all my plans are paid with commercial use\"",
            },
            "approvals": {"technical": "see report.json", "creative": "approved", "rights": "approved (D13)",
                          "owner": "approved", "creativeAndOwnerEvidence": "Paul, 2026-11-16, in the rogue-xr session: \"all audio auditions approved\" (every SFX and placeholder music cue on the audition page)"},
            "prompts_file": "assets-source/audio/sfx/prompts.json",
            "generation_log": "assets-source/audio/sfx/generation-log.json",
            "generations": generations,
            "sfx": {k: {key: v[key] for key in ("source_file", "source_sha256", "runtime_file",
                                                "runtime_sha256", "runtime_bytes", "steps")}
                    for k, v in sfx.items()},
            "music": {k: {key: v[key] for key in ("source_file", "source_sha256", "runtime_file",
                                                  "runtime_sha256", "runtime_bytes", "steps")}
                      for k, v in music.items()},
            "music_note": "Suno is owner-generated; see assets-source/audio/music/SUNO-HANDOFF.md",
        }
        for cue_id, cue_result in sfx.items():
            if "generation" in cue_result:
                provenance["sfx"][cue_id]["generation"] = cue_result["generation"]
        music_log = Path(args.music_src) / "generation-log.json"
        if "paper-unfold" in provenance["sfx"]:
            provenance["sfx"]["paper-unfold"]["approval"] = "New edit of the existing card-draw recording. Runtime verification is separate from owner listening approval."
        if "pendulum-tick" in provenance["sfx"]:
            provenance["sfx"]["pendulum-tick"]["approval"] = "Original project synthesis. Owner listening review pending."
        for cue_id in ("heal-chime", "dungeon-torch-crackle", "dungeon-chain-wind", "dungeon-scarab-scrape",
                       "cistern-pipe-send", "cistern-grille-open", "reliquary-stone-open",
                       "valvehouse-leak", "valvehouse-gate-open", "pendulum-gallery-open",
                       "armory-awaken", "borrowed-light-receiver", "borrowed-light-open",
                       "reservoir-fill", "reservoir-drain", "reservoir-release",
                       "stencil-slide", "stencil-release", "door-locked", "spring-wind", "spring-catch",
                       "spring-slip", "spring-release", "circuit-bridge", "circuit-grille-open",
                       "drum-reed-low", "drum-reed-mid", "drum-reed-high", "drum-index",
                       "drum-pin", "drum-grille-open", "trellis-brace", "trellis-double-cut"):
            if cue_id in provenance["sfx"] and sfx[cue_id].get("generation", {}).get("method") != "recorded Foley":
                provenance["sfx"][cue_id]["approval"] = "Original project synthesis. Owner listening review pending."
        review_path = AUDIO_SRC / "owner-review.json"
        owner_review = json.loads(review_path.read_text()) if review_path.exists() else {}
        replacement_review = owner_review.get("replacementReview", {}).get("sfx", {})
        for cue_id, cue_result in sfx.items():
            if cue_result.get("generation", {}).get("method") == "recorded Foley":
                verdict = replacement_review.get(cue_id, {})
                approved = (
                    verdict.get("verdict") == "approve"
                    and verdict.get("sha256") == cue_result["runtime_sha256"]
                )
                status = "Owner approved the matching runtime file." if approved else "Owner listening review pending."
                provenance["sfx"][cue_id]["approval"] = f"CC0 recorded Foley. {status}"
        if music and music_log.exists():
            provenance["music_source"] = json.loads(music_log.read_text())["source"]
            provenance["music_generation_log"] = rel(music_log)
        if only and (AUDIO_SRC / "provenance.json").exists():
            previous = json.loads((AUDIO_SRC / "provenance.json").read_text())
            for key in ("music_source", "music_generation_log"):
                if key in previous:
                    provenance.setdefault(key, previous[key])
            for section in ("sfx", "music"):
                preserved = previous.get(section, {})
                preserved.update(provenance.get(section, {}))
                provenance[section] = preserved
        (AUDIO_SRC / "provenance.json").write_text(json.dumps(provenance, indent=2) + "\n")
    print(f"wrote {out / 'report.json'}")


if __name__ == "__main__":
    main()
