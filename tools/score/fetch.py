"""Download selected CC0 VS Chamber Orchestra Community Edition recordings into a local cache."""

import hashlib
import json
import subprocess
import urllib.parse
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

rev = "440300901dfe9275fd84e0b7763af1f8443ae62e"
cache = Path("samples")
# Singers from VocalSet, summed into the four parts of a choir. CC BY 4.0.
singers = {
    "S": "06943e75d638ccaf630eedff51cf177fe5bbd87b4ce7fe799c4db46b8df48209",
    "A": "a0ab193e78f45a9e8925280bc19b6dfee215b87f968481d14fd3dcbb2d58b7cf",
    "T": "72a8cbe9e7ee8e99a49ad0e771c70b4bcd0b7ac6f23cfd75bf8376c03257a26f",
    "B": "3f78e9b59018dc2ef45bb30d1b57cb68f22768d15e1f1c1a4f93d0b5e4b3002f",
}


def get(url, path, patience=75):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".part")
    subprocess.run(["curl", "-sSfL", "--retry", "3", "--max-time", str(patience), url, "-o", str(tmp)], check=True)
    tmp.rename(path)


def load(f):
    path = cache / f["path"]
    if not path.exists() or path.stat().st_size != f["size"]:
        get(
            "https://raw.githubusercontent.com/sgossner/VSCO-2-CE/" + rev + "/" + urllib.parse.quote(f["path"]),
            path,
        )
    assert path.stat().st_size == f["size"], str(path)


def load_singers(part):
    folder = cache / "choir" / part
    if folder.exists():
        return
    pack = cache / f"choir-{part}.zip"
    get(f"https://github.com/thepok/epic-choir/releases/download/v1.0/epic-choir-v1.0-{part}.zip", pack, 600)
    assert hashlib.sha256(pack.read_bytes()).hexdigest() == singers[part], str(pack)
    fresh = folder.with_name(part + ".part")
    fresh.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(pack) as z:
        for name in z.namelist():
            if name.endswith(".wav"):
                (fresh / Path(name).name).write_bytes(z.read(name))
    fresh.rename(folder)
    pack.unlink()


def wanted(p):
    folder, _, file = p.rpartition("/")
    if not file.endswith(".wav"):
        return False
    if file in (
        "bdrum_mp_1.wav",
        "bdrum_f_1.wav",
        "crash_hit_ff_loose.wav",
        "susp_hit_softmall_p.wav",
        "susp_hit_softmall_roll2_cresc.wav",
    ):
        return True
    if folder == "Percussion/Timpani":
        return "_v3_rr1" in file
    if folder == "Percussion/Glock":
        return True
    if folder == "Strings/Harp":
        return True
    if folder == "Strings/Solo Violin/Arco Vib":
        return "_p." in file and ("3_" in file or "4_" in file or "5_" in file)
    if folder == "Strings/Solo Contrabass/SusNV":
        return "_v1_" in file and not "2_v" in file
    if folder.startswith("Strings/") and " Section/" in folder:
        if "susvib" in folder.lower():
            return not file.endswith("_2.wav")
        if "trem" in folder.lower():
            return "v1" in file
        if "pizz" in folder.lower() or "spic" in folder.lower():
            return "_v1_" in file.lower() or ("spic" in folder.lower() and "rr1" in file.lower())
    if folder == "Woodwinds/Flute/susvib":
        return file.endswith("_1.wav")
    if folder == "Woodwinds/Flute/susNV":
        return "_v1_" in file
    if folder == "Woodwinds/Oboe/Vib":
        return "v1" in file
    if folder == "Woodwinds/Clarinet/susLong":
        return "_v2_" in file
    if folder == "Woodwinds/Bassoon/sus":
        return "_v1_" in file
    if folder == "Woodwinds/Bassoon/stac":
        return "_v1_rr1" in file
    if folder == "Brass/F Horn/sus":
        return "_v2_" in file or "_v3_" in file or "4_v1_" in file
    if folder == "Brass/F Horn/stac":
        return "_v2_rr1" in file
    if folder == "Brass/Tenor Trombone/sus":
        return "_v2_" in file
    if folder == "Percussion" and file.startswith(("Ratchet1-Crank", "Ratchet1-Fast", "Sleighbells", "Triangle3-Hit_v2", "Snare2-HitSN_v5", "Snare2-HitSN_v7")):
        return True
    if folder == "VSCO 1 Percussion/varWood":
        return file.startswith(("wood_click_f", "tambourine_down"))
    if folder == "Percussion/Xylo" or file == "gong_hit_ff.wav" or file.startswith("NT5_Man3Quiet"):
        return True
    if folder == "Keys/Upright Nr1":
        return "_mf_RR1" in file or "_C2_mf" in file
    if folder == "Brass/Tuba/sus":
        return "_v2_" in file or "_D3_v1_" in file or "_F0_v1_" in file
    if folder == "Brass/Tuba/stac":
        return "_v2_rr1" in file
    if folder == "Brass/OldTrombone/Fall":
        return file.endswith("_1.wav")
    if folder == "Percussion" and "BDrumNewhit" in file:
        return "_v5_" in file or "_v7_" in file
    if folder == "VSCO 1 Percussion/drums/tenor/tenor_lower":
        return "_ff_" in file
    if folder == "Brass/Trumpet/sus":
        return "_v1_" in file
    return False


if __name__ == "__main__":
    tree = Path("tree.json")
    if not tree.exists():
        get("https://api.github.com/repos/sgossner/VSCO-2-CE/git/trees/" + rev + "?recursive=1", tree)
    content = json.loads(tree.read_text())
    assert content["sha"] == rev
    files = [f for f in content["tree"] if wanted(f["path"])]
    print(len(files), sum(f["size"] for f in files) // 1000000, "MB", flush=True)
    with ThreadPoolExecutor(7) as pool:
        for i, _ in enumerate(pool.map(load, files)):
            if not i % 50:
                print(i, flush=True)
        list(pool.map(load_singers, singers))
