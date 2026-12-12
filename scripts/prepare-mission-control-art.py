"""Build private WebP derivatives from the approved Batch 01 masters."""
import argparse
from pathlib import Path
from PIL import Image, ImageChops, ImageOps

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("masters", type=Path)
parser.add_argument("output", type=Path)
parser.add_argument("--collection-cover", type=Path)
args = parser.parse_args()
args.output.mkdir(parents=True, exist_ok=True)

def source(name):
    with Image.open(args.masters / name) as image:
        return image.copy()

def save(image, name, size, quality=86, lossless=False):
    image.thumbnail(size, Image.Resampling.LANCZOS)
    path = args.output / f"{name}.webp"
    image.save(path, quality=quality, lossless=lossless, method=6, exact=True)
    return path

def cutout(original, name, size, remove_neutral=False, lossless=False, alpha_levels=None):
    image = original.convert("RGBA")
    if original.mode != "RGBA":
        raise ValueError(f"{name} requires an alpha channel")
    red, green, blue, alpha = image.split()
    if remove_neutral:
        # Keep the gold mark and remove the neutral haze in its source sheet.
        chroma = ImageChops.subtract(red, blue)
        warmth = ImageChops.subtract(green, blue)
        alpha = ImageChops.multiply(alpha, ImageChops.darker(
            chroma.point(lambda v: min(255, max(0, (v - 12) * 10))),
            warmth.point(lambda v: min(255, max(0, (v - 5) * 13))),
        ))
    if alpha_levels:
        clear, solid = alpha_levels
        alpha = alpha.point(lambda value: round(255 * max(0, min(1, (value - clear) / (solid - clear)))))
    else:
        alpha = alpha.point(lambda value: value if value > 6 else 0)
    image.putalpha(alpha)
    bounds = alpha.getbbox()
    if not bounds or alpha.getextrema()[0] != 0:
        raise ValueError(f"{name} lacks transparent background")
    image = image.crop(bounds)
    image.thumbnail((size[0] - 16, size[1] - 16), Image.Resampling.LANCZOS)
    image = ImageOps.expand(image, border=8, fill=(0, 0, 0, 0))
    path = save(image, name, size, quality=90, lossless=lossless)
    with Image.open(path) as derivative:
        alpha = derivative.getchannel("A")
        width, height = derivative.size
        for edge in [(0, 0, width, 1), (0, height-1, width, height),
                     (0, 0, 1, height), (width-1, 0, width, height)]:
            if alpha.crop(edge).getbbox():
                raise ValueError(f"{name} has nontransparent border pixels")
        print(f"{name}: {width}×{height}, alpha {alpha.getextrema()}, {path.stat().st_size} bytes")

def texture(master, name):
    # Reflect the approved texture across both axes. Opposite tile edges then
    # match without filling or recoloring any part of the approved painting.
    base = source(master).convert("RGB")
    base.thumbnail((256, 256), Image.Resampling.LANCZOS)
    width, height = base.size
    tile = Image.new("RGB", (width * 2, height * 2))
    tile.paste(base, (0, 0))
    tile.paste(ImageOps.mirror(base), (width, 0))
    tile.paste(ImageOps.flip(base), (0, height))
    tile.paste(ImageOps.mirror(ImageOps.flip(base)), (width, height))
    path = args.output / f"{name}.webp"
    tile.save(path, lossless=True, method=6)
    with Image.open(path) as result:
        for first, last in [
            ((0, 0, 1, 2*height), (2*width-1, 0, 2*width, 2*height)),
            ((0, 0, 2*width, 1), (0, 2*height-1, 2*width, 2*height)),
            ((width-1, 0, width, 2*height), (width, 0, width+1, 2*height)),
            ((0, height-1, 2*width, height), (0, height, 2*width, height+1)),
        ]:
            if ImageChops.difference(result.crop(first), result.crop(last)).getbbox():
                raise ValueError(f"{name} has a visible seam")
        print(f"{name}: 0 pixel channel difference across tile joins, {path.stat().st_size} bytes")

cutout(source("01-Crown.webp"), "crown", (220, 180))
flourish = source("02-Flourish-source-sheet-option-1.png").crop((180, 15, 1595, 194))
cutout(flourish, "flourish", (1200, 210), remove_neutral=True, lossless=True)
# The low-opacity gold fringe reads as a halo against the dark plum sidebar.
cutout(flourish, "sidebar-flourish", (900, 148), remove_neutral=True, lossless=True,
       alpha_levels=(92, 214))
cutout(source("06-Sleeping-kitty.webp"), "sleeping-kitty", (560, 390))
cutout(source("07-Corgis-default.webp"), "corgis", (400, 270))
cutout(source("08-Botanical-corner-approved-cutout.webp"), "botanical", (460, 315))
cutout(source("09-Studio-source-sheet-top-middle.png").crop((530, 5, 995, 490)),
       "studio", (400, 400))
cutout(source("10-Arctic-fox.webp"), "season-companion", (680, 460))
texture("05-Navigation.webp", "navigation")
texture("11-Daylight-workspace.webp", "workspace-daylight")
texture("12-Midnight-workspace-option-4.png", "workspace-midnight")
for theme, filename in [
    ("daylight", "03-Daylight-header.webp"), ("midnight", "04-Midnight-header.webp")
]:
    master = source(filename)
    save(master.copy(), f"season-{theme}", (1680, 650), quality=88)
    save(master, f"season-{theme}-small", (900, 400), quality=87)

if args.collection_cover:
    with Image.open(args.collection_cover) as image:
        save(image, "snowy-cabin", (360, 360), quality=88)
