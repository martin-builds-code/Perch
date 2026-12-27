"""Derive ART-002 delivery variants from an untouched Faffbot PNG master."""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("master", type=Path)
    parser.add_argument("output", type=Path, help="New directory for the two variants and their checksums")
    args = parser.parse_args()
    with Image.open(args.master) as source:
        if source.format != "PNG" or "A" not in source.getbands():
            raise SystemExit("Supply the native transparent PNG master.")
        if source.width * source.height > 16_777_216:
            raise SystemExit("Master exceeds the supported pixel count.")
        original = np.array(source.convert("RGBA"))

    alpha = original[:, :, 3]
    if not np.any(alpha == 0) or not np.any(alpha >= 224):
        raise SystemExit("Master needs transparent margins and an opaque subject.")
    if any(np.any(edge >= 24) for edge in (alpha[0], alpha[-1], alpha[:, 0], alpha[:, -1])):
        raise SystemExit("Subject touches the master edge. Review framing before optimization.")

    # ART-002 leaves RGB and ordinary antialiasing alone. It only tapers faint
    # pixels that are more than two pixels from the covered silhouette.
    distance = distance_transform_edt(alpha < 128)
    outer = (alpha > 0) & (alpha < 24) & (distance > 2)
    delivery = original.copy()
    delivery[:, :, 3][outer] = np.rint(
        alpha[outer] * np.clip((10 - distance[outer]) / 8, 0, 1)
    ).astype(np.uint8)

    image = Image.fromarray(delivery)
    height = max((image.width + 1) // 2, image.height)
    if height < 720:
        raise SystemExit("Master is too small for the approved 1440 × 720 delivery size.")
    canvas = Image.new("RGBA", (height * 2, height))
    canvas.paste(image, ((canvas.width - image.width) // 2, (canvas.height - image.height) // 2))
    image = canvas.resize((1440, 720), Image.Resampling.LANCZOS)

    args.output.mkdir(parents=False, exist_ok=False)
    png, webp = (args.output / name for name in ("delivery.png", "delivery.webp"))
    image.save(png, optimize=True)
    image.save(webp, quality=90, alpha_quality=100, method=6)
    expected = image.getchannel("A").tobytes()
    for path in (png, webp):
        with Image.open(path) as variant:
            if variant.size != (1440, 720) or variant.convert("RGBA").getchannel("A").tobytes() != expected:
                raise SystemExit(f"Decoded alpha or dimensions changed: {path.name}")
        if path.stat().st_size > 1_048_576:
            raise SystemExit(f"Delivery variant exceeds 1 MiB: {path.name}")
    metadata = {f"{path.suffix[1:]}Sha256": hashlib.sha256(path.read_bytes()).hexdigest()
                for path in (png, webp)}
    (args.output / "checksums.json").write_text(json.dumps(metadata, indent=2) + "\n")
    print(json.dumps(metadata))


if __name__ == "__main__":
    main()
