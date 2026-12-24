"""Check each recording, every built-in unit sense and the actual packaged files."""

import argparse
import json
import subprocess
from collections import Counter
from pathlib import Path
from zipfile import ZipFile

import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parents[1]
PACK = Path("audio/bai-v1")
WORK = ROOT / "output/bai"


def check(options):
    subprocess.run(["node", str(ROOT / "tools/bai_inventory.js")], check=True, stdout=subprocess.DEVNULL)
    inventory = json.loads((WORK / "inventory.json").read_text())
    catalog_file = ROOT / "docs" / PACK / "catalog.json"
    catalog = json.loads(catalog_file.read_bytes())
    rows = {(c["lang"], c["id"]): c for c in inventory["clips"]}
    listed = [(lang, key) for lang in ("en", "zh") for key in catalog[lang]]
    if len(rows) != catalog["total"] or len(listed) != len(set(listed)) or set(listed) - rows.keys():
        raise ValueError("Invalid or duplicate catalog entries")
    missing = rows.keys() - set(listed)
    pages = ["docs", "word-snap-mvp", *options.mirror]
    if options.apk:
        apk = ZipFile(options.apk)
        if json.loads(apk.read("assets/audio/bai-v1/catalog.json")) != catalog:
            raise ValueError("APK catalog differs from website")
    if not options.partial:
        for page in pages[1:]:
            if json.loads((ROOT / page / PACK / "catalog.json").read_text()) != catalog:
                raise ValueError(f"Catalog differs in {page}")
    errors, review, seconds = [], [], 0
    for lang, key in listed:
        relative = PACK / lang / (key + ".mp3")
        src = ROOT / "docs" / relative
        item = rows[lang, key]
        try:
            samples, rate = sf.read(src, dtype="float32")
            length = len(samples) / rate
            if (
                rate != 24000
                or samples.ndim != 1
                or not np.isfinite(samples).all()
                or not 0.23 <= length <= 21
                or np.max(np.abs(samples)) < 0.05
                or np.sqrt(np.mean(samples**2)) < 0.004
            ):
                raise ValueError(f"Invalid samples ({rate} Hz, {length:.2f} s)")
            seconds += length
            text = item["text"]
            if (
                lang == "en"
                and (length > 0.26 * len(text) + 1.95 or length < 0.03 * len(text) + 0.19)
                or lang == "zh"
                and (length > len(text) * 0.65 + 1.1 or length < len(text) * 0.115 + 0.12)
            ):
                review.append(dict(**item, seconds=round(length, 2)))
            for page in pages[1:]:
                copy = ROOT / page / relative
                if not copy.samefile(src) and copy.read_bytes() != src.read_bytes():
                    raise ValueError(f"Different bytes in {page}")
            if options.apk and apk.read("assets/" + str(relative)) != src.read_bytes():
                raise ValueError("APK file differs")
        except (ValueError, OSError, KeyError, sf.LibsndfileError) as error:
            errors.append(dict(**item, error=str(error)))
    paired = lambda w: all((lang, key) not in missing for lang, key in w["keys"].items())
    summary = {
        "recordings": len(listed),
        "total": len(rows),
        "english": len(catalog["en"]),
        "chinese": len(catalog["zh"]),
        "unit8": sum(map(paired, inventory["first"])),
        "paired": sum(map(paired, inventory["pairs"])),
        "required": len(inventory["pairs"]),
        "minutes": round(seconds / 60, 2),
        "errors": len(errors),
        "toReview": len(review),
        "stagePairs": dict(Counter(w["stage"] for w in inventory["pairs"] if paired(w))),
    }
    report = dict(**summary, failures=errors, durationOutliers=review)
    (WORK / "verification.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
    print(json.dumps(summary, ensure_ascii=False))
    if errors or (missing and not options.partial):
        raise SystemExit(f"检测到 {len(errors)} 个错误和 {len(missing)} 段未生成录音")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--partial", action="store_true", help="check only currently listed files")
    parser.add_argument("--mirror", action="append", default=[], type=Path)
    parser.add_argument("--apk", type=Path)
    check(parser.parse_args())
