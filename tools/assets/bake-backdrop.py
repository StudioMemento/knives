"""Bake the showroom's display-space radial gradient into a lossless image."""
from pathlib import Path

import numpy as np
from PIL import Image


width, height = 1024, 768
y, x = np.ogrid[:height, :width]
radius = np.hypot(((x + 0.5) / width - 0.5) / 0.83,
                  ((y + 0.5) / height - 0.75) / 0.66)
stops = [0, 0.38, 0.72, 1]
colors = [[26, 27, 28], [16, 17, 18], [8, 9, 10], [4, 4, 5]]
rgb = np.stack([np.interp(radius, stops, channel) for channel in zip(*colors)], axis=-1)
# Preserve the mean brightness of the previous 0.9% neutral grain overlay.
rgb = rgb * 0.991 + 127.5 * 0.009

# Round neighbouring pixels at different thresholds in display space. Sharing
# the threshold across channels preserves the neutral tint of this dark ramp.
threshold = np.mod(52.9829189 * np.mod(0.06711056 * x + 0.00583715 * y, 1), 1)

pixels = np.floor(rgb + threshold[..., None]).astype(np.uint8)
target = Path(__file__).resolve().parents[2] / "public" / "ui" / "studio-backdrop-v83.webp"
Image.fromarray(pixels).save(target, lossless=True, method=6)
