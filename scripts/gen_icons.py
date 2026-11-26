#!/usr/bin/env python3
"""Generate PWA icons and Android mipmap launcher icons from assets/app-logo.png."""

import argparse
from pathlib import Path
from PIL import Image

ANDROID_DENSITIES = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--android", action="store_true", help="Also populate android/app/src/main/res mipmap icons")
    args = parser.parse_args()

    root = Path(__file__).resolve().parent.parent
    src_logo = root / "assets" / "app-logo.png"
    if not src_logo.exists():
        raise FileNotFoundError(f"Logo not found: {src_logo}")

    img = Image.open(src_logo).convert("RGBA")

    # PWA icons
    for size in (192, 512):
        out = img.resize((size, size), Image.Resampling.LANCZOS)
        out.save(root / "assets" / f"icon-{size}.png", "PNG")

    if args.android:
        res_dir = root / "android" / "app" / "src" / "main" / "res"
        if res_dir.exists():
            for folder, px in ANDROID_DENSITIES.items():
                mdir = res_dir / folder
                mdir.mkdir(parents=True, exist_ok=True)
                resized = img.resize((px, px), Image.Resampling.LANCZOS)
                for fname in ("ic_launcher.png", "ic_launcher_round.png", "ic_launcher_foreground.png"):
                    resized.save(mdir / fname, "PNG")
            print("Generated Android mipmap icons.")


if __name__ == "__main__":
    main()
