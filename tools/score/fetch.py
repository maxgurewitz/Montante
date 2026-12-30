"""Download selected CC0 VS Chamber Orchestra Community Edition recordings into a local cache."""

import json
import subprocess
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

rev = "440300901dfe9275fd84e0b7763af1f8443ae62e"
cache = Path("samples")


def get(url, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".part")
    subprocess.run(["curl", "-sSfL", "--retry", "3", "--max-time", "75", url, "-o", str(tmp)], check=True)
    tmp.rename(path)


def load(f):
    path = cache / f["path"]
    if not path.exists() or path.stat().st_size != f["size"]:
        get(
            "https://raw.githubusercontent.com/sgossner/VSCO-2-CE/" + rev + "/" + urllib.parse.quote(f["path"]),
            path,
        )
    assert path.stat().st_size == f["size"], str(path)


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
