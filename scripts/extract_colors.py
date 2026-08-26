"""Extract dominant colors from the uploaded logo."""
from PIL import Image
from collections import Counter
import json

img = Image.open("/home/z/my-project/upload/LOGO SOLUCIONES NEW.png").convert("RGBA")
pixels = list(img.getdata())

# Filter out fully transparent and near-white pixels
filtered = []
for r, g, b, a in pixels:
    if a < 50:
        continue
    # Skip near-white background
    if r > 240 and g > 240 and b > 240:
        continue
    filtered.append((r, g, b))

# Quantize to group similar colors
def quantize(c, level=32):
    return tuple((v // level) * level + level // 2 for v in c)

quantized = [quantize(c) for c in filtered]
counter = Counter(quantized)

# Top 10 colors
top = counter.most_common(10)
total = sum(c for _, c in top)
print("Top colors (RGB, hex, count, percentage):")
results = []
for color, count in top:
    pct = count / total * 100
    hex_color = "#{:02X}{:02X}{:02X}".format(*color)
    print(f"  RGB{color} {hex_color}  count={count}  pct={pct:.1f}%")
    results.append({"rgb": color, "hex": hex_color, "pct": pct})

# Save
with open("/home/z/my-project/scripts/logo_colors.json", "w") as f:
    json.dump(results, f, indent=2)

# Print average to identify primary
print("\nPrimary suggested palette:")
# Sort by saturation * value to find vibrant colors
def sv(c):
    r, g, b = [v/255 for v in c]
    mx, mn = max(r,g,b), min(r,g,b)
    s = 0 if mx == 0 else (mx-mn)/mx
    return mx * s

vibrant = sorted(results, key=lambda x: -sv(x["rgb"]))
for c in vibrant[:5]:
    print(f"  {c['hex']}  pct={c['pct']:.1f}%")
