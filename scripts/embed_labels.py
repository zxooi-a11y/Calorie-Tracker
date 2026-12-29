"""Turn data/food-labels.json and data/dishes.json into the text vectors the photo recogniser compares against.

    python3 scripts/embed_labels.py path/to/openai/CLIP path/to/ViT-B-32.pt

Needs torch 2.8 (later versions cannot open OpenAI's file), ftfy, regex, packaging, tqdm, Pillow.
The model: https://github.com/openai/CLIP (MIT, models/LICENSE-CLIP).
"""
import json, sys
import torch

sys.path.insert(0, sys.argv[1])
from clip.clip import tokenize
from clip.model import build_model

PROMPTS = ["a photo of {}.", "a photo of {}, a type of food.", "a plate of food with {}."]

model = build_model(torch.jit.load(sys.argv[2], map_location="cpu").state_dict()).float().eval()
def embed(source, target):
    rows = json.load(open(source))
    with torch.no_grad():
        for row in rows:
            look = row.pop("look", row["label"])
            v = model.encode_text(tokenize([p.format(look) for p in PROMPTS]))
            v = (v / v.norm(dim=-1, keepdim=True)).mean(0)
            row["vector"] = [round(x, 5) for x in (v / v.norm()).tolist()]
    with open(target, "w") as fh:
        fh.write("[\n" + ",\n".join(json.dumps(r, separators=(",", ":")) for r in rows) + "\n]\n")
    print(len(rows), target)


embed("data/food-labels.json", "api/_lib/food-vectors.json")
embed("data/dishes.json", "api/_lib/dish-vectors.json")
