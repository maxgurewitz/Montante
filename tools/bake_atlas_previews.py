"""Bake the first-frame enemy textures from the same WebPs used for full detail."""
import base64
import json
from pathlib import Path

from PIL import Image

src = Path(__file__).resolve().parents[1] / "src"
atlases = sorted((*src.glob("chimera-*.webp"), *src.glob("grizzly-*.webp"), *src.glob("beast-*.webp"),
                  src / "guard-hair.webp", src / "keeper-materials.webp", src / "tailor-materials.webp", *(src / "creatures").glob("*.webp")))
previews = {}
for path in atlases:
    with Image.open(path) as original:
        image = original.convert("RGBA")
    # Keep all three views and four body regions aligned to whole texels.
    if path.parent.name == "creatures" or path.stem in ("chimera-study", "grizzly-study"):
        size = (60, 80)
    elif path.stem in ("keeper-materials","tailor-materials"):
        size = (72, 48)
    elif path.stem.startswith("beast-"):
        size = (100, 32)
    else:
        size = (48, 48)
    image = image.resize(size, Image.Resampling.LANCZOS).transpose(Image.Transpose.FLIP_TOP_BOTTOM)
    indexed = image.quantize(colors=192)
    previews["./" + path.relative_to(src).as_posix()] = {
        "width": image.width, "height": image.height,
        "palette": base64.b64encode(bytes(indexed.getpalette("RGBA"))).decode("ascii"),
        "indices": base64.b64encode(indexed.tobytes()).decode("ascii"),
    }

(src / "enemy-atlas-previews.json").write_text(json.dumps(previews, indent=2) + "\n")
