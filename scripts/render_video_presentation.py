"""
DPC Management System — 1080p Motion-Graphics Video Presentation Renderer
Built using the Python + Pillow + NumPy + FFmpeg/PyAV pipeline from D:\AI Video Editor.
"""

import math
import os
import shutil
import subprocess
import time
import wave
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------
W, H = 1920, 1080
FPS = 30
DURATION = 42.0
TOTAL_FRAMES = int(FPS * DURATION)

PROJECT_ROOT = Path(r"c:\Users\MARK ANGELO\Project Notes\Personal project folder\DPC-ManagementSystem")
ASSETS_UI_DIR = PROJECT_ROOT / "video-output" / "assets"
FONTS_ROOT = PROJECT_ROOT / "client" / "src" / "assets"
OUTPUT_DIR = PROJECT_ROOT / "video-output"
OUTPUT_MP4 = OUTPUT_DIR / "DPC_Management_System_Presentation_1080p.mp4"
AUDIO_WAV = OUTPUT_DIR / "presentation_soundtrack.wav"
CONTACT_SHEET = OUTPUT_DIR / "Presentation_Preview_Sheet.jpg"

FFMPEG_CANDIDATES = [
    r"C:\Users\MARK ANGELO\AppData\Local\ffmpeg\bin\ffmpeg.exe",
    "ffmpeg",
]

# Palette (Matches DPC ChMS Indigo / Slate / Warm Amber UI)
BG_DARK = (11, 17, 32)         # #0B1120
BG_MID = (17, 24, 39)          # #111827
CARD_BG = (24, 34, 54)         # #182236
CARD_BORDER = (51, 65, 85)     # #334155
INDIGO = (99, 102, 241)        # #6366F1
INDIGO_DEEP = (67, 56, 202)    # #4338CA
INDIGO_LIGHT = (165, 180, 252) # #A5B4FC
AMBER = (245, 158, 11)         # #F59E0B
AMBER_LIGHT = (252, 211, 77)   # #FCD34D
EMERALD = (16, 185, 129)       # #10B981
CYAN = (56, 189, 248)          # #38BDF8
WHITE = (248, 250, 252)        # #F8FAFC
SLATE_300 = (203, 213, 225)    # #CBD5E1
SLATE_400 = (148, 163, 184)    # #94A3B8

SCENES = [
    (0.0, 6.0, "Overview"),
    (6.0, 12.0, "Dashboard"),
    (12.0, 18.0, "Members & Ministries"),
    (18.0, 24.0, "Discipleship Portal"),
    (24.0, 30.0, "Curriculum & Sync"),
    (30.0, 36.0, "Hybrid Architecture"),
    (36.0, 42.0, "Closing"),
]


# ---------------------------------------------------------------------------
# Easing & Math Helpers
# ---------------------------------------------------------------------------
def clamp01(x: float) -> float:
    return 0.0 if x < 0.0 else (1.0 if x > 1.0 else x)


def prog(t: float, start: float, dur: float) -> float:
    if dur <= 0:
        return 1.0 if t >= start else 0.0
    return clamp01((t - start) / dur)


def ease_out_cubic(x: float) -> float:
    x = clamp01(x)
    return 1.0 - (1.0 - x) ** 3


def ease_out_quint(x: float) -> float:
    x = clamp01(x)
    return 1.0 - (1.0 - x) ** 5


def ease_in_out_cubic(x: float) -> float:
    x = clamp01(x)
    return 4 * x * x * x if x < 0.5 else 1 - ((-2 * x + 2) ** 3) / 2


def ease_out_back(x: float) -> float:
    x = clamp01(x)
    c1 = 1.70158
    c3 = c1 + 1.0
    return 1.0 + c3 * ((x - 1.0) ** 3) + c1 * ((x - 1.0) ** 2)


# ---------------------------------------------------------------------------
# Font Loader
# ---------------------------------------------------------------------------
def load_fonts():
    barlow_dir = FONTS_ROOT / "Barlow"
    bebas_path = FONTS_ROOT / "Bebas_Neue" / "BebasNeue-Regular.ttf"

    def pick(path_obj: Path, fallback: str):
        return str(path_obj) if path_obj.exists() else fallback

    f_black = pick(barlow_dir / "Barlow-Black.ttf", r"C:\Windows\Fonts\arialbd.ttf")
    f_bold = pick(barlow_dir / "Barlow-Bold.ttf", r"C:\Windows\Fonts\arialbd.ttf")
    f_semi = pick(barlow_dir / "Barlow-SemiBold.ttf", r"C:\Windows\Fonts\arialbd.ttf")
    f_med = pick(barlow_dir / "Barlow-Medium.ttf", r"C:\Windows\Fonts\arial.ttf")
    f_reg = pick(barlow_dir / "Barlow-Regular.ttf", r"C:\Windows\Fonts\arial.ttf")
    f_display = pick(bebas_path, f_black)

    return {
        "hero": ImageFont.truetype(f_black, 84),
        "title": ImageFont.truetype(f_black, 56),
        "title_sm": ImageFont.truetype(f_bold, 46),
        "subtitle": ImageFont.truetype(f_med, 28),
        "body": ImageFont.truetype(f_reg, 24),
        "body_bold": ImageFont.truetype(f_semi, 24),
        "badge": ImageFont.truetype(f_bold, 19),
        "kicker": ImageFont.truetype(f_bold, 18),
        "stat_num": ImageFont.truetype(f_display, 58),
        "stat_lbl": ImageFont.truetype(f_semi, 18),
        "small": ImageFont.truetype(f_med, 16),
    }


# ---------------------------------------------------------------------------
# Audio Soundtrack Synthesizer (Warm Ambient Corporate Pad + Subtle Chimes)
# ---------------------------------------------------------------------------
def synthesize_soundtrack(path: Path):
    sr = 48000
    n = int(sr * DURATION)
    t = np.linspace(0.0, DURATION, n, endpoint=False, dtype=np.float64)

    # Warm uplifting progression in D Major: Dmaj7 -> Bm7 -> Gmaj7 -> A6 (6s per chord, looping)
    chords = [
        [146.83, 220.00, 277.18, 369.99],  # Dmaj7
        [123.47, 185.00, 220.00, 293.66],  # Bm7
        [98.00, 146.83, 196.00, 246.94],   # Gmaj7
        [110.00, 164.81, 220.00, 277.18],  # A6
        [146.83, 220.00, 293.66, 369.99],  # Dmaj
        [98.00, 146.83, 220.00, 293.66],   # Gsus2
        [146.83, 220.00, 293.66, 440.00],  # Dmaj resolve
    ]

    left = np.zeros(n, dtype=np.float64)
    right = np.zeros(n, dtype=np.float64)

    for idx, freqs in enumerate(chords):
        s0 = idx * 6.0
        s1 = (idx + 1) * 6.0
        i0 = int(s0 * sr)
        i1 = min(n, int(s1 * sr))
        seg_t = t[i0:i1] - s0
        seg_len = i1 - i0

        # Smooth crossfade envelope per 6s bar
        env = np.ones(seg_len, dtype=np.float64)
        fade = int(0.85 * sr)
        if fade < seg_len // 2:
            env[:fade] = np.linspace(0.0, 1.0, fade) ** 1.5
            env[-fade:] = np.linspace(1.0, 0.0, fade) ** 1.5

        pad_l = np.zeros(seg_len, dtype=np.float64)
        pad_r = np.zeros(seg_len, dtype=np.float64)
        for j, f in enumerate(freqs):
            detune = 0.003 * (j - 1.5)
            osc_l = (
                0.55 * np.sin(2 * np.pi * f * (1 + detune) * seg_t)
                + 0.20 * np.sin(2 * np.pi * f * 2.0 * seg_t + 0.4)
            )
            osc_r = (
                0.55 * np.sin(2 * np.pi * f * (1 - detune) * seg_t + 0.2)
                + 0.20 * np.sin(2 * np.pi * f * 2.0 * seg_t + 0.9)
            )
            w = 0.14 if j == 0 else 0.095
            pad_l += w * osc_l
            pad_r += w * osc_r

        # Gentle breathing LFO
        lfo = 0.88 + 0.12 * np.sin(2 * np.pi * 0.25 * seg_t)
        left[i0:i1] += pad_l * env * lfo
        right[i0:i1] += pad_r * env * lfo

        # Subtle soft pulse / arpeggio plucks every 0.75s
        arp_notes = [freqs[1] * 2, freqs[2] * 2, freqs[3] * 2, freqs[2] * 2]
        for step in range(8):
            at = step * 0.75
            ai0 = i0 + int(at * sr)
            plen = int(0.65 * sr)
            ai1 = min(n, ai0 + plen)
            if ai1 <= ai0:
                continue
            pt = np.linspace(0.0, (ai1 - ai0) / sr, ai1 - ai0, endpoint=False)
            note = arp_notes[step % len(arp_notes)]
            penv = np.exp(-pt * 6.5) * (1.0 - np.exp(-pt * 140.0))
            pluck = 0.045 * np.sin(2 * np.pi * note * pt) * penv
            pan = 0.35 if (step % 2 == 0) else 0.65
            left[ai0:ai1] += pluck * (1.0 - pan)
            right[ai0:ai1] += pluck * pan

        # Scene transition chime on every scene entry
        if idx > 0:
            ci0 = i0
            clen = int(1.1 * sr)
            ci1 = min(n, ci0 + clen)
            ct = np.linspace(0.0, (ci1 - ci0) / sr, ci1 - ci0, endpoint=False)
            cenv = np.exp(-ct * 4.5) * (1.0 - np.exp(-ct * 180.0))
            chime = (
                0.055 * np.sin(2 * np.pi * 587.33 * ct)
                + 0.035 * np.sin(2 * np.pi * 880.0 * ct)
            ) * cenv
            left[ci0:ci1] += chime
            right[ci0:ci1] += chime

    # Master fade-in & fade-out
    fi = int(1.2 * sr)
    fo = int(2.5 * sr)
    left[:fi] *= np.linspace(0.0, 1.0, fi)
    right[:fi] *= np.linspace(0.0, 1.0, fi)
    left[-fo:] *= np.linspace(1.0, 0.0, fo) ** 1.5
    right[-fo:] *= np.linspace(1.0, 0.0, fo) ** 1.5

    # Soft limiter
    peak = max(np.max(np.abs(left)), np.max(np.abs(right)), 1e-6)
    gain = min(1.0, 0.82 / peak)
    stereo = np.stack([left * gain, right * gain], axis=1)
    pcm = np.clip(stereo * 32767.0, -32767, 32767).astype(np.int16)

    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm.tobytes())


# ---------------------------------------------------------------------------
# Pre-rendered Reusable Visual Layers
# ---------------------------------------------------------------------------
def build_base_background() -> Image.Image:
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    ny = yy / H
    nx = xx / W

    # Deep midnight navy radial gradient
    dist_tl = np.sqrt((nx - 0.18) ** 2 + (ny - 0.18) ** 2)
    dist_br = np.sqrt((nx - 0.85) ** 2 + (ny - 0.85) ** 2)
    glow_indigo = np.clip(1.0 - dist_tl * 1.35, 0.0, 1.0) ** 2.2
    glow_amber = np.clip(1.0 - dist_br * 1.45, 0.0, 1.0) ** 2.6

    r = BG_DARK[0] + glow_indigo * 28 + glow_amber * 34
    g = BG_DARK[1] + glow_indigo * 30 + glow_amber * 20
    b = BG_DARK[2] + glow_indigo * 72 + glow_amber * 8

    arr = np.zeros((H, W, 4), dtype=np.uint8)
    arr[:, :, 0] = np.clip(r, 0, 255)
    arr[:, :, 1] = np.clip(g, 0, 255)
    arr[:, :, 2] = np.clip(b, 0, 255)
    arr[:, :, 3] = 255
    img = Image.fromarray(arr, "RGBA")

    # Subtle dot matrix overlay
    dots = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    dd = ImageDraw.Draw(dots)
    for y in range(40, H, 48):
        for x in range(40, W, 48):
            dd.ellipse((x - 1, y - 1, x + 1, y + 1), fill=(148, 163, 184, 22))
    return Image.alpha_composite(img, dots)


def build_logo_badge(size: int = 230) -> Image.Image:
    logo_path = ASSETS_UI_DIR / "logo.png"
    pad = 44
    full = size + pad * 2
    canvas = Image.new("RGBA", (full, full), (0, 0, 0, 0))

    # Soft indigo + amber outer halo
    halo = Image.new("RGBA", (full, full), (0, 0, 0, 0))
    hd = ImageDraw.Draw(halo)
    hd.ellipse((pad - 12, pad - 12, pad + size + 12, pad + size + 12), fill=(99, 102, 241, 130))
    halo = halo.filter(ImageFilter.GaussianBlur(24))
    canvas = Image.alpha_composite(canvas, halo)

    # Crisp circular container
    cd = ImageDraw.Draw(canvas)
    cd.ellipse((pad - 4, pad - 4, pad + size + 4, pad + size + 4), fill=(15, 23, 42, 255), outline=AMBER + (220,), width=4)

    if logo_path.exists():
        raw = Image.open(logo_path).convert("RGBA")
        inner = int(size * 0.86)
        raw = raw.resize((inner, inner), Image.LANCZOS)
        off = pad + (size - inner) // 2
        canvas.alpha_composite(raw, (off, off))
    return canvas


def build_framed_screenshot(img_path: Path, box_w: int = 920, box_h: int = 630, title: str = "DPC Management System") -> Image.Image:
    """Create a sleek Electron/macOS-style desktop window frame with soft drop shadow."""
    pad = 36
    bar_h = 38
    fw = box_w + pad * 2
    fh = box_h + bar_h + pad * 2
    canvas = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))

    # Drop shadow
    shadow = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.rounded_rectangle((pad, pad + 10, pad + box_w, pad + bar_h + box_h + 10), radius=18, fill=(0, 0, 0, 170))
    shadow = shadow.filter(ImageFilter.GaussianBlur(22))
    canvas = Image.alpha_composite(canvas, shadow)

    # Window shell
    shell = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
    d = ImageDraw.Draw(shell)
    d.rounded_rectangle(
        (pad, pad, pad + box_w, pad + bar_h + box_h),
        radius=16,
        fill=(15, 23, 42, 255),
        outline=(99, 102, 241, 150),
        width=2,
    )
    # Top bar dots
    colors = [(239, 68, 68), (245, 158, 11), (16, 185, 129)]
    for i, c in enumerate(colors):
        cx = pad + 22 + i * 20
        cy = pad + bar_h // 2
        d.ellipse((cx - 5, cy - 5, cx + 5, cy + 5), fill=c + (235,))

    # Window title text
    font_win = ImageFont.truetype(r"C:\Windows\Fonts\segoeui.ttf", 15)
    d.text((pad + 96, pad + 10), title, font=font_win, fill=SLATE_400 + (220,))

    # Paste screenshot cleanly inside rounded mask
    if img_path.exists():
        shot = Image.open(img_path).convert("RGBA")
        # Aspect-fill crop to box_w x box_h
        src_ratio = shot.width / shot.height
        dst_ratio = box_w / box_h
        if src_ratio > dst_ratio:
            nh = box_h
            nw = int(nh * src_ratio)
            shot = shot.resize((nw, nh), Image.LANCZOS)
            crop_x = (nw - box_w) // 2
            shot = shot.crop((crop_x, 0, crop_x + box_w, box_h))
        else:
            nw = box_w
            nh = int(nw / src_ratio)
            shot = shot.resize((nw, nh), Image.LANCZOS)
            shot = shot.crop((0, 0, box_w, box_h))

        # Rounded bottom corners mask
        mask = Image.new("L", (box_w, box_h), 0)
        md = ImageDraw.Draw(mask)
        md.rounded_rectangle((0, -16, box_w, box_h), radius=14, fill=255)
        shell.paste(shot, (pad + 2, pad + bar_h), mask)

    canvas = Image.alpha_composite(canvas, shell)
    return canvas


def scale_alpha(img: Image.Image, mult: float) -> Image.Image:
    if mult >= 0.999:
        return img
    if mult <= 0.001:
        return Image.new("RGBA", img.size, (0, 0, 0, 0))
    arr = np.array(img, dtype=np.uint8)
    arr[:, :, 3] = np.clip(arr[:, :, 3].astype(np.float32) * mult, 0, 255).astype(np.uint8)
    return Image.fromarray(arr, "RGBA")


def paste_centered(dst: Image.Image, src: Image.Image, cx: int, cy: int, scale: float = 1.0, alpha: float = 1.0):
    if alpha <= 0.005 or scale <= 0.01:
        return
    if abs(scale - 1.0) > 0.003:
        nw = max(2, int(src.width * scale))
        nh = max(2, int(src.height * scale))
        src = src.resize((nw, nh), Image.BILINEAR)
    if alpha < 0.995:
        src = scale_alpha(src, alpha)
    x = int(cx - src.width * 0.5)
    y = int(cy - src.height * 0.5)
    dst.alpha_composite(src, (x, y))


def draw_pill(draw: ImageDraw.ImageDraw, x: int, y: int, text: str, font, bg, border, fg, alpha: int = 255, pad_x: int = 22, pad_y: int = 10):
    bbox = draw.textbbox((0, 0), text, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    w, h = tw + pad_x * 2, th + pad_y * 2
    draw.rounded_rectangle(
        (x, y, x + w, y + h),
        radius=h // 2,
        fill=bg + (int(alpha * 0.85),),
        outline=border + (alpha,),
        width=2,
    )
    draw.text((x + pad_x - bbox[0], y + pad_y - bbox[1]), text, font=font, fill=fg + (alpha,))
    return w, h


def draw_bullet_card(draw: ImageDraw.ImageDraw, x: int, y: int, w: int, h: int, title: str, desc: str, accent, fonts, alpha: int = 255):
    draw.rounded_rectangle(
        (x, y, x + w, y + h),
        radius=16,
        fill=CARD_BG + (int(alpha * 0.90),),
        outline=CARD_BORDER + (alpha,),
        width=2,
    )
    # Left accent bar
    draw.rounded_rectangle((x + 14, y + 18, x + 20, y + h - 18), radius=3, fill=accent + (alpha,))
    draw.text((x + 36, y + 16), title, font=fonts["body_bold"], fill=WHITE + (alpha,))
    draw.text((x + 36, y + 50), desc, font=fonts["small"], fill=SLATE_300 + (alpha,))


def draw_chrome_hud(frame: Image.Image, t: float, scene_idx: int, fonts):
    """Top subtle header & bottom scene progress indicator."""
    hud = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(hud)

    # Top-left brand tag (visible on scenes 1..5)
    if 0 < scene_idx < 6:
        d.ellipse((64, 40, 76, 52), fill=AMBER + (240,))
        d.text((88, 34), "DPC MANAGEMENT SYSTEM", font=fonts["kicker"], fill=SLATE_300 + (220,))
        sec_label = f"0{scene_idx} / 05  ·  {SCENES[scene_idx][2].upper()}"
        sb = d.textbbox((0, 0), sec_label, font=fonts["kicker"])
        d.text((W - 64 - (sb[2] - sb[0]), 34), sec_label, font=fonts["kicker"], fill=INDIGO_LIGHT + (220,))

    # Bottom progress bar
    bar_y = H - 20
    bar_x0, bar_x1 = 64, W - 64
    d.rounded_rectangle((bar_x0, bar_y, bar_x1, bar_y + 5), radius=3, fill=(30, 41, 59, 180))
    fill_x = int(bar_x0 + (bar_x1 - bar_x0) * clamp01(t / DURATION))
    if fill_x > bar_x0 + 4:
        d.rounded_rectangle((bar_x0, bar_y, fill_x, bar_y + 5), radius=3, fill=INDIGO + (235,))
        d.ellipse((fill_x - 5, bar_y - 3, fill_x + 5, bar_y + 8), fill=AMBER + (255,))

    return Image.alpha_composite(frame, hud)


# ---------------------------------------------------------------------------
# Scene Renderers
# ---------------------------------------------------------------------------
def render_scene_1_title(frame: Image.Image, lt: float, logo_badge: Image.Image, fonts) -> Image.Image:
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Animated subtle concentric rings behind logo
    rp = ease_out_cubic(prog(lt, 0.15, 1.3))
    cx, cy = W // 2, 315
    for rad, col, a_max in [(175, INDIGO, 90), (245, AMBER, 55), (320, INDIGO_LIGHT, 32)]:
        r = int(rad * (0.75 + 0.25 * rp) + 6 * math.sin(lt * 1.8))
        d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=col + (int(a_max * rp),), width=2)

    # Logo pop-in
    lp = ease_out_back(prog(lt, 0.1, 0.95))
    paste_centered(ov, logo_badge, cx, cy, scale=0.72 + 0.28 * lp, alpha=clamp01(prog(lt, 0.1, 0.55)))

    # Kicker pill
    kp = ease_out_cubic(prog(lt, 0.7, 0.6))
    if kp > 0.01:
        k_txt = "DAET PRESBYTERIAN CHURCH  ·  CHMS v1.0"
        kb = d.textbbox((0, 0), k_txt, font=fonts["kicker"])
        kw = (kb[2] - kb[0]) + 44
        draw_pill(
            d,
            (W - kw) // 2,
            int(500 + (1 - kp) * 24),
            k_txt,
            fonts["kicker"],
            (30, 41, 59),
            AMBER,
            AMBER_LIGHT,
            int(255 * kp),
        )

    # Hero Title
    tp = ease_out_quint(prog(lt, 0.95, 0.85))
    if tp > 0.01:
        title = "DPC MANAGEMENT SYSTEM"
        tb = d.textbbox((0, 0), title, font=fonts["hero"])
        tx = (W - (tb[2] - tb[0])) // 2
        ty = int(572 + (1 - tp) * 34)
        d.text((tx, ty), title, font=fonts["hero"], fill=WHITE + (int(255 * tp),))

    # Subtitle
    sp = ease_out_cubic(prog(lt, 1.35, 0.75))
    if sp > 0.01:
        sub = "Enterprise Church Operations, Discipleship Intelligence & Hybrid Cloud Sync"
        sb = d.textbbox((0, 0), sub, font=fonts["subtitle"])
        sx = (W - (sb[2] - sb[0])) // 2
        sy = int(684 + (1 - sp) * 24)
        d.text((sx, sy), sub, font=fonts["subtitle"], fill=SLATE_300 + (int(240 * sp),))

    # Feature pills row
    pills = ["Hybrid Local-First", "LAN Multi-Station", "Electron Desktop + Web", "Supabase Cloud Sync"]
    total_w = 0
    pill_dims = []
    for txt in pills:
        bb = d.textbbox((0, 0), txt, font=fonts["badge"])
        pw = (bb[2] - bb[0]) + 44
        pill_dims.append((txt, pw))
        total_w += pw + 18
    total_w -= 18
    px = (W - total_w) // 2
    for i, (txt, pw) in enumerate(pill_dims):
        pp = ease_out_cubic(prog(lt, 1.85 + i * 0.16, 0.55))
        if pp > 0.01:
            draw_pill(
                d,
                px,
                int(780 + (1 - pp) * 26),
                txt,
                fonts["badge"],
                (24, 34, 54),
                INDIGO,
                INDIGO_LIGHT,
                int(255 * pp),
            )
        px += pw + 18

    return Image.alpha_composite(frame, ov)


def render_split_showcase(
    frame: Image.Image,
    lt: float,
    shot: Image.Image,
    fonts,
    kicker: str,
    headline_1: str,
    headline_2: str,
    cards: list,
    shot_on_right: bool = True,
    stats: list = None,
    extra_pills: list = None,
) -> Image.Image:
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    text_x = 84 if shot_on_right else 1070
    shot_cx = 1380 if shot_on_right else 540
    shot_cy = 550

    # Screenshot entrance + gentle continuous float/zoom
    sp = ease_out_quint(prog(lt, 0.15, 0.95))
    slide_off = int((1.0 - sp) * (90 if shot_on_right else -90))
    ken_burns = 0.96 + 0.04 * sp + 0.018 * (lt / 6.0)
    float_y = int(math.sin(lt * 1.4) * 5)
    paste_centered(ov, shot, shot_cx + slide_off, shot_cy + float_y, scale=ken_burns, alpha=clamp01(prog(lt, 0.15, 0.55)))

    # Kicker
    kp = ease_out_cubic(prog(lt, 0.1, 0.5))
    if kp > 0.01:
        draw_pill(d, text_x, int(138 + (1 - kp) * 18), kicker, fonts["kicker"], (30, 41, 59), INDIGO, INDIGO_LIGHT, int(255 * kp), pad_x=18, pad_y=8)

    # 2-line Headline
    hp = ease_out_quint(prog(lt, 0.25, 0.7))
    if hp > 0.01:
        a = int(255 * hp)
        dy = int((1 - hp) * 28)
        d.text((text_x, 206 + dy), headline_1, font=fonts["title"], fill=WHITE + (a,))
        d.text((text_x, 272 + dy), headline_2, font=fonts["title"], fill=AMBER_LIGHT + (a,))

    # Optional Stats Row
    y_cursor = 365
    if stats:
        card_w = 240
        for i, (num, lbl, col) in enumerate(stats):
            stp = ease_out_cubic(prog(lt, 0.6 + i * 0.14, 0.55))
            if stp > 0.01:
                sx = text_x + i * (card_w + 18)
                sy = int(y_cursor + (1 - stp) * 20)
                a = int(255 * stp)
                d.rounded_rectangle((sx, sy, sx + card_w, sy + 114), radius=14, fill=CARD_BG + (int(a * 0.92),), outline=col + (a,), width=2)
                d.text((sx + 20, sy + 12), num, font=fonts["stat_num"], fill=col + (a,))
                d.text((sx + 20, sy + 78), lbl, font=fonts["stat_lbl"], fill=SLATE_300 + (a,))
        y_cursor += 142

    # Feature Cards
    cw = 760
    for i, (ctitle, cdesc, acc) in enumerate(cards):
        cp = ease_out_cubic(prog(lt, 0.75 + i * 0.18, 0.55))
        if cp > 0.01:
            cy = int(y_cursor + i * 116 + (1 - cp) * 22)
            draw_bullet_card(d, text_x, cy, cw, 98, ctitle, cdesc, acc, fonts, int(255 * cp))

    # Optional ministry / tag pills at bottom
    if extra_pills:
        py = y_cursor + len(cards) * 116 + 14
        px = text_x
        for i, txt in enumerate(extra_pills):
            ep = ease_out_cubic(prog(lt, 1.35 + i * 0.08, 0.45))
            bb = d.textbbox((0, 0), txt, font=fonts["small"])
            pw = (bb[2] - bb[0]) + 30
            if px + pw > text_x + cw:
                px = text_x
                py += 46
            if ep > 0.01:
                draw_pill(d, px, int(py + (1 - ep) * 14), txt, fonts["small"], (30, 41, 59), EMERALD, WHITE, int(245 * ep), pad_x=15, pad_y=7)
            px += pw + 12

    return Image.alpha_composite(frame, ov)


def render_scene_6_architecture(frame: Image.Image, lt: float, fonts) -> Image.Image:
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Header
    hp = ease_out_quint(prog(lt, 0.15, 0.7))
    if hp > 0.01:
        title = "HYBRID LOCAL-FIRST ARCHITECTURE"
        tb = d.textbbox((0, 0), title, font=fonts["title"])
        d.text(((W - (tb[2] - tb[0])) // 2, int(112 + (1 - hp) * 24)), title, font=fonts["title"], fill=WHITE + (int(255 * hp),))
        sub = "Zero-downtime Sunday operations on LAN — with real-time WebSockets & Supabase Cloud Sync"
        sb = d.textbbox((0, 0), sub, font=fonts["subtitle"])
        d.text(((W - (sb[2] - sb[0])) // 2, int(184 + (1 - hp) * 18)), sub, font=fonts["subtitle"], fill=SLATE_300 + (int(230 * hp),))

    tiers = [
        (
            "01  ·  PRESENTATION LAYER",
            "React 18  ·  TypeScript  ·  Tailwind CSS  ·  Electron Desktop Shell",
            ["Responsive Role Dashboards", "Check-In Kiosk & Security Tags", "Socket.io Live Updates"],
            INDIGO,
            275,
        ),
        (
            "02  ·  APPLICATION & INTELLIGENCE LAYER",
            "Node.js  ·  Express API  ·  JWT RBAC (5 Roles)  ·  Socket.io Broadcaster",
            ["Automated Sunday & Duty Cycles", "Discipleship At-Risk Engine", "Online-to-Local Pull Sync"],
            AMBER,
            510,
        ),
        (
            "03  ·  PERSISTENCE & REPLICATION LAYER",
            "PostgreSQL Local Master (24+ Indexed Tables)  ·  Supabase Cloud Backup",
            ["Multi-Workstation LAN Sharing", "Audit Trail & Year Purge", "Bidirectional Cloud Replication"],
            EMERALD,
            745,
        ),
    ]

    box_w = 1520
    box_x = (W - box_w) // 2
    box_h = 166

    for idx, (label, stack, pills, col, y) in enumerate(tiers):
        tp = ease_out_quint(prog(lt, 0.45 + idx * 0.35, 0.7))
        if tp <= 0.01:
            continue
        a = int(255 * tp)
        dy = int((1 - tp) * 32)
        yy = y + dy
        d.rounded_rectangle((box_x, yy, box_x + box_w, yy + box_h), radius=20, fill=CARD_BG + (int(a * 0.94),), outline=col + (a,), width=3)
        d.rounded_rectangle((box_x + 22, yy + 22, box_x + 30, yy + box_h - 22), radius=4, fill=col + (a,))
        d.text((box_x + 54, yy + 20), label, font=fonts["kicker"], fill=col + (a,))
        d.text((box_x + 54, yy + 52), stack, font=fonts["body_bold"], fill=WHITE + (a,))

        px = box_x + 54
        for ptxt in pills:
            pw, _ = draw_pill(d, px, yy + 102, ptxt, fonts["small"], (15, 23, 42), col, SLATE_300, a, pad_x=16, pad_y=7)
            px += pw + 14

        # Animated connector arrows between tiers
        if idx < 2:
            ap = ease_out_cubic(prog(lt, 0.85 + idx * 0.35, 0.45))
            if ap > 0.01:
                y_start = y + box_h + 6
                y_end = tiers[idx + 1][4] - 6
                for cx in (W // 2 - 220, W // 2, W // 2 + 220):
                    d.line((cx, y_start, cx, y_end), fill=SLATE_400 + (int(150 * ap),), width=3)
                    # Moving glowing data packet dot
                    phase = (lt * 1.3 + idx * 0.4) % 1.0
                    py = int(y_start + (y_end - y_start) * phase)
                    d.ellipse((cx - 6, py - 6, cx + 6, py + 6), fill=col + (int(255 * ap),))

    return Image.alpha_composite(frame, ov)


def render_scene_7_closing(frame: Image.Image, lt: float, logo_badge: Image.Image, fonts) -> Image.Image:
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    cx, cy = W // 2, 340
    lp = ease_out_back(prog(lt, 0.15, 0.85))
    paste_centered(ov, logo_badge, cx, cy, scale=0.78 + 0.22 * lp, alpha=clamp01(prog(lt, 0.15, 0.5)))

    tp = ease_out_quint(prog(lt, 0.65, 0.8))
    if tp > 0.01:
        t1 = "BUILT FOR MINISTRY."
        t2 = "ENGINEERED FOR EXCELLENCE."
        b1 = d.textbbox((0, 0), t1, font=fonts["title"])
        b2 = d.textbbox((0, 0), t2, font=fonts["title"])
        dy = int((1 - tp) * 28)
        a = int(255 * tp)
        d.text(((W - (b1[2] - b1[0])) // 2, 520 + dy), t1, font=fonts["title"], fill=WHITE + (a,))
        d.text(((W - (b2[2] - b2[0])) // 2, 592 + dy), t2, font=fonts["title"], fill=AMBER_LIGHT + (a,))

    sp = ease_out_cubic(prog(lt, 1.25, 0.65))
    if sp > 0.01:
        sub = "Daet Presbyterian Church Management System (ChMS)  ·  Local-First + Cloud Ready"
        sb = d.textbbox((0, 0), sub, font=fonts["subtitle"])
        d.text(((W - (sb[2] - sb[0])) // 2, int(692 + (1 - sp) * 18)), sub, font=fonts["subtitle"], fill=SLATE_300 + (int(235 * sp),))

    # Closing badge
    bp = ease_out_cubic(prog(lt, 1.75, 0.6))
    if bp > 0.01:
        txt = "READY FOR DEPLOYMENT  ·  WINDOWS DESKTOP & LAN WEB"
        bb = d.textbbox((0, 0), txt, font=fonts["badge"])
        bw = (bb[2] - bb[0]) + 48
        draw_pill(d, (W - bw) // 2, int(775 + (1 - bp) * 20), txt, fonts["badge"], (24, 34, 54), EMERALD, EMERALD, int(255 * bp))

    return Image.alpha_composite(frame, ov)


def apply_scene_fade(frame: Image.Image, lt: float, scene_dur: float, is_first: bool, is_last: bool) -> Image.Image:
    fade_in = 0.45 if not is_first else 0.65
    fade_out = 0.45 if not is_last else 1.2
    alpha_black = 0.0
    if lt < fade_in:
        alpha_black = 1.0 - ease_out_cubic(lt / fade_in)
    elif lt > scene_dur - fade_out:
        alpha_black = ease_in_out_cubic((lt - (scene_dur - fade_out)) / fade_out)

    if alpha_black > 0.005:
        veil = Image.new("RGBA", (W, H), BG_DARK + (int(255 * clamp01(alpha_black)),))
        return Image.alpha_composite(frame, veil)
    return frame


# ---------------------------------------------------------------------------
# Encoder (FFmpeg preferred, PyAV fallback)
# ---------------------------------------------------------------------------
def find_ffmpeg():
    for cand in FFMPEG_CANDIDATES:
        if os.path.isfile(cand):
            return cand
        found = shutil.which(cand)
        if found:
            return found
    return None


def main():
    t0 = time.time()
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    print("1/4 Loading fonts & visual assets...")
    fonts = load_fonts()
    base_bg = build_base_background()
    logo_badge = build_logo_badge(224)

    shot_dash = build_framed_screenshot(ASSETS_UI_DIR / "dashboard.png", 900, 620, "DPC ChMS — Executive Dashboard")
    shot_mem = build_framed_screenshot(ASSETS_UI_DIR / "members.png", 900, 620, "DPC ChMS — Members & Households")
    shot_bs = build_framed_screenshot(ASSETS_UI_DIR / "biblestudy.png", 900, 620, "DPC ChMS — Leader Portal & Bible Study")
    shot_cur = build_framed_screenshot(ASSETS_UI_DIR / "curriculum.png", 900, 620, "DPC ChMS — 365-Day Curriculum Tracker")

    print("2/4 Synthesizing ambient corporate soundtrack...")
    synthesize_soundtrack(AUDIO_WAV)

    ffmpeg_exe = find_ffmpeg()
    use_pyav = ffmpeg_exe is None

    if not use_pyav:
        print(f"3/4 Rendering {TOTAL_FRAMES} frames ({W}x{H} @ {FPS}fps) via FFmpeg...")
        ffmpeg_cmd = [
            ffmpeg_exe,
            "-y",
            "-f", "rawvideo",
            "-vcodec", "rawvideo",
            "-pix_fmt", "rgb24",
            "-s", f"{W}x{H}",
            "-r", str(FPS),
            "-i", "-",
            "-i", str(AUDIO_WAV),
            "-c:v", "libx264",
            "-preset", "medium",
            "-crf", "18",
            "-pix_fmt", "yuv420p",
            "-c:a", "aac",
            "-b:a", "192k",
            "-shortest",
            "-movflags", "+faststart",
            str(OUTPUT_MP4),
        ]
        proc = subprocess.Popen(ffmpeg_cmd, stdin=subprocess.PIPE)
    else:
        import av
        print(f"3/4 Rendering {TOTAL_FRAMES} frames ({W}x{H} @ {FPS}fps) via PyAV...")
        container = av.open(str(OUTPUT_MP4), mode="w")
        vstream = container.add_stream("libx264", rate=FPS)
        vstream.width = W
        vstream.height = H
        vstream.pix_fmt = "yuv420p"
        vstream.options = {"crf": "18", "preset": "medium"}
        astream = container.add_stream("aac", rate=48000)
        astream.layout = "stereo"
        astream.bit_rate = 192000

    # Sample frames for visual verification contact sheet (1 mid-frame per scene)
    sample_indices = {int((s0 + 3.2) * FPS): idx for idx, (s0, _, _) in enumerate(SCENES)}
    samples = {}

    for f in range(TOTAL_FRAMES):
        t = f / FPS
        scene_idx = min(len(SCENES) - 1, int(t // 6.0))
        s0, s1, _ = SCENES[scene_idx]
        lt = t - s0
        sdur = s1 - s0

        frame = base_bg.copy()

        if scene_idx == 0:
            frame = render_scene_1_title(frame, lt, logo_badge, fonts)
        elif scene_idx == 1:
            frame = render_split_showcase(
                frame, lt, shot_dash, fonts,
                kicker="COMMAND CENTER",
                headline_1="Real-Time Church",
                headline_2="Executive Dashboard",
                shot_on_right=True,
                stats=[
                    ("7", "Age Ministries", INDIGO_LIGHT),
                    ("5", "RBAC User Roles", AMBER_LIGHT),
                    ("24+", "PostgreSQL Tables", EMERALD),
                ],
                cards=[
                    ("Live Attendance & Service Authority", "Track Sunday worship, special services, and instant headcount trends.", INDIGO),
                    ("Multi-Workstation Socket.io Sync", "Instant updates across admin desks and check-in kiosks over LAN.", CYAN),
                ],
            )
        elif scene_idx == 2:
            frame = render_split_showcase(
                frame, lt, shot_mem, fonts,
                kicker="MEMBERS & CHECK-IN",
                headline_1="Unified Directory &",
                headline_2="Safe Kids Check-In",
                shot_on_right=False,
                cards=[
                    ("Household & Ministry Profiles", "Complete member directory organized across 7 age-bracket ministries.", INDIGO),
                    ("4-Digit Pickup Security Codes", "Automated parent-child security tags for Kinder & Elementary checkout.", AMBER),
                    ("Sunday & Duty Rotations", "Automated dishwashing fellowship & Saturday cleaning team schedules.", EMERALD),
                ],
                extra_pills=["Kinder", "Elementary", "Highschool", "Youth", "Young Adult", "Junior Adult", "Old Adult"],
            )
        elif scene_idx == 3:
            frame = render_split_showcase(
                frame, lt, shot_bs, fonts,
                kicker="DISCIPLESHIP INTELLIGENCE",
                headline_1="Dedicated Leader",
                headline_2="Portal & Care Alerts",
                shot_on_right=True,
                cards=[
                    ("Small Group Roll-Call & Notes", "Fast Bible study session tracking, rescheduling, and group merging.", INDIGO),
                    ("At-Risk Disciple Detection", "Early alerts for consecutive absences so leaders can reach out fast.", AMBER),
                    ("Lifecycle & Transition History", "Full visibility across Active, Completed, and Archived study groups.", EMERALD),
                ],
            )
        elif scene_idx == 4:
            frame = render_split_showcase(
                frame, lt, shot_cur, fonts,
                kicker="GROWTH & INVITATIONS",
                headline_1="365-Day Curriculum &",
                headline_2="Online-to-Local Sync",
                shot_on_right=False,
                cards=[
                    ("365-Day Bible Reading Tracker", "Personal scripture reading plans with catch-up alignment for members.", INDIGO),
                    ("Event Invitations & Planned Visits", "Shareable RSVP links & Sunday visit plans pulled explicitly into Local Master.", AMBER),
                    ("Sunday Reflection Integration", "Confirmed event arrivals cleanly reflect into Sunday worship attendance.", EMERALD),
                ],
            )
        elif scene_idx == 5:
            frame = render_scene_6_architecture(frame, lt, fonts)
        else:
            frame = render_scene_7_closing(frame, lt, logo_badge, fonts)

        frame = draw_chrome_hud(frame, t, scene_idx, fonts)
        frame = apply_scene_fade(frame, lt, sdur, scene_idx == 0, scene_idx == len(SCENES) - 1)

        rgb = frame.convert("RGB")
        if f in sample_indices:
            samples[sample_indices[f]] = rgb.resize((640, 360), Image.LANCZOS)

        if not use_pyav:
            proc.stdin.write(rgb.tobytes())
        else:
            av_frame = av.VideoFrame.from_image(rgb)
            for packet in vstream.encode(av_frame):
                container.mux(packet)

        if (f + 1) % 180 == 0 or f == TOTAL_FRAMES - 1:
            print(f"   Rendered {f + 1}/{TOTAL_FRAMES} frames ({(f + 1) * 100 // TOTAL_FRAMES}%)")

    if not use_pyav:
        proc.stdin.close()
        ret = proc.wait()
        if ret != 0:
            raise RuntimeError(f"FFmpeg exited with code {ret}")
    else:
        for packet in vstream.encode():
            container.mux(packet)
        # Mux WAV audio via PyAV
        in_audio = av.open(str(AUDIO_WAV))
        resampler = av.AudioResampler(format="fltp", layout="stereo", rate=48000)
        for aframe in in_audio.decode(audio=0):
            for rframe in resampler.resample(aframe):
                for packet in astream.encode(rframe):
                    container.mux(packet)
        for packet in astream.encode():
            container.mux(packet)
        in_audio.close()
        container.close()

    # Build 2x4 contact sheet for visual verification
    print("4/4 Saving visual verification contact sheet...")
    sheet = Image.new("RGB", (640 * 2 + 30, 360 * 4 + 50), BG_DARK)
    for idx in range(len(SCENES)):
        if idx in samples:
            col = idx % 2
            row = idx // 2
            sheet.paste(samples[idx], (10 + col * 650, 10 + row * 370))
    sheet.save(CONTACT_SHEET, quality=90)

    elapsed = time.time() - t0
    size_mb = OUTPUT_MP4.stat().st_size / (1024 * 1024)
    print(f"DONE in {elapsed:.1f}s -> {OUTPUT_MP4} ({size_mb:.2f} MB)")


if __name__ == "__main__":
    main()
