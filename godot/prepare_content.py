"""Copy the canonical AniIdle catalog to the Godot editor and export source."""
from pathlib import Path
from shutil import copy2, copytree
import json

root = Path(__file__).resolve().parent
web = root.parent / "web"
content = web / "content"
index = json.loads((content / "index.json").read_text(encoding="utf-8"))
if not isinstance(index, list) or not index or len(index) != len(set(index)):
    raise SystemExit("Invalid content/index.json")
for key in index:
    path = content / "characters" / (key + ".json")
    if path.resolve().parent != (content / "characters").resolve():
        raise SystemExit("Invalid character id")
    data = json.loads(path.read_text(encoding="utf-8"))
    if data["id"] != key:
        raise SystemExit(f"Profile id mismatch: {key}")
copytree(content, root / "content", dirs_exist_ok=True)
for path in ("world.json", "journal.json"):
    copy2(web / path, root / path)
print(f"Godot catalog staged: {len(index)} profiles")
